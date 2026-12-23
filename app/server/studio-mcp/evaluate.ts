import { createHash } from 'node:crypto'
import type { ProofEvidence } from '../../src/domain/contracts.js'
import {
  buildNativeNodeTestEvidence,
  MAX_WORKFLOW_TEST_WAIT_MS,
  verifyExactScopeApproval,
  type ExactScopeApproval,
  type RunDiagnosticsSummary,
} from '../../src/domain/service-evaluation.js'
import { DetailedApiError } from '../errors.js'
import type { StudioConnection } from './connection.js'
import { assertUsedToolsUnchanged, inlineResponseMode, unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import type { ToolDescriptor } from './policy.js'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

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

function normalizeRunStatus(value: string | undefined): RunDiagnosticsSummary['status'] {
  const lowered = (value ?? '').trim().toLowerCase()
  if (lowered === 'succeeded' || lowered === 'completed') return 'succeeded'
  if (lowered === 'failed' || lowered === 'faulted' || lowered === 'timedout') return 'failed'
  if (lowered === 'cancelled' || lowered === 'canceled' || lowered === 'aborted') return 'cancelled'
  if (lowered === 'running' || lowered === 'inprogress' || lowered === 'waiting') return 'running'
  return 'unknown'
}

function durationSeconds(startedAt: string | undefined, completedAt: string | undefined): number | null {
  if (!startedAt || !completedAt) return null
  const startMs = Date.parse(startedAt)
  const endMs = Date.parse(completedAt)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null
  return Math.round(((endMs - startMs) / 1000) * 100) / 100
}

export interface RunDiagnosticsImportResult {
  readonly status: 'measured'
  readonly diagnostics: RunDiagnosticsSummary
  readonly evidence: ProofEvidence
}

export interface ApprovedTestRunRequest {
  readonly workflowId: string
  readonly expectedEnvironmentId: string
  readonly expectedRevision: string
  readonly blueprintId: string
  readonly blueprintVersion: number
  readonly triggerInputs: Readonly<Record<string, string>>
  readonly signal?: AbortSignal
}

export interface ApprovedTestRunResult {
  readonly status: 'matched' | 'unknown-run' | 'revision-mismatch' | 'revision-unverified'
  readonly environmentId: string
  readonly workflowId: string
  readonly runId: string | null
  readonly executedRevision?: string
  readonly executedRevisionConfirmed?: boolean
  readonly diagnostics?: RunDiagnosticsSummary
  readonly evidence?: ProofEvidence
  readonly diagnosticsError?: string
  readonly note: string
  readonly checkedAt: string
}

export interface StudioEvaluationPersistence {
  hasConsumedStudioApproval(approvalHash: string): boolean
  getStudioUncertainTestStart(workflowKey: string): { at: string; reason: string } | undefined
  /** The records whose key starts with `prefix`, oldest first. */
  listStudioUncertainTestStarts(prefix: string): { workflowKey: string; at: string; reason: string }[]
  beginStudioApprovedTestStart(input: { approvalHash: string; operation: string; workflowKey: string; at: string; reason: string }): void
  updateStudioUncertainTestStart(workflowKey: string, at: string, reason: string): void
  clearStudioUncertainTestStart(workflowKey: string): boolean
}

export function createMemoryEvaluationPersistence(): StudioEvaluationPersistence {
  const consumed = new Set<string>()
  const uncertain = new Map<string, { at: string; reason: string }>()
  return {
    hasConsumedStudioApproval: hash => consumed.has(hash),
    getStudioUncertainTestStart: key => uncertain.get(key),
    listStudioUncertainTestStarts: prefix => [...uncertain.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([workflowKey, record]) => ({ workflowKey, ...record }))
      .sort((left, right) => left.at.localeCompare(right.at)),
    beginStudioApprovedTestStart: input => {
      if (consumed.has(input.approvalHash)) throw new Error('Approval has already been consumed.')
      consumed.add(input.approvalHash)
      uncertain.set(input.workflowKey, { at: input.at, reason: input.reason })
    },
    updateStudioUncertainTestStart: (key, at, reason) => { uncertain.set(key, { at, reason }) },
    clearStudioUncertainTestStart: key => uncertain.delete(key),
  }
}

/**
 * Service-side read-only run diagnostics importer and exact-scope approval-enforced test runner (#47).
 * - Enforces separate, single-use exact-scope approvals (AD-0014 amendment) persisted across restarts.
 * - Atomically records approval consumption and an in-flight start lock before dispatching `test`.
 * - Imports measured run diagnostics strictly as `native-node-test` evidence, separate from projections.
 */
export class StudioMcpEvaluator {
  private readonly persistence: StudioEvaluationPersistence
  private readonly uncertainSessionMarkers = new Map<string, { tool: string; at: string }>()

  constructor(
    private readonly connection: StudioConnection,
    private readonly loadContractBaseline: () => Promise<ContractSnapshot | undefined>,
    private readonly now: () => Date = () => new Date(),
    persistence?: StudioEvaluationPersistence,
  ) {
    this.persistence = persistence ?? createMemoryEvaluationPersistence()
  }

  getUncertainTestStart(environmentId: string, workflowId: string): { at: string; reason: string } | undefined {
    return this.persistence.getStudioUncertainTestStart(`${environmentId.toLowerCase()}/${workflowId.toLowerCase()}`)
  }

  reconcileUncertainTestStart(environmentId: string, workflowId: string): boolean {
    const key = `${environmentId.toLowerCase()}/${workflowId.toLowerCase()}`
    const cleared = this.persistence.clearStudioUncertainTestStart(key)
    const marker = this.uncertainSessionMarkers.get(key)
    if (cleared && marker) {
      this.connection.acknowledgeUncertainWriteIfReconciled(marker, this.now().toISOString())
      this.uncertainSessionMarkers.delete(key)
    }
    return cleared
  }

  private async requireSignedInEnvironment(expectedEnvironmentId?: string) {
    const status = await this.connection.status()
    if (!status.signedIn) throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', 'Sign in to Copilot Studio first.')
    if (!status.environment) throw new DetailedApiError('STUDIO_ENVIRONMENT_NOT_FOUND', 'Select a Copilot Studio environment first.')
    if (!status.ready) throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'Copilot Studio MCP service tools are not ready.')
    if (expectedEnvironmentId && status.environment.id.toLowerCase() !== expectedEnvironmentId.toLowerCase()) {
      throw new DetailedApiError(
        'STUDIO_ENVIRONMENT_MISMATCH',
        `Workflow belongs to environment ${expectedEnvironmentId}, but ${status.environment.id} is selected.`,
      )
    }
    return status.environment
  }

  private async assertToolsApproved(usedTools: readonly string[]): Promise<ToolDescriptor[]> {
    const baseline = await this.loadContractBaseline()
    if (!baseline) {
      throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'No approved Copilot Studio contract snapshot exists.')
    }
    const liveTools = await this.connection.onlineToolDescriptors()
    assertUsedToolsUnchanged(baseline.onlineTools, liveTools, usedTools)
    return liveTools
  }

  private async readRunDiagnosticsUnlocked(
    environmentId: string,
    workflowId: string,
    runId: string,
    liveTools: readonly ToolDescriptor[],
    signal?: AbortSignal,
  ): Promise<RunDiagnosticsImportResult> {
    const mode = inlineResponseMode(liveTools, 'manage_workflows')
    const runOutcome = await this.connection.callOnlineTool(
      'manage_workflows',
      { action: 'get_run', parameters: { workflowId, runId }, ...mode },
      { timeoutMs: 45_000, signal },
    )
    if (runOutcome.isError || runOutcome.json === undefined) {
      throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not read run metadata for diagnostics.')
    }
    const unwrappedRun = unwrapMcpEnvelope(runOutcome.json)
    if (unwrappedRun.failed) {
      throw new DetailedApiError('STUDIO_CALL_FAILED', unwrappedRun.message ?? 'Copilot Studio could not read run metadata for diagnostics.')
    }
    const actionsOutcome = await this.connection.callOnlineTool(
      'manage_workflows',
      { action: 'list_run_actions', parameters: { workflowId, runId }, ...mode },
      { timeoutMs: 45_000, signal },
    )
    const runPayload = asRecord(unwrappedRun.payload)
    // The live service nests the run record under `run`, beside the workflow and run identifiers.
    const runRoot = asRecord(runPayload?.run) ?? runPayload
    const startedAt = pickString(runRoot, ['startedAt', 'startTime', 'createdAt'])
    const completedAt = pickString(runRoot, ['completedAt', 'endTime', 'finishedAt'])
    const status = normalizeRunStatus(pickString(runRoot, ['status', 'state']))

    const unwrappedActions = !actionsOutcome.isError && actionsOutcome.json !== undefined
      ? unwrapMcpEnvelope(actionsOutcome.json)
      : undefined
    const actionsPayload = unwrappedActions && !unwrappedActions.failed ? unwrappedActions.payload : undefined
    const actionsRoot = asRecord(actionsPayload)
    const rawActions = actionsPayload !== undefined
      ? (Array.isArray(actionsPayload)
          ? actionsPayload
          : Array.isArray(actionsRoot?.actions)
            ? actionsRoot.actions
            : Array.isArray(actionsRoot?.items)
              ? actionsRoot.items
              : Array.isArray(actionsRoot?.value)
                ? actionsRoot.value
                : undefined)
      : undefined

    let actionCount: number | null = null
    let succeededActionCount: number | null = null
    let failedActionCount: number | null = null
    let actionsTruncated = false
    if (rawActions) {
      actionCount = Math.min(rawActions.length, 200)
      succeededActionCount = 0
      failedActionCount = 0
      actionsTruncated = Boolean(rawActions.length > 200 || actionsRoot?.hasMore || actionsRoot?.truncated || actionsRoot?.nextLink)
      for (const raw of rawActions.slice(0, 200)) {
        const rec = asRecord(raw)
        const actionStatus = normalizeRunStatus(pickString(rec, ['status', 'state']))
        if (actionStatus === 'succeeded') succeededActionCount += 1
        else if (actionStatus === 'failed') failedActionCount += 1
      }
    }

    const diagnostics: RunDiagnosticsSummary = {
      environmentId: environmentId.toLowerCase(),
      workflowId: workflowId.toLowerCase(),
      runId,
      status,
      ...(startedAt ? { startedAt } : {}),
      ...(completedAt ? { completedAt } : {}),
      durationSeconds: durationSeconds(startedAt, completedAt),
      actionCount,
      succeededActionCount,
      failedActionCount,
      actionsTruncated,
      contentAccessConfirmed: false,
      checkedAt: this.now().toISOString(),
    }
    return {
      status: 'measured',
      diagnostics,
      evidence: buildNativeNodeTestEvidence(diagnostics),
    }
  }

  /**
   * Read-only import of run diagnostics (`get_run` + `list_run_actions`) as `native-node-test` evidence (#47).
   * Never reads raw action payload content and never performs writes.
   */
  async inspectRunDiagnostics(
    workflowId: string,
    runId: string,
    options: { expectedEnvironmentId?: string; allowedWorkflowKeys?: ReadonlySet<string>; signal?: AbortSignal } = {},
  ): Promise<RunDiagnosticsImportResult> {
    const trimmedRunId = runId.trim()
    if (!trimmedRunId || trimmedRunId.length > 160) {
      throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'A valid runId is required for diagnostics.')
    }
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment(options.expectedEnvironmentId)
      if (options.allowedWorkflowKeys) {
        const key = `${environment.id.toLowerCase()}/${workflowId.toLowerCase()}`
        const normalizedAllowed = new Set([...options.allowedWorkflowKeys].map(item => item.toLowerCase()))
        if (!normalizedAllowed.has(key)) {
          throw new DetailedApiError('NOT_FOUND', 'Workflow is not registered as a service-verified draft in the selected environment.')
        }
      }
      const liveTools = await this.assertToolsApproved(['manage_workflows'])
      return this.readRunDiagnosticsUnlocked(environment.id, workflowId, trimmedRunId, liveTools, options.signal)
    }, options.signal)
  }

  /**
   * Executes one bounded (`<= 75s`) `manage_workflows` `test` call strictly after verifying:
   * 1. A valid, unexpired, unconsumed exact-scope `run-workflow-test` approval (never satisfied by publish/enable).
   * 2. No unreconciled prior unknown-run start for the same workflow (persisted across restarts).
   * 3. Read-only confirmation that the workflow is already published and enabled at the exact approved revision.
   * 4. Fresh approval expiration re-check immediately before atomic consumption & pre-dispatch lock persistence.
   */
  async executeApprovedTestRun(
    request: ApprovedTestRunRequest,
    approval: ExactScopeApproval | undefined,
  ): Promise<ApprovedTestRunResult> {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment(request.expectedEnvironmentId)
      const liveTools = await this.assertToolsApproved(['manage_workflows'])
      const mode = inlineResponseMode(liveTools, 'manage_workflows')
      const lockKey = `${environment.id.toLowerCase()}/${request.workflowId.toLowerCase()}`
      const existingUncertain = this.persistence.getStudioUncertainTestStart(lockKey)
      if (existingUncertain) {
        throw new DetailedApiError(
          'STUDIO_WRITE_UNCERTAIN',
          `A previous test start for workflow ${request.workflowId} had an unknown outcome (${existingUncertain.reason}). Reconcile it before starting another test.`,
        )
      }

      const expectedScope = {
        operation: 'run-workflow-test' as const,
        environmentId: environment.id,
        workflowId: request.workflowId,
        serviceRevision: request.expectedRevision,
        blueprintId: request.blueprintId,
        blueprintVersion: request.blueprintVersion,
      }
      const consumedSet = approval && this.persistence.hasConsumedStudioApproval(approval.approvalHash)
        ? new Set([approval.approvalHash])
        : new Set<string>()
      const initialCheck = verifyExactScopeApproval(approval, expectedScope, this.now().toISOString(), sha256, consumedSet)
      if (!initialCheck.valid || !approval) {
        throw new DetailedApiError('STUDIO_CALL_REFUSED', initialCheck.reason ?? 'Exact-scope approval for run-workflow-test is required.')
      }

      // Confirm the workflow is already published and enabled at the exact approved revision before calling `test`.
      // The live service reports the lifecycle state on `get_summary` ("Activated" is published and enabled) and the
      // revision on `get_definition`.
      const readWorkflow = async (action: 'get_summary' | 'get_definition', responseMode: Record<string, unknown>) => {
        const outcome = await this.connection.callOnlineTool(
          'manage_workflows',
          { action, parameters: { workflowId: request.workflowId }, ...responseMode },
          { timeoutMs: 30_000, signal: request.signal },
        )
        if (outcome.isError || outcome.json === undefined) {
          throw new DetailedApiError('STUDIO_CALL_FAILED', 'Could not verify workflow publication state before testing.')
        }
        const unwrapped = unwrapMcpEnvelope(outcome.json)
        if (unwrapped.failed) {
          throw new DetailedApiError('STUDIO_CALL_FAILED', unwrapped.message ?? 'Could not verify workflow publication state before testing.')
        }
        return asRecord(unwrapped.payload)
      }
      const summaryPayload = await readWorkflow('get_summary', {})
      // `Activated` is the only state the service documents as published and enabled. Aliases that only say published
      // (inventory still maps them for display) never authorize running a workflow.
      const summaryState = pickString(asRecord(summaryPayload?.summary), ['state'])
      if (summaryState?.toLowerCase() !== 'activated') {
        throw new DetailedApiError(
          'STUDIO_CALL_REFUSED',
          'Workflow must already be published and enabled via separate approvals before running a service test.',
        )
      }
      const liveRevision = pickString(await readWorkflow('get_definition', mode), ['revision', 'etag', 'version'])
      // Fail closed when the live revision is absent or differs from the approved revision.
      if (!liveRevision || liveRevision !== request.expectedRevision) {
        throw new DetailedApiError(
          'VERSION_CONFLICT',
          liveRevision
            ? `Workflow revision changed from approved "${request.expectedRevision}" to "${liveRevision}". Record a new exact-scope approval.`
            : 'Live workflow revision could not be confirmed; refusing test execution without exact revision verification.',
        )
      }

      // Revalidate approval expiration & single-use status IMMEDIATELY before atomic consumption and dispatch.
      const dispatchNowIso = this.now().toISOString()
      const recheckConsumed = this.persistence.hasConsumedStudioApproval(approval.approvalHash)
        ? new Set([approval.approvalHash])
        : new Set<string>()
      const dispatchCheck = verifyExactScopeApproval(approval, expectedScope, dispatchNowIso, sha256, recheckConsumed)
      if (!dispatchCheck.valid) {
        throw new DetailedApiError('STUDIO_CALL_REFUSED', dispatchCheck.reason ?? 'Approval expired before dispatch.')
      }

      // Persist approval consumption + in-flight uncertain-start lock atomically BEFORE dispatching `test`.
      this.persistence.beginStudioApprovedTestStart({
        approvalHash: approval.approvalHash,
        operation: approval.operation,
        workflowKey: lockKey,
        at: dispatchNowIso,
        reason: 'test start in flight; outcome not yet confirmed',
      })

      const markerBeforeTest = this.connection.uncertainWrite
      let testOutcome
      try {
        testOutcome = await this.connection.callOnlineTool(
          'manage_workflows',
          {
            action: 'test',
            parameters: {
              workflowId: request.workflowId,
              triggerInputs: request.triggerInputs,
            },
          },
          { timeoutMs: MAX_WORKFLOW_TEST_WAIT_MS, signal: request.signal },
        )
      } catch (error) {
        const markerAfterTest = this.connection.uncertainWrite
        if (markerAfterTest && (!markerBeforeTest || markerAfterTest.at !== markerBeforeTest.at || markerAfterTest.tool !== markerBeforeTest.tool)) {
          this.uncertainSessionMarkers.set(lockKey, markerAfterTest)
        }
        this.persistence.updateStudioUncertainTestStart(lockKey, this.now().toISOString(), 'test call timed out or failed mid-flight')
        throw error
      }

      const checkedAt = this.now().toISOString()
      const unwrappedTest = !testOutcome.isError && testOutcome.json !== undefined
        ? unwrapMcpEnvelope(testOutcome.json)
        : undefined
      const testRoot = unwrappedTest && !unwrappedTest.failed ? asRecord(unwrappedTest.payload) : undefined
      const matchedRunId = !testOutcome.isError ? pickString(testRoot, ['runId', 'id']) : undefined
      if (!matchedRunId) {
        this.persistence.updateStudioUncertainTestStart(lockKey, checkedAt, 'service did not return a matched run identifier')
        return {
          status: 'unknown-run',
          environmentId: environment.id.toLowerCase(),
          workflowId: request.workflowId.toLowerCase(),
          runId: null,
          note: 'Copilot Studio did not return a matched run ID within the 75-second test window. Further starts are blocked until reconciled.',
          checkedAt,
        }
      }

      // Release the in-flight uncertain-start lock once a runId is confirmed, then verify executed revision
      // (both from the test receipt and a post-dispatch readback when the receipt omits executedRevision)
      // so a concurrent publication between preflight and dispatch is never reported as `matched`.
      this.persistence.clearStudioUncertainTestStart(lockKey)
      this.uncertainSessionMarkers.delete(lockKey)

      let observedExecutedRevision = pickString(testRoot, ['executedRevision', 'workflowRevision', 'revision', 'etag', 'version'])
      const executedRevisionConfirmed = Boolean(observedExecutedRevision && observedExecutedRevision === request.expectedRevision)
      if (!observedExecutedRevision) {
        let postRevision: string | undefined
        let postCheckError: string | undefined
        try {
          const postDef = await this.connection.callOnlineTool(
            'manage_workflows',
            { action: 'get_definition', parameters: { workflowId: request.workflowId }, ...mode },
            { timeoutMs: 30_000, signal: request.signal },
          )
          if (postDef.isError || postDef.json === undefined) {
            postCheckError = 'Post-dispatch revision check returned an error.'
          } else {
            const unwrappedPost = unwrapMcpEnvelope(postDef.json)
            if (unwrappedPost.failed) {
              postCheckError = unwrappedPost.message ?? 'Post-dispatch revision check returned a failed envelope.'
            } else {
              postRevision = pickString(asRecord(unwrappedPost.payload), ['revision', 'etag', 'version'])
              if (!postRevision) postCheckError = 'Post-dispatch revision check omitted workflow revision.'
            }
          }
        } catch (error) {
          postCheckError = error instanceof Error ? error.message : 'Post-dispatch revision check failed.'
        }
        if (postCheckError || !postRevision) {
          return {
            status: 'revision-unverified',
            environmentId: environment.id.toLowerCase(),
            workflowId: request.workflowId.toLowerCase(),
            runId: matchedRunId,
            executedRevisionConfirmed: false,
            diagnosticsError: postCheckError ?? 'Workflow revision could not be verified after dispatch.',
            note: `Test run ${matchedRunId} started (runId retained), but post-dispatch revision verification could not confirm approved revision "${request.expectedRevision}". Inspect diagnostics separately without restarting.`,
            checkedAt,
          }
        }
        if (postRevision !== request.expectedRevision) {
          observedExecutedRevision = postRevision
        }
      }
      if (observedExecutedRevision && observedExecutedRevision !== request.expectedRevision) {
        return {
          status: 'revision-mismatch',
          environmentId: environment.id.toLowerCase(),
          workflowId: request.workflowId.toLowerCase(),
          runId: matchedRunId,
          executedRevision: observedExecutedRevision,
          executedRevisionConfirmed: false,
          note: `Concurrent publication detected: approved revision "${request.expectedRevision}" differs from observed revision "${observedExecutedRevision}". Run ${matchedRunId} is NOT recorded as matched.`,
          checkedAt,
        }
      }

      try {
        const diag = await this.readRunDiagnosticsUnlocked(environment.id, request.workflowId, matchedRunId, liveTools, request.signal)
        return {
          status: 'matched',
          environmentId: environment.id.toLowerCase(),
          workflowId: request.workflowId.toLowerCase(),
          runId: matchedRunId,
          ...(observedExecutedRevision ? { executedRevision: observedExecutedRevision } : {}),
          executedRevisionConfirmed,
          diagnostics: diag.diagnostics,
          evidence: diag.evidence,
          note: executedRevisionConfirmed
            ? 'Measured diagnostics imported from Copilot Studio MCP as native-node-test evidence for the confirmed approved revision.'
            : 'Measured diagnostics imported from Copilot Studio MCP as native-node-test evidence; service receipt did not echo executed revision directly (post-check matched approved revision).',
          checkedAt,
        }
      } catch (error) {
        return {
          status: 'matched',
          environmentId: environment.id.toLowerCase(),
          workflowId: request.workflowId.toLowerCase(),
          runId: matchedRunId,
          ...(observedExecutedRevision ? { executedRevision: observedExecutedRevision } : {}),
          executedRevisionConfirmed,
          diagnosticsError: error instanceof Error ? error.message : 'Diagnostic readback failed.',
          note: 'Test run started and matched (runId retained), but diagnostic readback failed. Retry inspectRunDiagnostics without starting another test.',
          checkedAt,
        }
      }
    }, request.signal)
  }
}
