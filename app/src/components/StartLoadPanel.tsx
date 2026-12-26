import { useState } from 'react'
import { formatMoneyUsd, type BlueprintCreditOutcomeProjection } from '../domain/credit-simulation'
import { startLoad, type StartLoad } from '../domain/start-load'
import { starts, type WorkflowStart } from '../domain/workflow-start'

const fields = [
  ['productive','Starts with eligible cases'], ['empty','Empty checks'], ['duplicates','Duplicates filtered out'],
  ['retries','Extra attempts'], ['credits','Credits per start'], ['tools','Tool calls per start'], ['delay','Average wait to start (sec)'],
] as const
function display(value: number | null) {
  return value === null ? 'Unknown' : value.toLocaleString(undefined,{maximumFractionDigits:6})
}

export function StartLoadPanel({base,design}: {base:BlueprintCreditOutcomeProjection;design?:WorkflowStart}) {
  const [values, set] = useState<StartLoad>({})
  let result
  let error
  try { result=startLoad(base,design,values) }
  catch (e) { error=e instanceof Error ? e.message : 'Check the start assumptions.' }
  return <details className="credit-sim-load">
    <summary>What if the workflow starts more or less often?</summary>
    <p><strong>{starts[design?.kind ?? 'manual']}</strong> · {display(base.assumptions.monthlyCases)} eligible cases per month
      {design?.kind==='schedule' && design.batch && ' · Up to '+design.batch+' cases per batch'}</p>
    <p>Count each start once. Include empty checks, discarded duplicates and retries that stop before work begins. Exclude repeat cases already in the case mix.</p>
    <div className="credit-sim-inputs">
      {fields.map(([key,label],i)=><label key={key} className="field">{label}
        <input inputMode={i<4?'numeric':'decimal'} placeholder="Unknown" maxLength={16}
          value={values[key] ?? ''} onChange={e=>set({...values,[key]:e.target.value})}/>
      </label>)}
    </div>
    <p>Use monthly counts and average rates across all starts. Include trigger checks in credits per start. Enter zero where none apply.</p>
    {error && <p role="alert">{error}</p>}
    {result && <dl className="credit-sim-kpis" aria-live="polite">
      <div><dt>Monthly starts</dt><dd>{display(result.attempts)}<small>Wait · {result.delay === null ? 'Unknown' : display(result.delay)+' sec'}</small></dd></div>
      <div><dt>Start tool calls</dt><dd>{display(result.startCalls)}<small>Downstream ERP MCP calls · {display(result.downstreamCalls)}</small></dd></div>
      <div><dt>Combined credits</dt><dd>{display(result.credits)}<small>From starts · {display(result.triggerCredits)}</small></dd></div>
      <div><dt>Combined monthly cost</dt><dd>{formatMoneyUsd(result.cost)}<small>Credit cost only · {result.pricingDate}</small></dd></div>
    </dl>}
    <p className="credit-sim-disclaimer">Your scenario replaces one trigger per case with the starts above. These estimates stay in this view. The baseline, ROI and exports stay unchanged.</p>
    <button type="button" className="button button-secondary" onClick={()=>set({})}>Clear start estimates</button>
  </details>
}
