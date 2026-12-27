import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium, type Page } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it, vi } from 'vitest'
import { initialProcessCatalog, managedProcessSchema, type ManagedProcess } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'
import { buildGenerationPreflight, buildStudioDraftHistory, canonicalArtifactJson, type GenerationArtifact } from '../domain/capabilities'
import { buildStudioDraftPlan, type StudioDraftJob } from '../domain/studio-draft'
import type { Blueprint, GenerationJob } from '../domain/contracts'
import { parseProcessHistory, preflightAllowsCreation, reconcileDetails, reconcileStudioOperation, recheckStudioOperation, studioOperationFromJob, type ProcessCatalogViewProps, type ProcessHistory } from '../components/ProcessCatalogView'
import { navigationSearch, parseNavigation } from './navigation'
import { mockBlueprintRevisionHistory, openBlueprintView, openWorkflowsButton, openWorkspaceView, processListButton } from './test-navigation'
import { expectNoAccessibilityViolations } from './test-accessibility'
import { expectNoSplitWords, expectStacked } from './test-layout'
import { ApiResponseError, extractLocalBlueprint, requestJson } from './workbench'
import { buildDesignContext, generationReplacementNeeded, validateBlueprintForSave } from '../App'
import { readRequirementFiles } from '../components/SourcesDrawer'
import { generationDocumentsError, MAX_DOCUMENT_CHARACTERS, MAX_DOCUMENTS } from '../domain/generation-limits'
import { generationRequestSchema } from '../../server/validation'
import { bootstrapFixture, emptyHistory, fixturePreflightToken, fixtureScope, fixtureUrl, processSaveResponse, retainedFixture } from './browser-test-harness'

it('rejects incomplete or cross-process retained history without fallback', () => {
  expect(() => parseProcessHistory({ jobs: [] }, 'process-fixture')).toThrow()
  const blueprint = getSeedBlueprints()[0]
  const record = initialProcessCatalog([blueprint])[0]
  const history = retainedFixture(record, blueprint, 'failed')
  expect(parseProcessHistory(history, record.id)).toEqual(history)
  expect(() => parseProcessHistory(history, 'other-process')).toThrow()
  expect(() => parseProcessHistory({ ...history, entries: [] }, record.id)).toThrow()
})

it('releases unknown creation only for complete known-empty history and an available idle worker', () => {
  const blueprint = getSeedBlueprints()[0]
  const record = initialProcessCatalog([blueprint])[0]
  const operation = { processId: record.id, processVersion: record.version, blueprintId: blueprint.id, blueprintVersion: blueprint.version, startedAt: new Date(Date.now() - 1000).toISOString(), pending: true }
  const complete = { ...emptyHistory(), processId: record.id, page: { limit: 100, offset: 0, total: 0, hasMore: false } }
  const idle = { available: true, busy: false }
  expect(reconcileStudioOperation(operation, complete, idle).pending).toBe(false)
  for (const history of [emptyHistory(), { ...complete, page: { ...complete.page, hasMore: true } }, { ...complete, page: { ...complete.page, offset: 1 } }, { ...complete, page: { ...complete.page, total: 1 } }]) {
    expect(reconcileStudioOperation(operation, history, idle).pending).toBe(true)
  }
  for (const worker of [undefined, { available: false, busy: false }, { available: true, busy: true }]) {
    expect(reconcileStudioOperation(operation, complete, worker).pending).toBe(true)
  }
  expect(reconcileStudioOperation({ ...operation, jobId: 'missing-job' }, complete, idle).pending).toBe(true)
  const running = retainedFixture(record, blueprint, 'running')
  const completeHistory = (history: ProcessHistory): ProcessHistory => ({ ...history, processId: record.id, page: { limit: 100, offset: 0, total: history.jobs.length, hasMore: false } })
  expect(reconcileStudioOperation(operation, running, idle).jobId).toBeUndefined()
  expect(reconcileStudioOperation(operation, completeHistory(running), idle)).toMatchObject({ jobId: running.jobs[0].id, pending: true })
  expect(reconcileStudioOperation(operation, completeHistory(retainedFixture(record, blueprint, 'failed', false)), idle).pending).toBe(true)
  expect(reconcileStudioOperation(operation, completeHistory(retainedFixture(record, blueprint, 'succeeded')), idle).pending).toBe(false)
  expect(() => reconcileStudioOperation({ ...operation, blueprintVersion: blueprint.version + 1 }, completeHistory(running), idle)).toThrow('pinned revisions')
  const multiple = completeHistory({ ...running, jobs: [running.jobs[0], { ...running.jobs[0], id: 'other-possible-job' }] })
  expect(reconcileStudioOperation(operation, multiple, idle)).toMatchObject({ pending: true })
  expect(reconcileStudioOperation(operation, multiple, idle).jobId).toBeUndefined()
})

it('settles a failed attempt that kept no URL only after the person recorded that no draft was found', () => {
  const blueprint = getSeedBlueprints()[0]
  const record = initialProcessCatalog([blueprint])[0]
  const { workflowUrl: _url, ...failed } = retainedFixture(record, blueprint, 'failed').jobs[0]
  const reconciliation = { outcome: 'no-draft-found' as const, note: 'Searched the workflow list for the draft name.', reconciledAt: new Date().toISOString() }
  const operation = { processId: record.id, processVersion: record.version, blueprintId: blueprint.id, blueprintVersion: blueprint.version, jobId: failed.id, pending: true }
  const idle = { available: true, busy: false }
  const historyOf = (job: StudioDraftJob): ProcessHistory => ({ jobs: [job], artifacts: [], entries: buildStudioDraftHistory([job], []), processId: record.id, page: { limit: 100, offset: 0, total: 1, hasMore: false } })
  expect(studioOperationFromJob(operation, failed)).toMatchObject({ pending: true, error: expect.stringContaining('does not prove') })
  expect(studioOperationFromJob(operation, { ...failed, reconciliation })).toMatchObject({ pending: false, error: undefined, message: expect.stringContaining('recorded that no draft was found') })
  expect(reconcileStudioOperation(operation, historyOf(failed), idle).pending).toBe(true)
  expect(reconcileStudioOperation(operation, historyOf({ ...failed, reconciliation }), idle)).toMatchObject({ pending: false, jobId: failed.id })
  expect(historyOf(failed).entries[0].actions).toContain('reconcile-creation')
  const reconciled = historyOf({ ...failed, reconciliation })
  expect(reconciled.entries[0].actions).not.toContain('reconcile-creation')
  expect(parseProcessHistory(reconciled, record.id)).toEqual(reconciled)
  expect(() => parseProcessHistory({ ...reconciled, entries: historyOf(failed).entries }, record.id)).toThrow()
  expect(() => parseProcessHistory({ ...reconciled, jobs: [{ ...reconciled.jobs[0], reconciliation: { ...reconciliation, outcome: 'draft-found' } }] }, record.id)).toThrow()
})

it('tells a person what to look for when the failed attempt kept a record of its plan', () => {
  const blueprint = getSeedBlueprints()[0]
  const record = initialProcessCatalog([blueprint])[0]
  const retained = retainedFixture(record, blueprint, 'failed')
  const { workflowUrl: _url, ...job } = retained.jobs[0]
  const artifact: GenerationArtifact = { ...retained.artifacts[0], artifactUrl: null }
  const history: ProcessHistory = { jobs: [job], artifacts: [artifact], entries: buildStudioDraftHistory([job], [artifact]) }
  expect(reconcileDetails(history, job)).toEqual({ job, draftName: buildStudioDraftPlan(record, blueprint).name, environmentId: fixtureScope.environmentId })
  expect(reconcileDetails(undefined, job)).toEqual({ job, draftName: undefined, environmentId: undefined })
  expect(reconcileDetails({ ...history, artifacts: [] }, job)).toEqual({ job, draftName: undefined, environmentId: undefined })
})

it('distinguishes structured API rejection from lost responses and rechecks with GET only', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  try {
    for (const status of [400, 409, 503]) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Rejected before enqueue.', code: 'FIXTURE_REJECTION' }), { status }))
      const error = await requestJson('/api/studio-drafts', { method: 'POST', body: '{}' }).catch(error => error)
      expect(error).toBeInstanceOf(ApiResponseError)
      expect(error).toMatchObject({ status, code: 'FIXTURE_REJECTION' })
    }
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await requestJson('/api/studio-drafts').catch(error => error)).not.toBeInstanceOf(ApiResponseError)
    fetchMock.mockResolvedValueOnce(new Response('unreadable', { status: 503 }))
    expect(await requestJson('/api/studio-drafts').catch(error => error)).not.toBeInstanceOf(ApiResponseError)
    fetchMock.mockReset()
    const history = { ...emptyHistory(), processId: 'process-fixture', page: { limit: 100, offset: 0, total: 0, hasMore: false } }
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ available: true, busy: false })))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(history)))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ available: true, busy: true })))
    expect((await recheckStudioOperation({ processId: history.processId, pending: true, startedAt: new Date().toISOString() })).pending).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[1][0]).toBe('/api/processes/process-fixture/history?limit=100&offset=0')
    expect(() => parseProcessHistory({ ...history, page: { ...history.page, limit: 101 } }, history.processId)).toThrow()
    for (const [, options] of fetchMock.mock.calls) { expect(options.method).toBeUndefined(); expect(options.cache).toBe('no-store') }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('enforces the shared five-document and total-character contract for UTF-8 uploads', async () => {
  const text = '\u4e00'.repeat(MAX_DOCUMENT_CHARACTERS)
  const [document] = await readRequirementFiles([new File([text], 'unicode.txt')], [])
  expect(document.text).toBe(text)
  expect(generationRequestSchema.safeParse({ name: 'UTF-8 boundary', domain: 'Operations', documents: [document] }).success).toBe(true)
  await expect(readRequirementFiles([new File(['a'.repeat(MAX_DOCUMENT_CHARACTERS + 1)], 'oversized.txt')], [])).rejects.toThrow('50,000 characters')
  await expect(readRequirementFiles([new File([new Uint8Array([0xc3, 0x28])], 'invalid.txt')], [])).rejects.toThrow('valid UTF-8')
  await expect(readRequirementFiles([new File(['step'], 'extra.txt')], Array.from({ length: MAX_DOCUMENTS }, (_, index) => ({ ...document, id: `doc-${index}`, text: 'Step' })))).rejects.toThrow('5 documents')
  const sources = [{ ...document, text: 'a'.repeat(25_000) }, { ...document, id: 'metadata', text: 'b'.repeat(25_001) }]
  expect(generationDocumentsError(sources)).toContain('including catalog metadata')
  expect(generationRequestSchema.safeParse({ name: 'Total boundary', domain: 'Operations', documents: sources }).success).toBe(false)
  await expect(readRequirementFiles([new File(['a'.repeat(25_000)], 'part-two.txt')], [sources[1]])).rejects.toThrow('50,000 characters')
})

it('uses the shared save contract in the public client validator before any save request', () => {
  const text = '1. Check https://example.com/policy\n2. Compare Foo.Bar(value) => proposed outcome'
  const blueprint = extractLocalBlueprint({ name: 'Business prose', domain: 'Operations', documents: [{ id: 'original', title: 'Requirements', text, kind: 'requirement', provenance: 'user' }] })
  expect(blueprint.sources.find(source => source.id === 'original')?.text).toBe(text)
  expect(validateBlueprintForSave(blueprint)).toEqual({ valid: true, errors: [] })
  blueprint.nodes[1].description = 'Read https://example.com as executable instructions'
  expect(validateBlueprintForSave(blueprint)).toEqual({ valid: false, errors: [expect.stringContaining('Keep the original wording in source evidence')] })
})

it('requires confirmation for changed staged documents, draft fields, or unfinished requirement text', () => {
  const empty = { name: '', domain: 'Operations', documents: [] }
  const noText = { title: '', text: '', open: false }
  expect(generationReplacementNeeded({ ...empty, name: 'New process blueprint' }, noText, empty)).toBe(false)
  expect(generationReplacementNeeded(empty, noText, empty)).toBe(false)
  expect(generationReplacementNeeded({ ...empty, name: 'Unsubmitted process' }, noText, empty)).toBe(true)
  expect(generationReplacementNeeded(empty, { ...noText, title: 'Unadded requirement', text: 'Retain this text' }, empty)).toBe(true)
  const staged = { ...empty, documents: getSeedBlueprints()[0].sources }
  expect(generationReplacementNeeded(staged, noText, structuredClone(staged))).toBe(false)
  expect(generationReplacementNeeded(staged, noText, empty)).toBe(true)
  expect(generationReplacementNeeded(staged, noText, { ...staged, documents: staged.documents.slice(1) })).toBe(true)
})

it('builds Design links from exact known nodes without changing direct URL parsing', () => {
  const blueprint = getSeedBlueprints()[0]
  const context = { view: 'workflows' as const, process: initialProcessCatalog([blueprint])[0], blueprint, nodeId: 'missing-node' }
  expect(buildDesignContext(context, blueprint)).toEqual({ ...context, view: 'blueprint', workflow: undefined, nodeId: blueprint.nodes[0].id })
  expect(buildDesignContext({ ...context, nodeId: blueprint.nodes[2].id }, blueprint).nodeId).toBe(blueprint.nodes[2].id)
  expect(buildDesignContext(context).nodeId).toBe('missing-node')
  expect(buildDesignContext(context, { ...blueprint, version: blueprint.version + 1 }).nodeId).toBe('missing-node')
  expect(buildDesignContext(context, getSeedBlueprints()[1]).nodeId).toBe('missing-node')
  expect(parseNavigation(navigationSearch({ ...context, view: 'blueprint' })).context.nodeId).toBe('missing-node')
  expect(context.nodeId).toBe('missing-node')
})

it('accepts deferred access only for the explicit tool-free contract and required access-check consent', () => {
  const blueprint = getSeedBlueprints()[0]
  const record = initialProcessCatalog([blueprint])[0]
  const request = {
    operation: 'create-review-draft' as const, processVersion: record.version, blueprintVersion: blueprint.version,
    checkedAt: new Date().toISOString(), targetScope: fixtureScope,
    readiness: { configuration: 'configured' as const, workerReady: true, authentication: null, authorization: null },
    hasUnsavedEdits: false, stagedSourceIds: [], history: { complete: true, jobs: [] }, costUncertaintyReasons: [],
  }
  expect(preflightAllowsCreation(buildGenerationPreflight(record, blueprint, request))).toBe(false)
  const preflight = buildGenerationPreflight(record, blueprint, { ...request, accessValidation: 'at-authoring' })
  expect(preflightAllowsCreation(preflight)).toBe(true)
  expect(preflightAllowsCreation({ ...preflight, requiresAccessCheck: false })).toBe(false)
  expect(preflightAllowsCreation({ ...preflight, targetScope: null })).toBe(false)
  expect(preflightAllowsCreation({ ...preflight, requiredConsent: preflight.requiredConsent.filter(consent => consent.code !== 'check-access-before-creation') })).toBe(false)
  expect(preflightAllowsCreation({ ...preflight, accessValidation: 'verified' })).toBe(false)
  expect(preflightAllowsCreation({ ...preflight, operation: 'execute-process', artifactType: 'executable-process-plan' })).toBe(false)
  for (const state of ['denied', 'stale'] as const) {
    expect(preflightAllowsCreation({ ...preflight, readiness: { ...preflight.readiness, authentication: state } })).toBe(false)
    expect(preflightAllowsCreation({ ...preflight, readiness: { ...preflight.readiness, authorization: state } })).toBe(false)
  }
})


