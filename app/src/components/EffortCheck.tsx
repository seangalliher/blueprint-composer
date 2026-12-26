import { useEffect, useState } from 'react'
import { effortCheck, effortGap, priorEstimate, type EffortSample } from '../domain/effort-check'
import { compareProcess, inputs } from '../domain/process-comparison'
import type { SavedComparison } from '../domain/saved-comparison'
import { requestJson } from '../ui/workbench'

type Costs=NonNullable<NonNullable<ReturnType<typeof effortCheck>>['costs']>
function CostComparison({row,plan,costs}:{row:EffortSample;plan:SavedComparison;costs:Costs}){
  const [confirmed,confirm]=useState(false)
  const money=(value:number)=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4})
  return <details>
    <summary>Compare variable cost per case</summary>
    {'gap' in costs ? <p>{costs.gap}</p> : <>
      <p>Plan · {money(plan.estimates.rate)}/hour · {!costs.aiDesign?'No AI attempts':money(plan.estimates.price)+'/AI attempt'}</p>
      <p>Report · {money(row.rates.hourly)}/hour · {money(row.rates.price)}/credit · Rates dated {row.rates.effective}</p>
      <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
        I checked that these rates apply and reported credits cover the same work as the planned AI spend.
      </label>
      {confirmed && <div role="status">
        <strong>Variable cost per case · USD</strong>
        <p>Projected {money(costs.projected)} · Reported inputs {money(costs.reported)}</p>
        <p>Staff time · {money(costs.labor)} projected · {money(costs.actualLabor)} reported</p>
        <p>AI · {money(costs.ai)} planned · {money(costs.credits)} from reported credits</p>
        <strong>Difference · {money(costs.difference)}</strong>
        <p>Minutes at the planned rate {money(costs.timeEffect)} · Rate change at reported minutes {money(costs.rateEffect)} · AI spend change {money(costs.usageEffect)}</p>
        <p>Estimates exclude recurring overhead and setup. Verify billing, quality and volume before claiming any savings.</p>
      </div>}
    </>}
  </details>
}

function PriorScenarios({row,now}:{row:EffortSample;now:number}){
  const [plans,set]=useState<SavedComparison[]|null>()
  const [id,pick]=useState('')
  const [option,select]=useState('')
  const [aligned,confirm]=useState(false)
  const {company,process}=row.sample.trace
  useEffect(()=>{
    let active=true
    void requestJson<SavedComparison[]>('/api/comparisons/'+encodeURIComponent(company)+'/'+encodeURIComponent(process))
      .then(data=>{if(active)set(data)}).catch(()=>{if(active)set(null)})
    return ()=>{active=false}
  },[company,process])
  if(!plans)return <p role="status">{plans===null?'Close and reopen this check to retry.':'Opening estimates…'}</p>
  const matches=plans.filter(p=>priorEstimate(row,p))
  if(!matches.length)return <p>No What If scenario was saved for this company and revision before the first case.</p>
  const plan=matches.find(p=>p.id===id)
  const result=plan&&effortCheck(row,plan,option,aligned,now)
  return <div className="outcome-review effort-check">
    <label>Prior What If scenario
      <select value={id} onChange={e=>{pick(e.target.value);select('');confirm(false)}}>
        <option value="">Choose a scenario</option>
        {matches.map(p=><option key={p.id} value={p.id}>{p.name} · {new Date(p.savedAt).toLocaleString()}</option>)}
      </select>
    </label>
    {plan&&<label>Design used for these cases
      <select value={option} onChange={e=>{select(e.target.value);confirm(false)}}>
        <option value="">Choose the matching design</option>
        {compareProcess(plan.estimates).options.map(o=><option key={o.name}>{o.name}</option>)}
      </select>
    </label>}
    {result&&plan&&<details>
      <summary>Review the saved effort assumptions</summary>
      {result.required.map(k=><div key={k}>{inputs[k][0]} · {plan.estimates[k]} {plan.edited.includes(k)?'':'(example)'}</div>)}
    </details>}
    {result&&(result.missing.length?<p>Still using example values · {result.missing.join(', ')}</p>:<>
      <label><input type="checkbox" checked={aligned} onChange={e=>confirm(e.target.checked)}/>
        I checked the deployed steps, case mix and definition of staff time against this estimate.
      </label>
      {result.difference!==undefined&&<div role="status">
        <strong>Staff minutes per case</strong>
        <p>Projected {result.projected.toFixed(2)} · Reported {result.reported.toFixed(2)}</p>
        <p>{Math.abs(result.difference)<0.005?'Matches to the nearest hundredth':Math.abs(result.difference).toFixed(2)+(result.difference>0?' above':' below')+' the projection'} · {row.sample.summary.count} cases</p>
        <p>Operator report only. Check errors and rework before drawing conclusions. This difference cannot establish savings or the effect of AI.</p>
      </div>}
      {plan && result.costs && <CostComparison key={JSON.stringify([id,option,row.rates,row.sample.summary])} row={row} plan={plan} costs={result.costs}/>}
    </>)}
  </div>
}

export function EffortCheck({row,now}:{row:EffortSample;now:number}){
  const [open,show]=useState(false)
  const reason=effortGap(row,now)
  return <details onToggle={e=>show(e.currentTarget.open)}>
    <summary>Check effort against a saved estimate</summary>
    {open&&(reason?<p>{reason}</p>:<PriorScenarios row={row} now={now}/>)}
  </details>
}
