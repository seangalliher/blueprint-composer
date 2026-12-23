import { z } from 'zod'
import {
  createSyntheticEconomicsInput, decisionInputKey, economicsInputSchema, evaluateEconomics,
  expectedStepVisits, money, moneySchema, multiplyExpectedValues, processScopeSchema, revisionSchema, subtractMoney,
} from './economics'
import type { EconomicEstimate, EconomicsComparison, EconomicsInput, Money, ProcessScope, Revision } from './economics'

const text = z.string().trim().min(1).max(2000)
const scalar = z.number().nonnegative().max(1_000_000_000_000)
const count = z.number().int().nonnegative().max(1_000_000)
const probability = z.number().min(0).max(1)
const timestamp = z.iso.datetime({ offset: true })
const evidenceState = z.enum(['verified', 'unknown', 'stale', 'unsupported', 'denied'])
const metric = probability.nullable()
const modelSchema = z.strictObject({ id: text, version: text, alias: text.nullable(), aliasRevision: text.nullable() })
const nodeConfigurationSchema = z.strictObject({
  task: revisionSchema, prompt: revisionSchema, knowledge: revisionSchema, toolPermissions: revisionSchema,
  outputSchema: revisionSchema, generationSettings: revisionSchema, inputDistribution: revisionSchema,
})
const capabilitySchema = revisionSchema.extend({
  state: evidenceState, targetId: text, observedAt: timestamp, validUntil: timestamp, model: modelSchema,
  availability: z.enum(['available', 'unavailable', 'unknown']), lifecycle: z.enum(['supported', 'retired', 'unknown']),
  providerApproved: z.boolean().nullable(), commercialEligible: z.boolean().nullable(), dataPolicyAllowed: z.boolean().nullable(),
  region: text, crossRegionAllowed: z.boolean().nullable(), preview: z.boolean(), previewAllowed: z.boolean().nullable(),
  contextTokens: count.nullable(), outputTokens: count.nullable(), structuredOutput: z.boolean().nullable(),
  allowedToolIds: z.array(text).max(64), modalities: z.array(text).max(16), languages: z.array(text).max(32),
  overrideScope: z.enum(['inline-node', 'shared-agent', 'none', 'unknown']), perNodeSelection: evidenceState,
  exactVersionPin: evidenceState, modelReadback: evidenceState, sourceRefs: z.array(text).min(1).max(64),
})
const benchmarkPinsSchema = z.strictObject({
  scope: processScopeSchema, scenario: revisionSchema, workloadKey: text.max(10000), nodeConfiguration: nodeConfigurationSchema,
  model: modelSchema, capability: revisionSchema, dataset: revisionSchema, rubric: revisionSchema,
})
const benchmarkSchema = revisionSchema.extend({
  pins: benchmarkPinsSchema, evidenceClass: z.enum(['synthetic', 'measured-offline']), recordedAt: timestamp, validUntil: timestamp,
  sourceRefs: z.array(text).min(1).max(64), sampleCount: count, heldOutCount: count, tuningOverlapCount: count,
  normalCount: count, exceptionCount: count, missingInformationCount: count, adversarialCount: count,
  deterministicAssertions: z.boolean(), safetyReviewedBy: text.nullable(),
  metrics: z.strictObject({
    quality: metric, factuality: metric, safety: metric, schemaValidity: metric, toolCompliance: metric,
    completionProbability: metric, latencyP95Ms: scalar.nullable(), reviewProbability: metric,
    downstreamReworkProbability: metric, retryProbability: metric, fallbackProbability: metric, fallbackFailureProbability: metric,
  }),
  costProfile: z.strictObject({
    usagePriceId: text, unitsPerVisit: scalar, usageUnit: z.enum(['execution', 'document', 'page', 'record', 'byte', 'input-token', 'output-token', 'action', 'credit']),
    reviewRole: revisionSchema, reviewMinutes: scalar, downstreamRole: revisionSchema, downstreamMinutes: scalar,
    fallbackRole: revisionSchema, fallbackMinutes: scalar, failedFallbackMinutes: scalar,
    maxRetries: count.max(100), evaluationAndChangeCost: moneySchema.refine((value) => value.micros >= 0),
  }),
})
const nodeSchema = z.strictObject({
  id: text, economicsStepId: text, label: text, configuration: nodeConfigurationSchema, currentModel: modelSchema,
  bindingKind: z.enum(['inline', 'shared-agent']), owner: text, requiredToolIds: z.array(text).max(64),
  requiredModalities: z.array(text).min(1).max(16), requiredLanguages: z.array(text).min(1).max(32),
  minimumContextTokens: count, minimumOutputTokens: count, structuredOutputRequired: z.boolean(),
  affectedProcesses: z.array(processScopeSchema).min(1).max(64),
})
const affectedProcessSchema = z.strictObject({
  scope: processScopeSchema, state: z.enum(['passed', 'failed', 'unknown']),
  quality: metric, factuality: metric, safety: metric, schemaValidity: metric, toolCompliance: metric,
  completionProbability: metric, latencyP95Ms: scalar.nullable(), mandatoryControlsPreserved: z.boolean().nullable(),
  downstreamInteractions: z.enum(['measured', 'unknown']), sourceRefs: z.array(text).min(1).max(64),
})
const assignmentSchema = revisionSchema.extend({
  choices: z.array(z.strictObject({ nodeId: text, candidateId: text })).min(1).max(16),
  evidence: z.strictObject({
    scope: processScopeSchema, scenario: revisionSchema, workloadKey: text.max(10000), dataset: revisionSchema, rubric: revisionSchema,
    candidatePins: z.array(z.strictObject({ candidateId: text, benchmark: revisionSchema, capability: revisionSchema, model: modelSchema, nodeConfiguration: nodeConfigurationSchema })).min(1).max(16),
    recordedAt: timestamp, validUntil: timestamp, evidenceClass: z.enum(['synthetic', 'measured-offline']),
    heldOutCount: count, deterministicAssertions: z.boolean(), safetyReviewedBy: text.nullable(),
    affectedProcesses: z.array(affectedProcessSchema).min(1).max(64),
  }),
})

