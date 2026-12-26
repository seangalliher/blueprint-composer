import { useEffect, useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import { stepSetup, type SetupSelection } from '../domain/deployment-setup'
import { requestJson } from '../ui/workbench'

export function StepSetup({selection,step}:{selection:SetupSelection;step:string}) {
  const [open,toggle]=useState(false)
  const [result,set]=useState<ReturnType<typeof stepSetup>>()
  const key=JSON.stringify(selection)
  useEffect(()=>{
    if (!open) return
    const controller=new AbortController()
    const {signal}=controller
    const scope:SetupSelection=JSON.parse(key)
    requestJson<CompanyView>('/api/company-design/'+encodeURIComponent(scope.company),{signal})
      .then(view=>{if (!signal.aborted) set(stepSetup(view,scope,step))})
      .catch(()=>{if (!signal.aborted) set({message:'Company setup unavailable. Close and reopen to try again.'})})
    return ()=>controller.abort()
  },[open,key,step])
  const subset=result?.subset
  return <details className="step-setup" onToggle={e=>{
    toggle(e.currentTarget.open)
    if (!e.currentTarget.open) set(undefined)
  }}>
    <summary>Company settings for this step</summary>
    <p role="status">{result?.message ?? 'Reading the saved company design…'}</p>
    {subset && <>
      <p>Local design only. Review links in Business Core. ERP enforcement is unverified.</p>
      {result.warning && <p>{result.warning}</p>}
      {!subset.steps.length && <p>No settings mapped to this step.</p>}
      {subset.steps.filter(row=>subset.reasons.has(row.key)).map(row=><div key={row.key}>
        <strong>{row.label}</strong>
        {subset.reasons.get(row.key)?.map((reason,i)=><p key={i}>{reason}</p>)}
      </div>)}
      {subset.steps.length>0 && <ol aria-label="Prerequisite order">{subset.steps.map(row=>
        <li key={row.key}>{row.label} · {row.status}{row.waiting.length>0 && ' · Needs '+row.waiting.join(', ')}</li>)}</ol>}
      {(subset.stale>0 || subset.unresolved.length>0) && <p>This process has outdated or unmatched links. Review them in Business Core.</p>}
    </>}
  </details>
}
