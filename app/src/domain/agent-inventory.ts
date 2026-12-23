import { z } from 'zod'
import { governanceIdSchema, governanceHashSchema, governanceTimeSchema, principalReferenceSchema, revisionReferenceSchema } from './governance.js'
import { canonicalJson, parseBoundedJson } from './process-packs.js'

export const AGENT_INVENTORY_SCHEMA_VERSION = '1.0' as const
export const AGENT_INVENTORY_LIMITS = Object.freeze({ bytes: 1_048_576, packages: 64, elements: 256, profiles: 16 })
export const AGENT365_COMPATIBILITY = Object.freeze({
  reviewedOn: '2026-09-11', source: 'documented-package-list-and-detail',
  documentedVersions: ['v1.0', 'beta'], minimumReadPermission: 'CopilotPackages.Read.All',
  permissionModes: ['delegated-work-school', 'application'], administratorRoles: ['AI Administrator', 'Global Administrator'],
  license: 'Microsoft Agent 365', cloud: 'global-only', tenantValidated: false,
  betaProductionSupported: false, adapter: 'unconfigured', fixtureCallsExternalServices: false,
})

const fixtureId = z.string().max(128).regex(/^fixture:[A-Za-z0-9][A-Za-z0-9._:-]*$/)
const version = z.string().min(1).max(64).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
const text = z.string().trim().min(1).max(1000).regex(/^[\x20-\x7e]+$/)
  .refine(value => !/[<>@\\]|(?:https?|file|javascript|data):|www\.|\b(?:bearer|password|secret|token|api.?key|private.?key)\b/i.test(value), 'Sanitized text must not contain addresses, markup or credentials.')
const tags = z.array(version).max(32).refine(values => new Set(values).size === values.length, 'Duplicate terms are not allowed.')
const sourceIds = z.array(governanceIdSchema).max(512).refine(values => new Set(values).size === values.length)
const sequence = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1)
const kind = z.enum(['declarativeAgent', 'bot', 'customAgent', 'inlineWorkflowNode', 'unknown'])
const visibility = z.enum(['granted', 'denied', 'unknown'])
const resource = z.strictObject({ id: fixtureId, accessSourceId: governanceIdSchema })
const owner = z.strictObject({ id: fixtureId, label: text, accessSourceId: governanceIdSchema, observedAt: governanceTimeSchema, provenanceId: fixtureId })
const verifiedIdentity = z.strictObject({ id: fixtureId, verifiedAt: governanceTimeSchema, evidenceId: fixtureId })
const evidence = z.strictObject({
  id: fixtureId, accessSourceId: governanceIdSchema, observedAt: governanceTimeSchema, validUntil: governanceTimeSchema,
  summary: text, confidence: z.number().min(0).max(1), assessment: z.enum(['pass', 'fail', 'unknown']),
  sourceVersion: version, capabilityVersion: version,
}).refine(value => Date.parse(value.validUntil) > Date.parse(value.observedAt), 'Evidence needs a positive validity interval.')

export const agentCapabilitySchema = z.strictObject({
  id: fixtureId, version, basis: z.enum(['verified-capability', 'self-description']),
  tasks: tags, domains: tags, inputs: tags, outputs: tags,
  tools: z.array(resource).max(32), knowledge: z.array(resource).max(32),
  quality: z.strictObject({ score: z.number().min(0).max(1), evaluatorId: fixtureId, evaluatorVersion: version, context: version }).nullable(),
  evidence,
}).refine(value => [value.tools, value.knowledge].every(resources => new Set(resources.map(entry => entry.id)).size === resources.length), 'Resource identifiers must be unique.')