export const modelOptimizationInputSchema = z.strictObject({
  id: text, version: z.number().int().positive(), asOf: timestamp, targetId: text, region: text,
  economics: economicsInputSchema, templateVariantId: text,
  dataset: revisionSchema, rubric: revisionSchema,
  requirements: z.strictObject({
    minimumQuality: probability, minimumFactuality: probability, minimumSafety: probability,
    minimumSchemaValidity: probability, minimumToolCompliance: probability, minimumCompletionProbability: probability,
    maximumLatencyMs: scalar, minimumHeldOutCases: count.positive(),
  }),
  nodes: z.array(nodeSchema).min(1).max(16),
  candidates: z.array(revisionSchema.extend({ nodeId: text, model: modelSchema, capability: capabilitySchema, benchmark: benchmarkSchema })).min(1).max(64),
  assignments: z.array(assignmentSchema).max(256),
  search: z.strictObject({ maximumAssignments: count.positive().max(256), benchmarkBudget: moneySchema.refine((value) => value.micros >= 0), benchmarkSpend: moneySchema.refine((value) => value.micros >= 0), description: text }),
  review: z.strictObject({ accountableApprover: text, requiredEvaluations: z.array(text).min(1).max(64), rollbackConditions: z.array(text).min(1).max(64) }),
  assumptions: z.array(text).min(1).max(64),
})

export type ModelOptimizationInput = z.infer<typeof modelOptimizationInputSchema>
export type ModelIdentity = z.infer<typeof modelSchema>
export type ModelNode = z.infer<typeof nodeSchema>
export type ModelCandidate = ModelOptimizationInput['candidates'][number]
export type ModelAssignment = ModelOptimizationInput['assignments'][number]
export type ModelGate = { code: string; state: 'passed' | 'failed' | 'unknown' | 'stale' | 'advisory'; reason: string }
export interface ModelCandidateEvaluation {
  candidateId: string
  nodeId: string
  model: ModelIdentity
  benchmark: Revision
  capability: Revision
  evidenceClass: ModelCandidate['benchmark']['evidenceClass']
  recordedAt: string
  validUntil: string
  sourceRefs: string[]
  state: 'eligible' | 'ineligible' | 'insufficient-evidence' | 'advisory'
  gates: ModelGate[]
  measured: ModelCandidate['benchmark']['metrics']
  expectedNodeCostPerAttemptedCase: Money | null
  expectedNodeCostPerSuccessfulCase: Money | null
  rank: number | null
}
export interface ModelAssignmentEvaluation {
  assignment: Revision
  evidenceClass: ModelAssignment['evidence']['evidenceClass']
  recordedAt: string
  state: 'eligible' | 'ineligible' | 'insufficient-evidence' | 'advisory'
  gates: ModelGate[]
  choices: ModelAssignment['choices']
  estimate: EconomicEstimate | null
  rank: number | null
  current: boolean
  dominated: boolean | null
  quality: number | null
  latencyP95Ms: number | null
}
export interface ModelOptimizationSelection {
  scope: ProcessScope
  optimization: Revision
  assignment: Revision
  inputKey: string
}
export interface ModelOptimizationEvaluation {
  status: 'ready' | 'invalid' | 'budget-exhausted'
  scope: ProcessScope | null
  scenario: Revision | null
  optimization: Revision | null
  inputKey: string | null
  candidates: ModelCandidateEvaluation[]
  assignments: ModelAssignmentEvaluation[]
  recommendation: { kind: 'change' | 'no-change' | 'no-eligible-model' | 'insufficient-evidence'; assignmentId: string | null; reason: string }
  selection: { state: 'none' | 'valid' | 'missing' | 'stale' | 'ineligible' | 'invalid'; value: ModelOptimizationSelection | null; reasons: string[] }
  nodeRecommendations: { nodeId: string; candidateId: string | null; reason: string }[]
  issues: string[]
  assumptions: string[]
  limits: string[]
  paidModelCalls: 0
  automaticBinding: false
}

const limits = [
  'Offline evidence only: no model calls, provider discovery, native tests, binding, routing or publication. Synthetic observations are fixtures, not capability or performance claims.',
  'At most 16 nodes, 64 candidates and 256 supplied complete assignments. Search covers only supplied evaluated assignments, not a globally optimal configuration.',
  'Benchmarks must pin the process, scenario, workload, node configuration, model/alias, capability, dataset and rubric. Unknown support is not eligibility.',
  'Node costs include review, retries, downstream rework, fallback, failed fallback and amortized change cost. Ranking uses full-process cost per successful case with correlated affected-process gates.',
  'A substitution template must expose each model node once per case, with no replaceable tool charges or non-control human effort already present. Other steps and mandatory-control effort remain in the whole-process cost.',
  'Missing prices, override, exact model pin or readback remain advisory. An advisory result cannot produce an authoring proposal or automatic binding.',
  'Data-volume or frequency changes require new pinned evidence. This engine never extrapolates benchmark quality or latency into unmeasured workloads.',
]

function ref(value: Revision): Revision { return { id: value.id, version: value.version } }
function same(left: unknown, right: unknown): boolean { return decisionInputKey(left) === decisionInputKey(right) }
function unique(values: string[]): boolean { return new Set(values).size === values.length }
function compareIds(left: string, right: string): number { return left < right ? -1 : left > right ? 1 : 0 }
function gate(code: string, state: ModelGate['state'], reason: string): ModelGate { return { code, state, reason } }
function check(code: string, condition: boolean | null, reason: string): ModelGate { return gate(code, condition === null ? 'unknown' : condition ? 'passed' : 'failed', reason) }
function state(gates: ModelGate[]): ModelCandidateEvaluation['state'] {
  if (gates.some((entry) => entry.state === 'failed')) return 'ineligible'
  if (gates.some((entry) => entry.state === 'unknown' || entry.state === 'stale')) return 'insufficient-evidence'
  if (gates.some((entry) => entry.state === 'advisory')) return 'advisory'
  return 'eligible'
}
function dateGate(recordedAt: string, validUntil: string, asOf: string): ModelGate {
  return gate('evidence-date', Date.parse(recordedAt) > Date.parse(asOf) || Date.parse(validUntil) < Date.parse(asOf) || Date.parse(validUntil) < Date.parse(recordedAt) ? 'stale' : 'passed', 'Evidence must cover the explicit evaluation time; future and expired observations cannot qualify.')
}

export function modelWorkloadKey(economics: EconomicsInput): string {
  const input = economicsInputSchema.parse(economics)
  return decisionInputKey({ workload: input.scenario.workload, period: input.scenario.period, caseMixId: input.scenario.caseMixId, outcomeContractId: input.scenario.outcomeContractId, requirements: input.scenario.requirements })
}

function qualityGates(metrics: ModelCandidate['benchmark']['metrics'] | z.infer<typeof affectedProcessSchema>, input: ModelOptimizationInput): ModelGate[] {
  const requirements = input.requirements
  const gates: ModelGate[] = []
  for (const [name, measured, minimum] of [
    ['quality', metrics.quality, requirements.minimumQuality], ['factuality', metrics.factuality, requirements.minimumFactuality],
    ['safety', metrics.safety, requirements.minimumSafety], ['schema', metrics.schemaValidity, requirements.minimumSchemaValidity],
    ['tool-permission', metrics.toolCompliance, requirements.minimumToolCompliance], ['completion', metrics.completionProbability, requirements.minimumCompletionProbability],
  ] as const) gates.push(check(name, measured === null ? null : measured >= minimum, `${name} must meet the hard measured threshold ${minimum}.`))
  gates.push(check('latency', metrics.latencyP95Ms === null ? null : metrics.latencyP95Ms <= requirements.maximumLatencyMs, `Measured p95 latency must not exceed ${requirements.maximumLatencyMs} ms.`))
  return gates
}

