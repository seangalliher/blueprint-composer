import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { targetScopeSchema } from '../src/domain/capabilities.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { buildStudioDraftPlan } from '../src/domain/studio-draft.js'
import type { StudioAuthor, StudioDraftAccess } from './studio-author.js'
import { StudioDraftWorker, type StudioAccessEvidence } from './studio-jobs.js'
import { BlueprintStore } from './store.js'
import { TEST_WORKFLOW_URL, testRequest } from './test-fixtures.js'

describe('native draft creation worker', () => {
  const cleanup: (() => void)[] = []
  afterEach(() => { for (const operation of cleanup.splice(0)) operation() })
  const target = TEST_WORKFLOW_URL.replace(/2$/, '3')
  function accessFixture(): StudioDraftAccess {
    const url = new URL(TEST_WORKFLOW_URL)
    const observedAt = new Date()
    const evidence = { state: 'verified' as const, targetScope: targetScopeSchema.parse({ origin: url.origin, environmentId: url.pathname.split('/')[2], tenantId: null }), observedAt: observedAt.toISOString(), validUntil: new Date(observedAt.getTime() + 30_000).toISOString(), source: 'offline-browser-access-fixture' }
    return { listingUrl: TEST_WORKFLOW_URL.replace(/\/flows\/[^/]+$/, '/workflows'), authentication: { ...evidence, permission: 'authentication' }, authorization: { ...evidence, permission: 'create-review-draft' } }
  }
  function setup(author: StudioAuthor, accessEvidence?: () => StudioAccessEvidence) {
    const directory = mkdtempSync(join(tmpdir(), 'pbc-studio-jobs-'))
    const store = new BlueprintStore(directory, getSeedBlueprints())
    const stores = [store]
    cleanup.push(() => {
      for (const db of stores) db.close()
      rmSync(directory, { recursive: true, force: true })
    })
    const process = store.listProcesses()[2]
    const connect = (db: BlueprintStore) => new StudioDraftWorker(db, { accessValidation: 'at-authoring', ...author }, { workflowUrl: TEST_WORKFLOW_URL, browserEndpoint: 'http://127.0.0.1:9223' }, undefined, accessEvidence)
    const worker = connect(store)
    async function restart() {
      await worker.close()
      store.close()
      const reopened = new BlueprintStore(directory, getSeedBlueprints())
      stores.push(reopened)
      return { store: reopened, worker: connect(reopened) }
    }
    const request = { processId: process.id, processVersion: process.version, blueprintVersion: 1 }
    return { store, worker, process, request, restart }
  }

  it('links a verified newly created draft to its exact process and source version', async () => {
    const author: StudioAuthor = { create: vi.fn(async (plan, context) => {
      context.beforeCreate(accessFixture())
      context.onCreated(target)
      context.onStage('Checking saved roles')
      return { url: target, name: plan.name, kind: plan.kind, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), verified: true, createdAt: new Date().toISOString() }
    }) }
    const { store, worker, process, request } = setup(author)
    const job = worker.enqueue(request)
    expect(() => worker.enqueue(request)).toThrow('already running')
    await worker.waitForIdle()
    expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'succeeded', workflowUrl: target })
    expect(store.getProcess(process.id)?.workflows[0]).toMatchObject({ url: target, verification: 'browser-verified', lifecycle: 'draft', blueprintVersion: 1 })
    expect(author.create).toHaveBeenCalledTimes(1)
    await worker.close()
  })

  it('preserves a partial owned URL after an authoring failure without a successful mapping', async () => {
    const { store, worker, process, request } = setup({ create: async (_plan, context) => { context.beforeCreate(accessFixture()); context.onCreated(target); throw new Error('Private internal UI detail') } })
    const job = worker.enqueue(request)
    await worker.waitForIdle()
    expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'failed', workflowUrl: target })
    expect(store.getStudioDraft(job.id)?.error).not.toContain('Private')
    expect(store.getProcess(process.id)?.workflows).toEqual([])
    await worker.close()
  })

  // Two SQLite sessions on hosted Windows. Keep the worker's real deadline.
  it('verifies the same retained draft after restart without creating another workflow', { timeout: 60_000 }, async () => {
    const create = vi.fn<StudioAuthor['create']>(async (_plan, context) => { context.beforeCreate(accessFixture()); context.onCreated(target); throw new Error('Readback needs a retry') })
    const verifySaved: NonNullable<StudioAuthor['verifySaved']> = vi.fn(async (plan, url) => ({
      url, name: plan.name, kind: plan.kind, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), verified: true, createdAt: new Date().toISOString(),
    }))
    const initial = setup({ create, verifySaved })
    const job = initial.worker.enqueue(initial.request)
    await initial.worker.waitForIdle()
    const { store, worker } = await initial.restart()
    expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'failed', workflowUrl: target })
    expect(store.getProcess(job.processId)?.workflows).toHaveLength(0)
    expect(worker.verifyRetained(job.id).id).toBe(job.id)
    await worker.waitForIdle()
    expect(create).toHaveBeenCalledTimes(1)
    expect(verifySaved).toHaveBeenCalledTimes(1)
    expect(verifySaved).toHaveBeenCalledWith(create.mock.calls[0][0], target, expect.anything())
    expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'succeeded', workflowUrl: target })
    expect(store.getProcess(job.processId)?.workflows).toEqual([
      expect.objectContaining({ url: target, blueprintVersion: job.blueprintVersion, lifecycle: 'draft' }),
    ])
    expect(() => worker.verifyRetained(job.id)).toThrow()
    await worker.close()
  })

  it('refuses generator contention, stale requests, and a foreign or protected target', async () => {
    const { store, worker, request } = setup({ create: async (_plan, context) => { context.beforeCreate(accessFixture()); context.onCreated(TEST_WORKFLOW_URL); throw new Error('Must not continue') } })
    expect(() => worker.enqueue({ ...request, blueprintVersion: 99 })).toThrow('changed')
    const generation = store.createJob(testRequest())
    expect(() => worker.enqueue(request)).toThrow('already running')
    store.failJob(generation.id, 'GENERATION_INTERRUPTED')
    const job = worker.enqueue(request)
    await worker.waitForIdle()
    expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'failed' })
    expect(store.getStudioDraft(job.id)?.workflowUrl).toBeUndefined()
    await worker.close()
  })

  it.each([false, true])('blocks adapters without the access-check contract even with verified evidence: %s', async verified => {
    const { worker, request } = setup({ create: vi.fn(), accessValidation: undefined }, verified ? accessFixture : undefined)
    expect(worker.preflight(request)).toMatchObject({ canProceed: false, accessValidation: 'blocked', readiness: { workerReady: false, authentication: verified ? 'verified' : 'unknown', authorization: verified ? 'verified' : 'unknown' } })
    expect(() => worker.enqueue(request)).toThrow('preflight is blocked')
    await worker.close()
  })

  it.each(['denied', 'missing', 'stale'] as const)('blocks known %s access at preflight and enqueue without authoring', async state => {
    const create = vi.fn<StudioAuthor['create']>()
    const { worker, request, store, process } = setup({ create }, () => {
      const access = accessFixture()
      return { authentication: access.authentication, authorization: { ...access.authorization, state } }
    })
    expect(worker.preflight(request)).toMatchObject({ canProceed: false, accessValidation: 'blocked', readiness: { authorization: state } })
    expect(() => worker.enqueue(request)).toThrow('preflight is blocked')
    expect(create).not.toHaveBeenCalled()
    expect(store.listStudioDraftJobs(process.id).jobs).toEqual([])
    await worker.close()
  })

  it('requires fresh scoped access proof before any created callback or successful result', async () => {
    for (const mode of ['missing', 'denied', 'expired', 'foreign'] as const) {
      const mutation = vi.fn()
      const { worker, request, store } = setup({ create: vi.fn(async (plan, context) => {
        const access = accessFixture()
        if (mode === 'denied') access.authorization.state = 'denied'
        if (mode === 'expired') access.authorization.validUntil = access.authorization.observedAt
        if (mode === 'foreign') access.listingUrl = 'https://example.test/workflows'
        if (mode !== 'missing') context.beforeCreate(access)
        context.onCreated(target)
        mutation()
        return { url: target, name: plan.name, kind: plan.kind, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), verified: true, createdAt: new Date().toISOString() }
      }) })
      const job = worker.enqueue(request)
      await worker.waitForIdle()
      expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'failed' })
      expect(store.getStudioDraft(job.id)?.workflowUrl).toBeUndefined()
      expect(mutation).not.toHaveBeenCalled()
      await worker.close()
    }
  })

  it('rebuilds the pinned scope before creation and refuses changes after enqueue', async () => {
    const mutation = vi.fn()
    const { worker, request, store, process } = setup({ create: async (_plan, context) => {
      context.beforeCreate(accessFixture())
      mutation()
      throw new Error('Must not create')
    } })
    const preflight = worker.preflight(request)
    expect(preflight).toMatchObject({ canProceed: true, accessValidation: 'at-authoring', requiresAccessCheck: true })
    expect(preflight.requiredConsent.map(consent => consent.code)).toEqual(['pinned-review-scope', 'unknown-cost', 'check-access-before-creation'])
    const job = worker.enqueue({ ...request, preflightToken: preflight.preflightToken })
    const blueprint = store.getBlueprint(process.blueprintId)!
    store.saveEditedBlueprint({ ...blueprint, name: `${blueprint.name} changed` })
    await worker.waitForIdle()
    expect(store.getStudioDraft(job.id)).toMatchObject({ status: 'failed' })
    expect(mutation).not.toHaveBeenCalled()
    await worker.close()
  })

  it('rejects altered confirmation tokens and caller-supplied roles, costs, access, or plans without creating a job', async () => {
    const create = vi.fn<StudioAuthor['create']>()
    const { worker, request, store, process } = setup({ create })
    expect(() => worker.enqueue({ ...request, preflightToken: '0'.repeat(64) })).toThrow('confirmed review scope changed')
    for (const field of ['includedRoles', 'costUncertainty', 'accessValidation', 'authentication', 'plan']) {
      expect(() => worker.enqueue({ ...request, [field]: [] })).toThrow()
    }
    expect(store.listStudioDraftJobs(process.id).jobs).toEqual([])
    expect(create).not.toHaveBeenCalled()
    await worker.close()
  })

  it('does not bypass retained-failure or incomplete-history blocks through POST enqueue', async () => {
    const create = vi.fn<StudioAuthor['create']>(async () => { throw new Error('Failed before proof') })
    const { worker, request, store, process } = setup({ create })
    worker.enqueue(request)
    await worker.waitForIdle()
    expect(worker.preflight(request).blockers.map(blocker => blocker.code)).toContain('prior-creation-uncertain')
    expect(() => worker.enqueue(request)).toThrow('preflight is blocked')
    const listing = vi.spyOn(store, 'listStudioDraftJobs').mockReturnValue({ jobs: [], complete: false, total: 1, hasMore: true })
    expect(worker.preflight(request).blockers.map(blocker => blocker.code)).toContain('history-unknown')
    expect(() => worker.enqueue(request)).toThrow('preflight is blocked')
    listing.mockRestore()
    expect(store.listStudioDraftJobs(process.id).jobs).toHaveLength(1)
    expect(create).toHaveBeenCalledTimes(1)
    await worker.close()
  })

  it('lets a person release a failed creation that kept no URL, once, without changing anything else on the job', async () => {
    const create = vi.fn<StudioAuthor['create']>(async () => { throw new Error('Failed before proof') })
    const { worker, request, store, process } = setup({ create })
    const failed = worker.enqueue(request)
    await worker.waitForIdle()
    const before = store.getStudioDraft(failed.id)!
    expect(before).toMatchObject({ status: 'failed' })
    expect(before.reconciliation).toBeUndefined()
    expect(() => worker.enqueue(request)).toThrow('preflight is blocked')

    const note = 'Searched the workflow list for the draft name.'
    const reconciled = store.reconcileStudioDraft(failed.id, { outcome: 'no-draft-found', note })
    expect(reconciled).toEqual({ ...before, reconciliation: { outcome: 'no-draft-found', note, reconciledAt: expect.any(String) } })
    expect(store.getStudioDraft(failed.id)).toEqual(reconciled)
    expect(store.getProcessHistory(process.id).entries[0]).toMatchObject({ actions: ['review-failure'], job: { id: failed.id, status: 'failed' } })
    expect(() => store.reconcileStudioDraft(failed.id, { outcome: 'no-draft-found', note: 'Another check' })).toThrow('has not been reconciled yet')
    expect(store.getStudioDraft(failed.id)!.reconciliation!.note).toBe(note)

    expect(worker.preflight(request).blockers).toEqual([])
    worker.enqueue(request)
    await worker.waitForIdle()
    expect(create).toHaveBeenCalledTimes(2)
    expect(worker.preflight(request).blockers.map(blocker => blocker.code)).toEqual(['prior-creation-uncertain'])
    await worker.close()
  })

  it('refuses to reconcile anything but a failed creation that kept no workflow URL', async () => {
    const note = { outcome: 'no-draft-found' as const, note: 'Searched the workflow list for the draft name.' }
    const kept = setup({ create: async (_plan, context) => { context.beforeCreate(accessFixture()); context.onCreated(target); throw new Error('Readback needs a retry') } })
    const retained = kept.worker.enqueue(kept.request)
    await kept.worker.waitForIdle()
    expect(kept.store.getStudioDraft(retained.id)).toMatchObject({ status: 'failed', workflowUrl: target })
    expect(() => kept.store.reconcileStudioDraft(retained.id, note)).toThrow('has not been reconciled yet')
    expect(kept.worker.preflight(kept.request).blockers.map(blocker => blocker.code)).toEqual(['retained-artifact'])
    await kept.worker.close()

    const created = setup({ create: async (plan, context) => {
      context.beforeCreate(accessFixture())
      context.onCreated(target)
      return { url: target, name: plan.name, kind: plan.kind, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), verified: true, createdAt: new Date().toISOString() }
    } })
    const succeeded = created.worker.enqueue(created.request)
    await created.worker.waitForIdle()
    expect(created.store.getStudioDraft(succeeded.id)?.status).toBe('succeeded')
    expect(() => created.store.reconcileStudioDraft(succeeded.id, note)).toThrow('has not been reconciled yet')
    const queued = created.store.createStudioDraft(buildStudioDraftPlan(created.process, created.store.getBlueprint(created.process.blueprintId)!))
    expect(() => created.store.reconcileStudioDraft(queued.id, note)).toThrow('has not been reconciled yet')
    expect(() => created.store.reconcileStudioDraft('missing', note)).toThrow('not found')
    expect(() => created.store.reconcileStudioDraft(succeeded.id, { outcome: 'draft-found', note: 'x' } as never)).toThrow()
    expect(() => created.store.reconcileStudioDraft(succeeded.id, { outcome: 'no-draft-found', note: '   ' })).toThrow()
    expect([succeeded.id, queued.id].map(id => created.store.getStudioDraft(id)?.reconciliation)).toEqual([undefined, undefined])
    await created.worker.close()
  })
})