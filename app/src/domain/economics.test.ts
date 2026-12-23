import { describe, expect, it } from 'vitest'
import {
  addMoney, createSyntheticEconomicsInput, evaluateEconomics, expectedStepVisits, money, multiplyMoney,
  multiplyExpectedValues, prepareEconomicsProposal, runEconomicsWhatIf, selectEconomicsVariant, subtractMoney,
} from './economics'

const fresh = createSyntheticEconomicsInput
const hybrid = (input = fresh()) => evaluateEconomics(input).estimates.find((estimate) => estimate.variant.id === 'hybrid')!

describe('deterministic economic money', () => {
  it('keeps fractional-cent prices and decimal sums as JSON-safe micro-units', () => {
    expect(addMoney([money('0.1'), money('0.2')], 'USD')).toEqual(money('0.3'))
    expect(money('0.0000005').micros).toBe(1)
    expect(money('-0.0000005').micros).toBe(-1)
    expect(money(1e-7).micros).toBe(0)
    expect(JSON.parse(JSON.stringify(money('0.000001')))).toEqual({ currency: 'USD', micros: 1 })
  })

  it('rounds a complete charge once and retains negative deltas', () => {
    expect(multiplyMoney(money(60), [100, 6], [60])).toEqual(money(600))
    expect(multiplyMoney(money('0.01'), [100, 0.25])).toEqual(money('0.25'))
    expect(subtractMoney(money(600), money(1250))).toEqual(money(-650))
    expect(multiplyMoney(money('0.000001'), [0.5, 3])).toEqual(money('0.000002'))
  })

  it('rejects nonfinite values, malformed decimals, unsafe totals and mixed currencies', () => {
    for (const amount of [NaN, Infinity, 'unknown', '1e999999', '']) expect(() => money(amount)).toThrow()
    expect(() => money('9007199254.740992')).toThrow(/safe integer/)
    expect(() => addMoney([money(1, 'USD'), money(1, 'EUR')], 'USD')).toThrow(/currencies/)
    expect(() => addMoney([{ currency: 'USD', micros: Number.MAX_SAFE_INTEGER }, money('0.000001')], 'USD')).toThrow(/safe integer/)
    expect(() => multiplyMoney(money(1), [1], [0])).toThrow(/positive divisor/)
    expect(() => money(1, 'usd')).toThrow()
  })
})

