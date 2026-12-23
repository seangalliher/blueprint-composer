import { z } from 'zod'
import type { PlanEvaluation, RecoveryScenario } from './contracts.js'
import { governanceHashSchema, governanceIdSchema, governanceRoleSchema, governanceTimeSchema, revisionReferenceSchema } from './governance.js'
import { evaluateRecovery, planEvaluationJsonSchema, recoveryScenarioJsonSchema } from './recovery.js'

const id = governanceIdSchema
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1)
const text = z.string().trim().min(1).max(2000)
const amount = z.number().nonnegative().max(Number.MAX_SAFE_INTEGER / 100)
const quantity = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)

export const decisionContextSchema = z.strictObject({
  workspaceId: id,
  processId: id,
  processRevision: z.strictObject({ version, contentHash: governanceHashSchema }),
  blueprintRevision: revisionReferenceSchema,
  variantId: id.optional(),
})
export const evidenceAccessSchema = z.strictObject({
  scopeId: id,
  sourceIds: z.array(id).min(1).max(64),
  requiredRoles: z.array(governanceRoleSchema).min(1).max(8),
}).refine(access => new Set(access.sourceIds).size === access.sourceIds.length && new Set(access.requiredRoles).size === access.requiredRoles.length, 'Access requirements must be unique.')
export const evidenceProvenanceSchema = z.strictObject({
  kind: z.enum(['synthetic', 'captured', 'simulated', 'observed', 'recorded-replay', 'isolated-test', 'native-test']),
  sourceId: id,
  sourceRevision: id,
  contentHash: governanceHashSchema,
  recordedAt: governanceTimeSchema,
  ownerId: id,
})
export const measurementUnitSchema = z.discriminatedUnion('dimension', [
  z.strictObject({ dimension: z.literal('count'), unit: z.enum(['items', 'cases', 'events']) }),
  z.strictObject({ dimension: z.literal('duration'), unit: z.enum(['milliseconds', 'seconds', 'minutes', 'hours', 'working-days']) }),
  z.strictObject({ dimension: z.literal('money'), unit: z.literal('currency'), currency: z.string().regex(/^[A-Z]{3}$/) }),
  z.strictObject({ dimension: z.literal('ratio'), unit: z.enum(['fraction', 'percent']) }),
])
export const versionedEvidenceReferenceSchema = z.strictObject({ id, version, contentHash: governanceHashSchema })

export type DecisionContext = z.infer<typeof decisionContextSchema>
export type EvidenceAccess = z.infer<typeof evidenceAccessSchema>
export type EvidenceProvenance = z.infer<typeof evidenceProvenanceSchema>
export type MeasurementUnit = z.infer<typeof measurementUnitSchema>
export type VersionedEvidenceReference = z.infer<typeof versionedEvidenceReferenceSchema>
export type DecisionAuthorizer = (context: DecisionContext, access: EvidenceAccess) => boolean

export function canonicalDecisionJson(value: unknown): string {
  let nodes = 0
  const ancestors = new Set<object>()
  function encode(input: unknown, depth: number): string {
    if (++nodes > 20_000 || depth > 20) throw new Error('JSON_LIMIT')
    if (input === null || typeof input === 'boolean') return JSON.stringify(input)
    if (typeof input === 'string' && input.length <= 100_000) return JSON.stringify(input)
    if (typeof input === 'number' && Number.isFinite(input)) return JSON.stringify(input)
    if (typeof input !== 'object' || input === null || ancestors.has(input)) throw new Error('INVALID_JSON')
    ancestors.add(input)
    let result: string
    if (Array.isArray(input)) {
      if (Object.keys(input).length !== input.length) throw new Error('INVALID_JSON_ARRAY')
      result = `[${input.map(entry => encode(entry, depth + 1)).join(',')}]`
    } else {
      if (Object.getPrototypeOf(input) !== Object.prototype) throw new Error('INVALID_JSON_OBJECT')
      result = `{${Object.entries(input).filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
        .map(([key, entry]) => `${JSON.stringify(key)}:${encode(entry, depth + 1)}`).join(',')}}`
    }
    ancestors.delete(input)
    return result
  }
  const encoded = encode(value, 0)
  if (new TextEncoder().encode(encoded).byteLength > 512_000) throw new Error('JSON_LIMIT')
  return encoded
}

