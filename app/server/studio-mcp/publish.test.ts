import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { createExactScopeApproval } from '../../src/domain/service-evaluation.js'
import { BlueprintStore } from '../store.js'
import { StudioConnection } from './connection.js'
import { contractFingerprint, snapshotTool, type ContractSnapshot } from './contract.js'
import { FakeBridge, type FakeResult } from './fake-bridge.js'
import { approvedPublishGrants, authoringGrants, StudioPolicy, type ToolDescriptor } from './policy.js'
import { StudioMcpPublisher } from './publish.js'
import { StudioMcpSession } from './session.js'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const ENV_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_ENV_ID = '99999999-9999-4999-8999-999999999999'
const FLOW_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_FLOW_ID = '44444444-4444-4444-8444-444444444444'
const MINUTE = 60_000

function manageWorkflowsTool(actions: readonly string[] = ['create', 'get_definition', 'get_summary', 'publish', 'test']): ToolDescriptor {
  return {
    name: 'manage_workflows',
    description: 'Manage Copilot Studio workflows.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: actions }, parameters: { type: 'object' } }, required: ['action'] },
  }
}

function baseline(tool: ToolDescriptor): ContractSnapshot {
  const onlineTools = [snapshotTool(tool)]
  return {
    schemaVersion: 1,
    probedAt: '2026-12-13T00:00:00Z',
    bridgeVersion: '1.0.2',
    ring: 'preview',
    localTools: [],
    onlineTools,
    fingerprint: contractFingerprint([], onlineTools),
    calls: [],
  }
}

interface Workflow {
  state: string
  revision: string | undefined
  /** Set by a test to make the summary keep reading as it is for this many more reads, and then turn Activated. */
  activateAfterReads?: number
  /** The service answers that it does not have the workflow, with its own not-found code. */
  missing?: boolean
  /** Reads fail with free text that only reads like a not-found, which is not the service's own code. */
  notFoundText?: boolean
  /** Reads fail with an error that does not say the workflow is missing. */
  failReads?: boolean
}

interface HarnessOptions {
  readonly workflow?: Partial<Workflow>
  readonly liveTool?: ToolDescriptor
  readonly baselineTool?: ToolDescriptor
  /** What the service answers to `publish`. The default publishes the workflow. */
  readonly onPublish?: (workflow: Workflow) => FakeResult | Promise<FakeResult>
  /** Serves each read from the bridge's cache until the cache is cleared, as the live bridge does for up to a minute. */
  readonly cacheReads?: boolean
  /** Runs when the service is asked for the revision, which is the last read before the publish call. */
  readonly onDefinitionRead?: () => void
  /** What the service answers to `create`. A test holds this open to keep the session busy while a publish waits behind it. */
  readonly onCreate?: () => FakeResult | Promise<FakeResult>
  /** Makes the bridge refuse to discard its cached reads. */
  readonly clearCacheFails?: boolean
}