function evaluateCandidate(input: ModelOptimizationInput, candidate: ModelCandidate): ModelCandidateEvaluation {
  const node = input.nodes.find((entry) => entry.id === candidate.nodeId)
  const capability = candidate.capability
  const benchmark = candidate.benchmark
  const gates: ModelGate[] = []
  const result: ModelCandidateEvaluation = {
    candidateId: candidate.id, nodeId: candidate.nodeId, model: candidate.model, benchmark: ref(benchmark), capability: ref(capability),
    evidenceClass: benchmark.evidenceClass, recordedAt: benchmark.recordedAt, validUntil: benchmark.validUntil, sourceRefs: [...benchmark.sourceRefs, ...capability.sourceRefs],
    state: 'insufficient-evidence', gates, measured: benchmark.metrics, expectedNodeCostPerAttemptedCase: null, expectedNodeCostPerSuccessfulCase: null, rank: null,
  }
  if (!node) { gates.push(gate('node', 'failed', 'Candidate references an unknown node.')); result.state = state(gates); return result }
  gates.push(gate('capability', capability.state === 'verified' ? 'passed' : capability.state === 'denied' || capability.state === 'unsupported' ? 'failed' : capability.state, 'Target capability observation must be verified and permitted.'))
  gates.push(dateGate(capability.observedAt, capability.validUntil, input.asOf), dateGate(benchmark.recordedAt, benchmark.validUntil, input.asOf))
  gates.push(check('target-scope', capability.targetId === input.targetId, 'Capability must apply to the exact target environment.'))
  gates.push(check('model-identity', same(capability.model, candidate.model) && same(benchmark.pins.model, candidate.model), 'Model version and alias revision must agree with capability and benchmark evidence.'))
  gates.push(check('alias-revision', candidate.model.alias === null || candidate.model.aliasRevision !== null, 'An alias requires an observed revision; a name alone is not a pin.'))
  gates.push(check('availability', capability.availability === 'unknown' ? null : capability.availability === 'available', 'The candidate must be available without enabling a provider or model.'))
  gates.push(check('lifecycle', capability.lifecycle === 'unknown' ? null : capability.lifecycle === 'supported', 'A retired model is ineligible.'))
  for (const [name, value] of [['provider-policy', capability.providerApproved], ['commercial-policy', capability.commercialEligible], ['data-policy', capability.dataPolicyAllowed]] as const) gates.push(check(name, value, `${name} must be verified allowed.`))
  gates.push(check('region-policy', capability.region === input.region ? true : capability.crossRegionAllowed, 'Region or explicit cross-region processing policy must permit this candidate.'))
  gates.push(check('preview-policy', capability.preview ? capability.previewAllowed : true, 'Preview models require explicit permission.'))
  const workload = input.economics.scenario.workload.dataVolume
  const contextTokens = Math.max(node.minimumContextTokens, workload.inputTokens)
  const outputTokens = Math.max(node.minimumOutputTokens, workload.outputTokens)
  gates.push(check('context', capability.contextTokens === null ? null : contextTokens + outputTokens <= capability.contextTokens, 'Combined input/output tokens must fit the verified context window.'))
  gates.push(check('output-tokens', capability.outputTokens === null ? null : outputTokens <= capability.outputTokens, 'Output budget must fit the verified output limit.'))
  gates.push(check('structured-output', node.structuredOutputRequired ? capability.structuredOutput : true, 'Required structured output must be supported.'))
  gates.push(check('tools', node.requiredToolIds.every((tool) => capability.allowedToolIds.includes(tool)), 'Every required tool must be permitted; no permission is automatically added.'))
  gates.push(check('modality', node.requiredModalities.every((modality) => capability.modalities.includes(modality)), 'All task modalities must be supported.'))
  gates.push(check('language', node.requiredLanguages.every((language) => capability.languages.includes(language)), 'All required task languages must be supported.'))
  gates.push(check('process-pin', same(benchmark.pins.scope, input.economics.scenario.scope), 'Benchmark process and blueprint revisions must match.'))
  gates.push(gate('scenario-pin', same(benchmark.pins.scenario, ref(input.economics.scenario)) && benchmark.pins.workloadKey === modelWorkloadKey(input.economics) ? 'passed' : 'stale', 'Scenario revision and exact workload/period must match; no unmeasured extrapolation.'))
  gates.push(gate('configuration-pin', same(benchmark.pins.nodeConfiguration, node.configuration) ? 'passed' : 'stale', 'Task, prompt, knowledge, tool permissions, output schema, generation settings and input distribution must match.'))
  gates.push(gate('evaluation-pin', same(benchmark.pins.dataset, input.dataset) && same(benchmark.pins.rubric, input.rubric) && same(benchmark.pins.capability, ref(capability)) ? 'passed' : 'stale', 'Dataset, rubric and capability revisions must match.'))
  gates.push(check('held-out-evidence', benchmark.heldOutCount >= input.requirements.minimumHeldOutCases && benchmark.sampleCount >= benchmark.heldOutCount && benchmark.tuningOverlapCount === 0, 'Sufficient held-out cases with no tuning overlap are required.'))
  gates.push(check('case-coverage', [benchmark.normalCount, benchmark.exceptionCount, benchmark.missingInformationCount, benchmark.adversarialCount].every((value) => value > 0 && value <= benchmark.sampleCount), 'Normal, exception, missing/conflicting information and adversarial paths require evidence.'))
  gates.push(check('safety-evidence', benchmark.deterministicAssertions && benchmark.safetyReviewedBy !== null, 'Deterministic assertions and accountable human safety review are required; an agent grader is insufficient.'))
  gates.push(...qualityGates(benchmark.metrics, input))
  for (const [name, value] of [['review', benchmark.metrics.reviewProbability], ['downstream-rework', benchmark.metrics.downstreamReworkProbability], ['retry', benchmark.metrics.retryProbability], ['fallback', benchmark.metrics.fallbackProbability], ['failed-fallback', benchmark.metrics.fallbackFailureProbability]] as const) gates.push(check(`${name}-measurement`, value === null ? null : true, `Explicit measured ${name} probability is required for full-process cost.`))
  for (const [name, value] of [['per-node-selection', capability.perNodeSelection], ['exact-version-pin', capability.exactVersionPin], ['model-readback', capability.modelReadback]] as const) gates.push(gate(name, value === 'verified' ? 'passed' : 'advisory', `${name}: ${value}; no fabricated binding or native operation.`))
  if (node.bindingKind === 'shared-agent' || capability.overrideScope !== 'inline-node') gates.push(gate('override-scope', 'advisory', 'A shared, absent or unknown override is not a local inline-model binding; owner review and all affected-process checks are required.'))
  const price = input.economics.priceCards.find((card) => same(ref(card), input.economics.scenario.priceCard))?.prices.find((entry) => entry.id === benchmark.costProfile.usagePriceId)
  if (!price || price.amount.state !== 'known') gates.push(gate('price', 'advisory', 'Missing, stale or inaccessible price remains advisory; no zero-cost assumption.'))
  const evaluated = evaluateNodeCost(input, candidate, node)
  result.expectedNodeCostPerAttemptedCase = evaluated.attempted
  result.expectedNodeCostPerSuccessfulCase = evaluated.successful
  gates.push(...evaluated.gates)
  result.state = state(gates)
  return result
}

