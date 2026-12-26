import { useState } from 'react'
import { rehearsalScope, replayDeliveries, sampleDeliveries } from '../domain/finance-replay'
import type { WorkflowStart } from '../domain/workflow-start'

export function FinanceReplay({plan}:{plan:Extract<WorkflowStart,{kind:'finance'}>}) {
  const [index,setIndex] = useState(0)
  const scope = rehearsalScope(plan)
  if (!scope.entities) return <small>{scope.error}</small>
  const rows = replayDeliveries(scope,sampleDeliveries(scope))
  const row = rows[index]
  const {entity,key,version} = row.delivery
  return <section aria-label="Sample invoice deliveries">
    <p>Try a synthetic invoice with a company and invoice key. This example assumes ordered revisions and checks one case at a time. Your notes are not executed. No connection is used.</p>
    <div aria-live="polite" aria-atomic="true">
      <strong>{index+1} of {rows.length} · {row.label}</strong>
      <p>{entity} · {key || 'Missing invoice'} · Revision {version}</p>
      <p><strong>{row.verdict}</strong> · {row.reason}</p>
    </div>
    <button type="button" disabled={index===0} onClick={()=>setIndex(index-1)}>Previous event</button>{' '}
    <button type="button" onClick={()=>setIndex((index+1)%rows.length)}>{index===rows.length-1?'Replay events':'Next event'}</button>
    <details>
      <summary>See all {rows.length} events</summary>
      <ol>{rows.map(r=><li key={r.label}>{r.label} · <strong>{r.verdict}</strong> · {r.reason}</li>)}</ol>
    </details>
  </section>
}
