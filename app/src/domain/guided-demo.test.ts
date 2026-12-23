import { describe, expect, it } from 'vitest'
import { validateBlueprint } from './blueprint'
import { buildDemoHandoff, createGuidedDemo, defaultDemoRequest, demoCatalog, demoRequestSchema, demoStages, simulateDemoRequest } from './guided-demo'
import { buildStudioDraftPlan } from './studio-draft'

describe('guided purchase preparation demo', () => {
  it('uses a real catalog identity with public references and explicit synthetic controls', () => {
    const demo = createGuidedDemo()
    expect(demoCatalog.scenarioId).toBe('75.40.030.600')
    expect(demoCatalog.systemProcesses).toEqual([
      { id: '75.40.030.600.100', label: 'Create purchase orders' },
      { id: '75.40.030.600.400', label: 'Add lines to a purchase order' },
    ])
    expect(demoStages).toHaveLength(6)
    expect(new Set(demoStages.map(stage => stage.id)).size).toBe(6)
    expect(validateBlueprint(demo.blueprint)).toEqual({ valid: true, errors: [] })
    expect(demo.process.workflows).toEqual([])
    expect(demo.blueprint.reviewStatus).toBe('draft')
    expect(demo.blueprint.sources.filter(source => source.provenance === 'public').every(source => source.url?.startsWith('https://'))).toBe(true)
    expect(demo.blueprint.sources.find(source => source.id === 'demo-controls')?.provenance).toBe('synthetic')
    expect(demoCatalog.association).toContain('not an explicit workbook link')
    expect(buildStudioDraftPlan(demo.process, demo.blueprint)).toMatchObject({ kind: 'tool-free-review-draft', execute: false, publish: false })
  })

  it('builds independent local blueprints for bounded requests without mutating the source defaults', () => {
    const first = createGuidedDemo({ ...defaultDemoRequest, quantity: 2 })
    expect(first.blueprint.sources.find(source => source.id === 'demo-request')?.text).toContain('2 ea')
    expect(first.blueprint.sources.find(source => source.id === 'demo-request')?.text).toContain('color Black')
    first.blueprint.nodes[1].label = 'Tour edit'
    expect(createGuidedDemo().blueprint.nodes[1].label).toBe('Interpret the request')
    expect(defaultDemoRequest.quantity).toBe(1)
    for (const patch of [{ company: 'DEMF' }, { quantity: 0 }, { quantity: 11 }, { externalCommunications: true }, { vendor: '' }, { execute: true }]) expect(demoRequestSchema.safeParse({ ...defaultDemoRequest, ...patch }).success).toBe(false)
  })

  it('simulates one header and line, then a zero-create repeat using the same in-memory order', () => {
    const first = simulateDemoRequest(defaultDemoRequest, 'normal')
    expect(first).toMatchObject({ execution: 'SIMULATED', state: 'prepared', createdRecords: 2, businessWrites: 0, externalCalls: 0, fullTotals: null, order: { id: 'DEMO-PO-001', headerCount: 1, lineCount: 1, provenance: 'synthetic' } })
    const before = structuredClone(first)
    const repeat = simulateDemoRequest(defaultDemoRequest, 'repeat', first.order)
    expect(repeat).toMatchObject({ state: 'already-exists', createdRecords: 0, order: first.order, businessWrites: 0 })
    expect(first).toEqual(before)
    expect(simulateDemoRequest(defaultDemoRequest, 'normal', first.order).createdRecords).toBe(0)
  })

  it('stops missing, rejected, uninitialized-repeat and conflicting-reference cases without creating', () => {
    for (const scenario of ['missing', 'rejected', 'repeat'] as const) {
      const result = simulateDemoRequest(defaultDemoRequest, scenario)
      expect(result.createdRecords).toBe(0)
      expect(result.order).toBeNull()
      expect(result.trace.some(entry => entry.state === 'stopped')).toBe(true)
    }
    const existing = simulateDemoRequest(defaultDemoRequest, 'normal').order
    expect(simulateDemoRequest({ ...defaultDemoRequest, quantity: 2 }, 'normal', existing)).toMatchObject({ state: 'blocked', createdRecords: 0, order: existing })
    expect(simulateDemoRequest(defaultDemoRequest, 'rejected', existing).order).toEqual(existing)
  })

  it('exports source lineage and model choices without claiming a native workflow or measured outcomes', () => {
    const demo = createGuidedDemo()
    demo.blueprint.nodes[1].agentModel = { mode: 'selected', complexity: 'auto', modelId: 'claude-sonnet-5' }
    const handoff = buildDemoHandoff(demo.blueprint, demo.process, demo.request, simulateDemoRequest(demo.request, 'normal'))
    expect(handoff).toMatchObject({ kind: 'guided-demo-handoff', provenance: 'demonstration-only', businessWrites: 0, externalCalls: 0, published: false, businessApproval: 'NOT_GRANTED' })
    expect(handoff.reviewPlan.agents[0].model?.id).toBe('claude-sonnet-5')
    expect(handoff.authoringPack.deployment.state).toBe('not-deployed')
    expect(handoff.illustrativeScorecard.kind).toBe('synthetic-outcome-scorecard')
    expect(handoff.illustrativeScorecard.realizedRoi).toBeNull()
    expect(handoff.limits).toContain('not measurements from this tour')
    expect(JSON.parse(JSON.stringify(handoff))).toEqual(handoff)
    Object.assign(handoff.guide[0], { label: 'Consumer change' })
    Object.assign(handoff.catalog.systemProcesses[0], { label: 'Consumer title' })
    expect(demoStages[0].label).toBe('Catalog')
    expect(demoCatalog.systemProcesses[0].label).toBe('Create purchase orders')
  })
})