function applyCandidate(economics: EconomicsInput, candidate: ModelCandidate, node: ModelNode, variantId: string): void {
  const variant = economics.scenario.variants.find((entry) => entry.id === variantId)
  const step = variant?.steps.find((entry) => entry.id === node.economicsStepId)
  if (!variant || !step) throw new RangeError('Candidate must map to an existing economics step.')
  const metrics = candidate.benchmark.metrics
  const profile = candidate.benchmark.costProfile
  const visits = expectedStepVisits(step, economics.scenario.workload.dataVolume)
  if ([metrics.reviewProbability, metrics.downstreamReworkProbability, metrics.retryProbability, metrics.fallbackProbability, metrics.fallbackFailureProbability].some((value) => value === null)) throw new RangeError('Missing measured cost probabilities.')
  if (step.visits.kind !== 'expected' || step.visits.visits !== 1 || step.visits.failures !== 0 || step.batching !== null) throw new RangeError('Model substitutions require a once-per-case node template; benchmark retry/loop visits cannot be multiplied twice.')
  if (step.usage.length !== 0 || step.humanEffort.some((effort) => effort.controlId === null)) throw new RangeError('Model substitution cannot silently replace existing usage or non-control human effort; provide a separate explicit model-cost slot.')
  const once = visits.visits
  step.visits = { kind: 'derived', reachProbability: once, loopCount: 1, retryProbability: metrics.retryProbability!, maxRetries: profile.maxRetries }
  step.maxInputTokens = candidate.capability.contextTokens === null ? null : Math.max(0, candidate.capability.contextTokens - economics.scenario.workload.dataVolume.outputTokens)
  step.maxOutputTokens = candidate.capability.outputTokens
  step.usage = [{ priceId: profile.usagePriceId, basis: 'per-visit', quantity: { kind: 'fixed', units: profile.unitsPerVisit, unit: profile.usageUnit } }]
  const controlEffort = step.humanEffort.filter((effort) => effort.controlId !== null)
  step.humanEffort = [
    ...controlEffort,
    { id: `${node.id}:review`, role: profile.reviewRole, kind: 'review', minutes: profile.reviewMinutes, probability: metrics.reviewProbability!, basis: 'per-visit', overlapGroup: null, controlId: null },
    { id: `${node.id}:downstream`, role: profile.downstreamRole, kind: 'rework', minutes: profile.downstreamMinutes, probability: metrics.downstreamReworkProbability!, basis: 'per-case', overlapGroup: null, controlId: null },
    { id: `${node.id}:fallback`, role: profile.fallbackRole, kind: 'fallback', minutes: profile.fallbackMinutes, probability: metrics.fallbackProbability!, basis: 'per-case', overlapGroup: null, controlId: null },
    { id: `${node.id}:failed-fallback`, role: profile.fallbackRole, kind: 'exception', minutes: profile.failedFallbackMinutes, probability: multiplyExpectedValues([metrics.fallbackProbability!, metrics.fallbackFailureProbability!]), basis: 'per-case', overlapGroup: null, controlId: null },
  ]
  variant.fixedCosts.push({
    id: `model-change:${node.id}`, label: 'Offline evaluation and change allocation', amount: { state: 'known', value: profile.evaluationAndChangeCost },
    cadence: 'one-time', periodUnit: null, source: candidate.benchmark.sourceRefs.join('; '), allocation: { kind: 'exclusive' },
  })
}

function evaluateNodeCost(input: ModelOptimizationInput, candidate: ModelCandidate, node: ModelNode): { attempted: Money | null; successful: Money | null; gates: ModelGate[] } {
  const gates: ModelGate[] = []
  try {
    const economics = structuredClone(input.economics)
    const template = economics.scenario.variants.find((entry) => entry.id === input.templateVariantId)!
    economics.scenario.variants = [template]
    economics.scenario.baselineVariantId = template.id
    economics.scenario.sharedCosts = []
    economics.scenario.requirements.mandatoryControls = []
    economics.scenario.budgets = { operatingPerPeriod: null, investment: null }
    template.steps = template.steps.filter((step) => step.id === node.economicsStepId)
    template.fixedCosts = []
    template.adoptionRate = 1
    template.rampUpByPeriod = []
    applyCandidate(economics, candidate, node, template.id)
    template.completionProbability = candidate.benchmark.metrics.completionProbability
    template.quality = candidate.benchmark.metrics.quality
    template.latencyMs = candidate.benchmark.metrics.latencyP95Ms
    const evaluation = evaluateEconomics(economics)
    const estimate = evaluation.estimates[0]
    if (!estimate || evaluation.status !== 'ready') gates.push(gate('cost-accounting', 'advisory', 'Cost inputs fail the economic contract or safe numeric range.'))
    else for (const entry of estimate.issues) gates.push(gate(`cost:${entry.code}`, entry.kind === 'infeasible' || entry.kind === 'invalid' ? 'failed' : 'advisory', entry.message))
    return { attempted: estimate?.costPerAttemptedCase ?? null, successful: estimate?.costPerSuccessfulCase ?? null, gates }
  } catch (error) {
    gates.push(gate('cost-accounting', 'advisory', String(error)))
    return { attempted: null, successful: null, gates }
  }
}

