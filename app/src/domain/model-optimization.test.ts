import { describe, expect, it, vi } from 'vitest'
import { money } from './economics'
import {
  createSyntheticModelOptimizationInput, modelWorkloadKey, prepareModelProposal, rankModelAssignments,
  selectModelAssignment, verifyModelBindingReadback,
} from './model-optimization'
import type { ModelOptimizationInput } from './model-optimization'

const fresh = createSyntheticModelOptimizationInput
const ranked = (input = fresh()) => rankModelAssignments(input)
const candidate = (id: string, input = fresh()) => ranked(input).candidates.find((entry) => entry.candidateId === id)!
const assignment = (id: string, input = fresh()) => ranked(input).assignments.find((entry) => entry.assignment.id === id)!

function refreshSyntheticWorkloadPins(input: ModelOptimizationInput): void {
  const key = modelWorkloadKey(input.economics)
  for (const entry of input.candidates) entry.benchmark.pins.workloadKey = key
  for (const entry of input.assignments) entry.evidence.workloadKey = key
}

describe('offline inline model optimization', () => {
  it('reverses token-only price ranking using residual human review and chooses different models per role', () => {
    const input = fresh()
    const before = structuredClone(input)
    const evaluation = ranked(input)
    expect(evaluation.status).toBe('ready')
    expect(evaluation.candidates.every((entry) => entry.evidenceClass === 'synthetic' && entry.sourceRefs.length > 0)).toBe(true)
    expect(candidate('plan:cheap', input)).toMatchObject({ state: 'eligible', expectedNodeCostPerAttemptedCase: money('2.51'), rank: 2 })
    expect(candidate('plan:capable', input)).toMatchObject({ state: 'eligible', expectedNodeCostPerAttemptedCase: money('0.15'), rank: 1 })
    expect(evaluation.nodeRecommendations).toMatchObject([{ nodeId: 'classify', candidateId: 'classify:cheap' }, { nodeId: 'plan', candidateId: 'plan:capable' }])
    expect(evaluation.recommendation).toMatchObject({ kind: 'change', assignmentId: 'cheap-capable' })
    expect(assignment('cheap-capable', input).estimate).toMatchObject({ operatingCost: money(26), costPerSuccessfulCase: money('0.26') })
    expect(input).toEqual(before)
    expect(JSON.parse(JSON.stringify(evaluation))).toEqual(evaluation)
  })

  it.each(['quality', 'factuality', 'safety', 'schemaValidity', 'toolCompliance', 'completionProbability'] as const)('rejects a cheap candidate failing the hard %s gate', (metric) => {
    const input = fresh()
    input.candidates[0].benchmark.metrics[metric] = 0.1
    expect(candidate('classify:cheap', input).state).toBe('ineligible')
    expect(assignment('cheap-capable', input).rank).toBeNull()
    expect(ranked(input).recommendation.assignmentId).toBe('capable-capable')
  })

  it('rejects policy, tool, region, context, lifecycle and latency failures before cost ranking', () => {
    const mutations: ((input: ModelOptimizationInput) => void)[] = [
      (input) => { input.candidates[0].capability.dataPolicyAllowed = false },
      (input) => { input.nodes[0].requiredToolIds = ['not-permitted'] },
      (input) => { input.candidates[0].capability.region = 'different-region' },
      (input) => { input.candidates[0].capability.contextTokens = 119 },
      (input) => { input.candidates[0].capability.lifecycle = 'retired' },
      (input) => { input.candidates[0].benchmark.metrics.latencyP95Ms = 2001 },
      (input) => { input.candidates[0].capability.preview = true },
      (input) => { input.candidates[0].capability.commercialEligible = false },
    ]
    for (const mutate of mutations) {
      const input = fresh()
      mutate(input)
      expect(candidate('classify:cheap', input)).toMatchObject({ state: 'ineligible', rank: null })
    }
  })

  it('requires known support and complete metrics instead of assuming passing defaults', () => {
    const input = fresh()
    input.candidates[0].capability.state = 'unknown'
    expect(candidate('classify:cheap', input).state).toBe('insufficient-evidence')
    input.candidates[0].capability.state = 'verified'
    input.candidates[0].benchmark.metrics.factuality = null
    expect(candidate('classify:cheap', input).state).toBe('insufficient-evidence')
    input.candidates[0].benchmark.metrics.reviewProbability = null
    expect(candidate('classify:cheap', input).expectedNodeCostPerAttemptedCase).toBeNull()
  })

  it('leaves unavailable per-node override, exact pin and readback advisory with no binding', () => {
    const input = fresh()
    for (const entry of input.candidates) entry.capability.perNodeSelection = 'unsupported'
    expect(ranked(input)).toMatchObject({ recommendation: { kind: 'insufficient-evidence', assignmentId: null }, automaticBinding: false })
    expect(candidate('plan:capable', input)).toMatchObject({ state: 'advisory', rank: null, expectedNodeCostPerAttemptedCase: money('0.15') })
    expect(() => selectModelAssignment(ranked(input), 'cheap-capable')).toThrow()
    for (const entry of input.candidates) { entry.capability.perNodeSelection = 'verified'; entry.capability.exactVersionPin = 'unknown' }
    expect(candidate('plan:capable', input).state).toBe('advisory')
    for (const entry of input.candidates) { entry.capability.exactVersionPin = 'verified'; entry.capability.modelReadback = 'stale' }
    expect(candidate('plan:capable', input).state).toBe('advisory')
  })

  it('treats unknown prices as advisory and never ranks a fabricated zero', () => {
    const input = fresh()
    input.economics.priceCards[0].prices[1].amount = { state: 'unknown', reason: 'No verified synthetic meter.' }
    expect(candidate('plan:capable', input)).toMatchObject({ state: 'advisory', expectedNodeCostPerAttemptedCase: null, rank: null })
    expect(assignment('cheap-capable', input)).toMatchObject({ state: 'advisory', rank: null })
    expect(ranked(input).recommendation).toMatchObject({ kind: 'no-change', assignmentId: 'cheap-cheap' })
  })

  it('invalidates prompt, alias, capability, dataset, rubric and process changes', () => {
    const mutations: ((input: ModelOptimizationInput) => void)[] = [
      (input) => { input.nodes[0].configuration.prompt = { id: 'changed-prompt', version: 2 } },
      (input) => { input.candidates[0].model = { ...input.candidates[0].model, alias: 'latest', aliasRevision: 'moved' } },
      (input) => { input.candidates[0].capability.version = 2 },
      (input) => { input.dataset.version = 2 },
      (input) => { input.rubric.version = 2 },
      (input) => { input.economics.scenario.scope = { ...input.economics.scenario.scope, blueprintRevision: 2 } },
    ]
    for (const mutate of mutations) {
      const input = fresh()
      mutate(input)
      const evaluation = ranked(input)
      expect(evaluation.candidates.find((entry) => entry.candidateId === 'classify:cheap')?.state).not.toBe('eligible')
      expect(evaluation.assignments.find((entry) => entry.assignment.id === 'cheap-capable')?.rank ?? null).toBeNull()
      expect(evaluation.recommendation.assignmentId).not.toBe('cheap-capable')
    }
  })

  it('rejects stale, future, tuning-only or inadequately reviewed benchmarks', () => {
    const input = fresh()
    input.candidates[0].benchmark.validUntil = '2026-09-10T00:00:00Z'
    expect(candidate('classify:cheap', input).state).toBe('insufficient-evidence')
    input.candidates[0].benchmark.validUntil = '2026-10-01T00:00:00Z'
    input.candidates[0].benchmark.recordedAt = '2026-09-12T00:00:00Z'
    expect(candidate('classify:cheap', input).state).toBe('insufficient-evidence')
    input.candidates[0].benchmark.recordedAt = '2026-09-10T00:00:00Z'
    input.candidates[0].benchmark.tuningOverlapCount = 1
    expect(candidate('classify:cheap', input).state).toBe('ineligible')
    input.candidates[0].benchmark.tuningOverlapCount = 0
    input.candidates[0].benchmark.safetyReviewedBy = null
    expect(candidate('classify:cheap', input).state).toBe('ineligible')
  })

  it('includes bounded retries, downstream rework and failed fallback effort in process cost', () => {
    const input = fresh()
    const benchmark = input.candidates.find((entry) => entry.id === 'plan:capable')!.benchmark
    benchmark.metrics.retryProbability = 0.5
    benchmark.metrics.downstreamReworkProbability = 0.1
    benchmark.metrics.fallbackProbability = 0.2
    benchmark.metrics.fallbackFailureProbability = 0.25
    expect(candidate('plan:capable', input).expectedNodeCostPerAttemptedCase).toEqual(money('3.725'))
    expect(assignment('cheap-capable', input).estimate?.operatingCost).toEqual(money('383.5'))
    benchmark.metrics.fallbackFailureProbability = null
    expect(candidate('plan:capable', input).state).toBe('insufficient-evidence')
  })

  it('refuses double-counted retry/loop visits in a substitution template', () => {
    const input = fresh()
    input.economics.scenario.variants[1].steps[0].visits = { kind: 'expected', visits: 2, failures: 0.1, includesRetriesAndLoops: true }
    expect(candidate('classify:cheap', input)).toMatchObject({ state: 'advisory', expectedNodeCostPerAttemptedCase: null })
    expect(assignment('cheap-capable', input).rank).toBeNull()
  })

  it('never erases existing tool charges when substituting a model slot', () => {
    const input = fresh()
    input.economics.scenario.variants[1].steps[0].usage = [{ priceId: 'cheap', basis: 'per-visit', quantity: { kind: 'fixed', units: 10, unit: 'execution' } }]
    expect(assignment('cheap-capable', input)).toMatchObject({ state: 'advisory', estimate: null, rank: null })
    expect(ranked(input).recommendation.kind).toBe('insufficient-evidence')
    input.economics.scenario.variants[1].steps[0].usage = []
    input.economics.scenario.variants[1].steps[0].humanEffort = [{
      id: 'existing-effort', role: { id: 'reviewer', version: 1 }, kind: 'work', minutes: 5, probability: 1, basis: 'per-case', overlapGroup: null, controlId: null,
    }]
    expect(candidate('classify:cheap', input).state).toBe('advisory')
    expect(assignment('cheap-capable', input).rank).toBeNull()
  })

  it('blocks globally unsafe assignments even when each local node is cheap and eligible', () => {
    const input = fresh()
    input.assignments[1].evidence.affectedProcesses[0].factuality = 0.5
    expect(candidate('plan:capable', input).state).toBe('eligible')
    expect(assignment('cheap-capable', input)).toMatchObject({ state: 'ineligible', rank: null })
    expect(ranked(input).recommendation.assignmentId).toBe('capable-capable')
    input.assignments[3].evidence.affectedProcesses[0].downstreamInteractions = 'unknown'
    expect(assignment('capable-capable', input).state).toBe('insufficient-evidence')
  })

  it('requires all affected-process revisions and treats shared-agent overrides as advisory', () => {
    const input = fresh()
    input.nodes[0].affectedProcesses.push({ ...input.economics.scenario.scope, processId: 'shared-other-process' })
    expect(ranked(input).recommendation.kind).toBe('insufficient-evidence')
    expect(assignment('cheap-capable', input).gates.some((entry) => entry.code === 'affected-process' && entry.state === 'unknown')).toBe(true)
    input.nodes[0].bindingKind = 'shared-agent'
    expect(candidate('classify:cheap', input).state).toBe('advisory')
  })

  it('never optimizes away process mandatory controls', () => {
    const input = fresh()
    input.economics.scenario.requirements.mandatoryControls.push('approval')
    input.economics.scenario.variants[0].preservedControls.push('approval')
    refreshSyntheticWorkloadPins(input)
    expect(assignment('cheap-capable', input).state).toBe('ineligible')
    input.economics.scenario.variants[1].preservedControls.push('approval')
    input.assignments[1].evidence.affectedProcesses[0].mandatoryControlsPreserved = false
    expect(assignment('cheap-capable', input).state).toBe('ineligible')
  })

  it('keeps whole-process fixed costs, allocation and completed-case denominator', () => {
    const input = fresh()
    input.economics.scenario.sharedCosts.push({ id: 'support', label: 'Shared support', amount: { state: 'known', value: money(100) }, cadence: 'recurring', periodUnit: 'month', source: 'Synthetic', allocation: { kind: 'exclusive' } })
    input.assignments[1].evidence.affectedProcesses[0].completionProbability = 0.95
    expect(assignment('cheap-capable', input).estimate).toMatchObject({ operatingCost: money(126), expectedCompletedCases: 95, costPerSuccessfulCase: money('1.326316') })
  })

  it('retains explicit selection when ranking changes and blocks stale proposals', () => {
    const input = fresh()
    const selection = selectModelAssignment(ranked(input), 'cheap-cheap')
    let evaluation = rankModelAssignments(input, selection)
    expect(evaluation.selection.state).toBe('valid')
    expect(evaluation.recommendation.assignmentId).toBe('cheap-capable')
    input.economics.priceCards[0].prices[1].amount = { state: 'known', value: money(10) }
    evaluation = rankModelAssignments(input, selection)
    expect(evaluation.recommendation).toMatchObject({ kind: 'no-change', assignmentId: 'cheap-cheap' })
    expect(evaluation.selection).toMatchObject({ state: 'stale', value: { assignment: { id: 'cheap-cheap' } } })
    expect(prepareModelProposal(input, selection).status).toBe('blocked')
    input.candidates[0].capability.providerApproved = false
    expect(rankModelAssignments(input, selection).selection.state).toBe('ineligible')
  })

  it('produces a human-review diff and reproducible deltas without automatic binding', () => {
    const input = fresh()
    const selection = selectModelAssignment(ranked(input), 'cheap-capable')
    const proposal = prepareModelProposal(input, selection)
    expect(proposal).toMatchObject({ status: 'proposed', automaticBinding: false, selectedAssignmentId: 'cheap-capable', deltaFromCurrent: { totalCost: money(-236), costPerSuccessfulCase: money('-2.36') } })
    expect(proposal.bindingDiff).toHaveLength(1)
    expect(proposal.bindingDiff[0]).toMatchObject({ nodeId: 'plan', current: { id: 'cheap' }, proposed: { id: 'capable' } })
    expect(proposal.requiredEvaluations.length).toBeGreaterThan(0)
    expect(proposal.rollbackConditions.length).toBeGreaterThan(0)
    expect(JSON.parse(JSON.stringify(proposal))).toEqual(proposal)
  })

  it('reports no eligible model, no complete evidence, and budget exhaustion without inventing a winner', () => {
    const input = fresh()
    input.candidates.forEach((entry) => { entry.capability.providerApproved = false })
    expect(ranked(input).recommendation.kind).toBe('no-eligible-model')
    const noEvidence = fresh()
    noEvidence.assignments = []
    expect(ranked(noEvidence).recommendation.kind).toBe('insufficient-evidence')
    const overBudget = fresh()
    overBudget.search.benchmarkSpend = money('10.01')
    expect(ranked(overBudget)).toMatchObject({ status: 'budget-exhausted', assignments: [], paidModelCalls: 0 })
    overBudget.search.benchmarkSpend = money(0)
    overBudget.search.maximumAssignments = 3
    expect(ranked(overBudget).status).toBe('budget-exhausted')
    const selection = selectModelAssignment(ranked(), 'cheap-capable')
    expect(rankModelAssignments(overBudget, selection).selection).toMatchObject({ state: 'invalid', value: { assignment: { id: 'cheap-capable' } } })
    expect(rankModelAssignments(null, selection).selection).toMatchObject({ state: 'invalid', value: { assignment: { id: 'cheap-capable' } } })
  })

  it('requires fresh workload measurements and exposes low/high frequency and data limits', () => {
    const input = fresh()
    input.economics.scenario.workload.executionFrequency = 1000
    expect(ranked(input).recommendation.kind).toBe('insufficient-evidence')
    refreshSyntheticWorkloadPins(input)
    expect(assignment('cheap-capable', input).estimate?.operatingCost).toEqual(money(260))
    input.economics.scenario.workload.dataVolume.inputTokens = 10000
    refreshSyntheticWorkloadPins(input)
    expect(candidate('plan:capable', input).state).toBe('ineligible')
    expect(ranked(input).recommendation.kind).toBe('no-eligible-model')
  })

  it('accounts for amortized evaluation/change cost across frequencies', () => {
    const low = fresh()
    low.candidates.find((entry) => entry.id === 'plan:capable')!.benchmark.costProfile.evaluationAndChangeCost = money(300)
    expect(ranked(low).recommendation.kind).toBe('no-change')
    low.economics.scenario.workload.executionFrequency = 1000
    refreshSyntheticWorkloadPins(low)
    expect(ranked(low).recommendation.assignmentId).toBe('cheap-capable')
    expect(assignment('cheap-capable', low).estimate).toMatchObject({ operatingCost: money(260), oneTimeCost: money(300), costPerSuccessfulCase: money('0.56') })
  })

  it('checks isolated synthetic readback exactly, including wrong revision, alias and evidence class', () => {
    const input = fresh()
    const record = { scope: input.economics.scenario.scope, nodeId: 'plan', model: input.candidates[3].model, capability: { id: 'capability:plan:capable', version: 1 }, observedAt: '2026-09-11T12:00:00Z', evidenceClass: 'synthetic-fixture' as const }
    expect(verifyModelBindingReadback(record, structuredClone(record))).toMatchObject({ state: 'matched-fixture', authorizesExecution: false })
    expect(verifyModelBindingReadback(record, { ...record, scope: { ...record.scope, blueprintRevision: 2 } }).state).toBe('mismatch')
    expect(verifyModelBindingReadback(record, { ...record, model: { ...record.model, version: 'moved' } }).state).toBe('mismatch')
    expect(verifyModelBindingReadback(record, { ...record, evidenceClass: 'captured' }).state).toBe('mismatch')
  })

  it('makes zero network or paid model calls and rejects malformed inputs', () => {
    const network = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('Network prohibited in offline domain slice.') })
    try {
      expect(ranked().paidModelCalls).toBe(0)
      expect(rankModelAssignments(null).status).toBe('invalid')
      const input = fresh()
      input.candidates[0].benchmark.metrics.quality = NaN
      expect(ranked(input).status).toBe('invalid')
      expect(network).not.toHaveBeenCalled()
    } finally { network.mockRestore() }
  })
})