export const agentReferenceSchema = z.strictObject({
  tenantId: fixtureId, source: z.literal('agent365'), entityKind: kind, packageId: fixtureId, sourceId: fixtureId,
})
export const agentVersionPinSchema = z.strictObject({
  reference: agentReferenceSchema, sourceVersion: version, packageVersion: version,
  applicationId: fixtureId.nullable(), manifestId: fixtureId.nullable(), manifestVersion: version.nullable(),
  agentIdentity: verifiedIdentity.nullable(), runtimeIdentity: verifiedIdentity.nullable(),
  snapshotId: governanceIdSchema, snapshotSequence: sequence,
})
const element = z.strictObject({
  id: fixtureId, kind, sourceVersion: version, access: visibility, accessSourceId: governanceIdSchema,
  displayName: text, description: text, lifecycle: z.enum(['active', 'blocked', 'retired', 'unknown']),
  agentIdentity: verifiedIdentity.nullable(), runtimeIdentity: verifiedIdentity.nullable(), owner: owner.nullable(),
  capabilities: z.array(agentCapabilitySchema).max(AGENT_INVENTORY_LIMITS.profiles),
}).refine(value => new Set(value.capabilities.map(capability => capability.id)).size === value.capabilities.length, 'Capability identifiers must be unique.')
const inventoryPackage = z.strictObject({
  id: fixtureId, version, applicationId: fixtureId.nullable(), manifestId: fixtureId.nullable(), manifestVersion: version.nullable(),
  displayName: text, publisher: text, supportedHosts: tags,
  blocked: z.boolean().nullable(), deployment: z.enum(['deployed', 'not-deployed', 'unknown']),
  access: visibility, accessSourceId: governanceIdSchema, elements: z.array(element).max(64),
}).refine(value => new Set(value.elements.map(entry => `${entry.kind}:${entry.id}`)).size === value.elements.length, 'Element identities must be unique within a package.')

export const agentInventoryFixtureSchema = z.strictObject({
  schemaVersion: z.literal(AGENT_INVENTORY_SCHEMA_VERSION), id: governanceIdSchema, sequence,
  workspaceId: governanceIdSchema, tenantId: fixtureId, accessSourceId: governanceIdSchema,
  observedAt: governanceTimeSchema, validUntil: governanceTimeSchema,
  provenance: z.strictObject({ kind: z.enum(['sanitized-fixture', 'owner-supplied-sanitized']), referenceId: fixtureId, contentHash: governanceHashSchema }),
  retrieval: z.strictObject({ status: z.enum(['complete', 'partial', 'denied', 'failed']), pagesRead: z.number().int().min(0).max(1000), totalPages: z.number().int().positive().max(1000).nullable() }),
  packages: z.array(inventoryPackage).max(AGENT_INVENTORY_LIMITS.packages),
}).superRefine((value, context) => {
  const problem = (message: string) => context.addIssue({ code: 'custom', message })
  if (Date.parse(value.validUntil) <= Date.parse(value.observedAt)) problem('Inventory needs a positive validity interval.')
  if (new Set(value.packages.map(entry => entry.id)).size !== value.packages.length) problem('Package identifiers must be unique.')
  if (value.packages.reduce((total, entry) => total + entry.elements.length, 0) > AGENT_INVENTORY_LIMITS.elements) problem('Inventory element limit exceeded.')
  if (['denied', 'failed'].includes(value.retrieval.status) && (value.packages.length || value.retrieval.pagesRead !== 0)) problem('Denied or failed retrieval must not contain inventory data.')
  if (value.retrieval.status === 'complete' && (!value.retrieval.totalPages || value.retrieval.pagesRead !== value.retrieval.totalPages)) problem('Complete inventory requires every page.')
  if (value.retrieval.status === 'partial' && (!value.retrieval.pagesRead || value.retrieval.totalPages !== null && value.retrieval.pagesRead >= value.retrieval.totalPages)) problem('Partial inventory must have missing or unknown pages.')
  for (const item of value.packages.flatMap(entry => entry.elements)) {
    if ([item.agentIdentity?.verifiedAt, item.runtimeIdentity?.verifiedAt, item.owner?.observedAt, ...item.capabilities.map(capability => capability.evidence.observedAt)]
      .some(at => at !== undefined && Date.parse(at) > Date.parse(value.observedAt))) problem('Evidence cannot postdate its inventory observation.')
  }
})

