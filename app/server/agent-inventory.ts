import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import {
  AGENT_INVENTORY_SCHEMA_VERSION, agentCapabilityPinSchema, agentInventoryAccessContextSchema, agentParticipationSchema,
  agentProcessTargetSchema, agentReferenceKey, agentReferenceSchema, agentReuseRequirementsSchema, agentSelectionSchema,
  assessAgentParticipation, projectAgentInventory, recommendAgentReuse, sameAgentVersion, validateAgentInventoryFixture,
  type AgentInventoryAccessContext, type AgentInventoryFixture, type AgentInventoryView, type AgentParticipation,
  type AgentProcessTarget, type AgentReuseCandidate,
} from '../src/domain/agent-inventory.js'
import {
  governedBlueprintSchema, governanceIdSchema, governanceTimeSchema, principalReferenceSchema, principalSchema, revisionReferenceSchema,
  type GovernanceRole, type Principal,
} from '../src/domain/governance.js'
import { governanceHash } from './governance.js'

const scope = { workspaceId: governanceIdSchema, processId: governanceIdSchema }
const nonnegativeVersion = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 2)
const scopeSchema = z.strictObject(scope)
export const importAgentInventorySchema = z.strictObject({ ...scope, idempotencyKey: governanceIdSchema, expectedSequence: nonnegativeVersion, fixture: z.unknown() })
export const shortlistAgentsSchema = z.strictObject({ ...scope, target: agentProcessTargetSchema, requirements: agentReuseRequirementsSchema, limit: z.number().int().min(1).max(50).default(20) })
export const proposeAgentMappingSchema = z.strictObject({
  ...scope, idempotencyKey: governanceIdSchema, mappingId: governanceIdSchema, expectedVersion: nonnegativeVersion,
  target: agentProcessTargetSchema, requirements: agentReuseRequirementsSchema, selection: agentSelectionSchema,
  businessRole: agentParticipationSchema.shape.businessRole, responsibility: agentParticipationSchema.shape.responsibility,
  purpose: agentParticipationSchema.shape.purpose, effectiveFrom: governanceTimeSchema, effectiveUntil: governanceTimeSchema,
})
const historySchema = scopeSchema.extend({ mappingId: governanceIdSchema })
const reverseSchema = z.strictObject({ workspaceId: governanceIdSchema, reference: agentReferenceSchema })
const processSchema = z.strictObject({
  ...scope, processVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1),
  revision: revisionReferenceSchema, blueprint: governedBlueprintSchema, workflowReferences: agentParticipationSchema.shape.workflowReferences,
})
export type AgentInventoryProcess = z.infer<typeof processSchema>
export type ImportAgentInventoryRequest = z.input<typeof importAgentInventorySchema>
export type ShortlistAgentsRequest = z.input<typeof shortlistAgentsSchema>
export type ProposeAgentMappingRequest = z.input<typeof proposeAgentMappingSchema>
export interface AgentParticipationView {
  participation: AgentParticipation
  impact: ReturnType<typeof assessAgentParticipation>
  effectiveState: 'scheduled' | 'active' | 'ended'
}

export class AgentInventoryError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string) {
    super(`Agent inventory operation denied: ${code}.`)
    this.name = 'AgentInventoryError'
    this.code = code
    this.status = code === 'AUTHENTICATION_REQUIRED' ? 401
      : ['FORBIDDEN', 'SOURCE_ACCESS_DENIED', 'HUMAN_REQUIRED'].includes(code) ? 403
        : ['REPLAY_DENIED', 'IDEMPOTENCY_CONFLICT', 'INVENTORY_CONFLICT', 'MAPPING_CONFLICT', 'STALE_AGENT', 'STALE_REVISION'].includes(code) ? 409
          : code === 'REGISTRY_UNCONFIGURED' ? 503 : 422
  }
}

