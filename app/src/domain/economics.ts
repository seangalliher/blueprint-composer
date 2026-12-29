import { z } from 'zod'

export const MONEY_SCALE = 1_000_000
export const moneySchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  micros: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
})
export type Money = z.infer<typeof moneySchema>

type Fraction = { numerator: bigint; denominator: bigint }

export function decimal(value: number | string): Fraction {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError('A finite decimal is required.')
  const literal = String(value)
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(literal)
  if (!match || literal.length > 100) throw new RangeError('A bounded decimal literal is required.')
  const exponent = Number(match[4] ?? 0)
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 400) throw new RangeError('Decimal exponent exceeds the supported range.')
  const fraction = match[3] ?? ''
  const digits = BigInt(match[2] + fraction) * (match[1] === '-' ? -1n : 1n)
  const shift = exponent - fraction.length
  return shift >= 0
    ? { numerator: digits * 10n ** BigInt(shift), denominator: 1n }
    : { numerator: digits, denominator: 10n ** BigInt(-shift) }
}

function rounded(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('A positive denominator is required.')
  const sign = numerator < 0n ? -1n : 1n
  return sign * ((sign * numerator + denominator / 2n) / denominator)
}

function fromMicros(micros: bigint, currency: string): Money {
  if (micros > BigInt(Number.MAX_SAFE_INTEGER) || micros < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Money exceeds the supported safe integer micro-unit range.')
  }
  return moneySchema.parse({ currency, micros: Number(micros) })
}

export function money(amount: number | string, currency = 'USD'): Money {
  const value = decimal(amount)
  return fromMicros(rounded(value.numerator * BigInt(MONEY_SCALE), value.denominator), currency)
}

export function addMoney(values: readonly Money[], currency: string): Money {
  let total = 0n
  for (const value of values) {
    const parsed = moneySchema.parse(value)
    if (parsed.currency !== currency) throw new RangeError('Mixed currencies require an explicit dated exchange convention; conversion is unsupported.')
    total += BigInt(parsed.micros)
  }
  return fromMicros(total, currency)
}

export function multiplyMoney(value: Money, factors: readonly number[], divisors: readonly number[] = []): Money {
  const parsed = moneySchema.parse(value)
  if (factors.length + divisors.length > 32) throw new RangeError('Too many scaling factors.')
  let numerator = BigInt(parsed.micros)
  let denominator = 1n
  for (const factor of factors) {
    const fraction = decimal(factor)
    numerator *= fraction.numerator
    denominator *= fraction.denominator
  }
  for (const divisor of divisors) {
    const fraction = decimal(divisor)
    if (fraction.numerator <= 0n) throw new RangeError('A positive divisor is required.')
    numerator *= fraction.denominator
    denominator *= fraction.numerator
  }
  return fromMicros(rounded(numerator, denominator), parsed.currency)
}

export function subtractMoney(left: Money, right: Money): Money {
  return addMoney([left, multiplyMoney(right, [-1])], left.currency)
}

const text = z.string().trim().min(1).max(2000)
const count = z.number().int().nonnegative().max(1_000_000_000_000)
const scalar = z.number().nonnegative().max(1_000_000_000_000)
const probability = z.number().min(0).max(1)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, 'Invalid calendar date.')
const nonnegativeMoney = moneySchema.refine((value) => value.micros >= 0, 'A cost cannot be negative.')
const dimensions = ['documents', 'pages', 'records', 'bytes', 'inputTokens', 'outputTokens'] as const
const units = ['execution', 'document', 'page', 'record', 'byte', 'input-token', 'output-token', 'action', 'credit'] as const
const periodUnit = z.enum(['day', 'week', 'month', 'year'])

export const revisionSchema = z.strictObject({ id: text, version: z.number().int().positive() })
export const processScopeSchema = z.strictObject({
  processId: text, processRevision: z.number().int().positive(),
  blueprintId: text, blueprintRevision: z.number().int().positive(),
})
export const costValueSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('known'), value: nonnegativeMoney }),
  z.strictObject({ state: z.enum(['unknown', 'stale', 'inaccessible', 'unsupported', 'not-applicable']), reason: text }),
])
export type Revision = z.infer<typeof revisionSchema>
export type ProcessScope = z.infer<typeof processScopeSchema>
export type CostValue = z.infer<typeof costValueSchema>

const roleSchema = revisionSchema.extend({
  name: text, owner: text, organizationScope: text, geography: text, source: text,
  effectiveFrom: date, effectiveTo: date.nullable(),
})
const rateCardSchema = revisionSchema.extend({
  currency: moneySchema.shape.currency, owner: text, source: text,
  reviewStatus: z.enum(['approved', 'draft']), effectiveFrom: date, effectiveTo: date.nullable(),
  rates: z.array(z.strictObject({
    role: revisionSchema, amount: costValueSchema, unit: z.enum(['hour', 'minute']),
    basis: z.enum(['salary-only', 'fully-loaded', 'contractor', 'overtime']), overheadFraction: probability,
  })).max(128),
})
const priceCardSchema = revisionSchema.extend({
  currency: moneySchema.shape.currency, owner: text, source: text,
  reviewStatus: z.enum(['approved', 'draft']), pricingDate: date, validUntil: date,
  prices: z.array(z.strictObject({
    id: text, amount: costValueSchema, unit: z.enum(units), perUnits: scalar.positive(),
    includedUnitsPerPeriod: scalar, periodUnit, covers: z.array(text).min(1).max(32),
    source: text, meter: text,
  })).max(128),
})
const dataVolumeSchema = z.strictObject({
  documents: count, pages: count, records: count, bytes: count, inputTokens: count, outputTokens: count,
})
const effortSchema = z.strictObject({
  id: text, role: revisionSchema,
  kind: z.enum(['work', 'approval', 'supervision', 'review', 'exception', 'rework', 'maintenance', 'fallback']),
  minutes: scalar, probability, basis: z.enum(['per-visit', 'per-case', 'per-failure']),
  overlapGroup: text.nullable(), controlId: text.nullable().default(null),
})
const stepSchema = z.strictObject({
  id: text, label: text,
  visits: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('expected'), visits: scalar, failures: scalar, includesRetriesAndLoops: z.literal(true) }),
    z.strictObject({
      kind: z.literal('derived'), reachProbability: probability, loopCount: count.max(1000),
      retryProbability: probability, maxRetries: count.max(100),
    }),
  ]),
  batching: z.strictObject({ dimension: z.enum(dimensions), size: count.positive(), maximumBatches: count.max(10000), includeEmptyBatch: z.boolean() }).nullable(),
  maxInputTokens: count.nullable(), maxOutputTokens: count.nullable(), waitingMinutes: scalar,
  humanEffort: z.array(effortSchema).max(32),
  usage: z.array(z.strictObject({
    priceId: text, basis: z.enum(['per-visit', 'per-case', 'per-failure']),
    quantity: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('fixed'), units: scalar, unit: z.enum(units) }),
      z.strictObject({ kind: z.literal('volume'), dimension: z.enum(dimensions), multiplier: scalar }),
    ]),
  })).max(32),
})
const fixedCostSchema = z.strictObject({
  id: text, label: text, amount: costValueSchema, cadence: z.enum(['one-time', 'recurring']),
  periodUnit: periodUnit.nullable(), source: text,
  allocation: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('exclusive') }),
    z.strictObject({ kind: z.literal('shared'), poolId: text, shares: z.array(z.strictObject({ processId: text, fraction: probability })).min(1).max(128) }),
  ]),
})
const variantSchema = revisionSchema.extend({
  label: text, kind: z.enum(['human', 'current-automation', 'hybrid', 'agent']),
  completionProbability: probability.nullable(), quality: probability.nullable(), latencyMs: scalar.nullable(),
  adoptionRate: probability, rampUpByPeriod: z.array(probability).max(120),
  preservedControls: z.array(text).max(128), steps: z.array(stepSchema).max(64), fixedCosts: z.array(fixedCostSchema).max(64),
  capacity: z.strictObject({ maxCasesPerPeriod: scalar.nullable(), maxPeakCasesPerHour: scalar.nullable(), maxConcurrentCases: count.nullable() }),
  assumptions: z.array(text).min(1).max(64), sourceRefs: z.array(text).min(1).max(64),
  requiredEvaluations: z.array(text).min(1).max(64), accountableApprover: text,
  changeDescription: text, qualityTradeoff: text, latencyTradeoff: text,
})