async function open(options: HarnessOptions = {}) {
  const workflow: Workflow = { state: 'Draft', revision: 'rev-5', ...options.workflow }
  const publishCalls: unknown[] = []
  const summaryReads: number[] = []
  /** What reached the service or the bridge, in order. A read the bridge answered from its cache is not listed. */
  const events: string[] = []
  const readCache = new Map<string, FakeResult>()
  const tool = options.liveTool ?? manageWorkflowsTool()
  const serve = async (args: Record<string, unknown>): Promise<FakeResult> => {
    if (args.action === 'get_summary' || args.action === 'get_definition') {
      if (workflow.missing) return { isError: true, json: { error: { code: 'workflow_not_found', message: 'The workflow was not found.' } } }
      if (workflow.notFoundText) return { isError: true, text: 'The workflow was not found.' }
      if (workflow.failReads) return { isError: true, text: 'The service is unavailable.' }
    }
    if (args.action === 'get_summary') {
      summaryReads.push(1)
      if (workflow.activateAfterReads !== undefined) {
        if (workflow.activateAfterReads <= 0) {
          workflow.state = 'Activated'
          workflow.activateAfterReads = undefined
        } else {
          workflow.activateAfterReads -= 1
        }
      }
      return { json: { status: 'succeeded', data: { summary: { state: workflow.state } } } }
    }
    if (args.action === 'get_definition') {
      options.onDefinitionRead?.()
      return { json: { status: 'succeeded', data: workflow.revision ? { revision: workflow.revision } : {} } }
    }
    if (args.action === 'create' && options.onCreate) return options.onCreate()
    if (args.action === 'publish') {
      publishCalls.push(args.parameters)
      if (options.onPublish) return options.onPublish(workflow)
      workflow.state = 'Activated'
      return { json: { status: 'succeeded', data: { workflowId: FLOW_ID, publicationRequested: true } } }
    }
    return { isError: true, text: 'Unexpected' }
  }
  const bridge = new FakeBridge({
    signedIn: true,
    account: { username: 'tester@example.test' },
    environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
    onlineTools: [tool],
    handlers: {
      copilot_studio_clear_read_cache: () => {
        if (options.clearCacheFails) return { isError: true, text: 'The cache is unavailable.' }
        events.push('clear-cache')
        readCache.clear()
        return { json: { cleared: true } }
      },
      manage_workflows: async (args) => {
        const action = String(args.action)
        const cacheable = options.cacheReads && (action === 'get_summary' || action === 'get_definition')
        const cached = cacheable ? readCache.get(action) : undefined
        if (cached) return cached
        events.push(action)
        const answer = await serve(args)
        if (cacheable) readCache.set(action, answer)
        return answer
      },
    },
  })
  const connection = new StudioConnection({
    allowedEnvironmentTypes: ['sandbox'],
    openSession: async () => {
      await bridge.start()
      return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedPublishGrants, negotiation: 'legacy' })
    },
  })
  await connection.selectEnvironment(ENV_ID)
  // The session stamps an uncertain write with the real clock, so the publisher's clock starts there and only moves forward.
  let offsetMs = 0
  const waits: number[] = []
  const publisher = (persistence?: ConstructorParameters<typeof StudioMcpPublisher>[3]) => new StudioMcpPublisher(
    connection,
    async () => baseline(options.baselineTool ?? tool),
    () => new Date(Date.now() + offsetMs),
    persistence,
    { wait: async ms => { waits.push(ms) }, publishTimeoutMs: 50 },
  )
  const approval = (id: string, overrides: Partial<Parameters<typeof createExactScopeApproval>[0]> = {}) => createExactScopeApproval({
    id,
    operation: 'publish-workflow',
    environmentId: ENV_ID,
    workflowId: FLOW_ID,
    serviceRevision: 'rev-5',
    blueprintId: 'bp-1',
    blueprintVersion: 2,
    approvedAt: new Date(Date.now() + offsetMs - 5 * MINUTE).toISOString(),
    expiresAt: new Date(Date.now() + offsetMs + 30 * MINUTE).toISOString(),
    note: `Approval ${id}`,
    ...overrides,
  }, sha256)
  return {
    connection,
    workflow,
    publishCalls,
    summaryReads,
    events,
    waits,
    publisher,
    approval,
    advance: (ms: number) => { offsetMs += ms },
    close: () => connection.close(),
  }
}

const request = {
  workflowId: FLOW_ID,
  expectedEnvironmentId: ENV_ID,
  expectedRevision: 'rev-5',
  blueprintId: 'bp-1',
  blueprintVersion: 2,
}

const pause = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds))

/**
 * A harness where another call takes the session right after the publisher reads the revision for the first time, and
 * holds it, so the publish waits in the queue. `whileWaiting` registers what happens in the world while it waits, and
 * `release` lets the call ahead finish.
 */
async function openWithQueueAhead(options: { onQueueAheadDone?: () => void } = {}) {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const hooks: { whileWaiting?: () => void; holder?: Awaited<ReturnType<typeof open>> } = {}
  let held = false
  const h = await open({
    onDefinitionRead: () => {
      if (held) return
      held = true
      void hooks.holder?.connection.callOnlineTool('manage_workflows', { action: 'create', parameters: {} })
    },
    onCreate: async () => {
      await gate
      hooks.whileWaiting?.()
      options.onQueueAheadDone?.()
      return { json: { status: 'succeeded', data: {} } }
    },
  })
  hooks.holder = h
  return { h, release, whileWaiting: (change: () => void) => { hooks.whileWaiting = change } }
}

