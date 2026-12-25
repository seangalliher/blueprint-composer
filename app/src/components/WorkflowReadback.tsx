import { useEffect, useRef, useState } from 'react'
import { studioComparison, type StudioComparison, type CompanyView } from '../domain/company-design'
import {
  checkStudioMcpWorkflowDrift,
  fetchStudioConnectionStatus,
  type StudioWorkflowDrift,
  type DeploymentTarget,
} from '../ui/studio-mcp-client'

type Workflow = CompanyView['current']['processes'][number]['workflows'][number]
export type CompanySnapshot = { company: string; fingerprint: string; version: number }

export function WorkflowReadback({
  onComparison,
  snapshot,
  deployment,
  workflow,
  processId,
  disabled,
}: {
  onComparison?:(check:StudioComparison)=>void
  workflow: Omit<Workflow, 'linkedAt'>
  processId: string
  disabled?: boolean
} & (
  | { snapshot: CompanySnapshot; deployment?: never }
  | { snapshot?: never; deployment: DeploymentTarget & { processVersion: number; blueprintVersion: number } }
)) {
  const [report, set] = useState<StudioWorkflowDrift>()
  const [message, say] = useState('')
  const [busy, lock] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => active.current?.abort(), [])
  const { environment, workflowId } = workflow
  if (!environment || !workflowId || workflow.verification !== 'service-verified')
    return <small>Open Studio to check this link manually. No service verification on file.</small>
  async function read(environmentId: string, id: string) {
    if (busy) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    lock(true)
    set(undefined)
    say('Reading the linked workflow…')
    try {
      const s = await fetchStudioConnectionStatus(fetch, signal)
      if (
        !s.ready ||
        s.signingIn ||
        !s.signedIn ||
        !s.signInKey ||
        s.environmentAllowed === false ||
        (deployment && (deployment.signInKey !== s.signInKey || s.environmentAllowed !== true ||
          s.environment?.isDefault || s.environment?.canAuthor === false || !s.contractVerified)) ||
        s.environment?.id.toLowerCase() !== environmentId ||
        s.environment.type?.toLowerCase() !== 'sandbox'
      ) {
        say('Select the linked sandbox in Connections and sign in before checking.')
        return
      }
      const result = await checkStudioMcpWorkflowDrift(
        {
          environmentId, workflowId: id, processId,
          ...(deployment ? { deployment } : { review: { ...snapshot, signInKey: s.signInKey } }),
        },
        fetch,
        signal,
      )
      if (
        result.environmentId !== environmentId ||
        result.workflowId !== id ||
        !Number.isFinite(Date.parse(result.checkedAt))
      )
        throw Error()
      onComparison?.(studioComparison(processId,workflow.serviceRevision,result))
      set(result)
      say('')
    } catch {
      say(
        deployment
          ? 'Unable to verify this link. Refresh the portfolio and check the sandbox, saved plan and connection.'
          : 'Unable to verify this link. Reopen Business Core and check the sandbox, saved plan and connection.',
      )
    } finally {
      lock(false)
    }
  }
  return (
    <div>
      <button className={deployment ? "button button-secondary" : undefined} type="button" disabled={busy || disabled} onClick={() => read(environment, workflowId)}>
        Check Studio version
      </button>
      {(snapshot || deployment?.company) && <small>Company progress keeps the latest comparison locally.</small>}
      <div role="status">
        {message}
        {report && (
          <>
            <p>Studio snapshot · {new Date(report.checkedAt).toLocaleString()}</p>
            {report.status === 'missing' ? (
              <p>Workflow not found in this sandbox. Check access before recreating it.</p>
            ) : (
              <>
                <p>
                  {report.status === 'aligned'
                    ? 'Definition matches the saved authoring plan'
                    : 'Definition changed in Studio'}{' '}
                  ·{' '}
                  {workflow.current
                    ? 'Current blueprint version'
                    : 'Earlier or different blueprint version'}
                </p>
                <p>
                  Studio revision · {report.revision || 'unknown'} ·{' '}
                  {!report.revision ||
                  !workflow.serviceRevision ||
                  [report.revision, workflow.serviceRevision].some((v) =>
                    ['unknown', 'unversioned'].includes(v.trim().toLowerCase()),
                  )
                    ? 'Revision unconfirmed'
                    : report.revision === workflow.serviceRevision
                      ? 'Same as saved'
                      : 'Revision changed'}
                </p>
                <p>
                  Studio state · {report.lifecycle ?? 'unknown'}
                  {report.lifecycle &&
                    report.lifecycle !== 'unknown' &&
                    report.lifecycle !== workflow.stage &&
                    ' · State differs from saved link'}
                </p>
              </>
            )}
            <small>
              This read leaves the saved link unchanged. Execution and ERP access remain unverified.
            </small>
          </>
        )}
      </div>
    </div>
  )
}
