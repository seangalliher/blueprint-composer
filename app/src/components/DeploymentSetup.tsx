import { useEffect, useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import { readSavedFinance } from '../ui/finance-results'
import type { FinanceReceipt } from '../domain/ledger-check'
import { deploymentSetup, financeCoverage, receiptImpact, type SetupSelection } from '../domain/deployment-setup'
import { requestJson } from '../ui/workbench'

export function DeploymentSetup({selection}:{selection:SetupSelection}) {
  const [open,toggle]=useState(false)
  const [attempt,retry]=useState(0)
  const [result,set]=useState<ReturnType<typeof deploymentSetup> & {receipt?:FinanceReceipt; failed?:boolean}>()
  const key=JSON.stringify(selection)
  useEffect(()=>{
    if (!open) return
    const controller=new AbortController()
    const {signal}=controller
    const scope:SetupSelection=JSON.parse(key)
    requestJson<CompanyView>('/api/company-design/'+encodeURIComponent(scope.company),{signal})
      .then(async view=>{
        if (signal.aborted) return
        const snapshot=deploymentSetup(view,scope)
        if (!snapshot.scope) return set(snapshot)
        try {
          const receipt=await readSavedFinance(snapshot.scope,signal)
          if (!signal.aborted) set({...snapshot,receipt})
        } catch {
          if (!signal.aborted) set({...snapshot,failed:true})
        }
      })
      .catch(()=>{if (!signal.aborted) set({message:'Company setup unavailable. Refresh to try again.'})})
    return ()=>controller.abort()
  },[open,key,attempt])
  const subset=result?.subset
  const receipt=result?.receipt
  const coverage=receipt && subset && financeCoverage(receipt,subset.steps.map(s=>s.key))
  const impact=coverage && subset && receiptImpact(coverage,subset)
  return <details onToggle={event=>{
    toggle(event.currentTarget.open)
    if (!event.currentTarget.open) set(undefined)
  }}>
    <summary>Review company prerequisites</summary>
    <p role="status">{result?.message ?? 'Reading the local company design…'}</p>
    {subset && <>
      <small>Saved {new Date(result.date).toLocaleString()} · Local comparison only. No new ERP checks or changes.</small>
      {receipt && coverage ? <div className="deploy-receipt">
        <strong>Saved Finance {receipt.selection.preflight?'preflight':'ledger check'} · {receipt.selection.entity}</strong>
        <p>{coverage.message}</p>
        {impact && <details>
          <summary>Trace to process steps · {impact.affected.length} affected</summary>
          {impact.affected.length>0 && <ul>{impact.affected.map(step=><li key={step.id}>
            <strong>{step.label}</strong>
            {step.paths.map(path=><small key={path}>{path}</small>)}
          </li>)}</ul>}
          {impact.other.length>0 && <p>Review separately · {impact.other.map(step=>step.label).join(', ')}. No known link to these differences.</p>}
          <small>Based on current links and suggestions only. Missing links can hide dependencies. This does not clear any step for deployment.</small>
        </details>}
        <small>{receipt.host} · {new Date(receipt.checkedAt).toLocaleString()} · Workflow revision {receipt.revision}</small>
        <p>Settings outside this check · {coverage.uncovered} of {subset.steps.length}. Verify current setup and permissions in Finance.</p>
        <a href={receipt.workflow} target="_blank" rel="noreferrer">Open checked workflow in Studio</a>
      </div> : <p>{result.failed ? 'Saved Finance check unavailable or mismatched. Recheck the company design.'
        : result.scope ? 'No completed Finance check saved for this design revision.'
        : 'Review the company code, chart and calendar before a Finance check.'}</p>}
      {result.price && <p>{result.price.blocked?'Draft blocked · ':''}{result.price.message}</p>}
      {subset.pending>0 && <p>Unconfirmed template settings · {subset.pending}. Review the proposed links in Business Core before rollout.</p>}
      {!!subset.unresolved.length && <p>Unmatched template steps · {subset.unresolved.join(', ')}. Check the local design before rollout.</p>}
      {subset.stale>0 && <p>Outdated step links · {subset.stale}. Refresh them in Business Core.</p>}
      {subset.unmapped.length>0 && <p>Steps without explicit setup links · {subset.unmapped.length}. Review any suggestions with the process owner.</p>}
      {!subset.steps.length ? <p>No settings matched the current steps.</p> : <>
        <p>{coverage?.conflict ? 'Resolve the company or ledger conflict before using this order.' : subset.first.length ? 'Check first · '+subset.first.map(r=>r.label).join(', ') : 'Review recorded matches in Finance before relying on them.'}</p>
        <details>
          <summary>Setup order · {subset.steps.length} settings</summary>
          <ol>{subset.steps.map(row=><li key={row.key}>
            <strong>{row.label}</strong> · {row.action} · {row.status}
            {coverage && <small>Saved Finance result · {coverage.results.get(row.key) ?? 'Outside this check'}</small>}
            {row.waiting.length>0 && <small>Needs {row.waiting.join(', ')}</small>}
            {subset.reasons.get(row.key)?.map((reason,i)=><small key={i}>{reason}</small>)}
          </li>)}</ol>
        </details>
      </>}
    </>}
    {result && <button type="button" className="button button-secondary" onClick={()=>{set(undefined);retry(n=>n+1)}}>Refresh company prerequisites</button>}
  </details>
}