export async function hashDecisionValue(value: unknown): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalDecisionJson(value)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export const qualityRecoveryInputSchema = z.strictObject({
  id, title: text, companyLabel: text, dataMode: z.literal('synthetic'),
  incident: z.strictObject({ id, item: text, batch: text, heldQuantity: quantity.positive(), currency: z.literal('USD') }),
  budget: amount,
  demand: z.array(z.strictObject({ id, customer: text, quantity: quantity.positive(), unitRevenue: amount, priority: quantity.positive(), dueDay: quantity })).min(1).max(100),
  candidates: z.array(z.strictObject({
    id, label: text, mode: z.enum(['wait', 'transfer', 'expedite']), quantity, reservedQuantity: quantity,
    arrivalDay: quantity, unitCost: amount, baselineUnitCost: amount, freight: amount, cleared: z.boolean(),
    exclusionReason: text.optional(), cashTiming: text,
  })).min(1).max(32),
  assumptions: z.array(text).min(1).max(32),
}).refine(input => new Set(input.demand.map(line => line.id)).size === input.demand.length &&
  new Set(input.candidates.map(candidate => candidate.id)).size === input.candidates.length, 'Demand and candidate IDs must be unique.')

const evaluatorSchema = z.strictObject({ id, version: id })
const metricSchema = z.strictObject({ id, unit: measurementUnitSchema })
const configurationFields = {
  schemaVersion: z.literal(1), id, version, context: decisionContextSchema,
  family: id, evaluator: evaluatorSchema,
  inputSchema: versionedEvidenceReferenceSchema, outputSchema: versionedEvidenceReferenceSchema,
  units: z.strictObject({ quantity: measurementUnitSchema, time: measurementUnitSchema, money: measurementUnitSchema }),
  hardRules: z.array(id).min(1).max(32), metrics: z.array(metricSchema).min(1).max(32),
  provenance: evidenceProvenanceSchema, access: evidenceAccessSchema,
}
export const evaluationConfigurationSchema = z.strictObject({ ...configurationFields, contentHash: governanceHashSchema })
export const scenarioInstanceSchema = z.strictObject({
  schemaVersion: z.literal(1), id, version, context: decisionContextSchema,
  configuration: versionedEvidenceReferenceSchema,
  inputs: z.unknown().optional(), inputHash: governanceHashSchema.optional(),
  provenance: evidenceProvenanceSchema, access: evidenceAccessSchema,
})
export type EvaluationConfiguration = z.infer<typeof evaluationConfigurationSchema>
export type ScenarioInstance = z.infer<typeof scenarioInstanceSchema>

export const qualityRecoverySchemas = {
  input: z.toJSONSchema(qualityRecoveryInputSchema, { target: 'draft-7' }),
  output: { $schema: 'http://json-schema.org/draft-07/schema#', type: 'array', minItems: 1, maxItems: 32, items: planEvaluationJsonSchema },
  underlyingRecoveryInput: recoveryScenarioJsonSchema,
}

async function qualityContract() {
  const countUnit = { dimension: 'count', unit: 'items' } as const
  const moneyUnit = { dimension: 'money', unit: 'currency', currency: 'USD' } as const
  return {
    family: 'quality-recovery-v1', evaluator: { id: 'evaluateRecovery', version: '1' },
    inputSchema: { id: 'quality-recovery-input', version: 1, contentHash: await hashDecisionValue(qualityRecoverySchemas.input) },
    outputSchema: { id: 'quality-recovery-output', version: 1, contentHash: await hashDecisionValue(qualityRecoverySchemas.output) },
    units: { quantity: countUnit, time: { dimension: 'duration', unit: 'working-days' } as const, money: moneyUnit },
    hardRules: [
      'synthetic-nonregulated-same-item-only', 'held-batch-remains-blocked', 'clearance-required', 'exclusion-is-veto',
      'reservations-not-reassigned', 'reachable-deadlines-then-priority', 'independent-alternatives', 'full-lot-cost',
      'incremental-budget-not-cash', 'usd-half-up-cents', 'no-speculative-savings-credit', 'ranking-is-not-approval',
    ],
    metrics: [
      ...['allocatedQuantity', 'onTimeQuantity', 'lateQuantity'].map(metricId => ({ id: metricId, unit: countUnit })),
      ...['orderValueCovered', 'orderValueRemaining', 'incrementalCost', 'cashRequired'].map(metricId => ({ id: metricId, unit: moneyUnit })),
    ],
  }
}