export const economicsInputSchema = z.strictObject({
  roles: z.array(roleSchema).max(128), rateCards: z.array(rateCardSchema).max(32), priceCards: z.array(priceCardSchema).max(32),
  scenario: revisionSchema.extend({
    scope: processScopeSchema, label: text, evidenceClass: z.enum(['synthetic', 'hypothetical']),
    currency: moneySchema.shape.currency, asOfDate: date, rateCard: revisionSchema, priceCard: revisionSchema,
    period: z.strictObject({ unit: periodUnit, startsOn: date, count: count.positive().max(120), operatingHoursPerPeriod: scalar.positive() }),
    workload: z.strictObject({ executionFrequency: count.max(1_000_000), dataVolume: dataVolumeSchema, peakCasesPerHour: scalar.nullable(), concurrency: count.positive() }),
    caseMixId: text, outcomeContractId: text, baselineVariantId: text,
    requirements: z.strictObject({ minimumQuality: probability, minimumCompletionProbability: probability, maximumLatencyMs: scalar, mandatoryControls: z.array(text).max(128) }),
    budgets: z.strictObject({ operatingPerPeriod: nonnegativeMoney.nullable(), investment: nonnegativeMoney.nullable() }),
    realization: z.strictObject({ fraction: probability, reviewed: z.boolean(), mechanism: text.nullable() }),
    sharedCosts: z.array(fixedCostSchema).max(64), variants: z.array(variantSchema).min(1).max(16),
    assumptions: z.array(text).min(1).max(64), sourceRefs: z.array(text).min(1).max(64),
  }),
})
export type EconomicsInput = z.infer<typeof economicsInputSchema>
export type EconomicScenario = EconomicsInput['scenario']
export type EconomicVariant = EconomicScenario['variants'][number]
export type EconomicStep = EconomicVariant['steps'][number]
export type Role = EconomicsInput['roles'][number]
export type RateCard = EconomicsInput['rateCards'][number]
export type PriceCard = EconomicsInput['priceCards'][number]
export type WorkloadData = z.infer<typeof dataVolumeSchema>
export type DecisionIssue = { kind: 'invalid' | 'infeasible' | 'unknown' | 'stale' | 'unsupported' | 'inaccessible'; code: string; message: string }
export type Payback = { state: 'reached' | 'not-reached' | 'not-required' | 'unknown'; period: number | null }
export type BreakEven = { state: 'linear-estimate' | 'not-reached' | 'not-required' | 'unmodeled'; casesPerPeriod: number | null; reason: string }
export interface EconomicsComparison {
  baselineVariantId: string
  operatingSavings: Money
  incrementalInvestment: Money
  netBenefit: Money
  roiOnInvestmentPercent: number | null
  totalCostReductionPercent: number | null
  capacityReleasedMinutes: number
  additionalHumanMinutes: number
  economicLaborSavings: Money
  laborCashSavings: Money
  incrementalUsageCost: Money
  cashOperatingSavings: Money
  cashNetBenefit: Money
  economicPayback: Payback
  cashPayback: Payback
  breakEven: BreakEven
}
export interface EconomicPeriodEstimate {
  period: number
  adoption: number
  attemptedCases: number
  expectedCompletedCases: number | null
  humanMinutes: number
  laborCost: Money | null
  usageCost: Money | null
  fixedCost: Money | null
  operatingCost: Money | null
}
export interface EconomicEstimate {
  variant: Revision
  label: string
  kind: EconomicVariant['kind']
  status: 'ready' | 'advisory' | 'invalid' | 'infeasible'
  issues: DecisionIssue[]
  rank: number | null
  periods: EconomicPeriodEstimate[]
  operatingCost: Money | null
  oneTimeCost: Money | null
  totalCost: Money | null
  costPerAttemptedCase: Money | null
  costPerSuccessfulCase: Money | null
  humanMinutes: number | null
  expectedCompletedCases: number | null
  comparison: EconomicsComparison | null
  assumptions: string[]
  sourceRefs: string[]
  preservedControls: string[]
  requiredEvaluations: string[]
  accountableApprover: string
  changeDescription: string
  qualityTradeoff: string
  latencyTradeoff: string
}
export interface EconomicsSelection {
  scope: ProcessScope
  scenario: Revision
  variant: Revision
  inputKey: string
}
export interface EconomicsEvaluation {
  status: 'ready' | 'unconfigured' | 'invalid' | 'stale'
  evidenceClass: 'estimate'
  inputClass: EconomicScenario['evidenceClass'] | null
  scope: ProcessScope | null
  scenario: Revision | null
  currency: string | null
  period: EconomicScenario['period'] | null
  rateCard: Revision | null
  priceCard: Revision | null
  pricingDate: string | null
  inputKey: string | null
  estimates: EconomicEstimate[]
  issues: DecisionIssue[]
  recommendation: { kind: 'change' | 'no-change' | 'insufficient-evidence' | 'no-feasible-candidate'; variantId: string | null; reason: string }
  selection: { state: 'none' | 'valid' | 'stale' | 'missing' | 'infeasible' | 'invalid'; value: EconomicsSelection | null; reasons: string[] }
  assumptions: string[]
  limits: string[]
}

const economicLimits = [
  'Money is integer millionths of the named currency. Decimal inputs and each charge round half away from zero; sums are exact. Unsafe totals are rejected. No FX conversion.',
  'Expected visits, probabilities and effort are bounded to 1e12 and rounded to nine decimal places; labor and usage charges aggregate cases before micro-unit rounding.',
  'Shared micro-units use largest-remainder allocation, with process-ID tie breaks and an unallocated remainder bucket, so the sum of allocations never exceeds the original pool.',
  'At most 16 variants, 64 steps per variant, 120 periods, 1,000,000 initial cases per period and 100 retries. A supplied expected visit count already includes retries and loops.',
  'Batching uses ceiling division per case. Waiting is not labor. Explicit same-step overlap groups count the maximum active effort once; cross-step overlap is unsupported.',
  'Capacity checks are declared bounds, not a queueing, throughput or wall-clock simulation. Completion, quality and latency remain supplied assumptions, not measured results.',
  'Target fixed costs are charged in full when adoption is positive; baseline fixed costs remain in full while adoption is below one. Shared pools are allocated once. One-time costs are paid in period one.',
  'Salary capacity is not cash savings. A positive realization fraction requires a reviewed mechanism. Additional revenue or risk benefits are outside this accounting boundary.',
  'No rate lookup, model invocation, approval, employment decision, binding, publication or native operation is performed.',
]

function ref(value: Revision): Revision { return { id: value.id, version: value.version } }
function sameRef(left: Revision, right: Revision): boolean { return left.id === right.id && left.version === right.version }
function refKey(value: Revision): string { return `${value.id}@${value.version}` }
function issue(kind: DecisionIssue['kind'], code: string, message: string): DecisionIssue { return { kind, code, message } }
function unique(values: string[]): boolean { return new Set(values).size === values.length }
function compareIds(left: string, right: string): number { return left < right ? -1 : left > right ? 1 : 0 }
function nullableSum(values: (Money | null)[], currency: string): Money | null {
  return values.some((value) => value === null) ? null : addMoney(values as Money[], currency)
}
function knownAmount(value: CostValue, currency: string, issues: DecisionIssue[], label: string): Money | null {
  if (value.state !== 'known') {
    issues.push(issue(value.state === 'not-applicable' ? 'unsupported' : value.state, 'unavailable-cost', `${label}: ${value.state}; ${value.reason}`))
    return null
  }
  if (value.value.currency !== currency) {
    issues.push(issue('invalid', 'currency-mismatch', `${label}: mixed currencies have no explicit supported FX convention.`))
    return null
  }
  return value.value
}

