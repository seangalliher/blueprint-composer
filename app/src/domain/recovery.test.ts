import { describe, expect, it } from 'vitest'
import type { RecoveryScenario } from './contracts'
import { evaluateRecovery, seedScenario } from './recovery'

const fresh = () => structuredClone(seedScenario)

describe('recovery evaluation', () => {
  it('calculates the three seeded alternatives and excludes uncleared stock', () => {
    const plans = evaluateRecovery(fresh())
    expect(plans[0]).toMatchObject({
      planId: 'transfer', eligible: true, withinBudget: true, rank: 1,
      allocatedQuantity: 400, onTimeQuantity: 400, lateQuantity: 100,
      coveredOrderIds: ['demand-1', 'demand-2', 'demand-3'],
      orderValueCovered: 400000, orderValueRemaining: 100000, incrementalCost: 2400, cashRequired: 2400,
    })
    expect(plans.find((plan) => plan.planId === 'expedite')).toMatchObject({
      eligible: true, withinBudget: false, rank: null, allocatedQuantity: 500,
      onTimeQuantity: 500, lateQuantity: 0, incrementalCost: 7000, cashRequired: 37000,
      orderValueCovered: 500000, orderValueRemaining: 0,
    })
    expect(plans.find((plan) => plan.planId === 'wait')).toMatchObject({
      eligible: true, withinBudget: true, rank: 2, allocatedQuantity: 500,
      onTimeQuantity: 0, lateQuantity: 500, orderValueCovered: 0, orderValueRemaining: 500000,
      incrementalCost: 0, cashRequired: 0, coveredOrderIds: [],
    })
    expect(plans.find((plan) => plan.planId === 'uncleared')).toMatchObject({
      eligible: false, withinBudget: true, rank: null, allocatedQuantity: 0, onTimeQuantity: 0,
    })
  })

  it('uses inclusive incremental budgets independently of cash and structural eligibility', () => {
    expect(evaluateRecovery(fresh(), 7000)[0].planId).toBe('expedite')
    expect(evaluateRecovery(fresh(), 6999.99)[0].planId).toBe('transfer')
    expect(evaluateRecovery(fresh(), 2400)[0].planId).toBe('transfer')
    expect(evaluateRecovery(fresh(), 2399.99)[0].planId).toBe('wait')
    expect(evaluateRecovery(fresh(), 0)[0]).toMatchObject({ planId: 'wait', rank: 1 })
    for (const budget of [-1, NaN, Infinity]) {
      const plans = evaluateRecovery(fresh(), budget)
      expect(plans.every((plan) => !plan.withinBudget && plan.rank === null)).toBe(true)
      expect(plans.find((plan) => plan.planId === 'transfer')?.eligible).toBe(true)
    }
  })

  it('never reallocates reservations, double counts demand, or mutates its inputs', () => {
    const scenario = fresh()
    scenario.candidates = [scenario.candidates[1]]
    scenario.candidates[0].reservedQuantity = 175
    const before = structuredClone(scenario)
    expect(evaluateRecovery(scenario)[0]).toMatchObject({
      allocatedQuantity: 325, onTimeQuantity: 325, lateQuantity: 175,
      coveredOrderIds: ['demand-1', 'demand-2'], orderValueCovered: 325000,
    })
    expect(scenario).toEqual(before)
    scenario.candidates[0].quantity = 10000
    expect(evaluateRecovery(scenario)[0].allocatedQuantity).toBe(500)
    scenario.candidates[0].reservedQuantity = 10000
    expect(evaluateRecovery(scenario)[0]).toMatchObject({ eligible: false, rank: null, allocatedQuantity: 0 })
    scenario.candidates[0].reservedQuantity = 10001
    expect(evaluateRecovery(scenario)[0].eligible).toBe(false)
  })

  it('uses reachable deadlines, then priority, deadline, and ID for partial allocations', () => {
    const scenario = fresh()
    scenario.candidates = [{ ...scenario.candidates[1], quantity: 200, reservedQuantity: 0, arrivalDay: 3 }]
    scenario.demand = [
      { ...scenario.demand[0], id: 'late', priority: 1, dueDay: 2, quantity: 150 },
      { ...scenario.demand[0], id: 'later-priority', priority: 3, dueDay: 3, quantity: 100 },
      { ...scenario.demand[0], id: 'later-deadline', priority: 2, dueDay: 4, quantity: 100 },
      { ...scenario.demand[0], id: 'deadline-today', priority: 2, dueDay: 3, quantity: 150 },
    ]
    expect(evaluateRecovery(scenario)[0]).toMatchObject({
      onTimeQuantity: 200, allocatedQuantity: 200, coveredOrderIds: ['deadline-today'], lateQuantity: 300,
    })
    scenario.demand.reverse()
    expect(evaluateRecovery(scenario)[0].coveredOrderIds).toEqual(['deadline-today'])
  })

  it('rounds decimal USD amounts half up to cents before unit multiplication', () => {
    const scenario = fresh()
    scenario.demand = [{ ...scenario.demand[0], quantity: 3, unitRevenue: 0.105 }]
    scenario.candidates = [{ ...scenario.candidates[2], quantity: 3, unitCost: 1.005, baselineUnitCost: 0.1, freight: 0.105 }]
    expect(evaluateRecovery(scenario, 2.84)[0]).toMatchObject({
      incrementalCost: 2.84, cashRequired: 3.14, orderValueCovered: 0.33, orderValueRemaining: 0, withinBudget: true,
    })
    expect(evaluateRecovery(scenario, 2.83)[0].withinBudget).toBe(false)
    scenario.candidates[0].unitCost = 1e-7
    expect(evaluateRecovery(scenario)[0].incrementalCost).toBe(0.11)
  })

  it('charges the full purchase lot, not just allocations, and does not credit speculative savings', () => {
    const scenario = fresh()
    scenario.demand = [scenario.demand[0]]
    expect(evaluateRecovery(scenario).find((plan) => plan.planId === 'expedite')).toMatchObject({
      allocatedQuantity: 150, incrementalCost: 7000, cashRequired: 37000,
    })
    scenario.candidates[2].unitCost = 40
    expect(evaluateRecovery(scenario).find((plan) => plan.planId === 'expedite')).toMatchObject({ incrementalCost: 1000, cashRequired: 21000 })
  })

  it('vetoes an explicit exclusion even when cleared and inexpensive', () => {
    const scenario = fresh()
    scenario.candidates[1].exclusionReason = 'Wrong item; do not substitute.'
    expect(evaluateRecovery(scenario).find((plan) => plan.planId === 'transfer')).toMatchObject({
      eligible: false, withinBudget: true, rank: null, allocatedQuantity: 0,
    })
  })

  it('rejects ambiguous IDs without suppressing unrelated valid candidates', () => {
    const scenario = fresh()
    scenario.candidates.push({ ...scenario.candidates[1] })
    expect(evaluateRecovery(scenario).filter((plan) => plan.planId === 'transfer').every((plan) => !plan.eligible && plan.rank === null)).toBe(true)
    expect(evaluateRecovery(scenario)[0].planId).toBe('wait')
    scenario.demand.push({ ...scenario.demand[0] })
    expect(evaluateRecovery(scenario).every((plan) => !plan.eligible && plan.rank === null)).toBe(true)
  })

  it('fails closed for unsupported or malformed values and numeric overflow', () => {
    const scenario = fresh()
    scenario.incident.currency = 'EUR'
    expect(evaluateRecovery(scenario).every((plan) => !plan.eligible)).toBe(true)
    for (const invalid of [-1, NaN, Infinity, 1.5]) {
      const invalidScenario = fresh()
      invalidScenario.candidates[1].quantity = invalid
      expect(evaluateRecovery(invalidScenario).find((plan) => plan.planId === 'transfer')).toMatchObject({ eligible: false, rank: null })
    }
    const overflow = fresh()
    overflow.demand[0].quantity = Number.MAX_SAFE_INTEGER
    expect(evaluateRecovery(overflow).every((plan) => !plan.eligible && plan.rank === null)).toBe(true)
    expect(evaluateRecovery(null as unknown as RecoveryScenario)).toEqual([])
  })
})