export interface AgentInventoryRepository {
  transaction<Result>(operation: () => Result): Result
  latestSnapshot(workspaceId: string, tenantId: string): AgentInventoryFixture | undefined
  snapshots(workspaceId: string, accessSourceIds: readonly string[]): AgentInventoryFixture[]
  insertSnapshot(fixture: AgentInventoryFixture): void
  mapping(workspaceId: string, mappingId: string): AgentParticipation | undefined
  mappings(workspaceId: string, processId: string, history?: boolean): AgentParticipation[]
  insertMapping(mapping: AgentParticipation): void
  receipt(workspaceId: string, id: string): string | undefined
  insertReceipt(workspaceId: string, id: string, requestHash: string): void
}

export class SqliteAgentInventoryRepository implements AgentInventoryRepository {
  private readonly database: DatabaseSync

  constructor(database: DatabaseSync) {
    this.database = database
    database.exec(`
      CREATE TABLE IF NOT EXISTS agent_inventory_snapshots (
        workspace_id TEXT NOT NULL, tenant_id TEXT NOT NULL, access_source_id TEXT NOT NULL,
        id TEXT NOT NULL, sequence INTEGER NOT NULL, record TEXT NOT NULL CHECK (json_valid(record)),
        PRIMARY KEY (workspace_id, id), UNIQUE (workspace_id, tenant_id, sequence)
      );
      CREATE INDEX IF NOT EXISTS agent_inventory_scope ON agent_inventory_snapshots (workspace_id, access_source_id, tenant_id, sequence);
      CREATE TABLE IF NOT EXISTS agent_inventory_participations (
        workspace_id TEXT NOT NULL, process_id TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record)), PRIMARY KEY (workspace_id, id, version)
      );
      CREATE INDEX IF NOT EXISTS agent_inventory_process ON agent_inventory_participations (workspace_id, process_id, id, version);
      CREATE TABLE IF NOT EXISTS agent_inventory_receipts (
        workspace_id TEXT NOT NULL, id TEXT NOT NULL, request_hash TEXT NOT NULL, PRIMARY KEY (workspace_id, id)
      );
    `)
    for (const table of ['agent_inventory_snapshots', 'agent_inventory_participations', 'agent_inventory_receipts']) {
      database.exec(`
        CREATE TRIGGER IF NOT EXISTS ${table}_immutable_update BEFORE UPDATE ON ${table}
        BEGIN SELECT RAISE(ABORT, 'Agent inventory history is immutable'); END;
        CREATE TRIGGER IF NOT EXISTS ${table}_immutable_delete BEFORE DELETE ON ${table}
        BEGIN SELECT RAISE(ABORT, 'Agent inventory history is immutable'); END;
        CREATE TRIGGER IF NOT EXISTS ${table}_immutable_replace BEFORE INSERT ON ${table}
        WHEN EXISTS (SELECT 1 FROM ${table} WHERE workspace_id = NEW.workspace_id AND id = NEW.id ${table === 'agent_inventory_participations' ? 'AND version = NEW.version' : ''})
        BEGIN SELECT RAISE(ABORT, 'Agent inventory history is immutable'); END;
      `)
    }
  }

