import {useEffect,useRef,useState} from 'react'
import type {SavedImpact} from '../domain/operating-impact'
import {downloadText,requestJson} from '../ui/workbench'

type Totals={source:string;count:number;seconds:number;reopened:number;linked:number;matches:boolean;missing:boolean
  visits:{step:string;count:number}[]
  deployments:{environmentId:string;workflowId:string;revision:string;count:number}[]}
type Check={status:'unconfigured'}|{status:'matched'|'disputed'|'missing';issuedAt:string;before:Totals;after:Totals}
function Reading({name,value:v}:{name:string;value:Totals}){
  return <><p>{name} · {v.source} · {v.count} cases · {v.seconds} staff seconds · {v.reopened} reopened ·
    {' '}{v.linked} linked to signed execution references · {v.missing?'Missing reported totals':v.matches?'Matches':'Totals differ'}</p>
    <details><summary>{name} steps and deployments</summary>
      <ul>{v.visits.map(v=><li key={v.step}>{v.step} · {v.count} visits</li>)}</ul>
      {!v.deployments.length && <p>No deployment attested.</p>}
      {v.deployments.map((d,i)=><p key={i}>Environment {d.environmentId} · Workflow {d.workflowId} · Revision {d.revision} · {d.count} cases</p>)}
    </details></>
}

function Inspect({row,cutoff}:{row:SavedImpact;cutoff:string}){
  const [scope,preview]=useState('')
  const [result,show]=useState<Check>()
  const [message,say]=useState('')
  const [busy,lock]=useState(false)
  const active=useRef<AbortController|null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  const url='/api/company-changes/'+encodeURIComponent(row.afterReport.company)+'/impact-receipt'
  async function check(file?:File){
    active.current?.abort()
    const controller=new AbortController()
    active.current=controller
    const {signal}=controller
    lock(true)
    say('')
    show(undefined)
    preview('')
    try{
      if(file && file.size>500000)throw Error()
      const receipt:unknown=file?JSON.parse(await file.text()):undefined
      if(file && !receipt)throw Error()
      const body=JSON.stringify({process:row.process,review:row.previous,recorded:row.recorded,cutoff,receipt})
      const response=await requestJson<{scope:unknown}|Check>(url,{method:'POST',body,signal})
      if(signal.aborted)return
      if('scope' in response)preview(JSON.stringify(response.scope,null,2))
      else show(response)
    }catch{
      if(!signal.aborted)say(file?'Receipt unavailable or invalid. Check the signature, reporting scope and current review.':
        'Scope unavailable. Reopen a current review for two closed periods.')
    }finally{if(!signal.aborted)lock(false)}
  }
  return <div>
    <p>Compare case counts, staff time and reopenings with your organization’s signed case records.
      Windows requires a company reviewer set by your administrator. Nothing is sent to a reviewer automatically.</p>
    <button type="button" className="button button-secondary" disabled={busy} onClick={()=>void check()}>Preview reviewer request</button>
    {scope && <>
      <p>Check the site, population, step IDs and any environment and workflow identifiers before sharing.</p>
      <label>Reviewer request<textarea value={scope} readOnly rows={6}/></label>
      <button type="button" className="button button-secondary"
        onClick={()=>downloadText('operating-scope.json',scope)}>Download reviewer request</button>
    </>}
    <label>Check signed receipt (JSON, up to 500 KB)
      <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if(file)void check(file)
      }}/>
    </label>
    <div role="status">
      {busy?'Checking…':message}
      {result && (result.status==='unconfigured'?<p>No operating reviewer is configured for this company. No result verified.</p>:<>
        <strong>{result.status==='matched'?'Both periods match the reviewer’s records':
          result.status==='missing'?'Incomplete operating totals':'Resolve differences with the reviewer'}</strong>
        <p>Signed {result.issuedAt}</p>
        <Reading name="Baseline" value={result.before}/><Reading name="Follow-up" value={result.after}/>
        <p>The reviewer attests to these records. Composer has not checked live runs, attribution or cash savings.</p>
      </>)}
    </div>
    <small>Closing clears this check. The receipt and its results are not saved to your workspace.</small>
  </div>
}
export function OperatingReceipt(props:{row:SavedImpact;cutoff:string}){
  const [open,toggle]=useState(false)
  return <details onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Check independent case records</summary>
    {open && <Inspect {...props}/>}
  </details>
}