export function decisionInputKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(decisionInputKey).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([left], [right]) => compareIds(left, right)).map(([key, entry]) => `${JSON.stringify(key)}:${decisionInputKey(entry)}`).join(',')}}`
  }
  const serialized = JSON.stringify(value)
  if (serialized === undefined) throw new TypeError('Decision inputs must be JSON values.')
  return serialized
}

function horizonEnd(scenario: EconomicScenario): string {
  const start = new Date(`${scenario.period.startsOn}T00:00:00Z`)
  const { unit, count: periods } = scenario.period
  if (unit === 'day' || unit === 'week') start.setUTCDate(start.getUTCDate() + periods * (unit === 'week' ? 7 : 1))
  else {
    const day = start.getUTCDate()
    start.setUTCDate(1)
    start.setUTCMonth(start.getUTCMonth() + periods * (unit === 'year' ? 12 : 1))
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
    start.setUTCDate(Math.min(day, lastDay))
  }
  start.setUTCDate(start.getUTCDate() - 1)
  return start.toISOString().slice(0, 10)
}

function fractionProduct(values: number[]): Fraction {
  return values.reduce((result, value) => {
    const next = decimal(value)
    return reduceFraction({ numerator: result.numerator * next.numerator, denominator: result.denominator * next.denominator })
  }, { numerator: 1n, denominator: 1n })
}
function reduceFraction(value: Fraction): Fraction {
  let divisor = value.numerator < 0n ? -value.numerator : value.numerator
  let remainder = value.denominator
  while (remainder !== 0n) {
    const next = divisor % remainder
    divisor = remainder
    remainder = next
  }
  return { numerator: value.numerator / divisor, denominator: value.denominator / divisor }
}
function fractionSum(values: Fraction[]): Fraction {
  return values.reduce((result, value) => reduceFraction({
    numerator: result.numerator * value.denominator + value.numerator * result.denominator,
    denominator: result.denominator * value.denominator,
  }), { numerator: 0n, denominator: 1n })
}
function fractionNumber(value: Fraction): number {
  const roundedValue = rounded(value.numerator * 1_000_000_000n, value.denominator)
  const number = Number(roundedValue) / 1_000_000_000
  if (!Number.isFinite(number) || Math.abs(number) > 1_000_000_000_000) throw new RangeError('Expected workload exceeds supported scalar bounds.')
  return number
}

export function multiplyExpectedValues(values: readonly number[]): number {
  if (values.length > 32 || values.some((value) => !Number.isFinite(value) || value < 0 || value > 1_000_000_000_000)) throw new RangeError('Expected-value factors must be bounded, nonnegative finite scalars; at most 32 are supported.')
  return fractionNumber(fractionProduct([...values]))
}

export function expectedStepVisits(step: EconomicStep, workload: WorkloadData): { visits: number; failures: number; batches: number } {
  const parsed = stepSchema.parse(step)
  const volume = dataVolumeSchema.parse(workload)
  let batches = 1
  if (parsed.batching) {
    if (parsed.visits.kind === 'expected') throw new RangeError('Expected visits already include batching, loops and retries.')
    batches = Math.max(parsed.batching.includeEmptyBatch ? 1 : 0, Math.ceil(volume[parsed.batching.dimension] / parsed.batching.size))
    if (batches > parsed.batching.maximumBatches) throw new RangeError('Data volume exceeds the declared batch limit.')
  }
  if (parsed.visits.kind === 'expected') {
    if (parsed.visits.failures > parsed.visits.visits) throw new RangeError('Expected failures cannot exceed expected visits.')
    return { visits: parsed.visits.visits, failures: parsed.visits.failures, batches }
  }
  const { reachProbability, loopCount, retryProbability, maxRetries } = parsed.visits
  const attempts = Array.from({ length: maxRetries + 1 }, (_, index) => fractionProduct(Array<number>(index).fill(retryProbability)))
  const totalAttempts = fractionSum(attempts)
  const reach = fractionProduct([reachProbability, loopCount, batches])
  return {
    visits: fractionNumber({ numerator: reach.numerator * totalAttempts.numerator, denominator: reach.denominator * totalAttempts.denominator }),
    failures: fractionNumber(fractionProduct([reachProbability, loopCount, batches, ...Array<number>(maxRetries + 1).fill(retryProbability)])),
    batches,
  }
}

type Components = {
  variant: EconomicVariant
  issues: DecisionIssue[]
  laborPerCase: Money | null
  laborCharges: ({ amount: Money; factors: number[]; divisors: number[] } | null)[]
  minutesPerCase: number
  usagePerCase: Map<string, number>
  prices: Map<string, PriceCard['prices'][number]>
  recurring: z.infer<typeof fixedCostSchema>[]
  capital: z.infer<typeof fixedCostSchema>[]
}

function allocatedCost(cost: z.infer<typeof fixedCostSchema>, scenario: EconomicScenario, issues: DecisionIssue[]): Money | null {
  if ((cost.cadence === 'recurring' && cost.periodUnit !== scenario.period.unit) || (cost.cadence === 'one-time' && cost.periodUnit !== null)) {
    issues.push(issue('invalid', 'period-mismatch', `${cost.id}: cost cadence does not match the named period.`))
    return null
  }
  const amount = knownAmount(cost.amount, scenario.currency, issues, cost.id)
  if (cost.allocation.kind === 'exclusive') return amount
  const shares = cost.allocation.shares
  const total = fractionSum(shares.map((share) => decimal(share.fraction)))
  if (!unique(shares.map((share) => share.processId)) || total.numerator > total.denominator) {
    issues.push(issue('invalid', 'shared-allocation', `${cost.id}: duplicate process allocations or shares exceeding one.`))
    return null
  }
  const share = shares.find((entry) => entry.processId === scenario.scope.processId)
  if (!share) {
    issues.push(issue('unknown', 'shared-allocation', `${cost.id}: no explicit allocation for this process; it is not zero.`))
    return null
  }
  if (amount === null) return null
  const pool = BigInt(amount.micros)
  const allocations = [
    ...shares.map((entry) => ({ processId: entry.processId as string | null, fraction: decimal(entry.fraction) })),
    { processId: null, fraction: { numerator: total.denominator - total.numerator, denominator: total.denominator } },
  ].map((entry) => ({
    processId: entry.processId, micros: pool * entry.fraction.numerator / entry.fraction.denominator,
    remainder: { numerator: pool * entry.fraction.numerator % entry.fraction.denominator, denominator: entry.fraction.denominator },
  }))
  const remaining = pool - allocations.reduce((sum, entry) => sum + entry.micros, 0n)
  allocations.sort((left, right) => {
    const difference = left.remainder.numerator * right.remainder.denominator - right.remainder.numerator * left.remainder.denominator
    return difference > 0n ? -1 : difference < 0n ? 1 : left.processId === null ? 1 : right.processId === null ? -1 : compareIds(left.processId, right.processId)
  })
  allocations.forEach((entry, index) => { if (BigInt(index) < remaining) entry.micros += 1n })
  return fromMicros(allocations.find((entry) => entry.processId === scenario.scope.processId)!.micros, scenario.currency)
}

function costKey(cost: z.infer<typeof fixedCostSchema>): string {
  return cost.allocation.kind === 'shared' ? `pool:${cost.allocation.poolId}` : `cost:${cost.id}`
}

function components(input: EconomicsInput, variant: EconomicVariant): Components {
  const scenario = input.scenario
  const issues: DecisionIssue[] = []
  const rateCard = input.rateCards.find((card) => sameRef(card, scenario.rateCard))
  const priceCard = input.priceCards.find((card) => sameRef(card, scenario.priceCard))
  const result: Components = {
    variant, issues, laborPerCase: money(0, scenario.currency), laborCharges: [], minutesPerCase: 0, usagePerCase: new Map(),
    prices: new Map(priceCard?.prices.map((price) => [price.id, price]) ?? []),
    recurring: variant.fixedCosts.filter((cost) => cost.cadence === 'recurring'),
    capital: variant.fixedCosts.filter((cost) => cost.cadence === 'one-time'),
  }
  const end = horizonEnd(scenario)
  let rateCardUsable = true
  let priceCardUsable = true
  for (const [label, card, reference] of [['rate', rateCard, scenario.rateCard], ['price', priceCard, scenario.priceCard]] as const) {
    if (!card) issues.push(issue('unknown', 'missing-card', `Missing exact ${label} card ${refKey(reference)}.`))
    else {
      if (card.currency !== scenario.currency) issues.push(issue('invalid', 'currency-mismatch', `${label} card currency differs from the scenario.`))
      if (card.reviewStatus !== 'approved') issues.push(issue('unknown', 'unreviewed-card', `${label} card is not approved.`))
      const startDate = 'effectiveFrom' in card ? card.effectiveFrom : card.pricingDate
      const endDate = 'effectiveTo' in card ? card.effectiveTo : card.validUntil
      if (startDate > scenario.asOfDate || startDate > scenario.period.startsOn || (endDate !== null && (endDate < scenario.asOfDate || endDate < end))) {
        issues.push(issue('stale', 'card-date', `${label} card is not effective for the pricing date and entire horizon.`))
      }
    }
    const unusable = !card || card.currency !== scenario.currency || card.reviewStatus !== 'approved'
      || issues.some((entry) => entry.code === 'card-date' && entry.message.startsWith(label))
    if (label === 'rate') rateCardUsable = !unusable
    else priceCardUsable = !unusable
  }
  if (!unique(variant.steps.map((step) => step.id))) issues.push(issue('invalid', 'duplicate-step', 'Step IDs must be unique.'))
  if (!unique([...scenario.sharedCosts, ...variant.fixedCosts].map(costKey))) issues.push(issue('invalid', 'duplicate-cost', 'A fixed cost or shared pool is repeated in the same alternative.'))
  if (variant.rampUpByPeriod.length !== 0 && variant.rampUpByPeriod.length !== scenario.period.count) issues.push(issue('invalid', 'ramp-length', 'Ramp-up must be empty or have one fraction per period.'))
  for (const control of scenario.requirements.mandatoryControls) {
    if (!variant.preservedControls.includes(control)) issues.push(issue('infeasible', 'mandatory-control', `Mandatory control ${control} is not preserved.`))
    const retainedBaseline = scenario.variants.find((entry) => entry.id === scenario.baselineVariantId)
    const baselineEffort = retainedBaseline?.steps.flatMap((step) => step.humanEffort).filter((effort) => effort.controlId === control) ?? []
    const retainedEffort = variant.steps.flatMap((step) => step.humanEffort).filter((effort) => effort.controlId === control)
    if (baselineEffort.length > 0 && (retainedEffort.length === 0 || retainedEffort.some((effort) => effort.probability !== 1 || effort.minutes === 0))) {
      issues.push(issue('infeasible', 'mandatory-control-effort', `${control}: mandatory human control cannot be removed, sampled or assigned zero active effort.`))
    }
    if (baselineEffort.length > 0) for (const step of variant.steps) for (const effort of step.humanEffort.filter((entry) => entry.controlId === control)) {
      const unconditionallyReached = effort.basis === 'per-case' || (effort.basis === 'per-visit' && (step.visits.kind === 'expected'
        ? step.visits.visits >= 1
        : step.visits.reachProbability === 1 && step.visits.loopCount >= 1 && (step.batching === null || step.batching.includeEmptyBatch || scenario.workload.dataVolume[step.batching.dimension] > 0)))
      if (!unconditionallyReached) issues.push(issue('infeasible', 'mandatory-control-coverage', `${control}: conditional or failure-only visits cannot replace the unconditional baseline control.`))
    }
  }
  for (const [name, value, minimum] of [['quality', variant.quality, scenario.requirements.minimumQuality], ['completion', variant.completionProbability, scenario.requirements.minimumCompletionProbability]] as const) {
    if (value === null) issues.push(issue('unknown', `${name}-unknown`, `${name} is unknown; no guarantee or successful-case denominator is inferred.`))
    else if (value < minimum) issues.push(issue('infeasible', `${name}-gate`, `${name} is below the common requirement.`))
  }
  if (variant.latencyMs === null) issues.push(issue('unknown', 'latency-unknown', 'Latency is unmodeled.'))
  else if (variant.latencyMs > scenario.requirements.maximumLatencyMs) issues.push(issue('infeasible', 'latency-gate', 'Latency exceeds the common requirement.'))
  const workload = scenario.workload
  for (const [label, required, maximum] of [
    ['case frequency', workload.executionFrequency, variant.capacity.maxCasesPerPeriod],
    ['peak arrivals', workload.peakCasesPerHour, variant.capacity.maxPeakCasesPerHour],
    ['concurrency', workload.concurrency, variant.capacity.maxConcurrentCases],
  ] as const) {
    if (maximum === null || required === null) issues.push(issue('unsupported', 'capacity-unmodeled', `${label}: capacity or workload bound is unknown; this is not a queueing simulation.`))
    else if (required > maximum) issues.push(issue('infeasible', 'capacity-limit', `${label} exceeds the declared capacity limit.`))
  }
  const overlapSteps = new Map<string, string>()
  const laborCharges = result.laborCharges
  for (const step of variant.steps) {
    if (step.maxInputTokens === null || step.maxOutputTokens === null) issues.push(issue('unsupported', 'context-unmodeled', `${step.id}: context limits are unknown.`))
    else if (workload.dataVolume.inputTokens > step.maxInputTokens || workload.dataVolume.outputTokens > step.maxOutputTokens) issues.push(issue('infeasible', 'context-overflow', `${step.id}: input or output tokens exceed the declared context limit.`))
    let visits: ReturnType<typeof expectedStepVisits>
    try { visits = expectedStepVisits(step, workload.dataVolume) }
    catch (error) {
      issues.push(issue(step.visits.kind === 'expected' ? 'invalid' : 'infeasible', 'visits', `${step.id}: ${String(error)}`))
      result.laborPerCase = null
      return result
    }
    const basis = (value: z.infer<typeof effortSchema>['basis']) => value === 'per-case' ? 1 : value === 'per-failure' ? visits.failures : visits.visits
    if (!unique(step.humanEffort.map((effort) => effort.id))) issues.push(issue('invalid', 'duplicate-effort', `${step.id}: human effort IDs must be unique.`))
    const groups = new Map<string, z.infer<typeof effortSchema>>()
    for (const effort of step.humanEffort) {
      const key = effort.overlapGroup === null ? `effort:${effort.id}` : `overlap:${effort.overlapGroup}`
      if (effort.overlapGroup !== null) {
        const otherStep = overlapSteps.get(effort.overlapGroup)
        if (otherStep !== undefined && otherStep !== step.id) issues.push(issue('unsupported', 'cross-step-overlap', 'Cross-step concurrency needs a reviewed effort allocation; it cannot be added twice.'))
        overlapSteps.set(effort.overlapGroup, step.id)
      }
      const existing = groups.get(key)
      if (existing && (!sameRef(existing.role, effort.role) || existing.probability !== effort.probability || existing.basis !== effort.basis)) {
        issues.push(issue('invalid', 'ambiguous-overlap', 'Overlapping effort must describe the same role, probability and visit basis.'))
      }
      if (!existing || effort.minutes > existing.minutes) groups.set(key, effort)
    }
    for (const effort of groups.values()) {
      result.minutesPerCase = fractionNumber(fractionSum([decimal(result.minutesPerCase), fractionProduct([effort.minutes, effort.probability, basis(effort.basis)])]))
      const role = input.roles.find((entry) => sameRef(entry, effort.role))
      const rate = rateCard?.rates.find((entry) => sameRef(entry.role, effort.role))
      if (!role || !rate || !rateCardUsable) {
        issues.push(issue('unknown', 'missing-role-rate', `${step.id}/${effort.id}: missing, inaccessible or unusable exact role/rate version ${refKey(effort.role)}.`))
        laborCharges.push(null)
        continue
      }
      if (role.effectiveFrom > scenario.period.startsOn || role.effectiveFrom > scenario.asOfDate || (role.effectiveTo !== null && (role.effectiveTo < end || role.effectiveTo < scenario.asOfDate))) {
        issues.push(issue('stale', 'role-date', `${role.id}: role version is not effective for the pricing date and horizon.`))
        laborCharges.push(null)
        continue
      }
      if (rate.basis === 'fully-loaded' && rate.overheadFraction !== 0) {
        issues.push(issue('invalid', 'double-overhead', 'Fully loaded rates cannot include another overhead multiplier.'))
        laborCharges.push(null)
        continue
      }
      const amount = knownAmount(rate.amount, scenario.currency, issues, `${role.id} rate`)
      const overheadFactor = fractionNumber(fractionSum([decimal(1), decimal(rate.overheadFraction)]))
      laborCharges.push(amount === null ? null : { amount, factors: [effort.minutes, effort.probability, basis(effort.basis), overheadFactor], divisors: [rate.unit === 'hour' ? 60 : 1] })
    }
    const covered = new Set<string>()
    const seenPrices = new Set<string>()
    const dimensionUnit = { documents: 'document', pages: 'page', records: 'record', bytes: 'byte', inputTokens: 'input-token', outputTokens: 'output-token' } as const
    for (const usage of step.usage) {
      const price = result.prices.get(usage.priceId)
      if (!price) {
        issues.push(issue('unknown', 'missing-price', `${step.id}: missing price ${usage.priceId}.`))
        result.usagePerCase.set(usage.priceId, 0)
        continue
      }
      if (seenPrices.has(price.id) || price.covers.some((meter) => covered.has(meter)) || !unique(price.covers)) issues.push(issue('invalid', 'duplicate-meter', `${step.id}: overlapping platform/model/tool meters would double-charge consumption.`))
      seenPrices.add(price.id)
      price.covers.forEach((meter) => covered.add(meter))
      const unit = usage.quantity.kind === 'fixed' ? usage.quantity.unit : dimensionUnit[usage.quantity.dimension]
      if (unit !== price.unit || price.periodUnit !== scenario.period.unit) issues.push(issue('invalid', 'usage-unit', `${step.id}: usage units or entitlement period do not match price ${price.id}.`))
      const quantity = usage.quantity.kind === 'fixed' ? usage.quantity.units : multiplyExpectedValues([workload.dataVolume[usage.quantity.dimension], usage.quantity.multiplier])
      const expected = fractionNumber(fractionProduct([quantity, basis(usage.basis)]))
      result.usagePerCase.set(price.id, fractionNumber(fractionSum([decimal(result.usagePerCase.get(price.id) ?? 0), decimal(expected)])))
    }
  }
  if (!priceCardUsable) result.prices.clear()
  result.laborPerCase = nullableSum(laborCharges.map((charge) => charge === null ? null : multiplyMoney(charge.amount, charge.factors, charge.divisors)), scenario.currency)
  return result
}

function usageCost(parts: { component: Components; cases: number }[], scenario: EconomicScenario, issues: DecisionIssue[]): Money | null {
  const totals = new Map<string, { price: PriceCard['prices'][number] | undefined; quantities: Fraction[] }>()
  for (const part of parts) {
    for (const [id, unitsPerCase] of part.component.usagePerCase) {
      const total = totals.get(id) ?? { price: part.component.prices.get(id), quantities: [] }
      total.quantities.push(fractionProduct([unitsPerCase, part.cases]))
      totals.set(id, total)
    }
  }
  const charges: (Money | null)[] = []
  for (const [id, total] of totals) {
    if (!total.price) {
      issues.push(issue('unknown', 'unavailable-price', `${id}: no effective verified price; unknown is not zero.`))
      charges.push(null)
      continue
    }
    const amount = knownAmount(total.price.amount, scenario.currency, issues, id)
    const quantity = Math.max(0, fractionNumber(fractionSum(total.quantities)) - total.price.includedUnitsPerPeriod)
    charges.push(amount === null ? null : multiplyMoney(amount, [quantity], [total.price.perUnits]))
  }
  return nullableSum(charges, scenario.currency)
}

function sumCosts(costs: z.infer<typeof fixedCostSchema>[], scenario: EconomicScenario, issues: DecisionIssue[], deduplicate = false): Money | null {
  const seen = new Map<string, z.infer<typeof fixedCostSchema>>()
  const amounts: (Money | null)[] = []
  for (const cost of costs) {
    const previous = seen.get(costKey(cost))
    if (previous) {
      if (!deduplicate || decisionInputKey(previous) !== decisionInputKey(cost)) {
        issues.push(issue('invalid', 'duplicate-cost', `${cost.id}: repeated or inconsistent fixed/shared cost allocation.`))
        amounts.push(null)
      }
      continue
    }
    seen.set(costKey(cost), cost)
    amounts.push(allocatedCost(cost, scenario, issues))
  }
  return nullableSum(amounts, scenario.currency)
}

function estimateVariant(component: Components, baseline: Components, scenario: EconomicScenario): EconomicEstimate {
  const variant = component.variant
  const isBaseline = variant.id === baseline.variant.id
  const issues = [...component.issues]
  const periods: EconomicPeriodEstimate[] = []
  const needsBaseline = !isBaseline && (variant.adoptionRate < 1 || variant.rampUpByPeriod.some((value) => value < 1))
  const oneTimeCost = sumCosts([...scenario.sharedCosts.filter((cost) => cost.cadence === 'one-time'), ...component.capital, ...(needsBaseline ? baseline.capital : [])], scenario, issues, true)
  for (let index = 0; index < scenario.period.count; index++) {
    const adoption = isBaseline ? 1 : fractionNumber(fractionProduct([variant.adoptionRate, variant.rampUpByPeriod[index] ?? 1]))
    const cases = scenario.workload.executionFrequency
    const targetCases = fractionNumber(fractionProduct([cases, adoption]))
    const baseCases = cases - targetCases
    const parts = [{ component, cases: targetCases }, ...(!isBaseline && baseCases > 0 ? [{ component: baseline, cases: baseCases }] : [])]
    if (baseCases > 0) issues.push(...baseline.issues)
    const laborCost = nullableSum(parts.flatMap((part) => part.component.laborPerCase === null ? [null] : part.component.laborCharges.map((charge) =>
      charge === null ? null : multiplyMoney(charge.amount, [...charge.factors, part.cases], charge.divisors))), scenario.currency)
    const usage = usageCost(parts, scenario, issues)
    const fixedCosts = [
      ...scenario.sharedCosts.filter((cost) => cost.cadence === 'recurring'),
      ...(adoption > 0 || isBaseline ? component.recurring : []),
      ...(!isBaseline && adoption < 1 ? baseline.recurring : []),
    ]
    const fixedCost = sumCosts(fixedCosts, scenario, issues, true)
    const operatingCost = nullableSum([laborCost, usage, fixedCost], scenario.currency)
    if (scenario.budgets.operatingPerPeriod !== null && operatingCost !== null && operatingCost.micros > scenario.budgets.operatingPerPeriod.micros) issues.push(issue('infeasible', 'operating-budget', `Period ${index + 1} exceeds the operating budget.`))
    const completionUnknown = parts.some((part) => part.cases > 0 && part.component.variant.completionProbability === null)
    periods.push({
      period: index + 1, adoption, attemptedCases: cases,
      expectedCompletedCases: completionUnknown ? null : fractionNumber(fractionSum(parts.map((part) => fractionProduct([part.cases, part.component.variant.completionProbability ?? 0])))),
      humanMinutes: fractionNumber(fractionSum(parts.map((part) => fractionProduct([part.component.minutesPerCase, part.cases])))),
      laborCost, usageCost: usage, fixedCost, operatingCost,
    })
  }
  if (oneTimeCost !== null && scenario.budgets.investment !== null && oneTimeCost.micros > scenario.budgets.investment.micros) issues.push(issue('infeasible', 'investment-budget', 'One-time cost exceeds the investment budget.'))
  const operatingCost = nullableSum(periods.map((period) => period.operatingCost), scenario.currency)
  const totalCost = nullableSum([operatingCost, oneTimeCost], scenario.currency)
  const attempts = scenario.workload.executionFrequency * scenario.period.count
  const successes = periods.some((period) => period.expectedCompletedCases === null) ? null : periods.reduce((total, period) => total + (period.expectedCompletedCases ?? 0), 0)
  const distinctIssues = [...new Map(issues.map((entry) => [decisionInputKey(entry), entry])).values()]
  return {
    variant: ref(variant), label: variant.label, kind: variant.kind,
    status: distinctIssues.some((entry) => entry.kind === 'invalid') ? 'invalid' : distinctIssues.some((entry) => entry.kind === 'infeasible') ? 'infeasible' : distinctIssues.length > 0 ? 'advisory' : 'ready',
    issues: distinctIssues, rank: null, periods, operatingCost, oneTimeCost, totalCost,
    costPerAttemptedCase: totalCost === null || attempts === 0 ? null : multiplyMoney(totalCost, [1], [attempts]),
    costPerSuccessfulCase: totalCost === null || successes === null || successes === 0 ? null : multiplyMoney(totalCost, [1], [successes]),
    humanMinutes: fractionNumber(fractionSum(periods.map((period) => decimal(period.humanMinutes)))), expectedCompletedCases: successes, comparison: null,
    assumptions: [...variant.assumptions], sourceRefs: [...variant.sourceRefs], preservedControls: [...variant.preservedControls],
    requiredEvaluations: [...variant.requiredEvaluations], accountableApprover: variant.accountableApprover,
    changeDescription: variant.changeDescription, qualityTradeoff: variant.qualityTradeoff, latencyTradeoff: variant.latencyTradeoff,
  }
}

function payback(investment: Money, benefits: Money[]): Payback {
  if (investment.micros <= 0) return { state: 'not-required', period: 0 }
  let cumulative = 0n
  for (const [index, benefit] of benefits.entries()) {
    cumulative += BigInt(benefit.micros)
    if (cumulative >= BigInt(investment.micros)) return { state: 'reached', period: index + 1 }
  }
  return { state: 'not-reached', period: null }
}

function compareEstimate(target: EconomicEstimate, baseline: EconomicEstimate, scenario: EconomicScenario, component: Components, baseComponent: Components): EconomicsComparison | null {
  if (target.operatingCost === null || baseline.operatingCost === null || target.oneTimeCost === null || baseline.oneTimeCost === null || target.humanMinutes === null || baseline.humanMinutes === null) return null
  const currency = scenario.currency
  const investment = subtractMoney(target.oneTimeCost, baseline.oneTimeCost)
  const operatingSavings = subtractMoney(baseline.operatingCost, target.operatingCost)
  const netBenefit = subtractMoney(operatingSavings, investment)
  const economicBenefits: Money[] = []
  const cashBenefits: Money[] = []
  const laborSavings: Money[] = []
  const laborCashSavings: Money[] = []
  const usageDeltas: Money[] = []
  for (const [index, period] of target.periods.entries()) {
    const base = baseline.periods[index]
    if (!period.operatingCost || !base.operatingCost || !period.laborCost || !base.laborCost || !period.usageCost || !base.usageCost || !period.fixedCost || !base.fixedCost) return null
    const labor = subtractMoney(base.laborCost, period.laborCost)
    const laborCash = multiplyMoney(labor, [labor.micros > 0 ? scenario.realization.fraction : 1])
    const nonlabor = subtractMoney(addMoney([base.usageCost, base.fixedCost], currency), addMoney([period.usageCost, period.fixedCost], currency))
    economicBenefits.push(subtractMoney(base.operatingCost, period.operatingCost))
    cashBenefits.push(addMoney([laborCash, nonlabor], currency))
    laborSavings.push(labor)
    laborCashSavings.push(laborCash)
    usageDeltas.push(subtractMoney(period.usageCost, base.usageCost))
  }
  const cashOperatingSavings = addMoney(cashBenefits, currency)
  let breakEven: BreakEven = { state: 'unmodeled', casesPerPeriod: null, reason: 'A nonlinear or unavailable cost boundary requires a what-if grid.' }
  const hasEntitlements = [...component.prices.values(), ...baseComponent.prices.values()].some((price) => price.includedUnitsPerPeriod > 0)
  if (!hasEntitlements && component.laborPerCase && baseComponent.laborPerCase) {
    const scratch: DecisionIssue[] = []
    const targetUsage = usageCost([{ component, cases: 1 }], scenario, scratch)
    const baseUsage = usageCost([{ component: baseComponent, cases: 1 }], scenario, scratch)
    if (targetUsage && baseUsage) {
      const perCaseSaving = subtractMoney(addMoney([baseComponent.laborPerCase, baseUsage], currency), addMoney([component.laborPerCase, targetUsage], currency))
      const adoptionTotal = target.periods.reduce((total, period) => total + period.adoption, 0)
      const horizonSaving = multiplyMoney(perCaseSaving, [adoptionTotal])
      const fixedDelta = addMoney(target.periods.map((period, index) => subtractMoney(period.fixedCost!, baseline.periods[index].fixedCost!)), currency)
      const hurdle = addMoney([investment, fixedDelta], currency)
      if (hurdle.micros <= 0 && horizonSaving.micros >= 0) breakEven = { state: 'not-required', casesPerPeriod: 0, reason: 'No positive investment/fixed-cost hurdle at the declared adoption.' }
      else if (horizonSaving.micros > 0) {
        const cases = Number((BigInt(hurdle.micros) + BigInt(horizonSaving.micros) - 1n) / BigInt(horizonSaving.micros))
        const maximum = Math.min(component.variant.capacity.maxCasesPerPeriod ?? 0, baseComponent.variant.capacity.maxCasesPerPeriod ?? 0, 1_000_000)
        breakEven = cases > maximum
          ? { state: 'not-reached', casesPerPeriod: null, reason: 'Break-even exceeds the declared case-capacity bound.' }
          : { state: 'linear-estimate', casesPerPeriod: cases, reason: 'Ceiling of investment plus fixed delta divided by horizon per-case savings, holding data, adoption, prices and quality fixed; micro-unit rounding applies.' }
      } else breakEven = { state: 'not-reached', casesPerPeriod: null, reason: 'There is no positive variable saving to cover the investment/fixed-cost hurdle.' }
    }
  }
  return {
    baselineVariantId: baseline.variant.id, operatingSavings, incrementalInvestment: investment, netBenefit,
    roiOnInvestmentPercent: investment.micros > 0 ? netBenefit.micros / investment.micros * 100 : null,
    totalCostReductionPercent: baseline.operatingCost.micros > 0 ? netBenefit.micros / baseline.operatingCost.micros * 100 : null,
    capacityReleasedMinutes: Math.max(0, baseline.humanMinutes - target.humanMinutes), additionalHumanMinutes: Math.max(0, target.humanMinutes - baseline.humanMinutes),
    economicLaborSavings: addMoney(laborSavings, currency), laborCashSavings: addMoney(laborCashSavings, currency), incrementalUsageCost: addMoney(usageDeltas, currency),
    cashOperatingSavings, cashNetBenefit: subtractMoney(cashOperatingSavings, investment), economicPayback: payback(investment, economicBenefits), cashPayback: payback(investment, cashBenefits), breakEven,
  }
}

function emptyEvaluation(status: EconomicsEvaluation['status'], issues: DecisionIssue[], selection: EconomicsSelection | null = null): EconomicsEvaluation {
  const checked = z.strictObject({ scope: processScopeSchema, scenario: revisionSchema, variant: revisionSchema, inputKey: z.string() }).safeParse(selection)
  return {
    status, evidenceClass: 'estimate', inputClass: null, scope: null, scenario: null, currency: null, period: null,
    rateCard: null, priceCard: null, pricingDate: null, inputKey: null, estimates: [], issues,
    recommendation: { kind: 'insufficient-evidence', variantId: null, reason: 'A valid, scoped scenario and explicit cost evidence are required.' },
    selection: selection === null ? { state: 'none', value: null, reasons: [] } : {
      state: status === 'unconfigured' ? 'missing' : 'invalid', value: checked.success ? checked.data : null, reasons: ['Selection retained, but no valid current scenario can confirm it.'],
    }, assumptions: [], limits: [...economicLimits],
  }
}

export function evaluateEconomics(input: unknown, selection: EconomicsSelection | null = null, context?: ProcessScope): EconomicsEvaluation {
  if (input === null || input === undefined) return emptyEvaluation('unconfigured', [], selection)
  const parsed = economicsInputSchema.safeParse(input)
  if (!parsed.success) return emptyEvaluation('invalid', parsed.error.issues.map((entry) => issue('invalid', 'schema', `${entry.path.join('.')}: ${entry.message}`)), selection)
  const data = parsed.data
  const scenario = data.scenario
  const issues: DecisionIssue[] = []
  const result: EconomicsEvaluation = {
    ...emptyEvaluation('ready', issues), inputClass: scenario.evidenceClass, scope: scenario.scope, scenario: ref(scenario), currency: scenario.currency,
    period: scenario.period, rateCard: ref(scenario.rateCard), priceCard: ref(scenario.priceCard), pricingDate: scenario.asOfDate,
    inputKey: decisionInputKey(data), assumptions: [...scenario.assumptions],
  }
  if (context !== undefined && decisionInputKey(context) !== decisionInputKey(scenario.scope)) {
    result.status = 'stale'
    result.issues.push(issue('stale', 'scope-mismatch', 'Scenario belongs to a different process or blueprint revision.'))
  }
  if (!unique(data.roles.map(refKey)) || !unique(data.rateCards.map(refKey)) || !unique(data.priceCards.map(refKey)) || !unique(scenario.variants.map((variant) => variant.id))) issues.push(issue('invalid', 'duplicate-reference', 'Role/card revisions and variant IDs must be unambiguous.'))
  for (const card of data.rateCards) if (!unique(card.rates.map((rate) => refKey(rate.role)))) issues.push(issue('invalid', 'duplicate-rate', 'A rate card repeats a role revision.'))
  for (const card of data.priceCards) if (!unique(card.prices.map((price) => price.id))) issues.push(issue('invalid', 'duplicate-price', 'A price card repeats a price ID.'))
  for (const budget of [scenario.budgets.operatingPerPeriod, scenario.budgets.investment]) if (budget !== null && budget.currency !== scenario.currency) issues.push(issue('invalid', 'currency-mismatch', 'Budget currency differs from the scenario.'))
  if (scenario.realization.fraction > 0 && (!scenario.realization.reviewed || !scenario.realization.mechanism)) issues.push(issue('invalid', 'realization-review', 'Cash realization needs a reviewed, named mechanism.'))
  const baseline = scenario.variants.find((variant) => variant.id === scenario.baselineVariantId)
  if (!baseline) issues.push(issue('invalid', 'missing-baseline', 'The baseline variant does not exist.'))
  else if (baseline.adoptionRate !== 1 || baseline.rampUpByPeriod.some((value) => value !== 1)) issues.push(issue('invalid', 'baseline-adoption', 'The retained baseline must represent the entire common workload.'))
  if (issues.some((entry) => entry.kind === 'invalid')) result.status = 'invalid'
  if (result.status === 'ready' && baseline) {
    try {
      const baseComponent = components(data, baseline)
      const baseEstimate = estimateVariant(baseComponent, baseComponent, scenario)
      result.estimates = scenario.variants.map((variant) => {
        const component = variant.id === baseline.id ? baseComponent : components(data, variant)
        const estimate = variant.id === baseline.id ? baseEstimate : estimateVariant(component, baseComponent, scenario)
        estimate.comparison = compareEstimate(estimate, baseEstimate, scenario, component, baseComponent)
        return estimate
      })
      const baselineComparable = baseEstimate.status === 'ready' || baseEstimate.issues.every((entry) => entry.code === 'operating-budget' || entry.code === 'investment-budget')
      const candidates = result.estimates.filter((estimate) => estimate.status === 'ready' && estimate.comparison !== null && baselineComparable)
      candidates.sort((left, right) => right.comparison!.netBenefit.micros - left.comparison!.netBenefit.micros || Number(right.variant.id === baseline.id) - Number(left.variant.id === baseline.id) || compareIds(left.variant.id, right.variant.id))
      candidates.forEach((candidate, index) => { candidate.rank = index + 1 })
      const best = candidates[0]
      const alternatives = result.estimates.filter((estimate) => estimate.variant.id !== baseline.id)
      if (best && best.variant.id !== baseline.id && best.comparison!.netBenefit.micros > 0) result.recommendation = { kind: 'change', variantId: best.variant.id, reason: 'Highest positive economic net benefit among feasible alternatives on the common horizon; cash and control details remain separate.' }
      else if (best?.variant.id === baseline.id && alternatives.some((estimate) => estimate.status === 'ready')) result.recommendation = { kind: 'no-change', variantId: baseline.id, reason: 'No evaluated feasible alternative improves economic net benefit on this horizon.' }
      else if (alternatives.some((estimate) => estimate.status === 'advisory' || estimate.status === 'invalid') || !baselineComparable) result.recommendation = { kind: 'insufficient-evidence', variantId: null, reason: 'Missing, stale, invalid or unmodeled assumptions prevent a defensible recommendation.' }
      else result.recommendation = { kind: 'no-feasible-candidate', variantId: best?.variant.id ?? null, reason: 'No alternative passes the hard controls and workload constraints; retain the baseline without adopting a change.' }
    } catch (error) {
      result.status = 'invalid'
      result.estimates = []
      result.issues.push(issue('invalid', 'numeric-range', String(error)))
    }
  }
  if (selection !== null) {
    const validShape = z.strictObject({ scope: processScopeSchema, scenario: revisionSchema, variant: revisionSchema, inputKey: z.string() }).safeParse(selection)
    result.selection = { state: 'invalid', value: validShape.success ? validShape.data : null, reasons: ['Selection is malformed or the scenario is invalid.'] }
    if (validShape.success) {
      const selected = result.estimates.find((estimate) => estimate.variant.id === selection.variant.id)
      if (result.status === 'stale' || decisionInputKey(selection.scope) !== decisionInputKey(scenario.scope)) result.selection = { state: 'stale', value: selection, reasons: ['Selected process or blueprint revision changed.'] }
      else if (result.status === 'ready') {
        if (!selected) result.selection = { state: 'missing', value: selection, reasons: ['Selected variant no longer exists.'] }
        else if (selected.status !== 'ready') result.selection = { state: selected.status === 'infeasible' ? 'infeasible' : 'invalid', value: selection, reasons: selected.issues.map((entry) => entry.message) }
        else if (!sameRef(selection.scenario, scenario) || !sameRef(selection.variant, selected.variant) || selection.inputKey !== result.inputKey) result.selection = { state: 'stale', value: selection, reasons: ['Scenario, catalog, assumptions or variant changed; confirm an explicit choice against the new result.'] }
        else result.selection = { state: 'valid', value: selection, reasons: [] }
      }
    }
  }
  return result
}

export function selectEconomicsVariant(evaluation: EconomicsEvaluation, variantId: string): EconomicsSelection {
  const variant = evaluation.estimates.find((estimate) => estimate.variant.id === variantId)
  if (evaluation.status !== 'ready' || !evaluation.scope || !evaluation.scenario || !evaluation.inputKey || variant?.status !== 'ready' || !variant.comparison) throw new RangeError('An explicit feasible, comparable current variant is required.')
  return { scope: { ...evaluation.scope }, scenario: { ...evaluation.scenario }, variant: { ...variant.variant }, inputKey: evaluation.inputKey }
}

export interface EconomicsProposal {
  status: 'proposed' | 'blocked'
  selectedVariantId: string | null
  recommendedVariantId: string | null
  scope: ProcessScope | null
  scenario: Revision | null
  expectedDelta: EconomicsComparison | null
  implementationCost: Money | null
  assumptions: string[]
  preservedControls: string[]
  requiredEvaluations: string[]
  accountableApprover: string | null
  change: string | null
  tradeoffs: { quality: string; latency: string } | null
  reasons: string[]
  authorizesExecution: false
}

export function prepareEconomicsProposal(evaluation: EconomicsEvaluation): EconomicsProposal {
  const chosen = evaluation.estimates.find((estimate) => estimate.variant.id === evaluation.selection.value?.variant.id)
  const allowed = evaluation.status === 'ready' && evaluation.selection.state === 'valid' && chosen?.status === 'ready' && chosen.comparison !== null
  return {
    status: allowed ? 'proposed' : 'blocked', selectedVariantId: evaluation.selection.value?.variant.id ?? null, recommendedVariantId: evaluation.recommendation.variantId,
    scope: evaluation.scope, scenario: evaluation.scenario, expectedDelta: allowed ? chosen.comparison : null,
    implementationCost: allowed ? chosen.comparison!.incrementalInvestment : null,
    assumptions: allowed ? [...evaluation.assumptions, ...chosen.assumptions, ...evaluation.limits] : [],
    preservedControls: allowed ? [...chosen.preservedControls] : [], requiredEvaluations: allowed ? [...chosen.requiredEvaluations] : [],
    accountableApprover: allowed ? chosen.accountableApprover : null, change: allowed ? chosen.changeDescription : null,
    tradeoffs: allowed ? { quality: chosen.qualityTradeoff, latency: chosen.latencyTradeoff } : null,
    reasons: allowed ? ['Forecast proposal only. Human review and separate generation, binding and execution authority are required.'] : [...evaluation.selection.reasons, 'Confirm a valid current selection before preparing a proposal.'], authorizesExecution: false,
  }
}

export interface EconomicsWhatIfGrid {
  executionFrequencies: number[]
  dataVolumes: WorkloadData[]
  reviewProbabilities?: number[]
  exceptionProbabilities?: number[]
}
export interface EconomicsWhatIfResult {
  status: 'ready' | 'invalid'
  issues: string[]
  cells: { executionFrequency: number; dataVolume: WorkloadData; reviewProbability: number | null; exceptionProbability: number | null; evaluation: EconomicsEvaluation }[]
  ranges: { variantId: string; minimumNetBenefit: Money; maximumNetBenefit: Money; feasibleCells: number }[]
  rangeMeaning: 'Sensitivity range, not a statistical confidence interval.'
}

export function runEconomicsWhatIf(input: unknown, grid: EconomicsWhatIfGrid, selection: EconomicsSelection | null = null): EconomicsWhatIfResult {
  const result: EconomicsWhatIfResult = { status: 'invalid', issues: [], cells: [], ranges: [], rangeMeaning: 'Sensitivity range, not a statistical confidence interval.' }
  const parsed = economicsInputSchema.safeParse(input)
  const parsedGrid = z.strictObject({
    executionFrequencies: z.array(count.max(1_000_000)).min(1).max(64), dataVolumes: z.array(dataVolumeSchema).min(1).max(64),
    reviewProbabilities: z.array(probability).min(1).max(32).optional(), exceptionProbabilities: z.array(probability).min(1).max(32).optional(),
  }).safeParse(grid)
  if (!parsed.success || !parsedGrid.success) { result.issues.push('Invalid scenario or what-if grid.'); return result }
  const settings = parsedGrid.data
  const reviews = settings.reviewProbabilities ?? [null]
  const exceptions = settings.exceptionProbabilities ?? [null]
  if (settings.executionFrequencies.length * settings.dataVolumes.length * reviews.length * exceptions.length > 256) { result.issues.push('A grid is limited to 256 cells.'); return result }
  result.status = 'ready'
  for (const executionFrequency of settings.executionFrequencies) for (const dataVolume of settings.dataVolumes) for (const reviewProbability of reviews) for (const exceptionProbability of exceptions) {
    const cell = structuredClone(parsed.data)
    cell.scenario.workload.executionFrequency = executionFrequency
    cell.scenario.workload.dataVolume = dataVolume
    for (const variant of cell.scenario.variants) for (const step of variant.steps) for (const effort of step.humanEffort) {
      if (effort.controlId !== null && cell.scenario.requirements.mandatoryControls.includes(effort.controlId)) continue
      if (effort.kind === 'review' && reviewProbability !== null) effort.probability = reviewProbability
      if (effort.kind === 'exception' && exceptionProbability !== null) effort.probability = exceptionProbability
    }
    result.cells.push({ executionFrequency, dataVolume, reviewProbability, exceptionProbability, evaluation: evaluateEconomics(cell, selection) })
  }
  for (const variant of parsed.data.scenario.variants) {
    const values = result.cells.flatMap((cell) => cell.evaluation.estimates.filter((estimate) => estimate.variant.id === variant.id && estimate.status === 'ready' && estimate.comparison !== null).map((estimate) => estimate.comparison!.netBenefit))
    if (values.length > 0) result.ranges.push({ variantId: variant.id, minimumNetBenefit: values.reduce((left, right) => left.micros < right.micros ? left : right), maximumNetBenefit: values.reduce((left, right) => left.micros > right.micros ? left : right), feasibleCells: values.length })
  }
  return result
}

export function createSyntheticEconomicsInput(): EconomicsInput {
  const source = 'Synthetic AD-0011 arithmetic fixture; not a quote, measurement or customer return.'
  const role = { id: 'reviewer', version: 1 }
  const human: EconomicVariant = {
    id: 'human', version: 1, label: 'Human baseline', kind: 'human', completionProbability: 1, quality: 1, latencyMs: 360000,
    adoptionRate: 1, rampUpByPeriod: [], preservedControls: ['mandatory-review'],
    capacity: { maxCasesPerPeriod: 100000, maxPeakCasesPerHour: 10000, maxConcurrentCases: 100 },
    steps: [{
      id: 'work', label: 'Case review', visits: { kind: 'expected', visits: 1, failures: 0, includesRetriesAndLoops: true },
      batching: null, maxInputTokens: 100000, maxOutputTokens: 10000, waitingMinutes: 0,
      humanEffort: [{ id: 'review', role, kind: 'review', minutes: 6, probability: 1, basis: 'per-visit', overlapGroup: null, controlId: 'mandatory-review' }], usage: [],
    }], fixedCosts: [], assumptions: [source], sourceRefs: ['AD-0011'], requiredEvaluations: ['Process owner validates effort, quality, workload and controls.'],
    accountableApprover: 'Synthetic process and finance reviewers', changeDescription: 'Retain the baseline.', qualityTradeoff: 'Synthetic equivalent quality only.', latencyTradeoff: 'Supplied duration, not a queueing measurement.',
  }
  const hybrid: EconomicVariant = structuredClone(human)
  hybrid.id = 'hybrid'
  hybrid.label = 'Hybrid with residual review'
  hybrid.kind = 'hybrid'
  hybrid.latencyMs = 120000
  hybrid.changeDescription = 'Reduce active review from six to two minutes while retaining mandatory review.'
  hybrid.steps[0].humanEffort[0].minutes = 2
  hybrid.steps[0].usage = [{ priceId: 'platform', basis: 'per-visit', quantity: { kind: 'fixed', unit: 'execution', units: 1 } }]
  hybrid.fixedCosts = [{ id: 'implementation', label: 'Initial implementation', amount: { state: 'known', value: money(1000) }, cadence: 'one-time', periodUnit: null, source, allocation: { kind: 'exclusive' } }]
  return {
    roles: [{ ...role, name: 'Aggregate reviewer', owner: 'Synthetic finance owner', organizationScope: 'Synthetic team', geography: 'Synthetic geography', source, effectiveFrom: '2026-01-01', effectiveTo: '2036-12-31' }],
    rateCards: [{ id: 'rates', version: 1, currency: 'USD', owner: 'Synthetic finance owner', source, reviewStatus: 'approved', effectiveFrom: '2026-01-01', effectiveTo: '2036-12-31', rates: [{ role, amount: { state: 'known', value: money(60) }, unit: 'hour', basis: 'fully-loaded', overheadFraction: 0 }] }],
    priceCards: [{ id: 'prices', version: 1, currency: 'USD', owner: 'Synthetic price owner', source, reviewStatus: 'approved', pricingDate: '2026-01-01', validUntil: '2036-12-31', prices: [{ id: 'platform', amount: { state: 'known', value: money('0.50') }, unit: 'execution', perUnits: 1, includedUnitsPerPeriod: 0, periodUnit: 'month', covers: ['inference', 'harness', 'tools'], source, meter: 'Synthetic all-inclusive execution; not an actual platform meter.' }] }],
    scenario: {
      id: 'synthetic-process-economics', version: 1, label: 'AD-0011 reference', scope: { processId: 'synthetic-process', processRevision: 1, blueprintId: 'synthetic-blueprint', blueprintRevision: 1 },
      evidenceClass: 'synthetic', currency: 'USD', asOfDate: '2026-09-11', rateCard: { id: 'rates', version: 1 }, priceCard: { id: 'prices', version: 1 },
      period: { unit: 'month', startsOn: '2026-09-01', count: 1, operatingHoursPerPeriod: 160 },
      workload: { executionFrequency: 100, dataVolume: { documents: 1, pages: 1, records: 1, bytes: 1000, inputTokens: 100, outputTokens: 20 }, peakCasesPerHour: 10, concurrency: 1 },
      caseMixId: 'synthetic-normal-and-exception-mix', outcomeContractId: 'synthetic-reviewed-case', baselineVariantId: 'human',
      requirements: { minimumQuality: 0.95, minimumCompletionProbability: 0.95, maximumLatencyMs: 360000, mandatoryControls: ['mandatory-review'] },
      budgets: { operatingPerPeriod: null, investment: null }, realization: { fraction: 0, reviewed: false, mechanism: null },
      sharedCosts: [], variants: [human, hybrid], assumptions: [source, 'Added labor is conservatively treated as incremental cash cost; released salary capacity is not cash without a reviewed realization mechanism.'], sourceRefs: ['AD-0011'],
    },
  }
}