export const agentInventoryAccessContextSchema = z.strictObject({
  workspaceId: governanceIdSchema, processId: governanceIdSchema, principal: principalReferenceSchema, sourceIds,
})
export const agentProcessTargetSchema = z.strictObject({
  processId: governanceIdSchema, processVersion: sequence, blueprint: revisionReferenceSchema, stepId: governanceIdSchema.nullable(),
})
export type AgentReference = z.infer<typeof agentReferenceSchema>
export type AgentVersionPin = z.infer<typeof agentVersionPinSchema>
export type AgentCapability = z.infer<typeof agentCapabilitySchema>
export type AgentInventoryFixture = z.infer<typeof agentInventoryFixtureSchema>
export type AgentInventoryAccessContext = z.infer<typeof agentInventoryAccessContextSchema>
export type AgentProcessTarget = z.infer<typeof agentProcessTargetSchema>
export type InventoryState = AgentInventoryFixture['retrieval']['status'] | 'stale' | 'unconfigured'
export interface VisibleInventoryAgent {
  pin: AgentVersionPin
  name: string
  description: string
  publisher: string
  supportedHosts: string[]
  lifecycle: 'active' | 'blocked' | 'retired' | 'unknown'
  deployment: 'deployed' | 'not-deployed' | 'unknown'
  owner: z.infer<typeof owner> | null
  capabilities: AgentCapability[]
  inventoryState: InventoryState
  observedAt: string
  validUntil: string
  provenance: AgentInventoryFixture['provenance']
  requiredSourceIds: string[]
  callability: 'unverified'
}
export interface InventoryObservation {
  snapshotId: string
  tenantId: string
  accessSourceId: string
  sequence: number
  state: InventoryState
  completeness: AgentInventoryFixture['retrieval']['status']
  observedAt: string
  validUntil: string
}
export interface AgentInventoryView {
  workspaceId: string
  state: InventoryState | 'available'
  observations: InventoryObservation[]
  agents: VisibleInventoryAgent[]
  callability: 'unverified'
}

export function validateAgentInventoryFixture(input: unknown): AgentInventoryFixture {
  let serialized: string
  try { serialized = typeof input === 'string' ? input : canonicalJson(input) } catch { throw new Error('INVALID_FIXTURE') }
  if (!serialized || new TextEncoder().encode(serialized).length > AGENT_INVENTORY_LIMITS.bytes) throw new Error('INVALID_FIXTURE')
  let parsed: unknown
  try { parsed = parseBoundedJson(serialized) } catch { throw new Error('INVALID_FIXTURE') }
  const result = agentInventoryFixtureSchema.safeParse(parsed)
  if (!result.success) throw new Error('INVALID_FIXTURE')
  return result.data
}

export function agentReferenceKey(reference: AgentReference): string {
  const parsed = agentReferenceSchema.parse(reference)
  return JSON.stringify([parsed.tenantId, parsed.source, parsed.entityKind, parsed.packageId, parsed.sourceId])
}

export function sameAgentVersion(left: AgentVersionPin, right: AgentVersionPin): boolean {
  return JSON.stringify(agentVersionPinSchema.parse(left)) === JSON.stringify(agentVersionPinSchema.parse(right))
}

