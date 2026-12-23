import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseMatchedReviewInspection, parseReviewDecisionCommand, reviewServiceStatusSchema } from '../src/components/ReviewQueueView.js'
import { blueprintJsonSchema, parseRequirementDocument, validateBlueprint } from '../src/domain/blueprint.js'
import { buildStudioDraftHistory, generationArtifactSchema, generationPreflightSchema, targetScopeSchema } from '../src/domain/capabilities.js'
import { initialProcessCatalog } from '../src/domain/process-catalog.js'
import { createQualityRecoveryConfiguration, createRecoveryScenarioInstance } from '../src/domain/decision-lab.js'
import { createSyntheticEconomicsInput } from '../src/domain/economics.js'
import { createSyntheticModelOptimizationInput } from '../src/domain/model-optimization.js'
import { outcomePlanHistorySchema, outcomePlanSaveResultSchema, outcomePreviewSchema, outcomeReviewHandoffSchema, SCORECARD_LIMITS, type OutcomePlan } from '../src/domain/outcomes.js'
import { createSyntheticProcessDesignFixture } from '../src/domain/process-design.js'
import { createSampleAgentInventoryFixture, createSampleAgentReuseRequirements, sampleAgentInventorySourceIds } from '../src/domain/agent-inventory.js'
import { encodeProcessPack, PACK_LIMITS, PortableLimitError, type ProcessPack } from '../src/domain/process-packs.js'
import type { Principal, GovernanceRole, RevisionReference } from '../src/domain/governance.js'
import { seedScenario } from '../src/domain/recovery.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { studioDraftJobSchema } from '../src/domain/studio-draft.js'
import { createApp, type AppOptions, type AppRuntime } from './app.js'
import { governanceHash, GovernanceService } from './governance.js'
import { MAX_JSON_BYTES } from './validation.js'
import { LOCAL_WORKSPACE_ID, MAX_AUTOMATION_JSON_BYTES, MAX_PACK_JSON_BYTES, type TrustedWorkspaceRequest } from './workspace-routes.js'
import { AUTOMATION_LIMITS, WDL_SCHEMA } from './automation-import.js'
import { BlueprintStore, PackImportError } from './store.js'
import { TEST_WORKFLOW_URL } from './test-fixtures.js'
import { probeStudioDraftAccess, StudioDraftTarget, type StudioAuthor } from './studio-author.js'
import type { EvidenceCase, EvidenceEventInput } from './evidence.js'

const domain = { blueprintJsonSchema, getSeedBlueprints, seedScenario, validateBlueprint }

function packFixture(): ProcessPack {
  const at = '2026-09-11T00:00:00.000Z'
  const blueprint = { ...parseRequirementDocument('Equipment', '1. Read the policy\n2. Check the request'), createdAt: at, reviewStatus: 'reviewed' as const }
  return {
    schemaVersion: 'pbc.process-pack/v1', id: 'source-pack', revision: 2, createdAt: at, mode: 'standalone', blueprints: [blueprint],
    processes: [{ process: { id: 'source-process', version: 3, name: 'Equipment', businessArea: 'Operations', ownerRole: 'Original owner', blueprintId: blueprint.id, workflows: [], outcome: { description: 'Complete requests', metric: 'Review time', direction: 'reduce' } }, sourceIds: ['source-1'], sourceOwnership: 'local', sourceOwner: 'Original owner', overlayOwner: 'Original owner' }],
    sources: [{ id: 'source-1', system: 'local', artifactId: 'supplied-policy', revision: '2', contentHash: `sha256:${'a'.repeat(64)}`, locator: 'policy.json', owner: 'Original owner', rights: { read: true, reuse: true, redistribute: true, basis: 'Supplied synthetic declaration' }, classification: 'internal', freshness: { state: 'current', observedAt: at, expiresAt: '2026-12-01T00:00:00.000Z' } }],
    parameters: [], references: [{ id: 'review-ref', sourceId: 'source-1', revision: '2', locator: 'review.json', kind: 'review', authority: 'reference-only' }], extensions: {},
  }
}

