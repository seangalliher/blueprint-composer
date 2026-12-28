import { useEffect, useState } from 'react'
import type { ReportedDesign } from '../domain/reported-design'
import { requestJson } from '../ui/workbench'

type Side = NonNullable<ReportedDesign['before']>
type Step = NonNullable<ReportedDesign['rows'][number]['before']>

function Overview({ date, side }: { date: string; side: Side }) {
  return <div>
    <strong>{date} · {side.area}</strong>
    <p>{side.goal}</p>
    <p>Measure · {side.direction} {side.metric}</p>
    <small>{side.owner} · Process v{side.version} saved {side.processSaved.slice(0,10)} UTC</small>
    <p>Blueprint v{side.revision} · {side.review} · Saved {side.blueprintSaved.slice(0,10)} UTC</p>
    <p>{side.workflows.length ? 'Linked workflows · '+side.workflows.join(', ') : 'No workflows linked in this revision.'}</p>
  </div>
}

function StepView({date,step}:{date:string;step?:Step}) {
  return <div>
    <small>{date}</small>
    {step ? <>
      <p><b>{step.label}</b></p>
      <small>{step.kind} · {step.lane}</small>
      {step.paths.map((path,i)=><p key={i}>Next · {path}</p>)}
    </> : <p>Absent from this design</p>}
  </div>
}

function Design({data,date,compare}:{data:ReportedDesign;date:string;compare:string}) {
  const changed=data.rows.filter(r=>r.changes.length)
  const [all,show]=useState(false)
  const rows=data.paired && !all ? changed : data.rows
  return <>
    <p>These designs were linked when each report was recorded. They do not establish deployment or actual results.</p>
    <div className="timeline-dates">
      {data.before && <Overview date={compare} side={data.before}/>}
      {data.after && <Overview date={date} side={data.after}/>}
    </div>
    {data.before && data.after && !data.paired && <p>Different blueprints. Steps are listed separately.</p>}
    {data.paired && <>
      {data.links.map((link,i)=><p key={i}>{link}</p>)}
      <p role="status">{changed.length} changed steps · {data.links.length} workflow link changes</p>
      <button type="button" className="button button-secondary" aria-pressed={all} onClick={()=>show(!all)}>
        {all?'Show changes only':'Show all steps'}
      </button>
    </>}
    {rows.map((r,i)=><div className="reported-step" key={i}>
      {r.changes.length>0 && <strong>{r.changes.join(' · ')}</strong>}
      <div className="timeline-dates">
        {(r.before || data.paired) && <StepView date={compare} step={r.before}/>}
        {(r.after || data.paired) && <StepView date={date} step={r.after}/>}
      </div>
    </div>)}
  </>
}

export function ReportDesign({company,body,date,compare,children}:{children:React.ReactNode;company:string;body:string;date:string;compare:string}) {
  const [open,toggle]=useState(false)
  const [result,set]=useState<ReportedDesign|'error'>()
  useEffect(()=>{
    if(!open)return
    const controller=new AbortController()
    const {signal}=controller
    requestJson<ReportedDesign>('/api/company-changes/'+encodeURIComponent(company)+'/reported-design',
      {method:'POST',body,signal}).then(data=>{if(!signal.aborted)set(data)})
      .catch(()=>{if(!signal.aborted)set('error')})
    return ()=>controller.abort()
  },[open,body,company])
  return <div>
    <button type="button" className="button button-secondary" aria-expanded={open}
      onClick={()=>{set(undefined);toggle(!open)}}>
      {open?'Hide saved design':compare?'Inspect saved designs':'Inspect saved design'}
    </button>
    {open && (!result?<p role="status">Reading saved revisions…</p>:result==='error'?
      <p role="alert">Could not confirm the saved design. Reopen operating history to check the report.</p>:
      <>{children}<Design data={result} date={date} compare={compare}/></>)}
  </div>
}
