import { startBlock } from './workflow-start.js'
import { z } from 'zod'
import { requireValidBlueprint, validateBlueprint } from './blueprint'
import { recommendAgentModel } from './agent-models'
import { evaluateEnvironmentModelAvailability, environmentModelListSchema, type EnvironmentModelList } from './environment-models'
import type { Blueprint } from './contracts'
import { managedProcessSchema, studioWorkflowIdentity, type ManagedProcess } from './process-catalog'
import { buildStudioDraftPlan, reviewDraftName, MAX_COMPILED_DECISIONS, pickBinaryDecisionBranches, studioDraftJobSchema, studioReviewOutputSchema, type StudioDraftJob, type StudioDraftPlan } from './studio-draft'

const identifier = z.string().min(1).max(200).regex(/\S/)
const reason = z.string().min(1).max(1000)
const version = z.number().int().positive()
const jsonValueSchema = z.json()
type JsonValue = z.infer<typeof jsonValueSchema>

export const capabilityManifestSchema = z.strictObject({
  id: identifier,
  version,
  target: z.literal('copilot-studio-github-copilot-harness'),
  profile: z.literal('tool-free-sequential-review-v1'),
  evidence: z.literal('existing-compiler-and-author-contract'),
  currentTargetDiscovery: z.literal('not-performed'),
  verified: z.strictObject({
    trigger: z.literal('manual'),
    minimumAgents: z.literal(1),
    maximumAgents: z.literal(4),
    topology: z.literal('sequential'),
    tools: z.literal('none'),
    output: z.literal('structured-review'),
  }),
  modelBinding: z.literal('unverified'),
  businessExecution: z.literal('unsupported'),
})

export type CapabilityManifest = z.infer<typeof capabilityManifestSchema>

export const defaultCapabilityManifest: CapabilityManifest = capabilityManifestSchema.parse({
  id: 'copilot-studio-review-adapter', version: 1,
  target: 'copilot-studio-github-copilot-harness', profile: 'tool-free-sequential-review-v1',
  evidence: 'existing-compiler-and-author-contract', currentTargetDiscovery: 'not-performed',
  verified: { trigger: 'manual', minimumAgents: 1, maximumAgents: 4, topology: 'sequential', tools: 'none', output: 'structured-review' },
  modelBinding: 'unverified', businessExecution: 'unsupported',
})

export const capabilityStatusSchema = z.enum(['supported', 'needs-configuration', 'unverified', 'unsupported'])
const capabilityItemSchema = z.strictObject({
  id: identifier,
  status: capabilityStatusSchema,
  reason,
  executionSupported: z.literal(false),
})
const blockerSchema = z.strictObject({ code: identifier, message: reason, elementIds: z.array(identifier) })

export const capabilityReportSchema = z.strictObject({
  schemaVersion: z.literal(1),
  processId: identifier,
  processVersion: version,
  blueprintId: identifier,
  blueprintVersion: version,
  capability: capabilityManifestSchema,
  nodes: z.array(capabilityItemSchema.extend({
    label: z.string().min(1).max(4000),
    reviewTreatment: z.enum(['manual-trigger', 'included-agent', 'included-decision', 'implicit-end', 'omitted']),
  })),
  edges: z.array(capabilityItemSchema.extend({ from: identifier, to: identifier })),
  review: z.strictObject({ allowed: z.literal(true), canGenerate: z.boolean(), blockers: z.array(blockerSchema) }),
  execution: z.strictObject({ allowed: z.literal(false), blockers: z.array(blockerSchema) }),
})

export type CapabilityReport = z.infer<typeof capabilityReportSchema>

export function canonicalArtifactJson(value: unknown): string {
  const encode = (entry: JsonValue): string => {
    if (Array.isArray(entry)) return `[${entry.map(encode).join(',')}]`
    if (entry !== null && typeof entry === 'object') {
      return `{${Object.keys(entry).sort().map(key => `${JSON.stringify(key)}:${encode(entry[key]!)}`).join(',')}}`
    }
    return JSON.stringify(entry)
  }
  return encode(jsonValueSchema.parse(value))
}