const uniqueFixtureIds = z.array(fixtureId).max(32).refine(values => new Set(values).size === values.length)
export const agentReuseRequirementsSchema = z.strictObject({
  tasks: tags.min(1), domains: tags.min(1), inputs: tags.min(1), outputs: tags.min(1),
  tools: uniqueFixtureIds, knowledge: uniqueFixtureIds, supportedHost: version,
  quality: z.strictObject({ minimumScore: z.number().min(0).max(1), evaluatorId: fixtureId, evaluatorVersion: version, context: version }),
  minimumEvidenceConfidence: z.number().min(0).max(1), maximumEvidenceAgeMs: z.number().int().positive().max(30 * 86_400_000),
})
export const agentCapabilityPinSchema = z.strictObject({ id: fixtureId, version, evidenceId: fixtureId })
const existingSelection = z.strictObject({ kind: z.literal('existing-agent'), agent: agentVersionPinSchema, capability: agentCapabilityPinSchema })
export const agentSelectionSchema = z.discriminatedUnion('kind', [
  existingSelection,
  z.strictObject({ kind: z.literal('human') }),
  z.strictObject({ kind: z.literal('deterministic') }),
  z.strictObject({ kind: z.literal('inline') }),
  z.strictObject({ kind: z.literal('new-agent-proposal') }),
])
export const agentParticipationSchema = z.strictObject({
  schemaVersion: z.literal(AGENT_INVENTORY_SCHEMA_VERSION), id: governanceIdSchema, version: sequence,
  workspaceId: governanceIdSchema, target: agentProcessTargetSchema, selection: agentSelectionSchema,
  requirements: agentReuseRequirementsSchema, businessRole: text, responsibility: text, purpose: text,
  effectiveFrom: governanceTimeSchema, effectiveUntil: governanceTimeSchema,
  humanOwner: principalReferenceSchema.refine(principal => principal.kind === 'human'), externalOwner: owner.nullable(),
  requiredSourceIds: sourceIds, inventorySourceId: governanceIdSchema.nullable(),
  workflowReferences: z.array(z.strictObject({ id: governanceIdSchema, version })).max(64),
  createdAt: governanceTimeSchema, reviewState: z.literal('proposed'), nativeBinding: z.literal('unverified'), observedParticipation: z.literal(false),
}).refine(value => Date.parse(value.effectiveUntil) > Date.parse(value.effectiveFrom))
export type AgentReuseRequirements = z.infer<typeof agentReuseRequirementsSchema>
export type AgentSelection = z.infer<typeof agentSelectionSchema>
export type AgentParticipation = z.infer<typeof agentParticipationSchema>
export type AgentCandidateState = 'eligible-proposal' | 'needs-validation' | 'blocked' | 'incompatible'
export interface AgentReuseCandidate {
  agent: VisibleInventoryAgent
  state: AgentCandidateState
  score: number
  matchBasis: 'verified-capability' | 'self-description' | 'none'
  capability: z.infer<typeof agentCapabilityPinSchema> | null
  evidence: AgentCapability['evidence'] | null
  evidenceConfidence: number | null
  matches: string[]
  gaps: string[]
  canPropose: boolean
  bindingAllowed: false
  callability: 'unverified'
}
export interface AgentReuseAlternative {
  kind: AgentSelection['kind']
  benefits: string[]
  tradeoffs: string[]
  automaticAction: false
}
export interface AgentReuseResult {
  status: 'eligible-proposals' | 'needs-validation' | 'no-eligible-match'
  inventory: Omit<AgentInventoryView, 'agents'>
  candidates: AgentReuseCandidate[]
  alternatives: AgentReuseAlternative[]
  bindingAllowed: false
}

export function compareAgentReuseAlternatives(): AgentReuseAlternative[] {
  return [
    { kind: 'existing-agent', benefits: ['Reuse a maintained capability across processes.', 'Retain ownership and evidence lineage.'], tradeoffs: ['Shared changes affect multiple processes.', 'Fresh access, capability checks and native readback are required before any binding.'], automaticAction: false },
    { kind: 'deterministic', benefits: ['Repeatable rules and inspectable outputs.'], tradeoffs: ['Requires explicit rules and supported deterministic semantics.', 'Does not handle unspecified judgment.'], automaticAction: false },
    { kind: 'human', benefits: ['Accountable judgment and exception handling.'], tradeoffs: ['Requires human capacity and review time.', 'No automatic agent participation is created.'], automaticAction: false },
    { kind: 'inline', benefits: ['Workflow-local instructions and lifecycle.'], tradeoffs: ['Not a registered persistent agent.', 'Separate configuration, validation and lifecycle work are required.'], automaticAction: false },
    { kind: 'new-agent-proposal', benefits: ['Can address an evidenced capability gap.'], tradeoffs: ['New ownership, maintenance and evaluation costs.', 'A proposal does not create, clone or register an agent.'], automaticAction: false },
  ]
}

