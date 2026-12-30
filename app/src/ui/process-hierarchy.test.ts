import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ProcessCatalogView, consumeNewProcessRequest, createProcessDraft, groupProcessWorkflows, historyForBlueprint, isCreationBlueprintEligible, latestWorkflowHistory, loadProcessHistory, processHistoryComplete, processRevisionState, resolveProcessBlueprint, resolveProcessWorkflow, type ProcessCatalogViewProps, type ProcessHistory } from '../components/ProcessCatalogView'
import { blueprintRevisionChoices, parseBlueprintRevisionPage } from '../components/BlueprintRevisionPicker'
import { buildStudioDraftHistory, type ArtifactObservation } from '../domain/capabilities'
import { initialProcessCatalog, type WorkflowLink } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'
import type { StudioDraftJob } from '../domain/studio-draft'
import { buildProcessMap, type ProcessMapRecord } from './process-map'

const blueprints = getSeedBlueprints()
const blueprint = blueprints[0]
const process = initialProcessCatalog(blueprints).find(item => item.blueprintId === blueprint.id)!
const environmentId = '11111111-1111-4111-8111-111111111111'
const workflowId = '22222222-2222-4222-8222-222222222222'
const otherEnvironmentId = '33333333-3333-4333-8333-333333333333'
const link: WorkflowLink = {
  name: 'Registered draft', url: `https://copilotstudio.preview.microsoft.com/environments/${environmentId}/flows/${workflowId}`,
  blueprintVersion: blueprint.version, lifecycle: 'draft', verification: 'user-linked', linkedAt: '2026-09-12T00:00:00.000Z',
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('connected process catalog projection', () => {
  const record: ProcessMapRecord = { process, blueprint, unsaved: false, isNew: false }

  it('connects only known business-area membership, not process execution order', () => {
    const other = { ...record, process: { ...process, id: 'second-process', name: 'Second process' } }
    const graph = buildProcessMap([record, other])
    expect(graph.areas).toEqual([{ key: process.businessArea, label: process.businessArea, count: 2 }])
    expect(graph.nodes.map(node => node.kind)).toEqual(['catalog', 'area'])
    expect(graph.edges).toEqual([{ id: `catalog/area:${encodeURIComponent(process.businessArea)}`, source: 'catalog', target: `area:${encodeURIComponent(process.businessArea)}`, relationship: 'contains' }])
    const focused = buildProcessMap([record, other], process.businessArea)
    expect(focused.nodes.map(node => node.kind)).toEqual(['area', 'process', 'process'])
    expect(focused.edges.every(edge => edge.source.startsWith('area:') && edge.target.startsWith('process:'))).toBe(true)
    expect(new Set(focused.nodes.map(node => node.id)).size).toBe(focused.nodes.length)
  })

  it('uses exact process and blueprint revisions and separates old workflow sources', () => {
    const source = { ...blueprint, version: 21 }
    const linked = { ...process, version: 7, workflows: [{ ...link, blueprintVersion: 20 }, { ...link, url: link.url.replace(workflowId, otherEnvironmentId), blueprintVersion: 21 }] }
    const graph = buildProcessMap([{ process: linked, blueprint: source, unsaved: true, isNew: false }], linked.businessArea)
    expect(graph.nodes[1]).toMatchObject({ process: { id: linked.id, version: 7 }, blueprint: { id: blueprint.id, version: 21 }, workflowCount: 2, currentWorkflowCount: 1, unsaved: true })
    expect(graph.nodes[1]).not.toHaveProperty('activeAutomations')
  })

  it('never reintroduces filtered records or silently changes an unavailable area', () => {
    const graph = buildProcessMap([record], 'Another business area')
    expect(graph).toMatchObject({ nodes: [], edges: [], missingArea: true })
    expect(buildProcessMap([])).toEqual({ nodes: [], edges: [], areas: [], missingArea: false })
    expect(buildProcessMap([record], process.businessArea).nodes).toHaveLength(2)
  })

  it('keeps missing and differently named business areas distinct, including local drafts', () => {
    const missing = { ...record, process: { ...process, id: 'new-process', name: '', businessArea: '', ownerRole: '' }, unsaved: true, isNew: true, blueprint: undefined }
    const literal = { ...record, process: { ...process, businessArea: 'Business area required' } }
    const overview = buildProcessMap([missing, literal])
    expect(new Set(overview.nodes.map(node => node.id)).size).toBe(3)
    expect(new Set(overview.nodes.map(node => node.label)).size).toBe(3)
    expect(buildProcessMap([missing, literal], '').nodes[1]).toMatchObject({ label: 'Untitled process', owner: 'Owner required', blueprint: undefined, currentWorkflowCount: undefined, isNew: true, unsaved: true })
  })

  it('ignores a mismatched blueprint and leaves the source objects unchanged', () => {
    const before = structuredClone(record)
    const graph = buildProcessMap([{ ...record, blueprint: blueprints[1] }], process.businessArea)
    expect(graph.nodes[1].blueprint).toBeUndefined()
    expect(graph.nodes[1].currentWorkflowCount).toBeUndefined()
    expect(record).toEqual(before)
  })
})

describe('revision picker evidence', () => {
  const reference = { id: 'blueprint-test', version: 2 }
  const observed = { id: reference.id, versions: [1, 2, 3], currentVersion: 3, firstAvailableVersion: 1, earlierHistory: 'none' as const, loading: false }

  it('uses the validated current version instead of a stale or missing listing', () => {
    expect(blueprintRevisionChoices(reference, [reference], 2, observed)).toEqual({ versions: [3, 2, 1], currentVersion: 3, requested: 'available' })
    expect(blueprintRevisionChoices(reference, [reference], undefined, observed).currentVersion).toBe(3)
    expect(blueprintRevisionChoices(reference, [reference]).currentVersion).toBeUndefined()
  })

  it('does not label missing choices unavailable when history is partial or unknown', () => {
    const requested = { ...reference, version: 4 }
    expect(blueprintRevisionChoices(requested, [], 3, { ...observed, truncated: true }).requested).toBe('unverified')
    expect(blueprintRevisionChoices(requested, [], 3, { ...observed, error: 'Read failed' }).requested).toBe('unverified')
    expect(blueprintRevisionChoices(reference, [], 3, { ...observed, versions: [3], firstAvailableVersion: 3, earlierHistory: 'unknown' }).requested).toBe('unverified')
    expect(blueprintRevisionChoices(requested, [], 3, { ...observed, loading: true }).requested).toBe('loading')
    expect(blueprintRevisionChoices(requested, [], 3, observed).requested).toBe('unavailable')
  })

  it('rejects wrong blueprint identity and inconsistent history pagination', () => {
    const page = { id: reference.id, currentVersion: 3, firstAvailableVersion: 1, earlierHistory: 'none', revisions: [1, 2, 3].map(version => ({ id: reference.id, version })), page: { limit: 100, offset: 0, total: 3, hasMore: false } }
    expect(parseBlueprintRevisionPage(page, reference.id, 0)).toEqual(page)
    expect(() => parseBlueprintRevisionPage(page, 'another-blueprint', 0)).toThrow()
    expect(() => parseBlueprintRevisionPage({ ...page, page: { ...page.page, total: 4 } }, reference.id, 0)).toThrow()
  })
})

describe('independent process and blueprint revisions', () => {
  it('keeps current process metadata independent of an older source blueprint', () => {
    const metadataDraft = { ...process, ownerRole: 'Updated process owner', outcome: { ...process.outcome, metric: 'Updated goal' } }
    expect(processRevisionState(metadataDraft, process, blueprint, { ...blueprint, version: blueprint.version + 1 })).toEqual({
      processHistorical: false, blueprintHistorical: true, workflowLinksChanged: false,
    })
  })

  it('detects hidden workflow changes even when all changed links are on a different source version', () => {
    const currentBlueprint = { ...blueprint, version: blueprint.version + 1 }
    const draft = { ...process, ownerRole: 'Retained metadata', workflows: [{ ...link, blueprintVersion: currentBlueprint.version }] }
    expect(groupProcessWorkflows(draft, blueprint).current).toEqual([])
    expect(processRevisionState(draft, process, blueprint, currentBlueprint)).toEqual({
      processHistorical: false, blueprintHistorical: true, workflowLinksChanged: true,
    })
    expect(processRevisionState({ ...process, workflows: [] }, { ...process, workflows: [link] }, blueprint, currentBlueprint).workflowLinksChanged).toBe(true)
  })

  it('does not turn an old process draft into a current record just because it is dirty', () => {
    expect(processRevisionState({ ...process, ownerRole: 'Unsaved owner' }, { ...process, version: process.version + 1 }, blueprint, blueprint)).toEqual({
      processHistorical: true, blueprintHistorical: false, workflowLinksChanged: false,
    })
  })

  it('does not infer that a current process is historical when the latest blueprint is unavailable', () => {
    expect(processRevisionState({ ...process, name: 'Metadata edit' }, process, blueprint)).toEqual({
      processHistorical: false, blueprintHistorical: false, workflowLinksChanged: false,
    })
  })
})

describe('process hierarchy workflow scope', () => {
  it('groups registered links by exact source version without changing the source blueprint', () => {
    const currentBlueprint = { ...blueprint, version: 21 }
    const currentLink = { ...link, blueprintVersion: 21 }
    const priorLink = { ...link, url: link.url.replace(workflowId, otherEnvironmentId), blueprintVersion: 20 }
    const grouped = groupProcessWorkflows({ ...process, workflows: [priorLink, currentLink, { ...link, url: link.url.replace(environmentId, otherEnvironmentId), blueprintVersion: 19 }] }, currentBlueprint)
    expect(grouped.current).toEqual([currentLink])
    expect(grouped.current[0]).toBe(currentLink)
    expect(grouped.otherVersions).toEqual([{ version: 20, count: 1 }, { version: 19, count: 1 }])
    expect(currentBlueprint.version).toBe(21)
  })

  it('requires the selected process to reference the selected blueprint', () => {
    const unrelated = { ...blueprint, id: 'unrelated-blueprint' }
    expect(groupProcessWorkflows({ ...process, workflows: [link] }, unrelated)).toEqual({ current: [], otherVersions: [] })
    expect(resolveProcessWorkflow({ ...process, workflows: [link] }, unrelated, { environmentId, workflowId })).toBeUndefined()
  })

  it('resolves the exact environment and workflow identity, including equivalent canonical hosts', () => {
    const otherLink = { ...link, url: link.url.replace(environmentId, otherEnvironmentId) }
    const linked = { ...process, workflows: [otherLink, link] }
    expect(resolveProcessWorkflow(linked, blueprint, { environmentId, workflowId })).toBe(link)
    expect(resolveProcessWorkflow(linked, blueprint, { environmentId: otherEnvironmentId, workflowId })).toBe(otherLink)
    const canonical = { ...link, url: link.url.replace('.preview', '') }
    expect(resolveProcessWorkflow({ ...process, workflows: [canonical] }, blueprint, { environmentId, workflowId })).toBe(canonical)
  })

  it('never substitutes another workflow for a missing identity or version', () => {
    const linked = { ...process, workflows: [link] }
    expect(resolveProcessWorkflow(linked, blueprint)).toBeUndefined()
    expect(resolveProcessWorkflow(linked, blueprint, { environmentId: otherEnvironmentId, workflowId })).toBeUndefined()
    expect(resolveProcessWorkflow(linked, blueprint, { environmentId, workflowId: otherEnvironmentId })).toBeUndefined()
    expect(resolveProcessWorkflow(linked, { ...blueprint, version: blueprint.version + 1 }, { environmentId, workflowId })).toBeUndefined()
    expect(resolveProcessWorkflow(undefined, blueprint, { environmentId, workflowId })).toBeUndefined()
  })
})

describe('new process blueprint association', () => {
  it('restricts new-process requests to eligible saved heads while accepting their exact retained snapshots', () => {
    const current = { ...blueprint, version: blueprint.version + 1, summary: 'Newer saved source' }
    expect(isCreationBlueprintEligible(blueprint, [current])).toBe(true)
    expect(isCreationBlueprintEligible(structuredClone(current), [current])).toBe(true)
    expect(isCreationBlueprintEligible(blueprint, [])).toBe(false)
    expect(isCreationBlueprintEligible(undefined, [current])).toBe(false)
    const consumed = new Set<string>()
    expect(consumeNewProcessRequest({ id: 'retained-request', blueprint }, consumed, true, [current])).toBe(blueprint)
  })

  it.each([
    { ...blueprint, id: 'unsaved-local-blueprint' },
    { ...blueprint, version: blueprint.version + 1 },
    { ...blueprint, summary: 'Unsaved changes at the same revision' },
  ])('rejects an unavailable or incompatible request without creating or silently substituting a source', incompatible => {
    const consumed = new Set<string>()
    const request = { id: 'rejected-request', blueprint: incompatible }
    expect(isCreationBlueprintEligible(incompatible, [blueprint])).toBe(false)
    expect(() => consumeNewProcessRequest(request, consumed, true, [blueprint])).toThrow('This template request is no longer eligible')
    expect(consumeNewProcessRequest(request, consumed, true, [incompatible])).toBeUndefined()
  })

  it('defers an eligible request until loading completes and explicitly rejects a ready empty eligibility list', () => {
    const consumed = new Set<string>()
    const request = { id: 'deferred-request', blueprint }
    expect(consumeNewProcessRequest(request, consumed, false, [])).toBeUndefined()
    expect(consumed.size).toBe(0)
    expect(consumeNewProcessRequest(request, consumed, true, [blueprint])).toBe(blueprint)
    expect(() => consumeNewProcessRequest({ id: 'unavailable-request', blueprint }, consumed, true, [])).toThrow('Creation unavailable')
  })

  it('consumes each request ID once, only after both libraries are ready, using the exact chosen object', () => {
    const consumed = new Set<string>()
    const request = { id: 'request-one', blueprint }
    expect(consumeNewProcessRequest(request, consumed, false)).toBeUndefined()
    expect(consumed.size).toBe(0)
    expect(consumeNewProcessRequest(request, consumed, true)).toBe(blueprint)
    expect(consumeNewProcessRequest({ ...request, blueprint: blueprints[1] }, consumed, true)).toBeUndefined()
    expect(consumeNewProcessRequest({ id: 'request-two', blueprint: blueprints[1] }, consumed, true)).toBe(blueprints[1])
    expect(consumed.size).toBe(2)
  })

  it('creates only local metadata without making a request or changing the shared blueprint', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const before = structuredClone(blueprint)
    createProcessDraft(blueprint, 'process-local-only')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(blueprint).toEqual(before)
  })

  it('prefills a local process but leaves owner and intended outcome empty', () => {
    expect(createProcessDraft(blueprint, 'process-local-request')).toEqual({
      id: 'process-local-request', version: 1, name: blueprint.name, businessArea: blueprint.bpc?.bpcAreaTitle ?? blueprint.domain, blueprintId: blueprint.id,
      ownerRole: '', outcome: { description: '', metric: '', direction: 'reduce' },
      ...(blueprint.bpc ? { bpc: blueprint.bpc } : {}),
      workflows: [],
    })
  })

  it('reuses the explicitly chosen blueprint object without cloning or adopting a stale context association', () => {
    const chosen = { ...blueprints[1], version: 7 }
    const draft = createProcessDraft(chosen, 'process-local-request')
    expect(resolveProcessBlueprint(draft, blueprints, blueprint, chosen)).toBe(chosen)
    expect(resolveProcessBlueprint(draft, blueprints, { ...chosen, version: 6 }, chosen)).toBe(chosen)
    expect(resolveProcessBlueprint(draft, blueprints, blueprint)).toBe(blueprints[1])
  })

  it('preserves a real retained snapshot and never fabricates a missing blueprint', () => {
    const retained = { ...blueprint, version: 20 }
    expect(resolveProcessBlueprint(process, blueprints, retained)).toBe(retained)
    expect(resolveProcessBlueprint({ ...process, blueprintId: 'missing-blueprint' }, blueprints, retained)).toBeUndefined()
  })
})

