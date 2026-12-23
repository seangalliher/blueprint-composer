import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canonicalDecisionJson, createQualityRecoveryConfiguration, createRecoveryScenarioInstance, DecisionLab,
  hashDecisionValue, validateCaseBinding, type DecisionContext, type EvaluationConfiguration, type EvidenceAccess, type EvidenceProvenance,
} from './decision-lab.js'
import * as recovery from './recovery.js'

const observedAt = '2026-09-11T12:00:00.000Z'
const context: DecisionContext = {
  workspaceId: 'workspace', processId: 'process-quality', processRevision: { version: 1, contentHash: 'a'.repeat(64) },
  blueprintRevision: { blueprintId: 'quality-hold-recovery', revisionId: 'quality-revision-1', version: 1, contentHash: 'b'.repeat(64) },
}
const provenance: EvidenceProvenance = { kind: 'synthetic', sourceId: 'fixture', sourceRevision: 'fixture-v1', contentHash: 'c'.repeat(64), recordedAt: observedAt, ownerId: 'quality-owner' }
const access: EvidenceAccess = { scopeId: 'quality-fixtures', sourceIds: ['fixture'], requiredRoles: ['reader'] }
const allow = () => true
const lab = (authorize = allow) => new DecisionLab({ authorize, clock: () => new Date(observedAt) })

async function fixture(selectedContext = context) {
  const configuration = await createQualityRecoveryConfiguration({ id: 'quality-config', version: 1, context: selectedContext, provenance, access })
  const scenario = await createRecoveryScenarioInstance({ version: 1, configuration, inputs: structuredClone(recovery.seedScenario), provenance, access })
  return { configuration, scenario }
}

async function rehash(configuration: EvaluationConfiguration) {
  const { contentHash: _oldHash, ...core } = configuration
  return { ...core, contentHash: await hashDecisionValue(core) }
}

afterEach(() => vi.restoreAllMocks())