export function buildCapabilityReport(
  process: ManagedProcess,
  blueprint: Blueprint,
  manifest: CapabilityManifest = defaultCapabilityManifest,
  options: { includeDecisions?: boolean; environmentModels?: EnvironmentModelList; asOf?: string } = {},
): CapabilityReport {
  managedProcessSchema.parse(process)
  requireValidBlueprint(blueprint)
  if (process.blueprintId !== blueprint.id) throw new Error('The process must reference this blueprint.')
  const capability = capabilityManifestSchema.parse(manifest)
  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, number>()
  for (const edge of blueprint.edges) {
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to])
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1)
  }
  const reaches = (from: string, to: string): boolean => {
    const visited = new Set<string>()
    const pending = [from]
    while (pending.length) {
      const current = pending.pop()!
      if (current === to) return true
      if (visited.has(current)) continue
      visited.add(current)
      pending.push(...(outgoing.get(current) ?? []))
    }
    return false
  }
  const loopEdges = new Set(blueprint.edges.filter(edge => reaches(edge.to, edge.from)).map(edge => edge.id))
  const loopNodes = new Set(blueprint.edges.filter(edge => loopEdges.has(edge.id)).flatMap(edge => [edge.from, edge.to]))
  const agentCount = blueprint.nodes.filter(node => node.kind === 'agent').length
  // Determine which binary acyclic decision nodes compile into Logic Apps If conditions when enabled (MCP transport, #48).
  const compiledDecisionIds = new Set<string>()
  if (options.includeDecisions && loopNodes.size === 0) {
    const remaining = new Map(blueprint.nodes.map(node => [node.id, node]))
    const ordered: Blueprint['nodes'] = []
    while (remaining.size) {
      const ready = [...remaining.values()].filter(node => !blueprint.edges.some(edge => edge.to === node.id && remaining.has(edge.from)))
      if (!ready.length) break
      for (const node of ready) { ordered.push(node); remaining.delete(node.id) }
    }
    for (const node of ordered) {
      if (node.kind !== 'decision') continue
      if (compiledDecisionIds.size >= MAX_COMPILED_DECISIONS) break
      if ((outgoing.get(node.id)?.length ?? 0) === 2) compiledDecisionIds.add(node.id)
    }
  }
  const nodes: CapabilityReport['nodes'] = blueprint.nodes.map(node => {
    const base = { id: node.id, label: node.label, executionSupported: false as const }
    if (loopNodes.has(node.id)) return { ...base, status: 'unsupported', reviewTreatment: 'omitted', reason: 'Loop semantics are not supported by the native review compiler or business execution adapter.' }
    switch (node.kind) {
      case 'trigger': return node.startPlan
        ? { ...base, status: 'unsupported', reviewTreatment: 'omitted', reason: startBlock }
        : { ...base, status: 'supported', reviewTreatment: 'manual-trigger', reason: 'Review projection uses a manual Case details input; the source event is not connected or verified.' }
      case 'agent': return agentCount <= capability.verified.maximumAgents
        ? { ...base, status: 'supported', reviewTreatment: 'included-agent', reason: 'Included as a tool-free inline review role with a proposed model and structured output; native model availability and business actions remain unverified.' }
        : { ...base, status: 'unsupported', reviewTreatment: 'omitted', reason: 'The verified review adapter supports at most four inline agents.' }
      case 'end': return { ...base, status: 'supported', reviewTreatment: 'implicit-end', reason: 'The review sequence terminates implicitly; this does not preserve or execute a business outcome.' }
      case 'read': return { ...base, status: 'needs-configuration', reviewTreatment: 'omitted', reason: 'Business reads require separately verified read capabilities, bindings, and authorization.' }
      case 'approval': return { ...base, status: 'needs-configuration', reviewTreatment: 'omitted', reason: 'A designated human-task binding and authority check are absent; review output is not approval.' }
      case 'action': return { ...base, status: 'unverified', reviewTreatment: 'omitted', reason: 'No business-action capability, exact action binding, or execution authority is verified.' }
      case 'rule': return { ...base, status: 'unverified', reviewTreatment: 'omitted', reason: 'No deterministic rule implementation is verified by the native review adapter.' }
      case 'decision': return compiledDecisionIds.has(node.id)
        ? { ...base, status: 'needs-configuration', reviewTreatment: 'included-decision', reason: 'Compiled as a review-only Logic Apps If condition with branch notes; downstream business rules, connectors, and approvals remain unconfigured.' }
        : { ...base, status: 'unsupported', reviewTreatment: 'omitted', reason: options.includeDecisions ? 'Only up to four acyclic binary decision nodes compile to review-only If conditions; multi-way or cyclic branches remain omitted.' : 'Conditional business branches are not implemented by the sequential review adapter.' }
    }
  })
  const nodeReports = new Map(nodes.map(node => [node.id, node]))
  const edges: CapabilityReport['edges'] = blueprint.edges.map(edge => {
    const base = { id: edge.id, from: edge.from, to: edge.to, executionSupported: false as const }
    if (loopEdges.has(edge.id)) return { ...base, status: 'unsupported', reason: 'This edge participates in a loop; execution semantics cannot be flattened into review order.' }
    if ((outgoing.get(edge.from)?.length ?? 0) > 1 || (incoming.get(edge.to) ?? 0) > 1) {
      return { ...base, status: 'unsupported', reason: 'Branch or merge semantics are not preserved by the native review sequence.' }
    }
    if ([edge.from, edge.to].some(id => nodeReports.get(id)?.status !== 'supported')) {
      return { ...base, status: 'needs-configuration', reason: 'This edge depends on an omitted or unverified business step; it is not an executable native edge.' }
    }
    return { ...base, status: 'supported', reason: 'Only sequential review ordering is supported; this does not establish business execution.' }
  })
  const blockers: CapabilityReport['review']['blockers'] = []
  try { buildStudioDraftPlan(process, blueprint, options) }
  catch (error) {
    blockers.push({ code: 'review-compiler-blocked', message: (error instanceof Error ? error.message : 'The review compiler could not produce a plan.').slice(0, 1000), elementIds: [...loopNodes] })
  }
  return capabilityReportSchema.parse({
    schemaVersion: 1, processId: process.id, processVersion: process.version,
    blueprintId: blueprint.id, blueprintVersion: blueprint.version, capability, nodes, edges,
    review: { allowed: true, canGenerate: blockers.length === 0, blockers },
    execution: {
      allowed: false,
      blockers: [
        { code: 'business-execution-unverified', message: 'The verified adapter authors unpublished, unexecuted tool-free review drafts only.', elementIds: [] },
        ...[...nodes, ...edges].filter(item => item.status !== 'supported').map(item => ({ code: item.status, message: item.reason, elementIds: [item.id] })),
      ],
    },
  })
}

const timestamp = z.iso.datetime({ offset: true })
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const workflowUrl = z.string().max(500).refine(value => Boolean(studioWorkflowIdentity(value)))
const guid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/)

export type ArtifactHasher = (canonicalJson: string) => string

export function artifactHash(value: unknown, hash: ArtifactHasher): string {
  return digest.parse(hash(canonicalArtifactJson(value)))
}

export const targetScopeSchema = z.strictObject({
  origin: z.enum(['https://copilotstudio.microsoft.com', 'https://copilotstudio.preview.microsoft.com']),
  environmentId: guid,
  tenantId: guid.nullable(),
})
export type TargetScope = z.infer<typeof targetScopeSchema>

const componentPinSchema = z.strictObject({ id: identifier, version: identifier, contentHash: digest })
const revisionPinSchema = z.strictObject({ id: identifier, version, contentHash: digest })
const bindingSchema = z.strictObject({ label: identifier, sourceNodeId: identifier.nullable(), path: identifier })

export const reviewBindingsSchema = z.strictObject({
  version: identifier,
  agents: z.array(z.strictObject({ sourceNodeId: identifier, inputs: z.array(bindingSchema).min(1).max(5) })).min(1).max(4),
})
export type ReviewBindings = z.infer<typeof reviewBindingsSchema>

const plannedAgentModelSchema = z.strictObject({
  id: identifier, label: z.string().min(1).max(120), selection: z.enum(['recommended', 'selected']), catalogVersion: identifier,
})

const reviewFields = [
  { label: 'Review Brief', path: 'reviewBrief' }, { label: 'Missing Facts', path: 'missingFacts' },
  { label: 'Requires Human Review', path: 'requiresHumanReview' }, { label: 'Execution State', path: 'executionState' },
] as const

export function buildReviewBindings(plan: StudioDraftPlan): ReviewBindings {
  return reviewBindingsSchema.parse({
    version: 'sequential-review-bindings-v1',
    agents: plan.agents.map((agent, index) => ({
      sourceNodeId: agent.sourceNodeId,
      inputs: [
        { label: plan.inputName, sourceNodeId: null, path: "triggerBody()?['text']" },
        ...(index > 0 ? reviewFields.map(field => ({ ...field, sourceNodeId: plan.agents[index - 1]!.sourceNodeId })) : []),
      ],
    })),
  })
}

