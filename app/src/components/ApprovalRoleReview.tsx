import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight } from 'lucide-react'
import { changeReviewer, type ApprovalRoles } from '../domain/approval-roles'
import type { Blueprint, ProcessNode } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Company } from '../domain/companies'
import type { CompanyView } from '../domain/company-design'
import { coverage } from '../domain/approval-cover'
import { ClashFollowUp } from './ClashFollowUp'
import { requestJson } from '../ui/workbench'
import './InvoiceDesignCheck.css'

export function ApprovalRoleReview({company,process,design,roles,reviewer,panel,inspect,refresh,blocked,view}:{
  view?:CompanyView;company:Company;process:ManagedProcess;design:Blueprint;roles:ApprovalRoles;reviewer:string
  panel:HTMLDivElement|null;inspect:(id:string)=>void;refresh:()=>void;blocked:boolean
}) {
  const [index,choose]=useState(0)
  const {approval,preparers,title,absence}=roles.conflicts[index] ?? roles.conflicts[0]
  const cover=coverage(view?.coverReports,company.id,process.id,design.id)
  const [role,enter]=useState('')
  const [state,set]=useState<'start'|'review'|'saving'|'failed'>('start')
  const pending=state==='saving'
  const input=useRef<HTMLInputElement>(null)
  const suggested=!!reviewer && !!changeReviewer(design,approval.id,reviewer,cover)
  const eligible=!!changeReviewer(design,approval.id,role,cover)
  const review=state==='review' || pending
  useEffect(()=>{
    if(state==='review'){
      input.current?.focus()
      input.current?.select()
    }
  },[state])
  async function save(){
    if(!eligible || blocked || state!=='review')return
    set('saving')
    try{
      await requestJson('/api/company-design/approval-role',{method:'POST',body:JSON.stringify({
        company:company.id,companyVersion:company.version,process:process.id,processVersion:process.version,
        blueprint:design.id,revision:design.version,step:approval.id,role,absence:absence?.sequence,
      })})
      refresh()
    }catch{
      set('failed')
    }
  }
  const commit=<button className="desk-add pf-primary" disabled={!eligible || blocked || pending}
    onClick={save}>{pending?'Saving…':'Save new role'}</button>
  function source(node:ProcessNode,label:string){
    return <div className="limit-source" key={'source:'+node.id}>
      <strong>{label} · {node.lane}</strong>
      <button className="pf-link" onClick={()=>inspect(node.id)}>{node.label} <ArrowRight/></button>
      <small>Workflow v{design.version} · Step {design.nodes.indexOf(node)+1}</small>
    </div>
  }
  return <div className="invoice-limit approval-role">
    <h2>{title}</h2>
    {panel && createPortal(state==='failed'?
      <button className="desk-add" onClick={refresh}>Reload design</button>:
      review?<div className="limit-desktop">{commit}</div>:
      <button className="desk-add" disabled={blocked} onClick={()=>{
        inspect(approval.id)
        enter(suggested?reviewer:'')
        set('review')
      }}>{absence?'Review a backup':'Review fix'} <ArrowRight/></button>,panel)}
    {roles.conflicts.length>1 && <label>Approval to review
      <select value={index} disabled={state!=='start'} onChange={e=>{
        const next=Number(e.target.value)
        choose(next)
        inspect(roles.conflicts[next].approval.id)
      }}>{roles.conflicts.map(({approval:a},i)=><option key={a.id} value={i}>{a.label}</option>)}</select>
    </label>}
    {preparers.map(n=>source(n,n.kind==='agent'?'Agent':'Work'))}
    {source(approval,'Approval')}
    {absence?<div className="limit-source">
      <strong>{absence.role} · Away</strong>
      <small>Reported in Approval cover · {absence.recorded.slice(0,10)} · Workflow v{absence.revision}</small>
      {!review && <p>Choose a backup or update Approval cover when the role is available.</p>}
    </div>:<p>Assign an independent person to review the work before deploying.</p>}
    {state==='start' && <ClashFollowUp key={'flag:'+approval.id} view={view} owner={process.ownerRole}
      target={{company:company.id,process:process.id,processVersion:process.version,blueprint:design.id,
        revision:design.version,step:approval.id,policy:0,absence:absence?.sequence}} blocked={blocked} refresh={refresh}/>}
    {review && <section>
      <label>Approval role
        <input ref={input} value={role} maxLength={200} disabled={pending} onChange={e=>enter(e.target.value)}/>
      </label>
      {suggested && role===reviewer && <small>Suggested from this company’s process reviewer.</small>}
      {role && !eligible && <p role="status">Choose an independent role that isn’t marked away. Check any missing assignments.</p>}
      <p>The approval moves to {eligible?<strong>{role.trim()}</strong>:'the new role'}{absence?' until you change it again. Confirm the replacement is available.':'. The steps and routes stay the same.'}</p>
      <p>Save a local draft for review. No permissions or live workflows change.</p>
      <div className="limit-mobile">{commit}</div>
      <button disabled={pending} onClick={()=>set('start')}>Cancel</button>
    </section>}
    {state==='failed' && <p role="alert">Couldn’t confirm the role change. Reload the design before trying again.</p>}
  </div>
}
