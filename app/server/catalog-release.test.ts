import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { parseRequirementDocument } from '../src/domain/blueprint.js'
import { targetScopeSchema } from '../src/domain/capabilities.js'
import { catalogReleaseHash, validateCatalogRelease, type CatalogRelease } from '../src/domain/catalog-release.js'
import type { Blueprint } from '../src/domain/contracts.js'
import type { Principal } from '../src/domain/governance.js'
import { canonicalJson, encodeProcessPack, type PackSource, type ProcessPack } from '../src/domain/process-packs.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { CatalogReleaseService, SqliteCatalogReleaseRepository, type CatalogReleaseProcess, type CatalogReleaseProposal, type CatalogReleaseServiceOptions } from './catalog-release.js'
import { SqliteGovernanceRepository } from './governance-repository.js'
import { GovernanceService, governanceHash } from './governance.js'
import { BlueprintStore, type StoredPackImport } from './store.js'
import type { StudioAuthor } from './studio-author.js'
import { StudioDraftWorker } from './studio-jobs.js'
import { TEST_WORKFLOW_URL } from './test-fixtures.js'

const nowText = '2026-09-11T12:00:00.000Z'
const expiry = '2026-09-11T13:00:00.000Z'
const hash = (text: string) => createHash('sha256').update(text).digest('hex')

function standalonePack(): ProcessPack {
  const document = parseRequirementDocument('Non-Dynamics request', '1. Receive an equipment request\n2. Check the request against the policy\n3. Approve the request\n4. Record the result')
  const firstEdge = document.edges[0]
  document.nodes.push({ id: 'document-advisory', kind: 'agent', label: 'Prepare a review brief', lane: 'Review assistance', description: 'Summarize the permitted request for an independent human.', evidenceIds: [document.sources[0].id], instructions: 'Summarize the documented request only. Do not use tools, approve, publish or execute business actions.' })
  document.edges[0] = { ...firstEdge, to: 'document-advisory' }
  document.edges.push({ id: 'document-advisory-output', from: 'document-advisory', to: firstEdge.to })
  const blueprints: Blueprint[] = [document, getSeedBlueprints()[0]]
  const sources: PackSource[] = blueprints.map((blueprint, index) => ({
    id: index === 0 ? 'local-requirements' : 'dynamics-catalog-fixture', system: 'local',
    artifactId: index === 0 ? 'original-request-document' : 'synthetic-dynamics-reference', revision: '2026.09.11',
    contentHash: `sha256:${hash(canonicalJson(blueprint.sources))}`, locator: `sources/document-${index + 1}.json`,
    owner: 'Fixture content owner', rights: { read: true, reuse: true, redistribute: true, basis: 'Synthetic offline fixture permission only; no vendor-content license claim.' },
    classification: 'internal', freshness: { state: 'current', observedAt: '2026-09-11T00:00:00.000Z', expiresAt: '2026-09-12T00:00:00.000Z' },
  }))
  return {
    schemaVersion: 'pbc.process-pack/v1', id: 'standalone-pack', revision: 1, createdAt: nowText, mode: 'standalone',
    blueprints, sources,
    processes: blueprints.map((blueprint, index) => ({
      process: { id: `source-process-${index + 1}`, version: 1, name: blueprint.name, businessArea: index === 0 ? 'Workplace services' : 'Dynamics operations', ownerRole: 'Fixture steward', blueprintId: blueprint.id, outcome: { description: 'Prepare a complete human review brief.', metric: 'Review completeness', direction: 'increase' }, workflows: [] },
      sourceIds: [sources[index].id], sourceOwnership: 'local', sourceOwner: 'Fixture content owner', overlayOwner: 'Original overlay owner',
    })),
    parameters: [], references: [{ id: 'upstream-review', sourceId: sources[0].id, revision: '1', locator: 'references/review.json', kind: 'review', authority: 'reference-only' }], extensions: {},
  }
}

