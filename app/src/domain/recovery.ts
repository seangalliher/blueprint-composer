import { z } from 'zod'
import type { PlanEvaluation, RecoveryScenario } from './contracts'

const text = z.string().trim().min(1)
const quantity = z.number().int().nonnegative()
const money = z.number().nonnegative().max(Number.MAX_SAFE_INTEGER / 100)
const maxCents = BigInt(Number.MAX_SAFE_INTEGER)
const allocationPolicy = 'Allocate to reachable deadlines first, then ascending numeric priority, due day, and demand ID. Partial lines are allowed; unallocated units count as late.'

const scenarioSchema = z.object({
  id: text,
  title: text,
  companyLabel: text,
  dataMode: z.enum(['synthetic', 'captured']),
  incident: z.object({ id: text, item: text, batch: text, heldQuantity: quantity.positive(), currency: z.literal('USD') }),
  demand: z.array(z.object({
    id: text, customer: text, quantity: quantity.positive(), unitRevenue: money,
    priority: quantity.positive(), dueDay: quantity,
  })).min(1),
  assumptions: z.array(text).min(1),
})

const candidateSchema = z.object({
  id: text,
  label: text,
  mode: z.enum(['wait', 'transfer', 'expedite']),
  quantity,
  reservedQuantity: quantity,
  arrivalDay: quantity,
  unitCost: money,
  baselineUnitCost: money,
  freight: money,
  cleared: z.boolean(),
  exclusionReason: text.optional(),
  cashTiming: text,
})

export const recoveryScenarioJsonSchema = z.toJSONSchema(scenarioSchema.extend({
  budget: money,
  candidates: z.array(candidateSchema).min(1),
}), { target: 'draft-7' })

export const planEvaluationJsonSchema = z.toJSONSchema(z.strictObject({
  planId: text, label: text, eligible: z.boolean(), withinBudget: z.boolean(), reasons: z.array(text).min(1),
  allocatedQuantity: quantity, onTimeQuantity: quantity, coveredOrderIds: z.array(text),
  orderValueCovered: money, orderValueRemaining: money, incrementalCost: money, cashRequired: money,
  lateQuantity: quantity, rank: quantity.positive().nullable(),
}), { target: 'draft-7' })