function evaluateCapability(capability: AgentCapability, agent: VisibleInventoryAgent, requirement: AgentReuseRequirements, now: number) {
  const matches: string[] = []
  const gaps: string[] = []
  for (const dimension of ['tasks', 'domains', 'inputs', 'outputs'] as const) {
    if (requirement[dimension].every(term => capability[dimension].includes(term))) matches.push(dimension)
    else gaps.push(`${dimension}-mismatch`)
  }
  for (const dimension of ['tools', 'knowledge'] as const) {
    if (requirement[dimension].every(id => capability[dimension].some(resource => resource.id === id))) matches.push(dimension)
    else gaps.push(`${dimension}-mismatch`)
  }
  const quality = capability.quality
  if (!quality || quality.evaluatorId !== requirement.quality.evaluatorId || quality.evaluatorVersion !== requirement.quality.evaluatorVersion || quality.context !== requirement.quality.context) gaps.push('quality-not-comparable')
  else if (quality.score < requirement.quality.minimumScore) gaps.push('quality-below-threshold')
  else matches.push('quality')
  const proof = capability.evidence
  if (proof.sourceVersion !== agent.pin.sourceVersion || proof.capabilityVersion !== capability.version) gaps.push('evidence-version-mismatch')
  if (now < Date.parse(proof.observedAt) || now >= Date.parse(proof.validUntil) || now - Date.parse(proof.observedAt) > requirement.maximumEvidenceAgeMs) gaps.push('stale-evidence')
  if (proof.confidence < requirement.minimumEvidenceConfidence) gaps.push('insufficient-evidence-confidence')
  if (capability.basis !== 'verified-capability') gaps.push('self-description-only')
  if (proof.assessment !== 'pass') gaps.push(proof.assessment === 'fail' ? 'failed-evidence' : 'unknown-evidence')
  const trusted = capability.basis === 'verified-capability' && !gaps.some(gap => ['evidence-version-mismatch', 'stale-evidence', 'self-description-only', 'unknown-evidence'].includes(gap))
  return { capability, matches, gaps, score: trusted ? Math.floor(matches.length / 7 * 100) : 0, trusted }
}

export function buildAgentReuseIndex(fixtures: readonly AgentInventoryFixture[], access: AgentInventoryAccessContext, at: string): ReadonlyMap<string, VisibleInventoryAgent> {
  const view = projectAgentInventory(fixtures, access, at)
  const index = new Map<string, VisibleInventoryAgent>()
  const conflicts = new Set<string>()
  for (const agent of view.agents) {
    const key = agentReferenceKey(agent.pin.reference)
    if (index.has(key)) conflicts.add(key)
    else index.set(key, agent)
  }
  for (const key of conflicts) index.delete(key)
  return index
}