export const plannedDecisionConditionSchema = z.strictObject({
  rule: z.enum(['invoice-line-v1', 'invoice-line-strict-v1']).optional(),
  sourceNodeId: identifier,
  label: z.string().min(1).max(120),
  afterAgentSourceNodeId: identifier.nullable(),
  trueBranchLabel: z.string().min(1).max(80),
  trueTargetNodeId: identifier,
  trueTargetLabel: z.string().min(1).max(120),
  falseBranchLabel: z.string().min(1).max(80),
  falseTargetNodeId: identifier,
  falseTargetLabel: z.string().min(1).max(120),
})

export const ownedStudioPlanSchema = z.strictObject({
  kind: z.literal('tool-free-review-draft'), name: z.string().min(1).max(160),
  processId: identifier, processVersion: version, blueprintId: identifier, blueprintVersion: version,
  inputName: z.literal('Case details'),
  agents: z.array(z.strictObject({
    sourceNodeId: identifier, name: z.string().min(1).max(100), instructions: z.string().min(1).max(70000),
    model: plannedAgentModelSchema.optional(),
    outputSchema: z.json().refine(value => canonicalArtifactJson(value) === canonicalArtifactJson(studioReviewOutputSchema)).transform(() => structuredClone(studioReviewOutputSchema)),
  })).min(1).max(4),
  decisions: z.array(plannedDecisionConditionSchema).max(MAX_COMPILED_DECISIONS).optional(),
  unconfiguredNodeIds: z.array(identifier).max(512), publish: z.literal(false), execute: z.literal(false),
})

export const generationSnapshotSchema = z.strictObject({
  process: managedProcessSchema,
  blueprint: z.custom<Blueprint>(value => validateBlueprint(value).valid, 'An exact valid blueprint snapshot is required.'),
  plan: ownedStudioPlanSchema,
})
export type GenerationSnapshot = z.infer<typeof generationSnapshotSchema>

export const studioArtifactContentSchema = z.strictObject({
  schemaVersion: z.literal(1),
  name: z.string().min(1).max(160),
  trigger: z.strictObject({ type: identifier, inputName: identifier }),
  agents: z.array(z.strictObject({
    sourceNodeId: identifier, name: z.string().min(1).max(160), instructions: z.string().min(1).max(90000),
    modelLabel: z.string().min(1).max(120).optional(),
    outputSchema: z.json(), bindings: z.array(bindingSchema).max(64),
    inline: z.boolean(), webSearch: z.boolean(), humanAssistance: z.boolean(),
    toolCount: z.number().int().nonnegative(), attachmentCount: z.number().int().nonnegative(),
  })).max(64),
  edges: z.array(z.strictObject({ from: identifier.nullable(), to: identifier })).max(128),
})
export type StudioArtifactContent = z.infer<typeof studioArtifactContentSchema>

function instructionParts(text: string): { prefix: string; source: unknown; suffix: string } {
  const normalized = text.replace(/\r\n/g, '\n')
  const start = /(?:^|\n)SOURCE_BLUEPRINT_JSON:[ \t]*\n+/.exec(normalized)
  const end = [...normalized.matchAll(/(?:^|\n)END_SOURCE_BLUEPRINT_JSON\.(?=\n|$)/g)].at(-1)
  if (!start || !end || end.index <= start.index) throw new Error('Pinned source JSON delimiters are missing.')
  const contentStart = start.index + start[0].length
  return { prefix: normalized.slice(0, contentStart), source: JSON.parse(normalized.slice(contentStart, end.index)), suffix: normalized.slice(end.index) }
}

export function canonicalStudioArtifact(value: unknown): StudioArtifactContent {
  const content = studioArtifactContentSchema.parse(value)
  return {
    ...content,
    agents: content.agents.map(agent => {
      const parts = instructionParts(agent.instructions)
      return { ...agent, instructions: `${parts.prefix}${canonicalArtifactJson(parts.source)}${parts.suffix}` }
    }),
  }
}

export function buildExpectedStudioArtifact(plan: StudioDraftPlan, bindings: ReviewBindings = buildReviewBindings(plan)): StudioArtifactContent {
  const owned = ownedStudioPlanSchema.parse(plan)
  const pinned = reviewBindingsSchema.parse(bindings)
  if (canonicalArtifactJson(pinned.agents.map(agent => agent.sourceNodeId)) !== canonicalArtifactJson(owned.agents.map(agent => agent.sourceNodeId))) {
    throw new Error('Expected bindings must identify each owned agent in plan order.')
  }
  return canonicalStudioArtifact({
    schemaVersion: 1, name: owned.name, trigger: { type: 'manual', inputName: owned.inputName },
    agents: owned.agents.map(({ model, ...agent }, index) => ({
      ...agent, ...(model ? { modelLabel: model.label } : {}), bindings: pinned.agents[index]!.inputs,
      inline: true, webSearch: false, humanAssistance: false, toolCount: 0, attachmentCount: 0,
    })),
    edges: owned.agents.map((agent, index) => ({ from: index === 0 ? null : owned.agents[index - 1]!.sourceNodeId, to: agent.sourceNodeId })),
  })
}

const modelBindingSchema = z.strictObject({
  sourceNodeId: identifier, modelId: identifier, modelVersion: identifier.nullable(), verification: z.literal('unverified'),
})

export const generationManifestSchema = z.strictObject({
  schemaVersion: z.literal(1), id: identifier, createdAt: timestamp,
  operation: z.literal('create-review-draft'), artifactType: z.literal('tool-free-review-draft'),
  process: revisionPinSchema, blueprint: revisionPinSchema,
  sources: z.array(z.strictObject({ id: identifier, contentHash: digest })).min(1).max(512),
  compiler: componentPinSchema, prompt: componentPinSchema,
  capability: capabilityManifestSchema.extend({ contentHash: digest }),
  bindings: reviewBindingsSchema.extend({ contentHash: digest }),
  modelBindings: z.array(modelBindingSchema).max(4).optional(),
  plannedDecisions: z.array(plannedDecisionConditionSchema).max(MAX_COMPILED_DECISIONS).optional(),
  targetScope: targetScopeSchema.nullable(),
  expectedArtifact: studioArtifactContentSchema, expectedFingerprint: digest,
  fingerprintScope: z.literal('owned-review-fields-v1'),
  hashAlgorithm: z.literal('sha256'), canonicalization: z.literal('sorted-json-v1'), manifestHash: digest,
})
export type GenerationManifest = z.infer<typeof generationManifestSchema>

