import { useEffect, useRef, useState } from 'react'
import { requestJson } from '../ui/workbench'
import { studioComparison, type StudioObservation, type StudioComparison, type CompanyView } from '../domain/company-design'
import {
  checkStudioMcpWorkflowDrift,
  fetchStudioConnectionStatus,
  type StudioWorkflowDrift,
  type DeploymentTarget,
} from '../ui/studio-mcp-client'

type Workflow = CompanyView['current']['processes'][number]['workflows'][number]
export type CompanySnapshot = { company: string; fingerprint: string; version: number }

function CheckHistory({path}:{path:string}) {
  const [rows,setRows]=useState<StudioObservation[]|null>()
  const [through,setThrough]=useState('')
  useEffect(()=>{
    const controller=new AbortController()
    const {signal}=controller
    requestJson<StudioObservation[]>(path,{signal}).then(
      data=>{if (!signal.aborted) setRows(data)},
      ()=>{if (!signal.aborted) setRows(null)},
    )
    return ()=>controller.abort()
  },[path])
  if (rows===undefined) return <p>Reading local checks…</p>
  if (!rows) return <p>Unable to load checks. Reopen the current company and workflow.</p>
  if (!rows.length) return <p>No Studio checks saved for this company and workflow.</p>
  const visible=rows.filter(r=>!through || new Date(r.checkedAt).toISOString().slice(0,10)<=through)
  return <div>
    <p>Newest saved checks first. Each compares Studio with the plan linked at the time.
      Checks cannot confirm deployment dates or successful runs.</p>
    <label>Checked through (UTC) <input type="date" value={through} onChange={e=>setThrough(e.target.value)}/></label>
    {through && <button type="button" onClick={()=>setThrough('')}>Show all dates</button>}
    {!visible.length && <p>No checks through this date.</p>}
    <ol>{visible.map(row=><li key={row.sequence}>
      <strong>{new Date(row.checkedAt).toUTCString()} · {row.lifecycle}</strong>
      <p>{row.status==='missing' ? 'Workflow unavailable. Access may have changed.'
        : row.status==='aligned' ? 'Definition matched' : 'Definition differed'} · {row.bindingCurrent?'Current link':'Earlier link'}</p>
      {row.recorded ? <small>Process v{row.processVersion} · Blueprint v{row.blueprintVersion} · Studio revision {row.serviceVersion ?? 'unknown'} ({row.revision})
        <br/>Saved {new Date(row.recorded).toUTCString()}</small>
        : <small>Legacy check · Versions and save time unavailable</small>}
    </li>)}</ol>
  </div>
}

export function WorkflowReadback({
  onComparison,
  onRead,
  continuation,
  snapshot,
  deployment,
  workflow,
  processId,
  disabled,
}: {
  onComparison?:(check:StudioComparison)=>void
  onRead?:()=>void
  continuation?:(report:StudioWorkflowDrift)=>React.ReactNode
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
  const [history,showHistory]=useState(false)
  const company=snapshot?.company ?? deployment?.company?.id
  const { environment, workflowId } = workflow
  if (!environment || !workflowId || workflow.verification !== 'service-verified')
    return <small>Open Studio to check this link manually. No service verification on file.</small>
  async function read(environmentId: string, id: string) {
    if (busy) return
    const controller = new AbortController()
    active.current = controller
    onRead?.()
    const { signal } = controller
    showHistory(false)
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
      if (!signal.aborted) onRead?.()
      lock(false)
    }
  }
  return (
    <div>
      <button className={deployment ? "button button-secondary" : undefined} type="button" disabled={busy || disabled} onClick={() => read(environment, workflowId)}>
        Check Studio version
      </button>
      {company && <>
        <button type="button" className={deployment ? "button button-secondary" : undefined}
          disabled={busy} aria-expanded={history} onClick={()=>showHistory(!history)}>Studio check history</button>
        {history && <CheckHistory key={JSON.stringify([company,processId,environment,workflowId,workflow.version,workflow.serviceRevision,workflow.stage,snapshot?.fingerprint])}
          path={'/api/company-changes/'+encodeURIComponent(company)+'/studio-history?'+new URLSearchParams({process:processId,environment,workflow:workflowId})}/>}
      </>}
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
      {!disabled && report && continuation?.(report)}
    </div>
  )
}