describe('explicit case evaluation binding', () => {
  it('uses browser-compatible SHA-256 and sorted JSON without accepting non-JSON or oversized inputs', async () => {
    const value = { second: 2, first: { z: true, a: [1, 'USD'] } }
    expect(await hashDecisionValue({})).toBe('44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a')
    expect(canonicalDecisionJson(value)).toBe('{"first":{"a":[1,"USD"],"z":true},"second":2}')
    expect(await hashDecisionValue(value)).toBe(await hashDecisionValue({ first: { a: [1, 'USD'], z: true }, second: 2 }))
    for (const invalid of [NaN, Infinity, new Date(), () => null, new Array(2), 'x'.repeat(100_001)]) expect(() => canonicalDecisionJson(invalid)).toThrow()
    const cyclic: { self?: unknown } = {}; cyclic.self = cyclic
    expect(() => canonicalDecisionJson(cyclic)).toThrow()
  })

  it.each(['process-invoice', 'process-equipment', 'quality-hold-recovery'])('does not infer configuration from %s or carry quality selection and budget into it', async processId => {
    const session = lab()
    const { configuration, scenario } = await fixture()
    await session.bind(context, configuration, scenario)
    await session.evaluate(context)
    await session.selectAlternative(context, 'transfer')
    await session.setBudget(context, 7000)
    const other = { ...context, processId }
    expect(await session.view(other)).toMatchObject({ status: 'no-configuration', message: 'No scenario configured', budget: null, selectedPlanId: null, result: null, history: [] })
    expect(await session.bind(other, configuration, scenario)).toMatchObject({ status: 'stale-revision', budget: null, selectedPlanId: null, result: null })
    expect(await session.view(context)).toMatchObject({ budget: 7000, selectedPlanId: 'transfer' })
  })

  it('isolates variants and blueprint/process revisions by exact identity and hash', async () => {
    const session = lab()
    const { configuration, scenario } = await fixture()
    await session.bind(context, configuration, scenario)
    await session.evaluate(context)
    for (const other of [
      { ...context, workspaceId: 'other-workspace' }, { ...context, variantId: 'redesign-1' },
      { ...context, processRevision: { ...context.processRevision, version: 2 } },
      { ...context, processRevision: { ...context.processRevision, contentHash: 'f'.repeat(64) } },
      { ...context, blueprintRevision: { ...context.blueprintRevision, revisionId: 'other' } },
      { ...context, blueprintRevision: { ...context.blueprintRevision, version: 2 } },
      { ...context, blueprintRevision: { ...context.blueprintRevision, contentHash: 'd'.repeat(64) } },
    ]) {
      expect((await session.view(other)).status).toBe('no-configuration')
      expect((await validateCaseBinding(other, configuration, scenario, allow)).status).toBe('stale-revision')
    }
  })

  it('distinguishes unconfigured, missing, invalid, unsupported, stale, and denied states', async () => {
    const { configuration, scenario } = await fixture()
    expect((await validateCaseBinding(context, undefined, undefined, allow)).status).toBe('no-configuration')
    expect((await validateCaseBinding(context, {}, scenario, allow)).status).toBe('invalid')
    expect((await validateCaseBinding(context, configuration, undefined, allow)).status).toBe('missing-input')
    expect((await validateCaseBinding(context, configuration, { ...scenario, inputs: undefined }, allow)).status).toBe('missing-input')
    expect((await validateCaseBinding(context, configuration, { ...scenario, inputHash: undefined }, allow)).status).toBe('missing-input')
    expect((await validateCaseBinding(context, configuration, scenario, () => false)).status).toBe('access-denied')
    expect((await validateCaseBinding(context, configuration, scenario, () => { throw new Error('private token') })).status).toBe('access-denied')
    expect((await validateCaseBinding(context, configuration, { ...scenario, configuration: { ...scenario.configuration, version: 2 } }, allow)).status).toBe('stale-revision')
    for (const unsupported of [
      { ...configuration, family: 'invoice-v1' }, { ...configuration, evaluator: { ...configuration.evaluator, id: 'inventedSimulator' } },
      { ...configuration, evaluator: { ...configuration.evaluator, version: '2' } },
    ]) expect((await validateCaseBinding(context, await rehash(unsupported), scenario, allow)).status).toBe('unsupported-evaluator')
  })

  it('rejects tampered configuration/schema/rule/metric/unit pins and scenario identities', async () => {
    const { configuration, scenario } = await fixture()
    expect(await validateCaseBinding(context, { ...configuration, contentHash: 'd'.repeat(64) }, scenario, allow)).toMatchObject({ status: 'invalid', code: 'CONFIGURATION_HASH_MISMATCH' })
    for (const changed of [
      { ...configuration, inputSchema: { ...configuration.inputSchema, version: 2 } },
      { ...configuration, outputSchema: { ...configuration.outputSchema, contentHash: 'e'.repeat(64) } },
      { ...configuration, hardRules: configuration.hardRules.slice(1) },
      { ...configuration, metrics: configuration.metrics.slice(1) },
      { ...configuration, units: { ...configuration.units, money: { dimension: 'money' as const, unit: 'currency' as const, currency: 'EUR' } } },
    ]) expect(await validateCaseBinding(context, await rehash(changed), scenario, allow)).toMatchObject({ status: 'invalid', code: 'CONTRACT_MISMATCH' })
    expect(await validateCaseBinding(context, configuration, { ...scenario, id: 'other-case' }, allow)).toMatchObject({ status: 'invalid', code: 'SCENARIO_ID_MISMATCH' })
    expect(await validateCaseBinding(context, configuration, { ...scenario, inputHash: 'e'.repeat(64) }, allow)).toMatchObject({ status: 'invalid', code: 'INPUT_HASH_MISMATCH' })
  })

  it('validates actual input shape, bounded arrays, unique IDs, currency and synthetic-only provenance', async () => {
    const { configuration, scenario } = await fixture()
    for (const inputs of [
      { ...recovery.seedScenario, dataMode: 'captured' }, { ...recovery.seedScenario, budget: NaN },
      { ...recovery.seedScenario, incident: { ...recovery.seedScenario.incident, currency: 'EUR' } },
      { ...recovery.seedScenario, candidates: Array(33).fill(recovery.seedScenario.candidates[0]) },
      { ...recovery.seedScenario, demand: [...recovery.seedScenario.demand, recovery.seedScenario.demand[0]] },
      { ...recovery.seedScenario, candidates: [{ ...recovery.seedScenario.candidates[0], quantity: -1 }] },
    ]) expect((await validateCaseBinding(context, configuration, { ...scenario, inputs }, allow)).status).toBe('invalid')
    expect((await validateCaseBinding(context, configuration, { ...scenario, inputs: { ...recovery.seedScenario, incident: undefined } }, allow)).status).toBe('missing-input')
    expect((await validateCaseBinding(context, configuration, { ...scenario, provenance: { ...provenance, kind: 'recorded-replay' } }, allow)).status).toBe('invalid')
    expect((await validateCaseBinding(context, configuration, { ...scenario, access: { ...access, sourceIds: ['unrelated-source'] } }, allow)).status).toBe('invalid')
  })
})

