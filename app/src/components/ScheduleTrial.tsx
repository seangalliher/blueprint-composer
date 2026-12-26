import { useState } from 'react'
import { busySchedule,fixedInterval } from '../domain/reconciliation'
import type { WorkflowStart } from '../domain/workflow-start'

export function ScheduleTrial({plan}:{plan:WorkflowStart}) {
  const [incoming,arrive]=useState('10')
  const [duration,minutes]=useState('90')
  const [batch,size]=useState(plan.kind==='schedule'?plan.batch ?? '15':'15')
  if(plan.kind!=='schedule'||!fixedInterval(plan))return null
  const rows=busySchedule(plan,incoming,duration,batch)
  return <details className="start-advice finance-replay">
    <summary>What if a check runs late?</summary>
    <p>Local example · {plan.frequency}. New cases arrive at each of the first three checks. No new cases arrive at the fourth.</p>
    <label>New cases per arrival<input inputMode="numeric" maxLength={6} value={incoming} onChange={e=>arrive(e.target.value)}/></label>
    <label>Minutes per working batch<input inputMode="numeric" maxLength={6} value={duration} onChange={e=>minutes(e.target.value)}/></label>
    <label>Trial batch limit<input inputMode="numeric" maxLength={6} value={batch} onChange={e=>size(e.target.value)}/></label>
    <div aria-live="polite">
      {!rows && <p>Use whole numbers from 1 to 999,999 for this example.</p>}
      {rows?.map(row=><div key={row.policy}>
        <strong>{row.policy}{row.policy===plan.overlap?' · Selected policy':''}</strong>
        <p>{row.picked} of {row.incoming} cases picked up · {row.remaining} still waiting</p>
        <small>Checks skipped · {row.skipped} · Empty · {row.empty} · Longest start delay · {row.delay} min</small>
      </div>)}
    </div>
    {plan.overlap==='Partition by case key' && <p>Partitioning needs a separate estimate of workers and case keys.</p>}
    <small>One worker. Waiting cases carry over. Empty checks finish immediately. Totals include queued checks after the fourth interval. This comparison does not change the design or run the workflow.</small>
  </details>
}