export async function createQualityRecoveryConfiguration(input: {
  id: string; version: number; context: DecisionContext; provenance: EvidenceProvenance; access: EvidenceAccess
}): Promise<EvaluationConfiguration> {
  const core = z.strictObject(configurationFields).parse({ ...input, schemaVersion: 1, ...await qualityContract() })
  return evaluationConfigurationSchema.parse({ ...core, contentHash: await hashDecisionValue(core) })
}

export async function createRecoveryScenarioInstance(input: {
  version: number; configuration: EvaluationConfiguration; inputs: RecoveryScenario; provenance: EvidenceProvenance; access: EvidenceAccess
}): Promise<ScenarioInstance> {
  const configuration = evaluationConfigurationSchema.parse(input.configuration)
  const inputs = qualityRecoveryInputSchema.parse(input.inputs)
  return scenarioInstanceSchema.parse({
    schemaVersion: 1, id: inputs.id, version: input.version, context: configuration.context,
    configuration: { id: configuration.id, version: configuration.version, contentHash: configuration.contentHash },
    inputs, inputHash: await hashDecisionValue(inputs), provenance: input.provenance, access: input.access,
  })
}

export type CaseEvaluationStatus = 'no-configuration' | 'unsupported-evaluator' | 'missing-input' | 'access-denied' | 'stale-revision' | 'invalid' | 'ready' | 'evaluated' | 'failed'
type BindingFailure = { status: Exclude<CaseEvaluationStatus, 'ready' | 'evaluated'>; code: string; message: string }
export interface ValidatedCaseBinding {
  context: DecisionContext
  configuration: EvaluationConfiguration
  scenario: ScenarioInstance
  inputs: RecoveryScenario
  inputHash: string
}
export type CaseBindingCheck = BindingFailure | { status: 'ready'; binding: ValidatedCaseBinding }

function failure(status: BindingFailure['status'], code: string): BindingFailure {
  const messages: Record<BindingFailure['status'], string> = {
    'no-configuration': 'No scenario configured', 'unsupported-evaluator': 'Unsupported evaluator',
    'missing-input': 'Required scenario inputs are missing', 'access-denied': 'Scenario access denied',
    'stale-revision': 'Scenario or result revision is stale', invalid: 'Invalid scenario configuration or inputs', failed: 'Case evaluation failed',
  }
  return { status, code, message: messages[status] }
}

function same(left: unknown, right: unknown): boolean {
  return canonicalDecisionJson(left) === canonicalDecisionJson(right)
}

function permits(authorize: DecisionAuthorizer, context: DecisionContext, access: EvidenceAccess): boolean {
  try { return authorize(structuredClone(context), structuredClone(access)) === true } catch { return false }
}

function inputAt(input: unknown, path: PropertyKey[]): unknown {
  return path.reduce<unknown>((current, key) => current !== null && typeof current === 'object' ? Reflect.get(current, key) : undefined, input)
}