describe('contextual DecisionLab state and proposals', () => {
  it('calls the proven recovery evaluator and keeps selection independent of recommendation', async () => {
    const evaluator = vi.spyOn(recovery, 'evaluateRecovery')
    const session = lab()
    const { configuration, scenario } = await fixture()
    expect((await session.bind(context, configuration, scenario)).status).toBe('ready')
    const first = await session.evaluate(context)
    expect(evaluator).toHaveBeenCalledWith(recovery.seedScenario, 5000)
    expect(first.result?.evaluations).toEqual(recovery.evaluateRecovery(recovery.seedScenario, 5000))
    expect(first).toMatchObject({ selectedPlanId: null, recommendedPlanId: 'transfer' })
    await session.selectAlternative(context, 'transfer')
    expect((await session.setBudget(context, 7000)).status).toBe('stale-revision')
    const second = await session.evaluate(context)
    expect(second).toMatchObject({ selectedPlanId: 'transfer', recommendedPlanId: 'expedite', budget: 7000 })
    expect(second.history[0]).toMatchObject({ state: 'historical', record: { id: first.result!.id, evaluatedAt: observedAt, budget: { incrementalCostLimit: 5000 } } })
    expect(second.result!.evaluationInputHash).not.toBe(first.result!.evaluationInputHash)
  })

  it('restores only the exact context, is idempotent on replay, and does not expose mutable internal records', async () => {
    const session = lab()
    const { configuration, scenario } = await fixture()
    await session.bind(context, configuration, scenario)
    const result = await session.evaluate(context)
    await session.selectAlternative(context, 'transfer')
    result.result!.evaluations[0].incrementalCost = 0
    const restored = await session.bind(context, structuredClone(configuration), structuredClone(scenario))
    expect(restored.result?.evaluations[0].incrementalCost).toBe(2400)
    expect(restored.selectedPlanId).toBe('transfer')
    const replay = await session.evaluate(context)
    expect(replay.history).toHaveLength(1)
    expect(replay.result?.id).toBe(result.result?.id)
    expect((await session.view({ ...context, variantId: 'unbound' })).result).toBeNull()
  })

  it('coalesces concurrent evaluation replay into one dated result', async () => {
    const session = lab()
    const { configuration, scenario } = await fixture()
    const evaluator = vi.spyOn(recovery, 'evaluateRecovery')
    await session.bind(context, configuration, scenario)
    const [first, second] = await Promise.all([session.evaluate(context), session.evaluate(context)])
    expect(first.result?.id).toBe(second.result?.id)
    expect(second.history).toHaveLength(1)
    expect(evaluator).toHaveBeenCalledTimes(1)
  })

  it('retains history but blocks stale proposals after scenario, input, or configuration changes', async () => {
    for (const change of ['scenario', 'input', 'configuration']) {
      const session = lab()
      const { configuration, scenario } = await fixture()
      await session.bind(context, configuration, scenario)
      const first = await session.evaluate(context)
      await session.selectAlternative(context, 'transfer')
      const nextConfiguration = change === 'configuration' ? await createQualityRecoveryConfiguration({ id: configuration.id, version: 2, context, provenance, access }) : configuration
      const nextScenario = await createRecoveryScenarioInstance({
        configuration: nextConfiguration, version: 2, provenance, access,
        inputs: { ...structuredClone(recovery.seedScenario), ...(change === 'input' ? { budget: 7000 } : {}) },
      })
      const changed = await session.bind(context, nextConfiguration, nextScenario)
      expect(changed.status).toBe('stale-revision')
      expect(changed.history[0].record.id).toBe(first.result!.id)
      expect(changed.selectedPlanId).toBeNull()
      await expect(session.prepareProposal(context, first.result!.id)).rejects.toThrow('STALE_RESULT')
      const next = await session.evaluate(context)
      expect(next.history).toHaveLength(2)
      await expect(session.prepareProposal(context, first.result!.id)).rejects.toThrow('STALE_RESULT')
    }
  })

  it('blocks results when the evaluator changes or access is revoked without leaking history', async () => {
    let permitted = true
    const session = lab(() => permitted)
    const { configuration, scenario } = await fixture()
    await session.bind(context, configuration, scenario)
    const first = await session.evaluate(context)
    await session.selectAlternative(context, 'transfer')
    permitted = false
    expect(await session.view(context)).toMatchObject({ status: 'access-denied', budget: null, result: null, history: [], selectedPlanId: null })
    await expect(session.prepareProposal(context, first.result!.id)).rejects.toThrow('access-denied')
    permitted = true
    const changed = await rehash({ ...configuration, evaluator: { id: 'evaluateRecovery', version: '2' } })
    const unsupported = await session.bind(context, changed, scenario)
    expect(unsupported.status).toBe('unsupported-evaluator')
    expect(unsupported.result).toBeNull()
    expect(unsupported.history[0]).toMatchObject({ state: 'historical', record: { id: first.result!.id, evaluatedAt: observedAt } })
    await expect(session.prepareProposal(context, first.result!.id)).rejects.toThrow('unsupported-evaluator')
  })

  it('records failed evaluations without fabricating results or retaining unsafe exception details', async () => {
    const session = lab()
    const { configuration, scenario } = await fixture()
    await session.bind(context, configuration, scenario)
    vi.spyOn(recovery, 'evaluateRecovery').mockImplementation(() => { throw new Error('token=private model reasoning') })
    const result = await session.evaluate(context)
    expect(result).toMatchObject({ status: 'failed', result: { status: 'failed', evaluations: [], errorCode: 'EVALUATOR_FAILED' }, recommendedPlanId: null })
    expect(JSON.stringify(result)).not.toContain('private')
    await expect(session.prepareProposal(context, result.result!.id)).rejects.toThrow('STALE_RESULT')
  })

  it('exports exact lineage and proposed-only semantics, never approval or an executed action', async () => {
    const session = lab()
    const selectedContext = { ...context, variantId: 'preserve-1' }
    const { configuration, scenario } = await fixture(selectedContext)
    await session.bind(selectedContext, configuration, scenario)
    await session.setBudget(selectedContext, 7000)
    const result = await session.evaluate(selectedContext)
    await session.selectAlternative(selectedContext, 'transfer')
    const proposal = await session.prepareProposal(selectedContext, result.result!.id)
    expect(proposal).toMatchObject({
      status: 'PROPOSED', executionStatus: 'NOT_EXECUTED', businessApproval: 'NOT_GRANTED',
      actualOutcome: { status: 'NOT_MEASURED' }, evidenceState: 'synthetic-projection',
      selectedPlanId: 'transfer', recommendedPlanId: 'expedite',
      lineage: { context: selectedContext, configuration: scenario.configuration, scenario: { id: scenario.id, version: scenario.version, inputHash: scenario.inputHash }, evaluator: configuration.evaluator, evaluationId: result.result!.id },
      budget: { incrementalCostLimit: 7000, currency: 'USD', cashIsSeparate: true }, inputSnapshot: recovery.seedScenario,
    })
    expect(await hashDecisionValue(proposal.inputSnapshot)).toBe(proposal.lineage.scenario.inputHash)
    expect(await hashDecisionValue({ inputHash: proposal.lineage.scenario.inputHash, budget: proposal.budget })).toBe(proposal.lineage.evaluationInputHash)
    expect(proposal.constraints).toEqual(configuration.hardRules)
  })

  it('rejects invalid budgets, unavailable data, non-action alternatives, and obsolete result replay', async () => {
    const session = lab()
    for (const budget of [-1, NaN, Infinity]) await expect(session.setBudget(context, budget)).rejects.toThrow('INVALID_BUDGET')
    await expect(session.prepareProposal(context, 'missing')).rejects.toThrow('no-configuration')
    const { configuration, scenario } = await fixture()
    await session.bind(context, configuration, { ...scenario, inputs: undefined })
    expect((await session.evaluate(context)).status).toBe('missing-input')
    await session.bind(context, configuration, scenario)
    const result = await session.evaluate(context)
    await expect(session.prepareProposal(context, result.result!.id)).rejects.toThrow('INELIGIBLE_PROPOSAL')
    for (const planId of ['wait', 'uncleared', 'expedite']) {
      await session.selectAlternative(context, planId)
      await expect(session.prepareProposal(context, result.result!.id)).rejects.toThrow('INELIGIBLE_PROPOSAL')
    }
    await expect(session.selectAlternative(context, 'not-a-plan')).rejects.toThrow('UNKNOWN_ALTERNATIVE')
    await session.setBudget(context, 0)
    await expect(session.prepareProposal(context, result.result!.id)).rejects.toThrow('STALE_RESULT')
  })
})