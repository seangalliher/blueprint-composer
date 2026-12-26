import { useEffect,useRef,useState } from 'react'
import type { goalEvidence } from '../domain/goal-evidence'
import { fetchStudioConnectionStatus } from '../ui/studio-mcp-client'
import { requestJson } from '../ui/workbench'

type Result={checkedAt:string;status:string|null;window?:{start:string;end:string;within:number;total:number}|null}

export function CaseRun({row,index}:{row:ReturnType<typeof goalEvidence>[number];index:number}) {
  const [id,set]=useState('')
  const [busy,pending]=useState(false)
  const [message,show]=useState('')
  const active=useRef<AbortController|null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  const trace=row.sample.trace
  function reset() {
    active.current?.abort()
    pending(false)
    show('')
  }
  async function check() {
    reset()
    const controller=new AbortController()
    active.current=controller
    const {signal}=controller
    pending(true)
    try {
      const before=await fetchStudioConnectionStatus(fetch,signal)
      if(!before.signedIn||!before.ready||!before.contractVerified||!before.signInKey||
        before.environment?.id.toLowerCase()!==row.identity?.environmentId) throw Error()
      const result=await requestJson<Result>('/api/studio/mcp/case-run',{
        method:'POST',signal,body:JSON.stringify({processId:trace.process,processVersion:trace.processVersion,
          companyId:trace.company,reference:row.reference,stage:row.stage,caseId:trace.records[index].case,
          signInKey:before.signInKey,runId:id.trim()}),
      },60000)
      const after=await fetchStudioConnectionStatus(fetch,signal)
      if(after.signInKey!==before.signInKey||after.environment?.id!==before.environment?.id||!after.signedIn||!after.ready||!after.contractVerified) throw Error()
      if(signal.aborted) return
      const w=result.window
      show(result.status===null?'No unique match in the returned runs. Check the ID and older history in Studio.':
        'Studio status · '+result.status+' · Checked '+new Date(result.checkedAt).toLocaleString()+'. '+
        (w?w.within+' of '+w.total+' reported events fall within '+w.start+' to '+w.end+'.':'Run timing unavailable.'))
    } catch {
      if(!signal.aborted) show('Could not check this run. Confirm your Studio account, environment and current workflow link.')
    } finally {
      if(!signal.aborted) pending(false)
    }
  }
  return <details onToggle={e=>{if(!e.currentTarget.open){reset();set('')}}}>
    <summary>Compare with a Studio run</summary>
    <p>Checks up to 50 recent runs of the linked workflow. The ID stays out of the saved report.</p>
    <label>Run ID for case {trace.records[index].case}
      <input value={id} autoComplete="off" maxLength={160} onChange={e=>{reset();set(e.target.value)}}/>
    </label>
    <button type="button" disabled={busy||!/^[a-zA-Z0-9_-]{1,160}$/.test(id.trim())} onClick={check}>{busy?'Checking…':'Check Studio run'}</button>
    <p role="status">{message}</p>
    <small>Status and timing cannot confirm the case, company, revision, quality or time saved.</small>
  </details>
}
