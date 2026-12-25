import { useEffect, useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import { deploymentSetup, type SetupSelection } from '../domain/deployment-setup'
import { requestJson } from '../ui/workbench'

export function DeploymentSetup({selection}:{selection:SetupSelection}) {
  const [open,toggle]=useState(false)
  const [attempt,retry]=useState(0)
  const [result,set]=useState<ReturnType<typeof deploymentSetup>>()
  const key=JSON.stringify(selection)
  useEffect(()=>{
    if (!open) return
    const controller=new AbortController()
    const {signal}=controller
    const scope:SetupSelection=JSON.parse(key)
    requestJson<CompanyView>('/api/company-design/'+encodeURIComponent(scope.company),{signal})
      .then(view=>{if (!signal.aborted) set(deploymentSetup(view,scope))})
      .catch(()=>{if (!signal.aborted) set({message:'Company setup unavailable. Refresh to try again.'})})
    return ()=>controller.abort()
  },[open,key,attempt])
  const subset=result?.subset
  return <details onToggle={event=>{
    toggle(event.currentTarget.open)
    if (!event.currentTarget.open) set(undefined)
  }}>
    <summary>Review company prerequisites</summary>
    <p role="status">{result?.message ?? 'Reading the local company design…'}</p>
    {subset && <>
      <small>Saved {new Date(result.date).toLocaleString()} · Local comparison only. No ERP checks or changes.</small>
      {result.price && <p>{result.price.blocked?'Draft blocked · ':''}{result.price.message}</p>}
      {subset.stale>0 && <p>Outdated step links · {subset.stale}. Refresh them in Business Core.</p>}
      {subset.unmapped.length>0 && <p>Steps without explicit setup links · {subset.unmapped.length}. Review any suggestions with the process owner.</p>}
      {!subset.steps.length ? <p>No settings mapped or suggested for this process.</p> : <>
        <p>{subset.first.length ? 'Check first · '+subset.first.map(r=>r.label).join(', ') : 'Review recorded matches in Finance before relying on them.'}</p>
        <details>
          <summary>Setup order · {subset.steps.length} settings</summary>
          <ol>{subset.steps.map(row=><li key={row.key}>
            <strong>{row.label}</strong> · {row.action} · {row.status}
            {row.waiting.length>0 && <small>Needs {row.waiting.join(', ')}</small>}
            {subset.reasons.get(row.key)?.map((reason,i)=><small key={i}>{reason}</small>)}
          </li>)}</ol>
        </details>
      </>}
    </>}
    {result && <button type="button" className="button button-secondary" onClick={()=>{set(undefined);retry(n=>n+1)}}>Refresh company prerequisites</button>}
  </details>
}