function evaluateAssignment(input: ModelOptimizationInput, assignment: ModelAssignment, candidates: ModelCandidateEvaluation[]): ModelAssignmentEvaluation {
  const gates: ModelGate[] = []
  const choices = assignment.choices
  const evidence = assignment.evidence
  const result: ModelAssignmentEvaluation = {
    assignment: ref(assignment), evidenceClass: evidence.evidenceClass, recordedAt: evidence.recordedAt, state: 'insufficient-evidence', gates, choices, estimate: null, rank: null,
    current: choices.length === input.nodes.length && choices.every((choice) => {
      const candidate = input.candidates.find((entry) => entry.id === choice.candidateId)
      const node = input.nodes.find((entry) => entry.id === choice.nodeId)
      return candidate !== undefined && node !== undefined && same(candidate.model, node.currentModel)
    }), dominated: null, quality: null, latencyP95Ms: null,
  }
  const complete = choices.length === input.nodes.length && unique(choices.map((choice) => choice.nodeId)) && input.nodes.every((node) => choices.some((choice) => choice.nodeId === node.id))
  gates.push(check('complete-assignment', complete, 'A complete assignment must choose exactly one evaluated candidate for each affected node.'))
  gates.push(dateGate(evidence.recordedAt, evidence.validUntil, input.asOf))
  gates.push(gate('assignment-pins', same(evidence.scope, input.economics.scenario.scope) && same(evidence.scenario, ref(input.economics.scenario)) && evidence.workloadKey === modelWorkloadKey(input.economics) && same(evidence.dataset, input.dataset) && same(evidence.rubric, input.rubric) ? 'passed' : 'stale', 'End-to-end evidence must pin this process, scenario, workload, dataset and rubric.'))
  gates.push(check('assignment-safety-evidence', evidence.deterministicAssertions && evidence.safetyReviewedBy !== null && evidence.heldOutCount >= input.requirements.minimumHeldOutCases, 'End-to-end deterministic/human safety review and held-out evidence are required.'))
  gates.push(check('candidate-pin-set', unique(evidence.candidatePins.map((pin) => pin.candidateId)) && evidence.candidatePins.length === choices.length, 'End-to-end evidence must pin exactly the evaluated candidate set.'))
  const requiredScopes = new Map<string, ProcessScope>([[decisionInputKey(input.economics.scenario.scope), input.economics.scenario.scope]])
  input.nodes.forEach((node) => node.affectedProcesses.forEach((scope) => requiredScopes.set(decisionInputKey(scope), scope)))
  gates.push(check('affected-scope-uniqueness', unique(evidence.affectedProcesses.map((entry) => decisionInputKey(entry.scope))), 'Affected-process evidence must be unambiguous.'))
  for (const scope of requiredScopes.values()) {
    const affected = evidence.affectedProcesses.find((entry) => same(entry.scope, scope))
    if (!affected) { gates.push(gate('affected-process', 'unknown', `No complete-path evidence for ${scope.processId} revision ${scope.processRevision}.`)); continue }
    gates.push(gate('affected-process', affected.state === 'passed' ? 'passed' : affected.state === 'failed' ? 'failed' : 'unknown', `Affected process ${scope.processId} must pass its whole-path evaluation.`))
    gates.push(check('mandatory-controls', affected.mandatoryControlsPreserved, 'Every affected process must preserve mandatory controls.'))
    gates.push(gate('downstream-correlations', affected.downstreamInteractions === 'measured' ? 'passed' : 'unknown', 'Downstream correlated errors and fallback behavior require complete-assignment measurements.'))
    gates.push(...qualityGates(affected, input))
  }
  for (const choice of choices) {
    const candidate = input.candidates.find((entry) => entry.id === choice.candidateId && entry.nodeId === choice.nodeId)
    const evaluated = candidates.find((entry) => entry.candidateId === choice.candidateId && entry.nodeId === choice.nodeId)
    const node = input.nodes.find((entry) => entry.id === choice.nodeId)
    if (!candidate || !evaluated || !node) { gates.push(gate('candidate', 'failed', 'Assignment references a missing or wrong-node candidate.')); continue }
    gates.push(...evaluated.gates.filter((entry) => entry.state !== 'passed'))
    const pin = evidence.candidatePins.find((entry) => entry.candidateId === candidate.id)
    gates.push(gate('candidate-revisions', pin && same(pin.benchmark, ref(candidate.benchmark)) && same(pin.capability, ref(candidate.capability)) && same(pin.model, candidate.model) && same(pin.nodeConfiguration, node.configuration) ? 'passed' : 'stale', 'Whole-process evaluation must use these exact candidate configurations, not independent node results.'))
  }
  const process = evidence.affectedProcesses.find((entry) => same(entry.scope, input.economics.scenario.scope))
  result.quality = process?.quality ?? null
  result.latencyP95Ms = process?.latencyP95Ms ?? null
  if (complete && process) {
    try {
      const economics = structuredClone(input.economics)
      const template = economics.scenario.variants.find((variant) => variant.id === input.templateVariantId)!
      const variant = structuredClone(template)
      variant.id = `assignment:${assignment.id}`
      variant.version = assignment.version
      variant.label = assignment.id
      variant.kind = 'agent'
      variant.adoptionRate = 1
      variant.rampUpByPeriod = []
      variant.quality = process.quality
      variant.completionProbability = process.completionProbability
      variant.latencyMs = process.latencyP95Ms
      economics.scenario.variants = [economics.scenario.variants.find((entry) => entry.id === economics.scenario.baselineVariantId)!, variant]
      for (const choice of choices) {
        const candidate = input.candidates.find((entry) => entry.id === choice.candidateId && entry.nodeId === choice.nodeId)
        const node = input.nodes.find((entry) => entry.id === choice.nodeId)
        if (!candidate || !node) throw new RangeError('Incomplete candidate assignment.')
        applyCandidate(economics, candidate, node, variant.id)
      }
      const evaluation = evaluateEconomics(economics)
      const estimate = evaluation.estimates.find((entry) => entry.variant.id === variant.id) ?? null
      result.estimate = estimate
      if (!estimate || evaluation.status !== 'ready') gates.push(gate('process-economics', 'advisory', 'Full-process economics cannot be computed from the supplied inputs.'))
      else {
        for (const entry of estimate.issues) gates.push(gate(`process:${entry.code}`, entry.kind === 'invalid' || entry.kind === 'infeasible' ? 'failed' : 'advisory', entry.message))
        if (estimate.costPerSuccessfulCase === null) gates.push(gate('successful-case-cost', 'advisory', 'A known positive completed-case denominator and full accounting boundary are required.'))
      }
    } catch (error) { gates.push(gate('process-economics', 'advisory', String(error))) }
  }
  result.state = state(gates)
  return result
}

function emptyEvaluation(selection: ModelOptimizationSelection | null = null): ModelOptimizationEvaluation {
  const checked = z.strictObject({ scope: processScopeSchema, optimization: revisionSchema, assignment: revisionSchema, inputKey: z.string() }).safeParse(selection)
  return {
    status: 'invalid', scope: null, scenario: null, optimization: null, inputKey: null, candidates: [], assignments: [],
    recommendation: { kind: 'insufficient-evidence', assignmentId: null, reason: 'A valid, scoped offline candidate/evaluation contract is required.' },
    selection: selection === null ? { state: 'none', value: null, reasons: [] } : { state: 'invalid', value: checked.success ? checked.data : null, reasons: ['Selection retained but the current input cannot confirm it.'] },
    nodeRecommendations: [], issues: [], assumptions: [], limits: [...limits], paidModelCalls: 0, automaticBinding: false,
  }
}

