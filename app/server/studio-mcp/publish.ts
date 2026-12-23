import { createHash } from 'node:crypto'
import { verifyExactScopeApproval, type ExactScopeApproval } from '../../src/domain/service-evaluation.js'
import { DetailedApiError } from '../errors.js'
import type { StudioConnection } from './connection.js'
import { assertUsedToolsUnchanged, inlineResponseMode, unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import { createMemoryEvaluationPersistence, type StudioEvaluationPersistence } from './evaluate.js'
import type { ToolDescriptor } from './policy.js'
import type { PreSendReads, ToolOutcome } from './session.js'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** The service documents `Activated` as published and enabled. `publish` publishes the workflow and requests enablement. */
const PUBLISHED_STATE = 'activated'
const DRAFT_STATE = 'draft'
const PUBLISH_CALL_TIMEOUT_MS = 90_000
const SETTLE_ATTEMPTS = 6
const SETTLE_INTERVAL_MS = 4_000
/**
 * A publish whose outcome could not be confirmed blocks another of the same workflow until the workflow reads as
 * published, or reads as a draft once this long has passed since that attempt. The call is cancelled when it times out
 * at ninety seconds, so this covers the service finishing a request it had accepted, which is not proof that it never
 * will. The documented limit on unpinned revisions bounds that risk, and the content is compared after every publish.
 */
const UNCERTAIN_LOCK_MS = 10 * 60_000

function isWorkflowNotFound(json: unknown): boolean {
  const root = asRecord(json)
  const code = (pickString(asRecord(root?.error), ['code', 'errorCode']) ?? pickString(root, ['code', 'errorCode']))?.toLowerCase()
  return code === 'workflow_not_found' || code === 'flow_not_found'
}

/**
 * The service answered with its own not-found code for this workflow. Free text that reads like it does not count: the
 * record of an unconfirmed attempt is only freed on an answer that cannot be mistaken for another failure.
 */
class WorkflowNotFoundError extends DetailedApiError {
  constructor() {
    super('STUDIO_CALL_FAILED', 'Copilot Studio does not have this workflow.')
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function pickString(source: Record<string, unknown> | undefined, keys: readonly string[]): string | undefined {
  if (!source) return undefined
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

export interface ApprovedPublishRequest {
  readonly workflowId: string
  readonly expectedEnvironmentId: string
  /** The service revision the person saw and approved. The live draft must still be at it. */
  readonly expectedRevision: string
  readonly blueprintId: string
  readonly blueprintVersion: number
  /**
   * Runs after the service reads and before the approval is consumed, with nothing asynchronous in between. The caller
   * rechecks its own records there and throws when what the person confirmed no longer holds.
   */
  readonly beforeDispatch?: () => void
  readonly signal?: AbortSignal
}

export interface ApprovedPublishResult {
  readonly status: 'published' | 'already-published'
  readonly environmentId: string
  readonly workflowId: string
  /** The lifecycle state read back from the service after the call. */
  readonly state: string
  /** The live revision read back after publication, when the service reports one. */
  readonly revision: string | null
  readonly note: string
  readonly checkedAt: string
}

export interface PublishReconciliation {
  readonly environmentId: string
  readonly workflowId: string
  /** The lifecycle state the service reports now, or null when it did not report one. */
  readonly state: string | null
  readonly published: boolean
  readonly revision: string | null
  /** True when an unconfirmed publish had blocked this workflow and the read freed it. */
  readonly released: boolean
  /** True when a block from an unconfirmed publish still stands after this read. */
  readonly blocked: boolean
  /** True when the service answered with its own not-found code. The record of the attempt was freed, because nothing is left that a publish could complete. */
  readonly missing: boolean
  readonly checkedAt: string
}

export interface StudioPublisherOptions {
  /** Pauses between read-backs. Replaced in tests. */
  readonly wait?: (milliseconds: number, signal?: AbortSignal) => Promise<void>
  readonly publishTimeoutMs?: number
}

const waitFor = (milliseconds: number, signal?: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, milliseconds)
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
})

/**
 * Publishes one reviewed draft in the selected environment (AD-0014 amendment, #106).
 * - Needs a valid, unexpired, unconsumed exact-scope `publish-workflow` approval for this environment, workflow,
 *   revision and blueprint revision. A test or enable approval never satisfies it.
 * - Reads the lifecycle state and the revision first and refuses anything but a `Draft` at the approved revision.
 * - Consumes the approval in persistent storage before the call, so a restart cannot replay it.
 * - Confirms the result by reading the state back. An outcome it cannot confirm blocks another publish of the same
 *   workflow, and the call is never retried on its own. `reconcile` settles such an outcome by reading only. The attempt
 *   is recorded in persistent storage under the workflow's key. It does not close the session to other writes.
 * It never runs the workflow, never calls `set_enabled` and never deletes anything.
 *
 * Limit: the service's `publish` takes only the workflow id, so it cannot be pinned to a revision. The revision is
 * verified immediately before the call, and the caller checks the published content afterwards, but a change made in
 * Copilot Studio inside that short window cannot be excluded by this contract.
 */
export class StudioMcpPublisher {
  private readonly persistence: StudioEvaluationPersistence
  private readonly wait: (milliseconds: number, signal?: AbortSignal) => Promise<void>
  private readonly publishTimeoutMs: number

  constructor(
    private readonly connection: StudioConnection,
    private readonly loadContractBaseline: () => Promise<ContractSnapshot | undefined>,
    private readonly now: () => Date = () => new Date(),
    persistence?: StudioEvaluationPersistence,
    options: StudioPublisherOptions = {},
  ) {
    this.persistence = persistence ?? createMemoryEvaluationPersistence()
    this.wait = options.wait ?? waitFor
    this.publishTimeoutMs = options.publishTimeoutMs ?? PUBLISH_CALL_TIMEOUT_MS
  }

  private async requireEnvironment(expectedEnvironmentId: string) {
    const status = await this.connection.status()
    if (!status.signedIn) throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', 'Sign in to Copilot Studio first.')
    if (!status.environment) throw new DetailedApiError('STUDIO_ENVIRONMENT_NOT_FOUND', 'Select a Copilot Studio environment first.')
    if (!status.ready) throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'Copilot Studio MCP service tools are not ready.')
    if (status.environment.id.toLowerCase() !== expectedEnvironmentId.toLowerCase()) {
      throw new DetailedApiError(
        'STUDIO_ENVIRONMENT_MISMATCH',
        `Workflow belongs to environment ${expectedEnvironmentId}, but ${status.environment.id} is selected.`,
      )
    }
    return status.environment
  }

  private async assertToolsApproved(requirePublish: boolean): Promise<ToolDescriptor[]> {
    const baseline = await this.loadContractBaseline()
    if (!baseline) throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'No approved Copilot Studio contract snapshot exists.')
    const liveTools = await this.connection.onlineToolDescriptors()
    assertUsedToolsUnchanged(baseline.onlineTools, liveTools, ['manage_workflows'])
    const actions = asRecord(asRecord(liveTools.find(tool => tool.name === 'manage_workflows')?.inputSchema.properties)?.action)?.enum
    if (requirePublish && (!Array.isArray(actions) || !actions.includes('publish'))) {
      throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'The connected Copilot Studio service does not offer the publish action.')
    }
    return liveTools
  }

  private async read(
    action: 'get_summary' | 'get_definition',
    workflowId: string,
    mode: Record<string, unknown>,
    signal: AbortSignal | undefined,
  ): Promise<Record<string, unknown> | undefined> {
    // The bridge caches reads for up to a minute. A decision to publish needs what the service holds now.
    await this.connection.clearReadCache(signal)
    return this.readWith(args => this.connection.callOnlineTool('manage_workflows', args, { timeoutMs: 30_000, signal }), action, workflowId, mode)
  }

  private async readWith(
    reader: (args: Record<string, unknown>) => Promise<ToolOutcome>,
    action: 'get_summary' | 'get_definition',
    workflowId: string,
    mode: Record<string, unknown>,
  ): Promise<Record<string, unknown> | undefined> {
    const outcome = await reader({ action, parameters: { workflowId }, ...mode })
    if (outcome.isError || outcome.json === undefined) {
      if (isWorkflowNotFound(outcome.json)) throw new WorkflowNotFoundError()
      throw new DetailedApiError('STUDIO_CALL_FAILED', 'Could not read the workflow before or after publishing.')
    }
    const unwrapped = unwrapMcpEnvelope(outcome.json)
    if (unwrapped.failed) {
      if (isWorkflowNotFound(outcome.json)) throw new WorkflowNotFoundError()
      throw new DetailedApiError('STUDIO_CALL_FAILED', unwrapped.message ?? 'Could not read the workflow before or after publishing.')
    }
    return asRecord(unwrapped.payload)
  }

  /**
   * The one rule that frees an unconfirmed publish, for a retry and for a read-only check alike: the workflow reads as
   * published, or it reads as a draft and ten minutes have passed since that attempt. Any other state keeps the block.
   */
  private releasable(state: string | undefined, lock: { at: string }): boolean {
    const lower = state?.toLowerCase()
    return lower === PUBLISHED_STATE || (lower === DRAFT_STATE && this.now().getTime() - Date.parse(lock.at) >= UNCERTAIN_LOCK_MS)
  }

  /**
   * Runs when the publish call has its turn in the session queue, and holds that turn. Another call can have been ahead of
   * it for as long as that call took, and the workflow can have been edited meanwhile, so the state and the revision are read
   * again here and a change refuses the publish. Nothing is sent and nothing is spent when this throws.
   */
  private async verifyAtTurn(reads: PreSendReads, request: ApprovedPublishRequest, mode: Record<string, unknown>): Promise<void> {
    if (request.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The request was cancelled before the workflow was published.')
    const reader = (args: Record<string, unknown>) => reads.read('manage_workflows', args, { timeoutMs: 30_000 })
    // One clear in front of each read, as outside the turn, so that no read can be answered from the cache.
    const freshRead = async (action: 'get_summary' | 'get_definition', responseMode: Record<string, unknown>) => {
      await reads.clearReadCache()
      return this.readWith(reader, action, request.workflowId, responseMode)
    }
    const state = pickString(asRecord((await freshRead('get_summary', {}))?.summary), ['state'])
    const revision = pickString(await freshRead('get_definition', mode), ['revision', 'etag', 'version'])
    if (state?.toLowerCase() !== DRAFT_STATE) {
      throw new DetailedApiError('STUDIO_CALL_REFUSED', `The workflow is in the "${state ?? 'unknown'}" state now, and only a draft can be published. Nothing was published.`)
    }
    if (!revision || revision !== request.expectedRevision) {
      throw new DetailedApiError(
        'VERSION_CONFLICT',
        revision
          ? `The workflow changed from the approved revision "${request.expectedRevision}" to "${revision}" while the publish waited. Review it and approve again.`
          : 'The live workflow revision could not be confirmed, so nothing was published.',
      )
    }
  }

  private async readState(workflowId: string, signal: AbortSignal | undefined): Promise<string | undefined> {
    return pickString(asRecord((await this.read('get_summary', workflowId, {}, signal))?.summary), ['state'])
  }

  private async readRevision(workflowId: string, mode: Record<string, unknown>, signal: AbortSignal | undefined): Promise<string | undefined> {
    return pickString(await this.read('get_definition', workflowId, mode, signal), ['revision', 'etag', 'version'])
  }

  /** Reads the state until it is `Activated` or the attempts run out. A failed read counts as an unknown state. */
  private async settle(workflowId: string, attempts: number, signal: AbortSignal | undefined): Promise<string | undefined> {
    let state: string | undefined
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        state = await this.readState(workflowId, signal)
      } catch {
        state = undefined
      }
      if (state?.toLowerCase() === PUBLISHED_STATE) return state
      if (attempt < attempts - 1) await this.wait(SETTLE_INTERVAL_MS, signal)
    }
    return state
  }

  async publishApproved(request: ApprovedPublishRequest, approval: ExactScopeApproval | undefined): Promise<ApprovedPublishResult> {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireEnvironment(request.expectedEnvironmentId)
      const liveTools = await this.assertToolsApproved(true)
      const mode = inlineResponseMode(liveTools, 'manage_workflows')
      const environmentId = environment.id.toLowerCase()
      const workflowId = request.workflowId.toLowerCase()
      const lockKey = `publish:${environmentId}/${workflowId}`
      const result = (status: ApprovedPublishResult['status'], state: string, revision: string | null, note: string): ApprovedPublishResult => ({
        status, environmentId, workflowId, state, revision, note, checkedAt: this.now().toISOString(),
      })

      const expectedScope = {
        operation: 'publish-workflow' as const,
        environmentId: environment.id,
        workflowId: request.workflowId,
        serviceRevision: request.expectedRevision,
        blueprintId: request.blueprintId,
        blueprintVersion: request.blueprintVersion,
      }
      const consumed = (candidate: ExactScopeApproval | undefined) => (
        candidate && this.persistence.hasConsumedStudioApproval(candidate.approvalHash) ? new Set([candidate.approvalHash]) : new Set<string>()
      )
      const initialCheck = verifyExactScopeApproval(approval, expectedScope, this.now().toISOString(), sha256, consumed(approval))
      if (!initialCheck.valid || !approval) {
        throw new DetailedApiError('STUDIO_CALL_REFUSED', initialCheck.reason ?? 'Exact-scope approval for publish-workflow is required.')
      }

      const state = await this.readState(request.workflowId, request.signal)
      const liveRevision = await this.readRevision(request.workflowId, mode, request.signal)
      const lock = this.persistence.getStudioUncertainTestStart(lockKey)
      if (state?.toLowerCase() === PUBLISHED_STATE) {
        // Nothing to do, and a publish that could not be confirmed earlier now has its answer.
        this.persistence.clearStudioUncertainTestStart(lockKey)
        return result('already-published', state, liveRevision ?? null, 'The workflow is already published. Nothing was called.')
      }
      if (lock && !this.releasable(state, lock)) {
        throw new DetailedApiError(
          'STUDIO_WRITE_UNCERTAIN',
          `A previous publish of workflow ${request.workflowId} had an unknown outcome (${lock.reason}). Another is blocked until the workflow reads as published, or as a draft ten minutes after that attempt. Check the workflow in Copilot Studio.`,
        )
      }
      // A lock that is released as a draft is replaced when the approval is spent below, so it is not cleared here.
      if (state?.toLowerCase() !== DRAFT_STATE) {
        throw new DetailedApiError('STUDIO_CALL_REFUSED', `Only a draft can be published, and this workflow is in the "${state ?? 'unknown'}" state.`)
      }
      // Fail closed when the live revision is absent or no longer the one that was approved.
      if (!liveRevision || liveRevision !== request.expectedRevision) {
        throw new DetailedApiError(
          'VERSION_CONFLICT',
          liveRevision
            ? `The workflow changed from the approved revision "${request.expectedRevision}" to "${liveRevision}". Review it and approve again.`
            : 'The live workflow revision could not be confirmed, so nothing was published.',
        )
      }

      // Set once the approval is spent and the lock is held, in the same synchronous step that precedes the send.
      let dispatched = false
      let definitiveFailure: string | undefined
      let envelopeStatus: string | undefined
      let answeredWithError = false
      try {
        const outcome = await this.connection.callOnlineTool(
          'manage_workflows',
          { action: 'publish', parameters: { workflowId: request.workflowId } },
          {
            timeoutMs: this.publishTimeoutMs,
            signal: request.signal,
            // The call can wait in the session queue behind other work. At its turn it holds the turn, reads the state and
            // the revision again, and then, with nothing asynchronous before the send, the caller rechecks what the person
            // confirmed, the approval is verified once more, and it is spent together with the in-flight lock. A refusal in
            // either step sends nothing and spends nothing.
            prepare: reads => this.verifyAtTurn(reads, request, mode),
            beforeSend: () => {
              if (request.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The request was cancelled before the workflow was published.')
              request.beforeDispatch?.()
              const dispatchAt = this.now().toISOString()
              const dispatchCheck = verifyExactScopeApproval(approval, expectedScope, dispatchAt, sha256, consumed(approval))
              if (!dispatchCheck.valid) throw new DetailedApiError('STUDIO_CALL_REFUSED', dispatchCheck.reason ?? 'The approval expired before publishing.')
              this.persistence.beginStudioApprovedTestStart({
                approvalHash: approval.approvalHash,
                operation: approval.operation,
                workflowKey: lockKey,
                at: dispatchAt,
                reason: 'publish in flight; outcome not yet confirmed',
              })
              dispatched = true
            },
          },
        )
        const envelope = asRecord(outcome.json)
        envelopeStatus = typeof envelope?.status === 'string' ? envelope.status.trim().toLowerCase() : undefined
        // Only an explicit answer from the service that it did not publish is definitive. The bridge reports a lost
        // connection, a timeout and an oversized answer as plain tool errors too, and says a write may have completed.
        if (envelopeStatus === 'failed' || envelopeStatus === 'notstarted') {
          definitiveFailure = unwrapMcpEnvelope(outcome.json).message ?? 'Copilot Studio did not publish the workflow.'
        } else {
          answeredWithError = outcome.isError
        }
      } catch (error) {
        if (!dispatched) {
          // Another write's unsettled outcome closes the session before anything of this publish is sent. It is not an attempt
          // at this workflow, so it must not be offered as this workflow's recovery.
          if (error instanceof DetailedApiError && error.code === 'STUDIO_WRITE_UNCERTAIN') throw new DetailedApiError('STUDIO_WRITE_BLOCKED', error.detail)
          // Nothing was sent and the approval is unspent, so the refusal is the whole answer.
          throw error
        }
        this.persistence.updateStudioUncertainTestStart(lockKey, this.now().toISOString(), 'publish call timed out or failed mid-flight')
        // The call may still have gone through, so read the state before giving up.
        const settledAfterError = await this.settle(request.workflowId, SETTLE_ATTEMPTS, request.signal)
        if (settledAfterError?.toLowerCase() === PUBLISHED_STATE) return this.confirmed(lockKey, request, mode, result)
        // The request left, so this is an uncertain write whatever the transport said. The caller offers the read-only recheck.
        throw new DetailedApiError(
          'STUDIO_WRITE_UNCERTAIN',
          `The publish request did not return a confirmed answer, and the workflow still reads as "${settledAfterError ?? 'unknown'}". It may or may not have been applied. Check it in Copilot Studio. The request is not retried on its own.`,
        )
      }

      const settled = await this.settle(request.workflowId, definitiveFailure ? 1 : SETTLE_ATTEMPTS, request.signal)
      if (settled?.toLowerCase() === PUBLISHED_STATE) return this.confirmed(lockKey, request, mode, result)
      if (definitiveFailure) {
        // The service answered that it did not publish, and the state agrees. This is not an uncertain write.
        this.persistence.clearStudioUncertainTestStart(lockKey)
        throw new DetailedApiError('STUDIO_CALL_FAILED', definitiveFailure)
      }
      const answer = envelopeStatus ? `answered "${envelopeStatus}"` : answeredWithError ? 'answered with an error' : 'gave no status'
      this.persistence.updateStudioUncertainTestStart(
        lockKey,
        this.now().toISOString(),
        `the service ${answer} and the workflow still reads as "${settled ?? 'unknown'}"`,
      )
      throw new DetailedApiError(
        'STUDIO_WRITE_UNCERTAIN',
        `Copilot Studio did not confirm the publish (it ${answer}), and the workflow still reads as "${settled ?? 'unknown'}". It may or may not have been applied. Check it in Copilot Studio. The request is not retried on its own.`,
      )
    }, request.signal)
  }

  /** The state read back as `Activated`: release the lock and report the revision. */
  private async confirmed(
    lockKey: string,
    request: ApprovedPublishRequest,
    mode: Record<string, unknown>,
    result: (status: ApprovedPublishResult['status'], state: string, revision: string | null, note: string) => ApprovedPublishResult,
  ): Promise<ApprovedPublishResult> {
    this.persistence.clearStudioUncertainTestStart(lockKey)
    let revision: string | null = null
    try {
      revision = (await this.readRevision(request.workflowId, mode, request.signal)) ?? null
    } catch {
      revision = null
    }
    return result('published', 'Activated', revision, 'Copilot Studio published the workflow and it reads back as Activated. It has not been run.')
  }

  /** The workflows in this environment with an unconfirmed publish on record, oldest first. The record is persistent, so this survives a restart. */
  listUnresolved(environmentId: string): { workflowId: string; at: string }[] {
    const prefix = `publish:${environmentId.toLowerCase()}/`
    return this.persistence.listStudioUncertainTestStarts(prefix).map(record => ({ workflowId: record.workflowKey.slice(prefix.length), at: record.at }))
  }

  /** True while an unconfirmed publish of this workflow is on record. */
  hasUnresolvedPublish(environmentId: string, workflowId: string): boolean {
    return Boolean(this.persistence.getStudioUncertainTestStart(`publish:${environmentId.toLowerCase()}/${workflowId.toLowerCase()}`))
  }

  /**
   * Reads the workflow, and writes nothing to Copilot Studio, to settle a publish whose outcome could not be confirmed. The
   * record of the attempt is freed by the same rule as for a retry: the workflow reads as published, whatever revision it is
   * at, or as a draft ten minutes after that attempt. It is also freed when the service answers with its own not-found
   * code, which is reported as `missing`, because nothing is left that a publish could complete. Any other failed read keeps
   * the record. It never publishes and needs no approval.
   */
  async reconcile(request: { workflowId: string; expectedEnvironmentId: string; signal?: AbortSignal }): Promise<PublishReconciliation> {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireEnvironment(request.expectedEnvironmentId)
      const liveTools = await this.assertToolsApproved(false)
      const mode = inlineResponseMode(liveTools, 'manage_workflows')
      const environmentId = environment.id.toLowerCase()
      const workflowId = request.workflowId.toLowerCase()
      const lockKey = `publish:${environmentId}/${workflowId}`
      let state: string | undefined
      let missing = false
      try {
        state = await this.readState(request.workflowId, request.signal)
      } catch (error) {
        if (!(error instanceof WorkflowNotFoundError)) throw error
        missing = true
      }
      const published = state?.toLowerCase() === PUBLISHED_STATE
      const lock = this.persistence.getStudioUncertainTestStart(lockKey)
      const released = lock && (missing || this.releasable(state, lock)) ? this.persistence.clearStudioUncertainTestStart(lockKey) : false
      let revision: string | null = null
      if (published) {
        try {
          revision = (await this.readRevision(request.workflowId, mode, request.signal)) ?? null
        } catch {
          revision = null
        }
      }
      return {
        environmentId,
        workflowId,
        state: state ?? null,
        published,
        revision,
        released,
        blocked: Boolean(lock) && !released,
        missing,
        checkedAt: this.now().toISOString(),
      }
    }, request.signal)
  }
}