function jobFixture(overrides: Partial<StudioDraftJob> = {}): StudioDraftJob {
  return {
    id: 'job-current', processId: process.id, processVersion: process.version, blueprintId: blueprint.id, blueprintVersion: blueprint.version,
    status: 'succeeded', stage: 'Retained draft', createdAt: link.linkedAt, updatedAt: link.linkedAt,
    workflowUrl: link.url, sourceNodeIds: [], unconfiguredNodeIds: [], ...overrides,
  }
}

function historyFixture(jobs: StudioDraftJob[], page?: ProcessHistory['page']): ProcessHistory {
  return { processId: process.id, jobs, artifacts: [], entries: buildStudioDraftHistory(jobs, []), page }
}

describe('process hierarchy retained history', () => {
  it('shows only the selected process and blueprint version, including the original job before a link save', () => {
    const current = jobFixture()
    const history = historyFixture([
      current, jobFixture({ id: 'old-blueprint', blueprintVersion: blueprint.version + 1 }),
      jobFixture({ id: 'other-blueprint', blueprintId: 'another-blueprint' }), jobFixture({ id: 'other-process', processId: 'another-process' }),
    ])
    expect(historyForBlueprint(history, { ...process, version: process.version + 1 }, blueprint).map(entry => entry.job)).toEqual([current])
    expect(historyForBlueprint(history, process, { ...blueprint, id: 'missing' })).toEqual([])
    expect(history.jobs).toHaveLength(4)
  })

  it('does not infer a complete or empty history from a partial page or absent page metadata', () => {
    expect(processHistoryComplete(historyFixture([]))).toBe(false)
    expect(processHistoryComplete(historyFixture([], { limit: 50, offset: 0, total: 100, hasMore: true }))).toBe(false)
    expect(processHistoryComplete(historyFixture([], { limit: 50, offset: 50, total: 50, hasMore: false }))).toBe(false)
    expect(processHistoryComplete(historyFixture([], { limit: 50, offset: 0, total: 0, hasMore: false }))).toBe(true)
    expect(processHistoryComplete({ ...historyFixture([], { limit: 50, offset: 0, total: 0, hasMore: false }), processId: undefined })).toBe(false)
  })

  it('loads the first 50 process jobs and uses API limit 100 to reach older scoped jobs', async () => {
    const unrelated = Array.from({ length: 50 }, (_, index) => jobFixture({ id: `other-${index}`, blueprintVersion: blueprint.version + 1 }))
    const older = jobFixture({ id: 'older-current' })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(historyFixture(unrelated, { limit: 50, offset: 0, total: 51, hasMore: true }))))
      .mockResolvedValueOnce(new Response(JSON.stringify(historyFixture([older], { limit: 100, offset: 50, total: 51, hasMore: false }))))
    vi.stubGlobal('fetch', fetchMock)
    const history = await loadProcessHistory(process.id, 2)
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
      `/api/processes/${process.id}/history?limit=50&offset=0`, `/api/processes/${process.id}/history?limit=100&offset=50`,
    ])
    expect(historyForBlueprint(history, process, blueprint).map(entry => entry.job.id)).toEqual(['older-current'])
    expect(processHistoryComplete(history)).toBe(true)
  })

  it('rejects an empty nonterminal page and missing scope on a later page', async () => {
    const page = { limit: 50, offset: 0, total: 2, hasMore: false }
    const first = jobFixture()
    const later = historyFixture([jobFixture({ id: 'later' })], { ...page, offset: 1 })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(historyFixture([], { ...page, hasMore: true }))))
      .mockResolvedValueOnce(new Response(JSON.stringify(historyFixture([first], { ...page, hasMore: true }))))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...later, processId: undefined }))))
    await expect(loadProcessHistory(process.id)).rejects.toThrow('History changed or paging is incomplete')
    await expect(loadProcessHistory(process.id, 2)).rejects.toThrow('History changed or paging is incomplete')
  })

  it('keeps paging unknown when the total changes between reads', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(historyFixture([jobFixture()], { limit: 50, offset: 0, total: 2, hasMore: true }))))
      .mockResolvedValueOnce(new Response(JSON.stringify(historyFixture([jobFixture({ id: 'next' })], { limit: 100, offset: 1, total: 3, hasMore: true })))))
    await expect(loadProcessHistory(process.id, 2)).rejects.toThrow('History changed or paging is incomplete')
  })

  it.each([
    { limit: 50, offset: 50, total: 1, hasMore: false },
    { limit: 50, offset: 0, total: 2, hasMore: false },
    { limit: 50, offset: 0, total: 1, hasMore: true },
  ])('rejects contradictory page coverage before merging or claiming completeness', async page => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(historyFixture([jobFixture()], page))))
    vi.stubGlobal('fetch', fetchMock)
    await expect(loadProcessHistory(process.id, 2)).rejects.toThrow('History changed or paging is incomplete')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports unknown observations for missing, wrong-environment, or wrong-version records', () => {
    const linked = { ...process, workflows: [link] }
    expect(latestWorkflowHistory(undefined, linked, blueprint, link)).toEqual({})
    const history = historyFixture([
      jobFixture({ id: 'other-environment', workflowUrl: link.url.replace(environmentId, otherEnvironmentId) }),
      jobFixture({ id: 'other-version', blueprintVersion: blueprint.version + 1 }),
    ])
    expect(latestWorkflowHistory(history, linked, blueprint, link).job).toBeUndefined()
    expect(latestWorkflowHistory(history, linked, blueprint, link).observation).toBeUndefined()
  })

  it('uses the most recently checked exact artifact observation, not array order or a different target', () => {
    const retained = jobFixture()
    const history = historyFixture([retained])
    const observation: ArtifactObservation = {
      schemaVersion: 1, id: 'observation-new', manifestId: 'manifest-current', manifestHash: 'a'.repeat(64), processId: process.id,
      artifactUrl: link.url, checkedAt: '2026-09-12T02:00:00.000Z', observedAt: null, readbackSource: null,
      status: 'unknown', reasons: ['Readback unavailable'], expectedFingerprint: 'a'.repeat(64), observedFingerprint: null,
      fingerprintScope: 'owned-review-fields-v1', access: 'unknown', configuration: 'configured', modelBinding: 'unverified', tested: 'unknown', published: 'unknown', executed: 'unknown',
    }
    history.entries[0] = { ...history.entries[0], manifestId: observation.manifestId, observations: [
      observation, { ...observation, id: 'observation-old', checkedAt: '2026-09-12T01:00:00.000Z' },
      { ...observation, id: 'observation-wrong', checkedAt: '2026-09-12T03:00:00.000Z', artifactUrl: link.url.replace(environmentId, otherEnvironmentId) },
    ] }
    const latest = latestWorkflowHistory(history, { ...process, workflows: [link] }, blueprint, link)
    expect(latest.job).toEqual(retained)
    expect(latest.observation).toBe(observation)
  })
})

