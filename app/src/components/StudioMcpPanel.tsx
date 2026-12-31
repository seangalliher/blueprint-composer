import { DeploymentReview, type DeploymentChoices } from './DeploymentReview'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, CircleAlert, Cloud, ExternalLink, LoaderCircle, LogIn, LogOut, RefreshCw, ShieldCheck, Workflow } from 'lucide-react'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import { studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import type { StudioDraftJob } from '../domain/studio-draft'
import { matchesValidationPlan } from '../domain/studio-coverage'
import { draftStart } from '../domain/studio-draft'
import { reviewAgentGuidance } from '../domain/review-agents'
import { ApprovalRehearsal } from './ApprovalRehearsal'
import { rehearsalGate } from '../domain/procedure-approvals'
import { RetainedReview, WorkflowCoverage } from './WorkflowCoverage'
import { Badge } from '../ui/Controls'
import { latestOnly } from '../ui/latest-only'
import {
  beginStudioSignIn,
  cancelStudioSignIn,
  checkableDrafts,
  createStudioMcpDraft,
  describeKnownCreditCapacity,
  describeReverifyFailure,
  disconnectStudio,
  fetchStudioConnectionStatus,
  fetchStudioEnvironments,
  fetchStudioMcpCapacity,
  fetchStudioMcpInventory,
  fetchStudioMcpModels,
  fetchStudioMcpUnresolvedPublishes,
  importStudioMcpWorkflow,
  publishStudioMcpWorkflow,
  publishableDrafts,
  reconcileStudioMcpPublish,
  reverifyStudioMcpDraft,
  runStudioContractProbe,
  selectStudioEnvironment,
  signedOutStatus,
  StudioMcpClientError,
  describeUnresolvedPublish,
  unresolvedPublishesFor,
  validateStudioMcpDraft,
  validationMatchesContext,
  verifyStudioMcpDraft,
  type StudioConnectionStatus,
  type StudioContractProbeResult,
  type StudioCreditCapacity,
  type StudioEnvironment,
  type StudioEnvironmentModelsResponse,
  type StudioInventoryReport,
  type StudioMcpDraft,
  type StudioMcpPublishReconcileResponse,
  type StudioMcpPublishResponse,
  type StudioMcpReverifyResponse,
  type StudioMcpUnresolvedPublish,
  type StudioMcpValidation,
  type StudioWorkflowImportResult,
} from '../ui/studio-mcp-client'
import { reconcileEnvironment, environmentDirectory, adviseEnvironments, connectionScope, evaluateReadiness, type WorkflowsRead } from '../ui/studio-readiness'
import { EnvironmentProvisioningPanel } from './EnvironmentProvisioningPanel'
import { ProcessInspection } from './ProcessInspection'
import { StudioReadiness } from './StudioReadiness'
import './StudioMcpPanel.css'

/** How long a read of the capacity may take before the panel stops waiting for it, so that a slow bridge cannot keep its buttons disabled. */
const CAPACITY_READ_MS = 10_000

const CONNECTION_CHANGED_WHILE_READING = 'The connection or the environment that Copilot Studio is using changed while the workflows were being read, so no workflows were recorded. Check the connection shown, then select Check environment workflows again.'

/** " at 3:41 PM" for a check that was made then, so that what it found reads as true of that moment. Nothing when the time cannot be read. */
function atTime(checkedAt: string): string {
  const date = new Date(checkedAt)
  return Number.isNaN(date.getTime()) ? '' : ` at ${new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(date)}`
}

/** The API's own messages for these codes describe other operations, so publishing says what happened in its own words. */
function describePublishFailure(failure: unknown): string {
  if (!(failure instanceof StudioMcpClientError)) return failure instanceof Error ? failure.message : 'Publishing the workflow failed.'
  switch (failure.code) {
    case 'VERSION_CONFLICT':
      return 'What you confirmed no longer matches: the process, the blueprint or the draft changed. Nothing was published by this request. Reload and review the draft. If it was changed in Copilot Studio, select its Verify button to record the revision it is at now, then confirm again. If the workflow may already be published, check its state first.'
    case 'STUDIO_CALL_REFUSED':
      return 'The Composer did not publish this workflow. It may have changed in Copilot Studio, may no longer be a draft, or may not be a draft that the Composer created and verified. Nothing was published. Check it in Copilot Studio.'
    case 'STUDIO_WRITE_UNCERTAIN':
      return 'Copilot Studio did not confirm that the workflow was published. The Composer does not retry on its own. Use Check the workflow\'s state below.'
    default:
      return failure.message
  }
}

export interface StudioMcpPanelProps {
  heading?: 'h3' | 'h4'
  deployment?: DeploymentChoices
  mode: BootstrapData['capabilities']['mode'] | undefined
  process?: ManagedProcess
  blueprint?: Blueprint
  dirty?: boolean
  canMutate?: boolean
  retainedJobs?: readonly StudioDraftJob[]
  onBusyChange?: (busy: boolean) => void
  onProcessUpdated?: (updated: ManagedProcess, base: ManagedProcess) => void
}

interface StudioMcpAuthoringSectionProps {
  readOnly?: boolean
  onUnconfirmed?: () => void
  target?: import('../ui/studio-mcp-client').DeploymentTarget
  status: StudioConnectionStatus
  process: ManagedProcess
  blueprint: Blueprint
  dirty: boolean
  canMutate: boolean
  retainedJobs: readonly StudioDraftJob[]
  connectionBusy: boolean
  onBusyChange?: (busy: boolean) => void
  onProcessUpdated?: (updated: ManagedProcess, base: ManagedProcess) => void
}

function StudioMcpAuthoringSection({
  readOnly = false,
  onUnconfirmed,
  target,
  status,
  process,
  blueprint,
  dirty,
  canMutate,
  retainedJobs,
  connectionBusy,
  onBusyChange,
  onProcessUpdated,
}: StudioMcpAuthoringSectionProps) {
  const [linkedApproval,setLinkedApproval] = useState<{id:string;version:number;name:string}>()
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [validationState, setValidationState] = useState<{ contextKey: string; data: StudioMcpValidation; capacity: StudioCreditCapacity | null; models: StudioEnvironmentModelsResponse | null } | null>(null)
  const [confirmedForKey, setConfirmedForKey] = useState<string | null>(null)
  const [createdState, setCreatedState] = useState<{ contextKey: string; data: StudioMcpDraft } | null>(null)
  const [publishConfirmedFor, setPublishConfirmedFor] = useState<string | null>(null)
  const [publishedState, setPublishedState] = useState<{ workflowId: string; response: StudioMcpPublishResponse } | null>(null)
  // What the last check of a draft's revision found. It describes only that read, so any other action in this section clears it, and it is
  // shown only while the draft is still at the revision it recorded.
  const [reverifiedState, setReverifiedState] = useState<StudioMcpReverifyResponse['draft'] | null>(null)
  // What the server has on record for unconfirmed publishes in this environment. It is not decided here.
  const [unresolvedPublishes, setUnresolvedPublishes] = useState<StudioMcpUnresolvedPublish[]>([])
  const [reconciledState, setReconciledState] = useState<{ workflowId: string; response: StudioMcpPublishReconcileResponse } | null>(null)

  const contextKey = `${process.id}:${process.version}:${blueprint.id}:${blueprint.version}:${status.environment?.id ?? ''}`
  const activeContextRef = useRef(contextKey)
  useEffect(() => {
    activeContextRef.current = contextKey
  }, [contextKey])

  /**
   * What a publish confirmation names: the draft, the revision that it is at, the environment, and the process and blueprint revisions that
   * the request carries. A confirmation holds only while the panel shows exactly that, so a draft that moved, or a process that was saved or
   * refreshed from another tab, cannot be published on a confirmation that was given for what it was before.
   */
  const publishConfirmationOf = (link: WorkflowLink, workflowId: string) => JSON.stringify([
    process.id, process.version, blueprint.id, blueprint.version, status.environment?.id ?? '', workflowId, link.name, link.serviceRevision ?? '',
  ])

  const environmentId = status.environment?.id.toLowerCase()
  // The mount, a change of environment or process, and every attempt and check all ask the same question. Only the answer to
  // the last one asked is shown, and one that arrives after the view has gone is dropped.
  const [unresolvedLoader] = useState(() => latestOnly<StudioMcpUnresolvedPublish[]>(attempts => setUnresolvedPublishes(attempts)))
  useEffect(() => {
    if (!environmentId) return undefined
    unresolvedLoader.load(() => fetchStudioMcpUnresolvedPublishes(environmentId)).catch(() => undefined)
    return () => unresolvedLoader.cancel()
  }, [environmentId, process.id, process.version, unresolvedLoader])

  /** Asks again after anything that can change the record: an attempt to publish, or a check. A failure keeps what is shown. */
  async function reloadUnresolvedPublishes() {
    if (!environmentId) return
    try {
      await unresolvedLoader.load(() => fetchStudioMcpUnresolvedPublishes(environmentId))
    } catch {
      // The record stays on the server, and the next change asks again.
    }
  }

  const start = draftStart(blueprint)
  const agentGuidance = reviewAgentGuidance(blueprint)
  const draftBlock = start.reason ?? (agentGuidance.usable ? undefined : agentGuidance.reason)
  const validation = !draftBlock && validationState?.contextKey === contextKey ? validationState.data : null
  const capacity = validationState?.contextKey === contextKey ? validationState.capacity : null
  const envModels = validationState?.contextKey === contextKey ? validationState.models : null
  const capacityBlocked = Boolean(capacity && capacity.status === 'exhausted' && capacity.payAsYouGo !== true)
  const confirmed = confirmedForKey === contextKey
  const createdDraft = createdState?.contextKey === contextKey ? createdState.data : null
  const matchedValidation = validationMatchesContext(validation, status, process, blueprint) && !capacityBlocked
  const gate = rehearsalGate(blueprint)
  const canAuthor = Boolean(status.ready && !dirty && canMutate && !busyAction && !connectionBusy)
  const verifiableJobs = retainedJobs.filter(job => job.status === 'failed' && Boolean(job.workflowUrl))
  const publishableLinks = publishableDrafts(process.workflows, status.environment?.id, blueprint.version)
  const checkableLinks = checkableDrafts(process.workflows, status.environment?.id)

  async function handlePublish(link: WorkflowLink) {
    const identity = studioWorkflowIdentity(link.url)
    if (!identity || !link.serviceRevision || publishConfirmedFor !== publishConfirmationOf(link, identity.workflowId)) return
    const requestContext = contextKey
    const actionKey = `publish:${identity.workflowId}`
    setBusyAction(actionKey)
    onBusyChange?.(true)
    setError(null)
    setReverifiedState(null)
    try {
      const response = await publishStudioMcpWorkflow({
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        workflowId: identity.workflowId,
        confirmEnvironmentId: identity.environmentId,
        confirmWorkflowName: link.name,
        confirmRevision: link.serviceRevision,
        confirmScope: 'review-only',
      })
      onProcessUpdated?.(response.process, process)
      if (activeContextRef.current !== requestContext) return
      setPublishedState({ workflowId: identity.workflowId, response })
      setPublishConfirmedFor(null)
    } catch (failure) {
      if (activeContextRef.current !== requestContext) return
      setError(describePublishFailure(failure))
    } finally {
      onBusyChange?.(false)
      setBusyAction(current => (current === actionKey ? null : current))
      void reloadUnresolvedPublishes()
    }
  }

  async function handleReverify(link: WorkflowLink) {
    const identity = studioWorkflowIdentity(link.url)
    if (!identity || !link.serviceRevision) return
    const requestContext = contextKey
    const actionKey = `reverify:${identity.workflowId}`
    setBusyAction(actionKey)
    onBusyChange?.(true)
    setError(null)
    setReverifiedState(null)
    // Verifying again always clears a ticked confirmation, whatever the answer is: the person confirms after seeing the result.
    setPublishConfirmedFor(null)
    try {
      const response = await reverifyStudioMcpDraft({
        processId: process.id,
        workflowId: identity.workflowId,
        environmentId: identity.environmentId,
        recordedRevision: link.serviceRevision,
      })
      onProcessUpdated?.(response.process, process)
      if (activeContextRef.current !== requestContext) return
      setReverifiedState(response.draft)
    } catch (failure) {
      if (activeContextRef.current !== requestContext) return
      setError(describeReverifyFailure(failure))
    } finally {
      onBusyChange?.(false)
      setBusyAction(current => (current === actionKey ? null : current))
      void reloadUnresolvedPublishes()
    }
  }

  async function handleReconcile(attempt: Pick<StudioMcpUnresolvedPublish, 'workflowId' | 'environmentId'>) {
    const requestContext = contextKey
    const actionKey = `reconcile:${attempt.workflowId}`
    setBusyAction(actionKey)
    onBusyChange?.(true)
    setError(null)
    setReverifiedState(null)
    try {
      const response = await reconcileStudioMcpPublish({ processId: process.id, workflowId: attempt.workflowId, confirmEnvironmentId: attempt.environmentId })
      onProcessUpdated?.(response.process, process)
      if (activeContextRef.current !== requestContext) return
      setReconciledState({ workflowId: attempt.workflowId, response })
    } catch (failure) {
      if (activeContextRef.current !== requestContext) return
      setError(failure instanceof Error ? failure.message : 'Checking the workflow failed.')
    } finally {
      onBusyChange?.(false)
      setBusyAction(current => (current === actionKey ? null : current))
      void reloadUnresolvedPublishes()
    }
  }

  async function handleValidate() {
    if (draftBlock) return
    const requestContext = contextKey
    setValidationState(null)
    setBusyAction('validate')
    onBusyChange?.(true)
    setError(null)
    setConfirmedForKey(null)
    setCreatedState(null)
    setReverifiedState(null)
    try {
      let nextModels: StudioEnvironmentModelsResponse | null = null
      try {
        nextModels = await fetchStudioMcpModels(fetch,undefined,status.environment?.id,status.signInKey)
      } catch (failure) {
        if (failure instanceof StudioMcpClientError && failure.code==='STUDIO_ENVIRONMENT_MISMATCH') throw failure
        nextModels = null
      }
      const next = await validateStudioMcpDraft({
        deployment: target,
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
      })
      if (next.valid && !matchesValidationPlan(process,blueprint,next.plan))
        throw new Error('Could not verify step coverage for this revision. Reload the process and validate again before creating a draft.')
      let nextCapacity: StudioCreditCapacity | null = null
      try {
        nextCapacity = await fetchStudioMcpCapacity(fetch,undefined,status.environment?.id,status.signInKey)
      } catch (failure) {
        if (failure instanceof StudioMcpClientError && failure.code==='STUDIO_ENVIRONMENT_MISMATCH') throw failure
        nextCapacity = null
      }
      if (activeContextRef.current !== requestContext) return
      setValidationState({ contextKey: requestContext, data: next, capacity: nextCapacity, models: nextModels })
    } catch (failure) {
      if (activeContextRef.current !== requestContext) return
      setValidationState(null)
      setError(failure instanceof Error ? failure.message : 'Draft validation failed.')
    } finally {
      onBusyChange?.(false)
      setBusyAction(current => (current === 'validate' ? null : current))
    }
  }

  async function handleCreate() {
    if (!validation || !matchedValidation || !confirmed) return
    const requestContext = contextKey
    setBusyAction('create')
    setConfirmedForKey(null)
    onBusyChange?.(true)
    setError(null)
    setReverifiedState(null)
    try {
      const response = await createStudioMcpDraft({
        deployment: target && {...target, ownedFieldsHash: validation.ownedFieldsHash},
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: validation.environmentId,
        confirmDisplayName: validation.displayName,
      })
      onProcessUpdated?.(response.process, process)
      if (activeContextRef.current !== requestContext) return
      const nextContextKey = `${response.process.id}:${response.process.version}:${blueprint.id}:${blueprint.version}:${status.environment?.id ?? ''}`
      setCreatedState({ contextKey: nextContextKey, data: response.draft })
      setValidationState(null)
      setConfirmedForKey(null)
    } catch (failure) {
      if (activeContextRef.current !== requestContext) return
      setValidationState(null)
      onUnconfirmed?.()
      setError(failure instanceof Error ? failure.message : 'MCP draft creation failed.')
    } finally {
      onBusyChange?.(false)
      setBusyAction(current => (current === 'create' ? null : current))
    }
  }

  async function handleVerifyRetained(jobId: string) {
    const requestContext = contextKey
    const actionKey = `verify:${jobId}`
    setBusyAction(actionKey)
    onBusyChange?.(true)
    setError(null)
    setReverifiedState(null)
    try {
      const response = await verifyStudioMcpDraft(jobId)
      onProcessUpdated?.(response.process, process)
      if (activeContextRef.current !== requestContext) return
      const nextContextKey = `${response.process.id}:${response.process.version}:${blueprint.id}:${blueprint.version}:${status.environment?.id ?? ''}`
      setCreatedState({ contextKey: nextContextKey, data: response.draft })
    } catch (failure) {
      if (activeContextRef.current !== requestContext) return
      setError(failure instanceof Error ? failure.message : 'Retained draft verification failed.')
    } finally {
      onBusyChange?.(false)
      setBusyAction(current => (current === actionKey ? null : current))
    }
  }

  return (
    <div className="studio-mcp-authoring">
      {error && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
      <div className="tool-group">
        <button type="button" className="button button-secondary" disabled={!canAuthor || !!draftBlock} aria-describedby={draftBlock ? 'studio-mcp-draft-block' : undefined} onClick={() => void handleValidate()}>
          {busyAction === 'validate' ? <LoaderCircle size={15} className="spin" /> : <ShieldCheck size={15} />}
          Validate draft (read-only)
        </button>
        {dirty && <span className="studio-mcp-meta">Save unsaved process and blueprint changes before validating or deploying.</span>}
        {draftBlock && <span id="studio-mcp-draft-block" className="studio-mcp-meta">{start.reason && start.label+' · '}{draftBlock}</span>}
      </div>

      {linkedApproval?.id === process.id && linkedApproval.version === process.version &&
        <p role="status">{linkedApproval.name} saved and linked. The workflow is off. No card was sent.</p>}
      {validation && (
        <div className="studio-mcp-validation" role="status">
          <div className="studio-mcp-validation-head">
            <strong>{validation.displayName}</strong>
            <Badge tone={validation.valid ? 'success' : 'danger'}>{validation.valid ? 'Studio accepted the definition' : 'Validation blocked'}</Badge>
          </div>
          <p className="studio-mcp-meta">
            Environment: {validation.environmentName} / {validation.plan.agentCount} inline agent(s){validation.plan.decisionCount ? ` / ${validation.plan.decisionCount} decision condition(s)` : ''} / {validation.plan.unconfiguredNodeCount} unconfigured control(s) / Fingerprint <code className="mono">{validation.ownedFieldsHash.slice(0, 12)}</code>
          </p>
          <WorkflowCoverage blueprint={blueprint} plan={validation.plan} />
          {gate && matchedValidation && status.environment?.type?.toLowerCase() === 'sandbox' &&
            status.signInKey && status.account && !dirty && (
            <ApprovalRehearsal key={JSON.stringify([contextKey,status.signInKey,validation.ownedFieldsHash])}
              process={process} manual={blueprint.nodes.filter(n=>n.kind==='rule')} validation={validation} role={gate.lane} identity={status.signInKey} account={status.account}
              disabled={readOnly || !canAuthor} busy={value=>{
                if(value) setConfirmedForKey(null)
                setBusyAction(value?'approval':null)
                onBusyChange?.(value)
              }} saved={updated=>{
                setValidationState(null)
                setLinkedApproval({id:updated.id,version:updated.version,name:updated.workflows.at(-1)!.name})
                onProcessUpdated?.(updated,process)
              }}/>
          )}
          <p className="studio-mcp-meta">
            Copilot Credit capacity:{' '}
            {capacity?.status === 'known'
              ? describeKnownCreditCapacity(capacity)
              : capacity?.status === 'exhausted'
                ? (capacity.payAsYouGo ? 'Prepaid exhausted — pay-as-you-go billing may apply' : 'Prepaid exhausted (blocked — add capacity or enable PAYG)')
                : 'Unknown (warning — authoring, testing, and evaluating still spend credits)'}
          </p>
          <p className="studio-mcp-meta">
            Environment models:{' '}
            {envModels?.status === 'live' && envModels.list && envModels.environmentId === validation.environmentId.toLowerCase()
              ? `${envModels.list.models.length} model series offered (default ${envModels.list.defaultSeries}, Anthropic ${envModels.list.anthropicAllowed ? 'allowed' : 'disabled'})`
              : 'Static catalog fallback (live environment model list unavailable)'}
          </p>
          {capacityBlocked && (
            <div className="inline-alert" role="alert">
              <CircleAlert size={15} />
              <span>Environment prepaid Copilot Credit capacity is exhausted and pay-as-you-go is not enabled. Creation is blocked until capacity is available.</span>
            </div>
          )}
          {validation.findings.length > 0 && (
            <ul className="studio-mcp-findings">
              {validation.findings.map((finding, idx) => (
                <li key={`${finding.code ?? 'finding'}-${idx}`}>
                  <Badge tone={finding.severity === 'error' ? 'danger' : finding.severity === 'warning' ? 'warning' : 'neutral'}>{finding.severity}</Badge>
                  <span>{finding.message}</span>
                </li>
              ))}
            </ul>
          )}
          {matchedValidation && (
            <div className="studio-mcp-confirm">
              <label className="review-acknowledgement">
                <input type="checkbox" checked={confirmed} disabled={readOnly || !!busyAction || connectionBusy} onChange={event => setConfirmedForKey(event.target.checked ? contextKey : null)} />
                <span>
                  Confirm creating one unpublished, tool-free review draft named <strong>{validation.displayName}</strong> in <strong>{validation.environmentName}</strong> (<code className="mono">{validation.environmentId}</code>) from blueprint v{blueprint.version}.
                </span>
              </label>
              <button type="button" className="button button-primary" disabled={readOnly || !confirmed || !canAuthor} onClick={() => void handleCreate()}>
                {busyAction === 'create' ? <LoaderCircle size={15} className="spin" /> : <Workflow size={15} />}
                Create draft in Copilot Studio
              </button>
            </div>
          )}
        </div>
      )}

      {createdDraft && studioWorkflowIdentity(createdDraft.url) && (
        <div className="studio-mcp-result" role="status">
          <div className="studio-mcp-validation-head">
            <strong>{createdDraft.name}</strong>
            <Badge tone="success">Service-verified (MCP)</Badge>
          </div>
          <p className="studio-mcp-meta">
            Revision <code className="mono">{createdDraft.revision}</code> / Fingerprint <code className="mono">{createdDraft.ownedFieldsHash.slice(0, 12)}</code>
          </p>
          <a className="button button-secondary" href={createdDraft.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={15} />Open draft in Copilot Studio
          </a>
        </div>
      )}

      {publishableLinks.length > 0 && (
        <div className="studio-mcp-publish">
          <p className="studio-mcp-meta">
            <strong>Publish for review only.</strong> Publishing turns on the manual workflow in {status.environment?.name}. Each run can consume Copilot Credits. Missing controls stay inactive. Do not rely on this workflow to enforce approvals or change business records.
          </p>
          <p className="studio-mcp-meta">
            Reviewing a draft in Copilot Studio can move it to a new revision. If a publish says that the draft changed, select <strong>Verify … again</strong> for it. That reads the draft and, only if it still matches what the Composer created, records the revision it is at now, so that you can confirm that one. It publishes nothing.
          </p>
          {publishableLinks.map(link => {
            const identity = studioWorkflowIdentity(link.url)!
            const actionKey = `publish:${identity.workflowId}`
            const confirmation = publishConfirmationOf(link, identity.workflowId)
            const reverified = reverifiedState?.workflowId === identity.workflowId && reverifiedState.revision === link.serviceRevision ? reverifiedState : null
            return (
              <div className="studio-mcp-confirm" key={identity.workflowId}>
                <RetainedReview key={confirmation} blueprint={blueprint} scope={{processId:process.id,processVersion:process.version,blueprintVersion:blueprint.version,workflowId:identity.workflowId,confirmEnvironmentId:identity.environmentId,confirmWorkflowName:link.name,confirmRevision:link.serviceRevision!}}>
                <label className="review-acknowledgement">
                  <input
                    type="checkbox"
                    checked={publishConfirmedFor === confirmation}
                    disabled={readOnly || !!busyAction || connectionBusy}
                    onChange={event => setPublishConfirmedFor(event.target.checked ? confirmation : null)}
                  />
                  <span>
                    Confirm publishing <strong>{link.name}</strong> at revision <code className="mono">{link.serviceRevision}</code> in <strong>{status.environment?.name}</strong> (<code className="mono">{identity.environmentId}</code>) from blueprint v{blueprint.version}. I reviewed the gaps and authorize only the advisory workflow.
                  </span>
                </label>
                <div className="tool-group">
                  <button type="button" className="button button-primary" disabled={readOnly || publishConfirmedFor !== confirmation || !canAuthor} onClick={() => void handlePublish(link)}>
                    {busyAction === actionKey ? <LoaderCircle size={15} className="spin" /> : <Workflow size={15} />}
                    Publish {link.name}
                  </button>
                </div>
                </RetainedReview>
                <div className="tool-group">
                  <button type="button" className="button button-secondary" disabled={!canAuthor} onClick={() => void handleReverify(link)}>
                    {busyAction === `reverify:${identity.workflowId}` ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}
                    Verify {link.name} again
                  </button>
                </div>
                {reverified && (
                  <p className="studio-mcp-meta" role="status">
                    {reverified.changed
                      ? <>Verified again{atTime(reverified.checkedAt)}. The draft was at revision <code className="mono">{reverified.revision}</code>, not <code className="mono">{reverified.previousRevision}</code>, and it matched what the Composer created, so the Composer has recorded the new one. Review it in Copilot Studio if you have not, then confirm the publish above.</>
                      : <>Verified again{atTime(reverified.checkedAt)}. The draft was still at revision <code className="mono">{reverified.revision}</code> and still matched what the Composer created.</>}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}

      {checkableLinks.length > 0 && (
        <div className="studio-mcp-retained">
          <p className="studio-mcp-meta">
            A publish can go through without the Composer recording it, for example when the comparison afterwards could not be made. Checking only reads the workflow, and records it as published when it is.
          </p>
          <div className="tool-group">
            {checkableLinks.map(link => {
              const identity = studioWorkflowIdentity(link.url)!
              return (
                <button key={identity.workflowId} type="button" className="button button-secondary" disabled={!canAuthor} onClick={() => void handleReconcile({ workflowId: identity.workflowId, environmentId: identity.environmentId })}>
                  {busyAction === `reconcile:${identity.workflowId}` ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
                  Check whether {link.name} is published
                </button>
              )
            })}
          </div>
        </div>
      )}

      {publishedState && (
        <div className="studio-mcp-result" role={publishedState.response.result.status === 'published-needs-review' ? 'alert' : 'status'}>
          <div className="studio-mcp-validation-head">
            <strong>
              {publishedState.response.result.status === 'published' ? 'Published' : publishedState.response.result.status === 'already-published' ? 'Already published' : 'Published, review needed'}
            </strong>
            <Badge tone={publishedState.response.result.status === 'published-needs-review' ? 'warning' : 'success'}>{publishedState.response.result.state}</Badge>
          </div>
          <p className="studio-mcp-meta">{publishedState.response.result.note}{publishedState.response.result.revision ? ` Revision ${publishedState.response.result.revision}.` : ''}</p>
        </div>
      )}

      {unresolvedPublishesFor(unresolvedPublishes.filter(attempt => attempt.environmentId === environmentId), process.id).map(attempt => (
        <div className="studio-mcp-retained" key={`${attempt.environmentId}/${attempt.workflowId}`}>
          <p className="studio-mcp-meta">
            The outcome of publishing <strong>{describeUnresolvedPublish(attempt)}</strong> is not confirmed, so another publish of it is blocked until it has been checked. Checking only reads the workflow. It publishes nothing.
          </p>
          <div className="tool-group">
            <button type="button" className="button button-secondary" disabled={!canAuthor} onClick={() => void handleReconcile(attempt)}>
              {busyAction === `reconcile:${attempt.workflowId}` ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
              Check the workflow&apos;s state
            </button>
          </div>
        </div>
      ))}

      {reconciledState && (
        <div className="studio-mcp-result" role="status">
          <div className="studio-mcp-validation-head">
            <strong>{reconciledState.response.result.missing ? 'The workflow was not found' : reconciledState.response.result.published ? 'The workflow is published' : 'The workflow is not published'}</strong>
            <Badge tone={reconciledState.response.result.published && reconciledState.response.result.aligned !== false ? 'success' : 'warning'}>{reconciledState.response.result.state ?? 'unknown'}</Badge>
          </div>
          <p className="studio-mcp-meta">
            {reconciledState.response.result.missing
              ? 'Copilot Studio says it does not have this workflow, so there is nothing to publish. The record of the attempt is kept, and it blocks nothing else.'
              : reconciledState.response.result.published
                ? (reconciledState.response.result.aligned === null
                  ? 'It is published. The Composer could not compare it with what it created, because the draft is no longer linked to this process, so it is not recorded. Check it in Copilot Studio.'
                  : reconciledState.response.result.aligned === false
                    ? 'It no longer matches what the Composer created, or that could not be checked, so it is not recorded as verified. Review it in Copilot Studio.'
                    : reconciledState.response.result.recorded
                      ? 'It matches what the Composer created and is now recorded as published.'
                      : 'It matches what the Composer created and is published, but the Composer could not record that because the process or its link changed. Reload the process.')
                : reconciledState.response.result.blocked
                  ? 'It still reads as not published, and the earlier attempt is still unconfirmed, so publishing it stays blocked for up to ten minutes. Check again later.'
                  : 'It is not published, and nothing blocks another attempt. You can confirm and publish it again.'}
          </p>
        </div>
      )}

      {verifiableJobs.length > 0 && (
        <div className="studio-mcp-retained">
          <p className="studio-mcp-meta">Unverified retained MCP draft(s) exist for this process. Verify them before creating another draft:</p>
          <div className="tool-group">
            {verifiableJobs.map(job => (
              <button key={job.id} type="button" className="button button-secondary" disabled={!canAuthor} onClick={() => void handleVerifyRetained(job.id)}>
                {busyAction === `verify:${job.id}` ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
                Verify retained draft ({job.id.slice(0, 14)})
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function TargetSettings({ compact, label, children }: { compact: boolean; label: string; children: ReactNode }) {
  return compact ? <details className="deploy-settings"><summary><h3>{label}</h3></summary>{children}</details> : children
}

export function StudioMcpPanel({
  mode,
  process,
  blueprint,
  dirty = false,
  canMutate = true,
  retainedJobs = [],
  onBusyChange,
  onProcessUpdated,
  deployment,
  heading: Heading = 'h4',
}: StudioMcpPanelProps) {
  const [reviewBusy, setReviewBusy] = useState(false)
  const [status, setStatusState] = useState<StudioConnectionStatus | null>(null)
  const [directoryRevision, refreshDirectory] = useState(0)
  const [environments, setEnvironments] = useState<StudioEnvironment[]>([])
  const [environmentQuery, searchEnvironments] = useState('')
  const [selectedEnvId, setSelectedEnvId] = useState('')
  const [bridgeMissing, setBridgeMissing] = useState('')
  const [busyAction, setBusyAction] = useState<string | null>(null)
  // Whether the section that creates environments is running an action. It and the other actions of the panel wait for each other.
  const [provisioningBusy, setProvisioningBusy] = useState(false)
  const [probeSummary, setProbeSummary] = useState<StudioContractProbeResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [inventory, setInventory] = useState<StudioInventoryReport | null>(null)
  const [inventoryBusy, setInventoryBusy] = useState(false)
  const [inventoryError, setInventoryError] = useState<string | null>(null)
  const [workflowsOutcome, setWorkflowsOutcome] = useState<{ scope: string; read: WorkflowsRead } | null>(null)
  const [importedInspection, setImportedInspection] = useState<StudioWorkflowImportResult | null>(null)
  const [importingWorkflowId, setImportingWorkflowId] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [showAllUnrepresented, setShowAllUnrepresented] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const [readinessCapacity, setReadinessCapacity] = useState<StudioCreditCapacity | null>(null)
  const connectionEpochRef = useRef(0)
  const statusSeqRef = useRef(0)
  const statusAbortRef = useRef<AbortController | null>(null)
  const envAbortRef = useRef<AbortController | null>(null)
  const capacityAbortRef = useRef<AbortController | null>(null)
  const inventoryAbortRef = useRef<AbortController | null>(null)
  const importAbortRef = useRef<AbortController | null>(null)
  const probeAbortRef = useRef<AbortController | null>(null)
  // The status that this page shows, kept where an answer that arrives later can compare itself with it.
  const statusRef = useRef<StudioConnectionStatus | null>(null)

  /** Ends a read of the workflows that is still waiting, so that its answer is not recorded and it does not keep holding the connection. Whether there was one is returned. */
  function abandonInventoryRead(): boolean {
    const reading = inventoryAbortRef.current
    inventoryAbortRef.current = null
    if (!reading || reading.signal.aborted) return false
    reading.abort()
    setInventoryBusy(false)
    return true
  }

  function setStatus(next: StudioConnectionStatus | null | ((current: StudioConnectionStatus | null) => StudioConnectionStatus | null)) {
    const previous = statusRef.current
    const value = typeof next === 'function' ? next(previous) : next
    if (previous?.account !== value?.account || previous?.signInKey !== value?.signInKey ||
        previous?.signedIn !== value?.signedIn) {
      envAbortRef.current?.abort()
      setEnvironments([])
      searchEnvironments('')
      setSelectedEnvId('')
    } else if (previous?.environment?.id !== value?.environment?.id) {
      // Refresh can discover a target selected in a different window.
      envAbortRef.current?.abort()
      setEnvironments([])
      setSelectedEnvId(value?.environment?.id ?? '')
    }
    statusRef.current = value
    setStatusState(value)
    // What was read of the workflows is true of one sign-in in one environment. Once this page shows anything else it is gone, so a
    // connection that only looks the same later does not bring it back.
    const scope = connectionScope(value)
    if (scope !== connectionScope(previous)) {
      setReadinessCapacity(null)
      setProbeSummary(null)
      setInventory(null)
      setInventoryError(error => error === CONNECTION_CHANGED_WHILE_READING ? error : null)
      importAbortRef.current?.abort()
      setImportedInspection(null)
      setImportingWorkflowId(null)
      setImportError(null)
      setShowAllUnrepresented(false)
    }
    if (scope !== connectionScope(previous) && abandonInventoryRead()) {
      // A read that was started for another connection is not an answer for this one, and it does not keep holding the connection either.
      setInventoryError(CONNECTION_CHANGED_WHILE_READING)
    }
    setWorkflowsOutcome(current => (current && current.scope === scope ? current : null))
  }

  useEffect(() => () => {
    // A request that is still waiting must not start anything on a panel that is gone.
    connectionEpochRef.current += 1
    inventoryAbortRef.current?.abort()
    importAbortRef.current?.abort()
    probeAbortRef.current?.abort()
    capacityAbortRef.current?.abort()
  }, [])

  const mcpEnabled = mode === 'native-mcp'

  useEffect(() => {
    if (!mcpEnabled) return
    const controller = new AbortController()
    statusAbortRef.current?.abort()
    statusAbortRef.current = controller
    const epoch = connectionEpochRef.current
    const seq = ++statusSeqRef.current
    fetchStudioConnectionStatus(fetch, controller.signal)
      .then(next => {
        if (controller.signal.aborted || connectionEpochRef.current !== epoch || statusSeqRef.current !== seq) return
        setBridgeMissing('')
        setError(null)
        setStatus(next)
        // A connection that is not ready has no capacity to show, and one that becomes ready again reads it afresh.
        if (!next.ready) setReadinessCapacity(null)
        if (next.environment) setSelectedEnvId(current => current || next.environment!.id)
      })
      .catch(failure => {
        if (controller.signal.aborted || connectionEpochRef.current !== epoch || statusSeqRef.current !== seq) return
        if (failure instanceof StudioMcpClientError && failure.isBridgeMissing) {
          setBridgeMissing(failure.message)
          setStatus(null)
          setError(null)
          return
        }
        setStatus(null)
        setError(failure instanceof Error ? failure.message : 'Could not read Copilot Studio MCP status.')
      })
    return () => controller.abort()
  }, [mcpEnabled, refreshTick])

  // Poll status while interactive Microsoft sign-in is in progress.
  useEffect(() => {
    if (!mcpEnabled || !status?.signingIn) return
    const timer = window.setInterval(() => setRefreshTick(tick => tick + 1), 2500)
    return () => window.clearInterval(timer)
  }, [mcpEnabled, status?.signingIn])

  function discardTargetReads(){
    abandonInventoryRead()
    capacityAbortRef.current?.abort()
    importAbortRef.current?.abort()
    setReadinessCapacity(null)
    setWorkflowsOutcome(null)
    setInventory(null)
    setInventoryError(null)
    setImportedInspection(null)
    setImportingWorkflowId(null)
    setImportError(null)
    setShowAllUnrepresented(false)
    setProbeSummary(null)
  }

  // Load environments once signed in (independent of local dropdown selection changes).
  const activeEnvironmentId = status?.environment?.id
  const reviewingDeployment = !!deployment
  const allowedTypesKey = status?.allowedEnvironmentTypes?.join(',')
  useEffect(() => {
    if (!mcpEnabled || !status?.signedIn) return
    const controller = new AbortController()
    envAbortRef.current?.abort()
    envAbortRef.current = controller
    const epoch = connectionEpochRef.current
    fetchStudioEnvironments(undefined, fetch, controller.signal)
      .then(rows => {
        if (controller.signal.aborted || connectionEpochRef.current !== epoch) return
        // Use the connected ID spelling for the same directory entry, including
        // credit evidence and deployment pins. Names never identify a target.
        const list = rows.map(row => activeEnvironmentId && row.id.toLowerCase() === activeEnvironmentId.toLowerCase()
          ? { ...row, id: activeEnvironmentId } : row)
        if(activeEnvironmentId && !list.some(row=>row.id===activeEnvironmentId))discardTargetReads()
        setEnvironments(list)
        if (list.length > 0) {
          const preferred = (activeEnvironmentId && list.some(env => env.id === activeEnvironmentId) ? activeEnvironmentId : undefined)
            ?? adviseEnvironments(list, allowedTypesKey?.split(','), undefined, undefined, reviewingDeployment).recommended?.id
            ?? ''
          setSelectedEnvId(current => list.find(env => env.id.toLowerCase() === current.toLowerCase())?.id ?? preferred)
        } else {
          setSelectedEnvId('')
        }
      })
      .catch(failure => {
        if (controller.signal.aborted || connectionEpochRef.current !== epoch) return
        discardTargetReads()
        setEnvironments([])
        setSelectedEnvId('')
        setError(failure instanceof Error ? failure.message : 'Could not list Copilot Studio environments.')
      })
    return () => controller.abort()
  }, [mcpEnabled, status?.signedIn, status?.account, status?.signInKey, activeEnvironmentId, allowedTypesKey, refreshTick, directoryRevision, reviewingDeployment])

  // The capacity that the readiness list shows is read only by a person's own action, so that no read of it runs in the background
  // holding the connection: as the last step of selecting an environment, and by Check capacity. It is cleared when the connection
  // changes or the connection is no longer ready, and at render it is used only for the environment that it was read in.
  const readyEnvironmentId = status?.ready ? status.environment?.id : undefined

  if (!mcpEnabled) {
    return (
      <section className="studio-mcp-panel is-inactive" aria-labelledby="studio-mcp-title">
        <header className="studio-mcp-heading">
          <div>
            {deployment ? <h3 id="studio-mcp-title"><Cloud size={15}/>Studio environment</h3> : <Heading id="studio-mcp-title"><Cloud size={15} />Copilot Studio MCP Server</Heading>}
            <p>Author and verify unpublished drafts directly through Microsoft&apos;s Copilot Studio MCP bridge without browser automation.</p>
          </div>
          <Badge>Not active</Badge>
        </header>
        <p className="studio-mcp-hint">
          To enable service authoring, set <code className="mono">COPILOT_STUDIO_TRANSPORT=mcp</code> in <code className="mono">.env</code>, install the optional bridge once with <code className="mono">npm run studio:install --prefix app</code>, and restart the API.
        </p>
        {deployment && <DeploymentReview {...deployment} status={null} selected="" ready={false} disabled={false} author={()=>null}/>}
      </section>
    )
  }

  function startConnectionMutation(): number {
    statusAbortRef.current?.abort()
    envAbortRef.current?.abort()
    capacityAbortRef.current?.abort()
    abandonInventoryRead()
    importAbortRef.current?.abort()
    probeAbortRef.current?.abort()
    setReadinessCapacity(null)
    setProbeSummary(null)
    setInventory(null)
    setInventoryError(null)
    setWorkflowsOutcome(null)
    setInventoryBusy(false)
    setImportedInspection(null)
    setImportingWorkflowId(null)
    setImportError(null)
    setShowAllUnrepresented(false)
    connectionEpochRef.current += 1
    return connectionEpochRef.current
  }

  /** Reads the capacity of the selected environment for the readiness list. It ends by itself after `CAPACITY_READ_MS`, and a failed read leaves nothing behind. */
  async function readCapacity(epoch: number): Promise<string | undefined> {
    capacityAbortRef.current?.abort()
    const controller = new AbortController()
    const scope=connectionScope(statusRef.current)
    capacityAbortRef.current = controller
    const timer = window.setTimeout(() => controller.abort(), CAPACITY_READ_MS)
    try {
      const current = statusRef.current
      if (!scope || !current?.environment) return 'Select your Studio environment again.'
      const next = await fetchStudioMcpCapacity(fetch, controller.signal,current.environment.id,current.signInKey)
      if (!controller.signal.aborted && connectionEpochRef.current === epoch && scope && scope===connectionScope(statusRef.current)) setReadinessCapacity(next)
      return undefined
    } catch (failure) {
      if (connectionEpochRef.current !== epoch || scope!==connectionScope(statusRef.current)) return undefined
      setReadinessCapacity(null)
      if (failure instanceof StudioMcpClientError && failure.code==='STUDIO_ENVIRONMENT_MISMATCH') {
        setStatus(null)
        setRefreshTick(tick=>tick+1)
        return 'The Studio connection changed. Confirm your environment and check capacity again.'
      }
      return controller.signal.aborted ? 'The Copilot Credit capacity was not read in time.' : failure instanceof Error ? failure.message : 'The Copilot Credit capacity could not be read.'
    } finally {
      window.clearTimeout(timer)
    }
  }

  async function handleCheckCapacity() {
    const epoch = connectionEpochRef.current
    setBusyAction('capacity')
    setError(null)
    try {
      const failure = await readCapacity(epoch)
      if (failure && connectionEpochRef.current === epoch) setError(failure)
    } finally {
      setBusyAction(current => (current === 'capacity' ? null : current))
    }
  }

  /** Reads the workflows of the environment that this page shows. What it learns is recorded only for the connection that asked, and only while that is still the one shown. */
  function handleCheckInventory() {
    const scope = connectionScope(statusRef.current)
    const environmentId = statusRef.current?.environment?.id
    if (!scope || !environmentId) return
    abandonInventoryRead()
    const controller = new AbortController()
    inventoryAbortRef.current = controller
    const epoch = connectionEpochRef.current
    setInventoryBusy(true)
    setInventoryError(null)
    importAbortRef.current?.abort()
    setImportingWorkflowId(null)
    setImportedInspection(null)
    setImportError(null)
    setShowAllUnrepresented(false)
    const connectionChanged = () => {
      // Nothing was read of the connection that this page shows, so nothing is recorded for it, what was recorded before is not kept, and the connection is read again.
      setWorkflowsOutcome(null)
      setInventory(null)
      setInventoryError(CONNECTION_CHANGED_WHILE_READING)
      setRefreshTick(tick => tick + 1)
    }
    void fetchStudioMcpInventory(fetch, controller.signal, environmentId, statusRef.current?.signInKey)
      .then(report => {
        if (controller.signal.aborted || connectionEpochRef.current !== epoch) return
        // The service checks the environment that it has selected against the one that was asked for, and this page may have been shown another connection since.
        if (scope !== connectionScope(statusRef.current) || report.environmentId.toLowerCase() !== environmentId.toLowerCase()) return connectionChanged()
        setInventory(deployment ? null : report)
        setWorkflowsOutcome({ scope, read: { state: 'read', count: report.workflows.length, truncated: report.truncated, skipped: report.skippedEntries } })
      })
      .catch(failure => {
        if (controller.signal.aborted || connectionEpochRef.current !== epoch) return
        if (failure instanceof StudioMcpClientError && failure.code === 'STUDIO_ENVIRONMENT_MISMATCH') return connectionChanged()
        if (scope !== connectionScope(statusRef.current)) return connectionChanged()
        const message = failure instanceof Error ? failure.message : 'Could not load environment workflow inventory.'
        setInventory(null)
        setInventoryError(message)
        setWorkflowsOutcome({ scope, read: { state: 'failed', message } })
      })
      .finally(() => {
        if (inventoryAbortRef.current === controller) inventoryAbortRef.current = null
        if (!controller.signal.aborted && connectionEpochRef.current === epoch) setInventoryBusy(false)
      })
  }

  async function handleSignIn() {
    const epoch = startConnectionMutation()
    setBusyAction('sign-in')
    setError(null)
    try {
      const next = await beginStudioSignIn()
      if (connectionEpochRef.current === epoch) setStatus(next)
    } catch (failure) {
      if (connectionEpochRef.current === epoch) setError(failure instanceof Error ? failure.message : 'Sign-in could not start.')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCancelSignIn() {
    const epoch = startConnectionMutation()
    setBusyAction('cancel')
    setError(null)
    try {
      const next = await cancelStudioSignIn()
      if (connectionEpochRef.current === epoch) setStatus(next)
    } catch (failure) {
      if (connectionEpochRef.current === epoch) setError(failure instanceof Error ? failure.message : 'Could not cancel sign-in.')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleSelectEnvironment() {
    if (!selectedEnvId) return
    const epoch = startConnectionMutation()
    setBusyAction('environment')
    setError(null)
    try {
      const next = await selectStudioEnvironment(selectedEnvId)
      if (connectionEpochRef.current !== epoch) return
      setStatus(next)
      // Reselecting the same target after an access change must replace the old
      // directory restrictions too. Keep them in effect until the list returns.
      if (next.environment?.id === activeEnvironmentId) refreshDirectory(n => n + 1)
      // The last step of the person's own action, with the buttons still disabled, so that nothing queues behind the read.
      if (next.ready) {
        const failure = await readCapacity(epoch)
        if (failure && connectionEpochRef.current === epoch) setError(failure)
      }
    } catch (failure) {
      if (connectionEpochRef.current === epoch) setError(failure instanceof Error ? failure.message : 'Environment selection failed.')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDisconnect() {
    const epoch = startConnectionMutation()
    setBusyAction('disconnect')
    setError(null)
    setProbeSummary(null)
    setEnvironments([])
    setSelectedEnvId('')
    try {
      const next = await disconnectStudio()
      if (connectionEpochRef.current === epoch) setStatus(next)
    } catch (failure) {
      if (connectionEpochRef.current === epoch) {
        setError(failure instanceof Error ? failure.message : 'Disconnect failed.')
        // This answer says that the sign-out happened, so the state shown before is wrong even when the state cannot be read again.
        if (failure instanceof StudioMcpClientError && failure.code === 'STUDIO_SIGNOUT_INCOMPLETE') {
          setStatus(current => current && signedOutStatus(current, new Date().toISOString()))
        }
        // The state is read again, and the message stays.
        try {
          const current = await fetchStudioConnectionStatus()
          if (connectionEpochRef.current === epoch) setStatus(current)
        } catch {
          // The message above says what failed, and the next refresh shows the state.
        }
      }
    } finally {
      setBusyAction(null)
    }
  }

  async function handleVerifyContract() {
    const epoch = connectionEpochRef.current
    probeAbortRef.current?.abort()
    const controller = new AbortController()
    probeAbortRef.current = controller
    setBusyAction('probe')
    setError(null)
    try {
      const summary = await runStudioContractProbe(fetch, controller.signal)
      if (controller.signal.aborted || connectionEpochRef.current !== epoch) return
      setProbeSummary(summary)
      setRefreshTick(tick => tick + 1)
    } catch (failure) {
      if (!controller.signal.aborted && connectionEpochRef.current === epoch) {
        setError(failure instanceof Error ? failure.message : 'Service contract verification failed.')
      }
    } finally {
      if (!controller.signal.aborted && connectionEpochRef.current === epoch) setBusyAction(null)
    }
  }

  // The actions of the panel that use the connection wait while any of them runs, including the ones of the section that creates environments.
  const anythingBusy = !!busyAction || provisioningBusy || reviewBusy
  const capacityForEnvironment = readinessCapacity && readyEnvironmentId && readinessCapacity.environmentId.toLowerCase() === readyEnvironmentId.toLowerCase() ? readinessCapacity : null
  // The workflows that a person has read, or why they could not be, belong to the account and the environment that the page showed when it
  // was asked. They are not the state of another connection that this page reads later, for example after it was changed in another tab.
  // Nothing reads them in the background.
  const scopeOfConnection = connectionScope(status)
  const workflowsRead: WorkflowsRead | null = workflowsOutcome && workflowsOutcome.scope === scopeOfConnection ? workflowsOutcome.read : null
  const activeListed = environments.find(e => e.id === activeEnvironmentId)
  const active = reconcileEnvironment(status?.environment, activeListed)
  const conflict = active?.typeConflict
  const candidates = environments.map(row => active && row === activeListed ? { ...row, ...active, name: row.name } : row)
  const readiness = evaluateReadiness(status && active ? { ...status, environment: active } : status, capacityForEnvironment, workflowsRead, !!activeListed)
  const failed=readiness.checks.find(c=>c.state==='fail')
  const blocks=new Map<string,string>()
  if(failed && status?.environment)blocks.set(status.environment.id,failed.next??failed.detail)
  const advice = adviseEnvironments(candidates, status?.allowedEnvironmentTypes, selectedEnvId,blocks,reviewingDeployment)
  const directory = environmentDirectory(candidates, environmentQuery)
  const listedTarget = candidates.find(e => e.id === selectedEnvId)
  const pendingTarget = !!active && !!listedTarget && active.id !== listedTarget.id
  const denied = !!conflict || !activeListed || !status?.ready || active?.canAuthor === false || !!active?.isDefault || active?.type?.toLowerCase() === 'default'

  return (
    <section className="studio-mcp-panel" aria-labelledby="studio-mcp-title">
      <TargetSettings compact={!!deployment} label={status?.signedIn && status.environment
        ? 'Change environment or check readiness · '+status.environment.name
        : 'Connect to Studio or choose an environment'}>
      <header className="studio-mcp-heading">
        <div>
          <Heading id="studio-mcp-title"><Cloud size={15} />Copilot Studio MCP Server</Heading>
          <p>Use this connection to validate and create workflow drafts. Sign in with your work account and choose an existing non-production environment.</p>
        </div>
        <div className="tool-group">
          {bridgeMissing ? (
            <Badge tone="warning">Connector not installed</Badge>
          ) : !status && error ? (
            <Badge tone="warning">Connection unconfirmed</Badge>
          ) : conflict ? (
            <Badge tone="warning">Check environment type</Badge>
          ) : status?.ready && !activeListed ? (
            <Badge tone="warning">Check environment list</Badge>
          ) : status?.ready ? (
            <Badge tone="success">Connected ({status.environment?.name})</Badge>
          ) : status?.signingIn ? (
            <Badge tone="accent">Waiting for browser sign-in</Badge>
          ) : status?.signedIn ? (
            <Badge tone="warning">Select environment</Badge>
          ) : (
            <Badge>Signed out</Badge>
          )}
          <button type="button" className="button button-secondary" disabled={anythingBusy} onClick={() => setRefreshTick(tick => tick + 1)}>
            <RefreshCw size={14} className={busyAction ? 'spin' : ''} />Refresh
          </button>
        </div>
      </header>

      {bridgeMissing && (
        <div className="boundary-note">
          <p>{bridgeMissing}</p>
        </div>
      )}

      {error && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}

      {!status && error && <p>Select Refresh to check your Studio connection before continuing.</p>}
      {!status && inventoryError===CONNECTION_CHANGED_WHILE_READING && <p role="alert">{inventoryError}</p>}
      {status && (
        <div className="studio-mcp-connection">
          {status.rememberStudio !== undefined && (
            <details className="studio-mcp-meta">
              <summary>{status.credentialsPersisted ? "Sign-in saved by Microsoft" : !status.rememberStudio ? "Session only" :
                status.credentialsPersisted === false ? "Sign-in could not be saved" : "Remember sign-in enabled"}</summary>
              <p>Close Composer and open <strong>Composer Studio sign-in</strong> from Windows Start to change this setting. Use Remember only on a private PC.</p>
              <p>Microsoft’s connector can reuse an encrypted sign-in across apps under your Windows account. Verify your account and environment before working. To clear a saved sign-in, choose Disconnect while Remember is on. Other clients using it will also sign out.</p>
            </details>
          )}
          {!status.signedIn ? (
            <div className="tool-group">
              {status.signingIn ? (
                <button type="button" className="button button-secondary" disabled={busyAction === 'cancel'} onClick={() => void handleCancelSignIn()}>
                  <LoaderCircle size={15} className="spin" />Cancel sign-in
                </button>
              ) : (
                <button type="button" className="button button-primary" disabled={anythingBusy} onClick={() => void handleSignIn()}>
                  <LogIn size={15} />Sign in to Copilot Studio
                </button>
              )}
              {status.signingIn && <p>Check the work profile in your browser before signing in. In Edge, right-click the sign-in tab and choose <strong>Move tab to</strong> to switch profiles, or cancel and retry. Keep the sign-in URL private.</p>}
              <span className="studio-mcp-meta">Bridge {status.bridgeVersion} ({status.ring})</span>
            </div>
          ) : (
            <>
              <div className="studio-mcp-account">
                <span>Signed in{status.account ? ` as ${status.account}` : ''}</span>
                <button type="button" className="text-button" disabled={anythingBusy} onClick={() => void handleDisconnect()}>
                  <LogOut size={14} />Disconnect
                </button>
              </div>
              <div className="studio-mcp-env-row">
                <div className="field">
                  <label htmlFor="studio-mcp-environment">Target environment (non-production only)</label>
                  <select
                    id="studio-mcp-environment"
                    aria-describedby="studio-mcp-environment-note studio-mcp-environment-id"
                    value={selectedEnvId}
                    disabled={anythingBusy || environments.length === 0}
                    onChange={event => setSelectedEnvId(event.target.value)}
                  >
                    {environments.length === 0 ? <option value="">No environments loaded</option> :
                      !selectedEnvId && <option value="" disabled>Choose an environment</option>}
                    {environments.map(env => (
                      <option key={env.id} value={env.id}>
                        {directory.label(env)}{env.type ? ` (${env.type})` : ''}{env.location ? ` — ${env.location}` : ''}{advice.recommended?.id === env.id ? ' — suggested' : ''}
                      </option>
                    ))}
                  </select>
                  <span id="studio-mcp-environment-note" className="studio-env-note">{advice.notes.get(selectedEnvId) ??
                    (environments.length && !selectedEnvId ? 'No suggested target. Compare environments or ask your administrator for a dedicated sandbox.' : '')}</span>
                  <span id="studio-mcp-environment-id" className="studio-env-id">{listedTarget ? 'Target ID · '+listedTarget.id : ''}</span>
                </div>
                <button type="button" className="button button-secondary" disabled={anythingBusy || !selectedEnvId || environments.length === 0} onClick={() => void handleSelectEnvironment()}>
                  {busyAction === 'environment' ? <LoaderCircle size={15} className="spin" /> : <CheckCircle2 size={15} />}
                  Use environment
                </button>
              </div>
              {status.ready && !activeListed && (
                <p className="boundary-note">
                  Draft creation and publishing need the connected environment in the current list.
                  If it stays missing, select Refresh or choose another environment.
                </p>
              )}
              {pendingTarget && (
                <div className="boundary-note boundary-note-stack">
                  <span role="status" className="studio-env-id">
                    Still connected to {active.name} ({active.id}). Select Use environment to switch to {listedTarget.name} ({listedTarget.id}).
                    Checks are paused until you choose.
                  </span>
                  {activeListed && <button type="button" className="button button-secondary" disabled={anythingBusy}
                    onClick={() => {
                      setSelectedEnvId(activeListed.id)
                      document.getElementById('studio-mcp-environment')?.focus()
                    }}>Keep current environment</button>}
                </div>
              )}
              {environments.length>0&&<details className="environment-comparison">
                <summary>Compare environments · {environments.length}</summary>
                <p>{deployment ? 'Sandbox is preferred for collection and linked workflow checks. Developer environments support draft review. Trials are excluded from deployment review.' :
                  'Suggestions favor reported maker access in sandbox and developer environments. Trials come last.'} Choose a target here, then select Use environment above to connect. Reading workflows does not prove maker access.</p>
                <label className="field">Find an environment
                  <input type="search" placeholder="Name, ID, region or type" value={environmentQuery}
                    onChange={event=>searchEnvironments(event.target.value)} />
                </label>
                <p role="status">{directory.matches.length ? directory.matches.length+' of '+environments.length+' shown' : 'No matches. Clear the search to see all environments.'}</p>
                {directory.matches.map(e=>{
                  const active=status?.signedIn&&status.environment?.id===e.id
                  const access=e.canAuthor
                  const isDefault=e.type?.toLowerCase()==='default'||e.isDefault===true
                  const finding=(id:'capacity'|'workflows')=>active?readiness.checks.find(c=>c.id===id)?.detail:'Not checked'
                  return <section key={e.id}>
                    <b>{e.name} · {e.type??'Type unknown'}{active?' · Connected':''}</b>
                    <span className="studio-env-id">ID · {e.id}</span>
                    <p>{e.location||'Region unknown'} · {isDefault?'Default':e.isDefault===false?'Non-default':'Default status unknown'} · {access===undefined?'Maker access unverified':access?'Maker access reported':'No maker access'}</p>
                    <p>{advice.notes.get(e.id)}</p>
                    <small>Credits · {finding('capacity')}<br/>Workflows · {finding('workflows')}</small>
                    {selectedEnvId===e.id ? <p>Selected target</p> :
                      <button type="button" className="button button-secondary" disabled={anythingBusy}
                        aria-label={'Choose target · '+directory.label(e)}
                        onClick={()=>{
                          setSelectedEnvId(e.id)
                          document.getElementById('studio-mcp-environment')?.focus()
                        }}>Choose target</button>}
                  </section>
                })}
              </details>}
              <EnvironmentProvisioningPanel disabled={!!busyAction || reviewBusy} signInKey={status.signInKey} onAvailable={() => setRefreshTick(tick => tick + 1)} onBusyChange={setProvisioningBusy} />
              {status.environment && !conflict && status.environmentAllowed === false && (
                <div className="inline-alert" role="alert">
                  <CircleAlert size={16} />
                  <span>Environment type &ldquo;{status.environment.type ?? 'unknown'}&rdquo; is not allowed for authoring. Choose a sandbox, developer, or trial environment.</span>
                </div>
              )}
              {status.ready && activeListed && !conflict && !pendingTarget && (
                <div className="tool-group">
                  {status.contractVerified === false ? (
                    <button type="button" className="button button-primary" disabled={anythingBusy} onClick={() => void handleVerifyContract()}>
                      {busyAction === 'probe' ? <LoaderCircle size={15} className="spin" /> : <ShieldCheck size={15} />}
                      Verify service contract
                    </button>
                  ) : (
                    <button type="button" className="text-button" disabled={anythingBusy} onClick={() => void handleVerifyContract()}>
                      {busyAction === 'probe' ? <LoaderCircle size={14} className="spin" /> : <ShieldCheck size={14} />}
                      Re-verify service contract
                    </button>
                  )}
                  <span className="studio-mcp-meta">
                    {probeSummary
                      ? `Contract verified (${probeSummary.onlineTools.length} online tools)`
                      : status.contractVerified
                        ? `Contract baseline verified (${status.contractCapturedAt ? status.contractCapturedAt.slice(0, 10) : 'ready'})`
                        : 'Verify the read-only service contract once before authoring or observing workflows.'}
                  </span>
                </div>
              )}
            </>
          )}
          {!pendingTarget && <StudioReadiness heading={Heading==='h3'?'h4':'h5'} readiness={readiness} />}
          {deployment && status.ready && activeListed && !conflict && (
            <div className="tool-group">
              <button type="button" className="button button-secondary"
                disabled={pendingTarget || inventoryBusy || anythingBusy}
                onClick={handleCheckInventory}>
                {inventoryBusy ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
                Check environment workflows (read-only)
              </button>
              <span role="status" className="studio-mcp-meta">
                {pendingTarget ? 'Select Use environment before checking the new target.'
                  : inventoryBusy ? 'Reading the connected environment…'
                  : inventoryError && !workflowsRead ? inventoryError
                  : workflowsRead ? readiness.checks.find(check => check.id === 'workflows')?.detail
                  : 'Check the connected environment without importing or changing workflows.'}
              </span>
            </div>
          )}
          {status.ready && activeListed && !conflict && status.signInKey && status.environment?.type?.toLowerCase() === 'sandbox' && (
            <div hidden={pendingTarget}>
              <ProcessInspection key={JSON.stringify([status.signInKey, status.environment.id])} environment={status.environment.id} signInKey={status.signInKey} disabled={anythingBusy || pendingTarget} />
            </div>
          )}
          {status.ready && activeListed && !conflict && !pendingTarget && (
            <div className="tool-group">
              <button type="button" className="text-button" disabled={anythingBusy} onClick={() => void handleCheckCapacity()}>
                {busyAction === 'capacity' ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
                Check capacity
              </button>
              <span className="studio-mcp-meta">Reads the Copilot Credit capacity of this environment and changes nothing.</span>
            </div>
          )}
        </div>
      )}

      </TargetSettings>
      {deployment && <DeploymentReview {...deployment} status={status} selected={selectedEnvId}
        ready={!denied && !pendingTarget && readiness.ready && canMutate && !!listedTarget && !listedTarget.isDefault && listedTarget.canAuthor !== false && !error} disabled={anythingBusy || inventoryBusy}
        author={({process:p,blueprint:b,companyId,companyVersion},lost) => status?.signInKey && status.environment && <StudioMcpAuthoringSection
          onUnconfirmed={lost}
          target={{signInKey:status.signInKey, environmentId:status.environment.id, blueprintId:b.id,
            company:companyId === 'shared' ? null : {id:companyId, version:companyVersion!}}}
          key={JSON.stringify([scopeOfConnection,p.id,p.version,b.id,b.version])} status={status} process={p} blueprint={b}
          dirty={false} canMutate={canMutate} retainedJobs={[]} connectionBusy={anythingBusy || inventoryBusy}
          onBusyChange={value => { setReviewBusy(value); onBusyChange?.(value) }}
          onProcessUpdated={onProcessUpdated}
        />}/>}
      {process && blueprint && status?.ready && !pendingTarget && (
        <StudioMcpAuthoringSection
          key={JSON.stringify([process.id, blueprint.id, scopeOfConnection, denied])}
          readOnly={denied}
          status={status}
          process={process}
          blueprint={blueprint}
          dirty={dirty}
          canMutate={canMutate}
          retainedJobs={retainedJobs}
          connectionBusy={anythingBusy}
          onBusyChange={onBusyChange}
          onProcessUpdated={onProcessUpdated}
        />
      )}

      {!deployment && status?.ready && activeListed && !conflict && !pendingTarget && (
        <div className="studio-mcp-retained">
          <div className="tool-group">
            <button
              type="button"
              className="button button-secondary"
              disabled={inventoryBusy || anythingBusy}
              onClick={handleCheckInventory}
            >
              {inventoryBusy ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
              Check environment workflows (read-only)
            </button>
          </div>
          {inventoryError && <div className="inline-alert" role="alert"><CircleAlert size={15} /><span>{inventoryError}</span></div>}
          {inventory && inventory.environmentId === status.environment?.id.toLowerCase() && (
            <div className="boundary-note boundary-note-stack" role="status">
              <p>
                <strong>{inventory.environmentName}</strong>: {inventory.workflows.length} workflow(s) observed,{' '}
                <strong>{inventory.unregisteredCount} unregistered</strong> in this catalog
                {inventory.truncated ? ' (list truncated).' : '.'} Unregistered workflows are listed for visibility only and are never registered automatically.
              </p>
              {inventory.unregisteredCount > 0 && !status.signInKey && (
                <p>Reconnect to Studio and check workflows again to verify the account before inspection.</p>
              )}
              {inventory.unregisteredCount > 0 && (
                <ul>
                  {inventory.workflows.filter(item => !item.registered).map(item => (
                    <li key={item.workflowId}>
                      <strong>{item.name}</strong> (<code className="mono">{item.workflowId}</code>) — {item.lifecycle}
                      {item.revision ? ` / rev ${item.revision}` : ''}{' '}
                      <button
                        type="button"
                        className="text-button"
                        disabled={!status.signInKey || inventoryBusy || Boolean(importingWorkflowId) || anythingBusy}
                        onClick={() => {
                          if (!status.signInKey) return
                          importAbortRef.current?.abort()
                          const controller = new AbortController()
                          importAbortRef.current = controller
                          const epoch = connectionEpochRef.current
                          setImportingWorkflowId(item.workflowId)
                          setImportedInspection(null)
                          setImportError(null)
                          setShowAllUnrepresented(false)
                          void importStudioMcpWorkflow(
                            { workflowId: item.workflowId, expectedEnvironmentId: inventory.environmentId,
                              signInKey: status.signInKey, expectedRevision: item.revision },
                            fetch,
                            controller.signal,
                          )
                            .then(result => {
                              if (controller.signal.aborted || connectionEpochRef.current !== epoch) return
                              if (result.workflowId.toLowerCase() !== item.workflowId.toLowerCase() ||
                                  result.environmentId.toLowerCase() !== inventory.environmentId.toLowerCase() ||
                                  (item.revision !== undefined && result.revision !== item.revision)) {
                                setImportError('The workflow changed. Check environment workflows again.')
                                return
                              }
                              setImportedInspection(result)
                            })
                            .catch(failure => {
                              if (controller.signal.aborted || connectionEpochRef.current !== epoch) return
                              setImportedInspection(null)
                              if (failure instanceof StudioMcpClientError && failure.code === 'STUDIO_ENVIRONMENT_MISMATCH') {
                                setInventory(null)
                                setWorkflowsOutcome(null)
                                setInventoryError(CONNECTION_CHANGED_WHILE_READING)
                                setRefreshTick(tick => tick + 1)
                                return
                              }
                              setImportError(failure instanceof Error ? failure.message : 'Could not import workflow definition.')
                            })
                            .finally(() => {
                              if (!controller.signal.aborted && connectionEpochRef.current === epoch) setImportingWorkflowId(null)
                            })
                        }}
                      >
                        {importingWorkflowId === item.workflowId ? 'Inspecting…' : 'Inspect as blueprint (read-only)'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {importError && <div className="inline-alert" role="alert"><CircleAlert size={15} /><span>{importError}</span></div>}
              {importedInspection && importedInspection.environmentId === status.environment?.id.toLowerCase() && (
                <div className="studio-mcp-result" role="status">
                  <div className="studio-mcp-validation-head">
                    <strong>{importedInspection.blueprint.name}</strong>
                    <Badge tone="warning">Imported / unverified</Badge>
                  </div>
                  <p className="studio-mcp-meta">
                    {importedInspection.blueprint.nodes.length} step(s) / {importedInspection.blueprint.sources.length} source(s) / {importedInspection.redactionCount} redaction(s) / 0 source writes.
                  </p>
                  {importedInspection.unrepresentedConstructs.length > 0 && (
                    <>
                      <p className="studio-mcp-meta"><strong>Not fully represented ({importedInspection.unrepresentedConstructs.length}):</strong></p>
                      <ul>
                        {(showAllUnrepresented
                          ? importedInspection.unrepresentedConstructs
                          : importedInspection.unrepresentedConstructs.slice(0, 12)
                        ).map((item, idx) => (
                          <li key={`${item.pointer}-${idx}`}>
                            <code className="mono">{item.pointer}</code> ({item.kind} / {item.status}): {item.reason}
                          </li>
                        ))}
                      </ul>
                      {importedInspection.unrepresentedConstructs.length > 12 && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setShowAllUnrepresented(current => !current)}
                        >
                          {showAllUnrepresented
                            ? 'Show fewer constructs'
                            : `Show all ${importedInspection.unrepresentedConstructs.length} unrepresented constructs`}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
