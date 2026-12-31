import { useEffect, useState } from 'react'
import { handoffEvidence, handoffTarget } from '../domain/handoff-evidence'
import type { BaselineTarget } from '../domain/workflow-baseline'
import type { AssetUse, ReferenceStep } from '../domain/existing-assets'
import type { WorkflowLink } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'

type Controls={disabled:boolean;save:(value:ReferenceStep|null)=>void}
export function HandoffEvidence({use,link,...controls}:{use:AssetUse;link:WorkflowLink} & Controls) {
  const target=handoffTarget(use,link)
  if(!target || !use.handoff)return null
  const body=JSON.stringify(target)
  return <Evidence key={body+use.handoff.direction+use.id} {...controls} pin={use.handoff.direction==='calls-agent'?use.agentStep:use.taskStep} target={target} direction={use.handoff.direction}/>
}

function Evidence({target,direction,pin,disabled,save}:Controls & {pin?:ReferenceStep;target:BaselineTarget;direction:NonNullable<AssetUse['handoff']>['direction']}) {
  const [open,toggle]=useState(false)
  const [result,show]=useState<string|ReturnType<typeof handoffEvidence>>()
  const body=JSON.stringify(target)
  useEffect(()=>{
    if(!open)return
    const controller=new AbortController()
    const {signal}=controller
    requestJson('/api/workflow-baselines/history',{method:'POST',body,signal}).then(rows=>{
      if(!signal.aborted)show(handoffEvidence(JSON.parse(body),direction,rows))
    }).catch(()=>{
      if(!signal.aborted)show('Could not check this link. Reopen the company model and review the assignment.')
    })
    return ()=>controller.abort()
  },[open,body,direction])
  return <div>
    <button type="button" aria-expanded={open} onClick={()=>{show(undefined);toggle(!open)}}>
      {open?'Hide comparison':'Compare with saved definition'}
    </button>
    {open && <>
      <p>Environment · {target.environmentId}<br/>Workflow · {target.workflowId}</p>
      <div role="status">{typeof result==='string'?result:!result?'Checking local records…':<>
        <p>Studio definition checked <time dateTime={result.checkedAt}>{new Date(result.checkedAt).toLocaleString()}</time></p>
        <p>Start · {result.trigger} · {result.inline} inline agent steps out of {result.steps} steps</p>
        <strong>{result.result}</strong>
      </>}</div>
      {result && typeof result!=='string' && result.calls.length>0 && <details>
        <summary>External agent calls · {result.calls.length}</summary>
        <p>These steps may be skipped. The saved definition cannot confirm which agent ran.</p>
        <ul>{result.calls.map(call=><li key={call.id}>
          {call.path}<br/><strong>{call.waits?'Wait for a response':'Send without waiting for a response'}</strong>
        </li>)}</ul>
      </details>}
      {direction!=='agent-starts' && result && typeof result!=='string' &&
        <StepReference agent={direction==='calls-agent'} key={JSON.stringify([result.snapshot,pin])} pin={pin} save={save} disabled={disabled} result={result}/>}
      {pin && direction!=='agent-starts' && <>
        {typeof result==='string' && <p>A local step reference remains. Its map could not be confirmed.</p>}
        <button type="button" disabled={disabled} onClick={()=>save(null)}>Remove step reference</button>
      </>}
      <small>Local snapshot only. No live refresh or run evidence.</small>
    </>}
  </div>
}

function StepReference({agent,result,pin,save,disabled}:Controls & {agent:boolean;pin?:ReferenceStep;result:Exclude<ReturnType<typeof handoffEvidence>,string>}){
  const [step,select]=useState('')
  const saved=pin?.snapshot===result.snapshot && result.candidates.find(c=>c.step===pin.step)
  const choice=result.candidates.find(c=>String(c.step)===step)
  return <div>
    {pin && <p>{saved?'Owner identified · '+saved.path+(agent?' · '+saved.role:''):'Earlier step reference · Review this map again.'}</p>}
    {!!result.candidates.length && <details>
      <summary>{agent?'Identify the external agent call':'Identify the Cowork step'}</summary>
      <p>{agent?'Check the branch and agent in Studio first. Only external calls are listed.'
        :'Check the branch and task in Studio first. These are unclassified steps.'} Saving records your interpretation for this map only.</p>
      <label>{agent?'External agent call':'Cowork step'}
        <select disabled={disabled} value={step} onChange={e=>select(e.target.value)}>
          <option value="">Choose a step</option>
          {result.candidates.map(c=><option key={c.step} value={c.step}>{c.path} · {c.role}</option>)}
        </select>
      </label>
      {choice && <p>{choice.path}</p>}
      <button type="button" disabled={disabled || !choice || (!!saved && saved.step===choice.step)}
        onClick={()=>choice && save({snapshot:result.snapshot,step:choice.step})}>Save step reference</button>
    </details>}
  </div>
}