export const generationManifestInputSchema = generationSnapshotSchema.extend({
  id: identifier, createdAt: timestamp, compiler: componentPinSchema, prompt: componentPinSchema,
  targetScope: targetScopeSchema.nullable(), capability: capabilityManifestSchema.optional(),
  bindings: reviewBindingsSchema.optional(), modelBindings: z.array(modelBindingSchema).max(4).optional(),
})
export type GenerationManifestInput = z.infer<typeof generationManifestInputSchema>

// `retained` reopens a stored plan. The manifest pins the model label the plan recorded, so the catalog's current
// recommendation, which changes over time, is neither compiled nor compared. Every other part of the plan still must match.
export function createGenerationManifest(
  input: GenerationManifestInput,
  hash: ArtifactHasher,
  options: { compileInvoice?: typeof buildStudioDraftPlan; retained?: boolean; includeDecisions?: boolean; environmentModels?: EnvironmentModelList; asOf?: string } = {},
): GenerationManifest {
  const parsed = generationManifestInputSchema.parse(input)
  const { process, blueprint, plan } = parsed
  // Preserve legacy retained plans (which predate compiled decisions) while still checking decision-enabled plans strictly.
  const includeDecisions = options.includeDecisions ?? (plan.decisions !== undefined)
  const invoice = plan.decisions?.some(decision => decision.rule !== undefined)
  const compile = invoice ? options.compileInvoice : buildStudioDraftPlan
  if (!compile) throw new Error('A reviewed invoice mapping is required.')
  const compiled = compile(process, blueprint, {
    pinModels: !options.retained,
    includeDecisions,
    environmentModels: options.environmentModels,
    asOf: options.asOf,
  })
  const titles = [compiled.name]
  if (options.retained && !invoice) titles.push(reviewDraftName(process, blueprint.version, true))
  const source = (instructions: string) => canonicalArtifactJson(instructionParts(instructions).source)
  if (plan.processId !== process.id || plan.processVersion !== process.version || plan.blueprintId !== blueprint.id || plan.blueprintVersion !== blueprint.version
    || !titles.some(title => plan.name === title || (plan.name.startsWith(title + ' ') && /^[a-f0-9]{8}$/.test(plan.name.slice(title.length + 1))))
    || canonicalArtifactJson(plan.unconfiguredNodeIds) !== canonicalArtifactJson(compiled.unconfiguredNodeIds)
    || canonicalArtifactJson(plan.decisions ?? []) !== canonicalArtifactJson(compiled.decisions ?? [])
    || plan.agents.length !== compiled.agents.length
    || plan.agents.some((agent, index) => agent.sourceNodeId !== compiled.agents[index]!.sourceNodeId || agent.name !== compiled.agents[index]!.name
      || (invoice && agent.instructions !== compiled.agents[index]!.instructions)
      || source(agent.instructions) !== source(compiled.agents[index]!.instructions)
      || (!options.retained && canonicalArtifactJson(agent.model ?? null) !== canonicalArtifactJson(compiled.agents[index]!.model ?? null)))) {
    throw new Error('The owned plan does not match the original process and blueprint snapshots.')
  }
  if (parsed.modelBindings && (new Set(parsed.modelBindings.map(binding => binding.sourceNodeId)).size !== parsed.modelBindings.length
    || parsed.modelBindings.some(binding => !plan.agents.some(agent => agent.sourceNodeId === binding.sourceNodeId)))) throw new Error('Model requests must identify distinct owned inline agents.')
  const capability = parsed.capability ?? defaultCapabilityManifest
  const bindings = parsed.bindings ?? buildReviewBindings(plan)
  const expectedArtifact = buildExpectedStudioArtifact(plan, bindings)
  const body = {
    schemaVersion: 1 as const, id: parsed.id, createdAt: parsed.createdAt,
    operation: 'create-review-draft' as const, artifactType: 'tool-free-review-draft' as const,
    process: { id: process.id, version: process.version, contentHash: artifactHash(process, hash) },
    blueprint: { id: blueprint.id, version: blueprint.version, contentHash: artifactHash(blueprint, hash) },
    sources: blueprint.sources.map(entry => ({ id: entry.id, contentHash: artifactHash(entry, hash) })),
    compiler: parsed.compiler, prompt: parsed.prompt,
    capability: { ...capability, contentHash: artifactHash(capability, hash) },
    bindings: { ...bindings, contentHash: artifactHash(bindings, hash) },
    ...(parsed.modelBindings ? { modelBindings: parsed.modelBindings } : {}),
    ...(plan.decisions && plan.decisions.length > 0 ? { plannedDecisions: plan.decisions } : {}),
    targetScope: parsed.targetScope, expectedArtifact, expectedFingerprint: artifactHash(expectedArtifact, hash),
    fingerprintScope: 'owned-review-fields-v1' as const, hashAlgorithm: 'sha256' as const, canonicalization: 'sorted-json-v1' as const,
  }
  return generationManifestSchema.parse({ ...body, manifestHash: artifactHash(body, hash) })
}

export function validateGenerationManifest(value: unknown, hash: ArtifactHasher): GenerationManifest {
  const manifest = generationManifestSchema.parse(value)
  const { manifestHash, ...body } = manifest
  const { contentHash: capabilityHash, ...capability } = manifest.capability
  const { contentHash: bindingHash, ...bindings } = manifest.bindings
  if (artifactHash(body, hash) !== manifestHash || artifactHash(capability, hash) !== capabilityHash
    || artifactHash(bindings, hash) !== bindingHash || artifactHash(canonicalStudioArtifact(manifest.expectedArtifact), hash) !== manifest.expectedFingerprint) {
    throw new Error('Generation manifest integrity check failed.')
  }
  return manifest
}

export const authorizedReadbackSchema = z.strictObject({
  status: z.enum(['found', 'missing', 'unknown']),
  access: z.enum(['authorized', 'denied', 'unknown']),
  targetScope: targetScopeSchema,
  artifactUrl: workflowUrl,
  observedAt: timestamp, validUntil: timestamp, source: identifier,
  completeness: z.enum(['complete', 'partial']),
  content: z.unknown().optional(),
})
export type AuthorizedReadback = z.infer<typeof authorizedReadbackSchema>

export const artifactObservationRequestSchema = z.strictObject({
  id: identifier, artifactUrl: workflowUrl, checkedAt: timestamp,
  configuration: z.enum(['configured', 'missing', 'stale']),
})
export type ArtifactObservationRequest = z.infer<typeof artifactObservationRequestSchema>