describe('confirmed publish of a reviewed draft (#106)', () => {
  it('refuses a missing, wrong-operation, wrong-scope, expired or tampered approval without reading or publishing', async () => {
    const h = await open()
    try {
      const publisher = h.publisher()
      await expect(publisher.publishApproved(request, undefined)).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      for (const operation of ['run-workflow-test', 'enable-workflow', 'run-evaluation-suite'] as const) {
        await expect(publisher.publishApproved(request, h.approval(`appr-${operation}`, { operation }))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      }
      await expect(publisher.publishApproved(request, h.approval('appr-env', { environmentId: OTHER_ENV_ID }))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      await expect(publisher.publishApproved(request, h.approval('appr-flow', { workflowId: '33333333-3333-4333-8333-333333333333' }))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      await expect(publisher.publishApproved(request, h.approval('appr-rev', { serviceRevision: 'rev-4' }))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      await expect(publisher.publishApproved(request, h.approval('appr-bp', { blueprintVersion: 3 }))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      await expect(publisher.publishApproved(request, h.approval('appr-old', { approvedAt: new Date(Date.now() - 60 * MINUTE).toISOString(), expiresAt: new Date(Date.now() - 30 * MINUTE).toISOString() }))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      await expect(publisher.publishApproved(request, { ...h.approval('appr-tamper'), note: 'Edited after approval' })).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      expect(h.publishCalls).toHaveLength(0)
      expect(h.summaryReads).toHaveLength(0)
    } finally {
      await h.close()
    }
  })

  it('publishes a draft at the approved revision, reads Activated back, and refuses to replay the approval', async () => {
    const h = await open()
    try {
      const publisher = h.publisher()
      const first = h.approval('appr-1')
      const published = await publisher.publishApproved(request, first)
      expect(published).toMatchObject({ status: 'published', state: 'Activated', revision: 'rev-5', environmentId: ENV_ID, workflowId: FLOW_ID })
      // The service takes the workflow and nothing else: no enablement, no confirmation flag, no test input.
      expect(h.publishCalls).toEqual([{ workflowId: FLOW_ID }])
      await expect(publisher.publishApproved(request, first)).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED', detail: expect.stringContaining('consumed') })
      expect(h.publishCalls).toHaveLength(1)
    } finally {
      await h.close()
    }
  })

  it('does nothing when the workflow is already published, and does not spend the approval', async () => {
    const h = await open({ workflow: { state: 'Activated' } })
    try {
      const publisher = h.publisher()
      const unspent = h.approval('appr-unspent')
      await expect(publisher.publishApproved(request, unspent)).resolves.toMatchObject({ status: 'already-published', state: 'Activated' })
      expect(h.publishCalls).toHaveLength(0)
      h.workflow.state = 'Draft'
      await expect(publisher.publishApproved(request, unspent)).resolves.toMatchObject({ status: 'published' })
      expect(h.publishCalls).toHaveLength(1)
    } finally {
      await h.close()
    }
  })

  it('refuses any state but Draft and any revision but the approved one', async () => {
    const h = await open()
    try {
      const publisher = h.publisher()
      for (const state of ['Suspended', 'Published', 'Started', 'Enabled', 'Deleted']) {
        h.workflow.state = state
        await expect(publisher.publishApproved(request, h.approval(`appr-${state}`))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      }
      h.workflow.state = 'Draft'
      h.workflow.revision = 'rev-6'
      await expect(publisher.publishApproved(request, h.approval('appr-moved'))).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
      h.workflow.revision = undefined
      await expect(publisher.publishApproved(request, h.approval('appr-unreadable'))).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
      expect(h.publishCalls).toHaveLength(0)
    } finally {
      await h.close()
    }
  })

  it('refuses another environment, a changed contract and a service that does not offer publish', async () => {
    const h = await open()
    try {
      await expect(h.publisher().publishApproved({ ...request, expectedEnvironmentId: OTHER_ENV_ID }, h.approval('appr-other', { environmentId: OTHER_ENV_ID }))).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
      expect(h.publishCalls).toHaveLength(0)
    } finally {
      await h.close()
    }

    const changed = await open({ baselineTool: manageWorkflowsTool(['create', 'get_definition']) })
    try {
      await expect(changed.publisher().publishApproved(request, changed.approval('appr-contract'))).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED' })
      expect(changed.publishCalls).toHaveLength(0)
    } finally {
      await changed.close()
    }

    const withoutPublish = manageWorkflowsTool(['create', 'get_definition', 'get_summary', 'test'])
    const missing = await open({ liveTool: withoutPublish, baselineTool: withoutPublish })
    try {
      await expect(missing.publisher().publishApproved(request, missing.approval('appr-missing'))).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED', detail: expect.stringContaining('publish') })
      expect(missing.publishCalls).toHaveLength(0)
    } finally {
      await missing.close()
    }
  })

  it('reports a refusal from the service as a failure, not an uncertain write, and still spends the approval', async () => {
    const h = await open({ onPublish: () => ({ json: { status: 'failed', error: { code: 'validation', message: 'The workflow has unresolved connections.' } } }) })
    try {
      const publisher = h.publisher()
      const spent = h.approval('appr-refused')
      await expect(publisher.publishApproved(request, spent)).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED', detail: expect.stringContaining('unresolved connections') })
      expect(h.connection.uncertainWrite).toBeUndefined()
      await expect(publisher.publishApproved(request, spent)).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      // A fresh approval can try again, because the failure was definite.
      await expect(publisher.publishApproved(request, h.approval('appr-refused-again'))).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED' })
      expect(h.publishCalls).toHaveLength(2)
    } finally {
      await h.close()
    }
  })

  it('treats any other tool error as an uncertain write, because the bridge reports a lost connection that way and says a write may have completed', async () => {
    const answers = [
      'The network request timed out before a complete response was received (ETIMEDOUT). Check network/proxy settings and endpoint availability before explicitly retrying. A write may have completed; inspect the artifact before retrying.',
      'The workflow could not be published.',
    ]
    for (const text of answers) {
      const h = await open({ onPublish: () => ({ isError: true, text }) })
      try {
        const publisher = h.publisher()
        await expect(publisher.publishApproved(request, h.approval('appr-error'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN', detail: expect.stringContaining('answered with an error') })
        // The draft still reads as a draft, and another publish is still blocked: the first one may be on its way.
        await expect(publisher.publishApproved(request, h.approval('appr-again'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN', detail: expect.stringContaining('ten minutes') })
        expect(h.publishCalls).toHaveLength(1)
        // Reading settles it once the workflow reads as published.
        h.workflow.state = 'Activated'
        await expect(publisher.reconcile({ workflowId: FLOW_ID, expectedEnvironmentId: ENV_ID })).resolves.toMatchObject({ published: true, released: true, blocked: false })
      } finally {
        await h.close()
      }
    }
  })

  it('fails closed when the bridge cannot discard its cached reads, and sends nothing', async () => {
    const h = await open({ clearCacheFails: true })
    try {
      await expect(h.publisher().publishApproved(request, h.approval('appr-cache'))).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED', detail: expect.stringContaining('cached reads') })
      expect(h.summaryReads).toHaveLength(0)
      expect(h.publishCalls).toHaveLength(0)
    } finally {
      await h.close()
    }
  })

  it('blocks another publish for ten minutes after an unconfirmed one, settles it when the workflow reads Activated, and frees it later', async () => {
    const h = await open({ onPublish: () => ({ json: { status: 'accepted', data: { workflowId: FLOW_ID } } }) })
    try {
      const publisher = h.publisher()
      await expect(publisher.publishApproved(request, h.approval('appr-pending'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      // It read the state six times before giving up, and waited between the reads.
      expect(h.waits).toHaveLength(5)
      expect(h.publishCalls).toHaveLength(1)

      await expect(publisher.publishApproved(request, h.approval('appr-blocked'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN', detail: expect.stringContaining('ten minutes') })
      expect(h.publishCalls).toHaveLength(1)

      // The service finishes on its own: the next attempt finds the workflow published and calls nothing.
      h.workflow.state = 'Activated'
      await expect(publisher.publishApproved(request, h.approval('appr-after'))).resolves.toMatchObject({ status: 'already-published' })
      expect(h.publishCalls).toHaveLength(1)

      // A publish that never took effect is freed after ten minutes and may be tried again with a new approval.
      h.workflow.state = 'Draft'
      await expect(publisher.publishApproved(request, h.approval('appr-second'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      expect(h.publishCalls).toHaveLength(2)
      h.advance(11 * MINUTE)
      await expect(publisher.publishApproved(request, h.approval('appr-third'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      expect(h.publishCalls).toHaveLength(3)
    } finally {
      await h.close()
    }
  })

  it('settles a publish whose call timed out when the workflow reads Activated', async () => {
    const h = await open({
      onPublish: (workflow) => {
        workflow.state = 'Activated'
        return new Promise<FakeResult>(() => undefined)
      },
    })
    try {
      const published = await h.publisher().publishApproved(request, h.approval('appr-timeout'))
      expect(published).toMatchObject({ status: 'published', state: 'Activated' })
      expect(h.connection.uncertainWrite).toBeUndefined()
    } finally {
      await h.close()
    }
  })

  it('reports a call that timed out while the workflow still reads Draft as an uncertain write that is recorded for that workflow only, and leaves the session open to other writes', async () => {
    let hung = false
    const h = await open({
      onPublish: (workflow) => {
        if (!hung) {
          hung = true
          return new Promise<FakeResult>(() => undefined)
        }
        workflow.state = 'Activated'
        return { json: { status: 'succeeded', data: {} } }
      },
      onCreate: () => ({ json: { status: 'succeeded', data: {} } }),
    })
    try {
      const publisher = h.publisher()
      // The person gets the recovery path for an unconfirmed write, not the transport's timeout.
      await expect(publisher.publishApproved(request, h.approval('appr-lost'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN', detail: expect.stringContaining('may or may not have been applied') })
      expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(true)
      await expect(publisher.publishApproved(request, h.approval('appr-blocked'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      expect(h.publishCalls).toHaveLength(1)

      // Nothing else is blocked: the session is open to an unrelated write and to a publish of another workflow.
      expect(h.connection.uncertainWrite).toBeUndefined()
      await expect(h.connection.callOnlineTool('manage_workflows', { action: 'create', parameters: {} })).resolves.toMatchObject({ isError: false })
      await expect(publisher.publishApproved({ ...request, workflowId: OTHER_FLOW_ID }, h.approval('appr-other', { workflowId: OTHER_FLOW_ID }))).resolves.toMatchObject({ status: 'published', workflowId: OTHER_FLOW_ID })
      expect(publisher.hasUnresolvedPublish(ENV_ID, OTHER_FLOW_ID)).toBe(false)
    } finally {
      await h.close()
    }
  })

  it('refuses a publish as blocked, sending and spending nothing, while another write has an unconfirmed outcome', async () => {
    const h = await open({ onCreate: () => new Promise<FakeResult>(() => undefined) })
    try {
      // A create that never answers closes the session to every other durable write.
      await expect(h.connection.callOnlineTool('manage_workflows', { action: 'create', parameters: {} }, { timeoutMs: 50 })).rejects.toMatchObject({ code: 'STUDIO_CALL_TIMEOUT' })
      expect(h.connection.uncertainWrite).toBeDefined()
      const publisher = h.publisher()
      const approval = h.approval('appr-blocked-by-create')
      // It is another write's attempt, so it must not read as this workflow's attempt.
      await expect(publisher.publishApproved(request, approval)).rejects.toMatchObject({ code: 'STUDIO_WRITE_BLOCKED' })
      expect(h.publishCalls).toHaveLength(0)
      expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(false)
      // Once that write is settled by its own flow, the same approval publishes.
      h.connection.acknowledgeUncertainWriteIfReconciled(h.connection.uncertainWrite!, new Date(Date.now() + 1000).toISOString())
      await expect(publisher.publishApproved(request, approval)).resolves.toMatchObject({ status: 'published' })
    } finally {
      await h.close()
    }
  })

  it('waits for the state to read Activated after an accepted request', async () => {
    const h = await open({
      onPublish: (workflow) => {
        workflow.activateAfterReads = 2
        return { json: { status: 'accepted', data: {} } }
      },
    })
    try {
      const published = await h.publisher().publishApproved(request, h.approval('appr-slow'))
      expect(published).toMatchObject({ status: 'published', state: 'Activated' })
      expect(h.waits.length).toBeGreaterThanOrEqual(2)
    } finally {
      await h.close()
    }
  })

  it('runs the caller\'s recheck right before the approval is consumed, and a refusal there spends nothing and blocks nothing', async () => {
    const h = await open()
    try {
      const publisher = h.publisher()
      const kept = h.approval('appr-recheck')
      await expect(publisher.publishApproved({ ...request, beforeDispatch: () => { throw new Error('The process changed.') } }, kept)).rejects.toThrow('The process changed.')
      expect(h.publishCalls).toHaveLength(0)
      expect(h.connection.uncertainWrite).toBeUndefined()
      // Nothing was consumed and nothing is locked, so the same approval still works once the caller's records hold again.
      await expect(publisher.publishApproved({ ...request, beforeDispatch: () => undefined }, kept)).resolves.toMatchObject({ status: 'published' })
      expect(h.publishCalls).toHaveLength(1)
    } finally {
      await h.close()
    }
  })

  it('rechecks and spends the approval when the publish has its turn in the session queue, not when it was requested', async () => {
    const order: string[] = []
    let recheckRan!: () => void
    const rechecked = new Promise<'rechecked'>(resolve => { recheckRan = () => resolve('rechecked') })
    let processChanged = false
    const { h, release: releaseQueue } = await openWithQueueAhead({ onQueueAheadDone: () => { order.push('queue ahead finished') } })
    try {
      const publisher = h.publisher()
      const approval = h.approval('appr-queued')
      const pending = publisher.publishApproved({
        ...request,
        beforeDispatch: () => {
          order.push('recheck')
          recheckRan()
          if (processChanged) throw new Error('The process changed.')
        },
      }, approval)
      // While the queue ahead holds the session, the recheck has not run and the publish has not been sent.
      const early = await Promise.race([rechecked, new Promise<'waiting'>(resolve => setTimeout(() => resolve('waiting'), 150))])
      expect(early).toBe('waiting')
      expect(h.publishCalls).toHaveLength(0)
      // The person's records change while the publish waits.
      processChanged = true
      releaseQueue()
      await expect(pending).rejects.toThrow('The process changed.')
      expect(order).toEqual(['queue ahead finished', 'recheck'])
      expect(h.publishCalls).toHaveLength(0)
      expect(h.connection.uncertainWrite).toBeUndefined()

      // The approval was not spent by the refusal, and nothing is locked.
      processChanged = false
      await expect(publisher.publishApproved(request, approval)).resolves.toMatchObject({ status: 'published' })
      expect(h.publishCalls).toHaveLength(1)
    } finally {
      releaseQueue()
      await h.close()
    }
  })

  it('reads the state and the revision again when the publish has its turn, and refuses what changed while it waited, sending and spending nothing', async () => {
    const edited = await openWithQueueAhead()
    try {
      const publisher = edited.h.publisher()
      const approval = edited.h.approval('appr-edited')
      // Someone edits the draft in Copilot Studio while the publish waits behind the other call.
      edited.whileWaiting(() => { edited.h.workflow.revision = 'rev-6' })
      const pending = publisher.publishApproved(request, approval)
      await pause(100)
      edited.release()
      await expect(pending).rejects.toMatchObject({ code: 'VERSION_CONFLICT', detail: expect.stringContaining('while the publish waited') })
      expect(edited.h.publishCalls).toHaveLength(0)
      expect(edited.h.connection.uncertainWrite).toBeUndefined()

      // The approval is unspent and nothing is locked, so the same approval publishes once the draft is back at its revision.
      edited.h.workflow.revision = 'rev-5'
      await expect(publisher.publishApproved(request, approval)).resolves.toMatchObject({ status: 'published' })
      expect(edited.h.publishCalls).toHaveLength(1)
    } finally {
      edited.release()
      await edited.h.close()
    }

    // Someone else publishes it while it waits. Nothing is sent, and the next request finds it published.
    const taken = await openWithQueueAhead()
    try {
      const publisher = taken.h.publisher()
      const approval = taken.h.approval('appr-taken')
      taken.whileWaiting(() => { taken.h.workflow.state = 'Activated' })
      const pending = publisher.publishApproved(request, approval)
      await pause(100)
      taken.release()
      await expect(pending).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED', detail: expect.stringContaining('only a draft can be published') })
      expect(taken.h.publishCalls).toHaveLength(0)
      await expect(publisher.publishApproved(request, approval)).resolves.toMatchObject({ status: 'already-published' })
      expect(taken.h.publishCalls).toHaveLength(0)
    } finally {
      taken.release()
      await taken.h.close()
    }
  })

  it('reads fresh before every decision, because the bridge serves cached reads for up to a minute', async () => {
    const h = await open({ cacheReads: true })
    try {
      const publisher = h.publisher()
      const warm = async () => {
        for (const action of ['get_summary', 'get_definition']) {
          await h.connection.callOnlineTool('manage_workflows', { action, parameters: { workflowId: FLOW_ID } })
        }
      }
      /** Everything the publisher asked the service for since `from` was read right after the cache was cleared. */
      const expectFreshReads = (from: number) => {
        const run = h.events.slice(from)
        const reads = run.flatMap((event, index) => (event === 'get_summary' || event === 'get_definition' ? [index] : []))
        expect(reads.length).toBeGreaterThanOrEqual(2)
        for (const index of reads) expect(run[index - 1], `read ${index} of ${run.join(', ')}`).toBe('clear-cache')
      }

      // The cache holds a draft at the approved revision, and the service has moved on since.
      await warm()
      h.workflow.revision = 'rev-6'
      let from = h.events.length
      await expect(publisher.publishApproved(request, h.approval('appr-moved'))).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
      expectFreshReads(from)
      expect(h.publishCalls).toHaveLength(0)

      // The cache now holds the moved revision, and the service is back at the approved one.
      h.workflow.revision = 'rev-5'
      from = h.events.length
      await expect(publisher.publishApproved(request, h.approval('appr-back'))).resolves.toMatchObject({ status: 'published', revision: 'rev-5' })
      expectFreshReads(from)
      expect(h.publishCalls).toHaveLength(1)

      // The cache says Activated, and the service has the draft again. It is published only because it was read fresh.
      await warm()
      h.workflow.state = 'Draft'
      from = h.events.length
      await expect(publisher.publishApproved(request, h.approval('appr-draft-again'))).resolves.toMatchObject({ status: 'published' })
      expectFreshReads(from)
      expect(h.publishCalls).toHaveLength(2)

      // Settling an unconfirmed publish reads fresh too.
      from = h.events.length
      await expect(publisher.reconcile({ workflowId: FLOW_ID, expectedEnvironmentId: ENV_ID })).resolves.toMatchObject({ published: true })
      expectFreshReads(from)
    } finally {
      await h.close()
    }
  })

  describe('reconcile', () => {
    const settle = { workflowId: FLOW_ID, expectedEnvironmentId: ENV_ID }

    it('settles an unconfirmed publish by reading only, whatever revision the workflow is at now', async () => {
      const h = await open({ onPublish: () => ({ json: { status: 'accepted', data: {} } }) })
      try {
        const publisher = h.publisher()
        await expect(publisher.publishApproved(request, h.approval('appr-pending'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
        // Still a draft inside the ten minutes: the block stays.
        await expect(publisher.reconcile(settle)).resolves.toMatchObject({ state: 'Draft', published: false, released: false, blocked: true })
        await expect(publisher.publishApproved(request, h.approval('appr-blocked'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })

        // The service finishes later, at another revision than the one that was approved.
        h.workflow.state = 'Activated'
        h.workflow.revision = 'rev-9'
        await expect(publisher.reconcile(settle)).resolves.toMatchObject({ state: 'Activated', published: true, released: true, blocked: false, revision: 'rev-9' })
        expect(h.publishCalls).toHaveLength(1)
      } finally {
        await h.close()
      }
    })

    it('frees a stale block on a workflow that is still a draft', async () => {
      const h = await open({ onPublish: () => ({ json: { status: 'accepted', data: {} } }) })
      try {
        const publisher = h.publisher()
        await expect(publisher.publishApproved(request, h.approval('appr-pending'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
        h.advance(11 * MINUTE)
        await expect(publisher.reconcile(settle)).resolves.toMatchObject({ state: 'Draft', published: false, released: true, blocked: false })
        expect(h.publishCalls).toHaveLength(1)
      } finally {
        await h.close()
      }
    })

    it('settles a timed-out publish once the workflow reads as published, and refuses to read another environment\'s workflow', async () => {
      const h = await open({ onPublish: () => new Promise<FakeResult>(() => undefined) })
      try {
        const publisher = h.publisher()
        await expect(publisher.publishApproved(request, h.approval('appr-lost'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
        await expect(publisher.reconcile({ ...settle, expectedEnvironmentId: OTHER_ENV_ID })).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
        expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(true)

        h.workflow.state = 'Activated'
        await expect(publisher.reconcile(settle)).resolves.toMatchObject({ published: true, released: true, blocked: false })
        expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(false)
        expect(h.publishCalls).toHaveLength(1)
      } finally {
        await h.close()
      }
    })

    it('keeps the block in any state but published or draft, however old the attempt is, and frees it by the same rule for a check and for a retry', async () => {
      const h = await open({ onPublish: () => ({ json: { status: 'accepted', data: {} } }) })
      try {
        const publisher = h.publisher()
        await expect(publisher.publishApproved(request, h.approval('appr-pending'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
        h.advance(30 * MINUTE)
        h.workflow.state = 'Suspended'
        await expect(publisher.publishApproved(request, h.approval('appr-suspended'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
        await expect(publisher.reconcile(settle)).resolves.toMatchObject({ state: 'Suspended', published: false, released: false, blocked: true })
        expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(true)

        // A draft that old is freed by the check, and a retry that finds it freed goes through.
        h.workflow.state = 'Draft'
        await expect(publisher.publishApproved(request, h.approval('appr-retry'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN', detail: expect.stringContaining('did not confirm') })
        expect(h.publishCalls).toHaveLength(2)
        h.advance(30 * MINUTE)
        await expect(publisher.reconcile(settle)).resolves.toMatchObject({ state: 'Draft', released: true, blocked: false })
        expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(false)
      } finally {
        await h.close()
      }
    })

    it('frees the record when the service answers with its own not-found code, and keeps it for any other failed read, free text that only reads like not-found included', async () => {
      const h = await open({ onPublish: () => new Promise<FakeResult>(() => undefined) })
      try {
        const publisher = h.publisher()
        await expect(publisher.publishApproved(request, h.approval('appr-lost'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
        expect(publisher.listUnresolved(ENV_ID)).toHaveLength(1)

        h.workflow.failReads = true
        await expect(publisher.reconcile(settle)).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED' })
        h.workflow.failReads = false
        h.workflow.notFoundText = true
        await expect(publisher.reconcile(settle)).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED' })
        expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(true)

        // The service's own code means there is nothing left that a publish could complete.
        h.workflow.notFoundText = false
        h.workflow.missing = true
        await expect(publisher.reconcile(settle)).resolves.toMatchObject({ state: null, published: false, released: true, blocked: false, missing: true })
        expect(publisher.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(false)
        expect(publisher.listUnresolved(ENV_ID)).toEqual([])
        expect(h.connection.uncertainWrite).toBeUndefined()
      } finally {
        await h.close()
      }
    })
  })

  it('keeps the record of an unconfirmed publish across a restart, lists it for its environment only, and drops it once it is settled', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'pbc-publish-record-'))
    const store = new BlueprintStore(join(directory, 'publish.sqlite'), getSeedBlueprints())
    const h = await open({ onPublish: () => new Promise<FakeResult>(() => undefined) })
    try {
      await expect(h.publisher(store).publishApproved(request, h.approval('appr-record'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      // A publisher started afterwards, on the same storage, knows what the first one left behind.
      const restarted = h.publisher(store)
      expect(restarted.listUnresolved(ENV_ID)).toEqual([{ workflowId: FLOW_ID, at: expect.any(String) }])
      expect(restarted.hasUnresolvedPublish(ENV_ID, FLOW_ID)).toBe(true)
      expect(restarted.listUnresolved(OTHER_ENV_ID)).toEqual([])
      expect(restarted.listUnresolved(ENV_ID.toUpperCase())).toHaveLength(1)
      await expect(restarted.publishApproved(request, h.approval('appr-after-restart'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      expect(h.publishCalls).toHaveLength(1)

      h.workflow.state = 'Activated'
      await expect(restarted.reconcile({ workflowId: FLOW_ID, expectedEnvironmentId: ENV_ID })).resolves.toMatchObject({ published: true, released: true })
      expect(restarted.listUnresolved(ENV_ID)).toEqual([])
    } finally {
      await h.close()
      store.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('remembers a spent approval across a restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'pbc-publish-persist-'))
    const store = new BlueprintStore(join(directory, 'publish.sqlite'), getSeedBlueprints())
    const h = await open()
    try {
      const spent = h.approval('appr-restart')
      await expect(h.publisher(store).publishApproved(request, spent)).resolves.toMatchObject({ status: 'published' })
      h.workflow.state = 'Draft'
      await expect(h.publisher(store).publishApproved(request, spent)).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED', detail: expect.stringContaining('consumed') })
      expect(h.publishCalls).toHaveLength(1)
    } finally {
      await h.close()
      store.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('publish grants (#106)', () => {
  const descriptor: ToolDescriptor = { name: 'manage_workflows', inputSchema: { type: 'object' } }

  it('allows only the publish action beyond the authoring grants, as a publish side effect', () => {
    const publishing = new StudioPolicy(approvedPublishGrants)
    expect(publishing.decide('manage_workflows', descriptor, { action: 'publish' })).toEqual({ allowed: true, sideEffect: 'publish' })
    for (const action of ['set_enabled', 'delete', 'test', 'update', 'test_node']) {
      expect(publishing.decide('manage_workflows', descriptor, { action }).allowed, action).toBe(false)
    }
    expect(publishing.decide('manage_workflows', descriptor, { action: 'create' })).toEqual({ allowed: true, sideEffect: 'authoring-write' })
    expect(new StudioPolicy(authoringGrants).decide('manage_workflows', descriptor, { action: 'publish' }).allowed).toBe(false)
  })
})