describe('versioned process economics', () => {
  it('reproduces the reference without presenting capacity as cash or execution evidence', () => {
    const input = fresh()
    const before = structuredClone(input)
    const evaluation = evaluateEconomics(input)
    expect(evaluation).toMatchObject({ status: 'ready', evidenceClass: 'estimate', inputClass: 'synthetic' })
    expect(evaluation.estimates[0].operatingCost).toEqual(money(600))
    expect(hybrid(input)).toMatchObject({
      status: 'ready', operatingCost: money(250), oneTimeCost: money(1000), totalCost: money(1250),
      comparison: {
        operatingSavings: money(350), netBenefit: money(-650), roiOnInvestmentPercent: -65,
        capacityReleasedMinutes: 400, economicLaborSavings: money(400), laborCashSavings: money(0),
        incrementalUsageCost: money(50), cashOperatingSavings: money(-50), cashNetBenefit: money(-1050),
        economicPayback: { state: 'not-reached', period: null }, breakEven: { state: 'linear-estimate', casesPerPeriod: 286 },
      },
    })
    expect(evaluation.recommendation.kind).toBe('no-change')
    expect(JSON.parse(JSON.stringify(evaluation))).toEqual(evaluation)
    expect(input).toEqual(before)
  })

  it('compares all four execution styles over the same horizon and computes cumulative payback', () => {
    const input = fresh()
    input.scenario.period.count = 12
    const current = structuredClone(input.scenario.variants[1])
    current.id = 'current'
    current.kind = 'current-automation'
    current.steps[0].humanEffort[0].minutes = 4
    current.fixedCosts = []
    const agent = structuredClone(input.scenario.variants[1])
    agent.id = 'agent'
    agent.kind = 'agent'
    agent.steps[0].humanEffort[0].minutes = 1
    input.scenario.variants.push(current, agent)
    const evaluation = evaluateEconomics(input)
    expect(evaluation.estimates).toHaveLength(4)
    expect(hybrid(input).comparison).toMatchObject({ netBenefit: money(3200), economicPayback: { state: 'reached', period: 3 }, cashPayback: { state: 'not-reached', period: null } })
    expect(evaluation.recommendation).toMatchObject({ kind: 'change', variantId: 'agent' })
  })

  it('handles zero cases and zero investment without fabricated denominators', () => {
    const input = fresh()
    input.scenario.workload.executionFrequency = 0
    expect(hybrid(input)).toMatchObject({ operatingCost: money(0), totalCost: money(1000), costPerAttemptedCase: null, costPerSuccessfulCase: null })
    input.scenario.variants[1].fixedCosts = []
    expect(hybrid(input).comparison).toMatchObject({ roiOnInvestmentPercent: null, totalCostReductionPercent: null, economicPayback: { state: 'not-required', period: 0 } })
  })

  it('requires a reviewed realization mechanism and keeps cash and economic views separate', () => {
    const input = fresh()
    input.scenario.realization.fraction = 0.5
    expect(evaluateEconomics(input).status).toBe('invalid')
    input.scenario.realization = { fraction: 0.5, reviewed: true, mechanism: 'Synthetic avoided contractor spend; no employment action.' }
    expect(hybrid(input).comparison).toMatchObject({ laborCashSavings: money(200), cashOperatingSavings: money(150), netBenefit: money(-650) })
  })

  it.each(['unknown', 'stale', 'inaccessible', 'unsupported', 'not-applicable'] as const)('never replaces %s role rates with zero', (state) => {
    const input = fresh()
    input.rateCards[0].rates[0].amount = { state, reason: 'Explicit unavailable fixture.' }
    expect(hybrid(input)).toMatchObject({ status: 'advisory', operatingCost: null, comparison: null, rank: null })
    expect(evaluateEconomics(input).recommendation.kind).toBe('insufficient-evidence')
  })

  it('pins exact role, rate, price versions and dates through the entire horizon', () => {
    const input = fresh()
    input.scenario.rateCard.version = 2
    expect(hybrid(input).operatingCost).toBeNull()
    input.scenario.rateCard.version = 1
    input.roles[0].version = 2
    expect(hybrid(input).operatingCost).toBeNull()
    input.roles[0].version = 1
    input.priceCards[0].validUntil = '2026-09-15'
    expect(hybrid(input)).toMatchObject({ status: 'advisory', operatingCost: null })
    input.priceCards[0].validUntil = '2026-09-30'
    expect(hybrid(input).status).toBe('ready')
    input.scenario.period.count = 2
    expect(hybrid(input).status).toBe('advisory')
  })

  it('rejects unsupported currency conversion, units, repeated rates, and loaded-rate overhead', () => {
    const input = fresh()
    input.rateCards[0].rates[0].amount = { state: 'known', value: money(60, 'EUR') }
    expect(hybrid(input).status).toBe('invalid')
    input.rateCards[0].rates[0].amount = { state: 'known', value: money(60) }
    input.rateCards[0].rates[0].overheadFraction = 0.2
    expect(hybrid(input).issues.some((entry) => entry.code === 'double-overhead')).toBe(true)
    input.rateCards[0].rates[0].overheadFraction = 0
    input.priceCards[0].prices[0].unit = 'credit'
    expect(hybrid(input).status).toBe('invalid')
    input.priceCards[0].prices[0].unit = 'execution'
    input.rateCards[0].rates.push(structuredClone(input.rateCards[0].rates[0]))
    expect(evaluateEconomics(input).status).toBe('invalid')
  })

  it('converts minute rates explicitly and does not charge waiting time', () => {
    const input = fresh()
    input.rateCards[0].rates[0].unit = 'minute'
    input.rateCards[0].rates[0].amount = { state: 'known', value: money(1) }
    input.scenario.variants[1].steps[0].waitingMinutes = 100000
    expect(hybrid(input).operatingCost).toEqual(money(250))
  })

  it('aggregates fractional labor before rounding and multiplies expected quantities deterministically', () => {
    const input = fresh()
    input.rateCards[0].rates[0].unit = 'minute'
    input.rateCards[0].rates[0].amount = { state: 'known', value: money('0.000001') }
    input.scenario.variants[1].steps[0].humanEffort[0].minutes = 0.4
    input.scenario.variants[1].steps[0].usage = []
    expect(hybrid(input).operatingCost).toEqual(money('0.00004'))
    expect(multiplyExpectedValues([0.1, 0.2])).toBe(0.02)
    expect(() => multiplyExpectedValues([Infinity])).toThrow()
    expect(() => multiplyExpectedValues([1e12, 1e12])).toThrow()
  })

  it('uses geometric bounded retries, branch probability, loops and terminal failure effort once', () => {
    const input = fresh()
    const step = input.scenario.variants[1].steps[0]
    step.visits = { kind: 'derived', reachProbability: 0.5, loopCount: 2, retryProbability: 0.5, maxRetries: 2 }
    expect(expectedStepVisits(step, input.scenario.workload.dataVolume)).toEqual({ visits: 1.75, failures: 0.125, batches: 1 })
    step.humanEffort.push({ ...step.humanEffort[0], id: 'failed-fallback', kind: 'fallback', minutes: 10, basis: 'per-failure' })
    expect(hybrid(input).operatingCost).toEqual(money('562.5'))
    step.visits = { kind: 'expected', visits: 1.75, failures: 0.125, includesRetriesAndLoops: true }
    expect(hybrid(input).operatingCost).toEqual(money('562.5'))
    Object.assign(step.visits, { maxRetries: 2 })
    expect(evaluateEconomics(input).status).toBe('invalid')
  })

  it('charges failed cases and leaves unknown/zero successful outcome denominators null', () => {
    const input = fresh()
    input.scenario.requirements.minimumCompletionProbability = 0
    input.scenario.variants[1].completionProbability = 0.5
    expect(hybrid(input)).toMatchObject({ operatingCost: money(250), costPerSuccessfulCase: money(25), expectedCompletedCases: 50 })
    input.scenario.variants[1].completionProbability = 0
    expect(hybrid(input)).toMatchObject({ operatingCost: money(250), costPerSuccessfulCase: null })
    input.scenario.variants[1].completionProbability = null
    expect(hybrid(input)).toMatchObject({ status: 'advisory', costPerSuccessfulCase: null, expectedCompletedCases: null })
  })

  it('allocates shared costs once and preserves fixed costs when case volume is zero', () => {
    const input = fresh()
    input.scenario.sharedCosts.push({
      id: 'license', label: 'Shared license', amount: { state: 'known', value: money(100) }, cadence: 'recurring', periodUnit: 'month', source: 'Synthetic subscription',
      allocation: { kind: 'shared', poolId: 'subscription', shares: [{ processId: input.scenario.scope.processId, fraction: 0.25 }, { processId: 'other-process', fraction: 0.75 }] },
    })
    expect(hybrid(input).operatingCost).toEqual(money(275))
    expect(hybrid(input).comparison?.netBenefit).toEqual(money(-650))
    input.scenario.workload.executionFrequency = 0
    expect(hybrid(input).operatingCost).toEqual(money(25))
    input.scenario.variants[1].fixedCosts.push(structuredClone(input.scenario.sharedCosts[0]))
    expect(hybrid(input).status).toBe('invalid')
  })

  it('rejects overallocated shared costs, absent allocation and incompatible periods', () => {
    const input = fresh()
    const cost = input.scenario.variants[1].fixedCosts[0]
    cost.allocation = { kind: 'shared', poolId: 'implementation', shares: [{ processId: 'other', fraction: 1 }] }
    expect(hybrid(input).oneTimeCost).toBeNull()
    cost.allocation.shares.push({ processId: input.scenario.scope.processId, fraction: 0.2 })
    expect(hybrid(input).status).toBe('invalid')
    cost.allocation = { kind: 'exclusive' }
    cost.periodUnit = 'year'
    expect(hybrid(input).status).toBe('invalid')
  })

  it('conserves a shared pool at micro-unit precision across independent processes', () => {
    const input = fresh()
    input.scenario.workload.executionFrequency = 0
    input.scenario.sharedCosts = [{
      id: 'small-pool', label: 'One micro-unit pool', amount: { state: 'known', value: money('0.000001') }, cadence: 'recurring', periodUnit: 'month', source: 'Synthetic',
      allocation: { kind: 'shared', poolId: 'one-micro', shares: [{ processId: 'process-b', fraction: 0.5 }, { processId: 'process-a', fraction: 0.5 }] },
    }]
    input.scenario.scope.processId = 'process-a'
    const first = hybrid(input).operatingCost!
    input.scenario.scope.processId = 'process-b'
    const second = hybrid(input).operatingCost!
    expect(first).toEqual(money('0.000001'))
    expect(second).toEqual(money(0))
    expect(addMoney([first, second], 'USD')).toEqual(money('0.000001'))
  })

  it('applies included consumption once per period and rejects duplicate covered meters', () => {
    const input = fresh()
    input.priceCards[0].prices[0].includedUnitsPerPeriod = 50
    input.scenario.variants[1].steps.push({ ...structuredClone(input.scenario.variants[1].steps[0]), id: 'second-step', humanEffort: [] })
    expect(hybrid(input).operatingCost).toEqual(money(275))
    expect(hybrid(input).comparison?.breakEven.state).toBe('unmodeled')
    input.priceCards[0].prices.push({ ...structuredClone(input.priceCards[0].prices[0]), id: 'direct-tokens' })
    input.scenario.variants[1].steps[0].usage.push({ priceId: 'direct-tokens', basis: 'per-visit', quantity: { kind: 'fixed', units: 1, unit: 'execution' } })
    expect(hybrid(input).issues.some((entry) => entry.code === 'duplicate-meter')).toBe(true)
  })

  it('counts explicit same-person overlapping active minutes once and rejects ambiguous overlap', () => {
    const input = fresh()
    const effort = input.scenario.variants[1].steps[0].humanEffort[0]
    effort.overlapGroup = 'same-reviewer'
    input.scenario.variants[1].steps[0].humanEffort.push({ ...effort, id: 'parallel-supervision', kind: 'supervision', minutes: 1, controlId: null })
    expect(hybrid(input).operatingCost).toEqual(money(250))
    input.scenario.variants[1].steps[0].humanEffort[1].probability = 0.5
    expect(hybrid(input).status).toBe('invalid')
  })

  it('blends adoption/ramp without scaling away fixed costs or investment', () => {
    const input = fresh()
    input.scenario.variants[1].adoptionRate = 0.5
    expect(hybrid(input)).toMatchObject({ operatingCost: money(425), oneTimeCost: money(1000), comparison: { capacityReleasedMinutes: 200 } })
    input.scenario.period.count = 2
    input.scenario.variants[1].rampUpByPeriod = [0, 1]
    expect(hybrid(input).periods.map((period) => period.operatingCost)).toEqual([money(600), money(425)])
    input.scenario.variants[1].rampUpByPeriod = [1]
    expect(hybrid(input).status).toBe('invalid')
  })

  it('retains required baseline investment during partial adoption and charges common pools once', () => {
    const input = fresh()
    input.scenario.variants[0].fixedCosts = [{ ...structuredClone(input.scenario.variants[1].fixedCosts[0]), id: 'baseline-setup', amount: { state: 'known', value: money(100) } }]
    input.scenario.variants[1].adoptionRate = 0.5
    expect(hybrid(input)).toMatchObject({ oneTimeCost: money(1100), comparison: { incrementalInvestment: money(1000) } })
    input.scenario.variants[1].adoptionRate = 1
    expect(hybrid(input)).toMatchObject({ oneTimeCost: money(1000), comparison: { incrementalInvestment: money(900) } })
  })

  it('exposes nonlinear batching, context overflow, and unmodeled or exceeded capacity', () => {
    const input = fresh()
    const step = input.scenario.variants[1].steps[0]
    step.visits = { kind: 'derived', reachProbability: 1, loopCount: 1, retryProbability: 0, maxRetries: 0 }
    step.batching = { dimension: 'records', size: 10, maximumBatches: 2, includeEmptyBatch: false }
    input.scenario.workload.dataVolume.records = 10
    expect(hybrid(input).operatingCost).toEqual(money(250))
    input.scenario.workload.dataVolume.records = 11
    expect(hybrid(input).operatingCost).toEqual(money(500))
    input.scenario.workload.dataVolume.records = 21
    expect(hybrid(input).status).toBe('infeasible')
    input.scenario.workload.dataVolume.records = 10
    input.scenario.workload.dataVolume.inputTokens = 100001
    expect(hybrid(input).issues.some((entry) => entry.code === 'context-overflow')).toBe(true)
    input.scenario.workload.dataVolume.inputTokens = 100
    input.scenario.variants[1].capacity.maxCasesPerPeriod = null
    expect(hybrid(input).status).toBe('advisory')
    input.scenario.variants[1].capacity.maxCasesPerPeriod = 10
    expect(hybrid(input).status).toBe('infeasible')
  })

  it('never recommends removal of mandatory controls even with favorable costs', () => {
    const input = fresh()
    input.scenario.variants[1].fixedCosts = []
    input.scenario.variants[1].preservedControls = []
    const evaluation = evaluateEconomics(input)
    expect(evaluation.estimates[1]).toMatchObject({ status: 'infeasible', rank: null })
    expect(evaluation.recommendation.kind).toBe('no-feasible-candidate')
    expect(() => selectEconomicsVariant(evaluation, 'hybrid')).toThrow()
  })

  it('does not weaken mandatory human controls through review sensitivity or cost inputs', () => {
    const input = fresh()
    const result = runEconomicsWhatIf(input, { executionFrequencies: [100], dataVolumes: [input.scenario.workload.dataVolume], reviewProbabilities: [0] })
    expect(result.cells[0].evaluation.estimates[1].operatingCost).toEqual(money(250))
    input.scenario.variants[1].steps[0].humanEffort[0].probability = 0
    expect(hybrid(input).status).toBe('infeasible')
    input.scenario.variants[1].steps[0].humanEffort = []
    expect(hybrid(input).issues.some((entry) => entry.code === 'mandatory-control-effort')).toBe(true)
  })

  it('does not move mandatory controls onto failure-only or conditionally reached paths', () => {
    const input = fresh()
    input.scenario.variants[1].steps[0].humanEffort[0].basis = 'per-failure'
    expect(hybrid(input).issues.some((entry) => entry.code === 'mandatory-control-coverage')).toBe(true)
    input.scenario.variants[1].steps[0].humanEffort[0].basis = 'per-visit'
    input.scenario.variants[1].steps[0].visits = { kind: 'derived', reachProbability: 0.5, loopCount: 2, retryProbability: 0, maxRetries: 0 }
    expect(hybrid(input).status).toBe('infeasible')
  })

  it('uses an over-budget baseline as a comparator without treating it as a feasible proposal', () => {
    const input = fresh()
    input.scenario.period.count = 12
    input.scenario.budgets.operatingPerPeriod = money(500)
    const evaluation = evaluateEconomics(input)
    expect(evaluation.estimates[0]).toMatchObject({ status: 'infeasible', rank: null })
    expect(evaluation.recommendation).toMatchObject({ kind: 'change', variantId: 'hybrid' })
  })

  it('keeps recommendation and selection distinct, with explicit stale and infeasible states', () => {
    const input = fresh()
    const selection = selectEconomicsVariant(evaluateEconomics(input), 'hybrid')
    let evaluation = evaluateEconomics(input, selection)
    expect(evaluation.selection.state).toBe('valid')
    expect(evaluation.recommendation.variantId).toBe('human')
    expect(prepareEconomicsProposal(evaluation)).toMatchObject({ status: 'proposed', selectedVariantId: 'hybrid', recommendedVariantId: 'human', authorizesExecution: false })
    input.scenario.variants[1].fixedCosts = []
    evaluation = evaluateEconomics(input, selection)
    expect(evaluation.recommendation.variantId).toBe('hybrid')
    expect(evaluation.selection).toMatchObject({ state: 'stale', value: { variant: { id: 'hybrid' } } })
    expect(prepareEconomicsProposal(evaluation).status).toBe('blocked')
    input.scenario.budgets.operatingPerPeriod = money(249)
    evaluation = evaluateEconomics(input, selection)
    expect(evaluation.selection.state).toBe('infeasible')
    expect(evaluation.selection.value?.variant.id).toBe('hybrid')
  })

  it('isolates missing, malformed and wrong-context scenarios', () => {
    const input = fresh()
    const selection = selectEconomicsVariant(evaluateEconomics(input), 'hybrid')
    expect(evaluateEconomics(null).status).toBe('unconfigured')
    expect(evaluateEconomics({}).status).toBe('invalid')
    expect(evaluateEconomics(null, selection).selection).toMatchObject({ state: 'missing', value: { variant: { id: 'hybrid' } } })
    expect(evaluateEconomics({}, selection).selection).toMatchObject({ state: 'invalid', value: { variant: { id: 'hybrid' } } })
    expect(evaluateEconomics(input, selection, { ...input.scenario.scope, blueprintRevision: 2 })).toMatchObject({ status: 'stale', estimates: [], selection: { state: 'stale' } })
    input.scenario.variants.pop()
    expect(evaluateEconomics(input, selection).selection.state).toBe('missing')
  })

  it('runs bounded frequency/data/review/exception sensitivity without mutation or confidence claims', () => {
    const input = fresh()
    const before = structuredClone(input)
    const result = runEconomicsWhatIf(input, {
      executionFrequencies: [0, 100], dataVolumes: [input.scenario.workload.dataVolume, { ...input.scenario.workload.dataVolume, inputTokens: 100001 }],
      reviewProbabilities: [0.5, 1], exceptionProbabilities: [0, 0.1],
    })
    expect(result.status).toBe('ready')
    expect(result.cells).toHaveLength(16)
    expect(result.cells.some((cell) => cell.evaluation.estimates[1].status === 'infeasible')).toBe(true)
    expect(result.rangeMeaning).toContain('not a statistical confidence interval')
    expect(input).toEqual(before)
    expect(runEconomicsWhatIf(input, { executionFrequencies: Array(64).fill(100), dataVolumes: Array(64).fill(input.scenario.workload.dataVolume) })).toMatchObject({ status: 'invalid', cells: [] })
  })

  it('fails closed on numeric overflow and malformed dates without leaking BigInt or NaN', () => {
    const input = fresh()
    input.rateCards[0].rates[0].amount = { state: 'known', value: { currency: 'USD', micros: Number.MAX_SAFE_INTEGER } }
    expect(evaluateEconomics(input)).toMatchObject({ status: 'invalid', estimates: [] })
    input.scenario.period.startsOn = '2026-02-30'
    expect(evaluateEconomics(input).status).toBe('invalid')
    expect(() => JSON.stringify(evaluateEconomics(input))).not.toThrow()
  })
})