  transaction<Result>(operation: () => Result): Result {
    this.database.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      if (result instanceof Promise) throw new AgentInventoryError('SYNCHRONOUS_TRANSACTION_REQUIRED')
      this.database.exec('COMMIT')
      return result
    } catch (error) {
      this.database.exec('ROLLBACK')
      throw error
    }
  }

  private snapshotRow(row: Record<string, unknown>): AgentInventoryFixture {
    const parsed = validateAgentInventoryFixture(row.record)
    if (parsed.workspaceId !== row.workspace_id || parsed.tenantId !== row.tenant_id || parsed.accessSourceId !== row.access_source_id || parsed.id !== row.id || parsed.sequence !== row.sequence) throw new AgentInventoryError('CORRUPT_REPOSITORY')
    return parsed
  }

  latestSnapshot(workspaceId: string, tenantId: string): AgentInventoryFixture | undefined {
    const row = this.database.prepare('SELECT * FROM agent_inventory_snapshots WHERE workspace_id = ? AND tenant_id = ? ORDER BY sequence DESC LIMIT 1').get(workspaceId, tenantId)
    return row ? this.snapshotRow(row) : undefined
  }

  snapshots(workspaceId: string, accessSourceIds: readonly string[]): AgentInventoryFixture[] {
    if (!accessSourceIds.length) return []
    if (accessSourceIds.length > 512) throw new AgentInventoryError('INVALID_REQUEST')
    const parameters = accessSourceIds.map(() => '?').join(',')
    return this.database.prepare(`SELECT current.* FROM agent_inventory_snapshots current
      WHERE current.workspace_id = ? AND current.access_source_id IN (${parameters})
      AND current.sequence = (SELECT MAX(latest.sequence) FROM agent_inventory_snapshots latest
        WHERE latest.workspace_id = current.workspace_id AND latest.tenant_id = current.tenant_id)
      ORDER BY current.tenant_id`).all(workspaceId, ...accessSourceIds).map(row => this.snapshotRow(row))
  }

  insertSnapshot(input: AgentInventoryFixture): void {
    const fixture = validateAgentInventoryFixture(input)
    if (this.database.prepare('SELECT 1 FROM agent_inventory_snapshots WHERE workspace_id = ? AND id = ?').get(fixture.workspaceId, fixture.id)) throw new AgentInventoryError('INVENTORY_CONFLICT')
    this.database.prepare('INSERT INTO agent_inventory_snapshots (workspace_id, tenant_id, access_source_id, id, sequence, record) VALUES (?, ?, ?, ?, ?, ?)')
      .run(fixture.workspaceId, fixture.tenantId, fixture.accessSourceId, fixture.id, fixture.sequence, JSON.stringify(fixture))
  }

  private mappingRow(row: Record<string, unknown>): AgentParticipation {
    const parsed = agentParticipationSchema.parse(JSON.parse(row.record as string))
    if (parsed.workspaceId !== row.workspace_id || parsed.target.processId !== row.process_id || parsed.id !== row.id || parsed.version !== row.version) throw new AgentInventoryError('CORRUPT_REPOSITORY')
    return parsed
  }

  mapping(workspaceId: string, mappingId: string): AgentParticipation | undefined {
    const row = this.database.prepare('SELECT * FROM agent_inventory_participations WHERE workspace_id = ? AND id = ? ORDER BY version DESC LIMIT 1').get(workspaceId, mappingId)
    return row ? this.mappingRow(row) : undefined
  }

  mappings(workspaceId: string, processId: string, history = false): AgentParticipation[] {
    return this.database.prepare(`SELECT current.* FROM agent_inventory_participations current
      WHERE current.workspace_id = ? AND current.process_id = ?
      ${history ? '' : 'AND current.version = (SELECT MAX(latest.version) FROM agent_inventory_participations latest WHERE latest.workspace_id = current.workspace_id AND latest.id = current.id)'}
      ORDER BY current.id, current.version`).all(workspaceId, processId).map(row => this.mappingRow(row))
  }

  insertMapping(input: AgentParticipation): void {
    const mapping = agentParticipationSchema.parse(input)
    this.database.prepare('INSERT INTO agent_inventory_participations (workspace_id, process_id, id, version, record) VALUES (?, ?, ?, ?, ?)')
      .run(mapping.workspaceId, mapping.target.processId, mapping.id, mapping.version, JSON.stringify(mapping))
  }

  receipt(workspaceId: string, id: string): string | undefined {
    return this.database.prepare('SELECT request_hash FROM agent_inventory_receipts WHERE workspace_id = ? AND id = ?').get(workspaceId, id)?.request_hash as string | undefined
  }

  insertReceipt(workspaceId: string, id: string, requestHash: string): void {
    this.database.prepare('INSERT INTO agent_inventory_receipts (workspace_id, id, request_hash) VALUES (?, ?, ?)').run(workspaceId, id, requestHash)
  }
}

