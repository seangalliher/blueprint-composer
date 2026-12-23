import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseRequirementDocument } from '../src/domain/blueprint.js'
import { createSampleAgentInventoryFixture, createSampleAgentReuseRequirements, sampleAgentInventorySourceIds, type AgentInventoryFixture, type AgentSelection } from '../src/domain/agent-inventory.js'
import { principalSchema, type Principal } from '../src/domain/governance.js'
import { governanceHash } from './governance.js'
import { AgentInventoryService, SqliteAgentInventoryRepository, type AgentInventoryProcess, type ProposeAgentMappingRequest } from './agent-inventory.js'

describe('isolated Agent 365 inventory repository service', () => {
  let database: DatabaseSync
  let repository: SqliteAgentInventoryRepository
  let service: AgentInventoryService
  let principal: Principal
  let processes: Map<string, AgentInventoryProcess>
  let now: Date
  let directory: string | undefined
  const scope = { workspaceId: 'workspace', processId: 'process-one' }

  function options() {
    return { repository, mode: 'isolated-local' as const, currentPrincipal: () => principal,
      currentProcess: (workspaceId: string, processId: string) => workspaceId === 'workspace' ? structuredClone(processes.get(processId)) : undefined,
      clock: () => new Date(now) }
  }

  function target(processId = scope.processId) {
    const process = processes.get(processId)!
    return { processId, processVersion: process.processVersion, blueprint: structuredClone(process.revision), stepId: process.blueprint.nodes[0].id }
  }

  function importFixture(fixture = createSampleAgentInventoryFixture(), idempotencyKey = `import-${fixture.sequence}`) {
    return service.importFixture({ ...scope, fixture, expectedSequence: fixture.sequence - 1, idempotencyKey })
  }

  function refresh(alter: (fixture: AgentInventoryFixture) => void = () => {}) {
    const previous = repository.latestSnapshot('workspace', 'fixture:tenant-alpha')!
    now = new Date(now.getTime() + 60_000)
    const fixture = structuredClone(previous)
    fixture.id = `snapshot-${previous.sequence + 1}`
    fixture.sequence += 1
    fixture.observedAt = now.toISOString()
    fixture.validUntil = new Date(now.getTime() + 86_400_000).toISOString()
    alter(fixture)
    importFixture(fixture)
    return fixture
  }

  function proposal(mappingId = 'mapping-one', processId = scope.processId, sourceId = 'fixture:agent-one'): ProposeAgentMappingRequest {
    const requirements = createSampleAgentReuseRequirements()
    const candidate = service.shortlist({ ...scope, processId, target: target(processId), requirements }).candidates.find(candidate => candidate.agent.pin.reference.sourceId === sourceId)!
    return { ...scope, processId, mappingId, idempotencyKey: `propose-${mappingId}`, expectedVersion: 0, target: target(processId), requirements,
      selection: { kind: 'existing-agent', agent: candidate.agent.pin, capability: candidate.capability! }, businessRole: 'Review assistant', responsibility: 'Prepare a review brief.', purpose: 'Support a human process review.',
      effectiveFrom: now.toISOString(), effectiveUntil: '2026-09-20T12:00:00.000Z' }
  }

  beforeEach(() => {
    directory = undefined
    now = new Date('2026-09-11T12:00:00.000Z')
    database = new DatabaseSync(':memory:')
    repository = new SqliteAgentInventoryRepository(database)
    processes = new Map(['process-one', 'process-two'].map(processId => {
      const blueprint = parseRequirementDocument(processId, '1. Receive request\n2. Review request')
      const process: AgentInventoryProcess = { workspaceId: 'workspace', processId, processVersion: 1, blueprint,
        revision: { blueprintId: blueprint.id, revisionId: `${processId}-revision-1`, version: blueprint.version, contentHash: governanceHash(blueprint) },
        workflowReferences: [{ id: `${processId}-workflow`, version: '1' }] }
      return [processId, process]
    }))
    principal = principalSchema.parse({ id: 'human-owner', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: 'workspace', processIds: [...processes.keys()], roles: ['reader', 'steward'], sourceIds: [...new Set([...sampleAgentInventorySourceIds(), ...[...processes.values()].flatMap(process => process.blueprint.sources.map(source => source.id))])] }] })
    service = new AgentInventoryService(options())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    database.close()
    if (directory) rmSync(directory, { recursive: true, force: true })
  })

  it('durably imports sanitized fixture history and pins a human proposal without touching process data', () => {
    directory = mkdtempSync(join(tmpdir(), 'pbc-agent-inventory-'))
    const path = join(directory, 'inventory.sqlite')
    database.close()
    database = new DatabaseSync(path)
    repository = new SqliteAgentInventoryRepository(database)
    service = new AgentInventoryService(options())
    const baseline = structuredClone(processes)
    expect(importFixture()).toMatchObject({ sequence: 1, state: 'available', importedBy: { id: principal.id, kind: 'human' } })
    const request = proposal()
    const mapping = service.proposeMapping(request)
    expect(mapping).toMatchObject({ version: 1, reviewState: 'proposed', nativeBinding: 'unverified', observedParticipation: false, humanOwner: { id: 'human-owner' }, target: request.target, selection: request.selection })
    database.close()
    database = new DatabaseSync(path)
    repository = new SqliteAgentInventoryRepository(database)
    service = new AgentInventoryService(options())
    expect(service.inventory(scope).agents).toHaveLength(2)
    expect(service.listMappings(scope)[0].participation).toEqual(mapping)
    expect(() => service.proposeMapping(request)).toThrow('REPLAY_DENIED')
    expect(processes).toEqual(baseline)
  })

  it('supports shared agents across processes and multiple agents per process with reverse workflow impact', () => {
    const fixture = createSampleAgentInventoryFixture()
    fixture.packages[0].elements[1].capabilities[0].basis = 'verified-capability'
    importFixture(fixture)
    const first = service.proposeMapping(proposal())
    service.proposeMapping(proposal('shared-process-two', 'process-two'))
    service.proposeMapping(proposal('second-agent', 'process-one', 'fixture:agent-two'))
    const agent = first.selection as Extract<AgentSelection, { kind: 'existing-agent' }>
    const reverse = service.reverseImpact({ workspaceId: 'workspace', reference: agent.agent.reference })
    expect(reverse.map(view => view.participation.target.processId)).toEqual(['process-one', 'process-two'])
    expect(reverse.every(view => view.impact.state === 'unchanged' && view.impact.bindingAllowed === false)).toBe(true)
    expect(reverse.flatMap(view => view.participation.workflowReferences.map(workflow => workflow.id))).toEqual(['process-one-workflow', 'process-two-workflow'])
    expect(service.listMappings(scope)).toHaveLength(2)
  })

  it.each(['principal', 'actor', 'humanOwner', 'roles', 'accessContext', 'grants', 'reviewState', 'nativeBinding'])('rejects client-assigned authority or state: %s', key => {
    importFixture()
    const request = proposal()
    expect(() => service.proposeMapping({ ...request, [key]: principal })).toThrow('INVALID_REQUEST')
    expect(() => service.inventory({ ...scope, [key]: principal })).toThrow('INVALID_REQUEST')
    expect(() => service.importFixture({ ...scope, fixture: createSampleAgentInventoryFixture(), expectedSequence: 0, idempotencyKey: 'spoof', [key]: principal })).toThrow('INVALID_REQUEST')
    expect(repository.mappings(scope.workspaceId, scope.processId)).toEqual([])
  })

  it('denies missing identity, client-provided human claims, organization identity in local mode and production fixture imports', () => {
    const input = { ...scope, fixture: createSampleAgentInventoryFixture(), expectedSequence: 0, idempotencyKey: 'request' }
    importFixture()
    const mappingRequest = proposal()
    service.proposeMapping(mappingRequest)
    expect(() => new AgentInventoryService({ ...options(), currentPrincipal: undefined }).inventory(scope)).toThrow('AUTHENTICATION_REQUIRED')
    principal = { ...principal, kind: 'agent' }
    expect(() => service.importFixture(input)).toThrow('HUMAN_REQUIRED')
    expect(() => service.proposeMapping({ ...mappingRequest, idempotencyKey: 'agent-selection', expectedVersion: 1 })).toThrow('HUMAN_REQUIRED')
    principal = { ...principal, kind: 'human', authentication: 'organization' }
    expect(() => service.importFixture(input)).toThrow('AUTHENTICATION_REQUIRED')
    const production = new AgentInventoryService({ ...options(), mode: 'production' })
    expect(production.inventory(scope)).toMatchObject({ state: 'unconfigured', agents: [] })
    expect(production.listMappings(scope)).toEqual([])
    expect(() => production.importFixture(input)).toThrow('REGISTRY_UNCONFIGURED')
    expect(() => new AgentInventoryService({ ...options(), mode: undefined }).importFixture(input)).toThrow('REGISTRY_UNCONFIGURED')
  })

  it('denies wrong workspace, process, role and import workspace without borrowing unrelated grants', () => {
    importFixture()
    const request = proposal()
    expect(() => service.inventory({ ...scope, workspaceId: 'other' })).toThrow('FORBIDDEN')
    expect(() => service.shortlist({ ...scope, processId: 'unknown', target: request.target, requirements: request.requirements })).toThrow('FORBIDDEN')
    expect(() => service.importFixture({ ...scope, fixture: { ...createSampleAgentInventoryFixture(), workspaceId: 'other' }, expectedSequence: 0, idempotencyKey: 'workspace' })).toThrow('FORBIDDEN')
    principal.grants[0].roles = ['reader']
    principal.grants.push({ workspaceId: 'other', processIds: [scope.processId], roles: ['reader', 'steward'], sourceIds: sampleAgentInventorySourceIds() })
    expect(() => service.proposeMapping(request)).toThrow('FORBIDDEN')
    principal.grants[0].roles = ['reader', 'steward']
    principal.grants[0].sourceIds = []
    principal.grants.push({ workspaceId: 'workspace', processIds: ['unrelated-process'], roles: ['reader', 'steward'], sourceIds: sampleAgentInventorySourceIds() })
    expect(service.inventory(scope).agents).toEqual([])
    expect(() => service.proposeMapping(request)).toThrow('SOURCE_ACCESS_DENIED')
  })

  it('reevaluates principal access on every read and proposal, including replay and reverse impact after revocation', () => {
    importFixture()
    const request = proposal()
    const mapping = service.proposeMapping(request)
    const selection = mapping.selection as Extract<AgentSelection, { kind: 'existing-agent' }>
    principal.grants[0].sourceIds = principal.grants[0].sourceIds.filter(id => id !== 'fixture:agent-access-one')
    expect(JSON.stringify(service.inventory(scope))).not.toContain('fixture:agent-one')
    expect(service.listMappings(scope)).toEqual([])
    expect(service.mappingHistory({ ...scope, mappingId: mapping.id })).toEqual([])
    expect(service.reverseImpact({ workspaceId: 'workspace', reference: selection.agent.reference })).toEqual([])
    expect(() => service.proposeMapping({ ...request, idempotencyKey: 'revoked', expectedVersion: 1 })).toThrow('FORBIDDEN')
    principal.grants[0].roles = ['steward']
    expect(() => service.proposeMapping(request)).toThrow('FORBIDDEN')
    expect(repository.mappings(scope.workspaceId, scope.processId, true)).toHaveLength(1)
  })

  it('redacts external owners after revocation and filters reverse impact by per-process source grants', () => {
    importFixture()
    const first = service.proposeMapping(proposal())
    service.proposeMapping(proposal('mapping-two', 'process-two'))
    const selection = first.selection as Extract<AgentSelection, { kind: 'existing-agent' }>
    principal.grants[0].processIds = ['process-one']
    principal.grants[0].sourceIds = principal.grants[0].sourceIds.filter(id => id !== 'fixture:owner-access')
    expect(service.listMappings(scope)[0].participation.externalOwner).toBeNull()
    const reverse = service.reverseImpact({ workspaceId: 'workspace', reference: selection.agent.reference })
    expect(reverse).toHaveLength(1)
    expect(JSON.stringify(reverse)).not.toContain('process-two')
    expect(JSON.stringify(reverse)).not.toContain('Synthetic process team')
  })

  it('rejects stale process, blueprint and step references including a resolver that returns the wrong workspace', () => {
    importFixture()
    const request = proposal()
    for (const changed of [
      { ...request.target, processVersion: 9 }, { ...request.target, processId: 'process-two' }, { ...request.target, stepId: 'deleted-step' },
      { ...request.target, blueprint: { ...request.target.blueprint, version: 9 } },
      { ...request.target, blueprint: { ...request.target.blueprint, contentHash: '0'.repeat(64) } },
    ]) expect(() => service.proposeMapping({ ...request, target: changed })).toThrow('STALE_REVISION')
    processes.get(scope.processId)!.workspaceId = 'other'
    expect(() => service.proposeMapping(request)).toThrow('FORBIDDEN')
    processes.get(scope.processId)!.workspaceId = 'workspace'
    processes.get(scope.processId)!.blueprint.name = 'Changed without revision hash'
    expect(() => service.proposeMapping(request)).toThrow('INVALID_REVISION')
  })

  it('pins every agent identifier, version, snapshot and capability instead of accepting name-only or substituted identities', () => {
    importFixture()
    const request = proposal()
    const selection = request.selection as Extract<AgentSelection, { kind: 'existing-agent' }>
    for (const field of ['sourceVersion', 'packageVersion', 'applicationId', 'manifestId', 'manifestVersion', 'snapshotId'] as const) {
      const agent = { ...selection.agent, [field]: field.endsWith('Id') ? 'fixture:substituted' : '9.0' }
      expect(() => service.proposeMapping({ ...request, selection: { ...selection, agent } })).toThrow('STALE_AGENT')
    }
    for (const field of ['agentIdentity', 'runtimeIdentity'] as const) {
      expect(() => service.proposeMapping({ ...request, selection: { ...selection, agent: { ...selection.agent, [field]: { ...selection.agent[field], id: 'fixture:substituted' } } } })).toThrow('STALE_AGENT')
    }
    expect(() => service.proposeMapping({ ...request, selection: { ...selection, agent: { ...selection.agent, reference: { ...selection.agent.reference, tenantId: 'fixture:other-tenant' } } } })).toThrow('STALE_AGENT')
    expect(() => service.proposeMapping({ ...request, selection: { ...selection, capability: { ...selection.capability, version: 'old' } } })).toThrow('CANDIDATE_NOT_ELIGIBLE')
    expect(() => service.proposeMapping({ ...request, selection: { kind: 'existing-agent', name: 'Synthetic review agent' } })).toThrow('INVALID_REQUEST')
  })

  it('rejects blocked, retired, incompatible, self-described, unknown and inline-only candidates at the write boundary', () => {
    const fixture = createSampleAgentInventoryFixture()
    fixture.packages[0].elements[0].lifecycle = 'blocked'
    importFixture(fixture)
    expect(() => service.proposeMapping(proposal())).toThrow('CANDIDATE_NOT_ELIGIBLE')
    for (const lifecycle of ['retired', 'unknown'] as const) {
      refresh(next => { next.packages[0].elements[0].lifecycle = lifecycle })
      expect(() => service.proposeMapping(proposal())).toThrow('CANDIDATE_NOT_ELIGIBLE')
    }
    refresh(next => { next.packages[0].elements[0].lifecycle = 'active'; next.packages[0].elements[0].capabilities[0].outputs = ['wrong-output'] })
    expect(() => service.proposeMapping(proposal())).toThrow('CANDIDATE_NOT_ELIGIBLE')
    expect(() => service.proposeMapping(proposal('self-described', scope.processId, 'fixture:agent-two'))).toThrow('CANDIDATE_NOT_ELIGIBLE')
    refresh(next => { next.packages[0].elements[0].kind = 'inlineWorkflowNode' })
    expect(() => service.proposeMapping(proposal())).toThrow('CANDIDATE_NOT_ELIGIBLE')
    expect(repository.mappings(scope.workspaceId, scope.processId, true)).toEqual([])
  })

  it('rejects stale selections, retains mapping history on blocked or partial refreshes, and never asserts deletion', () => {
    importFixture()
    const request = proposal()
    service.proposeMapping(request)
    refresh(next => { next.packages[0].version = '2.0' })
    expect(() => service.proposeMapping({ ...request, idempotencyKey: 'old-selection', mappingId: 'other-mapping' })).toThrow('STALE_AGENT')
    expect(service.listMappings(scope)[0].impact).toMatchObject({ state: 'metadata-changed', needsReview: true })
    refresh(next => { next.packages[0].blocked = true })
    expect(service.listMappings(scope)[0].impact.state).toBe('blocked')
    refresh(next => { next.packages = []; next.retrieval = { status: 'partial', pagesRead: 1, totalPages: 2 } })
    expect(service.listMappings(scope)[0].impact.state).toBe('unknown')
    refresh(next => { next.retrieval = { status: 'failed', pagesRead: 0, totalPages: null } })
    expect(service.inventory(scope).state).toBe('failed')
    expect(service.listMappings(scope)).toEqual([])
    refresh(next => { next.retrieval = { status: 'complete', pagesRead: 1, totalPages: 1 } })
    expect(service.listMappings(scope)[0].impact.state).toBe('not-observed')
    expect(repository.mappings(scope.workspaceId, scope.processId, true)).toHaveLength(1)
  })

  it('keeps denied observations explicit, hides revoked agents and preserves persisted mappings for later authorized review', () => {
    importFixture()
    service.proposeMapping(proposal())
    refresh(next => { next.packages[0].elements[0].access = 'denied' })
    expect(service.listMappings(scope)).toEqual([])
    refresh(next => { next.packages = []; next.retrieval = { status: 'denied', pagesRead: 0, totalPages: null } })
    expect(service.inventory(scope)).toMatchObject({ state: 'denied', agents: [] })
    expect(service.listMappings(scope)).toEqual([])
    expect(repository.mappings(scope.workspaceId, scope.processId, true)).toHaveLength(1)
  })

  it.each(['denied', 'failed'] as const)('hides existing-agent mappings consistently across all views after %s retrieval and restores authorized history on recovery', status => {
    importFixture()
    const request = proposal()
    const first = service.proposeMapping(request)
    service.proposeMapping({ ...request, expectedVersion: 1, idempotencyKey: 'second-version', responsibility: 'Revised review brief.' })
    service.proposeMapping({ ...request, mappingId: 'independent-human', idempotencyKey: 'human-proposal', selection: { kind: 'human' } })
    const selection = first.selection as Extract<AgentSelection, { kind: 'existing-agent' }>
    expect(service.mappingHistory({ ...scope, mappingId: first.id })).toHaveLength(2)
    refresh(next => { next.packages = []; next.retrieval = { status, pagesRead: 0, totalPages: null } })
    expect(service.inventory(scope)).toMatchObject({ state: status, agents: [] })
    expect(service.listMappings(scope).map(view => view.participation.id)).toEqual(['independent-human'])
    expect(service.mappingHistory({ ...scope, mappingId: first.id })).toEqual([])
    expect(service.reverseImpact({ workspaceId: scope.workspaceId, reference: selection.agent.reference })).toEqual([])
    expect(() => service.proposeMapping({ ...request, idempotencyKey: 'unavailable-update', expectedVersion: 2 })).toThrow('FORBIDDEN')
    expect(repository.mappings(scope.workspaceId, scope.processId, true)).toHaveLength(3)
    refresh(next => {
      next.packages = createSampleAgentInventoryFixture().packages
      next.retrieval = { status: 'complete', pagesRead: 1, totalPages: 1 }
    })
    expect(service.mappingHistory({ ...scope, mappingId: first.id }).map(view => view.participation.version)).toEqual([1, 2])
    expect(service.reverseImpact({ workspaceId: scope.workspaceId, reference: selection.agent.reference })).toHaveLength(2)
  })

  it('denies replay, changed-command reuse, version conflicts, duplicate mappings and cross-process mapping ID reuse', () => {
    const fixture = createSampleAgentInventoryFixture()
    importFixture(fixture)
    expect(() => importFixture(fixture)).toThrow('REPLAY_DENIED')
    expect(() => importFixture({ ...fixture, id: 'changed-command' })).toThrow('IDEMPOTENCY_CONFLICT')
    expect(() => importFixture(fixture, 'fresh-key-old-sequence')).toThrow('INVENTORY_CONFLICT')
    const request = proposal()
    service.proposeMapping(request)
    expect(() => service.proposeMapping(request)).toThrow('REPLAY_DENIED')
    expect(() => service.proposeMapping({ ...request, purpose: 'Changed purpose' })).toThrow('IDEMPOTENCY_CONFLICT')
    expect(() => service.proposeMapping({ ...request, idempotencyKey: 'version-conflict' })).toThrow('MAPPING_CONFLICT')
    expect(() => service.proposeMapping(proposal('duplicate'))).toThrow('MAPPING_CONFLICT')
    expect(() => service.proposeMapping({ ...proposal('mapping-one', 'process-two'), idempotencyKey: 'cross-process', expectedVersion: 1 })).toThrow('FORBIDDEN')
    const updated = service.proposeMapping({ ...request, idempotencyKey: 'updated-proposal', expectedVersion: 1, responsibility: 'Prepare a revised review brief.' })
    expect(updated.version).toBe(2)
    expect(service.mappingHistory({ ...scope, mappingId: request.mappingId }).map(view => view.participation.version)).toEqual([1, 2])
    expect(service.mappingHistory({ ...scope, mappingId: request.mappingId })[0].participation.responsibility).toBe(request.responsibility)
  })

  it('rolls back imports and mappings when durable receipt persistence fails', () => {
    const fail = vi.spyOn(repository, 'insertReceipt').mockImplementationOnce(() => { throw new Error('Receipt failed') })
    expect(() => importFixture()).toThrow('Receipt failed')
    expect(repository.latestSnapshot('workspace', 'fixture:tenant-alpha')).toBeUndefined()
    fail.mockRestore()
    importFixture()
    const request = proposal()
    vi.spyOn(repository, 'insertReceipt').mockImplementationOnce(() => { throw new Error('Receipt failed') })
    expect(() => service.proposeMapping(request)).toThrow('Receipt failed')
    expect(repository.mappings(scope.workspaceId, scope.processId)).toEqual([])
  })

  it('protects retained snapshots, proposals and replay receipts against SQL mutation and replacement', () => {
    importFixture()
    service.proposeMapping(proposal())
    for (const table of ['agent_inventory_snapshots', 'agent_inventory_participations', 'agent_inventory_receipts']) {
      expect(() => database.exec(`UPDATE ${table} SET id = 'replaced'`)).toThrow('immutable')
      expect(() => database.exec(`DELETE FROM ${table}`)).toThrow('immutable')
      expect(() => database.exec(`INSERT OR REPLACE INTO ${table} SELECT * FROM ${table}`)).toThrow('immutable')
    }
    expect(service.listMappings(scope)).toHaveLength(1)
  })

  it('rejects reused snapshot IDs and changed source streams instead of overwriting prior observations', () => {
    const fixture = createSampleAgentInventoryFixture()
    importFixture(fixture)
    expect(() => importFixture({ ...fixture, tenantId: 'fixture:other-tenant' }, 'same-id-other-tenant')).toThrow('INVENTORY_CONFLICT')
    now = new Date(now.getTime() + 60_000)
    principal.grants[0].sourceIds.push('fixture:other-inventory-source')
    expect(() => importFixture({ ...fixture, id: 'new-source', sequence: 2, observedAt: now.toISOString(), accessSourceId: 'fixture:other-inventory-source' })).toThrow('INVENTORY_CONFLICT')
    expect(repository.latestSnapshot('workspace', fixture.tenantId)?.id).toBe(fixture.id)
  })

  it('preserves exact whole-process and step participation across process and blueprint revisions', () => {
    importFixture()
    const request = proposal()
    request.target.stepId = null
    service.proposeMapping(request)
    const process = processes.get(scope.processId)!
    process.blueprint.version += 1
    process.processVersion += 1
    process.revision = { ...process.revision, revisionId: 'process-one-revision-2', version: process.blueprint.version, contentHash: governanceHash(process.blueprint) }
    const next = { ...proposal(), idempotencyKey: 'next-process-version', expectedVersion: 1 }
    service.proposeMapping(next)
    const history = service.mappingHistory({ ...scope, mappingId: request.mappingId })
    expect(history.map(view => view.participation.target.processVersion)).toEqual([1, 2])
    expect(history[0].participation.target.stepId).toBeNull()
    expect(history[1].participation.target.stepId).toBe(process.blueprint.nodes[0].id)
    const selection = next.selection as Extract<AgentSelection, { kind: 'existing-agent' }>
    expect(service.reverseImpact({ workspaceId: scope.workspaceId, reference: selection.agent.reference })).toHaveLength(2)
    expect(history[0].impact.needsReview).toBe(true)
  })

  it('keeps the full import, shortlist, human-selection and reverse-impact path offline with no invocation API', () => {
    const fetch = vi.fn(() => { throw new Error('External calls forbidden') })
    vi.stubGlobal('fetch', fetch)
    importFixture()
    const request = proposal()
    service.proposeMapping(request)
    service.inventory(scope)
    service.mappingHistory({ ...scope, mappingId: request.mappingId })
    const selection = request.selection as Extract<AgentSelection, { kind: 'existing-agent' }>
    service.reverseImpact({ workspaceId: scope.workspaceId, reference: selection.agent.reference })
    expect(fetch).not.toHaveBeenCalled()
    expect('invoke' in service).toBe(false)
    expect('register' in service).toBe(false)
    refresh(fixture => { fixture.retrieval = { status: 'partial', pagesRead: 1, totalPages: 2 } })
    expect(() => service.proposeMapping({ ...proposal('partial-selection'), businessRole: 'Other role' })).toThrow('CANDIDATE_NOT_ELIGIBLE')
  })

  it('requires fresh dates and all import, evidence, resource and blueprint source grants', () => {
    const future = createSampleAgentInventoryFixture('workspace', '2026-09-12T12:00:00.000Z')
    expect(() => importFixture(future)).toThrow('INVALID_FIXTURE')
    const original = structuredClone(principal)
    for (const id of sampleAgentInventorySourceIds()) {
      principal = structuredClone(original)
      principal.grants[0].sourceIds = principal.grants[0].sourceIds.filter(source => source !== id)
      expect(() => importFixture()).toThrow('SOURCE_ACCESS_DENIED')
    }
    principal = original
    importFixture()
    const request = proposal()
    now = new Date('2026-09-12T12:00:00.000Z')
    expect(service.inventory(scope).state).toBe('stale')
    expect(() => service.proposeMapping(request)).toThrow('CANDIDATE_NOT_ELIGIBLE')
    expect(() => service.proposeMapping({ ...request, effectiveUntil: request.effectiveFrom })).toThrow('INVALID_EFFECTIVE_DATES')
  })

  it.each(['human', 'deterministic', 'inline', 'new-agent-proposal'] as const)('supports %s proposals with no agent mapping, registry dependency or external calls', kind => {
    const fetch = vi.fn(() => { throw new Error('No external calls allowed') })
    vi.stubGlobal('fetch', fetch)
    const requirements = createSampleAgentReuseRequirements()
    const before = structuredClone(processes)
    expect(service.listMappings(scope)).toEqual([])
    const result = service.shortlist({ ...scope, target: target(), requirements })
    expect(result).toMatchObject({ status: 'no-eligible-match', candidates: [], inventory: { state: 'unconfigured' } })
    const mapping = service.proposeMapping({ ...scope, mappingId: 'non-agent', expectedVersion: 0, idempotencyKey: 'non-agent', target: target(), requirements, selection: { kind },
      businessRole: 'Reviewer', responsibility: 'Review the process.', purpose: 'Preserve independent standalone work.', effectiveFrom: now.toISOString(), effectiveUntil: '2026-09-20T12:00:00.000Z' })
    expect(mapping.selection).toEqual({ kind })
    expect(mapping.inventorySourceId).toBeNull()
    expect(service.listMappings(scope)[0].impact.state).toBe('no-agent-mapping')
    expect(database.prepare('SELECT COUNT(*) AS count FROM agent_inventory_snapshots').get()!.count).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
    expect(processes).toEqual(before)
    expect('invoke' in service).toBe(false)
    expect('register' in service).toBe(false)
  })
})