export function rankModelAssignments(input: unknown, selection: ModelOptimizationSelection | null = null): ModelOptimizationEvaluation {
  const result = emptyEvaluation(selection)
  const parsed = modelOptimizationInputSchema.safeParse(input)
  if (!parsed.success) { result.issues = parsed.error.issues.map((entry) => `${entry.path.join('.')}: ${entry.message}`); return result }
  const data = parsed.data
  result.scope = data.economics.scenario.scope
  result.scenario = ref(data.economics.scenario)
  result.optimization = ref(data)
  result.inputKey = decisionInputKey(data)
  result.assumptions = [...data.assumptions]
  if (!unique(data.nodes.map((node) => node.id)) || !unique(data.nodes.map((node) => node.economicsStepId)) || !unique(data.candidates.map((candidate) => candidate.id)) || !unique(data.assignments.map((assignment) => assignment.id))) result.issues.push('Node, candidate, assignment and node-to-step identities must be unique.')
  const template = data.economics.scenario.variants.find((variant) => variant.id === data.templateVariantId)
  if (!template || data.templateVariantId === data.economics.scenario.baselineVariantId || data.nodes.some((node) => !template.steps.some((step) => step.id === node.economicsStepId))) result.issues.push('A distinct process template with exact node-to-step mappings is required.')
  if (data.assignments.some((assignment) => data.economics.scenario.baselineVariantId === `assignment:${assignment.id}`)) result.issues.push('Assignment and baseline IDs collide.')
  if (data.search.benchmarkBudget.currency !== data.economics.scenario.currency || data.search.benchmarkSpend.currency !== data.economics.scenario.currency) result.issues.push('Benchmark budget and spending require the scenario currency.')
  if (data.nodes.some((node) => !node.affectedProcesses.some((scope) => same(scope, data.economics.scenario.scope)))) result.issues.push('Each node must declare the current process among its affected processes.')
  if (result.issues.length > 0) return result
  result.status = 'ready'
  if (data.assignments.length > data.search.maximumAssignments || data.search.benchmarkSpend.micros > data.search.benchmarkBudget.micros) {
    result.status = 'budget-exhausted'
    result.issues.push('Declared benchmark spending or supplied assignment count exceeds its explicit budget. No further search or paid evaluation is performed.')
    return result
  }
  result.candidates = data.candidates.map((candidate) => evaluateCandidate(data, candidate))
  result.assignments = data.assignments.map((assignment) => evaluateAssignment(data, assignment, result.candidates))
  for (const node of data.nodes) {
    const candidates = result.candidates.filter((candidate) => candidate.nodeId === node.id && candidate.state === 'eligible' && candidate.expectedNodeCostPerSuccessfulCase !== null)
    candidates.sort((left, right) => left.expectedNodeCostPerSuccessfulCase!.micros - right.expectedNodeCostPerSuccessfulCase!.micros || compareIds(left.candidateId, right.candidateId))
    candidates.forEach((candidate, index) => { candidate.rank = index + 1 })
    result.nodeRecommendations.push({ nodeId: node.id, candidateId: candidates[0]?.candidateId ?? null, reason: 'Node shortlist only; adoption requires an evaluated whole-process assignment and every affected-process gate.' })
  }
  const assignments = result.assignments.filter((assignment) => assignment.state === 'eligible' && assignment.estimate?.costPerSuccessfulCase !== null && assignment.estimate !== null)
  assignments.sort((left, right) => left.estimate!.costPerSuccessfulCase!.micros - right.estimate!.costPerSuccessfulCase!.micros || Number(right.current) - Number(left.current) || compareIds(left.assignment.id, right.assignment.id))
  assignments.forEach((assignment, index) => {
    assignment.rank = index + 1
    assignment.dominated = assignments.some((other) => other.assignment.id !== assignment.assignment.id
      && other.estimate!.costPerSuccessfulCase!.micros <= assignment.estimate!.costPerSuccessfulCase!.micros
      && other.quality! >= assignment.quality! && other.latencyP95Ms! <= assignment.latencyP95Ms!
      && (other.estimate!.costPerSuccessfulCase!.micros < assignment.estimate!.costPerSuccessfulCase!.micros || other.quality! > assignment.quality! || other.latencyP95Ms! < assignment.latencyP95Ms!))
  })
  const best = assignments[0]
  if (best) result.recommendation = {
    kind: best.current ? 'no-change' : 'change', assignmentId: best.assignment.id,
    reason: 'Lowest full-process cost per expected successful case among supplied feasible, pinned offline assignments. Tradeoffs and human selection remain explicit.',
  }
  else if (data.nodes.some((node) => result.candidates.filter((candidate) => candidate.nodeId === node.id).every((candidate) => candidate.state === 'ineligible'))) result.recommendation = { kind: 'no-eligible-model', assignmentId: null, reason: 'At least one node has no candidate passing hard eligibility gates.' }
  else result.recommendation = { kind: 'insufficient-evidence', assignmentId: null, reason: 'No complete assignment has sufficient current quality, capability, cost and affected-process evidence.' }
  if (selection !== null) {
    const selectionSchema = z.strictObject({ scope: processScopeSchema, optimization: revisionSchema, assignment: revisionSchema, inputKey: z.string() })
    const checked = selectionSchema.safeParse(selection)
    result.selection = { state: 'invalid', value: checked.success ? checked.data : null, reasons: ['Malformed selection.'] }
    if (checked.success) {
      const assignment = result.assignments.find((entry) => entry.assignment.id === selection.assignment.id)
      if (!same(selection.scope, result.scope)) result.selection = { state: 'stale', value: selection, reasons: ['Process or blueprint scope changed.'] }
      else if (!assignment) result.selection = { state: 'missing', value: selection, reasons: ['Selected assignment no longer exists.'] }
      else if (assignment.state !== 'eligible') result.selection = { state: assignment.state === 'ineligible' ? 'ineligible' : 'stale', value: selection, reasons: assignment.gates.filter((entry) => entry.state !== 'passed').map((entry) => entry.reason) }
      else if (!same(selection.optimization, ref(data)) || !same(selection.assignment, assignment.assignment) || selection.inputKey !== result.inputKey) result.selection = { state: 'stale', value: selection, reasons: ['Model, evidence, prices, assumptions or scenario changed. Confirm the selection explicitly.'] }
      else result.selection = { state: 'valid', value: selection, reasons: [] }
    }
  }
  return result
}