function cents(value: number): bigint {
  const [coefficient, exponent = '0'] = value.toString().toLowerCase().split('e')
  const [whole, fraction = ''] = coefficient.split('.')
  const digits = BigInt(whole + fraction)
  const shift = Number(exponent) - fraction.length + 2
  if (shift >= 0) return digits * 10n ** BigInt(shift)
  const divisor = 10n ** BigInt(-shift)
  return (digits + divisor / 2n) / divisor
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

export const seedScenario: RecoveryScenario = {
  id: 'synthetic-quality-recovery',
  title: 'Quality hold to customer promise recovery',
  companyLabel: 'Synthetic Components Co.',
  dataMode: 'synthetic',
  incident: {
    id: 'synthetic-incident-001', item: 'Nonregulated mounting component',
    batch: 'SYNTHETIC-HOLD-500', heldQuantity: 500, currency: 'USD',
  },
  budget: 5000,
  demand: [
    { id: 'demand-1', customer: 'Synthetic customer A', quantity: 150, unitRevenue: 1000, priority: 1, dueDay: 2 },
    { id: 'demand-2', customer: 'Synthetic customer B', quantity: 150, unitRevenue: 1000, priority: 2, dueDay: 3 },
    { id: 'demand-3', customer: 'Synthetic customer C', quantity: 100, unitRevenue: 1000, priority: 3, dueDay: 4 },
    { id: 'demand-4', customer: 'Synthetic customer D', quantity: 100, unitRevenue: 1000, priority: 4, dueDay: 5 },
  ],
  candidates: [
    {
      id: 'wait', label: 'Wait for scheduled cleared supply', mode: 'wait', quantity: 500,
      reservedQuantity: 0, arrivalDay: 6, unitCost: 60, baselineUnitCost: 60,
      freight: 0, cleared: true, cashTiming: 'Already purchased; no new purchase cash or freight.',
    },
    {
      id: 'transfer', label: 'Transfer cleared warehouse stock', mode: 'transfer', quantity: 500,
      reservedQuantity: 100, arrivalDay: 1, unitCost: 60, baselineUnitCost: 60,
      freight: 2400, cleared: true, cashTiming: 'USD 2,400 freight now; inventory acquisition is sunk.',
    },
    {
      id: 'expedite', label: 'Expedite approved supplier lot', mode: 'expedite', quantity: 500,
      reservedQuantity: 0, arrivalDay: 1, unitCost: 72, baselineUnitCost: 60,
      freight: 1000, cleared: true, cashTiming: 'USD 37,000 cash now for the full 500-unit lot and freight.',
    },
    {
      id: 'uncleared', label: 'Cheap stock without quality clearance', mode: 'transfer', quantity: 500,
      reservedQuantity: 0, arrivalDay: 1, unitCost: 40, baselineUnitCost: 60,
      freight: 200, cleared: false, exclusionReason: 'Replacement batch has no quality clearance.',
      cashTiming: 'Freight would be USD 200; this option must not be used.',
    },
  ],
  assumptions: [
    'All companies, items, batches, quantities, prices, priorities, policies, and calendars are synthetic. This is not an ERP capture.',
    'Day 0 is the incident. All days are consecutive working days with no holidays; arrival on the due day is on time. Arrival includes transport, handling, and availability for customer fulfillment.',
    'Only this nonregulated, same-item, one-component case is supported. No substitutions, BOM expansion, yield losses, taxes, currency conversion, or regulated release rules are modeled.',
    'The held 500-unit batch stays blocked. Waiting models a separate already-purchased, cleared supply lot on day 6, not an automatic release of the held batch.',
    'Candidate clearance and supplier approval are synthetic inputs, not model conclusions. A reason for exclusion is a veto. Reservations cannot be reassigned.',
    allocationPolicy,
    'Each candidate is an independent alternative, never a combined plan. Costs include the full quoted lot and fixed freight, even when demand consumes less.',
    'The budget constrains incremental purchase premium plus freight, not total cash. Existing wait/transfer inventory costs are sunk. Supplier savings do not offset freight or earn budget credit.',
    'USD unit amounts and freight are rounded half up to cents before multiplication. Revenue covered is on-time revenue exposure, not profit or realized revenue; covered order IDs require full on-time coverage.',
    'Rank allowed plans by on-time units, on-time revenue, incremental cost, cash, total allocated units, and plan ID. Ranking never authorizes an action.',
    'A designated quality owner and finance approver must review inputs and any proposed draft action. No release, reservation, purchase, posting, sending, or deployment is executed locally.',
  ],
}

export function evaluateRecovery(scenario: RecoveryScenario, budget?: number): PlanEvaluation[] {
  const rawScenario = record(scenario)
  const candidates: unknown[] = Array.isArray(rawScenario.candidates) ? rawScenario.candidates : []
  const parsedScenario = scenarioSchema.safeParse(scenario)
  const parsedBudget = money.safeParse(budget === undefined ? rawScenario.budget : budget)
  const budgetCents = parsedBudget.success ? cents(parsedBudget.data) : null
  const parsedCandidates = candidates.map((candidate) => candidateSchema.safeParse(candidate))
  const idCounts = new Map<string, number>()
  for (const candidate of parsedCandidates) {
    if (candidate.success) idCounts.set(candidate.data.id, (idCounts.get(candidate.data.id) ?? 0) + 1)
  }

  const scenarioErrors = parsedScenario.success ? [] : parsedScenario.error.issues.map((issue) => `Scenario ${issue.path.join('.')}: ${issue.message}`)
  const demand = parsedScenario.success ? parsedScenario.data.demand : []
  if (new Set(demand.map((line) => line.id)).size !== demand.length) scenarioErrors.push('Demand IDs must be unique; duplicate lines cannot be allocated safely.')
  const totalUnits = demand.reduce((total, line) => total + BigInt(line.quantity), 0n)
  const totalRevenue = demand.reduce((total, line) => total + cents(line.unitRevenue) * BigInt(line.quantity), 0n)
  if (totalUnits > maxCents || totalRevenue > maxCents) scenarioErrors.push('Scenario totals exceed supported safe integer units or USD cents.')
  const supportedTotals = parsedScenario.success && totalUnits <= maxCents && totalRevenue <= maxCents
  const totalQuantity = supportedTotals ? Number(totalUnits) : 0
  const totalValue = supportedTotals ? Number(totalRevenue) / 100 : 0

  const evaluations = parsedCandidates.map((parsedCandidate, index): PlanEvaluation => {
    const rawCandidate = record(candidates[index])
    const evaluation: PlanEvaluation = {
      planId: typeof rawCandidate.id === 'string' ? rawCandidate.id : `invalid-candidate-${index + 1}`,
      label: typeof rawCandidate.label === 'string' ? rawCandidate.label : 'Invalid candidate',
      eligible: false, withinBudget: false, reasons: [...scenarioErrors],
      allocatedQuantity: 0, onTimeQuantity: 0, coveredOrderIds: [], orderValueCovered: 0,
      orderValueRemaining: totalValue, incrementalCost: 0, cashRequired: 0,
      lateQuantity: totalQuantity, rank: null,
    }
    if (!parsedCandidate.success) {
      evaluation.reasons.push(...parsedCandidate.error.issues.map((issue) => `Candidate ${issue.path.join('.')}: ${issue.message}`))
      evaluation.reasons.push('Malformed candidate: numeric output placeholders are not a verified zero-cost quote. No allocation or ranking.')
      return evaluation
    }

    const candidate = parsedCandidate.data
    evaluation.planId = candidate.id
    evaluation.label = candidate.label
    const structuralErrors = [...scenarioErrors]
    if ((idCounts.get(candidate.id) ?? 0) > 1) structuralErrors.push('Candidate IDs must be unique; duplicate alternatives are excluded.')
    if (!candidate.cleared) structuralErrors.push('Quality clearance is false; blocked stock cannot be allocated.')
    if (candidate.exclusionReason) structuralErrors.push(candidate.exclusionReason)
    if (candidate.reservedQuantity > candidate.quantity) structuralErrors.push('Reserved quantity exceeds stock quantity.')
    const available = Math.max(0, candidate.quantity - candidate.reservedQuantity)
    if (available === 0) structuralErrors.push('No unreserved stock is available.')

    const unitCost = cents(candidate.unitCost)
    const baselineCost = cents(candidate.baselineUnitCost)
    const freight = cents(candidate.freight)
    const premium = unitCost > baselineCost ? unitCost - baselineCost : 0n
    const incremental = freight + (candidate.mode === 'expedite' ? premium * BigInt(candidate.quantity) : 0n)
    const cash = freight + (candidate.mode === 'expedite' ? unitCost * BigInt(candidate.quantity) : 0n)
    const supportedCosts = incremental <= maxCents && cash <= maxCents
    if (!supportedCosts) structuralErrors.push('Candidate costs exceed supported safe USD cents; numeric cost placeholders are not a zero-cost quote.')
    evaluation.eligible = structuralErrors.length === 0
    evaluation.withinBudget = supportedCosts && budgetCents !== null && incremental <= budgetCents
    evaluation.incrementalCost = supportedCosts ? Number(incremental) / 100 : 0
    evaluation.cashRequired = supportedCosts ? Number(cash) / 100 : 0
    evaluation.reasons = structuralErrors
    evaluation.reasons.push(`${available} available = ${candidate.quantity} stock minus ${candidate.reservedQuantity} reserved. Arrival day ${candidate.arrivalDay}.`)
    evaluation.reasons.push(candidate.cashTiming)
    if (budgetCents === null) evaluation.reasons.push('Budget is missing, negative, nonfinite, or outside supported USD values. No plan can be ranked.')
    else if (supportedCosts) evaluation.reasons.push(`Incremental USD ${(Number(incremental) / 100).toFixed(2)} ${evaluation.withinBudget ? 'is within' : 'exceeds'} budget USD ${(Number(budgetCents) / 100).toFixed(2)}; total cash is evaluated separately.`)

    if (evaluation.eligible) {
      let remaining = available
      let onTimeRevenue = 0n
      const orderedDemand = [...demand].sort((left, right) =>
        Number(candidate.arrivalDay > left.dueDay) - Number(candidate.arrivalDay > right.dueDay)
        || left.priority - right.priority || left.dueDay - right.dueDay || compareIds(left.id, right.id))
      for (const line of orderedDemand) {
        const allocated = Math.min(remaining, line.quantity)
        remaining -= allocated
        evaluation.allocatedQuantity += allocated
        if (candidate.arrivalDay <= line.dueDay) {
          evaluation.onTimeQuantity += allocated
          onTimeRevenue += cents(line.unitRevenue) * BigInt(allocated)
          if (allocated === line.quantity) evaluation.coveredOrderIds.push(line.id)
        }
      }
      evaluation.orderValueCovered = Number(onTimeRevenue) / 100
      evaluation.orderValueRemaining = Number(totalRevenue - onTimeRevenue) / 100
      evaluation.lateQuantity = totalQuantity - evaluation.onTimeQuantity
      evaluation.reasons.push(allocationPolicy)
      evaluation.reasons.push(`${evaluation.onTimeQuantity} on-time units; ${evaluation.allocatedQuantity - evaluation.onTimeQuantity} allocated late; ${totalQuantity - evaluation.allocatedQuantity} unallocated. Revenue is exposure, not realized savings.`)
    } else evaluation.reasons.push('Structurally ineligible: no units allocated and no rank, regardless of price or budget.')
    evaluation.reasons.push('Evaluation only. Human approval and verified bindings are required; no action has executed.')
    return evaluation
  })

  const allowed = evaluations.filter((evaluation) => evaluation.eligible && evaluation.withinBudget)
  allowed.sort((left, right) =>
    right.onTimeQuantity - left.onTimeQuantity || right.orderValueCovered - left.orderValueCovered
    || left.incrementalCost - right.incrementalCost || left.cashRequired - right.cashRequired
    || right.allocatedQuantity - left.allocatedQuantity || compareIds(left.planId, right.planId))
  allowed.forEach((evaluation, index) => { evaluation.rank = index + 1 })
  return [...evaluations].sort((left, right) => (left.rank ?? Infinity) - (right.rank ?? Infinity) || compareIds(left.planId, right.planId))
}