export const artifactObservationSchema = z.strictObject({
  schemaVersion: z.literal(1), id: identifier, manifestId: identifier, manifestHash: digest, processId: identifier,
  artifactUrl: workflowUrl, checkedAt: timestamp, observedAt: timestamp.nullable(), readbackSource: identifier.nullable(),
  status: z.enum(['unchanged', 'changed', 'missing', 'unknown']), reasons: z.array(reason).min(1),
  expectedFingerprint: digest, observedFingerprint: digest.nullable(),
  fingerprintScope: z.literal('owned-review-fields-v1'),
  access: z.enum(['authorized', 'denied', 'unknown']), configuration: z.enum(['configured', 'missing', 'stale']),
  modelBinding: z.literal('unverified'), tested: z.literal('unknown'), published: z.literal('unknown'), executed: z.literal('unknown'),
})
export type ArtifactObservation = z.infer<typeof artifactObservationSchema>

export function compareArtifactReadback(value: GenerationManifest, request: ArtifactObservationRequest, readback: unknown, hash: ArtifactHasher): ArtifactObservation {
  const manifest = validateGenerationManifest(value, hash)
  const checked = artifactObservationRequestSchema.parse(request)
  const parsed = authorizedReadbackSchema.safeParse(readback)
  const actual = parsed.success ? parsed.data : undefined
  const body = {
    schemaVersion: 1 as const, id: checked.id, manifestId: manifest.id, manifestHash: manifest.manifestHash, processId: manifest.process.id,
    artifactUrl: checked.artifactUrl, checkedAt: checked.checkedAt, observedAt: actual?.observedAt ?? null, readbackSource: actual?.source ?? null,
    expectedFingerprint: manifest.expectedFingerprint, observedFingerprint: null,
    fingerprintScope: manifest.fingerprintScope, access: actual?.access ?? 'unknown', configuration: checked.configuration,
    modelBinding: 'unverified' as const, tested: 'unknown' as const, published: 'unknown' as const, executed: 'unknown' as const,
  }
  const unknown = (message: string) => artifactObservationSchema.parse({ ...body, status: 'unknown', reasons: [message] })
  if (checked.configuration !== 'configured') return unknown(`Target configuration is ${checked.configuration}; native content alignment is unknown.`)
  if (!actual) return unknown('No valid authorized readback was supplied.')
  if (actual.access !== 'authorized') return unknown('Missing authorized access cannot establish that an artifact is current or missing.')
  const identity = studioWorkflowIdentity(checked.artifactUrl)!
  if (!manifest.targetScope || canonicalArtifactJson(actual.targetScope) !== canonicalArtifactJson(manifest.targetScope)
    || actual.artifactUrl !== checked.artifactUrl || identity.environmentId !== manifest.targetScope.environmentId || new URL(checked.artifactUrl).origin !== manifest.targetScope.origin) {
    return unknown('The readback does not identify the exact retained artifact and pinned target scope.')
  }
  if (Date.parse(actual.observedAt) > Date.parse(checked.checkedAt) || Date.parse(actual.validUntil) <= Date.parse(checked.checkedAt)
    || Date.parse(actual.observedAt) < Date.parse(manifest.createdAt)) return unknown('Readback evidence is stale, future-dated, or predates this generation.')
  if (actual.completeness !== 'complete' || actual.status === 'unknown') return unknown('Readback is incomplete; the remaining owned fields are unknown.')
  if (actual.status === 'missing') {
    return actual.content === undefined
      ? artifactObservationSchema.parse({ ...body, status: 'missing', reasons: ['A complete authorized read confirms the exact retained artifact is missing.'] })
      : unknown('The readback contradicts its missing-artifact status.')
  }
  let observedFingerprint: string
  try {
    const content = canonicalStudioArtifact(actual.content)
    if (manifest.expectedArtifact.agents.some(agent => agent.modelLabel && content.agents.some(observed => observed.sourceNodeId === agent.sourceNodeId && !observed.modelLabel))) {
      return unknown('The pinned agent model label is missing from the readback; model alignment is unknown.')
    }
    observedFingerprint = artifactHash(content, hash)
  }
  catch { return unknown('Readback does not contain a complete sanitized owned-artifact contract.') }
  const status = observedFingerprint === manifest.expectedFingerprint ? 'unchanged' : 'changed'
  return artifactObservationSchema.parse({
    ...body, observedFingerprint, status,
    reasons: [status === 'unchanged' ? 'The owned review fields match the pinned expected artifact at the readback time; model binding, tests, publication, and execution are not established.' : 'Native owned content differs from the expected plan; source lineage and native edits are separate observations.'],
  })
}

export const generationArtifactSchema = z.strictObject({
  jobId: identifier,
  manifest: generationManifestSchema,
  snapshot: generationSnapshotSchema,
  artifactUrl: workflowUrl.nullable(),
  observations: z.array(artifactObservationSchema),
})
export type GenerationArtifact = z.infer<typeof generationArtifactSchema>

const historyActionSchema = z.enum(['monitor', 'inspect-retained', 'verify-retained', 'review-failure', 'reconcile-creation'])
export const studioDraftHistoryEntrySchema = z.strictObject({
  job: studioDraftJobSchema,
  manifestId: identifier.nullable(),
  artifactUrl: workflowUrl.nullable(),
  observations: z.array(artifactObservationSchema),
  actions: z.array(historyActionSchema),
  cancellationSupported: z.literal(false),
})
export type StudioDraftHistoryEntry = z.infer<typeof studioDraftHistoryEntrySchema>

export function buildStudioDraftHistory(jobs: StudioDraftJob[], artifacts: GenerationArtifact[]): StudioDraftHistoryEntry[] {
  const retained = new Map<string, GenerationArtifact>()
  for (const value of artifacts) {
    const artifact = generationArtifactSchema.parse(value)
    if (retained.has(artifact.jobId)) throw new Error('A job may have only one retained generation record.')
    retained.set(artifact.jobId, artifact)
  }
  const identities = new Set<string>()
  return jobs.map(value => {
    const job = studioDraftJobSchema.parse(value)
    if (identities.has(job.id)) throw new Error('History contains duplicate job identities.')
    identities.add(job.id)
    const artifact = retained.get(job.id)
    if (artifact && (artifact.manifest.process.id !== job.processId || artifact.manifest.process.version !== job.processVersion
      || artifact.manifest.blueprint.id !== job.blueprintId || artifact.manifest.blueprint.version !== job.blueprintVersion
      || (job.workflowUrl && artifact.artifactUrl && job.workflowUrl !== artifact.artifactUrl))) throw new Error('Retained history does not match the original job.')
    const artifactUrl = artifact?.artifactUrl ?? job.workflowUrl ?? null
    if (job.reconciliation && (job.status !== 'failed' || artifactUrl)) throw new Error('A reconciliation applies only to a failed job that kept no workflow URL.')
    const actions: StudioDraftHistoryEntry['actions'] = []
    if (job.status === 'queued' || job.status === 'running') actions.push('monitor')
    if (artifactUrl) actions.push('inspect-retained')
    if (job.status === 'failed') {
      actions.push('review-failure')
      if (artifact?.artifactUrl) actions.push('verify-retained')
      else if (!artifactUrl && !job.reconciliation) actions.push('reconcile-creation')
    }
    return studioDraftHistoryEntrySchema.parse({
      job, manifestId: artifact?.manifest.id ?? null, artifactUrl, observations: artifact?.observations ?? [], actions, cancellationSupported: false,
    })
  }).sort((left, right) => Date.parse(right.job.createdAt) - Date.parse(left.job.createdAt) || left.job.id.localeCompare(right.job.id))
}