export function recommendAgentReuse(fixtures: readonly AgentInventoryFixture[], access: AgentInventoryAccessContext, input: AgentReuseRequirements, at: string): AgentReuseResult {
  const requirement = agentReuseRequirementsSchema.parse(input)
  const now = Date.parse(governanceTimeSchema.parse(at))
  const { agents: _agents, ...inventory } = projectAgentInventory(fixtures, access, at)
  const candidates: AgentReuseCandidate[] = [...buildAgentReuseIndex(fixtures, access, at).values()].map(agent => {
    const profiles = agent.capabilities.map(capability => evaluateCapability(capability, agent, requirement, now))
      .sort((left, right) => Number(left.gaps.length !== 0) - Number(right.gaps.length !== 0) || Number(right.trusted) - Number(left.trusted) || right.score - left.score || left.capability.id.localeCompare(right.capability.id))
    const best = profiles[0]
    const gaps = [...(best?.gaps ?? ['no-permitted-capability-evidence'])]
    if (!['declarativeAgent', 'bot', 'customAgent'].includes(agent.pin.reference.entityKind)) gaps.push('not-a-persistent-agent')
    if (!agent.supportedHosts.includes(requirement.supportedHost)) gaps.push('unsupported-host')
    if (agent.inventoryState !== 'complete') gaps.push(`inventory-${agent.inventoryState}`)
    if (agent.lifecycle === 'unknown' || agent.deployment !== 'deployed') gaps.push('availability-needs-validation')
    let state: AgentCandidateState = gaps.length ? 'needs-validation' : 'eligible-proposal'
    if (gaps.some(gap => ['not-a-persistent-agent', 'unsupported-host'].includes(gap))
      || best?.trusted && gaps.some(gap => gap.endsWith('-mismatch') && gap !== 'evidence-version-mismatch' || ['quality-below-threshold', 'failed-evidence'].includes(gap))) state = 'incompatible'
    if (agent.lifecycle === 'blocked' || agent.lifecycle === 'retired') { state = 'blocked'; gaps.push(agent.lifecycle) }
    const capability = best?.capability
    return {
      agent, state, score: state === 'blocked' || state === 'incompatible' ? 0 : best?.score ?? 0,
      matchBasis: capability?.basis ?? 'none', capability: capability ? { id: capability.id, version: capability.version, evidenceId: capability.evidence.id } : null,
      evidence: capability?.evidence ?? null, evidenceConfidence: best?.trusted ? capability?.evidence.confidence ?? null : null,
      matches: best?.matches ?? [], gaps, canPropose: state === 'eligible-proposal', bindingAllowed: false, callability: 'unverified',
    }
  })
  const priority: Record<AgentCandidateState, number> = { 'eligible-proposal': 0, 'needs-validation': 1, incompatible: 2, blocked: 3 }
  candidates.sort((left, right) => priority[left.state] - priority[right.state] || right.score - left.score || agentReferenceKey(left.agent.pin.reference).localeCompare(agentReferenceKey(right.agent.pin.reference)))
  return { status: candidates.some(candidate => candidate.canPropose) ? 'eligible-proposals'
    : candidates.some(candidate => candidate.state === 'needs-validation') || ['partial', 'stale', 'denied', 'failed'].includes(inventory.state) ? 'needs-validation' : 'no-eligible-match', inventory, candidates, alternatives: compareAgentReuseAlternatives(), bindingAllowed: false }
}

export type AgentImpactState = 'unchanged' | 'metadata-changed' | 'blocked' | 'retired' | 'stale' | 'unknown' | 'not-observed' | 'no-agent-mapping'
export function assessAgentParticipation(mapping: AgentParticipation, inventory: AgentInventoryView): { state: AgentImpactState; needsReview: boolean; bindingAllowed: false } {
  if (mapping.selection.kind !== 'existing-agent') return { state: 'no-agent-mapping', needsReview: false, bindingAllowed: false }
  const pin = mapping.selection.agent
  const observations = inventory.observations.filter(observation => observation.tenantId === pin.reference.tenantId && observation.accessSourceId === mapping.inventorySourceId)
  const current = inventory.agents.filter(agent => agentReferenceKey(agent.pin.reference) === agentReferenceKey(pin.reference))
  let state: AgentImpactState
  if (observations.length !== 1 || current.length > 1 || observations[0].state === 'denied' || observations[0].state === 'failed' || observations[0].state === 'partial') state = 'unknown'
  else if (observations[0].state === 'stale') state = 'stale'
  else if (!current.length) state = 'not-observed'
  else if (current[0].lifecycle === 'blocked' || current[0].lifecycle === 'retired') state = current[0].lifecycle
  else if (current[0].lifecycle === 'unknown') state = 'unknown'
  else state = sameAgentVersion(current[0].pin, pin) ? 'unchanged' : 'metadata-changed'
  return { state, needsReview: state !== 'unchanged', bindingAllowed: false }
}