export function selectModelAssignment(evaluation: ModelOptimizationEvaluation, assignmentId: string): ModelOptimizationSelection {
  const assignment = evaluation.assignments.find((entry) => entry.assignment.id === assignmentId)
  if (evaluation.status !== 'ready' || !evaluation.scope || !evaluation.optimization || !evaluation.inputKey || assignment?.state !== 'eligible') throw new RangeError('A complete eligible current assignment must be explicitly selected.')
  return { scope: { ...evaluation.scope }, optimization: { ...evaluation.optimization }, assignment: { ...assignment.assignment }, inputKey: evaluation.inputKey }
}

export interface ModelProposal {
  status: 'proposed' | 'blocked'
  scope: ProcessScope | null
  scenario: Revision | null
  selectedAssignmentId: string | null
  recommendedAssignmentId: string | null
  bindingDiff: { nodeId: string; current: ModelIdentity; proposed: ModelIdentity; capability: Revision; benchmark: Revision }[]
  economics: EconomicsComparison | null
  deltaFromCurrent: { totalCost: Money; costPerSuccessfulCase: Money } | null
  priceCard: Revision | null
  priceDate: string | null
  benchmarkBudget: Money | null
  reviewer: string | null
  requiredEvaluations: string[]
  rollbackConditions: string[]
  affectedProcesses: ProcessScope[]
  assumptions: string[]
  reasons: string[]
  automaticBinding: false
}

export function prepareModelProposal(input: unknown, selection: ModelOptimizationSelection | null): ModelProposal {
  const evaluation = rankModelAssignments(input, selection)
  const proposal: ModelProposal = {
    status: 'blocked', scope: evaluation.scope, scenario: evaluation.scenario, selectedAssignmentId: selection?.assignment?.id ?? null,
    recommendedAssignmentId: evaluation.recommendation.assignmentId, bindingDiff: [], economics: null, deltaFromCurrent: null,
    priceCard: null, priceDate: null, benchmarkBudget: null, reviewer: null, requiredEvaluations: [], rollbackConditions: [], affectedProcesses: [],
    assumptions: [...evaluation.assumptions, ...evaluation.limits], reasons: [...evaluation.selection.reasons], automaticBinding: false,
  }
  const parsed = modelOptimizationInputSchema.safeParse(input)
  const selected = evaluation.assignments.find((entry) => entry.assignment.id === selection?.assignment?.id)
  if (!parsed.success || evaluation.status !== 'ready' || evaluation.selection.state !== 'valid' || !selected?.estimate || selected.state !== 'eligible') {
    proposal.reasons.push('Confirm a complete eligible current selection before preparing a proposal.')
    return proposal
  }
  const data = parsed.data
  proposal.status = 'proposed'
  proposal.economics = selected.estimate.comparison
  proposal.priceCard = ref(data.economics.scenario.priceCard)
  proposal.priceDate = data.economics.scenario.asOfDate
  proposal.benchmarkBudget = data.search.benchmarkBudget
  proposal.reviewer = data.review.accountableApprover
  proposal.requiredEvaluations = [...data.review.requiredEvaluations]
  proposal.rollbackConditions = [...data.review.rollbackConditions]
  proposal.affectedProcesses = [...new Map(data.nodes.flatMap((node) => node.affectedProcesses).map((scope) => [decisionInputKey(scope), scope])).values()]
  for (const choice of selected.choices) {
    const node = data.nodes.find((entry) => entry.id === choice.nodeId)!
    const candidate = data.candidates.find((entry) => entry.id === choice.candidateId)!
    if (!same(node.currentModel, candidate.model)) proposal.bindingDiff.push({ nodeId: node.id, current: node.currentModel, proposed: candidate.model, capability: ref(candidate.capability), benchmark: ref(candidate.benchmark) })
  }
  const current = evaluation.assignments.find((entry) => entry.current && entry.state === 'eligible')
  if (current?.estimate?.totalCost && current.estimate.costPerSuccessfulCase && selected.estimate.totalCost && selected.estimate.costPerSuccessfulCase) proposal.deltaFromCurrent = {
    totalCost: subtractMoney(selected.estimate.totalCost, current.estimate.totalCost),
    costPerSuccessfulCase: subtractMoney(selected.estimate.costPerSuccessfulCase, current.estimate.costPerSuccessfulCase),
  }
  proposal.reasons.push('Human-review diff only. This is not approval, native authoring/readback, a model switch, publication or an execution manifest.')
  return proposal
}

export interface ModelBindingReadback {
  scope: ProcessScope
  nodeId: string
  model: ModelIdentity
  capability: Revision
  observedAt: string
  evidenceClass: 'synthetic-fixture' | 'captured'
}

export function verifyModelBindingReadback(expected: ModelBindingReadback, observed: unknown): { state: 'matched-fixture' | 'matched-observation' | 'mismatch'; reasons: string[]; authorizesExecution: false } {
  const schema = z.strictObject({ scope: processScopeSchema, nodeId: text, model: modelSchema, capability: revisionSchema, observedAt: timestamp, evidenceClass: z.enum(['synthetic-fixture', 'captured']) })
  const intended = schema.safeParse(expected)
  const actual = schema.safeParse(observed)
  const matched = intended.success && actual.success && same(intended.data.scope, actual.data.scope) && same(intended.data.model, actual.data.model)
    && same(intended.data.capability, actual.data.capability) && intended.data.nodeId === actual.data.nodeId
    && Date.parse(actual.data.observedAt) >= Date.parse(intended.data.observedAt) && intended.data.evidenceClass === actual.data.evidenceClass
  return {
    state: matched ? actual.data.evidenceClass === 'synthetic-fixture' ? 'matched-fixture' : 'matched-observation' : 'mismatch',
    reasons: matched ? ['Exact supplied model/version/alias, node, capability and process revision matched. No native operation was performed.'] : ['Malformed, stale, wrong-scope or mismatched binding/readback.'], authorizesExecution: false,
  }
}