export interface AgentInventoryServiceOptions {
  repository: AgentInventoryRepository
  currentPrincipal?: () => unknown
  currentProcess?: (workspaceId: string, processId: string, principal: Principal) => AgentInventoryProcess | undefined
  mode?: 'production' | 'isolated-local'
  clock?: () => Date
}

export class AgentInventoryService {
  private readonly options: AgentInventoryServiceOptions
  private readonly repository: AgentInventoryRepository

  constructor(options: AgentInventoryServiceOptions) {
    this.options = options
    this.repository = options.repository
  }

  private now(): string { return (this.options.clock?.() ?? new Date()).toISOString() }

  private parse<Output>(schema: z.ZodType<Output>, value: unknown): Output {
    const result = schema.safeParse(value)
    if (!result.success) throw new AgentInventoryError('INVALID_REQUEST')
    return result.data
  }

  private principal(): Principal {
    const parsed = principalSchema.safeParse(this.options.currentPrincipal?.())
    const authentication = this.options.mode === 'isolated-local' ? 'isolated-local' : 'organization'
    if (!parsed.success || parsed.data.authentication !== authentication) throw new AgentInventoryError('AUTHENTICATION_REQUIRED')
    return parsed.data
  }

  private access(principal: Principal, workspaceId: string, processId: string, role: GovernanceRole = 'reader'): AgentInventoryAccessContext {
    const grants = principal.grants.filter(grant => grant.workspaceId === workspaceId && grant.processIds.includes(processId))
    if (!grants.some(grant => grant.roles.includes(role)) || !grants.some(grant => grant.roles.includes('reader'))) throw new AgentInventoryError('FORBIDDEN')
    return agentInventoryAccessContextSchema.parse({
      workspaceId, processId, principal: principalReferenceSchema.parse({ id: principal.id, kind: principal.kind, authentication: principal.authentication }),
      sourceIds: [...new Set(grants.filter(grant => grant.roles.includes('reader')).flatMap(grant => grant.sourceIds))],
    })
  }

  private requireSources(access: AgentInventoryAccessContext, sourceIds: readonly string[]): void {
    if (sourceIds.some(id => !access.sourceIds.includes(id))) throw new AgentInventoryError('SOURCE_ACCESS_DENIED')
  }

  private localHuman(principal: Principal): void {
    if (this.options.mode !== 'isolated-local') throw new AgentInventoryError('REGISTRY_UNCONFIGURED')
    if (principal.kind !== 'human') throw new AgentInventoryError('HUMAN_REQUIRED')
  }

  private fixtures(access: AgentInventoryAccessContext): AgentInventoryFixture[] {
    return this.options.mode === 'isolated-local' ? this.repository.snapshots(access.workspaceId, access.sourceIds) : []
  }

  private current(principal: Principal, access: AgentInventoryAccessContext, target: AgentProcessTarget): AgentInventoryProcess {
    const process = this.options.currentProcess?.(access.workspaceId, access.processId, principal)
    const parsed = processSchema.safeParse(process)
    if (!parsed.success || parsed.data.workspaceId !== access.workspaceId || parsed.data.processId !== access.processId) throw new AgentInventoryError('FORBIDDEN')
    const current = parsed.data
    if (current.revision.blueprintId !== current.blueprint.id || current.revision.version !== current.blueprint.version || current.revision.contentHash !== governanceHash(current.blueprint)) throw new AgentInventoryError('INVALID_REVISION')
    this.requireSources(access, current.blueprint.sources.map(source => source.id))
    if (target.processId !== access.processId || target.processVersion !== current.processVersion || governanceHash(target.blueprint) !== governanceHash(current.revision)
      || target.stepId !== null && !current.blueprint.nodes.some(node => node.id === target.stepId)) throw new AgentInventoryError('STALE_REVISION')
    return structuredClone(current)
  }