export async function validateCaseBinding(contextInput: unknown, configurationInput: unknown, scenarioInput: unknown, authorize: DecisionAuthorizer): Promise<CaseBindingCheck> {
  try {
    const context = decisionContextSchema.safeParse(contextInput)
    if (!context.success) return failure('invalid', 'INVALID_CONTEXT')
    if (configurationInput === undefined || configurationInput === null) return failure('no-configuration', 'NO_CONFIGURATION')
    canonicalDecisionJson({ configurationInput, scenarioInput })
    const configurationResult = evaluationConfigurationSchema.safeParse(configurationInput)
    if (!configurationResult.success) return failure('invalid', 'INVALID_CONFIGURATION')
    const configuration = configurationResult.data
    if (!permits(authorize, context.data, configuration.access)) return failure('access-denied', 'ACCESS_DENIED')
    if (!same(context.data, configuration.context)) return failure('stale-revision', 'CONTEXT_MISMATCH')
    const { contentHash, ...core } = configuration
    if (await hashDecisionValue(core) !== contentHash) return failure('invalid', 'CONFIGURATION_HASH_MISMATCH')
    const contract = await qualityContract()
    if (configuration.family !== contract.family || !same(configuration.evaluator, contract.evaluator)) return failure('unsupported-evaluator', 'UNSUPPORTED_EVALUATOR')
    for (const field of ['inputSchema', 'outputSchema', 'units', 'hardRules', 'metrics'] as const) {
      if (!same(configuration[field], contract[field])) return failure('invalid', 'CONTRACT_MISMATCH')
    }
    if (configuration.provenance.kind !== 'synthetic' || !configuration.access.sourceIds.includes(configuration.provenance.sourceId)) return failure('invalid', 'INVALID_PROVENANCE')
    if (scenarioInput === undefined || scenarioInput === null) return failure('missing-input', 'MISSING_SCENARIO')
    const scenarioResult = scenarioInstanceSchema.safeParse(scenarioInput)
    if (!scenarioResult.success) return failure('invalid', 'INVALID_SCENARIO')
    const scenario = scenarioResult.data
    if (!permits(authorize, context.data, scenario.access)) return failure('access-denied', 'INPUT_ACCESS_DENIED')
    if (!same(context.data, scenario.context) || !same(scenario.configuration, { id: configuration.id, version: configuration.version, contentHash })) return failure('stale-revision', 'SCENARIO_BINDING_CHANGED')
    if (scenario.provenance.kind !== 'synthetic' || !scenario.access.sourceIds.includes(scenario.provenance.sourceId)) return failure('invalid', 'INVALID_PROVENANCE')
    if (scenario.inputs === undefined || scenario.inputHash === undefined) return failure('missing-input', 'MISSING_INPUT')
    const inputs = qualityRecoveryInputSchema.safeParse(scenario.inputs)
    if (!inputs.success) {
      const missing = inputs.error.issues.some(issue => issue.code === 'invalid_type' && inputAt(scenario.inputs, issue.path) === undefined)
      return failure(missing ? 'missing-input' : 'invalid', missing ? 'MISSING_INPUT' : 'INVALID_INPUT')
    }
    if (scenario.id !== inputs.data.id) return failure('invalid', 'SCENARIO_ID_MISMATCH')
    if (await hashDecisionValue(inputs.data) !== scenario.inputHash) return failure('invalid', 'INPUT_HASH_MISMATCH')
    return { status: 'ready', binding: { context: context.data, configuration, scenario, inputs: inputs.data, inputHash: scenario.inputHash } }
  } catch { return failure('invalid', 'INVALID_BINDING') }
}

export interface CaseEvaluationRecord {
  schemaVersion: 1
  id: string
  evaluatedAt: string
  status: 'evaluated' | 'failed'
  kind: 'synthetic-projection'
  context: DecisionContext
  configuration: VersionedEvidenceReference
  scenario: { id: string; version: number; inputHash: string }
  evaluator: { id: string; version: string }
  evaluationInputHash: string
  inputSnapshot: RecoveryScenario
  budget: { incrementalCostLimit: number; currency: 'USD'; cashIsSeparate: true }
  provenance: { configuration: EvidenceProvenance; inputs: EvidenceProvenance }
  access: { configuration: EvidenceAccess; inputs: EvidenceAccess }
  evaluations: PlanEvaluation[]
  recommendedPlanId: string | null
  errorCode?: 'EVALUATOR_FAILED'
}
export interface CaseEvaluationView {
  context: DecisionContext
  status: CaseEvaluationStatus
  code?: string
  message: string
  budget: number | null
  selectedPlanId: string | null
  recommendedPlanId: string | null
  result: CaseEvaluationRecord | null
  history: { record: CaseEvaluationRecord; state: 'current' | 'historical' }[]
}
export class CaseEvaluationError extends Error {
  readonly code: string
  constructor(code: string) { super(`Case evaluation unavailable: ${code}.`); this.name = 'CaseEvaluationError'; this.code = code }
}

interface CaseSlot {
  context: DecisionContext
  configuration: unknown
  scenario: unknown
  budget?: number
  selectedPlanId: string | null
  result: CaseEvaluationRecord | null
  history: CaseEvaluationRecord[]
  epoch: number
}

export interface DecisionLabOptions { authorize: DecisionAuthorizer; clock?: () => Date }

export class DecisionLab {
  private readonly slots = new Map<string, CaseSlot>()
  private readonly options: DecisionLabOptions
  constructor(options: DecisionLabOptions) { this.options = options }

  private key(context: DecisionContext): string { return canonicalDecisionJson(decisionContextSchema.parse(context)) }

