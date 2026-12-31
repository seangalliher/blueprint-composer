import { useEffect, useState } from 'react'
import { handoffEvidence, handoffTarget } from '../domain/handoff-evidence'
import type { BaselineTarget } from '../domain/workflow-baseline'
import type { AssetUse } from '../domain/existing-assets'
import type { WorkflowLink } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'

export function HandoffEvidence({use,link}:{use:AssetUse;link:WorkflowLink}) {
  const target=handoffTarget(use,link)
  if(!target || !use.handoff)return null
  const body=JSON.stringify(target)
  return <Evidence key={body+use.handoff.direction} target={target} direction={use.handoff.direction}/>
}

function Evidence({target,direction}:{target:BaselineTarget;direction:NonNullable<AssetUse['handoff']>['direction']}) {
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
      <small>Local snapshot only. No live refresh or run evidence.</small>
    </>}
  </div>
}