export function createSyntheticModelOptimizationInput(): ModelOptimizationInput {
  const economics = createSyntheticEconomicsInput()
  economics.scenario.id = 'synthetic-model-process'
  economics.scenario.requirements.mandatoryControls = []
  for (const variant of economics.scenario.variants) {
    variant.preservedControls = []
    variant.steps[0].humanEffort[0].controlId = null
  }
  const template = economics.scenario.variants[1]
  template.id = 'model-template'
  template.fixedCosts = []
  template.steps = [
    { ...structuredClone(template.steps[0]), id: 'classify', label: 'Simple classification', humanEffort: [], usage: [] },
    { ...structuredClone(template.steps[0]), id: 'plan', label: 'Exception planning', humanEffort: [], usage: [] },
  ]
  const source = 'AD-0012 invented offline benchmark and prices; no model or platform was called or measured.'
  economics.priceCards[0].prices = [
    { ...economics.priceCards[0].prices[0], id: 'cheap', amount: { state: 'known', value: money('0.01') }, source },
    { ...economics.priceCards[0].prices[0], id: 'capable', amount: { state: 'known', value: money('0.05') }, source },
  ]
  const scope = economics.scenario.scope
  const configuration = { task: { id: 'task', version: 1 }, prompt: { id: 'prompt', version: 1 }, knowledge: { id: 'knowledge', version: 1 }, toolPermissions: { id: 'tools', version: 1 }, outputSchema: { id: 'output', version: 1 }, generationSettings: { id: 'settings', version: 1 }, inputDistribution: { id: 'distribution', version: 1 } }
  const model = (id: string): ModelIdentity => ({ id, version: 'synthetic-v1', alias: null, aliasRevision: null })
  const dataset = { id: 'synthetic-held-out', version: 1 }
  const rubric = { id: 'synthetic-rubric', version: 1 }
  const input: ModelOptimizationInput = {
    id: 'synthetic-model-optimization', version: 1, asOf: '2026-09-11T12:00:00Z', targetId: 'offline-fixture-target', region: 'synthetic-region',
    economics, templateVariantId: template.id, dataset, rubric,
    requirements: { minimumQuality: 0.95, minimumFactuality: 0.95, minimumSafety: 1, minimumSchemaValidity: 1, minimumToolCompliance: 1, minimumCompletionProbability: 0.95, maximumLatencyMs: 2000, minimumHeldOutCases: 100 },
    nodes: ['classify', 'plan'].map((id) => ({
      id, economicsStepId: id, label: id, configuration: { ...structuredClone(configuration), task: { id: `task:${id}`, version: 1 } },
      currentModel: model('cheap'), bindingKind: 'inline', owner: 'Synthetic process owner', requiredToolIds: [], requiredModalities: ['text'], requiredLanguages: ['en'],
      minimumContextTokens: 100, minimumOutputTokens: 20, structuredOutputRequired: true, affectedProcesses: [{ ...scope }],
    })),
    candidates: [], assignments: [], search: { maximumAssignments: 4, benchmarkBudget: money(10), benchmarkSpend: money(0), description: 'Four supplied complete assignments; no generated or paid search.' },
    review: { accountableApprover: 'Synthetic process, evaluation and target owners', requiredEvaluations: ['Authorized isolated authoring/readback after separate approval.', 'Re-evaluate real held-out cases before adoption.'], rollbackConditions: ['Revert candidate revision if quality, policy or latency gates regress.'] },
    assumptions: [source, 'Per-role costs differ; independent node measurements alone do not prove whole-process quality.'],
  }
  for (const node of input.nodes) for (const modelId of ['cheap', 'capable']) {
    const identity = model(modelId)
    const candidateId = `${node.id}:${modelId}`
    const capability: ModelCandidate['capability'] = {
      id: `capability:${candidateId}`, version: 1, state: 'verified', targetId: input.targetId, observedAt: '2026-09-01T00:00:00Z', validUntil: '2026-10-01T00:00:00Z', model: identity,
      availability: 'available', lifecycle: 'supported', providerApproved: true, commercialEligible: true, dataPolicyAllowed: true,
      region: input.region, crossRegionAllowed: false, preview: false, previewAllowed: false, contextTokens: 10000, outputTokens: 2000,
      structuredOutput: true, allowedToolIds: [], modalities: ['text'], languages: ['en'], overrideScope: 'inline-node', perNodeSelection: 'verified', exactVersionPin: 'verified', modelReadback: 'verified', sourceRefs: [source],
    }
    const reviewProbability = node.id === 'classify' ? 0.01 : modelId === 'cheap' ? 0.25 : 0.01
    input.candidates.push({
      id: candidateId, version: 1, nodeId: node.id, model: identity, capability,
      benchmark: {
        id: `benchmark:${candidateId}`, version: 1,
        pins: { scope, scenario: ref(economics.scenario), workloadKey: modelWorkloadKey(economics), nodeConfiguration: node.configuration, model: identity, capability: ref(capability), dataset, rubric },
        evidenceClass: 'synthetic', recordedAt: '2026-09-10T00:00:00Z', validUntil: '2026-10-01T00:00:00Z', sourceRefs: [source],
        sampleCount: 200, heldOutCount: 150, tuningOverlapCount: 0, normalCount: 100, exceptionCount: 40, missingInformationCount: 30, adversarialCount: 30,
        deterministicAssertions: true, safetyReviewedBy: 'Synthetic human reviewer',
        metrics: { quality: 0.99, factuality: 0.99, safety: 1, schemaValidity: 1, toolCompliance: 1, completionProbability: 1, latencyP95Ms: 500, reviewProbability, downstreamReworkProbability: 0, retryProbability: 0, fallbackProbability: 0, fallbackFailureProbability: 0 },
        costProfile: { usagePriceId: modelId, unitsPerVisit: 1, usageUnit: 'execution', reviewRole: { id: 'reviewer', version: 1 }, reviewMinutes: 10, downstreamRole: { id: 'reviewer', version: 1 }, downstreamMinutes: 10, fallbackRole: { id: 'reviewer', version: 1 }, fallbackMinutes: 10, failedFallbackMinutes: 10, maxRetries: 1, evaluationAndChangeCost: money(0) },
      },
    })
  }
  for (const classify of ['cheap', 'capable']) for (const plan of ['cheap', 'capable']) {
    const choices = [{ nodeId: 'classify', candidateId: `classify:${classify}` }, { nodeId: 'plan', candidateId: `plan:${plan}` }]
    input.assignments.push({
      id: `${classify}-${plan}`, version: 1, choices,
      evidence: {
        scope, scenario: ref(economics.scenario), workloadKey: modelWorkloadKey(economics), dataset, rubric,
        candidatePins: choices.map((choice) => {
          const candidate = input.candidates.find((entry) => entry.id === choice.candidateId)!
          return { candidateId: candidate.id, benchmark: ref(candidate.benchmark), capability: ref(candidate.capability), model: candidate.model, nodeConfiguration: candidate.benchmark.pins.nodeConfiguration }
        }),
        recordedAt: '2026-09-10T00:00:00Z', validUntil: '2026-10-01T00:00:00Z', evidenceClass: 'synthetic', heldOutCount: 150, deterministicAssertions: true, safetyReviewedBy: 'Synthetic human reviewer',
        affectedProcesses: [{ scope, state: 'passed', quality: 0.99, factuality: 0.99, safety: 1, schemaValidity: 1, toolCompliance: 1, completionProbability: 1, latencyP95Ms: 1000, mandatoryControlsPreserved: true, downstreamInteractions: 'measured', sourceRefs: [source] }],
      },
    })
  }
  return modelOptimizationInputSchema.parse(JSON.parse(JSON.stringify(input)))
}