  async bind(contextInput: DecisionContext, configuration?: unknown, scenario?: unknown): Promise<CaseEvaluationView> {
    const context = decisionContextSchema.parse(contextInput)
    const key = this.key(context)
    const previous = this.slots.get(key)
    if (!previous && this.slots.size >= 32) throw new CaseEvaluationError('CONTEXT_LIMIT')
    try { canonicalDecisionJson({ configuration, scenario }) } catch { throw new CaseEvaluationError('INVALID_BINDING') }
    if (!previous || !same({ configuration, scenario }, { configuration: previous.configuration, scenario: previous.scenario })) {
      this.slots.set(key, {
        context, configuration: structuredClone(configuration), scenario: structuredClone(scenario),
        selectedPlanId: null, result: null, history: previous?.history ?? [], epoch: (previous?.epoch ?? 0) + 1,
      })
    }
    return this.view(context)
  }

  private async checked(context: DecisionContext): Promise<{ slot: CaseSlot | undefined; check: CaseBindingCheck }> {
    const key = this.key(context)
    const slot = this.slots.get(key)
    const check = await validateCaseBinding(context, slot?.configuration, slot?.scenario, this.options.authorize)
    if (this.slots.get(key) !== slot) throw new CaseEvaluationError('CONTEXT_CHANGED')
    return { slot, check }
  }

  async view(contextInput: DecisionContext): Promise<CaseEvaluationView> {
    const context = decisionContextSchema.parse(contextInput)
    const { slot, check } = await this.checked(context)
    const empty = { context, budget: null, selectedPlanId: null, recommendedPlanId: null, result: null, history: [] }
    const visibleHistory = slot?.history.filter(record => permits(this.options.authorize, context, record.access.configuration) && permits(this.options.authorize, context, record.access.inputs)) ?? []
    if (check.status !== 'ready' || !slot) return {
      ...empty, ...(check.status === 'ready' ? failure('no-configuration', 'NO_CONFIGURATION') : check),
      history: check.status === 'access-denied' ? [] : structuredClone(visibleHistory.map(record => ({ record, state: 'historical' as const }))),
    }
    if (!permits(this.options.authorize, context, check.binding.configuration.access) || !permits(this.options.authorize, context, check.binding.scenario.access)) return { ...empty, ...failure('access-denied', 'ACCESS_DENIED') }
    const status = slot.result?.status ?? (slot.history.length ? 'stale-revision' : 'ready')
    return structuredClone({
      context, status, message: status === 'ready' ? 'Ready for synthetic case evaluation' : status === 'evaluated' ? 'Synthetic projection; not an observed outcome' : failure(status as BindingFailure['status'], 'RESULT_STALE').message,
      ...(status === 'stale-revision' ? { code: 'RESULT_STALE' } : {}),
      budget: slot.budget ?? check.binding.inputs.budget, selectedPlanId: slot.selectedPlanId,
      recommendedPlanId: slot.result?.recommendedPlanId ?? null, result: slot.result,
      history: visibleHistory.map(record => ({ record, state: record.id === slot.result?.id ? 'current' as const : 'historical' as const })),
    })
  }

  async setBudget(context: DecisionContext, budget: number): Promise<CaseEvaluationView> {
    if (!amount.safeParse(budget).success) throw new CaseEvaluationError('INVALID_BUDGET')
    const { slot, check } = await this.checked(context)
    if (!slot || check.status !== 'ready') throw new CaseEvaluationError(check.status)
    if (budget !== (slot.budget ?? check.binding.inputs.budget)) { slot.budget = budget; slot.result = null; slot.epoch++ }
    return this.view(context)
  }

  async selectAlternative(context: DecisionContext, planId: string): Promise<CaseEvaluationView> {
    const { slot, check } = await this.checked(context)
    if (!slot || check.status !== 'ready' || slot.result?.status !== 'evaluated') throw new CaseEvaluationError('NO_CURRENT_RESULT')
    if (!slot.result.evaluations.some(plan => plan.planId === planId)) throw new CaseEvaluationError('UNKNOWN_ALTERNATIVE')
    slot.selectedPlanId = planId
    return this.view(context)
  }