  private command<Request extends { workspaceId: string; idempotencyKey: string }, Result>(principal: Principal, request: Request, operation: string, execute: () => Result): Result {
    return this.repository.transaction(() => {
      const id = governanceHash({ principal: principalReferenceSchema.parse({ id: principal.id, kind: principal.kind, authentication: principal.authentication }), key: request.idempotencyKey })
      const hash = governanceHash({ operation, request })
      const receipt = this.repository.receipt(request.workspaceId, id)
      if (receipt) throw new AgentInventoryError(receipt === hash ? 'REPLAY_DENIED' : 'IDEMPOTENCY_CONFLICT')
      const result = execute()
      this.repository.insertReceipt(request.workspaceId, id, hash)
      return result
    })
  }

  importFixture(input: unknown): { id: string; sequence: number; state: AgentInventoryView['state']; importedBy: AgentInventoryAccessContext['principal'] } {
    const principal = this.principal()
    const request = this.parse(importAgentInventorySchema, input)
    const access = this.access(principal, request.workspaceId, request.processId, 'steward')
    this.localHuman(principal)
    let fixture: AgentInventoryFixture
    try { fixture = validateAgentInventoryFixture(request.fixture) } catch { throw new AgentInventoryError('INVALID_FIXTURE') }
    if (fixture.workspaceId !== access.workspaceId) throw new AgentInventoryError('FORBIDDEN')
    const required = [fixture.accessSourceId, ...fixture.packages.flatMap(item => [item.accessSourceId, ...item.elements.flatMap(record => [record.accessSourceId,
      ...(record.owner ? [record.owner.accessSourceId] : []), ...record.capabilities.flatMap(capability => [capability.evidence.accessSourceId, ...capability.tools.map(resource => resource.accessSourceId), ...capability.knowledge.map(resource => resource.accessSourceId)])])])]
    this.requireSources(access, required)
    const now = this.now()
    if (Date.parse(fixture.observedAt) > Date.parse(now) || Date.parse(fixture.validUntil) - Date.parse(fixture.observedAt) > 30 * 86_400_000) throw new AgentInventoryError('INVALID_FIXTURE')
    return this.command(principal, { ...request, fixture }, 'import-fixture', () => {
      const previous = this.repository.latestSnapshot(access.workspaceId, fixture.tenantId)
      if (previous) this.requireSources(access, [previous.accessSourceId])
      if (request.expectedSequence !== (previous?.sequence ?? 0) || fixture.sequence !== request.expectedSequence + 1
        || previous && (previous.accessSourceId !== fixture.accessSourceId || Date.parse(fixture.observedAt) <= Date.parse(previous.observedAt))) throw new AgentInventoryError('INVENTORY_CONFLICT')
      this.repository.insertSnapshot(fixture)
      return { id: fixture.id, sequence: fixture.sequence, state: projectAgentInventory([fixture], access, now).state, importedBy: access.principal }
    })
  }

  inventory(input: unknown): AgentInventoryView {
    const principal = this.principal()
    const request = this.parse(scopeSchema, input)
    const access = this.access(principal, request.workspaceId, request.processId)
    return projectAgentInventory(this.fixtures(access), access, this.now())
  }

  shortlist(input: unknown) {
    const principal = this.principal()
    const request = this.parse(shortlistAgentsSchema, input)
    const access = this.access(principal, request.workspaceId, request.processId)
    this.current(principal, access, request.target)
    const result = recommendAgentReuse(this.fixtures(access), access, request.requirements, this.now())
    return { ...result, target: request.target, candidates: result.candidates.slice(0, request.limit), truncated: result.candidates.length > request.limit }
  }

