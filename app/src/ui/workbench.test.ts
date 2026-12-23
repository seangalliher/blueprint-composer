import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Blueprint } from '../domain/contracts'
import { evaluateRecovery, seedScenario } from '../domain/recovery'
import { getSeedBlueprints } from '../domain/seeds'
import { actionManifest, evidenceCoverage, extractLocalBlueprint, filenameStem, money, requestJson, safeHttpUrl, updateBlueprintPersistence, updateProcessNode } from './workbench'

const fixture: Blueprint = {
  id: 'ui-test-blueprint',
  name: 'UI test process',
  domain: 'Test fixtures',
  summary: 'A fixture for frontend state tests, not a live model.',
  version: 7,
  reviewStatus: 'reviewed',
  generator: 'curated',
  sources: [{ id: 'source-1', title: 'Test requirement', text: 'Inspect the incoming batch.', kind: 'requirement', provenance: 'user' }],
  nodes: [
    { id: 'start', label: 'Receive batch', kind: 'trigger', lane: 'Quality owner', description: 'A test event.', evidenceIds: ['source-1'] },
    { id: 'end', label: 'Record outcome', kind: 'end', lane: 'Quality owner', description: 'A test outcome.', evidenceIds: ['source-1'] },
  ],
  edges: [{ id: 'edge-1', from: 'start', to: 'end' }],
  assumptions: ['Test fixture only.'],
  createdAt: '2026-09-09T00:00:00.000Z',
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('versioned model editing', () => {
  it('keeps the persisted version for an unsaved edit without mutating the reviewed input', () => {
    const result = updateProcessNode(fixture, 'start', { label: 'Check held batch', description: 'Verify the quality hold.', lane: 'Quality lead' })
    expect(result.version).toBe(7)
    expect(result.reviewStatus).toBe('draft')
    expect(result.nodes[0].label).toBe('Check held batch')
    expect(result.nodes[0].evidenceIds).toEqual(['source-1'])
    expect(fixture.version).toBe(7)
    expect(fixture.reviewStatus).toBe('reviewed')
    expect(fixture.nodes[0].label).toBe('Receive batch')
  })

  it('retains the same persisted version across two local edits', () => {
    const first = updateProcessNode(fixture, 'start', { label: 'Check held batch', description: 'Verify the quality hold.', lane: 'Quality lead' })
    const second = updateProcessNode(first, 'end', { label: 'Record review', description: 'Record the verified outcome.', lane: 'Quality lead' })
    expect(second.version).toBe(fixture.version)
    expect(second.reviewStatus).toBe('draft')
    expect(second.nodes.map(node => node.label)).toEqual(['Check held batch', 'Record review'])
    expect(second.sources).toEqual(fixture.sources)
    expect(first.nodes[1].label).toBe('Record outcome')
  })

  it('does not create a revision for whitespace-only or unchanged edits', () => {
    const result = updateProcessNode(fixture, 'start', { label: ' Receive batch ', description: 'A test event.', lane: 'Quality owner' })
    expect(result).toBe(fixture)
  })

  it('does not change a model for a missing node', () => {
    expect(updateProcessNode(fixture, 'missing', { label: 'Label', lane: 'Role', description: 'Description' })).toBe(fixture)
  })

  it('invalidates review for a model-only edit and preserves the selection across text edits', () => {
    const blueprint = getSeedBlueprints()[0]
    blueprint.reviewStatus = 'reviewed'
    const agent = blueprint.nodes.find(node => node.kind === 'agent')!
    const agentModel = { mode: 'selected' as const, complexity: 'high' as const, modelId: 'claude-opus-5' }
    expect(updateProcessNode(blueprint, agent.id, { ...agent, agentModel: { mode: 'recommended', complexity: 'auto' } })).toBe(blueprint)
    const updated = updateProcessNode(blueprint, agent.id, { ...agent, agentModel })
    expect(updated).toMatchObject({ version: blueprint.version, reviewStatus: 'draft', sources: blueprint.sources, edges: blueprint.edges })
    expect(updated.nodes.find(node => node.id === agent.id)).toMatchObject({ ...agent, agentModel })
    expect(agent.agentModel).toBeUndefined()
    expect(blueprint.reviewStatus).toBe('reviewed')
    agentModel.modelId = 'gpt-5-chat'
    expect(updated.nodes.find(node => node.id === agent.id)?.agentModel).toMatchObject({ modelId: 'claude-opus-5' })
    const edited = updateProcessNode(updated, agent.id, { label: 'Revised step', lane: agent.lane, description: agent.description })
    expect(edited.nodes.find(node => node.id === agent.id)?.agentModel).toEqual({ mode: 'selected', complexity: 'high', modelId: 'claude-opus-5' })
    const unchanged = edited.nodes.find(node => node.id === agent.id)!
    expect(updateProcessNode(edited, agent.id, { ...unchanged })).toBe(edited)
    expect(updateProcessNode(edited, agent.id, { ...unchanged, agentModel: { mode: 'recommended', complexity: 'auto' } }).nodes.find(node => node.id === agent.id)?.agentModel).toEqual({ mode: 'recommended', complexity: 'auto' })
  })

  it('does not allow model settings on a non-agent step', () => {
    expect(() => updateProcessNode(fixture, 'start', { ...fixture.nodes[0], agentModel: { mode: 'recommended', complexity: 'auto' } })).toThrow('Only agent steps')
  })

  it('counts only nodes with references to actual nonempty sources', () => {
    const blueprint = { ...fixture, nodes: [fixture.nodes[0], { ...fixture.nodes[1], evidenceIds: ['missing', 'missing'] }] }
    expect(evidenceCoverage(blueprint)).toEqual({ covered: 1, total: 2 })
    expect(evidenceCoverage({ ...blueprint, sources: [{ ...fixture.sources[0], text: '  ' }] })).toEqual({ covered: 0, total: 2 })
  })
})

describe('blueprint persistence state', () => {
  it('adopts a persisted generation result as saved without marking it dirty', () => {
    const current = { dirtyIds: new Set(['other-draft']), savedIds: new Set(['existing-model']) }
    const next = updateBlueprintPersistence(current, 'generated-model', 'saved')
    expect(next.dirtyIds).toEqual(new Set(['other-draft']))
    expect(next.savedIds).toEqual(new Set(['existing-model', 'generated-model']))
    expect(current.savedIds).toEqual(new Set(['existing-model']))
  })

  it('tracks a new local draft, its first save, subsequent edits, and another save', () => {
    const current = { dirtyIds: new Set(['other-draft']), savedIds: new Set<string>() }
    const draft = updateBlueprintPersistence(current, 'local-model', 'dirty')
    expect(draft.dirtyIds.has('local-model')).toBe(true)
    expect(draft.savedIds.has('local-model')).toBe(false)
    const saved = updateBlueprintPersistence(draft, 'local-model', 'saved')
    expect(saved.dirtyIds).toEqual(new Set(['other-draft']))
    expect(saved.savedIds.has('local-model')).toBe(true)
    const edited = updateBlueprintPersistence(saved, 'local-model', 'dirty')
    expect(edited.dirtyIds.has('local-model')).toBe(true)
    expect(edited.savedIds.has('local-model')).toBe(true)
    expect(updateBlueprintPersistence(edited, 'local-model', 'saved')).toEqual(saved)
    expect(draft.dirtyIds.has('local-model')).toBe(true)
  })

  it('creates independent version-one drafts when the same documents are extracted twice', () => {
    const request = { name: 'Local process', domain: ' Operations ', documents: [{ ...fixture.sources[0], text: '1. Receive request\n2. Review request' }] }
    const first = extractLocalBlueprint(request)
    const second = extractLocalBlueprint(request)
    expect(first.id).toMatch(/^local-[0-9a-f-]{36}$/)
    expect(second.id).not.toBe(first.id)
    for (const blueprint of [first, second]) {
      expect(blueprint).toMatchObject({ version: 1, reviewStatus: 'draft', generator: 'local-parser', domain: 'Operations' })
      expect(blueprint.sources).toContainEqual(request.documents[0])
      expect(blueprint.sources).toContainEqual(expect.objectContaining({ id: 'local-parser-policy', kind: 'policy', provenance: 'synthetic' }))
    }
    expect(second.nodes).toEqual(first.nodes)
    expect(second.sources).toEqual(first.sources)
  })
})

describe('safe document links and filenames', () => {
  it.each(['javascript:alert(1)', 'data:text/html,hello', 'file:///private.txt', '//example.com', 'https://user:secret@example.com', 'not a url'])('rejects unsafe source link %s', url => {
    expect(safeHttpUrl(url)).toBeUndefined()
  })

  it('allows absolute HTTP and HTTPS links without credentials', () => {
    expect(safeHttpUrl('https://example.com/reference')).toBe('https://example.com/reference')
    expect(safeHttpUrl('http://example.com/reference')).toBe('http://example.com/reference')
  })

  it('keeps export filenames within a simple filename stem', () => {
    expect(filenameStem('../../Quality Hold\nReview')).toBe('quality-hold-review')
    expect(filenameStem('***')).toBe('blueprint')
    expect(filenameStem('a'.repeat(200))).toHaveLength(96)
  })
})

describe('truthful API handling', () => {
  it('returns only the actual JSON response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'server-record' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await requestJson('/api/bootstrap')).toEqual({ id: 'server-record' })
    expect(fetchMock).toHaveBeenCalledWith('/api/bootstrap', expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('surfaces an API failure instead of supplying a fabricated success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Native generator is not configured.' }), { status: 503 })))
    await expect(requestJson('/api/jobs', { method: 'POST', body: '{}' })).rejects.toThrow('Native generator is not configured.')
  })

  it('reports an HTML proxy response as an API error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Vite index</html>', { status: 200 })))
    await expect(requestJson('/api/bootstrap')).rejects.toThrow('The API returned no readable JSON')
  })

  it('preserves a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(requestJson('/api/bootstrap')).rejects.toThrow('Failed to fetch')
  })
})

