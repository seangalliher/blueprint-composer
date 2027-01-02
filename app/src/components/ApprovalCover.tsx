import { useState } from 'react'
import { coverage, roleKey } from '../domain/approval-cover'
import { missingOwner } from '../domain/control-changes'
import type { Blueprint, ProcessNode } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Company } from '../domain/companies'
import type { CompanyView } from '../domain/company-design'
import { requestJson } from '../ui/workbench'

type Props={
  company:Company;process:ManagedProcess;design:Blueprint;view:CompanyView
  refresh:()=>void;blocked:boolean;inspect:(step:string)=>void
}

function CoverRow({company,process,design,view,inspect,blocked,refresh,step}:Props & {step:ProcessNode}){
  const report=coverage(view.coverReports,company.id,process.id,design.id).get(roleKey(step.lane))
  const [state,set]=useState<'idle'|'saving'|'failed'>('idle')
  async function save(away:boolean){
    if(blocked || state!=='idle')return
    set('saving')
    try{
      await requestJson('/api/company-design/approval-cover',{method:'POST',body:JSON.stringify({
        company:company.id,companyVersion:company.version,process:process.id,processVersion:process.version,
        blueprint:design.id,revision:design.version,step:step.id,previous:report?.sequence ?? 0,away,
      })})
      refresh()
    }catch{set('failed')}
  }
  return <div className="cover-row">
    <strong>{step.lane}</strong>
    <button className="pf-link" onClick={()=>inspect(step.id)}>{step.label}</button>
    <small>{report
      ? (report.away?'Reported away':'Reported available')+' · '+report.recorded.slice(0,10)+' · Workflow v'+report.revision
      :'Can’t check cover until availability is recorded.'}</small>
    {state==='failed'?<p role="alert">Couldn’t confirm availability. <button onClick={refresh}>Reload design</button></p>:
      <div>
        {(!report || report.away) && <button disabled={blocked || state==='saving'} onClick={()=>save(false)}>Mark available</button>}
        {!report?.away && <button disabled={blocked || state==='saving'} onClick={()=>save(true)}>Mark away</button>}
      </div>}
  </div>
}

export function ApprovalCover(props:Props){
  const steps=new Map<string,ProcessNode>()
  for(const step of props.design.nodes){
    if(step.kind==='approval' && !missingOwner(step.lane) && !steps.has(roleKey(step.lane)))
      steps.set(roleKey(step.lane),step)
  }
  if(!steps.size)return null
  return <details className="studio-requirements">
    <summary>Approval cover</summary>
    <p>Applies to all approvals by this role in this process until you change it. Marking a role away blocks deployment. No calendar or permissions change.</p>
    {Array.from(steps,([key,step])=><CoverRow key={key} {...props} step={step}/>)}
  </details>
}