  private selected(request: ProposeAgentMappingRequest, access: AgentInventoryAccessContext, at: string): AgentReuseCandidate | undefined {
    const selection = request.selection
    if (selection.kind !== 'existing-agent') return undefined
    if (this.options.mode !== 'isolated-local') throw new AgentInventoryError('REGISTRY_UNCONFIGURED')
    const result = recommendAgentReuse(this.fixtures(access), access, request.requirements, at)
    const candidate = result.candidates.find(entry => agentReferenceKey(entry.agent.pin.reference) === agentReferenceKey(selection.agent.reference))
    if (!candidate || !sameAgentVersion(candidate.agent.pin, selection.agent)) throw new AgentInventoryError('STALE_AGENT')
    if (!candidate.canPropose || !candidate.capability || governanceHash(agentCapabilityPinSchema.parse(candidate.capability)) !== governanceHash(selection.capability)) throw new AgentInventoryError('CANDIDATE_NOT_ELIGIBLE')
    return candidate
  }

  private visible(mapping: AgentParticipation, access: AgentInventoryAccessContext, fixtures: AgentInventoryFixture[]): boolean {
    if (mapping.workspaceId !== access.workspaceId || mapping.target.processId !== access.processId || mapping.humanOwner.authentication !== access.principal.authentication
      || mapping.requiredSourceIds.some(id => !access.sourceIds.includes(id))) return false
    if (mapping.selection.kind !== 'existing-agent') return true
    const reference = mapping.selection.agent.reference
    const snapshot = fixtures.find(fixture => fixture.tenantId === reference.tenantId && fixture.accessSourceId === mapping.inventorySourceId)
    if (!snapshot || ['denied', 'failed'].includes(snapshot.retrieval.status)) return false
    const item = snapshot.packages.find(item => item.id === reference.packageId)
    if (item && (item.access !== 'granted' || !access.sourceIds.includes(item.accessSourceId))) return false
    const agent = item?.elements.find(element => element.id === reference.sourceId && element.kind === reference.entityKind)
    return !agent || agent.access === 'granted' && access.sourceIds.includes(agent.accessSourceId)
  }

  proposeMapping(input: unknown): AgentParticipation {
    const principal = this.principal()
    const request = this.parse(proposeAgentMappingSchema, input)
    const access = this.access(principal, request.workspaceId, request.processId, 'steward')
    this.localHuman(principal)
    return this.command(principal, request, 'propose-mapping', () => {
      const now = this.now()
      const process = this.current(principal, access, request.target)
      if (Date.parse(request.effectiveUntil) <= Date.parse(now) || Date.parse(request.effectiveUntil) <= Date.parse(request.effectiveFrom)
        || Date.parse(request.effectiveUntil) - Date.parse(now) > 366 * 86_400_000) throw new AgentInventoryError('INVALID_EFFECTIVE_DATES')
      const previous = this.repository.mapping(access.workspaceId, request.mappingId)
      const fixtures = this.fixtures(access)
      if (previous && !this.visible(previous, access, fixtures)) throw new AgentInventoryError('FORBIDDEN')
      if (request.expectedVersion !== (previous?.version ?? 0)) throw new AgentInventoryError('MAPPING_CONFLICT')
      const candidate = this.selected(request, access, now)
      const selectedCapability = candidate?.agent.capabilities.find(capability => capability.id === candidate.capability?.id)
      const inventorySourceId = candidate ? fixtures.find(fixture => fixture.id === candidate.agent.pin.snapshotId)?.accessSourceId : null
      if (candidate && !inventorySourceId) throw new AgentInventoryError('STALE_AGENT')
      const requiredSourceIds = [...new Set([...process.blueprint.sources.map(source => source.id), ...(candidate?.agent.requiredSourceIds ?? []),
        ...(selectedCapability ? [selectedCapability.evidence.accessSourceId, ...selectedCapability.tools.map(resource => resource.accessSourceId), ...selectedCapability.knowledge.map(resource => resource.accessSourceId)] : [])])]
      this.requireSources(access, requiredSourceIds)
      const participation = agentParticipationSchema.parse({
        schemaVersion: AGENT_INVENTORY_SCHEMA_VERSION, id: request.mappingId, version: request.expectedVersion + 1,
        workspaceId: access.workspaceId, target: request.target, selection: request.selection, requirements: request.requirements,
        businessRole: request.businessRole, responsibility: request.responsibility, purpose: request.purpose,
        effectiveFrom: request.effectiveFrom, effectiveUntil: request.effectiveUntil, humanOwner: access.principal,
        externalOwner: candidate?.agent.owner ?? null, inventorySourceId: inventorySourceId ?? null, requiredSourceIds,
        workflowReferences: process.workflowReferences, createdAt: now, reviewState: 'proposed', nativeBinding: 'unverified', observedParticipation: false,
      })
      const duplicate = this.repository.mappings(access.workspaceId, access.processId).some(mapping => {
        if (mapping.id === participation.id || mapping.businessRole !== participation.businessRole || governanceHash(mapping.target) !== governanceHash(participation.target)) return false
        return mapping.selection.kind === 'existing-agent' && participation.selection.kind === 'existing-agent'
          ? agentReferenceKey(mapping.selection.agent.reference) === agentReferenceKey(participation.selection.agent.reference)
          : mapping.selection.kind === participation.selection.kind
      })
      if (duplicate) throw new AgentInventoryError('MAPPING_CONFLICT')
      this.repository.insertMapping(participation)
      return structuredClone(participation)
    })
  }