describe('proposed recovery action manifests', () => {
  it('preserves cents in monetary displays without adding decimals to whole-dollar figures', () => {
    expect(money(1234.5)).toBe('$1,234.50')
    expect(money(1234.56)).toBe('$1,234.56')
    expect(money(2400)).toBe('$2,400')
  })

  it('preserves the cost/cash distinction and marks the artifact unexecuted and unapproved', () => {
    const plan = evaluateRecovery(seedScenario, 7000).find(item => item.planId === 'expedite')!
    const manifest = actionManifest(seedScenario, plan, 7000)
    expect(manifest.status).toBe('PROPOSED')
    expect(manifest.executionStatus).toBe('NOT_EXECUTED')
    expect(manifest.businessApproval).toBe('NOT_GRANTED')
    expect(manifest.forecast.incrementalCost).toBe(7000)
    expect(manifest.forecast.cashRequired).toBe(37000)
    expect(manifest.actualOutcome).toEqual({ status: 'NOT_MEASURED', erpWrites: 0 })
    expect(manifest.dataMode).toBe('synthetic')
  })

  it('retains unprotected demand and revenue exposure', () => {
    const plan = evaluateRecovery(seedScenario, 5000).find(item => item.planId === 'transfer')!
    const manifest = actionManifest(seedScenario, plan, 5000)
    expect(manifest.remainingRisk.lateQuantity).toBe(100)
    expect(manifest.remainingRisk.remainingOrderValue).toBe(100000)
    expect(manifest.forecast.orderValueCovered).toBe(400000)
  })

  it.each(['uncleared', 'wait', 'expedite'])('does not prepare a plan for %s at the default budget', id => {
    const plan = evaluateRecovery(seedScenario, 5000).find(item => item.planId === id)!
    expect(() => actionManifest(seedScenario, plan, 5000)).toThrow('Only an eligible, within-budget recovery alternative')
  })
})