export function projectAgentInventory(fixtures: readonly AgentInventoryFixture[], input: AgentInventoryAccessContext, at: string): AgentInventoryView {
  const access = agentInventoryAccessContextSchema.parse(input)
  const now = Date.parse(governanceTimeSchema.parse(at))
  const sources = new Set(access.sourceIds)
  const latest = new Map<string, AgentInventoryFixture>()
  for (const fixture of fixtures) {
    if (fixture.workspaceId !== access.workspaceId || !sources.has(fixture.accessSourceId)) continue
    const key = JSON.stringify([fixture.tenantId, fixture.accessSourceId])
    const previous = latest.get(key)
    if (!previous || fixture.sequence > previous.sequence) latest.set(key, fixture)
  }
  const agents: VisibleInventoryAgent[] = []
  const observations: InventoryObservation[] = []
  for (const fixture of latest.values()) {
    const state: InventoryState = ['denied', 'failed'].includes(fixture.retrieval.status) ? fixture.retrieval.status
      : now < Date.parse(fixture.observedAt) || now >= Date.parse(fixture.validUntil) ? 'stale' : fixture.retrieval.status
    observations.push({ snapshotId: fixture.id, tenantId: fixture.tenantId, accessSourceId: fixture.accessSourceId, sequence: fixture.sequence, state, completeness: fixture.retrieval.status, observedAt: fixture.observedAt, validUntil: fixture.validUntil })
    if (state === 'denied' || state === 'failed') continue
    for (const item of fixture.packages) {
      if (item.access !== 'granted' || !sources.has(item.accessSourceId)) continue
      for (const record of item.elements) {
        if (record.access !== 'granted' || !sources.has(record.accessSourceId)) continue
        const capabilities = record.capabilities.filter(capability => sources.has(capability.evidence.accessSourceId)
          && [...capability.tools, ...capability.knowledge].every(resource => sources.has(resource.accessSourceId)))
        agents.push({
          pin: {
            reference: { tenantId: fixture.tenantId, source: 'agent365', entityKind: record.kind, packageId: item.id, sourceId: record.id },
            sourceVersion: record.sourceVersion, packageVersion: item.version, applicationId: item.applicationId, manifestId: item.manifestId, manifestVersion: item.manifestVersion,
            agentIdentity: record.agentIdentity, runtimeIdentity: record.runtimeIdentity, snapshotId: fixture.id, snapshotSequence: fixture.sequence,
          },
          name: record.displayName, description: record.description, publisher: item.publisher, supportedHosts: item.supportedHosts,
          lifecycle: item.blocked === true ? 'blocked' : item.blocked === null ? 'unknown' : record.lifecycle, deployment: item.deployment,
          owner: record.owner && sources.has(record.owner.accessSourceId) ? record.owner : null,
          capabilities, inventoryState: state, observedAt: fixture.observedAt, validUntil: fixture.validUntil, provenance: fixture.provenance,
          requiredSourceIds: [...new Set([fixture.accessSourceId, item.accessSourceId, record.accessSourceId])], callability: 'unverified',
        })
      }
    }
  }
  const states = observations.map(observation => observation.state)
  const state: AgentInventoryView['state'] = !states.length ? 'unconfigured' : states.every(value => value === 'complete') ? 'available'
    : states.includes('denied') ? 'denied' : states.includes('failed') ? 'failed' : states.includes('stale') ? 'stale' : 'partial'
  return structuredClone({ workspaceId: access.workspaceId, state, observations, agents, callability: 'unverified' })
}