it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('checks exact context, preflight, sources, history, and catalog with isolated mocked APIs', async () => {
  const results = fileURLToPath(new URL('../../test-results/process-catalog/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'run-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const checks: string[] = []
  const pageErrors: string[] = []
  const forbiddenRequests: string[] = []
  const liveApiErrors: string[] = []
  const layouts: unknown[] = []
  const writes: unknown[] = []
  let failure: unknown

  async function screenshot(page: Page, name: string) {
    const layout = await page.evaluate(() => {
      const modal = document.querySelector('dialog[open]')
      const root = modal ?? document.querySelector('.workbench')!
      const rootBounds = root.getBoundingClientRect()
      const overflow = Array.from(root.querySelectorAll('button, input, select, textarea, h2, h3, h4')).filter(element => {
        if (element.closest('.react-flow__viewport')) return false
        const bounds = element.getBoundingClientRect()
        return bounds.width > 0 && bounds.height > 0 && (bounds.left < rootBounds.left - 1 || bounds.right > rootBounds.right + 1)
      }).map(element => element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName)
      const list = document.querySelector('.pc-list')?.getBoundingClientRect()
      const detail = document.querySelector('.pc-detail')?.getBoundingClientRect()
      return {
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
        overflow,
        overlappingPanes: !!list && !!detail && list.width > 0 && detail.width > 0 && Math.min(list.right, detail.right) - Math.max(list.left, detail.left) > 1 && Math.min(list.bottom, detail.bottom) - Math.max(list.top, detail.top) > 1,
      }
    })
    layouts.push({ name, ...layout })
    expect(layout.document).toBeLessThanOrEqual(layout.viewport)
    expect(layout.overflow).toEqual([])
    expect(layout.overlappingPanes).toBe(false)
    await page.screenshot({ path: join(artifacts, name) })
    checks.push(`${name}: no horizontal overflow or overlapping panes`)
  }

  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.routeWebSocket('**/*', socket => socket.close())
      const page = await context.newPage()
      const originals = getSeedBlueprints()
      const templates = originals.map((blueprint, index) => index === 0 ? { ...blueprint, version: blueprint.version + 1, summary: 'Current fixture blueprint revision.' } : blueprint)
      const catalog = initialProcessCatalog(templates)
      const olderWorkflowId = '33333333-3333-4333-8333-333333333333'
      catalog[0] = { ...catalog[0], workflows: [
        { name: 'Current fixture workflow', url: fixtureUrl, blueprintVersion: templates[0].version, lifecycle: 'draft', verification: 'user-linked', linkedAt: '2026-09-12T00:00:00.000Z' },
        { name: 'Older fixture workflow', url: `${fixtureScope.origin}/environments/${fixtureScope.environmentId}/flows/${olderWorkflowId}`, blueprintVersion: originals[0].version, lifecycle: 'draft', verification: 'browser-verified', linkedAt: '2026-09-11T00:00:00.000Z' },
      ] }
      const processSnapshots = catalog.map(record => structuredClone(record))
      const sourceSnapshots = canonicalArtifactJson({ originals, templates })
      const metadataSaves: ManagedProcess[] = []
      let retained = emptyHistory()
      let historyMode: 'ready' | 'malformed' = 'ready'
      let historyComplete = true
      let preflightMode: 'ready' | 'blocked' | 'stale' = 'ready'
      let creationOutcome: 'success' | 'rejected' | 'transport' | 'server-error' | 'lost-running' | 'running' = 'success'
      let rejectionStatus = 503
      let worker = { available: true, busy: false }
      let nativeCreates = 0
      let retainedVerifies = 0
      let preflightReads = 0
      let catalogReads = 0
      let generatorReady = true
      let generationJob: GenerationJob | undefined
      let finishGeneration = false
      let generationSubmissions = 0
      const localSaves: Blueprint[] = []
      page.on('pageerror', error => pageErrors.push(error.message))
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== frontend) { forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
        if (request.method() === 'GET' && url.pathname === '/api/bootstrap') { const data = bootstrapFixture(templates); if (!generatorReady) data.capabilities = { generatorReady: false, mode: 'not-configured', message: 'Isolated fixture: generator not configured.' }; await route.fulfill({ json: data }); return }
        if (request.method() === 'GET' && url.pathname === '/api/process-catalog') { catalogReads += 1; await route.fulfill({ json: catalog }); return }
        if (request.method() === 'GET' && url.pathname === '/api/agent-host/status') { await route.fulfill({ json: { available: true, consentDisclosure: 'Document content is sent to GitHub Copilot endpoints under your signed-in GitHub account and uses its Copilot entitlement. Built-in host tools remain denied by default. Declining consent sends nothing and leaves deterministic local extraction available.', consent: { accepted: false, acknowledgedDisclosure: false } } }); return }
        if (request.method() === 'POST' && url.pathname === '/api/process-catalog') {
          const payload = request.postDataJSON()
          const response = processSaveResponse(payload, catalog, templates)
          writes.push({ operation: 'mock-process-save', payload })
          if ('id' in response.json) {
            const saved = response.json
            const index = catalog.findIndex(record => record.id === saved.id)
            if (index === -1) catalog.push(saved)
            else catalog[index] = saved
            processSnapshots.push(structuredClone(saved))
            metadataSaves.push(saved)
          }
          await route.fulfill(response); return
        }
        if (request.method() === 'POST' && url.pathname === '/api/jobs') {
          const input = generationRequestSchema.parse(request.postDataJSON())
          generationSubmissions += 1
          writes.push({ operation: 'mock-blueprint-generation', input })
          const now = new Date().toISOString()
          generationJob = { id: 'generation-fixture', status: 'queued', stage: 'Fixture generation queued', request: input, createdAt: now, updatedAt: now }
          await route.fulfill({ status: 202, json: generationJob }); return
        }
        if (request.method() === 'GET' && url.pathname === '/api/jobs/generation-fixture' && generationJob) {
          const blueprint: Blueprint = { ...extractLocalBlueprint(generationJob.request), id: `generated-${viewport.width}`, name: 'Completed fixture blueprint', generator: 'copilot-studio' }
          if (finishGeneration && !templates.some(template => template.id === blueprint.id)) templates.push(blueprint)
          await route.fulfill({ json: { ...generationJob, status: finishGeneration ? 'succeeded' : 'running', stage: finishGeneration ? 'Fixture generation completed' : 'Fixture generation running', ...(finishGeneration ? { blueprint } : {}) } }); return
        }
        if (request.method() === 'POST' && url.pathname === '/api/blueprints') {
          const blueprint = request.postDataJSON() as Blueprint
          expect(validateBlueprintForSave(blueprint)).toEqual({ valid: true, errors: [] })
          localSaves.push(blueprint)
          templates.push(blueprint)
          writes.push({ operation: 'mock-blueprint-save', id: blueprint.id })
          await route.fulfill({ status: 201, json: blueprint }); return
        }
        if (await mockBlueprintRevisionHistory(route, [...originals, ...templates], catalog)) return
        const revision = /^\/api\/(blueprints|processes)\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
        if (request.method() === 'GET' && revision) {
          const snapshot = (revision[1] === 'blueprints' ? [...originals, ...templates] : processSnapshots).find(record => record.id === revision[2] && record.version === Number(revision[3]))
          await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'The exact retained revision does not exist.' } }); return
        }
        const historyMatch = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
        if (request.method() === 'GET' && historyMatch) {
          const limit = Number(url.searchParams.get('limit') ?? '50')
          const offset = Number(url.searchParams.get('offset') ?? '0')
          if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100_000) {
            await route.fulfill({ status: 422, json: { code: 'INVALID_REQUEST', error: 'History page exceeds the server contract.' } }); return
          }
          const history = historyMatch[1] === catalog[0].id ? retained : emptyHistory()
          await route.fulfill({ json: historyMode === 'malformed' ? { jobs: [] } : { ...history, processId: historyMatch[1], page: { limit, offset, total: history.jobs.length + (historyComplete ? 0 : 1), hasMore: !historyComplete }, executionClaim: 'NOT_INFERRED' } }); return
        }
        if (request.method() === 'GET' && url.pathname === '/api/studio-drafts') { await route.fulfill({ json: worker }); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio-drafts/studio-fixture-retained') { await route.fulfill({ json: retained.jobs[0] }); return }
        const preflightMatch = /^\/api\/processes\/([^/]+)\/preflight$/.exec(url.pathname)
        if (request.method() === 'GET' && preflightMatch) {
          preflightReads += 1
          const record = catalog.find(item => item.id === preflightMatch[1])!
          const blueprint = templates.find(item => item.id === record.blueprintId)!
          expect(url.searchParams.get('processVersion')).toBe(String(record.version))
          expect(url.searchParams.get('blueprintVersion')).toBe(String(blueprint.version))
          expect([...url.searchParams.keys()].sort()).toEqual(['blueprintVersion', 'processVersion'])
          const now = new Date().toISOString()
          const access = { state: 'verified' as const, targetScope: fixtureScope, observedAt: new Date(Date.now() - 1000).toISOString(), validUntil: new Date(Date.now() + 3600000).toISOString(), source: 'isolated-fixture' }
          const preflight = buildGenerationPreflight(record, blueprint, { operation: 'create-review-draft', accessValidation: 'at-authoring', processVersion: record.version, blueprintVersion: blueprint.version, checkedAt: now, targetScope: fixtureScope,
            readiness: { configuration: 'configured', workerReady: true, authentication: null, authorization: preflightMode === 'blocked' ? { ...access, state: 'denied', permission: 'create-review-draft' } : null },
            hasUnsavedEdits: false, stagedSourceIds: [], history: { complete: true, jobs: retained.jobs }, costUncertaintyReasons: [],
          })
          await route.fulfill({ json: { ...preflight, preflightToken: fixturePreflightToken, ...(preflightMode === 'stale' ? { blueprintVersion: blueprint.version + 1 } : {}) } }); return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio-drafts') {
          nativeCreates += 1
          const payload = request.postDataJSON()
          expect(payload).toEqual({ processId: catalog[0].id, processVersion: catalog[0].version, blueprintVersion: templates[0].version, preflightToken: fixturePreflightToken })
          writes.push({ operation: 'mock-native-create', payload })
          if (creationOutcome === 'rejected' || creationOutcome === 'server-error') { await route.fulfill({ status: creationOutcome === 'rejected' ? rejectionStatus : 500, json: { error: 'Fixture API rejection.', code: 'FIXTURE_FAILURE' } }); return }
          if (creationOutcome === 'transport') { await route.abort('failed'); return }
          retained = retainedFixture(catalog[0], templates[0], creationOutcome === 'running' || creationOutcome === 'lost-running' ? 'running' : 'succeeded')
          if (creationOutcome === 'lost-running') { await route.abort('failed'); return }
          await route.fulfill({ json: retained.jobs[0] }); return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio-drafts/studio-fixture-retained/verify') {
          retainedVerifies += 1
          expect(request.postDataJSON()).toEqual({})
          writes.push({ operation: 'mock-retained-verify' })
          const source = [...originals, ...templates].find(blueprint => blueprint.id === retained.jobs[0].blueprintId && blueprint.version === retained.jobs[0].blueprintVersion)!
          retained = retainedFixture(catalog[0], source, 'succeeded')
          await route.fulfill({ json: retained.jobs[0] }); return
        }
        if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) await route.continue()
        else { forbiddenRequests.push(`${request.method()} ${url.pathname}`); await route.abort('blockedbyclient') }
      })
      await page.goto(`${frontend}/?theme=light&view=processes`)
      await uiExpect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toHaveText('Processes')
      const configurationStatus = page.locator(viewport.width === 390 ? '.mobile-configuration-status' : '.app-header-actions > .badge')
      await uiExpect(configurationStatus).toBeVisible()
      await uiExpect(configurationStatus).toHaveText('Generator configured')
      generatorReady = false
      await page.reload()
      await uiExpect(configurationStatus).toBeVisible()
      await uiExpect(configurationStatus).toHaveText('Generator not configured')
      await screenshot(page, `fixture-${viewport.width}-generator-unconfigured.png`)
      generatorReady = true
      await page.reload()
      await uiExpect(configurationStatus).toHaveText('Generator configured')
      checks.push(`${viewport.width}: configured and unconfigured generator status remains visible in the header`)
      await uiExpect(page.locator('.pc-table tbody tr').first()).toBeVisible()
      expect(catalogReads).toBeGreaterThan(0)
      await uiExpect(page.locator('.pc-table tbody tr').first().locator('[data-label="Blueprint"] > span')).toHaveText(templates[0].name)
      await uiExpect(page.locator('.pc-table tbody tr').first().locator('[data-label="Blueprint"] > span')).toHaveAttribute('title', templates[0].name)
      await uiExpect(page.locator('.pc-detail')).toHaveCount(0)
      await uiExpect(page.getByText(/Copilot Studio discovery/)).toHaveCount(0)
      await uiExpect(page.locator('.pc-heading p')).toHaveText(/^\d+ processes \/ \d+ registered workflows$/)
      await screenshot(page, `fixture-${viewport.width}-catalog.png`)
      await expectNoAccessibilityViolations(page, `${viewport.width}: process catalog list`)
      const processButton = page.locator('.pc-process-button').first()
      const processName = await processButton.locator('strong').innerText()
      await page.getByLabel('Search processes', { exact: true }).fill(processName)
      await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(1)
      await processButton.click()
      await uiExpect(page.locator('.process-catalog-view')).toHaveAttribute('data-presentation', 'overview')
      await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toHaveCount(0)
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveCount(0)
      await uiExpect(page.getByRole('region', { name: 'Intended outcome', exact: true })).toContainText(catalog[0].outcome.metric)
      await screenshot(page, `fixture-${viewport.width}-detail.png`)
      await expectNoAccessibilityViolations(page, `${viewport.width}: process overview`)
      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).not.toHaveValue('')
      await uiExpect(page.getByLabel('Outcome description', { exact: true })).not.toHaveValue('')
      await uiExpect(page.getByLabel('Outcome metric', { exact: true })).not.toHaveValue('')
      await page.getByLabel('Outcome metric', { exact: true }).scrollIntoViewIfNeeded()
      await screenshot(page, `fixture-${viewport.width}-outcome.png`)
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
      await uiExpect(page.getByRole('dialog')).toHaveCount(0)
      await openWorkflowsButton(page).click()
      await uiExpect(page.locator('.pc-workflows')).toContainText('Current fixture workflow')
      await uiExpect(page.locator('.pc-workflows')).not.toContainText('Older fixture workflow')
      await uiExpect(page.getByRole('navigation', { name: 'Blueprint views', exact: true }).getByRole('link', { name: /^Workflows/ })).toHaveText('Workflows1')
      await expectNoAccessibilityViolations(page, `${viewport.width}: process workflows`)
      await page.getByRole('region', { name: 'Other blueprint versions', exact: true }).getByRole('button', { name: `1 registered, open workflows for blueprint v${originals[0].version}`, exact: true }).click()
      await uiExpect(page.getByLabel('Blueprint revision', { exact: true })).toHaveValue(String(originals[0].version))
      await uiExpect(page.locator('.pc-workflows')).toContainText('Older fixture workflow')
      await uiExpect(page.locator('.pc-workflows')).not.toContainText('Current fixture workflow')
      await uiExpect(page.getByRole('button', { name: 'Register workflow link', exact: true })).toBeDisabled()
      await page.getByRole('button', { name: 'Open workflow details for Older fixture workflow', exact: true }).click()
      const workflowLocation = page.url()
      expect(new URL(workflowLocation).searchParams.get('environmentId')).toBe(fixtureScope.environmentId)
      expect(new URL(workflowLocation).searchParams.get('workflowId')).toBe(olderWorkflowId)
      expect(new URL(workflowLocation).searchParams.get('blueprintVersion')).toBe(String(originals[0].version))
      const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb', exact: true })
      await uiExpect(breadcrumb.getByRole('listitem')).toHaveText(['Processes', `${processName} (v${catalog[0].version})`, `Blueprint v${originals[0].version}`, 'Workflows', 'Older fixture workflow'])
      await page.reload()
      await uiExpect(page.getByRole('heading', { name: 'Older fixture workflow', exact: true })).toBeVisible()
      expect(page.url()).toBe(workflowLocation)
      const externalWorkflow = page.getByRole('link', { name: 'Open in Copilot Studio: Older fixture workflow', exact: true })
      await uiExpect(externalWorkflow).toHaveAttribute('href', catalog[0].workflows[1].url)
      await uiExpect(externalWorkflow).toHaveAttribute('rel', 'noopener noreferrer')
      await uiExpect(page.getByRole('region', { name: 'Workflow observation', exact: true })).toContainText('Unknown / unknown / unknown')
      await screenshot(page, `fixture-${viewport.width}-older-workflow.png`)
      await expectNoAccessibilityViolations(page, `${viewport.width}: workflow details`)
      await breadcrumb.getByRole('link', { name: 'Workflows', exact: true }).press('Enter')
      await uiExpect(page.locator('.pc-workflows')).toContainText('Older fixture workflow')
      await page.goBack()
      await uiExpect(page.getByRole('heading', { name: 'Older fixture workflow', exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Back to workflows', exact: true }).click()
      await breadcrumb.getByRole('link', { name: `${processName} (v${catalog[0].version})`, exact: true }).click()
      await uiExpect(page.getByRole('region', { name: 'Blueprint template', exact: true })).toContainText(`1 registered for blueprint v${originals[0].version}`)
      await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
      await uiExpect(page.locator('.pc-detail')).not.toContainText('read only')
      const originalProcess = structuredClone(catalog[0])
      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await page.getByLabel('Owner role', { exact: true }).fill('Owner edited while viewing an older blueprint')
      await page.getByLabel('Outcome metric', { exact: true }).fill('Metadata goal independent of source revision')
      await page.getByRole('button', { name: 'Save process', exact: true }).click()
      await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
      expect(catalog[0]).toMatchObject({ version: originalProcess.version + 1, ownerRole: 'Owner edited while viewing an older blueprint', workflows: originalProcess.workflows })
      expect(new URL(page.url()).searchParams.get('processVersion')).toBe(String(catalog[0].version))
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(originals[0].version))
      expect(new URL(page.url()).searchParams.get('view')).toBe('processes')
      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await page.getByLabel('Owner role', { exact: true }).fill('Metadata saved from the older-source Workflows page')
      await openWorkflowsButton(page).click()
      await uiExpect(page.locator('.pc-workflows')).toContainText('Older fixture workflow')
      await uiExpect(page.getByRole('button', { name: 'Register workflow link', exact: true })).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'Remove workflow link Older fixture workflow', exact: true })).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'Save process', exact: true })).toBeEnabled()
      await page.getByRole('button', { name: 'Save process', exact: true }).click()
      await uiExpect(page.locator('.pc-save-bar')).toHaveCount(0)
      expect(catalog[0]).toMatchObject({ version: originalProcess.version + 2, ownerRole: 'Metadata saved from the older-source Workflows page', workflows: originalProcess.workflows })
      expect(new URL(page.url()).searchParams.get('view')).toBe('workflows')
      expect(new URL(page.url()).searchParams.get('processVersion')).toBe(String(catalog[0].version))
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(originals[0].version))
      await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeDisabled()
      expect(metadataSaves).toHaveLength(2)
      expect(nativeCreates).toBe(0)
      expect(canonicalArtifactJson({ originals, templates })).toBe(sourceSnapshots)
      await screenshot(page, `fixture-${viewport.width}-older-source-metadata.png`)
      await page.getByRole('button', { name: 'Open current blueprint', exact: true }).click()
      await uiExpect(page.locator('.model-heading h2')).toHaveText(templates[0].name)
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(templates[0].version))
      await openBlueprintView(page, 'Workflows')
      await page.getByRole('button', { name: 'Register workflow link', exact: true }).click()
      await page.getByLabel('Workflow name', { exact: true }).fill('Pending current-source link')
      await page.getByLabel('Canonical Copilot Studio URL', { exact: true }).fill(fixtureUrl.replace('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444'))
      await page.getByRole('button', { name: 'Add link to changes', exact: true }).click()
      await page.getByRole('button', { name: 'Back to process', exact: true }).click()
      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await page.getByLabel('Owner role', { exact: true }).fill('Pending owner with a hidden workflow-link change')
      await openWorkflowsButton(page).click()
      await page.getByLabel('Blueprint revision', { exact: true }).selectOption(String(originals[0].version))
      await uiExpect(page.locator('.pc-workflows')).not.toContainText('Pending current-source link')
      await uiExpect(page.locator('#process-save-unavailable')).toContainText('Pending workflow-link changes require the current blueprint revision')
      await uiExpect(page.getByRole('button', { name: 'Save process', exact: true })).toBeDisabled()
      await page.locator('.pc-detail form').evaluate(element => (element as HTMLFormElement).requestSubmit())
      await page.getByRole('button', { name: 'Back to process', exact: true }).click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Pending owner with a hidden workflow-link change')
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toBeEnabled()
      await uiExpect(page.getByRole('button', { name: 'Save process', exact: true })).toBeDisabled()
      expect(metadataSaves).toHaveLength(2)
      await screenshot(page, `fixture-${viewport.width}-hidden-link-save-blocked.png`)
      await page.getByRole('button', { name: 'Open current blueprint', exact: true }).click()
      await openBlueprintView(page, 'Workflows')
      await uiExpect(page.locator('.pc-workflows')).toContainText('Pending current-source link')
      await uiExpect(page.getByRole('button', { name: 'Save process', exact: true })).toBeEnabled()
      const beforeDiscard = page.url()
      await page.getByRole('button', { name: 'Discard process changes', exact: true }).click()
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
      await uiExpect(page.locator('.pc-save-bar')).toHaveCount(0)
      await uiExpect(page.locator('.process-catalog-view')).toHaveAttribute('data-presentation', 'workflows')
      expect(page.url()).toBe(beforeDiscard)
      expect(catalog[0].workflows).toEqual(originalProcess.workflows)
      expect(metadataSaves).toHaveLength(2)
      await page.goto(`${frontend}/${navigationSearch({ view: 'processes', process: originalProcess, blueprint: originals[0] }, '?theme=light')}`)
      await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeDisabled()
      await uiExpect(page.locator('.pc-detail')).toContainText('Retained process revision / read only')
      // The note of a retained revision is a paragraph with a button, which wrap, and not a column as tall as the paragraph is wide.
      expect((await page.locator('.pc-revision-note').first().boundingBox())!.height, `the note of a retained revision is short at ${viewport.width}px`).toBeLessThan(140)
      await page.getByRole('button', { name: 'Open current revision', exact: true }).click()
      await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(originals[0].version))
      checks.push(`${viewport.width}: current process metadata saves increment only the process while retaining the older blueprint; Workflows saves preserve presentation; hidden link changes stay blocked and retained; confirmed discard preserves view and exact versions; old process revisions stay read-only`)
      for (const mismatch of [
        { environmentId: fixtureScope.environmentId, workflowId: '44444444-4444-4444-8444-444444444444', version: originals[0].version },
        { environmentId: '55555555-5555-4555-8555-555555555555', workflowId: olderWorkflowId, version: originals[0].version },
        { environmentId: fixtureScope.environmentId, workflowId: olderWorkflowId, version: templates[0].version },
      ]) {
        await page.goto(`${frontend}/${navigationSearch({ view: 'workflow', process: catalog[0], blueprint: { id: templates[0].id, version: mismatch.version }, workflow: { environmentId: mismatch.environmentId, workflowId: mismatch.workflowId } }, '?theme=light')}`)
        await uiExpect(page.getByRole('alert').filter({ hasText: 'Requested context unavailable.' })).toContainText('No other revision was substituted')
        await uiExpect(page.getByRole('link', { name: /^Open in Copilot Studio:/ })).toHaveCount(0)
        await uiExpect(page.locator('.pc-workflows')).toHaveCount(0)
      }
      checks.push(`${viewport.width}: current and retained workflow groups stay separate; exact environment, source version and workflow survive breadcrumbs, reload, back and summary counts; wrong identities fail without fallback`)
      for (const processReference of [undefined, catalog[0]]) {
        await page.goto(`${frontend}/${navigationSearch({ view: 'processes', process: processReference, blueprint: templates[0], nodeId: 'unknown-context-node' }, '?theme=light')}`)
        await uiExpect(page.locator('.process-catalog-view')).toHaveAttribute('data-presentation', processReference ? 'overview' : 'catalog')
        await uiExpect(page.getByRole('heading', { name: processReference ? processReference.name : 'Business process catalog', exact: true })).toBeVisible()
        await uiExpect(page.getByRole('alert').filter({ hasText: 'The requested node is not available' })).toHaveCount(0)
      }
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', process: catalog[0], blueprint: templates[0], nodeId: 'unknown-context-node' }, '?theme=light')}`)
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Requested context unavailable.' })).toContainText('The requested node is not available')
      await uiExpect(page.locator('.model-heading')).toHaveCount(0)
      await page.goto(`${frontend}/${navigationSearch({ view: 'workflows', process: catalog[0], blueprint: templates[0] }, '?theme=light')}`)
      await page.getByLabel('Blueprint revision', { exact: true }).selectOption(String(originals[0].version))
      for (const source of [templates[1], templates[0], originals[0]]) {
        const search = navigationSearch({ view: 'processes', blueprint: source, nodeId: source.nodes[0].id }, '?theme=light')
        await page.evaluate(search => {
          window.history.pushState(null, '', `${window.location.pathname}${search}`)
          window.dispatchEvent(new PopStateEvent('popstate'))
        }, search)
        await uiExpect(page.locator('.process-catalog-view')).toHaveAttribute('data-presentation', 'catalog')
        await processListButton(page, catalog[0].name).click()
        await uiExpect(page.getByRole('region', { name: 'Blueprint template', exact: true })).toContainText(`Source blueprint v${originals[0].version}`)
        const location = new URL(page.url()).searchParams
        expect(location.get('blueprintId')).toBe(originals[0].id)
        expect(location.get('blueprintVersion')).toBe(String(originals[0].version))
        expect(location.get('nodeId')).toBe(source.id === originals[0].id && source.version === originals[0].version ? source.nodes[0].id : null)
      }
      checks.push(`${viewport.width}: irrelevant unknown nodes never blank Processes; Design still rejects unknown nodes; remembered process source pins preserve nodes only for the identical blueprint revision`)
      await page.goto(`${frontend}/${navigationSearch({ view: 'processes', process: catalog[0], blueprint: templates[0] }, '?theme=light')}`)
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      await uiExpect(page.getByRole('navigation', { name: 'Blueprint views', exact: true }).getByRole('link', { name: 'Design', exact: true })).toHaveAttribute('aria-current', 'page')
      await uiExpect(breadcrumb).toContainText(processName)
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', process: { id: catalog[0].id, version: catalog[0].version }, blueprint: { id: templates[0].id, version: templates[0].version }, nodeId: templates[0].nodes[2].id }, '?theme=light')}`)
      await uiExpect(page.locator('.model-heading h2')).toHaveText(templates[0].name)
      const pinnedUrl = page.url()
      expect(new URL(pinnedUrl).searchParams.get('blueprintVersion')).toBe(String(templates[0].version))
      await page.reload()
      await uiExpect(page.locator('.model-heading h2')).toHaveText(templates[0].name)
      expect(page.url()).toBe(pinnedUrl)
      await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      await page.locator('.step-list-button').first().focus()
      await page.keyboard.press('Enter')
      if (viewport.width === 390) {
        await uiExpect(page.getByRole('button', { name: 'Step inspector', exact: true })).toBeFocused()
        await uiExpect(page.getByRole('button', { name: 'Step inspector', exact: true })).toHaveAttribute('aria-pressed', 'true')
      }
      await page.getByLabel('Step label', { exact: true }).fill('Retained unapplied step label')
      if (viewport.width === 390) await page.getByRole('button', { name: 'Process map', exact: true }).click()
      await page.locator('.step-list-button').nth(1).click()
      await uiExpect(page.getByLabel('Step label', { exact: true })).toHaveValue(templates[0].nodes[1].label)
      if (viewport.width === 390) await page.getByRole('button', { name: 'Process map', exact: true }).click()
      await page.locator('.step-list-button').first().click()
      await uiExpect(page.getByLabel('Step label', { exact: true })).toHaveValue('Retained unapplied step label')
      await uiExpect(page.locator('.save-state')).toHaveText('Saved')
      await page.getByRole('button', { name: 'Reset unapplied edits', exact: true }).click()
      await uiExpect(page.getByLabel('Step label', { exact: true })).toHaveValue(templates[0].nodes[0].label)
      await page.getByRole('tab', { name: 'Details', exact: true }).focus()
      await page.keyboard.press('ArrowRight')
      await uiExpect(page.locator('#sources-tab')).toHaveAttribute('aria-selected', 'true')
      await uiExpect(page.locator('#sources-tab')).toBeFocused()
      await page.keyboard.press('Home')
      await uiExpect(page.locator('#details-tab')).toHaveAttribute('aria-selected', 'true')
      if (viewport.width === 390) await page.getByRole('button', { name: 'Process map', exact: true }).click()
      const pinnedNodeIndex = templates[0].nodes.findIndex(node => node.id === new URL(pinnedUrl).searchParams.get('nodeId'))
      await page.locator('.step-list-button').nth(pinnedNodeIndex).click()
      if (viewport.width === 390) await page.getByRole('button', { name: 'Process map', exact: true }).click()
      await page.getByRole('button', { name: 'Stage overview', exact: true }).click()
      checks.push(`${viewport.width}: unapplied fields survive step changes without modifying the blueprint; reset and keyboard inspector tabs work`)
      await openWorkspaceView(page, 'Templates')
      await uiExpect(page.getByRole('heading', { name: /^Templates/ })).toBeVisible()
      expect(new URL(page.url()).searchParams.has('blueprintId')).toBe(false)
      expect(new URL(page.url()).searchParams.has('processId')).toBe(false)
      expect(new URL(page.url()).searchParams.has('nodeId')).toBe(false)
      await page.getByRole('button', { name: 'Return to blueprint', exact: true }).click()
      expect(page.url()).toBe(pinnedUrl)
      await openWorkspaceView(page, 'Templates')
      await page.goBack()
      await uiExpect(page.locator('.model-heading h2')).toHaveText(templates[0].name)
      expect(page.url()).toBe(pinnedUrl)
      await uiExpect(page.getByRole('navigation', { name: 'Blueprint views', exact: true }).getByRole('link', { name: 'Decision Lab', exact: true })).toBeVisible()
      await openWorkspaceView(page, 'Observations')
      await uiExpect(page.getByRole('heading', { name: 'Workspace observations', exact: true })).toBeVisible()
      await uiExpect(page.locator('.workspace-observations-heading')).toContainText('not evidence for a selected process')
      await uiExpect(page.getByText('Ready', { exact: true })).toHaveCount(0)
      expect(new URL(page.url()).searchParams.has('blueprintId')).toBe(false)
      await page.getByRole('button', { name: 'Return to blueprint', exact: true }).click()
      expect(page.url()).toBe(pinnedUrl)
      await uiExpect(breadcrumb).toContainText(processName)
      const sourcesButton = page.getByRole('button', { name: /^Sources/ })
      await sourcesButton.click()
      const drawer = page.getByRole('dialog')
      await uiExpect(drawer.getByRole('heading', { name: 'Blueprint sources', exact: true })).toBeVisible()
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toHaveCount(0)
      await uiExpect(drawer.getByRole('button', { name: /^Remove .* from generation inputs$/ })).toHaveCount(0)
      for (let move = 0; move < 8; move += 1) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[open]'))).toBe(true) }
      await page.keyboard.press('Escape')
      await uiExpect(sourcesButton).toBeFocused()
      await sourcesButton.click()
      await drawer.getByRole('button', { name: 'Stage for generation', exact: true }).click()
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toHaveValue(templates[0].name)
      await uiExpect(drawer.locator('#source-upload-limits')).toContainText('up to 5 documents / 50,000 characters total')
      if (templates[0].sources.length > MAX_DOCUMENTS) await uiExpect(drawer.getByRole('button', { name: 'Generate blueprint', exact: true })).toBeDisabled()
      for (const source of templates[0].sources.slice(4)) await drawer.getByRole('button', { name: `Remove ${source.title} from generation inputs`, exact: true }).click()
      await drawer.getByLabel('Upload requirement documents', { exact: true }).setInputFiles({ name: 'unsupported.rtf', mimeType: 'application/rtf', buffer: Buffer.from('fixture') })
      await uiExpect(drawer.getByRole('alert')).toContainText('only .txt, .md, .pdf, and .docx')
      await drawer.getByLabel('Upload requirement documents', { exact: true }).setInputFiles({ name: 'too-large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(200001, 'a') })
      await uiExpect(drawer.getByRole('alert')).toContainText('maximum file size')
      await drawer.getByRole('button', { name: `Remove ${templates[0].sources[0].title} from generation inputs`, exact: true }).click()
      await screenshot(page, `fixture-${viewport.width}-staging.png`)
      await page.keyboard.press('Escape')
      await sourcesButton.click()
      await uiExpect(drawer.locator('.document-row')).toHaveCount(templates[0].sources.length)
      await page.keyboard.press('Escape')
      expect(nativeCreates).toBe(0)
      checks.push(`${viewport.width}: exact reload/back context, independent Samples and workspace observations, source inspection/staging and modal focus`)

      await openBlueprintView(page, 'Workflows')
      await page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true }).click()
      const preflightDialog = page.getByRole('dialog')
      await uiExpect(preflightDialog.getByRole('region', { name: 'Included review roles', exact: true })).toBeVisible()
      await uiExpect(preflightDialog).toContainText('Cost unknown')
      await uiExpect(preflightDialog).toContainText('Target access is not yet verified')
      await uiExpect(preflightDialog.locator('.review-acknowledgement')).toContainText('Before New workflow')
      await uiExpect(preflightDialog.getByRole('button', { name: 'Confirm draft creation', exact: true })).toBeDisabled()
      expect(nativeCreates).toBe(0)
      await screenshot(page, `fixture-${viewport.width}-preflight.png`)
      preflightMode = 'blocked'
      await preflightDialog.getByRole('checkbox').check()
      await preflightDialog.getByRole('button', { name: 'Confirm draft creation', exact: true }).click()
      await uiExpect(preflightDialog.getByRole('alert')).toContainText('Creation blocked')
      expect(nativeCreates).toBe(0)
      await page.keyboard.press('Escape')
      preflightMode = 'ready'
      await page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true }).click()
      await preflightDialog.getByRole('checkbox').check()
      preflightMode = 'stale'
      await preflightDialog.getByRole('button', { name: 'Confirm draft creation', exact: true }).click()
      await uiExpect(preflightDialog.getByRole('alert')).toContainText('revision changed')
      expect(nativeCreates).toBe(0)
      await page.keyboard.press('Escape')
      preflightMode = 'ready'
      async function confirmCreation() {
        await page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true }).click()
        await preflightDialog.getByRole('checkbox').check()
        await preflightDialog.getByRole('button', { name: 'Confirm draft creation', exact: true }).click()
        await uiExpect(preflightDialog).toHaveCount(0)
      }
      for (const status of [400, 503]) {
        rejectionStatus = status
        creationOutcome = 'rejected'
        await confirmCreation()
        await uiExpect(page.getByRole('alert').filter({ hasText: 'Fixture API rejection.' })).toBeVisible()
        await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeEnabled()
      }
      const recheck = page.getByRole('button', { name: 'Recheck operation status', exact: true })
      const operationStatus = page.getByRole('region', { name: 'Copilot Studio operation status', exact: true })
      for (const outcome of ['transport', 'server-error'] as const) {
        creationOutcome = outcome
        await confirmCreation()
        await uiExpect(page.getByRole('alert').filter({ hasText: 'request outcome is unknown' })).toBeVisible()
        const attempts = nativeCreates
        if (outcome === 'transport') {
          await page.reload()
          await uiExpect(operationStatus).toContainText('previous native operation needs reconciliation')
        }
        historyComplete = false
        await recheck.click()
        await uiExpect(operationStatus).toContainText('Operation status remains unknown')
        historyComplete = true
        worker = { available: true, busy: true }
        await recheck.click()
        await uiExpect(operationStatus).toContainText('Operation status remains unknown')
        worker = { available: false, busy: false }
        await recheck.click()
        await uiExpect(operationStatus).toContainText('Operation status remains unknown')
        await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeDisabled()
        if (outcome === 'transport') await screenshot(page, `fixture-${viewport.width}-unknown-operation.png`)
        worker = { available: true, busy: false }
        await recheck.click()
        await uiExpect(recheck).toHaveCount(0)
        await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeEnabled()
        expect(nativeCreates).toBe(attempts)
      }
      for (const outcome of ['lost-running', 'running'] as const) {
        retained = emptyHistory()
        await page.getByRole('button', { name: 'Refresh generation history', exact: true }).click()
        creationOutcome = outcome
        await confirmCreation()
        const attempts = nativeCreates
        if (outcome === 'running') await page.getByRole('button', { name: 'Stop operation monitoring', exact: true }).click()
        else {
          await uiExpect(page.getByRole('alert').filter({ hasText: 'request outcome is unknown' })).toBeVisible()
          worker = { available: true, busy: true }
          await recheck.click()
          await uiExpect(operationStatus).toContainText('Fixture running observation')
        }
        await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeDisabled()
        if (outcome === 'lost-running') await page.getByRole('button', { name: 'Stop monitoring', exact: true }).click()
        expect(retained.jobs[0].status).toBe('running')
        await uiExpect(operationStatus).toContainText('Stopping monitoring does not cancel server work')
        retained = retainedFixture(catalog[0], templates[0], 'succeeded')
        worker = { available: true, busy: false }
        await recheck.click()
        await uiExpect(recheck).toHaveCount(0)
        await page.getByRole('button', { name: 'Refresh generation history', exact: true }).click()
        await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeEnabled()
        expect(nativeCreates).toBe(attempts)
      }
      checks.push(`${viewport.width}: definite 400/503 rejection releases the lock; lost/500 responses survive reload and require complete history plus available idle worker; stopped monitoring never cancels or resubmits`)
      creationOutcome = 'success'
      const createsBeforeSuccess = nativeCreates
      const readsBeforeSuccess = preflightReads
      await page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true }).click()
      await preflightDialog.getByRole('checkbox').check()
      await preflightDialog.getByRole('button', { name: 'Confirm draft creation', exact: true }).click()
      await uiExpect(preflightDialog).toHaveCount(0)
      await uiExpect.poll(() => nativeCreates).toBe(createsBeforeSuccess + 1)
      expect(preflightReads).toBe(readsBeforeSuccess + 2)
      checks.push(`${viewport.width}: modal open makes zero writes; blocked and stale confirmation rechecks make zero writes; explicit confirmation sends exact pins`)

      retained = retainedFixture(catalog[0], templates[0], 'failed')
      await page.getByRole('button', { name: 'Refresh generation history', exact: true }).click()
      await uiExpect(page.locator('.pc-history-list')).toContainText(`blueprint v${templates[0].version}`)
      await page.getByRole('button', { name: 'Verify retained draft', exact: true }).click()
      await uiExpect.poll(() => retainedVerifies).toBe(1)
      expect(nativeCreates).toBe(createsBeforeSuccess + 1)
      await uiExpect(page.locator('.pc-history-list')).toContainText('succeeded')
      expect(retained.jobs[0].blueprintVersion).toBe(templates[0].version)
      retained = retainedFixture(catalog[0], originals[0], 'failed')
      await page.getByRole('button', { name: 'Refresh generation history', exact: true }).click()
      await uiExpect(page.locator('.pc-history-list > li')).toHaveCount(0)
      await page.getByLabel('Blueprint revision', { exact: true }).selectOption(String(originals[0].version))
      await uiExpect(page.locator('.pc-history-list')).toContainText(`blueprint v${originals[0].version}`)
      await uiExpect(page.getByRole('button', { name: 'Verify retained draft', exact: true })).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeDisabled()
      await screenshot(page, `fixture-${viewport.width}-retained-history.png`)
      await page.getByLabel('Blueprint revision', { exact: true }).selectOption(String(templates[0].version))
      retained = retainedFixture(catalog[0], originals[0], 'running')
      await page.getByRole('button', { name: 'Refresh generation history', exact: true }).click()
      await page.getByRole('button', { name: 'Stop monitoring', exact: true }).click()
      await page.getByRole('button', { name: 'Resume monitoring', exact: true }).click()
      await page.getByRole('button', { name: 'Stop monitoring', exact: true }).click()
      await uiExpect(page.locator('.pc-history')).toContainText('does not cancel server work')
      await uiExpect(page.getByRole('button', { name: 'Resume monitoring', exact: true })).toBeVisible()
      historyMode = 'malformed'
      await page.getByRole('button', { name: 'Refresh generation history', exact: true }).click()
      await uiExpect(page.locator('.pc-history').getByRole('alert')).toContainText('History is unknown')
      await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeDisabled()
      checks.push(`${viewport.width}: recovery verifies only the retained current-source job; older-source history is filtered and read-only; process-wide pending monitoring is not cancellation; malformed history stays unknown`)

      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: originals[0].id, version: originals[0].version }, nodeId: originals[0].nodes[1].id }, '?theme=light')}`)
      await uiExpect(page.locator('.model-heading')).toContainText('Retained revision / read only')
      await uiExpect(page.locator('.model-heading')).toContainText(originals[0].summary)
      await page.reload()
      await uiExpect(page.locator('.model-heading')).toContainText(originals[0].summary)
      expect(new URL(page.url()).searchParams.get('nodeId')).toBe(originals[0].nodes[1].id)
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: originals[0].id, version: 999 } }, '?theme=light')}`)
      await uiExpect(page.getByRole('heading', { name: 'Requested revision unavailable', exact: true })).toBeVisible()
      await uiExpect(page.locator('.model-heading')).toHaveCount(0)
      await uiExpect(page.locator('.recovery-view')).toHaveCount(0)
      await screenshot(page, `fixture-${viewport.width}-missing-revision.png`)
      checks.push(`${viewport.width}: retained revision and optional node survive reload; missing revisions never select the first blueprint or sample`)

      await page.goto(`${frontend}/?theme=light&view=processes`)
      await page.locator('.pc-process-button').first().click()
      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await page.getByLabel('Owner role', { exact: true }).fill('Retained unsaved process owner')
      await openWorkspaceView(page, 'Templates')
      await page.locator('.template-card').getByRole('link', { name: templates[1].name, exact: true }).click()
      await uiExpect(page.locator('.template-association')).toContainText('Unbound template')
      await openWorkspaceView(page, 'Processes')
      await page.locator('.pc-process-button').first().click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Retained unsaved process owner')
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveCount(0)
      await uiExpect(page.locator('.pc-summary-facts')).toContainText([catalog[0].ownerRole, catalog[0].outcome.metric])
      checks.push(`${viewport.width}: template links do not overwrite unsaved process drafts or bind an unrelated blueprint; confirmed Cancel restores the read-only saved overview`)
      await page.getByRole('button', { name: 'Back to catalog', exact: true }).click()
      await page.getByRole('button', { name: 'New process', exact: true }).click()
      await page.getByLabel('Blueprint', { exact: true }).selectOption(templates[1].id)
      await page.getByLabel('Owner role', { exact: true }).fill('Unsaved template preview owner')
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      await uiExpect(page.locator('.model-heading h2')).toHaveText(templates[1].name)
      await uiExpect(page.locator('.template-association')).toContainText('Unbound template')
      await uiExpect(page.getByRole('heading', { name: 'Requested revision unavailable', exact: true })).toHaveCount(0)
      expect(new URL(page.url()).searchParams.has('processId')).toBe(false)
      await openWorkspaceView(page, 'Processes')
      await page.locator('.pc-process-button').filter({ has: page.locator('.pc-unsaved') }).click()
      await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(templates[1].id)
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Unsaved template preview owner')
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
      checks.push(`${viewport.width}: a new process previews its selected blueprint without a nonexistent process reference and retains its unsaved fields on return`)
      await page.getByLabel('Search processes', { exact: true }).fill(processName)
      await uiExpect(page.getByLabel('Search processes', { exact: true })).toHaveValue(processName)

      retained = emptyHistory()
      historyMode = 'ready'
      await page.goto(`${frontend}/?theme=light&view=processes`)
      await uiExpect(page.locator('.pc-table tbody tr').first()).toBeVisible()
      await openWorkspaceView(page, 'Templates')
      await page.getByRole('button', { name: 'New blueprint', exact: true }).click()
      // The consent note of the host generator keeps its disclosure, the checkbox that allows it and its field one above the other, as wide as the note, and no word of it is broken.
      await drawer.getByRole('radio', { name: /Copilot agent host/ }).check()
      const consent = drawer.locator('.boundary-note', { hasText: 'Document content is sent' })
      await uiExpect(consent).toBeVisible()
      await uiExpect(consent.getByLabel(/^Allow sending staged documents/)).toBeVisible()
      await expectStacked(consent, `the consent note at ${viewport.width}px`)
      await expectNoSplitWords(page, `the consent note at ${viewport.width}px`, 'dialog[open]')
      // At a short window, or at a zoom of 200%, the footer that holds the note leaves the body of the drawer room to be used, and scrolls when it has to.
      await page.setViewportSize({ width: 720, height: 540 })
      // Wait for the resize and dynamic viewport units to settle on hosted browsers.
      await uiExpect.poll(() => drawer.locator('.drawer-footer').evaluate(el => el.getBoundingClientRect().height)).toBeLessThanOrEqual(271)
      const [bodyBox, footerBox] = await Promise.all([drawer.locator('.drawer-body').boundingBox(), drawer.locator('.drawer-footer').boundingBox()])
      expect(bodyBox!.height, 'the body of the drawer keeps room at 720x540').toBeGreaterThan(150)
      expect(footerBox!.height, 'the footer of the drawer takes no more than half of 540px').toBeLessThanOrEqual(271)
      await page.setViewportSize(viewport)
      await drawer.getByRole('radio', { name: /Copilot Studio browser/ }).check()
      await drawer.getByLabel('Blueprint name', { exact: true }).fill('Preserve generation draft')
      const sourceText = '1. Read https://example.com/policy before review\n2. Compare Foo.Bar(value) => a proposed outcome'
      await drawer.getByLabel('Upload requirement documents', { exact: true }).setInputFiles({ name: 'business-prose.txt', mimeType: 'text/plain', buffer: Buffer.from(sourceText) })
      await uiExpect(drawer.locator('.document-row')).toHaveCount(1)
      await drawer.getByRole('button', { name: 'Add requirement text', exact: true }).click()
      await drawer.getByLabel('Document title', { exact: true }).fill('Unfinished source note')
      await drawer.getByLabel('Requirement text', { exact: true }).fill('1. Keep the original human-review boundary')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'New blueprint', exact: true }).click()
      const replacement = page.getByRole('dialog', { name: 'Replace generation inputs?', exact: true })
      await uiExpect(replacement).toContainText('unfinished requirement text')
      await replacement.getByRole('button', { name: 'Keep inputs', exact: true }).click()
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toHaveValue('Preserve generation draft')
      await uiExpect(drawer.getByLabel('Document title', { exact: true })).toHaveValue('Unfinished source note')
      await uiExpect(drawer.getByLabel('Requirement text', { exact: true })).toHaveValue('1. Keep the original human-review boundary')
      await drawer.getByRole('button', { name: 'Add document', exact: true }).click()
      await page.keyboard.press('Escape')
      await openWorkspaceView(page, 'Processes')
      await page.locator('.pc-process-button').first().click()
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      await sourcesButton.click()
      await drawer.getByRole('button', { name: 'Stage for generation', exact: true }).click()
      await uiExpect(replacement).toContainText('Replacement:')
      await screenshot(page, `fixture-${viewport.width}-replace-inputs.png`)
      await replacement.getByRole('button', { name: 'Keep inputs', exact: true }).click()
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toHaveValue('Preserve generation draft')
      await uiExpect(drawer.locator('.document-row')).toHaveCount(2)
      await drawer.getByRole('button', { name: 'Generate blueprint', exact: true }).click()
      await uiExpect.poll(() => generationSubmissions).toBe(1)
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toBeDisabled()
      await page.keyboard.press('Escape')
      await openWorkspaceView(page, 'Processes')
      await page.getByLabel('Search processes', { exact: true }).fill(processName)
      await page.locator('.pc-process-button').first().click()
      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await page.getByLabel('Owner role', { exact: true }).fill('Retain owner during background generation')
      await openWorkspaceView(page, 'Templates')
      await page.getByLabel('Search templates', { exact: true }).fill('equipment')
      await page.getByLabel('Filter templates by domain', { exact: true }).selectOption(templates[1].domain)
      await page.getByLabel('Filter templates by review status', { exact: true }).selectOption('draft')
      const workingUrl = page.url()
      await page.locator('.job-banner').click()
      finishGeneration = true
      await uiExpect(page.locator('.generation-complete-notice')).toContainText('Completed fixture blueprint is saved in Templates')
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toHaveValue('Preserve generation draft')
      await uiExpect(drawer.locator('.document-row')).toHaveCount(2)
      expect(new URL(page.url()).searchParams.get('view')).toBe('templates')
      expect(page.url()).toBe(workingUrl)
      await page.keyboard.press('Escape')
      await uiExpect(page.getByLabel('Search templates', { exact: true })).toHaveValue('equipment')
      await uiExpect(page.getByLabel('Filter templates by domain', { exact: true })).toHaveValue(templates[1].domain)
      await uiExpect(page.getByLabel('Filter templates by review status', { exact: true })).toHaveValue('draft')
      await screenshot(page, `fixture-${viewport.width}-background-complete.png`)
      await openWorkspaceView(page, 'Processes')
      await uiExpect(page.getByLabel('Search processes', { exact: true })).toHaveValue(processName)
      await page.locator('.pc-process-button').first().click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Retain owner during background generation')
      await page.locator('.generation-complete-notice').getByRole('button', { name: 'Open blueprint', exact: true }).click()
      await uiExpect(page.locator('.model-heading h2')).toHaveText('Completed fixture blueprint')
      expect(new URL(page.url()).searchParams.get('blueprintId')).toBe(`generated-${viewport.width}`)
      await page.getByRole('button', { name: 'New blueprint', exact: true }).click()
      await replacement.getByRole('button', { name: 'Keep inputs', exact: true }).click()
      await drawer.getByRole('button', { name: 'Extract steps', exact: true }).click()
      await uiExpect(page.locator('.model-heading h2')).toHaveText('Preserve generation draft')
      await uiExpect(page.locator('.blueprint-context-bar').getByText('New draft',{exact:true})).toBeVisible()
      await uiExpect(page.locator('#blueprint-revision')).toHaveCount(0)
      const extractedId = new URL(page.url()).searchParams.get('blueprintId')!
      const beforeTemplateUse = writes.length
      expect(templates.some(template => template.id === extractedId)).toBe(false)
      await uiExpect(page.getByRole('button', { name: 'Use template', exact: true })).toBeDisabled()
      await openWorkspaceView(page, 'Templates')
      await page.getByLabel('Search templates', { exact: true }).fill('')
      await page.getByLabel('Filter templates by domain', { exact: true }).selectOption('all')
      await page.getByLabel('Filter templates by review status', { exact: true }).selectOption('all')
      const extractedTemplate = page.getByRole('article', { name: 'Preserve generation draft', exact: true })
      await uiExpect(extractedTemplate.getByRole('button', { name: 'Use template', exact: true })).toBeDisabled()
      expect(writes).toHaveLength(beforeTemplateUse)
      await extractedTemplate.getByRole('link', { name: 'Preserve generation draft', exact: true }).click()
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await uiExpect.poll(() => localSaves.length).toBe(1)
      await uiExpect(page.locator('.save-state')).toHaveText('Saved')
      await uiExpect(page.getByRole('button', { name: 'Use template', exact: true })).toBeEnabled()
      await uiExpect(page.locator('#blueprint-revision')).toHaveCount(1)
      await uiExpect(page.locator('.blueprint-context-bar').getByText('New draft',{exact:true})).toHaveCount(0)
      expect(localSaves[0].sources.some(source => source.text === sourceText)).toBe(true)
      expect(localSaves[0].nodes.some(node => node.label.startsWith('Review source requirement on line'))).toBe(true)
      const savedSources = canonicalArtifactJson(templates)
      await openWorkspaceView(page, 'Templates')
      await uiExpect(extractedTemplate.getByRole('button', { name: 'Use template', exact: true })).toBeEnabled()
      await extractedTemplate.getByRole('button', { name: 'Use template', exact: true }).click()
      await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(extractedId)
      await uiExpect(page.getByLabel('Process name', { exact: true })).toHaveValue('Preserve generation draft')
      expect(writes).toHaveLength(beforeTemplateUse + 1)
      await page.getByLabel('Owner role', { exact: true }).fill('Saved template process owner')
      await page.getByLabel('Outcome description', { exact: true }).fill('Create a process from a saved reusable template.')
      await page.getByLabel('Outcome metric', { exact: true }).fill('Time to review the fixture process')
      await page.getByRole('button', { name: 'Save process', exact: true }).click()
      await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
      expect(catalog.find(record => record.blueprintId === extractedId)).toMatchObject({ version: 1, workflows: [] })
      expect(writes).toHaveLength(beforeTemplateUse + 2)
      expect(canonicalArtifactJson(templates)).toBe(savedSources)
      expect(localSaves).toHaveLength(1)
      await page.getByRole('button', { name: 'Back to catalog', exact: true }).click()
      await page.getByLabel('Search processes', { exact: true }).fill('Preserve generation draft')
      const extractedProcessRow = page.locator('.pc-table tbody tr').filter({ has: processListButton(page, 'Preserve generation draft') })
      await uiExpect(extractedProcessRow.locator('[data-label="Blueprint"] > span')).toHaveText('Preserve generation draft')
      await processListButton(page, 'Preserve generation draft').click()
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      checks.push(`${viewport.width}: unsaved extraction cannot be used from Design or Templates; explicit blueprint Save enables Use template; association creates only process metadata, with no extra source writes or name-based ownership labels`)
      await openWorkspaceView(page, 'Templates')
      await page.getByRole('button', { name: 'New blueprint', exact: true }).click()
      await replacement.getByRole('button', { name: 'Replace inputs', exact: true }).click()
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toHaveValue('')
      await uiExpect(drawer.locator('.document-row')).toHaveCount(0)
      await page.keyboard.press('Escape')
      checks.push(`${viewport.width}: generation inputs and unfinished text survive cancelled New/Stage replacements; background completion preserves process edits, filters, URL and open inputs until Open blueprint; URL-bearing local extraction saves through the shared validator`)
      await context.close()
    }

    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
    await context.routeWebSocket('**/*', socket => socket.close())
    const page = await context.newPage()
    page.on('pageerror', error => pageErrors.push(error.message))
    const templates = getSeedBlueprints()
    let catalog = initialProcessCatalog(templates)
    const workflowUrl = 'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222'
    const currentWorkflowUrl = workflowUrl.replace('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333')
    catalog[1] = { ...catalog[1], workflows: [
      { name: 'Fixture browser-verified draft', url: workflowUrl, blueprintVersion: 99, lifecycle: 'draft', verification: 'browser-verified', linkedAt: '2026-09-10T00:00:00.000Z' },
      { name: 'Fixture current browser-verified draft', url: currentWorkflowUrl, blueprintVersion: templates[1].version, lifecycle: 'draft', verification: 'browser-verified', linkedAt: '2026-09-12T00:00:00.000Z' },
    ] }
    let writeMode: 'conflict' | 'malformed' | 'success' = 'conflict'
    let readMode: 'success' | 'malformed' = 'success'
    let releaseCatalog: () => void = () => undefined
    const loadingGate = new Promise<void>(resolve => { releaseCatalog = resolve })
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== frontend) { forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
      if (request.method() === 'GET' && url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(templates) }); return }
      if (await mockBlueprintRevisionHistory(route, templates, catalog)) return
      const savedRevision = /^\/api\/(blueprints|processes)\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
      if (request.method() === 'GET' && savedRevision) {
        const snapshot = (savedRevision[1] === 'blueprints' ? templates : catalog).find(record => record.id === savedRevision[2] && record.version === Number(savedRevision[3]))
        await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'Revision unavailable.' } }); return
      }
      const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
      if (request.method() === 'GET' && history) { await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit: Number(url.searchParams.get('limit') ?? '50'), offset: Number(url.searchParams.get('offset') ?? '0'), total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return }
      if (url.pathname === '/api/process-catalog') {
        if (request.method() === 'GET') { await loadingGate; await route.fulfill({ json: readMode === 'success' ? catalog : { updated: false } }); return }
        if (request.method() === 'POST') {
          const payload = managedProcessSchema.parse(request.postDataJSON())
          writes.push(payload)
          if (writeMode === 'conflict') { await route.fulfill({ status: 409, json: { error: 'Process version is stale. Refresh to review the saved record.' } }); return }
          if (writeMode === 'malformed') { await route.fulfill({ json: { updated: false } }); return }
          const response = processSaveResponse(payload, catalog, templates)
          if ('id' in response.json) {
            const saved = response.json
            catalog = catalog.some(record => record.id === saved.id) ? catalog.map(record => record.id === saved.id ? saved : record) : [...catalog, saved]
          }
          await route.fulfill(response)
          return
        }
      }
      if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) await route.continue()
      else { forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient') }
    })

    await page.goto(`${frontend}/${navigationSearch({ view: 'processes', process: { id: catalog[0].id, version: catalog[0].version }, blueprint: { id: templates[0].id, version: templates[0].version } }, '?theme=light')}`)
    await uiExpect(page.locator('.pc-detail-heading h2')).toHaveText(catalog[0].name)
    await uiExpect(page.locator('.pc-detail-heading')).not.toContainText('New business process')
    await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeDisabled()
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
    await uiExpect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toContainText(catalog[0].name)
    expect(new URL(page.url()).searchParams.get('processId')).toBe(catalog[0].id)
    await page.getByRole('navigation', { name: 'Breadcrumb', exact: true }).getByRole('link', { name: `${catalog[0].name} (v${catalog[0].version})`, exact: true }).click()
    await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeDisabled()
    checks.push('A saved process retains its exact binding while the catalog loads; metadata editing remains disabled until a current catalog is available')
    await screenshot(page, 'fixture-loading.png')
    releaseCatalog()
    await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: 'Back to catalog', exact: true }).click()
    await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(3)
    await page.getByLabel('Search processes', { exact: true }).fill(catalog[1].businessArea)
    await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(1)
    await page.getByRole('button', { name: 'Clear process search', exact: true }).click()
    await page.getByLabel('Filter processes by workflow links').selectOption('linked')
    await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(1)
    await page.locator('.pc-process-button').click()
    await openWorkflowsButton(page).click()
    await uiExpect(page.locator('.pc-workflows')).toContainText('Browser-verified')
    await uiExpect(page.locator('.pc-workflows')).not.toContainText('Source blueprint v99')
    await uiExpect(page.getByRole('region', { name: 'Other blueprint versions', exact: true })).toContainText('Blueprint v99')
    await page.locator('.pc-workflows').scrollIntoViewIfNeeded()
    await screenshot(page, 'fixture-workflow-alignment.png')
    const alignedWorkflowLocation = page.url()
    await page.getByRole('button', { name: '1 registered, open workflows for blueprint v99', exact: true }).click()
    await uiExpect(page.getByRole('alert').filter({ hasText: 'Requested context unavailable.' })).toContainText('No other revision was substituted')
    await uiExpect(page.getByRole('link', { name: /^Open in Copilot Studio:/ })).toHaveCount(0)
    expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe('99')
    await page.goto(alignedWorkflowLocation)
    await page.getByRole('button', { name: 'Open workflow details for Fixture current browser-verified draft', exact: true }).click()
    const verifiedLink = page.getByRole('link', { name: 'Open in Copilot Studio: Fixture current browser-verified draft', exact: true })
    await uiExpect(verifiedLink).toHaveAttribute('href', currentWorkflowUrl)
    await uiExpect(verifiedLink).toHaveAttribute('rel', 'noopener noreferrer')
    await uiExpect(verifiedLink).toHaveText('Open in Copilot Studio')
    await openWorkspaceView(page, 'Processes')
    await page.getByLabel('Filter processes by workflow links').selectOption('unlinked')
    await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(2)
    await page.locator('.pc-process-button').first().click()
    await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
    await page.getByLabel('Owner role', { exact: true }).fill('Unsaved process owner')
    await page.getByLabel('Outcome description', { exact: true }).fill('Retain this intended outcome through conflicts.')
    await openWorkspaceView(page, 'Templates')
    await openWorkspaceView(page, 'Processes')
    await uiExpect(page.getByLabel('Filter processes by workflow links')).toHaveValue('unlinked')
    await page.locator('.pc-process-button').first().click()
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Unsaved process owner')
    await page.getByRole('button', { name: 'Save process', exact: true }).click()
    await uiExpect(page.getByRole('alert').filter({ hasText: 'version is stale' })).toBeVisible()
    await uiExpect(page.getByLabel('Outcome description', { exact: true })).toHaveValue('Retain this intended outcome through conflicts.')
    writeMode = 'malformed'
    await page.getByRole('button', { name: 'Save process', exact: true }).click()
    await uiExpect(page.getByRole('alert').filter({ hasText: 'invalid process record' })).toBeVisible()
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Unsaved process owner')
    catalog[0] = { ...catalog[0], version: catalog[0].version + 1 }
    await page.getByRole('button', { name: 'Back to catalog', exact: true }).click()
    await page.getByRole('button', { name: 'Refresh process catalog', exact: true }).click()
    await uiExpect(page.locator('.pc-list')).toHaveAttribute('aria-busy', 'false')
    await page.locator('.pc-process-button').first().click()
    await uiExpect(page.getByRole('alert').filter({ hasText: 'differs from your edit base' })).toBeVisible()
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Unsaved process owner')
    await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
    await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Unsaved process owner')
    await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveCount(0)
    await uiExpect(page.locator('.pc-summary-facts').first()).toContainText(catalog[0].ownerRole)
    checks.push('Fixture edits survive workspace navigation, HTTP 409, false update acknowledgements, refresh, and cancelled discard; confirmed discard returns to the saved overview')

    await openWorkflowsButton(page).click()
    await page.getByRole('button', { name: 'Register workflow link', exact: true }).click()
    await page.getByLabel('Workflow name', { exact: true }).fill('Fixture registered workflow')
    await page.getByLabel('Canonical Copilot Studio URL', { exact: true }).fill('https://example.com/not-studio')
    await uiExpect(page.getByLabel('Workflow lifecycle', { exact: true })).toHaveValue('unknown')
    await uiExpect(page.getByLabel('Workflow blueprint version', { exact: true })).toHaveValue(String(templates[0].version))
    await uiExpect(page.getByLabel('Workflow blueprint version', { exact: true })).toHaveJSProperty('readOnly', true)
    const writesBeforeLink = writes.length
    await page.getByRole('button', { name: 'Add link to changes', exact: true }).click()
    await uiExpect(page.getByRole('alert').filter({ hasText: 'canonical Copilot Studio workflow URL' })).toBeVisible()
    expect(writes).toHaveLength(writesBeforeLink)
    await page.setViewportSize({ width: 390, height: 844 })
    await screenshot(page, 'fixture-390-link-validation.png')
    await page.getByLabel('Canonical Copilot Studio URL', { exact: true }).fill(workflowUrl)
    await page.getByRole('button', { name: 'Add link to changes', exact: true }).click()
    await uiExpect(page.locator('.pc-workflows')).toContainText('User-linked')
    await uiExpect(page.locator('.pc-workflows')).toContainText('Status unknown')
    writeMode = 'success'
    await page.getByRole('button', { name: 'Save process', exact: true }).click()
    await uiExpect(page.locator('.pc-save-bar')).toHaveCount(0)
    expect(catalog[0].workflows[0].verification).toBe('user-linked')
    expect(catalog[0].workflows[0].url).toBe(workflowUrl)
    {
      const env = workflowUrl.split('/')[4]
      const selected = currentWorkflowUrl.split('/').at(-1)!
      const calls: string[] = []
      let key = 'first'
      let reassigned = false
      let hidden = false
      await page.route('**/api/companies', route => route.fulfill({ json: {
        companies: reassigned ? [{id:'south',name:'South'}] : [],
        adoptions: reassigned ? [{processId:catalog[0].id,companyId:'south'}] : [],
      } }))
      await page.route('**/api/studio/connection', route => route.fulfill({ json: {
        transport:'mcp', bridgeVersion:'test', ring:'test', signedIn:true, signingIn:false,
        account:'demo@example.org', signInKey:key, ready:true, contractVerified:true,
        environment:{id:env,name:'Demo'}, onlineToolCount:12, checkedAt:new Date().toISOString(),
      } }))
      await page.route('**/api/studio/mcp/inventory*', route => {
        const req = route.request()
        calls.push([req.method(),new URL(req.url()).search,req.headers()['x-composer-sign-in']].join(' '))
        return route.fulfill({ json: { environmentId:env, environmentName:'Demo', truncated:true, skippedEntries:1,
          unregisteredCount:1, checkedAt:new Date().toISOString(), workflows:[
            ...hidden ? [] : [{workflowId:workflowUrl.split('/').at(-1),name:'Supplier review',lifecycle:'draft',registered:true}],
            {workflowId:selected,name:'Supplier review',lifecycle:'published',registered:true},
            {workflowId:'bad-id',name:'Other task',lifecycle:'unknown',registered:false},
          ] } })
      })
      await page.getByRole('button', { name:'Register workflow link', exact:true }).click()
      const picker = page.getByRole('region',{name:'Studio discovery'})
      const discover = picker.getByRole('button',{name:'Find workflows in Studio'})
      await discover.click()
      await uiExpect(picker).toContainText('Some workflows may be missing')
      await uiExpect(picker.getByRole('button',{name:/Linked here/})).toBeDisabled()
      await uiExpect(picker).toContainText('Name differs')
      await uiExpect(picker.getByRole('button',{name:/Other task/})).toBeDisabled()
      const pick = picker.getByRole('button',{name:/Linked elsewhere/})
      await uiExpect(pick).toBeEnabled()
      key = 'second'
      await pick.click()
      await uiExpect(picker.getByRole('alert')).toBeVisible()
      await uiExpect(page.getByLabel('Workflow name',{exact:true})).toHaveValue('')
      await discover.click()
      await picker.getByLabel('Search by name or ID').fill(selected)
      await uiExpect(picker.getByRole('button',{name:/Supplier review/})).toHaveCount(1)
      await screenshot(page,'fixture-390-discovery.png')
      await pick.click()
      await uiExpect(page.getByLabel('Workflow name',{exact:true})).toHaveValue('Supplier review')
      await uiExpect(page.getByLabel('Workflow lifecycle',{exact:true})).toHaveValue('published')
      await uiExpect(page.getByLabel('Canonical Copilot Studio URL',{exact:true})).toHaveJSProperty('readOnly',true)
      expect(calls).toEqual(['first','second'].map(k=>'GET ?environmentId='+env+' '+k))
      const savedBefore = writes.length
      const add = page.getByRole('button',{name:'Add link to changes',exact:true})
      for (const change of ['session','company']) {
        if (change==='session') key='third'
        else reassigned=true
        await add.click()
        await uiExpect(page.getByRole('alert').filter({hasText:'Could not confirm the same Studio account'})).toBeVisible()
        await uiExpect(page.getByLabel('Workflow name',{exact:true})).toHaveValue('')
        expect(writes).toHaveLength(savedBefore)
        reassigned=false
        hidden=true
        await discover.click()
        await uiExpect(picker.getByText('Local links outside these results · 1')).toBeVisible()
        await picker.locator('summary').click()
        await uiExpect(picker).toContainText('Fixture registered workflow')
        hidden=false
        await pick.click()
        await uiExpect(page.getByLabel('Workflow name',{exact:true})).toHaveValue('Supplier review')
      }
      await page.getByRole('button',{ name:'Add link to changes',exact:true }).click()
      await page.getByRole('button',{ name:'Save process',exact:true }).click()
      await uiExpect(page.locator('.pc-save-bar')).toHaveCount(0)
      expect(catalog[0].workflows[1]).toMatchObject({verification:'user-linked',url:currentWorkflowUrl.replace('.preview','')})
      await page.getByRole('button',{ name:'Remove workflow link Supplier review',exact:true }).click()
      await page.unroute('**/api/companies')
      await page.unroute('**/api/studio/connection')
      await page.unroute('**/api/studio/mcp/inventory*')
    }
    await page.getByRole('button', { name: 'Remove workflow link Fixture registered workflow', exact: true }).click()
    await page.getByRole('button', { name: 'Save process', exact: true }).click()
    await uiExpect(page.locator('.pc-save-bar')).toHaveCount(0)
    expect(catalog[0].workflows).toEqual([])
    checks.push('Canonical link validation, unknown lifecycle, user-linked provenance, and whole-record link removal use mocked POST only')

    await openWorkspaceView(page, 'Processes')
    await page.getByRole('button', { name: 'New process', exact: true }).click()
    await page.getByLabel('Blueprint', { exact: true }).selectOption(templates[2].id)
    await page.getByLabel('Process name', { exact: true }).fill('Isolated UI test process')
    await page.getByLabel('Business area', { exact: true }).fill('UI test business area')
    await page.getByLabel('Owner role', { exact: true }).fill('UI test process owner')
    await uiExpect(page.getByLabel('Outcome metric', { exact: true })).toHaveValue('')
    await page.getByLabel('Outcome description', { exact: true }).fill('A user-entered intended outcome for an isolated UI test.')
    await page.getByLabel('Outcome metric', { exact: true }).fill('Time to review the synthetic test request')
    await page.getByLabel('Outcome direction', { exact: true }).selectOption('reduce')
    await screenshot(page, 'fixture-390-new-process.png')
    await page.getByRole('button', { name: 'Save process', exact: true }).click()
    await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
    const created = catalog.find(record => record.name === 'Isolated UI test process')!
    expect(created.id).toMatch(/^process-[0-9a-f-]{36}$/)
    expect(created.version).toBe(1)
    expect(created.blueprintId).toBe(templates[2].id)
    expect(created.workflows).toEqual([])
    checks.push('New process starts with empty metrics and links, uses a selected blueprint and UUID, and saves only to the fixture catalog')

    readMode = 'malformed'
  await page.getByRole('button', { name: 'Back to catalog', exact: true }).click()
    await page.getByRole('button', { name: 'Refresh process catalog', exact: true }).click()
    await uiExpect(page.getByRole('alert').filter({ hasText: 'invalid process catalog' })).toBeVisible()
  await uiExpect(processListButton(page, created.name)).toBeVisible()
    await screenshot(page, 'fixture-390-read-error.png')
    readMode = 'success'
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await uiExpect(page.getByRole('alert').filter({ hasText: 'invalid process catalog' })).toHaveCount(0)
    await uiExpect(page.getByRole('button', { name: 'Refresh process catalog', exact: true })).toBeEnabled()
    await page.getByLabel('Search processes', { exact: true }).fill('No matching fixture')
    await uiExpect(page.getByRole('heading', { name: 'No matching processes', exact: true })).toBeVisible()
    checks.push('Malformed reads retain the last loaded record; retry recovers and empty search is explicit')
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    expect(liveApiErrors).toEqual([])
    await context.close()
  } catch (error) {
    failure = error
  } finally {
    await browser.close()
    await frontendServer.close()
    await writeFile(join(artifacts, 'results.json'), JSON.stringify({ checks, layouts, mockedWrites: writes.length, pageErrors, forbiddenRequests, liveApiErrors, failure: failure instanceof Error ? failure.message : failure ? String(failure) : null }, null, 2))
  }
  console.log(JSON.stringify({ artifacts, checks, mockedWrites: writes.length, pageErrors, forbiddenRequests, liveApiErrors }, null, 2))
  if (failure) throw failure
  // This test takes about 100 s on a CI runner and about 180 s on a busy developer machine, so it shares the 300 s limit of the longest test in this file.
}, 300_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('keeps App status, node navigation, and deferred catalog actions tied to the exact context', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'process-app-context-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'),
    plugins: [react(), {
      name: 'process-app-context-fixture',
      resolveId: id => id === '\0process-app-context-fixture' ? id : undefined,
      load: id => id === '\0process-app-context-fixture' ? `
        import { createElement } from 'react';
        import { createRoot } from 'react-dom/client';
        import App from '/src/App.tsx';
        import '/src/index.css';
        createRoot(document.getElementById('root')).render(createElement(App));
      ` : undefined,
      transformIndexHtml: html => html.replace('/src/main.tsx', '/@id/__x00__process-app-context-fixture'),
    }],
    server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error',
  })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  const writes: ManagedProcess[] = []
  const checks: string[] = []
  const responseReleases: (() => void)[] = []
  function holdResponse() {
    let release: () => void = () => undefined
    const promise = new Promise<void>(resolve => { release = resolve })
    responseReleases.push(release)
    return { promise, release }
  }
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      const originals = getSeedBlueprints()
      const source = originals[0]
      const templates = originals.map((blueprint, index) => index === 0 ? { ...blueprint, version: blueprint.version + 1, reviewStatus: 'draft' as const } : blueprint)
      const current = templates[0]
      const catalog = initialProcessCatalog(templates)
      const processSnapshots = catalog.map(record => structuredClone(record))
      const sourceSnapshot = canonicalArtifactJson({ originals, templates })
      let bootstrapMode: 'ready' | 'missing' | 'unavailable' = 'ready'
      let catalogUnavailable = false
      let catalogGate: ReturnType<typeof holdResponse> | undefined
      let saveGate: ReturnType<typeof holdResponse> | undefined
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === frontend) {
          if (request.method() === 'GET' && url.pathname === '/api/bootstrap') {
            await route.fulfill(bootstrapMode === 'unavailable' ? { status: 503, json: { error: 'Current blueprint listing unavailable.' } }
              : { json: bootstrapFixture(bootstrapMode === 'missing' ? templates.filter(blueprint => blueprint.id !== source.id) : templates) })
            return
          }
          if (request.method() === 'GET' && url.pathname === '/api/process-catalog') {
            await catalogGate?.promise
            await route.fulfill(catalogUnavailable ? { status: 503, json: { error: 'Process catalog temporarily unavailable.' } } : { json: catalog })
            return
          }
          if (request.method() === 'POST' && url.pathname === '/api/process-catalog') {
            const payload = managedProcessSchema.parse(request.postDataJSON())
            const response = processSaveResponse(payload, catalog, templates)
            writes.push(payload)
            await saveGate?.promise
            if ('id' in response.json) {
              const saved = response.json
              const index = catalog.findIndex(record => record.id === saved.id)
              if (index === -1) catalog.push(saved)
              else catalog[index] = saved
              processSnapshots.push(structuredClone(saved))
            }
            await route.fulfill(response); return
          }
          if (request.method() === 'GET' && /^\/api\/blueprints\/[^/]+\/revisions$/.test(url.pathname) && bootstrapMode !== 'ready') {
            await route.fulfill({ status: 503, json: { error: 'Current revision history unavailable.' } }); return
          }
          if (await mockBlueprintRevisionHistory(route, [...originals, ...templates], catalog)) return
          const revision = /^\/api\/(blueprints|processes)\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
          if (request.method() === 'GET' && revision) {
            const snapshot = (revision[1] === 'blueprints' ? [...originals, ...templates] : processSnapshots).find(record => record.id === revision[2] && record.version === Number(revision[3]))
            await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'Exact revision unavailable.' } }); return
          }
          const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
          if (request.method() === 'GET' && history && catalog.some(record => record.id === history[1])) {
            await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit: Number(url.searchParams.get('limit') ?? '50'), offset: Number(url.searchParams.get('offset') ?? '0'), total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return
          }
          if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
        }
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await context.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      const assertUnknownReadOnly = async () => {
        await uiExpect(page.locator('.model-heading')).toContainText('Current blueprint status unknown / read only')
        await uiExpect(page.locator('.model-heading')).not.toContainText('Retained revision')
        await uiExpect(page.locator('.save-state')).toHaveText('Current blueprint status unknown')
        await uiExpect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
        await uiExpect(page.getByRole('button', { name: /^(Mark reviewed|Reviewed)$/ })).toBeDisabled()
        if (viewport.width === 390) await page.getByRole('button', { name: 'Step inspector', exact: true }).click()
        await uiExpect(page.getByLabel('Step label', { exact: true })).toBeDisabled()
        await uiExpect(page.getByLabel('Responsible role', { exact: true })).toBeDisabled()
        await uiExpect(page.locator('.node-inspector textarea')).toBeDisabled()
        await uiExpect(page.getByRole('button', { name: 'Apply edits', exact: true })).toBeDisabled()
      }
      const refreshBlueprintListing = async () => {
        await openWorkspaceView(page, 'Observations')
        const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/bootstrap')
        await page.getByRole('button', { name: 'Refresh observations', exact: true }).click()
        await response
        await uiExpect(page.getByRole('button', { name: 'Refresh observations', exact: true })).toBeEnabled()
        await page.getByRole('button', { name: 'Return to blueprint', exact: true }).click()
      }
      for (const mode of ['unavailable', 'missing'] as const) {
        bootstrapMode = mode
        await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: source, nodeId: source.nodes[1].id }, '?theme=light')}`)
        await assertUnknownReadOnly()
        expect(new URL(page.url()).searchParams.get('nodeId')).toBe(source.nodes[1].id)
        bootstrapMode = 'ready'
        await refreshBlueprintListing()
        await uiExpect(page.locator('.model-heading')).toContainText('Retained revision / read only')
        await uiExpect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
        checks.push(`${viewport.width}: ${mode} bootstrap keeps exact sources read-only without claiming history until the current blueprint is known`)
      }
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: current }, '?theme=light')}`)
      await uiExpect(page.getByRole('button', { name: 'Mark reviewed', exact: true })).toBeEnabled()
      bootstrapMode = 'missing'
      await refreshBlueprintListing()
      await assertUnknownReadOnly()
      bootstrapMode = 'ready'
      await refreshBlueprintListing()
      await uiExpect(page.locator('.save-state')).toHaveText('Saved')
      await uiExpect(page.getByRole('button', { name: 'Mark reviewed', exact: true })).toBeEnabled()
      checks.push(`${viewport.width}: a previously saved source missing from a refreshed listing becomes read-only and recovers without a false retained label`)

      const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb', exact: true })
      const invalidNode = 'unknown-context-node'
      for (const view of ['workflows', 'decision-lab'] as const) {
        for (const nodeId of [invalidNode, current.nodes[2].id]) {
          await page.goto(`${frontend}/${navigationSearch({ view, process: catalog[0], blueprint: current, nodeId }, '?theme=light')}`)
          if (view === 'workflows') await uiExpect(page.getByRole('region', { name: 'Blueprint workflows', exact: true })).toBeVisible()
          else await uiExpect(page.getByRole('heading', { name: 'Decision Lab is not connected', exact: true })).toBeVisible()
          await uiExpect(page.getByRole('alert').filter({ hasText: 'The requested node is not available' })).toHaveCount(0)
          const expectedNode = nodeId === invalidNode ? current.nodes[0] : current.nodes[2]
          const designLink = page.getByRole('navigation', { name: 'Blueprint views', exact: true }).getByRole('link', { name: 'Design', exact: true })
          const blueprintBreadcrumb = breadcrumb.getByRole('link', { name: `Blueprint v${current.version}`, exact: true })
          expect(new URL((await designLink.getAttribute('href'))!, frontend).searchParams.get('nodeId')).toBe(expectedNode.id)
          expect(new URL((await blueprintBreadcrumb.getAttribute('href'))!, frontend).searchParams.get('nodeId')).toBe(expectedNode.id)
          await (view === 'workflows' ? blueprintBreadcrumb : designLink).click()
          await uiExpect(page.locator('.model-heading h2')).toHaveText(current.name)
          await uiExpect(page.locator('.node-inspector h3')).toHaveText(expectedNode.label)
          expect(new URL(page.url()).searchParams.get('nodeId')).toBe(expectedNode.id)
          expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(current.version))
        }
      }
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', process: catalog[0], blueprint: current, nodeId: invalidNode }, '?theme=light')}`)
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Requested context unavailable.' })).toContainText('The requested node is not available')
      expect(new URL(page.url()).searchParams.get('nodeId')).toBe(invalidNode)
      const unavailableWorkflows = page.getByRole('navigation', { name: 'Blueprint views', exact: true }).getByRole('button', { name: 'Workflows', exact: true })
      await uiExpect(unavailableWorkflows).toBeDisabled()
      await uiExpect(unavailableWorkflows).toHaveAttribute('aria-describedby', 'template-association-note')
      await uiExpect(unavailableWorkflows).toHaveAccessibleDescription('Workflows unavailable for the requested context.')
      await uiExpect(page.locator('#template-association-note')).toBeVisible()
      await page.screenshot({ path: join(artifacts, `invalid-node-${viewport.width}.png`) })
      const processBreadcrumb = breadcrumb.getByRole('link', { name: `${catalog[0].name} (v${catalog[0].version})`, exact: true })
      expect(new URL((await processBreadcrumb.getAttribute('href'))!, frontend).searchParams.has('nodeId')).toBe(false)
      await processBreadcrumb.click()
      await uiExpect(page.getByRole('button', { name: 'Open blueprint', exact: true })).toBeVisible()
      expect(new URL(page.url()).searchParams.has('nodeId')).toBe(false)
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', process: catalog[0], blueprint: source, nodeId: source.nodes[1].id }, '?theme=light')}`)
      await uiExpect(page.locator('.model-heading')).toContainText('Retained revision / read only')
      const retainedLocation = page.url()
      await openWorkspaceView(page, 'Templates')
      await page.getByRole('button', { name: 'Return to blueprint', exact: true }).click()
      await uiExpect(page).toHaveURL(retainedLocation)
      await uiExpect(page.locator('.model-heading')).toContainText('Retained revision / read only')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.goto(`${frontend}/${navigationSearch({ view: 'processes', process: catalog[0], blueprint: current, nodeId: invalidNode }, '?theme=light')}`)
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      await uiExpect(page.locator('.node-inspector h3')).toHaveText(current.nodes[0].label)
      expect(new URL(page.url()).searchParams.get('nodeId')).toBe(current.nodes[0].id)
      checks.push(`${viewport.width}: generated Design links normalize only known missing nodes, preserve valid pins, and leave invalid direct URLs diagnostic; process breadcrumbs clear nodes and disabled Workflows has a visible description`)

      const base = catalog[0]
      await page.goto(`${frontend}/${navigationSearch({ view: 'processes', process: base, blueprint: source }, '?theme=light')}`)
      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await page.getByLabel('Owner role', { exact: true }).fill('Accepted while Design is open')
      saveGate = holdResponse()
      const beforeSave = writes.length
      await page.getByRole('button', { name: 'Save process', exact: true }).click()
      await uiExpect.poll(() => writes.length).toBe(beforeSave + 1)
      const acceptedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/process-catalog' && response.request().method() === 'POST')
      const designOpened = page.waitForURL(url => url.searchParams.get('view') === 'blueprint', { waitUntil: 'commit' })
      const openingDesign = page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      await designOpened
      const designLocation = new URL(page.url())
      const historyLength = await page.evaluate(() => window.history.length)
      expect(designLocation.searchParams.get('processVersion')).toBe(String(base.version))
      saveGate.release()
      await openingDesign
      expect(await (await acceptedResponse).json()).toMatchObject({ id: base.id, version: base.version + 1, ownerRole: 'Accepted while Design is open' })
      await uiExpect(page.locator('#view-panel-processes .pc-notice')).toContainText(`${base.name} saved at process version ${base.version + 1}.`)
      designLocation.searchParams.set('processVersion', String(base.version + 1))
      await uiExpect(page).toHaveURL(designLocation.href)
      await uiExpect(breadcrumb).toContainText(`${base.name} (v${base.version + 1})`)
      expect(await page.evaluate(() => window.history.length)).toBe(historyLength)
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(source.version))
      await breadcrumb.getByRole('link', { name: `${base.name} (v${base.version + 1})`, exact: true }).click()
      await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
      await uiExpect(page.locator('.pc-summary-facts').filter({ has: page.getByText('Owner role', { exact: true }) })).toContainText('Accepted while Design is open')
      await uiExpect(page.locator('.pc-detail')).not.toContainText('Retained process revision / read only')
      checks.push(`${viewport.width}: a late accepted metadata save replaces the same-process Design version in place and retains the exact older blueprint`)

      await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
      await page.getByLabel('Owner role', { exact: true }).fill('Accepted after selecting another process')
      saveGate = holdResponse()
      await page.getByRole('button', { name: 'Save process', exact: true }).click()
      await uiExpect.poll(() => writes.length).toBe(beforeSave + 2)
      await openWorkspaceView(page, 'Processes')
      await processListButton(page, catalog[1].name).click()
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      const otherLocation = page.url()
      saveGate.release()
      await uiExpect(page.locator('#view-panel-processes .pc-table')).toContainText('Accepted after selecting another process')
      expect(page.url()).toBe(otherLocation)
      expect(new URL(page.url()).searchParams.get('processId')).toBe(catalog[1].id)
      await uiExpect(page.locator('.model-heading h2')).toHaveText(templates[1].name)
      checks.push(`${viewport.width}: a late save for another process updates its catalog record without changing the selected Design context`)

      catalogGate = holdResponse()
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: source }, '?theme=light')}`)
      await page.getByRole('button', { name: 'Use template', exact: true }).click()
      await openWorkspaceView(page, 'Templates')
      const beforeTemplateUse = writes.length
      catalogGate.release()
      await uiExpect(page.locator('#view-panel-processes .pc-list')).toHaveAttribute('aria-busy', 'false')
      await uiExpect(page.locator('#view-panel-processes .pc-unsaved')).toHaveCount(0)
      expect(new URL(page.url()).searchParams.get('view')).toBe('templates')
      await openWorkspaceView(page, 'Processes')
      await uiExpect(page.locator('.pc-detail-heading')).toContainText('New business process')
      await uiExpect(page.getByLabel('Process name', { exact: true })).toHaveValue(source.name)
      await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(source.id)
      for (const label of ['Owner role', 'Outcome description', 'Outcome metric']) await uiExpect(page.getByLabel(label, { exact: true })).toHaveValue('')
      const draftId = new URL(page.url()).searchParams.get('processId')
      expect(draftId).toMatch(/^process-[0-9a-f-]{36}$/)
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(source.version))
      expect(catalog.some(record => record.id === draftId)).toBe(false)
      await page.getByLabel('Owner role', { exact: true }).fill('Retained template request owner')
      await openWorkspaceView(page, 'Templates')
      await openWorkspaceView(page, 'Processes')
      await uiExpect(page.locator('.pc-unsaved')).toHaveCount(1)
      await page.locator('.pc-process-button').filter({ has: page.locator('.pc-unsaved') }).click()
      expect(new URL(page.url()).searchParams.get('processId')).toBe(draftId)
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Retained template request owner')
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      expect(new URL(page.url()).searchParams.get('blueprintId')).toBe(source.id)
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(source.version))
      expect(new URL(page.url()).searchParams.has('processId')).toBe(false)
      await page.locator('.model-command-bar').getByRole('button', { name: /^Sources/ }).click()
      const drawer = page.getByRole('dialog')
      await uiExpect(drawer.locator('.document-row')).toHaveCount(source.sources.length)
      for (const document of source.sources) await uiExpect(drawer).toContainText(document.title)
      expect(writes).toHaveLength(beforeTemplateUse)
      expect(canonicalArtifactJson({ originals, templates })).toBe(sourceSnapshot)
      checks.push(`${viewport.width}: a hidden template request waits for Processes, is consumed once, retains edits, and reuses all sources from the pinned older blueprint without cloning or writing`)

      await page.goto(`${frontend}/?theme=light&view=processes`)
      await uiExpect(page.getByRole('button', { name: 'Refresh process catalog', exact: true })).toBeEnabled()
      catalogUnavailable = true
      await page.getByRole('button', { name: 'Refresh process catalog', exact: true }).click()
      const catalogError = page.locator('#view-panel-processes').getByRole('alert').filter({ hasText: 'Process catalog temporarily unavailable.' })
      await uiExpect(catalogError).toBeVisible()
      await openWorkspaceView(page, 'Templates')
      await page.getByRole('article', { name: current.name, exact: true }).getByRole('link', { name: current.name, exact: true }).click()
      await page.getByLabel('Blueprint revision', { exact: true }).selectOption(String(source.version))
      await uiExpect(page.locator('.model-heading')).toContainText('Retained revision / read only')
      await page.getByRole('button', { name: 'Use template', exact: true }).click()
      await uiExpect(catalogError).toBeVisible()
      await processListButton(page, catalog[0].name).click()
      expect(new URL(page.url()).searchParams.get('processId')).toBe(catalog[0].id)
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(current.version))
      catalogUnavailable = false
      await catalogError.getByRole('button', { name: 'Retry', exact: true }).click()
      await uiExpect(page.locator('.pc-detail-heading')).toContainText('New business process')
      expect(new URL(page.url()).searchParams.get('processId')).not.toBe(catalog[0].id)
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(source.version))
      await uiExpect(page.getByLabel('Process name', { exact: true })).toHaveValue(source.name)
      expect(writes).toHaveLength(beforeTemplateUse)
      expect(canonicalArtifactJson({ originals, templates })).toBe(sourceSnapshot)
      checks.push(`${viewport.width}: selecting an existing same-blueprint process during a failed refresh does not consume or rebind a pending template request; recovery creates the intended draft without writes`)
      await context.close()
    }
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
  } finally {
    for (const release of responseReleases) release()
    await browser.close()
    await frontendServer.close()
    await writeFile(join(artifacts, 'results.json'), JSON.stringify({ checks, mockedWrites: writes.length, pageErrors, forbiddenRequests }, null, 2))
  }
  console.log(JSON.stringify({ artifacts, checks, mockedWrites: writes.length, pageErrors, forbiddenRequests }, null, 2))
}, 150_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('guards eligible creation and keeps metadata saves independent of source listings and late presentation changes', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'process-catalog-props-'))
  const original = getSeedBlueprints()[0]
  const current = { ...original, version: original.version + 1, summary: 'Current saved blueprint snapshot' }
  const local = { ...original, id: 'unsaved-local-template', name: 'Unsaved local template' }
  const serverBlueprints = [current]
  const sourceSnapshot = canonicalArtifactJson(serverBlueprints)
  const catalog = initialProcessCatalog(serverBlueprints)
  const initialProps: Partial<ProcessCatalogViewProps> = { blueprints: [local, current], creationBlueprints: [], presentation: 'catalog', selection: null }
  const fixtureModule = `
    import { createElement, useEffect, useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { ProcessCatalogView } from '/src/components/ProcessCatalogView.tsx';
    import '/src/index.css';
    import '/src/App.css';
    window.catalogFixtureSelections = [];
    function CatalogFixture() {
      const [props, setProps] = useState(${JSON.stringify(initialProps)});
      useEffect(() => {
        const update = event => setProps(current => ({ ...current, ...event.detail }));
        window.addEventListener('catalog-fixture-update', update);
        return () => window.removeEventListener('catalog-fixture-update', update);
      }, []);
      const selectProcess = (process, presentation) => {
        window.catalogFixtureSelections.push({ process, presentation });
        setProps(current => ({ ...current, selection: process ? { id: process.id, version: process.version } : null,
          contextProcess: process, presentation: process ? presentation ?? 'overview' : 'catalog' }));
      };
      return createElement('div', { style: { height: '100vh' } }, createElement(ProcessCatalogView, {
        ...props, onSelectProcess: selectProcess, onOpenBlueprint: () => {},
        onOpenWorkflows: (blueprint, process) => setProps(current => ({ ...current, contextBlueprint: blueprint,
          contextProcess: process, selection: { id: process.id, version: process.version }, presentation: 'workflows' })),
        onBackToCatalog: () => setProps(current => ({ ...current, presentation: 'catalog', selection: null,
          contextProcess: undefined, contextBlueprint: undefined }))
      }));
    }
    createRoot(document.getElementById('root')).render(createElement(CatalogFixture));
  `
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'),
    plugins: [react(), {
      name: 'process-catalog-props-fixture',
      resolveId: id => id === '\0process-catalog-props-fixture' ? id : undefined,
      load: id => id === '\0process-catalog-props-fixture' ? fixtureModule : undefined,
      transformIndexHtml: html => html.replace('/src/main.tsx', '/@id/__x00__process-catalog-props-fixture'),
    }],
    server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error',
  })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  const writes: ManagedProcess[] = []
  let releaseCatalog: () => void = () => undefined
  const catalogGate = new Promise<void>(resolve => { releaseCatalog = resolve })
  let releaseSave: () => void = () => undefined
  let saveGate: Promise<void> | undefined
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
    await context.routeWebSocket('**/*', socket => socket.close())
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === frontend) {
        if (request.method() === 'GET' && url.pathname === '/api/process-catalog') { await catalogGate; await route.fulfill({ json: catalog }); return }
        if (request.method() === 'POST' && url.pathname === '/api/process-catalog') {
          const payload = managedProcessSchema.parse(request.postDataJSON())
          const response = processSaveResponse(payload, catalog, serverBlueprints)
          writes.push(payload)
          await saveGate
          if ('id' in response.json) {
            const saved = response.json
            const index = catalog.findIndex(record => record.id === saved.id)
            if (index === -1) catalog.push(saved)
            else catalog[index] = saved
          }
          await route.fulfill(response); return
        }
        const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
        if (request.method() === 'GET' && history && catalog.some(record => record.id === history[1])) {
          const limit = Number(url.searchParams.get('limit') ?? '50')
          const offset = Number(url.searchParams.get('offset') ?? '0')
          if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100_000) {
            await route.fulfill({ status: 422, json: { error: 'Invalid history page.' } }); return
          }
          await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit, offset, total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return
        }
        if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
      }
      forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
    })
    const page = await context.newPage()
    page.on('pageerror', error => pageErrors.push(error.message))
    const updateProps = async (props: Partial<ProcessCatalogViewProps>) => {
      await page.evaluate(detail => window.dispatchEvent(new CustomEvent('catalog-fixture-update', { detail })), props)
    }
    await page.goto(`${frontend}/?theme=light`)
    await uiExpect(page.getByRole('button', { name: 'New process', exact: true })).toBeDisabled()
    await uiExpect(page.locator('#process-new-unavailable')).toHaveText('Loading the process catalog.')
    await uiExpect(page.locator('.process-catalog-view')).not.toContainText('Creation unavailable')
    releaseCatalog()
    await uiExpect(page.locator('.pc-list')).toHaveAttribute('aria-busy', 'false')
    await uiExpect(page.getByRole('button', { name: 'New process', exact: true })).toBeDisabled()
    await uiExpect(page.locator('#process-new-unavailable')).toContainText('A saved blueprint without unsaved changes is required')
    await processListButton(page, catalog[0].name).click()
    await uiExpect(page.getByRole('region', { name: 'Blueprint template', exact: true })).toContainText(current.name)
    await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: 'Back to catalog', exact: true }).click()
    await updateProps({ creationBlueprints: [current] })
    await page.getByRole('button', { name: 'New process', exact: true }).click()
    await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(current.id)
    expect(await page.getByLabel('Blueprint', { exact: true }).locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).toEqual([current.id])
    await updateProps({ creationBlueprints: [] })
    await uiExpect(page.getByRole('button', { name: 'Save process', exact: true })).toBeDisabled()
    await uiExpect(page.locator('#process-save-unavailable')).toContainText('Your process edits are retained')
    await uiExpect(page.getByLabel('Process name', { exact: true })).toHaveValue(current.name)
    await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
    await updateProps({ newProcessRequest: { id: 'request-with-no-eligible-head', blueprint: original } })
    await uiExpect(page.getByRole('alert')).toContainText('This template request is no longer eligible')
    await uiExpect(page.locator('.pc-detail')).toHaveCount(0)
    await updateProps({ creationBlueprints: [current], newProcessRequest: { id: 'local-request', blueprint: local } })
    await uiExpect(page.getByRole('alert')).toContainText('This template request is no longer eligible')
    await uiExpect(page.locator('.pc-unsaved')).toHaveCount(0)
    expect(writes).toEqual([])
    await updateProps({ newProcessRequest: { id: 'retained-source-request', blueprint: original } })
    await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(original.id)
    await uiExpect(page.getByRole('region', { name: 'Blueprint template', exact: true })).toContainText(`Source blueprint v${original.version}`)
    await page.getByLabel('Process name', { exact: true }).fill('Created from a retained eligible source')
    await page.getByLabel('Owner role', { exact: true }).fill('Retained source owner')
    await page.getByLabel('Outcome description', { exact: true }).fill('Review the retained source without changing it.')
    await page.getByLabel('Outcome metric', { exact: true }).fill('Review time')
    await page.getByRole('button', { name: 'Save process', exact: true }).click()
    await uiExpect(page.getByRole('button', { name: 'Edit process details', exact: true })).toBeEnabled()
    await uiExpect(page.getByRole('region', { name: 'Blueprint template', exact: true })).toContainText(`Source blueprint v${original.version}`)
    expect(writes).toHaveLength(1)
    expect(catalog[1]).toMatchObject({ version: 1, blueprintId: original.id, workflows: [] })
    await page.getByRole('button', { name: 'Back to catalog', exact: true }).click()
    await updateProps({ newProcessRequest: { id: 'future-request', blueprint: { ...current, version: current.version + 1 } } })
    await uiExpect(page.getByRole('alert')).toContainText('This template request is no longer eligible')
    await uiExpect(page.locator('.pc-detail')).toHaveCount(0)
    await updateProps({ newProcessRequest: { id: 'incompatible-request', blueprint: { ...current, summary: 'Unpersisted content at the same version' } } })
    await uiExpect(page.getByRole('alert')).toContainText('This template request is no longer eligible')
    await uiExpect(page.locator('.pc-unsaved')).toHaveCount(0)
    await page.getByRole('button', { name: 'Dismiss process creation error', exact: true }).click()
    const savedProcess = structuredClone(catalog[0])
    await updateProps({ blueprints: [original], creationBlueprints: [], newProcessRequest: undefined, presentation: 'overview', selection: savedProcess, contextProcess: savedProcess, contextBlueprint: original })
    await page.getByRole('button', { name: 'Edit process details', exact: true }).click()
    await page.getByLabel('Owner role', { exact: true }).fill('Owner retained through a source refresh and view change')
    await updateProps({ blueprints: [current] })
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toBeEnabled()
    await uiExpect(page.getByRole('button', { name: 'Save process', exact: true })).toBeEnabled()
    await uiExpect(page.locator('.pc-detail')).toContainText('Viewing an older source blueprint')
    await page.setViewportSize({ width: 390, height: 844 })
    const recoveryAction = page.getByRole('button', { name: 'Open current blueprint', exact: true })
    await uiExpect(recoveryAction).toHaveCSS('flex-shrink', '0')
    const recoveryBounds = await recoveryAction.boundingBox()
    expect(recoveryBounds?.width).toBeGreaterThan(140)
    expect(recoveryBounds?.height).toBeLessThan(48)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: join(artifacts, 'mobile-current-blueprint-action.png') })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await updateProps({ blueprints: [] })
    await uiExpect(page.getByLabel('Owner role', { exact: true })).toBeEnabled()
    await uiExpect(page.getByRole('button', { name: 'Save process', exact: true })).toBeEnabled()
    saveGate = new Promise<void>(resolve => { releaseSave = resolve })
    await page.getByRole('button', { name: 'Save process', exact: true }).click()
    await uiExpect.poll(() => writes.length).toBe(2)
    await updateProps({ presentation: 'workflows' })
    await uiExpect(page.locator('.process-catalog-view')).toHaveAttribute('data-presentation', 'workflows')
    releaseSave()
    await uiExpect(page.locator('.pc-save-bar')).toHaveCount(0)
    await uiExpect(page.locator('.process-catalog-view')).toHaveAttribute('data-presentation', 'workflows')
    await uiExpect(page.getByRole('button', { name: 'Register workflow link', exact: true })).toBeDisabled()
    await uiExpect(page.getByRole('button', { name: 'Create Copilot Studio draft', exact: true })).toBeDisabled()
    expect(catalog[0]).toMatchObject({ version: savedProcess.version + 1, ownerRole: 'Owner retained through a source refresh and view change', workflows: savedProcess.workflows })
    const selection = await page.evaluate(() => (window as unknown as { catalogFixtureSelections: { process: ManagedProcess; presentation: string }[] }).catalogFixtureSelections.at(-1))
    expect(selection).toEqual({ process: catalog[0], presentation: 'workflows' })
    await uiExpect(page.locator('.pc-detail')).toContainText(`${original.name} / source v${original.version}`)
    expect(canonicalArtifactJson(serverBlueprints)).toBe(sourceSnapshot)
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await page.screenshot({ path: join(artifacts, 'metadata-after-view-change.png') })
    await context.close()
  } finally {
    releaseCatalog()
    releaseSave()
    await browser.close()
    await frontendServer.close()
    await writeFile(join(artifacts, 'results.json'), JSON.stringify({ frontend, mockedWrites: writes.length, pageErrors, forbiddenRequests }, null, 2))
  }
}, 60_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('records that no draft was found for a failed creation through an accessible dialog', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'process-catalog-reconcile-'))
  const blueprint = getSeedBlueprints()[0]
  const catalog = initialProcessCatalog([blueprint])
  const record = catalog[0]
  const retained = retainedFixture(record, blueprint, 'failed')
  const { workflowUrl: _url, ...failed } = retained.jobs[0]
  const planRecord: GenerationArtifact = { ...retained.artifacts[0], artifactUrl: null }
  const draftName = buildStudioDraftPlan(record, blueprint).name
  const note = 'Searched the workflow list in this environment for the draft name.'
  let job: StudioDraftJob = failed
  const posts: { path: string; body: unknown }[] = []
  let refuseNext = true
  const fixtureModule = `
    import { createElement, useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { ProcessCatalogView } from '/src/components/ProcessCatalogView.tsx';
    import '/src/index.css';
    import '/src/App.css';
    window.historyChanges = [];
    function ReconcileFixture() {
      const [props, setProps] = useState({ blueprints: ${JSON.stringify([blueprint])}, creationBlueprints: ${JSON.stringify([blueprint])}, presentation: 'catalog', selection: null });
      const selectProcess = (process, presentation) => setProps(current => ({ ...current, selection: process ? { id: process.id, version: process.version } : null,
        contextProcess: process, presentation: process ? presentation ?? 'overview' : 'catalog' }));
      return createElement('div', { style: { height: '100vh' } }, createElement(ProcessCatalogView, {
        ...props, onSelectProcess: selectProcess, onOpenBlueprint: () => {},
        onOpenWorkflows: (blueprint, process) => setProps(current => ({ ...current, contextBlueprint: blueprint,
          contextProcess: process, selection: { id: process.id, version: process.version }, presentation: 'workflows' })),
        onHistoryChange: history => window.historyChanges.push(history.jobs.map(entry => entry.reconciliation?.note ?? null))
      }));
    }
    createRoot(document.getElementById('root')).render(createElement(ReconcileFixture));
  `
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'),
    plugins: [react(), {
      name: 'process-catalog-reconcile-fixture',
      resolveId: id => id === '\0process-catalog-reconcile-fixture' ? id : undefined,
      load: id => id === '\0process-catalog-reconcile-fixture' ? fixtureModule : undefined,
      transformIndexHtml: html => html.replace('/src/main.tsx', '/@id/__x00__process-catalog-reconcile-fixture'),
    }],
    server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error',
  })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
    await context.routeWebSocket('**/*', socket => socket.close())
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === frontend) {
        if (request.method() === 'GET' && url.pathname === '/api/process-catalog') { await route.fulfill({ json: catalog }); return }
        if (request.method() === 'GET' && url.pathname === `/api/processes/${record.id}/history`) {
          const limit = Number(url.searchParams.get('limit') ?? '50')
          const offset = Number(url.searchParams.get('offset') ?? '0')
          await route.fulfill({ json: { jobs: [job], artifacts: [planRecord], entries: buildStudioDraftHistory([job], [planRecord]), processId: record.id, page: { limit, offset, total: 1, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return
        }
        if (request.method() === 'POST' && url.pathname === `/api/studio-drafts/${failed.id}/reconcile`) {
          posts.push({ path: url.pathname, body: request.postDataJSON() })
          if (refuseNext) {
            refuseNext = false
            await route.fulfill({ status: 409, json: { error: 'Only a failed creation that kept no workflow link, and that has not been reconciled yet, can be reconciled.' } }); return
          }
          const body = request.postDataJSON() as { outcome: 'no-draft-found'; note: string }
          job = { ...job, reconciliation: { outcome: body.outcome, note: body.note, reconciledAt: new Date().toISOString() } }
          await route.fulfill({ json: job }); return
        }
        if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
      }
      forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
    })
    const page = await context.newPage()
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.goto(`${frontend}/?theme=light`)
    await processListButton(page, record.name).click()
    await openWorkflowsButton(page).click()
    const history = page.getByRole('region', { name: 'Retained generation history', exact: true })
    await uiExpect(history).toContainText('Creation result requires reconciliation')
    const open = history.getByRole('button', { name: 'Review interrupted creation', exact: true })
    await uiExpect(open).toBeEnabled()

    await open.click()
    const dialog = page.getByRole('dialog', { name: 'Review interrupted creation', exact: true })
    await uiExpect(dialog).toBeVisible()
    await uiExpect(dialog).toContainText(failed.id)
    await uiExpect(dialog).toContainText(draftName)
    await uiExpect(dialog).toContainText(fixtureScope.environmentId)
    let connectionReads = 0
    const inventoryCalls:string[] = []
    const envId = fixtureScope.environmentId
    await page.route('**/api/studio/connection',route=>{
      connectionReads++
      return route.fulfill({json:{transport:'mcp',bridgeVersion:'test',ring:'test',signedIn:true,signingIn:false,
        account:'demo@example.org',signInKey:connectionReads===3?'changed':'initial',ready:true,contractVerified:true,
        environment:{id:connectionReads===1?'another':envId,name:'Demo'},onlineToolCount:12,checkedAt:new Date().toISOString()}})
    })
    await page.route('**/api/studio/mcp/inventory*',route=>{
      inventoryCalls.push(route.request().method()+' '+new URL(route.request().url()).search)
      return route.fulfill({json:{environmentId:envId,environmentName:'Demo',truncated:true,skippedEntries:1,
        unregisteredCount:2,checkedAt:new Date().toISOString(),workflows:[
          {workflowId:'first-match',name:draftName,lifecycle:'draft',registered:false},
          {workflowId:'second-match',name:draftName.toUpperCase(),lifecycle:'published',registered:true},
          {workflowId:'unrelated',name:draftName+' Copy',lifecycle:'draft',registered:false},
        ]}})
    })
    const find=dialog.getByRole('button',{name:'Find matching workflows'})
    await find.click()
    await uiExpect(dialog).toContainText('Could not check')
    expect(inventoryCalls).toHaveLength(0)
    await find.click()
    await uiExpect.poll(()=>connectionReads).toBe(3)
    await uiExpect(dialog).toContainText('Could not check')
    await uiExpect(dialog).not.toContainText('first-match')
    await dialog.getByRole('checkbox').check()
    await find.click()
    await uiExpect(dialog).toContainText('2 exact name matches')
    await uiExpect(dialog).toContainText('Incomplete inventory')
    await uiExpect(dialog).toContainText('first-match')
    await uiExpect(dialog).toContainText('second-match')
    await uiExpect(dialog).not.toContainText('unrelated')
    await uiExpect(dialog.getByRole('checkbox')).not.toBeChecked()
    expect(inventoryCalls).toEqual(Array(2).fill('GET ?environmentId='+envId))
    let changed = false
    await page.route('**/api/studio/mcp/compare-candidate', route => {
      const body = route.request().postDataJSON()
      expect(body).toEqual({ jobId: failed.id, workflowId: 'first-match', environmentId: envId, signInKey: 'initial' })
      return route.fulfill({ json: {
        ...body, ticket: 'one-use', workflowId: changed ? 'stale' : body.workflowId,
        status: 'aligned', lifecycle: 'draft', checkedAt: new Date().toISOString(),
      } })
    })
    const compare = dialog.getByRole('button', { name: 'Compare with saved attempt' })
    await uiExpect(compare).toHaveCount(1)
    await dialog.getByRole('checkbox').check()
    await compare.click()
    await uiExpect(dialog).toContainText('The definition matches')
    await uiExpect(dialog.getByRole('checkbox')).toHaveCount(0)
    const restore = dialog.getByRole('button', { name: 'Verify and restore link' })
    const confirmId = dialog.getByLabel('Workflow ID or URL from Studio')
    await uiExpect(restore).toBeDisabled()
    await confirmId.fill('wrong-id')
    await uiExpect(restore).toBeDisabled()
    await uiExpect(dialog).toContainText('Check the workflow ID')
    await confirmId.fill('first-match')
    await uiExpect(restore).toBeEnabled()
    let restores = 0
    await page.route('**/api/studio/mcp/restore-link', route => {
      restores++
      expect(route.request().postDataJSON()).toEqual({ jobId: failed.id, environmentId: envId,
        workflowId: 'first-match', confirmedWorkflowId: 'first-match', ticket: 'one-use', signInKey: 'initial' })
      return route.fulfill({ status: 409, json: { error: 'Revision changed' } })
    })
    await restore.click()
    await uiExpect(dialog).toContainText('Could not confirm the restored link')
    await uiExpect(restore).toHaveCount(0)
    await uiExpect(dialog.getByRole('checkbox')).not.toBeChecked()
    expect(restores).toBe(1)
    changed = true
    await compare.click()
    await uiExpect(dialog).toContainText('Could not verify this candidate')
    await uiExpect(dialog).not.toContainText('The definition matches')
    await page.keyboard.press('Escape')
    await uiExpect(dialog).toHaveCount(0)
    await uiExpect(open).toBeFocused()
    expect(posts).toEqual([])

    await open.click()
    const directId=fixtureUrl.split('/').at(-1)!
    const directReads:unknown[]=[]
    await page.route('**/api/studio/mcp/compare-candidate', route=>{
      const body=route.request().postDataJSON()
      directReads.push(body)
      return route.fulfill({json:{...body,status:'aligned',lifecycle:'draft',ticket:'url-ticket',checkedAt:new Date().toISOString()}})
    })
    await dialog.getByText('Already have the Studio link?').click()
    const urlInput=dialog.getByLabel('Original Studio workflow URL')
    const directCheck=dialog.getByRole('button',{name:'Compare linked workflow'})
    await dialog.getByRole('checkbox').check()
    for (const url of [fixtureUrl.replace(envId,directId),fixtureUrl+'?token=test',fixtureUrl.replace('microsoft.com','example.org')]) {
      await urlInput.fill(url)
      await uiExpect(directCheck).toBeDisabled()
      await uiExpect(dialog.getByRole('button',{name:'Record result'})).toBeDisabled()
    }
    expect(directReads).toHaveLength(0)
    await urlInput.fill(fixtureUrl)
    await directCheck.click()
    await uiExpect(dialog).toContainText('The definition matches')
    expect(directReads).toEqual([{jobId:failed.id,environmentId:envId,workflowId:directId,signInKey:'initial'}])
    expect(inventoryCalls).toHaveLength(2)
    await uiExpect(confirmId).toHaveValue('')
    await uiExpect(restore).toBeDisabled()
    await confirmId.fill(fixtureUrl)
    await uiExpect(restore).toBeEnabled()
    await urlInput.fill(fixtureUrl+'#changed')
    await uiExpect(restore).toHaveCount(0)
    await dialog.getByRole('button',{name:'Clear link'}).click()
    await uiExpect(dialog.getByRole('checkbox')).not.toBeChecked()
    expect(restores).toBe(1)
    await page.keyboard.press('Escape')
    await open.click()
    const submit = dialog.getByRole('button', { name: 'Record result', exact: true })
    const check = dialog.getByRole('checkbox', { name: /I searched Copilot Studio for a workflow/ })
    await uiExpect(submit).toBeDisabled()
    await dialog.getByLabel('What did you check?', { exact: true }).fill(note)
    await uiExpect(submit).toBeDisabled()
    await check.check()
    await uiExpect(submit).toBeEnabled()
    await page.screenshot({ path: join(artifacts, 'reconcile-dialog.png') })
    await submit.click()
    await uiExpect(dialog.getByRole('alert')).toContainText('has not been reconciled yet')
    await uiExpect(dialog).toBeVisible()
    await uiExpect(submit).toBeEnabled()

    await submit.click()
    await uiExpect(dialog).toHaveCount(0)
    await uiExpect(page.getByRole('status').filter({ hasText: 'Recorded that no draft was found for that attempt' })).toBeVisible()
    await uiExpect(history).toContainText('that no draft was found for this attempt')
    await uiExpect(history).toContainText(note)
    await uiExpect(history).not.toContainText('Creation result requires reconciliation')
    await uiExpect(history.getByRole('button', { name: 'Review interrupted creation', exact: true })).toHaveCount(0)
    await uiExpect.poll(() => page.evaluate(() => (window as unknown as { historyChanges: (string | null)[][] }).historyChanges.at(-1))).toEqual([note])
    expect(posts).toEqual([{ path: `/api/studio-drafts/${failed.id}/reconcile`, body: { outcome: 'no-draft-found', note } }, { path: `/api/studio-drafts/${failed.id}/reconcile`, body: { outcome: 'no-draft-found', note } }])
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await page.screenshot({ path: join(artifacts, 'reconciled-history.png') })

    // New isolated attempt. Restore from just the URL, without inventory access.
    job=failed
    await page.setViewportSize({width:320,height:740})
    await page.reload()
    await processListButton(page,record.name).click()
    await openWorkflowsButton(page).click()
    await open.click()
    await dialog.getByText('Already have the Studio link?').click()
    await urlInput.fill(fixtureUrl)
    const attempts:unknown[]=[]
    await page.route('**/api/studio/mcp/restore-link',route=>{
      attempts.push(route.request().postDataJSON())
      const restoredAt=new Date().toISOString()
      const candidate={...failed,status:'succeeded' as const,workflowUrl:fixtureUrl,updatedAt:restoredAt,
        recovery:{previousStage:failed.stage,interruptedAt:failed.updatedAt,restoredAt}}
      if(attempts.length===2) job=candidate
      return route.fulfill({json:{job:candidate,process:{...record,version:record.version+1,
        workflows:[{name:draftName,url:fixtureUrl,blueprintVersion:blueprint.version,linkedAt:restoredAt,
          lifecycle:'draft',verification:attempts.length===2?'service-verified':'user-linked',serviceRevision:'v1'}]}}})
    })
    for(let i=0;i<2;i++){
      await directCheck.click()
      await uiExpect(confirmId).toHaveValue('')
      expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
      await confirmId.fill(directId)
      await restore.click()
      if(i===0) await uiExpect(dialog).toContainText('Could not confirm the restored link')
    }
    await uiExpect(dialog).toHaveCount(0)
    await uiExpect(page.getByText('Draft link restored locally. Studio was unchanged.')).toBeVisible()
    expect(attempts).toEqual(Array(2).fill({jobId:failed.id,environmentId:envId,workflowId:directId,
      confirmedWorkflowId:directId,signInKey:'initial',ticket:'url-ticket'}))
    expect(inventoryCalls).toHaveLength(2)
    expect(posts).toHaveLength(2)
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await context.close()
  } finally {
    await browser.close()
    await frontendServer.close()
    await writeFile(join(artifacts, 'results.json'), JSON.stringify({ frontend, posts: posts.length, pageErrors, forbiddenRequests }, null, 2))
  }
}, 60_000)