  private views(principal: Principal, access: AgentInventoryAccessContext, history: boolean): AgentParticipationView[] {
    if (this.options.mode !== 'isolated-local') return []
    const fixtures = this.fixtures(access)
    const now = this.now()
    const inventory = projectAgentInventory(fixtures, access, now)
    return this.repository.mappings(access.workspaceId, access.processId, history).filter(mapping => this.visible(mapping, access, fixtures)).map(mapping => {
      const participation = structuredClone(mapping)
      if (participation.externalOwner && !access.sourceIds.includes(participation.externalOwner.accessSourceId)) participation.externalOwner = null
      const impact = assessAgentParticipation(participation, inventory)
      const current = this.options.currentProcess?.(access.workspaceId, access.processId, principal)
      if (current && (current.processVersion !== participation.target.processVersion || governanceHash(current.revision) !== governanceHash(participation.target.blueprint))) impact.needsReview = true
      return { participation, impact, effectiveState: Date.parse(now) < Date.parse(mapping.effectiveFrom) ? 'scheduled' as const : Date.parse(now) >= Date.parse(mapping.effectiveUntil) ? 'ended' as const : 'active' as const }
    })
  }

  listMappings(input: unknown): AgentParticipationView[] {
    const principal = this.principal()
    const request = this.parse(scopeSchema, input)
    return this.views(principal, this.access(principal, request.workspaceId, request.processId), false)
  }

  mappingHistory(input: unknown): AgentParticipationView[] {
    const principal = this.principal()
    const request = this.parse(historySchema, input)
    return this.views(principal, this.access(principal, request.workspaceId, request.processId), true).filter(view => view.participation.id === request.mappingId)
  }

  reverseImpact(input: unknown): AgentParticipationView[] {
    const principal = this.principal()
    const request = this.parse(reverseSchema, input)
    const processes = [...new Set(principal.grants.filter(grant => grant.workspaceId === request.workspaceId && grant.roles.includes('reader')).flatMap(grant => grant.processIds))].sort()
    if (!processes.length) throw new AgentInventoryError('FORBIDDEN')
    const referenceKey = agentReferenceKey(request.reference)
    return processes.flatMap(processId => this.views(principal, this.access(principal, request.workspaceId, processId), true)
      .filter(view => view.participation.selection.kind === 'existing-agent' && agentReferenceKey(view.participation.selection.agent.reference) === referenceKey))
  }
}