describe('workspace API integration', () => {
  let directory: string
  let runtime: AppRuntime
  let server: Server
  let port: number

  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'pbc-workspace-api-')) })
  afterEach(async () => {
    if (server?.listening) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
    await runtime?.close()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    rmSync(directory, { recursive: true, force: true })
  })

  async function start(options: AppOptions = {}) {
    runtime = createApp(domain, { ...options, dataDirectory: directory, env: options.env ?? {} })
    server = createServer(runtime.app)
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  }

  function send(path: string, body?: unknown, headers: Record<string, string> = {}) {
    return new Promise<{ status: number; data: any; text: string }>((resolve, reject) => {
      const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
      const request = httpRequest({
        hostname: '127.0.0.1', port, path, method: payload === undefined ? 'GET' : 'POST',
        headers: { Host: `127.0.0.1:${runtime.configuration.port}`, Connection: 'close', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      }, response => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve({ status: response.statusCode!, data: text ? JSON.parse(text) : undefined, text })
        })
      })
      request.setTimeout(10000, () => request.destroy(new Error('Test request deadline exceeded')))
      request.on('error', reject)
      request.end(payload)
    })
  }

  it('lists and retrieves immutable snapshots, and reverts only from the exact current version', async () => {
    await start()
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    for (const [kind, original, savePath] of [
      ['blueprints', blueprint, '/api/blueprints'],
      ['processes', process, '/api/process-catalog'],
    ] as const) {
      const root = `/api/${kind}/${original.id}`
      const first = await send(`${root}/revisions/1`)
      expect(first.status).toBe(200)
      expect(first.data.snapshot).toEqual(original)
      expect((await send(savePath, { ...original, name: 'Changed name' })).status).toBe(200)
      expect((await send(`${root}/revisions`)).data).toMatchObject({ currentVersion: 2, firstAvailableVersion: 1, earlierHistory: 'none', page: { limit: 50, offset: 0, total: 2, hasMore: false } })
      const request = { targetVersion: 1, expectedCurrentVersion: 2, changeReason: 'Restore retained snapshot' }
      const reverted = await send(`${root}/revert`, request)
      expect(reverted.status).toBe(201)
      expect(reverted.data).toMatchObject({ name: original.name, version: 3 })
      if (kind === 'blueprints') expect(reverted.data.reviewStatus).toBe('draft')
      expect((await send(`${root}/revisions/1`)).data).toEqual(first.data)
      expect((await send(`${root}/revisions/3`)).data).toMatchObject({ parentVersion: 2, revertedFromVersion: 1, origin: 'revert', authorIdentity: null })
      expect((await send(`${root}/revert`, request)).status).toBe(409)
      expect((await send(`${root}/revisions`)).data.revisions).toHaveLength(3)
      const middle = await send(`${root}/revisions?workspaceId=local&limit=1&offset=1`)
      expect(middle.status).toBe(200)
      expect(middle.data).toMatchObject({
        id: original.id, currentVersion: 3, firstAvailableVersion: 1, earlierHistory: 'none', revisions: [{ version: 2 }],
        page: { limit: 1, offset: 1, total: 3, hasMore: true },
      })
      const last = await send(`${root}/revisions?limit=100&offset=2`)
      expect(last.status).toBe(200)
      expect(last.data).toMatchObject({ revisions: [{ version: 3 }], page: { limit: 100, offset: 2, total: 3, hasMore: false } })
      const empty = await send(`${root}/revisions?offset=100000`)
      expect(empty.status).toBe(200)
      expect(empty.data).toEqual({
        id: original.id, currentVersion: 3, firstAvailableVersion: 1, earlierHistory: 'none', revisions: [],
        page: { limit: 50, offset: 100_000, total: 3, hasMore: false },
      })
    }
  })

  it('rejects invalid, ambiguous, and out-of-scope revision pagination on both routes', async () => {
    await start()
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    for (const root of [`/api/blueprints/${blueprint.id}`, `/api/processes/${process.id}`]) {
      for (const query of [
        'limit=0', 'limit=-1', 'limit=101', 'limit=1.5', 'limit=01', 'limit=1e1', 'limit=', 'limit=NaN', 'limit=Infinity',
        'offset=-1', 'offset=100001', 'offset=0.5', 'offset=01', 'offset=1e1', 'offset=',
        'limit=1&limit=2', 'offset=0&offset=1', 'workspaceId=other', 'principal=admin',
      ]) {
        const response = await send(`${root}/revisions?${query}`)
        expect(response.status, `${root}: ${query}`).toBe(422)
        expect(response.data.code).toBe('INVALID_REQUEST')
      }
    }
    expect((await send('/api/blueprints/missing/revisions?limit=1&offset=100000')).status).toBe(404)
    expect((await send('/api/processes/missing/revisions?limit=1&offset=100000')).status).toBe(404)
  })

  it('rejects malformed IDs, ambiguous versions, spoof fields, and requests outside the local JSON boundary', async () => {
    await start()
    const root = `/api/blueprints/${getSeedBlueprints()[0].id}`
    for (const version of ['0', '-1', '01', '1e0', '1.0', '1x', '9007199254740992']) {
      expect((await send(`${root}/revisions/${version}`)).status).toBe(404)
    }
    expect((await send('/api/blueprints/bad%2Fid/revisions')).status).toBe(404)
    expect((await send(`${root}/revert`, { targetVersion: 1, expectedCurrentVersion: 1, changeReason: 'test', principal: 'admin' })).status).toBe(422)
    expect((await send(`${root}/revert`, '{')).status).toBe(400)
    expect((await send(`${root}/revert`, { text: 'x'.repeat(MAX_JSON_BYTES) })).status).toBe(413)
    expect((await send(`${root}/revisions`, undefined, { Host: 'attacker.test' })).status).toBe(403)
    expect((await send(`${root}/revert`, {}, { Origin: 'https://attacker.test' })).status).toBe(403)
    expect((await send(`${root}/revert`, {}, { Authorization: 'Bearer fake' })).status).toBe(400)
    expect((await send(`${root}/revert`, {}, { 'Content-Type': 'text/plain' })).status).toBe(415)
    expect((await send(`${root}/revisions`)).data.revisions).toHaveLength(1)
  })

  it('previews supplied scorecard evidence without granting identity, persisting cases or weakening the ledger', async () => {
    await start()
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    const context = (await send(`/api/processes/${process.id}/context`)).data
    const before = (await send('/api/process-catalog')).data
    const window = { start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' }
    const plan: OutcomePlan = {
      schemaVersion: 1, kind: 'outcome-measurement-plan', status: 'draft', context, ownerId: 'outcome-owner', populationId: 'quality-incidents', baselineReview: 'required',
      baselineWindow: { start: '2026-08-01T00:00:00Z', end: '2026-09-01T00:00:00Z' }, window,
      metrics: [{ id: 'duration', label: 'Recovery plan cycle time', purpose: 'cycle-time', unit: { dimension: 'duration', unit: 'minutes' }, direction: 'decrease', baseline: 10, baselineSourceId: 'baseline-source', baselineSampleSize: 20, target: 5 }],
    }
    const evidenceCase: EvidenceCase = {
      schemaVersion: 1, kind: 'case', id: 'preview-case', context, correlationId: 'preview-correlation', native: null, policy: null, testRevision: null,
      ownerId: plan.ownerId, createdAt: '2026-09-11T12:00:00Z', window,
      metrics: [{ id: 'duration', unit: plan.metrics[0].unit, window, ownerId: plan.ownerId, baseline: { value: null, provenance: null }, direction: 'decrease' }],
      provenance: { kind: 'captured', sourceId: 'capture', sourceRevision: 'capture-1', contentHash: 'a'.repeat(64), recordedAt: '2026-09-11T12:00:00Z', ownerId: plan.ownerId },
      access: { scopeId: 'preview', sourceIds: ['capture'], requiredRoles: ['reader'] },
    }
    const fixture = { schemaVersion: 1, kind: 'evidence-fixture', cases: [evidenceCase], events: [] }
    const content = JSON.stringify({ schemaVersion: 1, kind: 'scorecard-evidence-import', context, populationId: plan.populationId, fixture })
    const path = `/api/processes/${process.id}/outcomes/preview`
    const response = await send(path, { plan, content, suppliedSanitized: true })
    expect(response.status).toBe(200)
    expect(outcomePreviewSchema.parse(response.data)).toMatchObject({ persisted: false, actorAuthenticated: false, status: 'imported-unverified', realizedRoi: null, coverage: { cases: 1, eligibleCases: 0 } })
    expect(response.data.metrics[0]).toMatchObject({ importedMean: null, targetMetInImportedSample: null })
    const padded = `${content}${' '.repeat(SCORECARD_LIMITS.bytes - Buffer.byteLength(content, 'utf8'))}`
    expect(padded.length).toBeGreaterThan(100_000)
    expect((await send(path, { plan, content: padded, suppliedSanitized: true })).status).toBe(200)
    expect((await send(path, { plan, content: `${padded} `, suppliedSanitized: true })).status).toBe(422)
    expect((await send('/api/process-catalog')).data).toEqual(before)
    expect((await send('/api/evidence/fixtures', fixture)).status).toBe(401)
    expect(await send(`/api/processes/${process.id}/evidence`)).toMatchObject({ status: 403, data: { code: 'ACCESS_DENIED' } })
    expect((await send(path, { plan, content, suppliedSanitized: false })).status).toBe(422)
    expect((await send(path, { plan: { ...plan, status: 'approved' }, content, suppliedSanitized: true })).status).toBe(422)
    expect((await send(path, { plan: { ...plan, context: { ...context, processRevision: { ...context.processRevision, version: 2 } } }, content, suppliedSanitized: true })).status).toBe(409)
    expect((await send(path, { plan, content, suppliedSanitized: true }, { Origin: 'https://attacker.test' })).status).toBe(403)
  })

  it('previews only exact-source bounded purchase pilot plans without granting execution or persisting changes', async () => {
    await start()
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    const blueprint = getSeedBlueprints().find(blueprint => blueprint.id === process.blueprintId)!
    const action = blueprint.nodes.find(node => node.kind === 'action')!
    const saved = await send('/api/blueprints', { ...blueprint, nodes: [...blueprint.nodes, { ...action, id: 'pilot-line' }], edges: [...blueprint.edges.map(edge => edge.from === action.id ? { ...edge, from: 'pilot-line' } : edge), { id: 'pilot-header-line', from: action.id, to: 'pilot-line' }] })
    expect(saved.status).toBe(200)
    const context = (await send(`/api/processes/${process.id}/context`)).data
    const path = `/api/processes/${process.id}/purchase-pilot/preview`
    const request = { context, case: { company: 'USMF', operation: 'prepare-purchase-order', caseReference: 'PBC-USMF-PO-20260913-01', vendorAccount: 'US-101', itemNumber: 'T0004', color: 'Black', quantity: 1, unit: 'ea', site: '2', warehouse: '21', externalCommunications: false },
      binding: { environmentUrl: 'https://pilot.operations.dynamics.com/', scopeNodeId: blueprint.nodes.find(node => node.kind === 'approval')!.id, headerNodeId: action.id, lineNodeId: 'pilot-line', readbackNodeId: blueprint.nodes.find(node => node.kind === 'read')!.id, headerEntity: 'PurchaseOrderHeadersV2', lineEntity: 'PurchaseOrderLinesV2', metadataObservedAt: '2026-09-13T16:59:15.531Z' } }
    const before = (await send('/api/process-catalog')).data
    const response = await send(path, request)
    expect(response.status).toBe(200)
    expect(response.data).toMatchObject({ context, case: request.case, status: 'configuration-unverified', actorAuthenticated: false, persisted: false, externalCalls: 0, executionClaim: 'NOT_INFERRED' })
    expect(response.data.planHash).toBe(governanceHash(response.data.plan))
    expect(response.data.caseHash).toBe(governanceHash(request.case))
    expect((await send('/api/process-catalog')).data).toEqual(before)
    expect((await send(path, { ...request, case: { ...request.case, externalCommunications: true } })).status).toBe(422)
    expect((await send(path, { ...request, binding: { ...request.binding, headerNodeId: 'not-a-node' } })).status).toBe(422)
    expect((await send(path, { ...request, principal: 'owner' })).status).toBe(422)
    expect((await send(path, { ...request, context: { ...context, blueprintRevision: { ...context.blueprintRevision, version: blueprint.version } } })).status).toBe(409)
    expect((await send(path, request, { Origin: 'https://untrusted.test' })).status).toBe(403)
    expect((await send('/api/evidence/fixtures', { cases: [], events: [] })).status).toBe(401)
  })

  it('persists draft outcome plans and returns exact revision history and an unapproved review handoff', async () => {
    await start()
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    const context = (await send(`/api/processes/${process.id}/context`)).data
    const path = `/api/processes/${process.id}/outcome-plans`
    const query = `?processVersion=${process.version}&blueprintVersion=${context.blueprintRevision.version}`
    const plan: OutcomePlan = { schemaVersion: 1, kind: 'outcome-measurement-plan', status: 'draft', context, ownerId: 'process-owner', populationId: 'quality-cases', baselineReview: 'required',
      baselineWindow: { start: '2026-08-01T00:00:00Z', end: '2026-09-01T00:00:00Z' }, window: { start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' },
      metrics: [{ id: 'duration', label: 'Plan cycle time', purpose: 'cycle-time', unit: { dimension: 'duration', unit: 'minutes' }, direction: 'decrease', baseline: null, baselineSourceId: null, baselineSampleSize: null, target: 5 }] }
    const request = { plan, expectedVersion: 0, requestId: 'request-one', changeReason: 'Initial draft' }
    expect(outcomePlanHistorySchema.parse((await send(path + query)).data)).toMatchObject({ current: null, currentVersion: 0, revisions: [] })
    const first = await send(path, request)
    expect(first.status).toBe(201)
    const saved = outcomePlanSaveResultSchema.parse(first.data)
    expect(saved.revision).toMatchObject({ version: 1, parentVersion: null, authorIdentity: null, authority: 'local-draft', plan })
    expect(await send(path, request)).toMatchObject({ status: 200, data: { revision: saved.revision, replayed: true } })
    expect((await send(path, { ...request, requestId: 'another-request' })).status).toBe(409)
    expect((await send(path, { ...request, requestId: 'new-request', expectedVersion: 1, plan: { ...plan, status: 'approved' } })).status).toBe(422)
    expect((await send(path, request, { Origin: 'https://untrusted.test' })).status).toBe(403)
    const second = await send(path, { ...request, expectedVersion: 1, requestId: 'request-two', plan: { ...plan, metrics: [{ ...plan.metrics[0], target: 3 }] } })
    expect(second.status).toBe(201)
    expect(outcomePlanHistorySchema.parse((await send(`${path}${query}&limit=1&offset=1`)).data)).toMatchObject({ currentVersion: 2, revisions: [saved.revision], page: { limit: 1, total: 2, offset: 1, hasMore: false } })
    const handoff = await send(`${path}/review-handoff`, { context, version: 1, proposedReviewerId: 'reviewer' })
    expect(handoff.status).toBe(200)
    expect(outcomeReviewHandoffSchema.parse(handoff.data)).toMatchObject({ revision: saved.revision, status: 'awaiting-human-review', businessApproval: 'NOT_GRANTED', actorAuthenticated: false })
    expect(handoff.data.checks.every((check: { status: string }) => check.status === 'pending')).toBe(true)
    for (const suffix of ['', `${query}&limit=51`, `${query}&limit=1&limit=2`, `${query}&offset=-1`]) expect((await send(path + suffix)).status).toBe(422)
    await send('/api/process-catalog', { ...process, ownerRole: 'Changed process owner' })
    expect((await send(path + query)).data.currentVersion).toBe(2)
    expect(await send(path, request)).toMatchObject({ status: 200, data: { revision: saved.revision, replayed: true } })
    expect((await send(path, { ...request, requestId: 'stale-request', expectedVersion: 2 })).status).toBe(409)
    expect((await send(`${path}/review-handoff`, { context, version: 1, proposedReviewerId: 'reviewer' })).status).toBe(409)
    expect((await send('/api/evidence/fixtures', { cases: [], events: [] })).status).toBe(401)
  })

  it('exposes honest unavailable status and denies default identities for every governed write', async () => {
    await start()
    for (const family of ['workspace', 'governance', 'agent-inventory', 'evidence']) {
      expect((await send(`/api/${family}/status`)).data).toMatchObject({ authenticated: false, status: 'unavailable', mode: 'isolated-local' })
    }
    for (const path of ['governance/reviews', 'governance/decisions', 'governance/delegations', 'governance/source-proposals', 'governance/observations', 'governance/policies', 'governance/policies/disable', 'governance/actions', 'governance/actions/execute', 'governance/actions/reconcile', 'agent-inventory/fixtures', 'agent-inventory/shortlist', 'agent-inventory/mappings', 'agent-inventory/reverse-impact', 'evidence/fixtures']) {
      const response = await send(`/api/${path}`, { principal: 'human-admin', roles: ['steward'] }, { 'X-Principal': 'admin', 'X-Workspace-Id': 'local' })
      expect(response.status, path).toBe(401)
      expect(response.data.code).toBe('AUTHENTICATION_REQUIRED')
    }
  })

  it('advertises governance availability only for a valid trusted test principal', async () => {
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    const reviewer: Principal = { id: 'status-reviewer', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'process-reviewer'], sourceIds: [] }] }
    let actor: unknown = reviewer
    await start({ TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => actor as Principal | undefined, lookup: () => undefined } }) } } })
    const unavailable = { mode: 'isolated-local', status: 'unavailable', authenticated: false, organizationAuthentication: 'unconfigured', writes: 'denied-by-default', liveAdapters: false }
    expect(await send('/api/governance/status')).toMatchObject({ status: 200, data: { ...unavailable, status: 'available', authenticated: true, writes: 'test-fixture-only' } })
    for (const family of ['workspace', 'evidence', 'agent-inventory']) {
      expect((await send(`/api/${family}/status`)).data).toEqual(unavailable)
    }
    for (const invalid of [undefined, { ...reviewer, authentication: 'organization' }, { ...reviewer, id: '' }, { ...reviewer, grants: 'reader' }]) {
      actor = invalid
      expect((await send('/api/governance/status', undefined, { 'X-Principal': reviewer.id, 'X-Roles': 'reader,process-reviewer', 'X-Workspace-Id': 'local' })).data).toEqual(unavailable)
    }
    actor = reviewer
    vi.stubEnv('NODE_ENV', 'production')
    expect((await send('/api/governance/status')).data).toEqual(unavailable)
  })

  it('forwards only declared governance options while keeping unrelated request dependencies separate', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const actor: Principal = { id: 'composition-reader', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader'], sourceIds: blueprint.sources.map(source => source.id) }] }
    const trusted: TrustedWorkspaceRequest = {
      identity: { current: () => actor, lookup: id => id === actor.id ? actor : undefined },
      clock: () => new Date('2026-09-11T12:00:00Z'),
      sourceRevision: vi.fn<NonNullable<TrustedWorkspaceRequest['sourceRevision']>>(),
      sourceImpact: vi.fn<NonNullable<TrustedWorkspaceRequest['sourceImpact']>>(),
      actionVersions: vi.fn<NonNullable<TrustedWorkspaceRequest['actionVersions']>>(),
      authorizeEvidence: vi.fn(() => false), verifyIndependent: vi.fn(() => false), processReview: vi.fn(() => false),
      decisionFixture: vi.fn<NonNullable<TrustedWorkspaceRequest['decisionFixture']>>(),
    }
    const composed = vi.spyOn(BlueprintStore.prototype, 'createWorkspaceServices')
    await start({ TEST_ONLY: { workspace: { resolveRequest: () => trusted } } })
    expect((await send(`/api/processes/${process.id}/governance`)).status).toBe(200)
    const options = composed.mock.calls[0][0]
    expect(Object.keys(options.governance).sort()).toEqual(['mode', 'identity', 'currentRevision', 'clock', 'sourceRevision', 'sourceImpact', 'actionVersions', 'actionAdapter'].sort())
    expect(options.governance).toMatchObject({
      mode: 'isolated-local', clock: trusted.clock, sourceRevision: trusted.sourceRevision, sourceImpact: trusted.sourceImpact, actionVersions: trusted.actionVersions,
    })
    expect(options.governance.identity).not.toBe(trusted.identity)
    expect(options.governance.identity?.current()).toEqual(actor)
    expect(options.governance.identity?.lookup(actor.id)).toEqual(actor)
    expect(options.evidence.verifyIndependent).toBe(trusted.verifyIndependent)
    expect(options.evidence.processReview).toBe(trusted.processReview)
    expect(trusted.decisionFixture).not.toHaveBeenCalled()
  })

  it('composes request-local reviewers over stored revisions and retains exact command replay and ACL decisions', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const maker: Principal = { id: 'maker', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward'], sourceIds: blueprint.sources.map(source => source.id) }] }
    const reviewer: Principal = { ...maker, id: 'reviewer', grants: [{ ...maker.grants[0], roles: ['reader', 'process-reviewer'] }] }
    await start({ TEST_ONLY: { workspace: { resolveRequest(request) {
      const actor = request.path === '/api/governance/decisions' ? reviewer : maker
      return { identity: { current: () => actor, lookup: id => [maker, reviewer].find(candidate => candidate.id === id) } }
    } } } })
    const inspected = await send(`/api/processes/${process.id}/governance`)
    expect(inspected.status).toBe(200)
    const command = { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, expectedRevision: inspected.data.revision, correlationId: 'correlation', idempotencyKey: 'review-request' }
    const input = { ...command, scope: 'process-acceptance', reason: 'Review retained snapshot', expiresAt: new Date(Date.now() + 3_600_000).toISOString() }
    const task = await send('/api/governance/reviews', input)
    expect(task.status).toBe(200)
    expect(task.data).toMatchObject({ status: 'pending', requestedBy: { id: 'maker' } })
    expect((await send('/api/governance/reviews', input)).data.id).toBe(task.data.id)
    expect((await send('/api/governance/reviews', { ...input, reason: 'Changed replay' })).data.code).toBe('IDEMPOTENCY_CONFLICT')
    expect((await send('/api/governance/reviews', { ...input, principal: reviewer })).status).toBe(422)
    expect((await send('/api/governance/reviews', { ...input, workspaceId: 'other' })).status).toBe(403)
    expect((await send('/api/governance/reviews', { ...input, processId: 'other' })).status).toBe(403)
    const decision = await send('/api/governance/decisions', { ...command, idempotencyKey: 'decision', reviewId: task.data.id, subjectHash: task.data.subjectHash, scope: task.data.scope, outcome: 'approved', reason: 'Exact test review', expiresAt: input.expiresAt })
    expect(decision.status).toBe(200)
    expect(decision.data.reviewer.id).toBe('reviewer')
    expect((await send(`/api/processes/${process.id}/reviews/${task.data.id}`)).data.decisions).toHaveLength(1)
    expect((await send('/api/blueprints', { ...blueprint, name: 'New current revision' })).status).toBe(200)
    expect((await send('/api/governance/reviews', { ...input, idempotencyKey: 'stale-command' })).data.code).toBe('STALE_REVISION')
    expect((await send(`/api/processes/${process.id}/reviews`)).data[0].status).toBe('superseded')
  })

  it('returns UI-matched review inspections with current direct permissions and no GET decisions', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const maker: Principal = { id: 'inspection-maker', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward', 'process-reviewer'], sourceIds: blueprint.sources.map(source => source.id) }] }
    const reviewer: Principal = { ...maker, id: 'inspection-reviewer', grants: [{ ...maker.grants[0], roles: ['reader', 'process-reviewer'] }] }
    const reader: Principal = { ...reviewer, id: 'inspection-reader', grants: [{ ...reviewer.grants[0], roles: ['reader'] }] }
    const agent: Principal = { ...reviewer, id: 'inspection-agent', kind: 'agent' }
    const otherWorkspaceRole: Principal = { ...reader, grants: [...reader.grants, { ...reviewer.grants[0], workspaceId: 'other', roles: ['process-reviewer'] }] }
    const otherProcessRole: Principal = { ...reader, grants: [...reader.grants, { ...reviewer.grants[0], processIds: ['other-process'], roles: ['process-reviewer'] }] }
    const splitDirectRole: Principal = { ...reader, grants: [...reader.grants, { ...reviewer.grants[0], roles: ['process-reviewer'], sourceIds: [] }] }
    let actor: Principal | undefined = maker
    const lookup = vi.fn(() => undefined)
    await start({ TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => actor, lookup }, clock: () => new Date('2026-09-11T12:00:00Z') }) } } })
    const revision = (await send(`/api/processes/${process.id}/governance`)).data.revision
    const requested = await send('/api/governance/reviews', {
      workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, expectedRevision: revision, correlationId: 'inspection', idempotencyKey: 'inspection-review',
      scope: 'process-acceptance', reason: 'Inspect an exact retained snapshot', expiresAt: '2026-09-11T13:00:00Z',
    })
    expect(requested.status, requested.text).toBe(200)
    const root = `/api/processes/${process.id}/reviews/${requested.data.id}`
    const inspected = vi.spyOn(GovernanceService.prototype, 'inspectReview')
    const decided = vi.spyOn(GovernanceService.prototype, 'decideReview')
    for (const [current, canDecide] of [[maker, false], [reviewer, true], [reader, false], [agent, false], [otherWorkspaceRole, false], [otherProcessRole, false], [splitDirectRole, true]] as const) {
      actor = current
      const status = await send('/api/governance/status')
      expect(status.status).toBe(200)
      expect(reviewServiceStatusSchema.parse(status.data)).toEqual({ mode: 'isolated-local', status: 'available', authenticated: true, writes: 'test-fixture-only' })
      const response = await send(root, undefined, { 'X-Principal': reviewer.id, 'X-Roles': 'reader,process-reviewer', 'X-Workspace-Id': 'local' })
      expect(response.status, response.text).toBe(200)
      const view = await parseMatchedReviewInspection(response.data, { process, blueprint }, requested.data.id)
      expect(view).toMatchObject({ task: requested.data, decisions: [], permissions: { canDecide } })
      if (!canDecide) expect(view.permissions?.reason).toEqual(expect.any(String))
      expect(response.data).toEqual({ ...inspected.mock.results.at(-1)!.value, permissions: view.permissions })
      expect(governanceHash(view.task.snapshot)).toBe(revision.contentHash)
      expect((await send(root)).data).toEqual(response.data)
    }
    const noSources: Principal = { ...reviewer, grants: [{ ...reviewer.grants[0], sourceIds: [] }] }
    for (const denied of [
      { ...reviewer, grants: [{ ...reviewer.grants[0], workspaceId: 'other' }] },
      { ...reviewer, grants: [{ ...reviewer.grants[0], processIds: ['other-process'] }] },
      { ...reviewer, grants: [{ ...reviewer.grants[0], roles: ['process-reviewer'] as GovernanceRole[] }] },
      noSources,
      { ...noSources, grants: [...noSources.grants, { ...reviewer.grants[0], workspaceId: 'other' }] },
      { ...noSources, grants: [...noSources.grants, { ...reviewer.grants[0], processIds: ['other-process'] }] },
      { ...noSources, grants: [...noSources.grants, { ...reviewer.grants[0], roles: ['process-reviewer'] as GovernanceRole[] }] },
    ]) {
      actor = denied
      const response = await send(root, undefined, { 'X-Principal': reviewer.id })
      expect(response.status, response.text).toBe(403)
      expect(response.data).not.toHaveProperty('task')
      expect(response.data).not.toHaveProperty('permissions')
    }
    for (const invalid of [undefined, { ...reviewer, authentication: 'organization' as const }]) {
      actor = invalid
      expect((await send('/api/governance/status')).data).toMatchObject({ status: 'unavailable', authenticated: false, writes: 'denied-by-default' })
      expect(await send(root, undefined, { 'X-Principal': reviewer.id })).toMatchObject({ status: 401, data: { code: 'AUTHENTICATION_REQUIRED' } })
    }
    actor = reviewer
    expect((await send(`${root}?workspaceId=other`)).status).toBe(422)
    expect((await send(`${root}?principal=${reviewer.id}`)).status).toBe(422)
    expect((await send(`/api/processes/other-process/reviews/${requested.data.id}`)).status).toBe(403)
    expect((await send(root)).data).toMatchObject({ task: requested.data, decisions: [], permissions: { canDecide: true } })
    expect(decided).not.toHaveBeenCalled()
    expect(lookup).not.toHaveBeenCalled()
  })

  it('keeps review permissions advisory, direct-role-only, and limited to open process acceptance', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const maker: Principal = { id: 'decision-maker', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward', 'process-reviewer'], sourceIds: blueprint.sources.map(source => source.id) }] }
    const reviewer: Principal = { ...maker, id: 'decision-reviewer', grants: [{ ...maker.grants[0], roles: ['reader', 'process-reviewer', 'deployment-reviewer', 'action-reviewer'] }] }
    const delegatee: Principal = { ...reviewer, id: 'decision-delegatee', grants: [{ ...reviewer.grants[0], roles: ['reader'] }] }
    let actor: Principal = maker
    const now = new Date('2026-09-11T12:00:00Z')
    await start({ TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => actor, lookup: id => [maker, reviewer, delegatee].find(candidate => candidate.id === id) }, clock: () => now }) } } })
    const revision = (await send(`/api/processes/${process.id}/governance`)).data.revision
    const base = { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, expectedRevision: revision, correlationId: 'decision-permissions', reason: 'Review exact fixture', expiresAt: '2026-09-11T13:00:00Z' }
    const task = await send('/api/governance/reviews', { ...base, scope: 'process-acceptance', idempotencyKey: 'direct-review' })
    expect(task.status, task.text).toBe(200)
    const root = `/api/processes/${process.id}/reviews/${task.data.id}`
    const otherScope = await send('/api/governance/reviews', { ...base, scope: 'deployment-permission', idempotencyKey: 'deployment-review' })
    expect(otherScope.status, otherScope.text).toBe(200)
    actor = reviewer
    const deployment = await send(`/api/processes/${process.id}/reviews/${otherScope.data.id}`)
    expect(deployment).toMatchObject({ status: 200, data: { permissions: { canDecide: false } } })
    await expect(parseMatchedReviewInspection(deployment.data, { process, blueprint }, otherScope.data.id)).rejects.toThrow('Separate scope required')
    const status = reviewServiceStatusSchema.parse((await send('/api/governance/status')).data)
    const permitted = await parseMatchedReviewInspection((await send(root)).data, { process, blueprint }, task.data.id)
    expect(permitted.permissions?.canDecide).toBe(true)
    const command = await parseReviewDecisionCommand({ ...base, scope: 'process-acceptance', reviewId: task.data.id, subjectHash: task.data.subjectHash, outcome: 'approved', idempotencyKey: 'revoked-decision' }, permitted, { process, blueprint }, status, now.getTime())
    reviewer.grants[0].roles = ['reader']
    expect((await send(root)).data.permissions.canDecide).toBe(false)
    expect(await send('/api/governance/decisions', command, { 'X-Principal': 'trusted-reviewer', 'X-Roles': 'reader,process-reviewer' })).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } })
    actor = maker
    expect(await send('/api/governance/decisions', { ...command, idempotencyKey: 'maker-decision' })).toMatchObject({ status: 403, data: { code: 'SELF_REVIEW' } })
    actor = { ...maker, id: 'decision-agent', kind: 'agent' }
    expect(await send('/api/governance/decisions', { ...command, idempotencyKey: 'agent-decision' })).toMatchObject({ status: 403, data: { code: 'HUMAN_REQUIRED' } })
    reviewer.grants[0].roles = ['reader', 'process-reviewer']
    actor = reviewer
    expect(await send('/api/governance/decisions', { ...command, idempotencyKey: 'spoof-decision', principal: maker })).toMatchObject({ status: 422, data: { code: 'INVALID_REQUEST' } })
    const delegation = await send('/api/governance/delegations', { ...base, reviewId: task.data.id, subjectHash: task.data.subjectHash, scope: task.data.scope, delegateeId: delegatee.id, idempotencyKey: 'delegate-review' })
    expect(delegation.status, delegation.text).toBe(200)
    actor = delegatee
    const delegated = await send(root)
    expect(delegated).toMatchObject({ status: 200, data: { task: task.data, decisions: [], permissions: { canDecide: false } } })
    delegatee.grants[0].roles = ['reader', 'process-reviewer']
    const direct = await parseMatchedReviewInspection((await send(root)).data, { process, blueprint }, task.data.id)
    expect(direct.permissions?.canDecide).toBe(true)
    await expect(parseReviewDecisionCommand({ ...command, delegationId: delegation.data.id }, direct, { process, blueprint }, status, now.getTime())).rejects.toThrow('Delegated decisions require a separately verified permission flow')
    const accepted = await send('/api/governance/decisions', { ...command, idempotencyKey: 'direct-decision' })
    expect(accepted.status, accepted.text).toBe(200)
    expect(accepted.data).toMatchObject({ reviewer: { id: delegatee.id }, outcome: 'approved' })
    expect(accepted.data).not.toHaveProperty('delegationId')
    const closed = await parseMatchedReviewInspection((await send(root)).data, { process, blueprint }, task.data.id)
    expect(closed).toMatchObject({ task: { status: 'approved', subjectHash: task.data.subjectHash }, decisions: [accepted.data], permissions: { canDecide: false } })
  })

  it.each(['process', 'blueprint', 'expiry'] as const)('disables review permissions when the pinned %s changes without inventing a decision', async changed => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const maker: Principal = { id: 'stale-maker', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward'], sourceIds: blueprint.sources.map(source => source.id) }] }
    const reviewer: Principal = { ...maker, id: 'stale-reviewer', grants: [{ ...maker.grants[0], roles: ['reader', 'process-reviewer'] }] }
    let actor = maker
    let now = new Date('2026-09-11T12:00:00Z')
    await start({ TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => actor, lookup: () => undefined }, clock: () => now }) } } })
    const revision = (await send(`/api/processes/${process.id}/governance`)).data.revision
    const task = await send('/api/governance/reviews', { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, expectedRevision: revision, correlationId: 'stale-permissions', idempotencyKey: 'stale-review', scope: 'process-acceptance', reason: 'Check the current pinned head', expiresAt: '2026-09-11T13:00:00Z' })
    expect(task.status, task.text).toBe(200)
    actor = reviewer
    const decided = vi.spyOn(GovernanceService.prototype, 'decideReview')
    const root = `/api/processes/${process.id}/reviews/${task.data.id}`
    expect((await send(root)).data.permissions.canDecide).toBe(true)
    if (changed === 'process') expect((await send('/api/process-catalog', { ...process, name: 'Changed process head' })).status).toBe(200)
    else if (changed === 'blueprint') expect((await send('/api/blueprints', { ...blueprint, name: 'Changed blueprint head' })).status).toBe(200)
    else now = new Date(task.data.expiresAt)
    const response = await send(root)
    expect(response.status, response.text).toBe(200)
    expect(response.data).toMatchObject({ task: { ...task.data, status: changed === 'expiry' ? 'expired' : 'superseded' }, decisions: [], permissions: { canDecide: false } })
    expect(governanceHash(response.data.task.snapshot)).toBe(task.data.subjectHash)
    expect((await send(root)).data).toEqual(response.data)
    expect(decided).not.toHaveBeenCalled()
  })

  it.each(['rejected', 'changes-requested'] as const)('retains conflict-blocked source proposals while allowing %s through the UI contract', async outcome => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const maker: Principal = { id: 'proposal-maker', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward'], sourceIds: blueprint.sources.map(source => source.id) }] }
    const reviewer: Principal = { ...maker, id: 'proposal-reviewer', grants: [{ ...maker.grants[0], roles: ['reader', 'process-reviewer'] }] }
    let actor = maker
    let sourceAccessible = true
    const now = new Date('2026-09-11T12:00:00Z')
    const oldSource = blueprint.sources[0]
    const newSource = { ...oldSource, text: `${oldSource.text}\nRevised synthetic policy passage.` }
    const oldReference = { sourceId: oldSource.id, revisionId: 'source-v1', contentHash: governanceHash(oldSource) }
    const newReference = { sourceId: newSource.id, revisionId: 'source-v2', contentHash: governanceHash(newSource) }
    const sourceRevision = vi.fn<NonNullable<TrustedWorkspaceRequest['sourceRevision']>>((workspaceId, reference) => {
      if (!sourceAccessible) return undefined
      const source = reference.revisionId === oldReference.revisionId ? oldSource : newSource
      return { workspaceId, revisionId: reference.revisionId, contentHash: governanceHash(source), source }
    })
    await start({ TEST_ONLY: { workspace: { resolveRequest: () => ({
      identity: { current: () => actor, lookup: () => undefined }, clock: () => now, sourceRevision,
      sourceImpact: current => ({ complete: false, processes: [{ processId: current.processId, variantId: 'baseline', revision: current.revision }], workflows: [] }),
    }) } } })
    const revision = (await send(`/api/processes/${process.id}/governance`)).data.revision
    const base = { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, expectedRevision: revision, correlationId: 'source-review', reason: 'Inspect the exact source changes', expiresAt: '2026-09-11T13:00:00Z' }
    const proposed = await send('/api/governance/source-proposals', { ...base, idempotencyKey: 'source-proposal', oldSource: oldReference, newSource: newReference, budget: { maxCharacters: 50_000, maxChangedPassages: 100, maxAffectedNodes: 120, deadline: '2026-09-11T12:00:20Z' } })
    expect(proposed.status, proposed.text).toBe(200)
    actor = reviewer
    sourceRevision.mockClear()
    const decided = vi.spyOn(GovernanceService.prototype, 'decideReview')
    const root = `/api/processes/${process.id}/reviews/${proposed.data.reviewId}`
    const inspected = await send(root)
    expect(inspected.status, inspected.text).toBe(200)
    expect(sourceRevision).toHaveBeenCalledWith(LOCAL_WORKSPACE_ID, oldReference, reviewer)
    expect(sourceRevision).toHaveBeenCalledWith(LOCAL_WORKSPACE_ID, newReference, reviewer)
    const view = await parseMatchedReviewInspection(inspected.data, { process, blueprint }, proposed.data.reviewId)
    expect(view).toMatchObject({ task: { status: 'pending', subjectHash: proposed.data.contentHash }, proposal: proposed.data, decisions: [], permissions: { canDecide: true } })
    expect(view.task.unresolvedConflicts.length).toBeGreaterThan(0)
    expect(view.proposal?.impact.complete).toBe(false)
    expect(governanceHash(view.task.snapshot)).toBe(governanceHash(proposed.data.candidate))
    expect((await send(root)).data).toEqual(inspected.data)
    const status = reviewServiceStatusSchema.parse((await send('/api/governance/status')).data)
    const input = { ...base, idempotencyKey: 'source-decision', reviewId: view.task.id, subjectHash: view.task.subjectHash, scope: view.task.scope, outcome }
    await expect(parseReviewDecisionCommand({ ...input, outcome: 'approved' }, view, { process, blueprint }, status, now.getTime())).rejects.toThrow('Unresolved conflicts block approval')
    const command = await parseReviewDecisionCommand(input, view, { process, blueprint }, status, now.getTime())
    expect(command.outcome).toBe(outcome)
    sourceAccessible = false
    expect(await send(root)).toMatchObject({ status: 403, data: { code: 'SOURCE_ACCESS_DENIED' } })
    sourceAccessible = true
    expect(decided).not.toHaveBeenCalled()
    const decision = await send('/api/governance/decisions', command)
    expect(decision.status, decision.text).toBe(200)
    expect(decision.data).toMatchObject({ outcome, reviewer: { id: reviewer.id }, subjectHash: proposed.data.contentHash })
    const closed = await parseMatchedReviewInspection((await send(root)).data, { process, blueprint }, view.task.id)
    expect(closed).toMatchObject({ task: { status: outcome }, proposal: proposed.data, decisions: [decision.data], permissions: { canDecide: false } })
    expect(governanceHash(closed.task.snapshot)).toBe(governanceHash(view.task.snapshot))
  })

  it.each([false, true])('keeps preflight access unknown and permits confirmation only with a configured review adapter: %s', async configured => {
    const create = vi.fn<StudioAuthor['create']>()
    const generate = vi.fn(async () => { throw new Error('Unexpected model call') })
    await start({ env: configured ? { COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL } : {}, TEST_ONLY: { studioAuthor: { accessValidation: 'at-authoring', create }, generator: { generate } } })
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    const result = await send(`/api/processes/${process.id}/preflight`)
    expect(result.status).toBe(200)
    const preflight = generationPreflightSchema.parse(result.data)
    expect(preflight).toMatchObject({
      operation: 'create-review-draft', artifactType: 'tool-free-review-draft', canProceed: configured,
      accessValidation: configured ? 'at-authoring' : 'blocked', requiresAccessCheck: true, confirmationRequired: true,
      readiness: { authentication: 'unknown', authorization: 'unknown', executed: 'unknown' },
      accessEvidence: { authentication: null, authorization: null }, capabilities: { execution: { allowed: false } },
      costUncertainty: { status: 'unknown' }, preflightToken: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
    expect(preflight.requiredConsent.map(consent => consent.code)).toEqual(['pinned-review-scope', 'unknown-cost', 'check-access-before-creation'])
    expect(preflight.requiredConsent[2].message).toContain('Before New workflow')
    for (const query of ['accessValidation=at-authoring', 'operation=execute-process', 'authorization=verified']) {
      expect((await send(`/api/processes/${process.id}/preflight?${query}`)).status).toBe(422)
    }
    expect((await send(`/api/processes/${process.id}/preflight?processVersion=99`)).data).toMatchObject({ canProceed: false, accessValidation: 'blocked' })
    expect(create).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
  })

  it.each(['denied', 'missing', 'stale'] as const)('does not defer known %s access through the preflight or enqueue routes', async state => {
    const create = vi.fn<StudioAuthor['create']>()
    await start({ env: { COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL }, TEST_ONLY: {
      studioAuthor: { accessValidation: 'at-authoring', create }, generator: { generate: vi.fn() }, studioAccess: () => {
        const url = new URL(TEST_WORKFLOW_URL)
        const observedAt = new Date()
        const evidence = { state: 'verified' as const, targetScope: targetScopeSchema.parse({ origin: url.origin, environmentId: url.pathname.split('/')[2], tenantId: null }), observedAt: observedAt.toISOString(), validUntil: new Date(observedAt.getTime() + 30_000).toISOString(), source: 'offline-access-fixture' }
        return { authentication: { ...evidence, permission: 'authentication' }, authorization: { ...evidence, permission: 'create-review-draft', state } }
      },
    } })
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    expect((await send(`/api/processes/${process.id}/preflight`)).data).toMatchObject({ canProceed: false, accessValidation: 'blocked', readiness: { authorization: state } })
    const queued = await send('/api/studio-drafts', { processId: process.id, processVersion: process.version, blueprintVersion: 1 })
    expect(queued.status).toBe(409)
    expect(queued.data).toMatchObject({ code: 'STUDIO_PREFLIGHT_BLOCKED', preflight: { canProceed: false, accessValidation: 'blocked' } })
    expect(create).not.toHaveBeenCalled()
    expect((await send(`/api/processes/${process.id}/history`)).data.jobs).toEqual([])
  })

  it('binds preflight confirmation to server roles and costs and keeps compiler hard blocks on POST', async () => {
    const create = vi.fn<StudioAuthor['create']>()
    await start({ env: { COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL }, TEST_ONLY: { studioAuthor: { accessValidation: 'at-authoring', create }, generator: { generate: vi.fn() } } })
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    const blueprint = getSeedBlueprints()[0]
    const root = `/api/processes/${process.id}/preflight`
    const preflight = generationPreflightSchema.parse((await send(root)).data)
    expect(preflight.canProceed).toBe(true)
    const request = { processId: process.id, processVersion: process.version, blueprintVersion: 1 }
    expect((await send('/api/studio-drafts', { ...request, preflightToken: '0'.repeat(64) })).data).toMatchObject({ code: 'STUDIO_PREFLIGHT_CHANGED' })
    expect((await send('/api/blueprints', { ...blueprint, name: `${blueprint.name} revised` })).status).toBe(200)
    const changed = await send('/api/studio-drafts', { ...request, blueprintVersion: 2, preflightToken: preflight.preflightToken })
    expect(changed.status).toBe(409)
    expect(changed.data).toMatchObject({ code: 'STUDIO_PREFLIGHT_CHANGED', preflight: { blueprintVersion: 2, canProceed: true } })
    const revised = (await send(`/api/blueprints/${blueprint.id}`)).data
    const agent = blueprint.nodes.find(node => node.kind === 'agent')!
    expect((await send('/api/blueprints', { ...revised, edges: [...revised.edges, { id: 'blocked-loop', from: agent.id, to: agent.id }] })).status).toBe(200)
    expect((await send(root)).data).toMatchObject({ canProceed: false, accessValidation: 'blocked', capabilities: { review: { canGenerate: false } } })
    expect((await send('/api/studio-drafts', { ...request, blueprintVersion: 3 })).data).toMatchObject({ code: 'STUDIO_PREFLIGHT_BLOCKED' })
    expect(create).not.toHaveBeenCalled()
  })

  it('retains original native manifests before authoring, records unknown readback, and restores process history after restart', async () => {
    const process = initialProcessCatalog(getSeedBlueprints())[2]
    const url = TEST_WORKFLOW_URL.replace(/2$/, '3')
    const create: StudioAuthor['create'] = vi.fn(async (plan, context) => {
      const queued = await send(`/api/processes/${process.id}/history`)
      expect(queued.data.artifacts[0].snapshot.plan).toEqual(plan)
      const target = new StudioDraftTarget({ workflowUrl: TEST_WORKFLOW_URL, browserEndpoint: 'http://127.0.0.1:9223' }, [])
      context.beforeCreate(await probeStudioDraftAccess(target, context.signal, () => target.listingUrl, async () => ({ inventoryReadable: true, newWorkflowCount: 1, newWorkflowVisible: true, newWorkflowEnabled: true })))
      context.onCreated(url)
      const retained = await send(`/api/processes/${process.id}/history`)
      expect(retained.data.artifacts[0].artifactUrl).toBe(url)
      throw new Error('No complete readback')
    })
    const verifySaved = vi.fn<NonNullable<StudioAuthor['verifySaved']>>(async (plan, retainedUrl) => ({ url: retainedUrl, name: plan.name, kind: plan.kind, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), createdAt: new Date().toISOString(), verified: true }))
    const options: AppOptions = { env: { COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL }, TEST_ONLY: { studioAuthor: { accessValidation: 'at-authoring', create, verifySaved }, generator: { generate: vi.fn(async () => { throw new Error('Unexpected model call') }) } } }
    await start(options)
    expect((await send('/api/studio-drafts')).data).toEqual({ available: true, busy: false })
    const preflight = await send(`/api/processes/${process.id}/preflight`)
    expect(preflight.data).toMatchObject({ operation: 'create-review-draft', canProceed: true, accessValidation: 'at-authoring', requiresAccessCheck: true, readiness: { authentication: 'unknown', authorization: 'unknown', executed: 'unknown' } })
    const queued = await send('/api/studio-drafts', { processId: process.id, processVersion: process.version, blueprintVersion: 1 })
    expect(queued.status).toBe(202)
    await runtime.waitForIdle()
    expect((await send(`/api/processes/${process.id}/preflight`)).data).toMatchObject({ canProceed: false, accessValidation: 'blocked', blockers: expect.arrayContaining([expect.objectContaining({ code: 'retained-artifact' })]) })
    expect((await send('/api/studio-drafts', { processId: process.id, processVersion: process.version, blueprintVersion: 1 })).data).toMatchObject({ code: 'STUDIO_PREFLIGHT_BLOCKED' })
    const before = (await send(`/api/processes/${process.id}/history`)).data
    expect(before).toMatchObject({ processId: process.id, executionClaim: 'NOT_INFERRED', page: { limit: 50, offset: 0, total: 1, hasMore: false } })
    expect(before.entries).toEqual(buildStudioDraftHistory(studioDraftJobSchema.array().parse(before.jobs), generationArtifactSchema.array().parse(before.artifacts)))
    expect(before.jobs[0]).toMatchObject({ status: 'failed', workflowUrl: url })
    expect(before.entries[0]).toMatchObject({ job: before.jobs[0], actions: ['inspect-retained', 'review-failure', 'verify-retained'] })
    expect(before.artifacts[0].observations[0]).toMatchObject({ status: 'unknown', observedFingerprint: null, executed: 'unknown' })
    expect((await send(`/api/processes/${initialProcessCatalog(getSeedBlueprints())[0].id}/history`)).data.jobs).toEqual([])
    await new Promise<void>(resolve => server.close(() => resolve()))
    await runtime.close()
    await start(options)
    expect((await send(`/api/processes/${process.id}/history`)).data).toEqual(before)
    expect((await send(`/api/studio-drafts/${queued.data.id}/verify`, {})).status).toBe(202)
    await runtime.waitForIdle()
    const after = (await send(`/api/processes/${process.id}/history`)).data
    expect(after.entries).toEqual(buildStudioDraftHistory(studioDraftJobSchema.array().parse(after.jobs), generationArtifactSchema.array().parse(after.artifacts)))
    expect(after.jobs[0].status).toBe('succeeded')
    expect(after.entries[0].job).toEqual(after.jobs[0])
    expect(after.artifacts[0].snapshot).toEqual(before.artifacts[0].snapshot)
    expect(after.artifacts[0].manifest).toEqual(before.artifacts[0].manifest)
    expect(after.artifacts[0].observations).toHaveLength(2)
    expect(after.artifacts[0].observations[1].status).toBe('unknown')
    expect(create).toHaveBeenCalledTimes(1)
    expect(verifySaved).toHaveBeenCalledTimes(1)
    expect((await send(`/api/processes/${process.id}/history?limit=1&offset=1`)).data).toEqual({
      processId: process.id, jobs: [], entries: [], artifacts: [], executionClaim: 'NOT_INFERRED',
      page: { limit: 1, offset: 1, total: 1, hasMore: false },
    })
    expect((await send(`/api/processes/${process.id}/history?limit=0`)).status).toBe(422)
  })

  it('evaluates only explicit isolated samples or the exact stored analysis context without model calls', async () => {
    await start()
    for (const [kind, fixture] of [['economics', createSyntheticEconomicsInput()], ['models', createSyntheticModelOptimizationInput()], ['design', createSyntheticProcessDesignFixture()]] as const) {
      const response = await send(`/api/analysis/${kind}`, { mode: 'isolated-sample', sampleId: 'offline-fixture', input: fixture })
      expect(response.status, response.text.slice(0, 500)).toBe(200)
      expect(response.data).toMatchObject({ mode: 'isolated-sample', context: null, authority: 'analysis-only', externalCalls: 0 })
      expect((await send(`/api/analysis/${kind}`, { input: fixture })).status).toBe(422)
      expect((await send(`/api/analysis/${kind}`, { mode: 'isolated-sample', sampleId: 'test', input: fixture, principal: 'admin' })).status).toBe(422)
    }
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    const context = (await send(`/api/processes/${process.id}/context`)).data
    const economics = createSyntheticEconomicsInput()
    economics.scenario.scope = { processId: process.id, processRevision: process.version, blueprintId: process.blueprintId, blueprintRevision: 1 }
    const request = { mode: 'process', context, input: economics }
    expect((await send('/api/analysis/economics', request)).status).toBe(200)
    expect((await send('/api/analysis/economics', { ...request, context: { ...context, workspaceId: 'other' } })).status).toBe(403)
    expect((await send('/api/analysis/economics', { ...request, context: { ...context, blueprintRevision: { ...context.blueprintRevision, revisionId: 'invented' } } })).status).toBe(409)
    expect((await send('/api/analysis/economics', { ...request, input: createSyntheticEconomicsInput() })).status).toBe(409)
    expect((await send('/api/analysis/design', { ...request, input: createSyntheticProcessDesignFixture() })).status).toBe(409)
    expect((await send('/api/analysis/models', { ...request, input: createSyntheticModelOptimizationInput() })).status).toBe(409)
    const blueprint = getSeedBlueprints()[0]
    await send('/api/blueprints', { ...blueprint, name: 'Changed context' })
    expect((await send('/api/analysis/economics', request)).status).toBe(409)
  })

  it('keeps Decision Lab unconfigured until an explicit trusted fixture is bound to a stored revision', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const actor: Principal = { id: 'fixture-owner', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward'], sourceIds: [...blueprint.sources.map(source => source.id), 'synthetic-scenario'] }] }
    const options: AppOptions = { TEST_ONLY: { workspace: { resolveRequest: () => ({
      identity: { current: () => actor, lookup: () => actor },
      decisionFixture: async context => {
        const provenance = { kind: 'synthetic' as const, sourceId: 'synthetic-scenario', sourceRevision: '1', contentHash: 'a'.repeat(64), recordedAt: '2026-09-11T00:00:00Z', ownerId: actor.id }
        const access = { scopeId: 'isolated-fixture', sourceIds: ['synthetic-scenario'], requiredRoles: ['reader' as const] }
        const configuration = await createQualityRecoveryConfiguration({ id: 'explicit-quality-test', version: 1, context, provenance, access })
        return { configuration, scenario: await createRecoveryScenarioInstance({ version: 1, configuration, inputs: seedScenario, provenance, access }) }
      },
    }) } } }
    await start(options)
    const root = `/api/processes/${process.id}/decision-lab`
    const empty = await send(root)
    expect(empty.data).toMatchObject({ status: 'no-configuration', code: 'NO_CONFIGURATION', result: null, isolated: true })
    const context = empty.data.context
    expect((await send(`${root}/bind`, { context, scenario: seedScenario })).status).toBe(422)
    expect((await send(`${root}/bind`, { context })).status).toBe(201)
    expect((await send(root)).data.status).toBe('ready')
    const result = await send(`${root}/evaluate`, { context })
    expect(result.data).toMatchObject({ status: 'evaluated', persistence: 'binding-only', result: { kind: 'synthetic-projection', context } })
    await new Promise<void>(resolve => server.close(() => resolve()))
    await runtime.close()
    await start(options)
    expect((await send(root)).data.status).toBe('ready')
    expect((await send(`/api/processes/${initialProcessCatalog(getSeedBlueprints())[1].id}/decision-lab`)).data.status).toBe('no-configuration')
    await send('/api/blueprints', { ...blueprint, name: 'Different revision' })
    expect((await send(root)).data.status).toBe('no-configuration')
    expect((await send(`${root}/evaluate`, { context })).status).toBe(409)
  })

  it('previews supplied packs, atomically imports draft variants and lineage, and replays only an exact owned request', async () => {
    await start()
    const content = encodeProcessPack(packFixture())
    const preview = { content, namespace: 'import-one', localOwner: 'Local editor declaration', suppliedSanitized: true }
    const before = (await send('/api/process-catalog')).data
    expect((await send('/api/packs/preview', preview)).data).toMatchObject({ authority: 'draft-only', persisted: false, trustMode: 'local-untrusted-intake', actorAuthenticated: false, declarationsAuthenticated: false, executableCoverage: 0 })
    expect((await send('/api/process-catalog')).data).toEqual(before)
    const input = { ...preview, workspaceId: LOCAL_WORKSPACE_ID, idempotencyKey: 'pack-command' }
    const first = await send('/api/packs/import', input)
    expect(first.status, first.text).toBe(201)
    expect(first.data).toMatchObject({ replayed: false, authority: 'draft-only', trustMode: 'local-untrusted-intake', actorAuthenticated: false, declarationsAuthenticated: false, lineage: { packId: 'source-pack', revision: 2 } })
    const imported = first.data.pack as ProcessPack
    expect(imported.blueprints[0]).toMatchObject({ version: 1, reviewStatus: 'draft' })
    expect(imported.processes[0].process).toMatchObject({ version: 1, workflows: [] })
    expect((await send(`/api/blueprints/${imported.blueprints[0].id}/revisions/1`)).data.snapshot).toEqual(imported.blueprints[0])
    expect((await send(`/api/processes/${imported.processes[0].process.id}/revisions/1`)).data.snapshot).toEqual(imported.processes[0].process)
    const replay = await send('/api/packs/import', input)
    expect(replay.status).toBe(200)
    expect(replay.data).toEqual({ ...first.data, replayed: true })
    expect((await send('/api/packs/import', JSON.stringify(input, null, 2))).data.code).toBe('PACK_REPLAY_CONFLICT')
    expect((await send('/api/packs/import', { ...input, localOwner: 'Changed owner' })).data.code).toBe('PACK_REPLAY_CONFLICT')
    expect((await send('/api/packs/import', { ...input, idempotencyKey: 'another-command' })).data.code).toBe('PACK_COLLISION')
    await new Promise<void>(resolve => server.close(() => resolve()))
    await runtime.close()
    await start()
    expect((await send('/api/packs/import', input)).data).toEqual({ ...first.data, replayed: true })
    expect((await send('/api/process-catalog')).data).toHaveLength(before.length + 1)
  })

  it('allows a greater-than-2-MiB pack envelope only on intake and rejects unsafe content and authority fields', async () => {
    await start()
    const content = encodeProcessPack(packFixture())
    const base = { content, namespace: 'preview', localOwner: 'Local editor', suppliedSanitized: true }
    const padded = { ...base, content: ' '.repeat(PACK_LIMITS.bytes - Buffer.byteLength(content)) + content }
    expect(Buffer.byteLength(JSON.stringify(padded))).toBeGreaterThan(PACK_LIMITS.bytes)
    expect((await send('/api/packs/preview', padded)).status).toBe(200)
    expect((await send('/api/analysis/economics', padded)).status).toBe(413)
    const confidential = packFixture()
    confidential.sources[0].classification = 'confidential'
    expect((await send('/api/packs/preview', { ...base, content: encodeProcessPack(confidential) })).status).toBe(422)
    for (const extra of [{ principal: 'admin' }, { actorAuthenticated: true }, { trustMode: 'organization' }, { allowedClassifications: ['confidential'] }, { existingIds: [] }, { suppliedSanitized: false }]) {
      expect((await send('/api/packs/preview', { ...base, ...extra })).status).toBe(422)
    }
    for (const content of ['{"same":1,"sa\\u006de":2}', '{"__proto__":{"polluted":true}}', 'https://example.invalid/pack.json']) {
      expect((await send('/api/packs/preview', { ...base, content })).status).toBe(422)
    }
    expect((await send('/api/packs/preview', '{"namespace":"one","namespace":"two"}')).status).toBe(400)
    expect((await send('/api/packs/preview', { text: 'x'.repeat(MAX_PACK_JSON_BYTES) })).status).toBe(413)
    expect((await send('/api/packs/import', { ...base, workspaceId: 'other', idempotencyKey: 'command' })).status).toBe(422)
    expect((await send('/api/packs/preview', base, { Origin: 'https://attacker.test' })).status).toBe(403)
  })

  it('forwards portable limit errors from previews and retained store errors without treating them as invalid content', async () => {
    await start()
    const base = { namespace: 'limit-fixture', localOwner: 'Local reviewer', suppliedSanitized: true }
    const deep = '['.repeat(PACK_LIMITS.depth + 1) + '0' + ']'.repeat(PACK_LIMITS.depth + 1)
    const pack = await send('/api/packs/preview', { ...base, content: deep })
    expect(pack.status).toBe(413)
    expect(pack.data).toMatchObject({ code: 'PACK_DEPTH_LIMIT' })
    const importLimit = await send('/api/packs/import', { ...base, content: deep, workspaceId: LOCAL_WORKSPACE_ID, idempotencyKey: 'real-import-limit' })
    expect(importLimit.status).toBe(413)
    expect(importLimit.data).toMatchObject({ code: 'PACK_DEPTH_LIMIT' })
    const { system: _system, locator: _locator, contentHash: _contentHash, ...source } = packFixture().sources[0]
    const definition = {
      $schema: WDL_SCHEMA, contentVersion: '1.0.0.0',
      triggers: { manual: { type: 'Request', kind: 'Http', inputs: { schema: { type: 'object' } } } },
      actions: Object.fromEntries(Array.from({ length: AUTOMATION_LIMITS.actions + 1 }, (_, index) => [`Step${index}`, { type: 'Compose', inputs: 'Offline fixture', runAfter: {} }])), outputs: {},
    }
    const automation = await send('/api/automation/preview', { ...base, source, format: 'logic-apps-definition', filename: 'definition.json', mode: 'ingest', contentBase64: Buffer.from(JSON.stringify(definition)).toString('base64') })
    expect(automation.status).toBe(413)
    expect(automation.data).toMatchObject({ code: 'AUTOMATION_ACTION_LIMIT' })
    const imported = vi.spyOn(BlueprintStore.prototype, 'importPack')
    const input = { ...base, content: encodeProcessPack(packFixture()), workspaceId: LOCAL_WORKSPACE_ID, idempotencyKey: 'limit-command' }
    for (const code of [
      'PACK_BYTE_LIMIT', 'PACK_STRING_LIMIT', 'PACK_VALUE_LIMIT', 'PACK_DEPTH_LIMIT', 'PACK_PARAMETER_LIMIT', 'PACK_SCHEMA_LIMIT',
      'AUTOMATION_NESTING_LIMIT', 'AUTOMATION_ACTION_LIMIT', 'AUTOMATION_TRIGGER_LIMIT', 'AUTOMATION_REDACTION_LIMIT', 'AUTOMATION_CONSTRUCT_LIMIT',
    ]) {
      for (const error of [new PortableLimitError(code, 'Portable fixture exceeds its limit.'), Object.assign(new PackImportError('INVALID_PACK'), { code })]) {
        imported.mockRejectedValueOnce(error)
        const response = await send('/api/packs/import', input)
        expect(response.status, response.text).toBe(413)
        expect(response.data).toMatchObject({ code })
        expect(response.text).not.toMatch(/stack|node_modules/)
      }
    }
    for (const code of ['PACK_UNKNOWN_LIMIT', 'AUTOMATION_UNKNOWN_LIMIT']) {
      imported.mockRejectedValueOnce(Object.assign(new PackImportError('INVALID_PACK'), { code }))
      expect((await send('/api/packs/import', input)).status).toBe(422)
    }
    for (const error of [
      new PortableLimitError('PACK_UNKNOWN_LIMIT', 'Internal fixture detail'),
      Object.assign(new Error('Internal fixture detail'), { code: 'PACK_PARAMETER_LIMIT', status: 413 }),
      { code: 'PACK_PARAMETER_LIMIT', status: 413, message: 'Internal fixture detail' },
    ]) {
      imported.mockRejectedValueOnce(error)
      const response = await send('/api/packs/import', input)
      expect(response.status).toBe(500)
      expect(response.data.code).toBe('INTERNAL_ERROR')
      expect(response.text).not.toContain('Internal fixture detail')
    }
    for (const [code, status] of [['INVALID_PACK', 422], ['PACK_COLLISION', 409], ['PACK_REPLAY_CONFLICT', 409]] as const) {
      imported.mockRejectedValueOnce(new PackImportError(code))
      expect(await send('/api/packs/import', input)).toMatchObject({ status, data: { code } })
    }
    expect((await send('/api/packs/preview', { ...base, content: '{}' })).data).toMatchObject({ code: 'INVALID_PACK' })
    expect((await send('/api/process-catalog')).data).toEqual(initialProcessCatalog(getSeedBlueprints()))
  })

  it('previews bounded supplied automation bytes without fetching, execution, persistence, or transferred approvals', async () => {
    await start()
    const { system: _system, locator: _locator, contentHash: _contentHash, ...source } = packFixture().sources[0]
    const definition = { $schema: WDL_SCHEMA, contentVersion: '1.0.0.0', triggers: { manual: { type: 'Request', kind: 'Http', inputs: { schema: { type: 'object' } } } }, actions: { Calculate: { type: 'Compose', inputs: '@add(1, 2)', runAfter: {} } }, outputs: {} }
    const input = { contentBase64: Buffer.from(JSON.stringify(definition)).toString('base64'), format: 'logic-apps-definition', filename: 'definition.json', namespace: 'automation-preview', localOwner: 'Local reviewer', mode: 'ingest', source, suppliedSanitized: true }
    const before = (await send('/api/process-catalog')).data
    const preview = await send('/api/automation/preview', input)
    expect(preview.status, preview.text).toBe(200)
    expect(preview.data).toMatchObject({ externalCalls: 0, sourceWrites: 0, executableCoverage: 0, persisted: false, trustMode: 'local-untrusted-intake', actorAuthenticated: false, declarationsAuthenticated: false })
    expect(preview.data.pack.extensions['x-pbc-automation-v1'][0].executable).toBe(false)
    expect((await send('/api/process-catalog')).data).toEqual(before)
    for (const changed of [{ contentBase64: input.contentBase64 + ' ' }, { filename: '../definition.json' }, { source: { ...source, classification: 'confidential' } }, { url: 'https://example.invalid/workflow' }]) {
      expect((await send('/api/automation/preview', { ...input, ...changed })).status).toBe(422)
    }
    expect((await send('/api/automation/preview', { text: 'x'.repeat(MAX_AUTOMATION_JSON_BYTES) })).status).toBe(413)
  })

  it('imports inventory through trusted services, pins mapping targets, and rejects spoofed owners and stale or inaccessible processes', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const actor: Principal = { id: 'inventory-owner', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward'], sourceIds: [...blueprint.sources.map(source => source.id), ...sampleAgentInventorySourceIds()] }] }
    let revoked = false
    const options: AppOptions = { TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => actor, lookup: () => actor }, clock: () => new Date('2026-09-11T12:00:00Z'), currentProcess: (workspaceId, processId) => {
      if (revoked) return undefined
      return { workspaceId, processId, processVersion: 1, blueprint, revision: revision, workflowReferences: [] }
    } }) } } }
    let revision: RevisionReference
    await start(options)
    revision = (await send(`/api/processes/${process.id}/context`)).data.blueprintRevision
    const scope = { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id }
    const fixture = createSampleAgentInventoryFixture(LOCAL_WORKSPACE_ID)
    const imported = await send('/api/agent-inventory/fixtures', { ...scope, fixture, expectedSequence: 0, idempotencyKey: 'inventory-import' })
    expect(imported.status, imported.text).toBe(200)
    const target = { processId: process.id, processVersion: 1, blueprint: revision, stepId: blueprint.nodes[0].id }
    const requirements = createSampleAgentReuseRequirements()
    const shortlist = await send('/api/agent-inventory/shortlist', { ...scope, target, requirements })
    expect(shortlist.status, shortlist.text).toBe(200)
    const candidate = shortlist.data.candidates.find((entry: any) => entry.agent.pin.reference.sourceId === 'fixture:agent-one')
    const input = { ...scope, target, requirements, mappingId: 'mapping-one', expectedVersion: 0, idempotencyKey: 'mapping-command', selection: { kind: 'existing-agent', agent: candidate.agent.pin, capability: candidate.capability }, businessRole: 'Review assistant', responsibility: 'Prepare review material', purpose: 'Support human review', effectiveFrom: '2026-09-11T12:00:00Z', effectiveUntil: '2026-09-20T12:00:00Z' }
    expect((await send('/api/agent-inventory/mappings', { ...input, humanOwner: actor })).status).toBe(422)
    const mapping = await send('/api/agent-inventory/mappings', input, { 'X-Principal': 'forged-owner' })
    expect(mapping.status, mapping.text).toBe(200)
    expect(mapping.data).toMatchObject({ humanOwner: { id: actor.id }, reviewState: 'proposed', nativeBinding: 'unverified' })
    expect((await send('/api/agent-inventory/mappings', input)).data.code).toBe('REPLAY_DENIED')
    expect((await send('/api/agent-inventory/mappings', { ...input, purpose: 'Changed' })).data.code).toBe('IDEMPOTENCY_CONFLICT')
    expect((await send('/api/agent-inventory/shortlist', { ...scope, target: { ...target, processVersion: 2 }, requirements })).data.code).toBe('STALE_REVISION')
    expect((await send('/api/agent-inventory/fixtures', { ...scope, processId: 'missing', fixture, expectedSequence: 0, idempotencyKey: 'missing' })).status).toBe(403)
    expect((await send(`/api/processes/${process.id}/agent-mappings/mapping-one/history`)).data).toHaveLength(1)
    const reverse = await send('/api/agent-inventory/reverse-impact', { workspaceId: LOCAL_WORKSPACE_ID, reference: candidate.agent.pin.reference })
    expect(reverse.data).toHaveLength(1)
    revoked = true
    expect((await send(`/api/processes/${process.id}/agent-inventory`)).status).toBe(403)
    expect((await send('/api/agent-inventory/shortlist', { ...scope, target, requirements })).status).toBe(403)
  })

  it('retains sanitized evidence only through services with current context and independently enforced source permissions', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const actor: Principal = { id: 'evidence-owner', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader', 'steward'], sourceIds: [...blueprint.sources.map(source => source.id), 'evidence-fixture'] }] }
    let sourceAllowed = true
    const options: AppOptions = { TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => actor, lookup: () => actor }, authorizeEvidence: (_operation, _context, access) => access === null || sourceAllowed && access.scopeId === 'trusted-evidence-scope', clock: () => new Date('2026-09-11T13:00:00Z') }) } } }
    await start(options)
    const context = (await send(`/api/processes/${process.id}/context`)).data
    const at = '2026-09-11T12:00:00.000Z'
    const window = { start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' }
    const provenance = { kind: 'isolated-test' as const, sourceId: 'evidence-fixture', sourceRevision: '1', contentHash: 'a'.repeat(64), recordedAt: at, ownerId: actor.id }
    const access = { scopeId: 'trusted-evidence-scope', sourceIds: ['evidence-fixture'], requiredRoles: ['reader' as const] }
    const evidenceCase: EvidenceCase = { schemaVersion: 1, kind: 'case', id: 'case-one', context, correlationId: 'evidence-correlation', native: null, policy: null, testRevision: null, ownerId: actor.id, createdAt: at, window, metrics: [{ id: 'effort', unit: { dimension: 'duration', unit: 'minutes' }, window, ownerId: actor.id, baseline: { value: null, provenance: null }, direction: 'decrease' }], provenance, access }
    const event: EvidenceEventInput = { schemaVersion: 1, id: 'goal-one', caseId: evidenceCase.id, context, correlationId: evidenceCase.correlationId, kind: 'goal', outcome: 'not-measured', native: null, policy: null, testRevision: null, observedAt: at, ownerId: actor.id, measurements: [], provenance, access, details: { rawPayload: 'private text not retained', latencyMs: 2 } }
    const fixture = { schemaVersion: 1, kind: 'evidence-fixture', cases: [evidenceCase], events: [event] }
    expect((await send('/api/evidence/fixtures', { ...fixture, principal: actor })).status).toBe(422)
    const saved = await send('/api/evidence/fixtures', fixture)
    expect(saved.status, saved.text).toBe(200)
    expect(saved.data).toMatchObject({ insertedCases: 1, insertedEvents: 1, executionClaim: 'NOT_INFERRED' })
    expect((await send('/api/evidence/fixtures', fixture)).data).toMatchObject({ duplicateCases: 1, duplicateEvents: 1 })
    const listed = await send(`/api/processes/${process.id}/evidence/case-one`)
    expect(listed.data.events[0].record.details).toEqual({ latencyMs: 2 })
    expect(listed.text).not.toContain('private text')
    expect((await send('/api/evidence/fixtures', { ...fixture, events: [{ ...event, details: { latencyMs: 3 } }] })).status).toBe(409)
    expect((await send('/api/evidence/fixtures', { ...fixture, cases: [{ ...evidenceCase, context: { ...context, workspaceId: 'other' } }], events: [] })).status).toBe(403)
    expect((await send('/api/evidence/export', { context, caseId: 'case-one' })).data).toMatchObject({ businessApproval: 'NOT_GRANTED', executionClaim: 'NOT_INFERRED' })
    expect((await send('/api/evidence/baseline', { context, caseId: 'case-one' })).data.code).toBe('PROCESS_REVIEW_REQUIRED')
    sourceAllowed = false
    expect((await send('/api/evidence/fixtures', fixture)).status).toBe(403)
    expect((await send(`/api/processes/${process.id}/evidence/case-one`)).status).toBe(403)
    sourceAllowed = true
    await send('/api/blueprints', { ...blueprint, name: 'New evidence context' })
    expect((await send('/api/evidence/fixtures', fixture)).status).toBe(403)
    expect((await send('/api/evidence/export', { context, caseId: 'case-one' })).status).toBe(403)
    expect((await send(`/api/processes/${process.id}/evidence`)).data.cases[0].state).toBe('stale-revision')
  })

  it('rejects non-test identity composition even when options claim test mode', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(() => createApp(domain, { dataDirectory: directory, env: { NODE_ENV: 'test' }, TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => undefined, lookup: () => undefined } }) } } })).toThrow('NODE_ENV=test')
  })

  it('rejects all authority from missing, organization, wrong-role, or wrong-source principals', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const actor: Principal = { id: 'reader', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], roles: ['reader'], sourceIds: blueprint.sources.map(source => source.id) }] }
    await start({ TEST_ONLY: { workspace: { resolveRequest: () => ({ identity: { current: () => actor, lookup: () => actor } }) } } })
    const context = (await send(`/api/processes/${process.id}/context`)).data
    const request = { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, expectedRevision: context.blueprintRevision, correlationId: 'acl', idempotencyKey: 'acl-review', scope: 'process-acceptance', reason: 'Not authorized', expiresAt: new Date(Date.now() + 3_600_000).toISOString() }
    expect((await send('/api/governance/reviews', request)).status).toBe(403)
    actor.grants[0].sourceIds = []
    expect((await send(`/api/processes/${process.id}/governance`)).status).toBe(403)
    actor.authentication = 'organization'
    expect((await send(`/api/processes/${process.id}/governance`)).status).toBe(401)
    expect((await send('/api/governance/reviews', { ...request, principal: { ...actor, authentication: 'isolated-local' } })).status).toBe(401)
  })

  it('does not partially import colliding multi-blueprint packs and serializes concurrent namespace claims', async () => {
    await start()
    const pack = packFixture()
    pack.blueprints.push({ ...pack.blueprints[0], id: 'source-blueprint-two' })
    const occupied = { ...parseRequirementDocument('Occupied', '1. Read policy\n2. Review request'), id: 'collision-blueprint-2' }
    expect((await send('/api/blueprints', occupied)).status).toBe(201)
    const before = (await send('/api/process-catalog')).data
    const input = { content: encodeProcessPack(pack), namespace: 'collision', localOwner: 'Local editor', suppliedSanitized: true, workspaceId: LOCAL_WORKSPACE_ID, idempotencyKey: 'collision-command' }
    expect((await send('/api/packs/import', input)).data.code).toBe('PACK_COLLISION')
    expect((await send('/api/blueprints/collision-blueprint-1')).status).toBe(404)
    expect((await send('/api/process-catalog')).data).toEqual(before)
    const clean = { ...input, content: encodeProcessPack(packFixture()), namespace: 'concurrent' }
    const results = await Promise.all([send('/api/packs/import', { ...clean, idempotencyKey: 'first' }), send('/api/packs/import', { ...clean, idempotencyKey: 'second' })])
    expect(results.map(result => result.status).sort()).toEqual([201, 409])
    expect((await send('/api/process-catalog')).data).toHaveLength(before.length + 1)
  })

  it('executes an independently reviewed exact isolated action once and retains its effect across restart', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const identity = (id: string, kind: Principal['kind'], roles: GovernanceRole[]): Principal => ({ id, kind, authentication: 'isolated-local', grants: [{ workspaceId: LOCAL_WORKSPACE_ID, processIds: [process.id], sourceIds: blueprint.sources.map(source => source.id), roles }] })
    const maker = identity('maker', 'human', ['reader', 'steward'])
    const reviewer = identity('reviewer', 'human', ['reader', 'process-reviewer', 'action-reviewer', 'policy-admin'])
    const executor = identity('executor', 'agent', ['reader', 'action-proposer', 'executor'])
    const reader = identity('isolated-reader', 'agent', ['reader'])
    const identities = [maker, reviewer, executor, reader]
    const target = { kind: 'isolated-test-record' as const, id: 'fixture-record' }
    const versions = { capabilityVersion: 'capability-1', bindingVersion: 'binding-1', adapterVersion: '1' }
    const options: AppOptions = { TEST_ONLY: { workspace: { resolveRequest(request) {
      const actor = request.path.startsWith('/api/governance/decisions') || request.path.startsWith('/api/governance/policies') ? reviewer
        : request.path.startsWith('/api/governance/actions') || request.path === '/api/governance/observations' ? executor : maker
      return { identity: { current: () => actor, lookup: id => identities.find(candidate => candidate.id === id) }, clock: () => new Date('2026-09-11T12:00:00Z'), actionVersions: () => versions,
        actionFixture: { readIdentityId: reader.id, writeIdentityId: executor.id, state: { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, target, value: 0, version: 1 } } }
    } } } }
    await start(options)
    const context = (await send(`/api/processes/${process.id}/context`)).data
    const base = { workspaceId: LOCAL_WORKSPACE_ID, processId: process.id, expectedRevision: context.blueprintRevision, correlationId: 'action-correlation' }
    const expiresAt = '2026-09-11T13:00:00Z'
    const task = await send('/api/governance/reviews', { ...base, idempotencyKey: 'process-review', scope: 'process-acceptance', reason: 'Review fixture process', expiresAt })
    expect(task.status, task.text).toBe(200)
    const acceptance = await send('/api/governance/decisions', { ...base, idempotencyKey: 'process-decision', reviewId: task.data.id, subjectHash: task.data.subjectHash, scope: 'process-acceptance', outcome: 'approved', reason: 'Independent review', expiresAt })
    expect(acceptance.status, acceptance.text).toBe(200)
    const policy = await send('/api/governance/policies', { ...base, idempotencyKey: 'policy', processApprovalId: acceptance.data.id, executorId: executor.id, readIdentityId: reader.id, tool: 'isolated.set-value', target, versions, modes: ['exact-approval'], reversible: true, bounds: { minimumValue: 0, maximumValue: 100, maximumCostPerAction: 2, totalCostBudget: 2, maximumEffects: 1, evidenceMaxAgeMs: 300000, timeoutMs: 1000, maximumReconciliations: 3 }, reason: 'Isolated bounded test policy', expiresAt })
    expect(policy.status, policy.text).toBe(200)
    const observation = await send('/api/governance/observations', { ...base, idempotencyKey: 'observe', target })
    expect(observation.status, observation.text).toBe(200)
    const intent = await send('/api/governance/actions', { ...base, idempotencyKey: 'intent', policyId: policy.data.id, policyVersion: 1, executorId: executor.id, mode: 'exact-approval', tool: 'isolated.set-value', target, parameters: { value: 10 }, versions, observationId: observation.data.id, expectedStateHash: observation.data.stateHash, cost: 2, reason: 'Set isolated value', expiresAt })
    expect(intent.status, intent.text).toBe(200)
    const execute = { ...base, intentId: intent.data.id, intentHash: intent.data.contentHash }
    expect((await send('/api/governance/actions/execute', { ...execute, idempotencyKey: 'no-action-approval', approvalId: acceptance.data.id })).data.code).toBe('APPROVAL_REQUIRED')
    const decision = await send('/api/governance/decisions', { ...base, idempotencyKey: 'action-decision', reviewId: intent.data.reviewId, subjectHash: intent.data.contentHash, scope: 'business-action', outcome: 'approved', reason: 'Approve the exact isolated intent', expiresAt })
    expect(decision.status, decision.text).toBe(200)
    const request = { ...execute, idempotencyKey: 'execute-approved', approvalId: decision.data.id }
    for (const extra of [{ principal: reviewer }, { tool: 'native.write' }, { parameters: { value: 11 } }, { target: { ...target, id: 'other' } }]) {
      expect((await send('/api/governance/actions/execute', { ...request, ...extra })).status).toBe(422)
    }
    expect((await send('/api/governance/actions/execute', { ...request, workspaceId: 'other' })).status).toBe(403)
    const responses = await Promise.all([send('/api/governance/actions/execute', request), send('/api/governance/actions/execute', request)])
    expect(responses.map(response => response.status)).toEqual([200, 200])
    expect(responses[0].data.id).toBe(responses[1].data.id)
    const inspected = await send(`/api/processes/${process.id}/actions/${intent.data.id}`)
    expect(inspected.data.effect.status).toBe('succeeded')
    expect(inspected.data.evidence.outcome.state).toMatchObject({ value: 10, version: 2 })
    await new Promise<void>(resolve => server.close(() => resolve()))
    await runtime.close()
    await start(options)
    expect((await send('/api/governance/actions/execute', request)).data).toEqual(inspected.data.effect)
    const state = await send('/api/governance/observations', { ...base, idempotencyKey: 'read-after-restart', target })
    expect(state.data.state).toMatchObject({ value: 10, version: 2 })
    expect((await send('/api/process-catalog')).data.find((entry: any) => entry.id === process.id)).toEqual(process)
  })

  it('bounds analysis work and rejects oversized or deeply nested inputs on every offline endpoint', async () => {
    await start()
    const economics = createSyntheticEconomicsInput()
    economics.scenario.period.count = 120
    economics.scenario.variants = Array.from({ length: 16 }, (_unused, variantIndex) => ({ ...economics.scenario.variants[0], id: `variant-${variantIndex}`, steps: Array.from({ length: 32 }, (_unused, stepIndex) => ({ ...economics.scenario.variants[0].steps[0], id: `step-${stepIndex}` })) }))
    const costly = await send('/api/analysis/economics', { mode: 'isolated-sample', sampleId: 'bounded', input: economics })
    expect(costly.data.code, costly.text).toBe('ANALYSIS_BUDGET_EXCEEDED')
    for (const path of ['analysis/economics', 'analysis/models', 'analysis/design', 'evidence/fixtures', 'agent-inventory/fixtures', 'governance/reviews']) {
      expect((await send(`/api/${path}`, { text: 'x'.repeat(MAX_JSON_BYTES) })).status).toBe(413)
      expect((await send(`/api/${path}`, '{')).status).toBe(400)
      expect((await send(`/api/${path}`, {}, { 'Content-Encoding': 'gzip' })).status).toBe(415)
      const nested = '{"input":' + '['.repeat(40) + '0' + ']'.repeat(40) + '}'
      expect((await send(`/api/${path}`, nested)).status).toBe(422)
    }
  })
})