const operationSchema = z.enum(['generate-blueprint', 'create-review-draft', 'execute-process'])
const accessStateSchema = z.enum(['verified', 'unknown', 'denied', 'missing', 'stale'])
export const targetAccessCheckSchema = z.strictObject({
  state: accessStateSchema,
  permission: z.enum(['authentication', 'read-artifact', 'generate-blueprint', 'create-review-draft', 'execute-process']),
  targetScope: targetScopeSchema.nullable(),
  observedAt: timestamp.nullable(), validUntil: timestamp.nullable(), source: identifier.nullable(),
}).superRefine((check, context) => {
  if (check.state === 'verified' && (!check.targetScope || !check.observedAt || !check.validUntil || !check.source || Date.parse(check.observedAt) >= Date.parse(check.validUntil))) {
    context.addIssue({ code: 'custom', message: 'Verified access requires scoped, attributed, time-bounded evidence.' })
  }
})
export type TargetAccessCheck = z.infer<typeof targetAccessCheckSchema>

export const preflightCreditCapacitySchema = z.strictObject({
  status: z.enum(['known', 'unknown', 'exhausted']),
  available: z.number().finite().nonnegative().nullable(),
  entitled: z.number().finite().nonnegative().nullable(),
  used: z.number().finite().nonnegative().nullable(),
  payAsYouGo: z.boolean().nullable(),
  unit: z.string().min(1).max(80).nullable(),
  checkedAt: timestamp.nullable(),
  note: reason,
}).superRefine((capacity, context) => {
  if (capacity.status === 'known' && capacity.available !== null && capacity.available <= 0) {
    context.addIssue({ code: 'custom', message: 'Zero available capacity must be reported as exhausted, not known.' })
  }
  if (capacity.status === 'exhausted' && capacity.available !== null && capacity.available > 0) {
    context.addIssue({ code: 'custom', message: 'Positive available capacity cannot be reported as exhausted.' })
  }
  if (capacity.status === 'unknown' && (capacity.available !== null || capacity.entitled !== null || capacity.used !== null)) {
    context.addIssue({ code: 'custom', message: 'Unknown capacity cannot carry numeric credit amounts.' })
  }
})
export type PreflightCreditCapacity = z.infer<typeof preflightCreditCapacitySchema>

const defaultUnknownCreditCapacity: PreflightCreditCapacity = {
  status: 'unknown',
  available: null,
  entitled: null,
  used: null,
  payAsYouGo: null,
  unit: null,
  checkedAt: null,
  note: 'Environment Copilot Credit capacity has not been read from the target service; authoring, testing, and evaluating still spend credits.',
}

export const generationPreflightRequestSchema = z.strictObject({
  operation: operationSchema,
  accessValidation: z.enum(['verified', 'at-authoring']).optional(),
  processVersion: version, blueprintVersion: version,
  checkedAt: timestamp, targetScope: targetScopeSchema.nullable(),
  readiness: z.strictObject({
    configuration: z.enum(['configured', 'missing', 'stale']), workerReady: z.boolean(),
    authentication: targetAccessCheckSchema.nullable(), authorization: targetAccessCheckSchema.nullable(),
  }),
  hasUnsavedEdits: z.boolean(),
  stagedSourceIds: z.array(identifier).max(512),
  history: z.strictObject({ complete: z.boolean(), jobs: z.array(studioDraftJobSchema).max(1000) }).nullable(),
  costUncertaintyReasons: z.array(reason).max(20),
  includeDecisions: z.boolean().optional(),
  creditCapacity: preflightCreditCapacitySchema.optional(),
  environmentModels: environmentModelListSchema.optional(),
})
export type GenerationPreflightRequest = z.infer<typeof generationPreflightRequestSchema>

export const generationPreflightSchema = z.strictObject({
  schemaVersion: z.literal(1), operation: operationSchema,
  artifactType: z.enum(['blueprint-draft', 'tool-free-review-draft', 'executable-process-plan']),
  processId: identifier, processVersion: version, blueprintId: identifier, blueprintVersion: version,
  checkedAt: timestamp, targetScope: targetScopeSchema.nullable(), reviewState: z.enum(['draft', 'reviewed']),
  includedRoles: z.array(z.strictObject({
    sourceNodeId: identifier, name: z.string().min(1).max(4000),
    model: plannedAgentModelSchema.extend({ complexity: z.enum(['low', 'medium', 'high']), experimental: z.boolean(), availability: z.literal('requires-verification') }).nullable().optional(),
  })),
  includedDecisions: z.array(z.strictObject({
    sourceNodeId: identifier,
    name: z.string().min(1).max(4000),
    trueBranchLabel: z.string().min(1).max(80),
    falseBranchLabel: z.string().min(1).max(80),
  })),
  omittedControls: z.array(z.strictObject({ nodeId: identifier, reason })),
  capabilities: capabilityReportSchema,
  readiness: z.strictObject({
    configuration: z.enum(['configured', 'missing', 'stale']), workerReady: z.boolean(),
    authentication: accessStateSchema, authorization: accessStateSchema,
    artifactReadback: z.literal('not-checked'), modelBinding: z.literal('unverified'),
    tested: z.literal('unknown'), published: z.literal('unknown'), executed: z.literal('unknown'),
  }),
  accessEvidence: z.strictObject({ authentication: targetAccessCheckSchema.nullable(), authorization: targetAccessCheckSchema.nullable() }),
  blockers: z.array(z.strictObject({ code: identifier, message: reason, nextAction: identifier })),
  warnings: z.array(reason),
  creditCapacity: preflightCreditCapacitySchema,
  costUncertainty: z.strictObject({ status: z.literal('unknown'), reasons: z.array(reason).min(1) }),
  preflightToken: digest.optional(),
  accessValidation: z.enum(['at-authoring', 'verified', 'blocked']),
  requiresAccessCheck: z.boolean(),
  requiredConsent: z.array(z.strictObject({ code: z.enum(['pinned-review-scope', 'unknown-cost', 'check-access-before-creation']), message: reason })).min(2).max(3),
  canProceed: z.boolean(), confirmationRequired: z.literal(true),
})
export type GenerationPreflight = z.infer<typeof generationPreflightSchema>

