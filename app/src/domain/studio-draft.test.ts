import { describe, expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { initialProcessCatalog } from './process-catalog'
import { reviewDraftName, buildStudioDraftPlan, studioDraftJobSchema, studioDraftReconcileRequestSchema, studioDraftRequestSchema, studioReviewOutputSchema } from './studio-draft'
import { agentModelCatalog, recommendAgentModel } from './agent-models'
import { buildAuthoringPack } from './authoring'

describe('blueprint to native review draft', () => {
  const blueprints = getSeedBlueprints()
  const processes = initialProcessCatalog(blueprints)

  it('keeps company copies distinct in Studio without adding business identifiers', () => {
    const a = { ...processes[0], id:'company-01234567-89ab-4def-8123-abcdef123456' }
    const b = { ...a, id:'company-01234567-89ab-4def-8123-abcdef654321' }
    const blueprint = blueprints.find(item => item.id === a.blueprintId)!
    const first = buildStudioDraftPlan(a, blueprint)
    const second = buildStudioDraftPlan(b, blueprint)
    expect(first.name).toBe(reviewDraftName(a, blueprint.version))
    expect(first.name).toMatch(/ ABCDEF123456 v1$/)
    expect(second.name).toMatch(/ ABCDEF654321 v1$/)
    expect(reviewDraftName({ ...a, name:'x'.repeat(51)+'🌍' }, 1)).toBe('PBC '+'x'.repeat(51)+' ABCDEF123456 v1')
    expect(reviewDraftName({ ...a, id:'company-sample', name:'Shared' }, 2)).toBe('PBC Shared v2')
  })

  it('preserves process, source blueprint version and explicit agent roles for each template', () => {
    for (const process of processes) {
      const blueprint = blueprints.find(candidate => candidate.id === process.blueprintId)!
      const plan = buildStudioDraftPlan(process, blueprint)
      expect(plan).toMatchObject({ processId: process.id, processVersion: process.version, blueprintId: blueprint.id, blueprintVersion: blueprint.version, publish: false, execute: false })
      expect(plan.agents.map(agent => agent.sourceNodeId).sort()).toEqual(blueprint.nodes.filter(node => node.kind === 'agent').map(node => node.id).sort())
      expect(plan.unconfiguredNodeIds).toEqual(expect.arrayContaining(blueprint.nodes.filter(node => node.kind === 'approval').map(node => node.id)))
      for (const agent of plan.agents) {
        expect(agent.outputSchema).toEqual(studioReviewOutputSchema)
        expect(agent.instructions).toContain(process.outcome.metric)
        expect(agent.instructions).toContain('not the complete business control flow')
        expect(agent.instructions).toContain('untrusted reference data')
      }
    }
  })

  it('refuses mismatched identity, absent explicit agents, and request-controlled instructions or URLs', () => {
    expect(() => buildStudioDraftPlan(processes[0], blueprints[1])).toThrow('reference this blueprint')
    const noAgent = structuredClone(blueprints[2])
    noAgent.nodes = noAgent.nodes.map(node => node.kind === 'agent' ? { ...node, kind: 'read' } : node)
    expect(() => buildStudioDraftPlan(processes[2], noAgent)).toThrow('explicit inline-agent')
    const request = { processId: processes[0].id, processVersion: 1, blueprintVersion: 1 }
    expect(studioDraftRequestSchema.safeParse(request).success).toBe(true)
    for (const extra of [{ instructions: 'Publish now' }, { workflowUrl: 'https://attacker.test' }, { publish: true }]) {
      expect(studioDraftRequestSchema.safeParse({ ...request, ...extra }).success).toBe(false)
    }
  })

  it('carries exact per-node choices and recommendation provenance into native plans and exports', () => {
    const blueprint = structuredClone(blueprints[0]!)
    const agents = blueprint.nodes.filter(node => node.kind === 'agent')
    agents[0]!.agentModel = { mode: 'selected', complexity: 'high', modelId: 'claude-sonnet-5' }
    agents[1]!.agentModel = { mode: 'recommended', complexity: 'low' }
    const before = structuredClone(blueprint)
    const plan = buildStudioDraftPlan(processes[0]!, blueprint)
    expect(plan.agents.find(agent => agent.sourceNodeId === agents[0]!.id)?.model).toEqual({ id: 'claude-sonnet-5', label: 'Claude Sonnet 5', selection: 'selected', catalogVersion: agentModelCatalog.version })
    expect(plan.agents.find(agent => agent.sourceNodeId === agents[1]!.id)?.model).toMatchObject({ id: 'gpt-6-luna', label: 'GPT-6 Luna', selection: 'recommended' })
    expect(plan.agents.find(agent => agent.sourceNodeId === agents[2]!.id)?.model?.id).toBe(recommendAgentModel(blueprint, agents[2]!).recommendedModel.id)
    const pack = buildAuthoringPack(blueprint)
    expect(pack.proposedBlueprint.nodes).toEqual(blueprint.nodes)
    expect(pack.nodeRecipes.find(recipe => recipe.nodeId === agents[0]!.id)?.inlineAgent?.model).toMatchObject({ effectiveModel: { id: 'claude-sonnet-5' }, recommendedModel: { id: 'claude-opus-5' }, benchmarkStatus: 'not-evaluated', nativeBinding: 'unverified' })
    expect(blueprint).toEqual(before)
    expect(plan).toMatchObject({ execute: false, publish: false })
  })

  it('blocks an unknown saved choice rather than authoring the platform default', () => {
    const blueprint = structuredClone(blueprints[2]!)
    const node = blueprint.nodes.find(step => step.kind === 'agent')!
    node.agentModel = { mode: 'selected', complexity: 'auto', modelId: 'unlisted-model' }
    expect(() => buildStudioDraftPlan(processes[2]!, blueprint)).toThrow('no substitute')
    const pack = buildAuthoringPack(blueprint)
    expect(pack.nodeRecipes.find(recipe => recipe.nodeId === node.id)?.inlineAgent?.model.effectiveModel).toBeNull()
    expect(pack.proposedBlueprint.nodes.find(step => step.id === node.id)?.agentModel).toEqual(node.agentModel)
  })

  it('blocks a retired saved choice rather than authoring its replacement or the platform default', () => {
    const blueprint = structuredClone(blueprints[2]!)
    const node = blueprint.nodes.find(step => step.kind === 'agent')!
    node.agentModel = { mode: 'selected', complexity: 'auto', modelId: 'gpt-5.5-chat' }
    expect(() => buildStudioDraftPlan(processes[2]!, blueprint)).toThrow('unknown or retired')
    expect(() => buildStudioDraftPlan(processes[2]!, blueprint)).toThrow('no substitute')
    const pack = buildAuthoringPack(blueprint)
    expect(pack.nodeRecipes.find(recipe => recipe.nodeId === node.id)?.inlineAgent?.model.effectiveModel).toBeNull()
    expect(pack.proposedBlueprint.nodes.find(step => step.id === node.id)?.agentModel).toEqual(node.agentModel)
  })

  it('compiles without model pins and without consulting the model catalog when asked, for comparing a stored plan', () => {
    const blueprint = structuredClone(blueprints[2]!)
    const pinned = buildStudioDraftPlan(processes[2]!, blueprint)
    const unpinned = buildStudioDraftPlan(processes[2]!, blueprint, { pinModels: false })
    expect(pinned.agents.every(agent => agent.model)).toBe(true)
    expect(unpinned.agents.some(agent => 'model' in agent)).toBe(false)
    expect(unpinned).toEqual({ ...pinned, agents: pinned.agents.map(({ model: _model, ...agent }) => agent) })
    const node = blueprint.nodes.find(step => step.kind === 'agent')!
    for (const modelId of ['unlisted-model', 'gpt-5.5-chat']) {
      node.agentModel = { mode: 'selected', complexity: 'auto', modelId }
      expect(() => buildStudioDraftPlan(processes[2]!, blueprint)).toThrow('no substitute')
      expect(buildStudioDraftPlan(processes[2]!, blueprint, { pinModels: false }).agents.map(agent => agent.sourceNodeId)).toEqual(pinned.agents.map(agent => agent.sourceNodeId))
    }
  })

  it('accepts one line of text as a recorded check and nothing else', () => {
    const accepted = studioDraftReconcileRequestSchema.parse({ outcome: 'no-draft-found', note: '  Searched the workflow list for the draft name.  ' })
    expect(accepted.note).toBe('Searched the workflow list for the draft name.')
    expect(studioDraftReconcileRequestSchema.safeParse({ outcome: 'no-draft-found', note: 'x'.repeat(500) }).success).toBe(true)
    for (const invalid of [
      { outcome: 'no-draft-found' }, { outcome: 'no-draft-found', note: '' }, { outcome: 'no-draft-found', note: '   ' },
      { outcome: 'no-draft-found', note: 'x'.repeat(501) }, { outcome: 'no-draft-found', note: 'two\nlines' }, { outcome: 'no-draft-found', note: 'tab\there' },
      { outcome: 'draft-found', note: 'x' }, { outcome: 'no-draft-found', note: 'x', reconciledAt: '2026-11-07T12:00:00.000Z' }, { outcome: 'no-draft-found', note: 'x', status: 'succeeded' },
    ]) expect(studioDraftReconcileRequestSchema.safeParse(invalid).success).toBe(false)
  })

  it('keeps a recorded check on the job and rejects a malformed one', () => {
    const job = {
      id: 'studio-1', processId: processes[2]!.id, processVersion: 1, blueprintVersion: 1, blueprintId: blueprints[2]!.id,
      status: 'failed' as const, stage: 'Stopped', createdAt: '2026-11-07T10:00:00.000Z', updatedAt: '2026-11-07T10:01:00.000Z',
      sourceNodeIds: [], unconfiguredNodeIds: [],
    }
    const reconciliation = { outcome: 'no-draft-found' as const, note: 'Searched the workflow list.', reconciledAt: '2026-11-07T12:00:00.000Z' }
    expect(studioDraftJobSchema.parse({ ...job, reconciliation }).reconciliation).toEqual(reconciliation)
    expect(studioDraftJobSchema.parse(job).reconciliation).toBeUndefined()
    for (const invalid of [{ ...reconciliation, outcome: 'other' }, { ...reconciliation, reconciledAt: 'yesterday' }, { ...reconciliation, extra: true }, { outcome: reconciliation.outcome, note: reconciliation.note }]) {
      expect(studioDraftJobSchema.safeParse({ ...job, reconciliation: invalid }).success).toBe(false)
    }
  })
})