  async evaluate(context: DecisionContext): Promise<CaseEvaluationView> {
    const { slot, check } = await this.checked(context)
    if (!slot || check.status !== 'ready') return this.view(context)
    const epoch = slot.epoch
    const { binding } = check
    const budget = { incrementalCostLimit: slot.budget ?? binding.inputs.budget, currency: 'USD' as const, cashIsSeparate: true as const }
    const evaluationInputHash = await hashDecisionValue({ inputHash: binding.inputHash, budget })
    if (this.slots.get(this.key(context)) !== slot || epoch !== slot.epoch) throw new CaseEvaluationError('CONTEXT_CHANGED')
    if (!permits(this.options.authorize, context, binding.configuration.access) || !permits(this.options.authorize, context, binding.scenario.access)) return this.view(context)
    if (slot.result?.status === 'evaluated') return this.view(context)
    if (slot.history.length >= 50) throw new CaseEvaluationError('HISTORY_LIMIT')
    let evaluations: PlanEvaluation[] = []
    let failed = false
    try { evaluations = evaluateRecovery(structuredClone(binding.inputs), budget.incrementalCostLimit); canonicalDecisionJson(evaluations) } catch { failed = true }
    const result: CaseEvaluationRecord = {
      schemaVersion: 1, id: globalThis.crypto.randomUUID(), evaluatedAt: (this.options.clock?.() ?? new Date()).toISOString(),
      status: failed ? 'failed' : 'evaluated', kind: 'synthetic-projection', context: binding.context,
      configuration: { id: binding.configuration.id, version: binding.configuration.version, contentHash: binding.configuration.contentHash },
      scenario: { id: binding.scenario.id, version: binding.scenario.version, inputHash: binding.inputHash }, evaluator: binding.configuration.evaluator,
      evaluationInputHash, inputSnapshot: binding.inputs, budget,
      provenance: { configuration: binding.configuration.provenance, inputs: binding.scenario.provenance },
      access: { configuration: binding.configuration.access, inputs: binding.scenario.access },
      evaluations: failed ? [] : evaluations, recommendedPlanId: failed ? null : evaluations.find(plan => plan.rank === 1)?.planId ?? null,
      ...(failed ? { errorCode: 'EVALUATOR_FAILED' as const } : {}),
    }
    slot.result = result
    slot.history.push(result)
    return this.view(context)
  }

  async prepareProposal(context: DecisionContext, evaluationId: string) {
    const { slot, check } = await this.checked(context)
    if (!slot || check.status !== 'ready') throw new CaseEvaluationError(check.status)
    const result = slot.result
    if (!result || result.status !== 'evaluated' || result.id !== evaluationId) throw new CaseEvaluationError('STALE_RESULT')
    const epoch = slot.epoch
    const budget = { incrementalCostLimit: slot.budget ?? check.binding.inputs.budget, currency: 'USD' as const, cashIsSeparate: true as const }
    if (result.evaluationInputHash !== await hashDecisionValue({ inputHash: check.binding.inputHash, budget }) ||
      this.slots.get(this.key(context)) !== slot || slot.epoch !== epoch || slot.result !== result) throw new CaseEvaluationError('STALE_RESULT')
    if (!permits(this.options.authorize, context, check.binding.configuration.access) || !permits(this.options.authorize, context, check.binding.scenario.access)) throw new CaseEvaluationError('ACCESS_DENIED')
    const selected = result.evaluations.find(plan => plan.planId === slot.selectedPlanId)
    const candidate = check.binding.inputs.candidates.find(plan => plan.id === slot.selectedPlanId)
    if (!selected || !candidate || !selected.eligible || !selected.withinBudget || candidate.mode === 'wait') throw new CaseEvaluationError('INELIGIBLE_PROPOSAL')
    return structuredClone({
      schemaVersion: 1, kind: 'case-action-proposal' as const, status: 'PROPOSED' as const,
      executionStatus: 'NOT_EXECUTED' as const, businessApproval: 'NOT_GRANTED' as const,
      preparedAt: (this.options.clock?.() ?? new Date()).toISOString(),
      lineage: { context: result.context, configuration: result.configuration, scenario: result.scenario, evaluator: result.evaluator, evaluationId: result.id, evaluationInputHash: result.evaluationInputHash },
      inputSnapshot: result.inputSnapshot, budget: result.budget, proposedAlternative: candidate,
      selectedPlanId: selected.planId, recommendedPlanId: result.recommendedPlanId, forecast: selected,
      constraints: check.binding.configuration.hardRules, units: check.binding.configuration.units,
      provenance: result.provenance, access: result.access, evidenceState: 'synthetic-projection' as const,
      actualOutcome: { status: 'NOT_MEASURED' as const },
      prerequisites: [
        'Verify current stock, quality clearance, reservations, and demand in the system of record.',
        'Obtain explicit business approval and required quality and cash authorization.',
        'Execute separately through an authorized workflow; this proposal executes nothing.',
      ],
    })
  }
}

export type ProposedCaseAction = Awaited<ReturnType<DecisionLab['prepareProposal']>>