function renderWorkspace(overrides: Partial<ProcessCatalogViewProps> = {}) {
  return renderToStaticMarkup(createElement(ProcessCatalogView, {
    blueprints, selection: { id: process.id, version: process.version }, contextProcess: process,
    contextBlueprint: blueprint, onOpenBlueprint: vi.fn(), ...overrides,
  }))
}

describe('process hierarchy presentations', () => {
  it('renders only the full-width catalog initially, with no empty detail panel', () => {
    const html = renderWorkspace({ selection: null })
    expect(html).toContain('data-presentation="catalog"')
    expect(html).toContain('Search processes')
    expect(html).not.toContain('id="process-detail"')
    expect(html).not.toContain('No process selected')
  })

  it('opens a saved process as a read-first overview without catalog, metadata inputs, external links or history', () => {
    const html = renderWorkspace({ contextProcess: { ...process, workflows: [link] } })
    expect(html).toContain('data-presentation="overview"')
    expect(html).toContain('Back to catalog')
    expect(html).toContain('Edit process details')
    expect(html).toContain(process.ownerRole)
    expect(html).toContain(process.outcome.description)
    expect(html).toContain(process.outcome.metric)
    expect(html).toContain('Open blueprint')
    expect(html).toContain('Open workflows')
    expect(html).toContain('Shared reusable blueprint')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('<table')
    expect(html).not.toContain('<input')
    expect(html).toContain('Process at a glance')
    expect(html).toContain('Agent steps in blueprint')
    expect(html).toContain(link.name)
    expect(html).not.toContain(link.url)
    expect(html).not.toContain('Retained generation history')
    expect(html).not.toContain('Create Copilot Studio draft')
  })

  it('shows current-source workflows separately from counted other versions', () => {
    const current = { ...blueprint, version: 21 }
    const html = renderWorkspace({
      presentation: 'workflows', blueprints: [current], contextBlueprint: current, onOpenWorkflowRevision: vi.fn(),
      contextProcess: { ...process, workflows: [{ ...link, name: 'Current source link', blueprintVersion: 21 }, { ...link, name: 'Old source link', url: link.url.replace(workflowId, otherEnvironmentId), blueprintVersion: 20 }] },
    })
    expect(html).toContain('Current source link')
    expect(html).not.toContain('Old source link')
    expect(html).toContain('Other blueprint versions')
    expect(html).toContain('1 registered, open workflows for blueprint v20')
    expect(html).toContain('Retained generation history')
    expect(html).not.toContain('Search processes')
    expect(html).not.toContain('Outcome description')
    expect(html).not.toContain('href=')
  })

  it('renders an honest missing workflow with no substitute or external action', () => {
    const html = renderWorkspace({ presentation: 'workflow', workflow: { environmentId: otherEnvironmentId, workflowId }, contextProcess: { ...process, workflows: [link] } })
    expect(html).toContain('Workflow not found')
    expect(html).toContain('No other workflow has been substituted')
    expect(html).not.toContain(link.name)
    expect(html).not.toContain('href=')
  })

  it('shows recorded facts and unknown observations for the exact workflow with one explicit external link', () => {
    const html = renderWorkspace({ presentation: 'workflow', workflow: { environmentId, workflowId }, contextProcess: { ...process, workflows: [link] } })
    expect(html).toContain(link.name)
    expect(html).toContain(environmentId)
    expect(html).toContain(workflowId)
    expect(html).toContain('Recorded lifecycle')
    expect(html).toContain('User-linked / not browser-verified')
    expect(html).toContain('Unknown; no scoped artifact observation loaded')
    expect(html).toContain('Unknown / unknown / unknown')
    expect(html).toContain(`href="${link.url}" target="_blank" rel="noopener noreferrer"`)
    expect(html.match(/href=/g)).toHaveLength(1)
    expect(html).not.toContain('Create Copilot Studio draft')
    expect(html).not.toContain('Register workflow link')
  })

  it('keeps historical-source workflows read-only and explains version-gated creation', () => {
    const html = renderWorkspace({ presentation: 'workflows', blueprints: [{ ...blueprint, version: blueprint.version + 1 }], contextProcess: { ...process, workflows: [link] } })
    expect(html).toContain('Retained revision / read only')
    expect(html).toContain('Creation requires the current process and blueprint versions')
    expect(html).toContain('Open current blueprint')
    expect(html).toMatch(/aria-label="Remove workflow link Registered draft"[^>]*disabled=""/)
    expect(html).not.toContain('Save process')
  })

  it('identifies the older source in the overview without declaring process metadata read-only', () => {
    const html = renderWorkspace({ blueprints: [{ ...blueprint, version: blueprint.version + 1 }] })
    expect(html).toContain(`Source blueprint v${blueprint.version} / current source v${blueprint.version + 1}`)
    expect(html).toContain('Open current blueprint')
    expect(html).toContain('Edit process details')
    expect(html).not.toContain('read only')
  })

  it('does not claim that blueprints are unavailable before the catalog finishes loading', () => {
    const html = renderWorkspace({ presentation: 'catalog', blueprints: [], selection: null, contextBlueprint: undefined })
    expect(html).toContain('Loading the process catalog.')
    expect(html).not.toContain('No blueprint is available')
    expect(html).not.toContain('Creation unavailable')
    expect(html).toContain('aria-describedby="process-new-unavailable"')
  })
})