describe('isolated catalog release service', () => {
  let directory: string
  let store: BlueprintStore
  let repository: SqliteCatalogReleaseRepository
  let governanceRepository: SqliteGovernanceRepository
  let governance: GovernanceService
  let service: CatalogReleaseService
  let imported: StoredPackImport
  let sources: PackSource[]
  let actor: Principal
  let identities: Map<string, Principal>
  let now: Date
  let initializedAtStartup: boolean
  let sequence: number
  let externalCalls: MockInstance<typeof fetch>

  function currentProcess(workspaceId: string, processId: string): CatalogReleaseProcess | undefined {
    const process = store.getProcess(processId)
    const blueprint = process && store.getBlueprint(process.blueprintId)
    if (workspaceId !== 'fixture-workspace' || !process || !blueprint) return undefined
    return {
      context: { workspaceId, processId, processRevision: { version: process.version, contentHash: store.getProcessRevision(process.id, process.version)!.contentHash }, blueprintRevision: { blueprintId: blueprint.id, version: blueprint.version, revisionId: `${blueprint.id}:v${blueprint.version}`, contentHash: store.getBlueprintRevision(blueprint.id, blueprint.version)!.contentHash } },
      blueprint,
    }
  }

  function options(): Omit<CatalogReleaseServiceOptions, 'repository'> {
    return {
      mode: 'isolated-local', currentPrincipal: () => actor, currentProcess,
      currentSources: () => sources, currentReview: (workspaceId, processId, reviewId) => governance.inspectReview({ workspaceId, processId, reviewId }),
      clock: () => new Date(now),
    }
  }

  function release(): CatalogRelease {
    const contexts = imported.pack.processes.map(entry => currentProcess('fixture-workspace', entry.process.id)!.context)
    return {
      schemaVersion: 'pbc.catalog-release/v1', id: 'release-fixture', version: 1, previousContentHash: null, context: contexts[0],
      mode: 'standalone', sourceOwnership: 'local', sourceOwner: 'Fixture content owner', overlayOwner: 'Fixture local owner', sources: structuredClone(sources.filter(source => source.system === 'local')),
      entries: [
        { id: 'local-operations', sourceId: sources[0].id, sourceRecordId: 'request-root', name: 'Locally owned requests', parentIds: [] },
        { id: 'non-dynamics-request', sourceId: sources[0].id, sourceRecordId: 'request-review', name: 'Review an equipment request', parentIds: ['local-operations'] },
        { id: 'legacy-request', sourceId: sources[0].id, sourceRecordId: 'request-review-legacy', name: 'Retained legacy request reference', parentIds: ['local-operations'] },
        { id: 'dynamics-reference', sourceId: sources[1].id, sourceRecordId: 'dynamics-quality-10.10', name: 'Synthetic Dynamics quality reference', parentIds: [] },
      ],
      processReferences: [{ entryId: 'non-dynamics-request', context: contexts[0] }, { entryId: 'dynamics-reference', context: contexts[1] }],
      deprecations: [{ id: 'legacy-request', replacementIds: ['non-dynamics-request'], reason: 'Retain the original source ID; no automatic workflow replacement.' }],
      usageObservations: [{ entryId: 'non-dynamics-request', sourceId: sources[0].id, metric: 'process-reference-count', count: 1, kind: 'declared-observation', observedAt: nowText, evidenceLocator: 'fixtures/references.json', evidenceHash: `sha256:${hash(canonicalJson(contexts))}` }],
      authority: 'reference-only', executionClaim: 'not-inferred',
    }
  }

  function query(proposal: CatalogReleaseProposal) {
    return { workspaceId: proposal.release.context.workspaceId, processId: proposal.release.context.processId, catalogId: proposal.release.id, version: proposal.release.version }
  }

  function reviewCurrent() {
    const context = release().context
    actor = identities.get('maker')!
    const command = { workspaceId: context.workspaceId, processId: context.processId, expectedRevision: context.blueprintRevision, correlationId: 'fixture-review', idempotencyKey: `request-${++sequence}` }
    const task = governance.requestReview({ ...command, scope: 'process-acceptance', reason: 'Inspect the exact offline process, sources and retained controls.', expiresAt: expiry })
    actor = identities.get('reviewer')!
    const decision = governance.decideReview({ ...command, idempotencyKey: `decision-${sequence}`, reviewId: task.id, scope: task.scope, subjectHash: task.subjectHash, outcome: 'approved', reason: 'Independent human fixture review; no deployment or action permission.', expiresAt: expiry })
    return { task, decision }
  }

  function accepted() {
    const { task, decision } = reviewCurrent()
    actor = identities.get('maker')!
    const proposal = service.create({ release: release() })
    actor = identities.get('reviewer')!
    const request = { ...query(proposal), contentHash: proposal.contentHash, reviewId: task.id, decisionId: decision.id }
    const acceptance = service.approve(request)
    return { proposal, request, acceptance, task, decision }
  }

  beforeEach(async () => {
    externalCalls = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('External transport is forbidden in the isolated catalog fixture.'))
    directory = mkdtempSync(join(tmpdir(), 'pbc-catalog-release-'))
    store = new BlueprintStore(directory, [])
    initializedAtStartup = Boolean(store['database'].prepare("SELECT name FROM sqlite_master WHERE name = 'catalog_release_revisions'").get())
    const content = encodeProcessPack(standalonePack())
    imported = (await store.importPack(content, { namespace: 'catalog-fixture', localOwner: 'Fixture local owner', idempotencyKey: 'fixture-import', requestHash: hash(content) })).result
    sources = structuredClone(imported.pack.sources)
    now = new Date(nowText)
    sequence = 0
    const grant = { workspaceId: 'fixture-workspace', processIds: imported.pack.processes.map(entry => entry.process.id), sourceIds: [...sources.map(source => source.id), ...imported.pack.blueprints.flatMap(blueprint => blueprint.sources.map(source => source.id))] }
    identities = new Map<string, Principal>([
      ['maker', { id: 'maker', kind: 'human', authentication: 'isolated-local', grants: [{ ...grant, roles: ['reader', 'steward', 'process-reviewer'] }] }],
      ['reviewer', { id: 'reviewer', kind: 'human', authentication: 'isolated-local', grants: [{ ...grant, roles: ['reader', 'process-reviewer'] }] }],
      ['agent', { id: 'agent', kind: 'agent', authentication: 'isolated-local', grants: [{ ...grant, roles: ['reader', 'steward', 'process-reviewer'] }] }],
    ])
    actor = identities.get('maker')!
    governanceRepository = new SqliteGovernanceRepository(store['database'])
    governance = new GovernanceService({
      repository: governanceRepository, mode: 'isolated-local', identity: { current: () => actor, lookup: id => identities.get(id) }, clock: () => new Date(now),
      currentRevision: (workspaceId, processId) => {
        const current = currentProcess(workspaceId, processId)
        return current && { workspaceId, processId, revision: current.context.blueprintRevision, blueprint: current.blueprint }
      },
    })
    service = store.createCatalogReleaseService(options())
    repository = store['catalogReleases']!
  })

  afterEach(() => {
    vi.restoreAllMocks()
    store.close()
    rmSync(directory, { recursive: true, force: true })
  })

  it('initializes release tables only through the factory and denies missing, organization and production authority', () => {
    expect(initializedAtStartup).toBe(false)
    const input = { release: release() }
    for (const override of [{ mode: undefined }, { mode: 'production' as const }, { currentPrincipal: undefined }]) {
      expect(() => store.createCatalogReleaseService({ ...options(), ...override }).create(input)).toThrow('AUTHENTICATION_REQUIRED')
    }
    actor = { ...actor, authentication: 'organization' }
    expect(() => service.create(input)).toThrow('AUTHENTICATION_REQUIRED')
    expect(repository.latest(input.release.context.workspaceId, input.release.id)).toBeUndefined()
  })

  it('rejects request-supplied authors and retains immutable proposals without treating upstream review references as approval', async () => {
    const content = release()
    expect(() => service.create({ release: content, proposedBy: identities.get('reviewer') })).toThrow('INVALID_REQUEST')
    const proposal = service.create({ release: content })
    expect(proposal.contentHash).toBe(await catalogReleaseHash(content))
    expect(service.create({ release: content })).toEqual(proposal)
    expect(imported.pack.references[0]).toMatchObject({ kind: 'review', authority: 'reference-only' })
    expect(service.get(query(proposal))).toEqual({ proposal, authorization: 'not-transferred' })
    expect(() => service.exportRelease(query(proposal))).toThrow('REVIEW_REQUIRED')
    actor = identities.get('reviewer')!
    expect(() => service.approve({ ...query(proposal), contentHash: proposal.contentHash, reviewId: 'upstream-review', decisionId: 'upstream-decision' })).toThrow('REVIEW_REQUIRED')
    expect(repository.approval(proposal.release.context.workspaceId, proposal.release.id, 1)).toBeUndefined()
  })

  it('requires the independent actual governance reviewer, an exact hash and live review status', () => {
    const { proposal, request, acceptance, task, decision } = accepted()
    expect(acceptance).toMatchObject({ contentHash: proposal.contentHash, subjectHash: proposal.release.context.blueprintRevision.contentHash, reviewHash: governanceHash(governance.inspectReview({ workspaceId: task.workspaceId, processId: task.processId, reviewId: task.id }).task), decisionHash: governanceHash(decision), executionAuthorization: 'none' })
    expect(service.approve(request)).toEqual(acceptance)
    expect(() => service.approve({ ...request, contentHash: `sha256:${'f'.repeat(64)}` })).toThrow('HASH_MISMATCH')
    expect(() => service.approve({ ...request, reviewer: 'forged' })).toThrow('INVALID_REQUEST')
    actor = identities.get('agent')!
    expect(() => service.approve(request)).toThrow('HUMAN_REQUIRED')
    actor = identities.get('maker')!
    expect(() => service.approve(request)).toThrow('SELF_REVIEW')
    actor = { ...identities.get('reviewer')!, id: 'another-human' }
    expect(() => service.approve(request)).toThrow('REVIEW_REQUIRED')
    actor = identities.get('reviewer')!
    now = new Date(expiry)
    expect(() => service.approve(request)).toThrow('REVIEW_REQUIRED')
    expect(service.get(query(proposal)).acceptance).toEqual(acceptance)
    expect(() => service.exportRelease(query(proposal))).toThrow('REVIEW_REQUIRED')
  })

  it.each(['other-process', 'deployment-scope', 'superseded-revision'])('rejects a real but inapplicable %s governance decision', condition => {
    const context = release().processReferences[condition === 'other-process' ? 1 : 0].context
    const scope = condition === 'deployment-scope' ? 'deployment-permission' : 'process-acceptance'
    const command = { workspaceId: context.workspaceId, processId: context.processId, expectedRevision: context.blueprintRevision, correlationId: 'wrong-review', idempotencyKey: 'wrong-review-request' }
    const task = governance.requestReview({ ...command, scope, reason: 'Independent fixture review for a different scope or revision.', expiresAt: expiry })
    actor = structuredClone(identities.get('reviewer')!)
    actor.grants[0].roles.push('deployment-reviewer')
    const decision = governance.decideReview({ ...command, idempotencyKey: 'wrong-review-decision', reviewId: task.id, subjectHash: task.subjectHash, scope, outcome: 'approved', reason: 'Review only the supplied exact subject.', expiresAt: expiry })
    actor = identities.get('maker')!
    if (condition === 'superseded-revision') {
      const blueprint = store.getBlueprint(context.blueprintRevision.blueprintId)!
      store.saveEditedBlueprint({ ...blueprint, name: 'Changed after the independent review' })
    }
    const proposal = service.create({ release: release() })
    actor = identities.get('reviewer')!
    const request = { ...query(proposal), contentHash: proposal.contentHash, reviewId: task.id, decisionId: decision.id }
    expect(() => service.approve(request)).toThrow('REVIEW_REQUIRED')
    expect(() => store.createCatalogReleaseService({ ...options(), currentReview: undefined }).approve(request)).toThrow('REVIEW_REQUIRED')
    expect(repository.approval(request.workspaceId, request.catalogId, request.version)).toBeUndefined()
  })

  it('retains accepted and proposed revisions, deprecations and hashes across restart without automatic replacement', () => {
    const { proposal, acceptance, request } = accepted()
    actor = identities.get('maker')!
    const next: CatalogRelease = {
      ...proposal.release, version: 2, previousContentHash: proposal.contentHash,
      deprecations: [{ ...proposal.release.deprecations[0], replacementIds: ['local-operations'] }, { id: 'non-dynamics-request', replacementIds: ['local-operations'], reason: 'Proposed successor; review still required.' }],
    }
    const proposed = service.create({ release: next })
    expect(service.get(query(proposed)).acceptance).toBeUndefined()
    expect(() => service.create({ release: { ...next, deprecations: [] } })).toThrow('RELEASE_CONFLICT')
    actor = identities.get('reviewer')!
    expect(() => service.approve(request)).toThrow('RELEASE_CONFLICT')
    expect(service.get(query(proposal)).acceptance).toEqual(acceptance)
    store.close()
    store = new BlueprintStore(directory, [])
    service = store.createCatalogReleaseService(options())
    expect(service.get(query(proposal))).toEqual({ proposal, acceptance, authorization: 'not-transferred' })
    expect(service.get(query(proposed)).proposal).toEqual(proposed)
  })

  it('checks every referenced process and reader-scoped source grant before returning retained content', () => {
    const { proposal } = accepted()
    actor = structuredClone(identities.get('maker')!)
    const originalGrant = structuredClone(actor.grants[0])
    actor.grants = [{ ...originalGrant, sourceIds: [] }, { ...originalGrant, roles: ['steward'] }]
    expect(() => service.get(query(proposal))).toThrow('SOURCE_ACCESS_DENIED')
    actor.grants = [{ ...originalGrant, processIds: [proposal.release.context.processId] }]
    expect(() => service.get(query(proposal))).toThrow('FORBIDDEN')
    actor.grants = [originalGrant]
    expect(() => service.get({ ...query(proposal), workspaceId: 'another-workspace' })).toThrow('FORBIDDEN')
    expect(() => store.createCatalogReleaseService({ ...options(), currentProcess: undefined }).get(query(proposal))).toThrow('CURRENT_PROCESS_REQUIRED')
    expect(() => store.createCatalogReleaseService({ ...options(), currentSources: undefined }).get(query(proposal))).toThrow('SOURCE_ACCESS_DENIED')
  })

  it('keeps read, reuse and redistribution separate and never exports acceptance or private bindings', () => {
    sources[0].rights.redistribute = false
    const { proposal } = accepted()
    expect(service.get(query(proposal)).proposal.release.sources[0].rights.redistribute).toBe(false)
    expect(() => service.exportRelease(query(proposal))).toThrow('SHARE_DENIED')
    sources[0].rights.redistribute = true
    expect(() => service.exportRelease(query(proposal))).toThrow('STALE_SOURCE')
    sources[0].rights.read = false
    expect(() => service.get(query(proposal))).toThrow('SOURCE_ACCESS_DENIED')
    expect(repository.get(proposal.release.context.workspaceId, proposal.release.id, 1)).toEqual(proposal)
  })

  it.each(['unavailable', 'stale', 'deleted', 'revoked'] as const)('blocks dependent use on source %s while retaining original revisions', state => {
    const { proposal, acceptance, request } = accepted()
    sources[0].freshness.state = state
    expect(() => service.approve(request)).toThrow('SOURCE_ACCESS_DENIED')
    expect(() => service.exportRelease(query(proposal))).toThrow('SOURCE_ACCESS_DENIED')
    expect(repository.get(proposal.release.context.workspaceId, proposal.release.id, 1)).toEqual(proposal)
    expect(repository.approval(proposal.release.context.workspaceId, proposal.release.id, 1)).toEqual(acceptance)
  })

  it('isolates unrelated BPM outages and rejects changed source versions and process pins without replacing accepted content', () => {
    const { proposal, request } = accepted()
    sources.push({ ...structuredClone(sources[0]), id: 'optional-bpm-source', system: 'bpm', freshness: { ...sources[0].freshness, state: 'unavailable' } })
    const portable = validateCatalogRelease(service.exportRelease(query(proposal)))
    expect(portable).toEqual(proposal.release)
    expect(portable).not.toHaveProperty('approvedBy')
    expect(portable).not.toHaveProperty('reviewId')
    sources[0].revision = 'upstream-v2'
    expect(() => service.approve(request)).toThrow('STALE_SOURCE')
    expect(service.get(query(proposal)).proposal).toEqual(proposal)
    sources[0] = structuredClone(proposal.release.sources[0])
    const process = store.getProcess(proposal.release.context.processId)!
    store.saveProcess({ ...process, ownerRole: 'New process revision' })
    expect(() => service.approve(request)).toThrow('STALE_REVISION')
    expect(service.get(query(proposal)).proposal).toEqual(proposal)
  })

  it.each(['catalog_release_revisions', 'catalog_release_approvals'])('enforces append-only %s even against replacement SQL', table => {
    const { proposal, acceptance } = accepted()
    const database = store['database']
    expect(() => database.exec(`UPDATE ${table} SET record = record`)).toThrow('immutable')
    expect(() => database.exec(`DELETE FROM ${table}`)).toThrow('immutable')
    expect(() => database.exec(`INSERT OR REPLACE INTO ${table} SELECT * FROM ${table}`)).toThrow('cannot be replaced')
    expect(service.get(query(proposal))).toEqual({ proposal, acceptance, authorization: 'not-transferred' })
  })

  it('rolls back partial release acceptance writes without losing the outer transaction or real governance review', () => {
    const { task, decision } = reviewCurrent()
    actor = identities.get('maker')!
    const proposal = service.create({ release: release() })
    actor = identities.get('reviewer')!
    const request = { ...query(proposal), contentHash: proposal.contentHash, reviewId: task.id, decisionId: decision.id }
    const database = store['database']
    database.exec(`
      CREATE TRIGGER reject_catalog_acceptance BEFORE INSERT ON catalog_release_approvals
      BEGIN
        INSERT INTO metadata (key, value) VALUES ('catalog-acceptance-partial', 'discarded');
        SELECT RAISE(FAIL, 'Injected catalog acceptance failure');
      END;
    `)
    governanceRepository.transaction(() => {
      database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('catalog-outer', 'retained')
      expect(() => service.approve(request)).toThrow('Injected catalog acceptance failure')
      expect(database.isTransaction).toBe(true)
      expect(database.prepare("SELECT value FROM metadata WHERE key = 'catalog-acceptance-partial'").get()).toBeUndefined()
      expect(repository.approval(request.workspaceId, request.catalogId, request.version)).toBeUndefined()
      expect(governance.inspectReview({ workspaceId: task.workspaceId, processId: task.processId, reviewId: task.id }).task.status).toBe('approved')
      database.exec('DROP TRIGGER reject_catalog_acceptance')
      expect(service.approve(request).decisionId).toBe(decision.id)
    })
    expect(database.prepare("SELECT value FROM metadata WHERE key = 'catalog-outer'").get()?.value).toBe('retained')
    expect(service.get(query(proposal)).acceptance?.decisionId).toBe(decision.id)
  })

  it('proves the end-to-end standalone lifecycle through real import, revisions, governance, release and isolated author completion only', async () => {
    const processId = imported.pack.processes[0].process.id
    const baseline = store.getBlueprint(imported.pack.blueprints[0].id)!
    const baselineProcess = store.getProcess(processId)!
    expect(imported.authority).toBe('draft-only')
    expect(imported.pack.sources.every(source => source.system === 'local')).toBe(true)
    expect(imported.lineage).toMatchObject({ packId: 'standalone-pack', revision: 1 })
    expect(imported.pack.processes.map(entry => entry.sourceOwnership)).toEqual(['local', 'local'])
    expect(imported.pack.processes[0].overlayOwner).toBe('Fixture local owner')
    expect(baseline.sources.some(source => source.text.includes('equipment request'))).toBe(true)
    const edited = store.saveEditedBlueprint({ ...baseline, name: 'Retained document review revision' })
    const process = store.saveProcess({ ...baselineProcess, businessArea: 'Standalone document intake' })
    expect(edited.version).toBe(2)
    expect(process.version).toBe(2)
    expect(store.getBlueprintRevision(baseline.id, 1)?.snapshot).toEqual(baseline)
    expect(store.getProcessRevision(processId, 1)?.snapshot).toEqual(baselineProcess)
    expect(edited.sources).toEqual(baseline.sources)
    expect(edited.reviewStatus).toBe('draft')

    const { proposal, acceptance, task, decision } = accepted()
    expect(task.requestedBy.id).toBe('maker')
    expect(decision.reviewer.id).toBe('reviewer')
    expect(acceptance.subjectHash).toBe(governanceHash(edited))
    expect(acceptance.revision).toEqual(proposal.release.context.blueprintRevision)
    expect(proposal.release.processReferences).toHaveLength(2)
    expect(proposal.release.entries.find(entry => entry.id === 'dynamics-reference')?.sourceRecordId).toBe('dynamics-quality-10.10')
    expect(proposal.release.sources).toEqual(imported.pack.sources)
    expect(proposal.release.deprecations).toMatchObject([{ id: 'legacy-request', replacementIds: ['non-dynamics-request'] }])
    expect(proposal.release.usageObservations[0]).toMatchObject({ count: 1, kind: 'declared-observation', metric: 'process-reference-count' })
    const exported = service.exportRelease(query(proposal))
    expect(validateCatalogRelease(exported)).toEqual(proposal.release)
    expect(exported).not.toContain(acceptance.decisionId)
    expect(exported).not.toContain('isolated-local')

    const target = TEST_WORKFLOW_URL.replace(/2$/, '7')
    const author: StudioAuthor = { accessValidation: 'at-authoring', create: vi.fn(async (plan, context) => {
      expect(plan).toMatchObject({ kind: 'tool-free-review-draft', execute: false, publish: false, processVersion: 2, blueprintVersion: 2 })
      const configured = new URL(TEST_WORKFLOW_URL)
      const observedAt = new Date()
      const isolatedEvidence = {
        state: 'verified' as const, source: 'catalog-release-isolated-access-fixture',
        targetScope: targetScopeSchema.parse({ origin: configured.origin, environmentId: configured.pathname.split('/')[2], tenantId: null }),
        observedAt: observedAt.toISOString(), validUntil: new Date(observedAt.getTime() + 30_000).toISOString(),
      }
      context.beforeCreate({
        listingUrl: TEST_WORKFLOW_URL.replace(/\/flows\/[^/]+$/, '/workflows'),
        authentication: { ...isolatedEvidence, permission: 'authentication' },
        authorization: { ...isolatedEvidence, permission: 'create-review-draft' },
      })
      context.onCreated(target)
      context.onStage('Isolated fixture readback; no browser, publication or execution')
      return { url: target, name: plan.name, kind: plan.kind, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), verified: true, createdAt: nowText }
    }) }
    const worker = new StudioDraftWorker(store, author, { workflowUrl: TEST_WORKFLOW_URL, browserEndpoint: 'http://127.0.0.1:1' }, 5000)
    try {
      const request = { processId, processVersion: process.version, blueprintVersion: edited.version }
      expect(worker.preflight(request)).toMatchObject({ accessValidation: 'at-authoring', readiness: { authentication: 'unknown', authorization: 'unknown', executed: 'unknown' } })
      const job = worker.enqueue(request)
      await worker.waitForIdle()
      expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'succeeded', workflowUrl: target, processVersion: 2, blueprintVersion: 2 })
      expect(author.create).toHaveBeenCalledTimes(1)
      expect(store.getProcess(processId)?.workflows).toMatchObject([{ url: target, blueprintVersion: 2, lifecycle: 'draft' }])
      expect(store.getProcessRevision(processId, 3)?.origin).toBe('native-link')
      const history = store.getProcessHistory(processId)
      expect(history.executionClaim).toBe('NOT_INFERRED')
      expect(history.artifacts).toHaveLength(1)
      const artifact = history.artifacts[0]
      expect(artifact.artifactUrl).toBe(target)
      expect(artifact.manifest.blueprint).toEqual({ id: edited.id, version: 2, contentHash: proposal.release.context.blueprintRevision.contentHash })
      expect(artifact.manifest.process).toEqual({ id: processId, version: 2, contentHash: proposal.release.context.processRevision.contentHash })
      expect(artifact.manifest.manifestHash).toMatch(/^[a-f0-9]{64}$/)
      expect(artifact.snapshot.blueprint).toEqual(edited)
      const controls = edited.nodes.filter(node => ['approval', 'rule', 'action', 'read'].includes(node.kind)).map(node => node.id)
      expect(controls.length).toBeGreaterThan(0)
      expect(artifact.snapshot.plan.unconfiguredNodeIds).toEqual(expect.arrayContaining(controls))
      expect(artifact.manifest.expectedArtifact.agents.every(agent => agent.toolCount === 0 && !agent.webSearch && !agent.humanAssistance)).toBe(true)
      expect(artifact.manifest).not.toHaveProperty('executionAuthorization')
      expect(service.get(query(proposal))).toEqual({ proposal, acceptance, authorization: 'not-transferred' })
      expect(externalCalls).not.toHaveBeenCalled()
    } finally { await worker.close() }
  })
})