function effectiveAccess(check: TargetAccessCheck | null, permission: TargetAccessCheck['permission'], target: TargetScope | null, now: string): TargetAccessCheck['state'] {
  if (!check) return 'unknown'
  if (check.state !== 'verified') return check.state
  if (!target || check.permission !== permission || canonicalArtifactJson(check.targetScope) !== canonicalArtifactJson(target)) return 'unknown'
  if (Date.parse(check.observedAt!) > Date.parse(now) || Date.parse(check.validUntil!) <= Date.parse(now)) return 'stale'
  return 'verified'
}

export function buildGenerationPreflight(process: ManagedProcess, blueprint: Blueprint, request: GenerationPreflightRequest): GenerationPreflight {
  const checked = generationPreflightRequestSchema.parse(request)
  const matchedEnvModels = checked.environmentModels && checked.targetScope
    && checked.environmentModels.environmentId.toLowerCase() === checked.targetScope.environmentId.toLowerCase()
    ? checked.environmentModels
    : undefined
  const capabilities = buildCapabilityReport(process, blueprint, defaultCapabilityManifest, {
    includeDecisions: Boolean(checked.includeDecisions),
    ...(matchedEnvModels ? { environmentModels: matchedEnvModels, asOf: checked.checkedAt } : {}),
  })
  const liveRecommendationFor = (step: Blueprint['nodes'][number]) => {
    const liveAvailability = matchedEnvModels && step.agentModel?.mode === 'selected'
      ? evaluateEnvironmentModelAvailability(step.agentModel.modelId, matchedEnvModels, { asOf: checked.checkedAt })
      : undefined
    const liveOverride = liveAvailability && (liveAvailability.status === 'available' || liveAvailability.status === 'retiring-soon')
      ? { offeredInEnvironment: true }
      : undefined
    return recommendAgentModel(blueprint, step, undefined, matchedEnvModels ? checked.checkedAt : undefined, liveOverride)
  }
  const blockers: GenerationPreflight['blockers'] = []
  const block = (code: string, message: string, nextAction: string) => blockers.push({ code, message, nextAction })
  const authentication = effectiveAccess(checked.readiness.authentication, 'authentication', checked.targetScope, checked.checkedAt)
  const authorization = effectiveAccess(checked.readiness.authorization, checked.operation, checked.targetScope, checked.checkedAt)
  const deferAccess = checked.accessValidation === 'at-authoring' && checked.operation === 'create-review-draft'
    && checked.targetScope !== null && checked.readiness.configuration === 'configured' && checked.readiness.workerReady
  const canDefer = (check: TargetAccessCheck | null, state: TargetAccessCheck['state'], permission: TargetAccessCheck['permission']) => deferAccess && state === 'unknown'
    && (!check || check.state === 'unknown' && check.permission === permission
      && (!check.targetScope || canonicalArtifactJson(check.targetScope) === canonicalArtifactJson(checked.targetScope))
      && (!check.observedAt || Date.parse(check.observedAt) <= Date.parse(checked.checkedAt))
      && (!check.validUntil || Date.parse(check.validUntil) > Date.parse(checked.checkedAt)))
  if (!checked.targetScope || checked.readiness.configuration !== 'configured') block('target-not-configured', 'A current target configuration is required; configured values are not target discovery.', 'check-target-configuration')
  if (!checked.readiness.workerReady) block('worker-unavailable', 'The operation worker is not ready.', 'check-worker')
  if (authentication !== 'verified' && !canDefer(checked.readiness.authentication, authentication, 'authentication')) block(`authentication-${authentication}`, 'Fresh authentication for this target is not verified.', 'verify-target-access')
  if (authorization !== 'verified' && !canDefer(checked.readiness.authorization, authorization, checked.operation)) block(`authorization-${authorization}`, 'Fresh authorization for this exact operation and scope is not verified.', 'request-operation-authorization')
  if (checked.hasUnsavedEdits) block('unsaved-edits', 'Save or discard local edits before pinning generation inputs.', 'resolve-unsaved-edits')
  if (checked.processVersion !== process.version || checked.blueprintVersion !== blueprint.version) block('stale-versions', 'The selected process or blueprint revision changed before preflight.', 'reload-pinned-context')
  if (checked.operation === 'create-review-draft') {
    for (const blocker of capabilities.review.blockers) block(blocker.code, blocker.message, 'review-capability-report')
    if (!checked.history?.complete) block('history-unknown', 'Retained operation history must be restored before starting another native creation.', 'restore-operation-history')
    for (const job of checked.history?.jobs ?? []) {
      if (job.processId !== process.id) continue
      if (job.status === 'running' || job.status === 'queued') block('operation-in-flight', 'A native operation is already in progress for this process; stopping monitoring does not cancel it.', 'monitor-existing-operation')
      if (job.status === 'failed') {
        // A person has checked Copilot Studio and recorded that nothing remains. A retained URL is never excused this way.
        if (job.reconciliation && !job.workflowUrl) continue
        block(job.workflowUrl ? 'retained-artifact' : 'prior-creation-uncertain', job.workflowUrl
          ? 'Inspect or verify the retained native draft before creating another artifact.'
          : 'A previous creation failed without a retained URL; absence of a URL does not prove no artifact was created. Check Copilot Studio for a draft, then record what you found in the retained history.', job.workflowUrl ? 'verify-or-inspect-retained' : 'reconcile-prior-creation')
      }
    }
  }
  if (checked.operation === 'generate-blueprint' && checked.stagedSourceIds.length === 0) block('no-staged-sources', 'Viewing retained sources does not stage them for generation.', 'stage-generation-sources')
  if (checked.operation === 'execute-process') {
    block('execution-unsupported', 'The current adapter cannot compile or execute a business process; review support is a separate capability.', 'review-capability-report')
    if (blueprint.reviewStatus !== 'reviewed') block('review-required', 'The blueprint is not reviewed; a reviewed flag alone would still not establish execution authority.', 'request-human-review')
  }
  const creditCapacity = checked.creditCapacity ?? defaultUnknownCreditCapacity
  if (checked.operation === 'create-review-draft' && creditCapacity.status === 'exhausted' && creditCapacity.payAsYouGo !== true) {
    block('capacity-exhausted', 'Environment prepaid Copilot Credit capacity is exhausted and pay-as-you-go is not enabled. Add capacity or enable pay-as-you-go before authoring.', 'check-environment-capacity')
  }
  const envModelWarnings: string[] = []
  if (checked.operation === 'create-review-draft' && checked.environmentModels) {
    if (!checked.targetScope || checked.environmentModels.environmentId.toLowerCase() !== checked.targetScope.environmentId.toLowerCase()) {
      block(
        'environment-model-list-mismatch',
        `Supplied environment model list belongs to ${checked.environmentModels.environmentId}, which does not match target environment ${checked.targetScope?.environmentId ?? 'unconfigured'}.`,
        'refresh-environment-models',
      )
    } else {
      for (const node of capabilities.nodes.filter(item => item.reviewTreatment === 'included-agent')) {
        const step = blueprint.nodes.find(entry => entry.id === node.id)!
        const recommendation = liveRecommendationFor(step)
        if (!recommendation.effectiveModel) continue
        const availability = evaluateEnvironmentModelAvailability(
          recommendation.effectiveModel.id,
          checked.environmentModels,
          { asOf: checked.checkedAt },
        )
        if (availability.status === 'unavailable') {
          block('model-unavailable-in-environment', `${node.id}: ${availability.reason}`.slice(0, 1000), 'select-offered-model')
        } else if (availability.status === 'retiring-soon') {
          envModelWarnings.push(`${node.id}: ${availability.warning}`.slice(0, 1000))
        }
      }
    }
  }
  const accessValidation = blockers.length ? 'blocked' : authentication === 'verified' && authorization === 'verified' ? 'verified' : 'at-authoring'
  const requiresAccessCheck = checked.operation === 'create-review-draft'
  const requiredConsent: GenerationPreflight['requiredConsent'] = [
    { code: 'pinned-review-scope', message: 'Confirm the exact process and blueprint versions, included roles, proposed models, and omitted controls. Model availability is checked during authoring; no unavailable model is substituted. A review draft does not authorize business execution.' },
    { code: 'unknown-cost', message: 'Confirm that exact model-version binding, Copilot Credit pricing and consumption for building, testing, evaluating and running, retries, and human review costs remain unknown.' },
    ...(requiresAccessCheck ? [{ code: 'check-access-before-creation' as const, message: 'Before New workflow, the browser must check access to the configured Copilot Studio target and an enabled New workflow control. Configuration is not verified permission; the attempt stops if access cannot be checked.' }] : []),
  ]
  return generationPreflightSchema.parse({
    schemaVersion: 1, operation: checked.operation,
    artifactType: checked.operation === 'generate-blueprint' ? 'blueprint-draft' : checked.operation === 'create-review-draft' ? 'tool-free-review-draft' : 'executable-process-plan',
    processId: process.id, processVersion: process.version, blueprintId: blueprint.id, blueprintVersion: blueprint.version,
    checkedAt: checked.checkedAt, targetScope: checked.targetScope, reviewState: blueprint.reviewStatus,
    includedRoles: checked.operation === 'create-review-draft' ? capabilities.nodes.filter(node => node.reviewTreatment === 'included-agent').map(node => {
      const recommendation = liveRecommendationFor(blueprint.nodes.find(step => step.id === node.id)!)
      const model = recommendation.effectiveModel
      return { sourceNodeId: node.id, name: node.label, model: model ? { id: model.id, label: model.label, selection: recommendation.selection.mode, catalogVersion: recommendation.catalogVersion, complexity: recommendation.complexity, experimental: model.experimental, availability: recommendation.targetAvailability } : null }
    }) : [],
    includedDecisions: checked.operation === 'create-review-draft'
      ? capabilities.nodes.filter(node => node.reviewTreatment === 'included-decision').map(node => {
          const branches = pickBinaryDecisionBranches(blueprint, node.id)
          const trueLabel = branches?.trueEdge.label?.trim() || 'Yes'
          const falseLabel = branches?.falseEdge.label?.trim() || 'Otherwise'
          return { sourceNodeId: node.id, name: node.label, trueBranchLabel: trueLabel.slice(0, 80), falseBranchLabel: falseLabel.slice(0, 80) }
        })
      : [],
    omittedControls: checked.operation === 'create-review-draft' ? capabilities.nodes.filter(node => node.reviewTreatment === 'omitted').map(node => ({ nodeId: node.id, reason: node.reason })) : [],
    capabilities,
    readiness: { configuration: checked.readiness.configuration, workerReady: checked.readiness.workerReady, authentication, authorization, artifactReadback: 'not-checked', modelBinding: 'unverified', tested: 'unknown', published: 'unknown', executed: 'unknown' },
    accessEvidence: { authentication: checked.readiness.authentication, authorization: checked.readiness.authorization },
    blockers, warnings: ['Blueprint review status is not authenticated human authority.', 'Capability evidence describes the existing adapter contract, not current target discovery.',
      ...(creditCapacity.status === 'unknown' ? ['Environment Copilot Credit capacity is unknown; authoring, testing, and evaluating still spend credits.'] : []),
      ...(creditCapacity.status === 'exhausted' && creditCapacity.payAsYouGo === true ? ['Prepaid Copilot Credit capacity is exhausted; pay-as-you-go billing may apply to authoring, testing, and evaluation.'] : []),
      ...envModelWarnings,
      ...(checked.operation === 'create-review-draft' ? capabilities.nodes.filter(node => node.reviewTreatment === 'included-agent').flatMap(node => liveRecommendationFor(blueprint.nodes.find(step => step.id === node.id)!).warnings.map(warning => `${node.id}: ${warning}`.slice(0, 1000))) : []),
      ...(accessValidation === 'at-authoring' ? ['Ready to confirm an attempt only; target access is not yet verified and business execution is unsupported.'] : [])],
    creditCapacity,
    costUncertainty: { status: 'unknown', reasons: [
      'Effective model binding and platform pricing are unverified.',
      'Copilot Credit consumption for building, testing, evaluating and running, platform overhead, retries, and human review time are not measured for this operation.',
      ...checked.costUncertaintyReasons,
    ] },
    accessValidation, requiresAccessCheck, requiredConsent,
    canProceed: blockers.length === 0, confirmationRequired: true,
  })
}