export function createSampleAgentInventoryFixture(workspaceId = 'workspace', observedAt = '2026-09-11T12:00:00.000Z'): AgentInventoryFixture {
  const validUntil = new Date(Date.parse(observedAt) + 86_400_000).toISOString()
  return validateAgentInventoryFixture({
    schemaVersion: AGENT_INVENTORY_SCHEMA_VERSION, id: 'inventory-sample-1', sequence: 1, workspaceId, tenantId: 'fixture:tenant-alpha', accessSourceId: 'fixture:inventory-source',
    observedAt, validUntil, provenance: { kind: 'sanitized-fixture', referenceId: 'fixture:captured-example', contentHash: 'a'.repeat(64) },
    retrieval: { status: 'complete', pagesRead: 1, totalPages: 1 },
    packages: [{
      id: 'fixture:package-one', version: '1.0', applicationId: 'fixture:application-one', manifestId: 'fixture:manifest-one', manifestVersion: '2.0',
      displayName: 'Synthetic review package', publisher: 'Synthetic publisher', supportedHosts: ['copilot-studio'], blocked: false, deployment: 'deployed', access: 'granted', accessSourceId: 'fixture:package-access',
      elements: ['one', 'two'].map(suffix => ({
        id: `fixture:agent-${suffix}`, kind: 'declarativeAgent', sourceVersion: '1.0', access: 'granted', accessSourceId: `fixture:agent-access-${suffix}`,
        displayName: 'Synthetic review agent', description: 'Untrusted inventory description for a synthetic review assistant.', lifecycle: 'active',
        agentIdentity: { id: `fixture:identity-${suffix}`, verifiedAt: observedAt, evidenceId: `fixture:identity-proof-${suffix}` },
        runtimeIdentity: { id: `fixture:runtime-${suffix}`, verifiedAt: observedAt, evidenceId: `fixture:runtime-proof-${suffix}` },
        owner: { id: 'fixture:owner', label: 'Synthetic process team', accessSourceId: 'fixture:owner-access', observedAt, provenanceId: 'fixture:owner-proof' },
        capabilities: [{
          id: `fixture:capability-${suffix}`, version: '1', basis: suffix === 'one' ? 'verified-capability' : 'self-description',
          tasks: ['review'], domains: ['operations'], inputs: ['case-v1'], outputs: ['brief-v1'],
          tools: [{ id: 'fixture:read-tool', accessSourceId: 'fixture:tool-access' }], knowledge: [{ id: 'fixture:policy', accessSourceId: 'fixture:knowledge-access' }],
          quality: { score: 0.95, evaluatorId: 'fixture:quality-evaluator', evaluatorVersion: '1', context: 'review-operations-v1' },
          evidence: { id: `fixture:evidence-${suffix}`, accessSourceId: 'fixture:evidence-access', observedAt, validUntil, summary: 'Synthetic fixture evidence only.', confidence: 0.9, assessment: 'pass', sourceVersion: '1.0', capabilityVersion: '1' },
        }],
      })),
    }],
  })
}

export function sampleAgentInventorySourceIds(): string[] {
  return ['fixture:inventory-source', 'fixture:package-access', 'fixture:agent-access-one', 'fixture:agent-access-two', 'fixture:owner-access', 'fixture:evidence-access', 'fixture:tool-access', 'fixture:knowledge-access']
}

export function createSampleAgentReuseRequirements(): AgentReuseRequirements {
  return {
    tasks: ['review'], domains: ['operations'], inputs: ['case-v1'], outputs: ['brief-v1'], tools: ['fixture:read-tool'], knowledge: ['fixture:policy'], supportedHost: 'copilot-studio',
    quality: { minimumScore: 0.9, evaluatorId: 'fixture:quality-evaluator', evaluatorVersion: '1', context: 'review-operations-v1' },
    minimumEvidenceConfidence: 0.8, maximumEvidenceAgeMs: 86_400_000,
  }
}