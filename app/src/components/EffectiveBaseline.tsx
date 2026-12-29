import { useState } from 'react'
import { baselineDecision } from '../domain/setup-baseline'
import type { CompanyView, Proposal } from '../domain/company-design'
import type { useBaselines } from './useBaselines'

export function EffectiveBaseline({view,base,register,blocked}:{
  view:CompanyView
  base:Proposal
  register:ReturnType<typeof useBaselines>
  blocked:boolean
}){
  const [approver,setApprover]=useState('')
  const [reference,setReference]=useState('')
  const [effective,setEffective]=useState('')
  const [confirmed,confirm]=useState(false)
  const [max]=useState(()=>new Date().toISOString().slice(0,10))
  const prior=register.data?.entries[0]
  const latest=view.history[0]
  const company=view.current.company
  if(!latest || !register.data || register.error)return null
  if(prior?.baseline===base.version)return <p role="status">Comparing with the effective baseline.</p>
  if(blocked||base.fingerprint!==view.fingerprint||latest.fingerprint!==view.fingerprint)
    return <p>Use a saved design and current process links to record an approval.</p>
  const input=baselineDecision.safeParse({
    company:company.id,entity:company.entity,environment:latest.draft.core?.environmentId.toLowerCase(),
    version:latest.version,fingerprint:view.fingerprint,baseline:base.version,previous:prior?prior.previous+1:0,
    approver,reference,effective,confirmed,
  })
  const min=[base.date.slice(0,10),prior?.effective??''].sort().at(-1)!
  return <details>
    <summary>Record an existing approval for v{base.version}</summary>
    <p>Use a decision made outside Composer. This local record cannot verify authority or change Finance.
      {prior && ' It replaces v'+prior.baseline+' for future comparisons. Earlier exceptions stay in history.'}</p>
    <fieldset disabled={register.pending} onChange={()=>confirm(false)}>
      <legend>{company.name} · {company.entity} · v{base.version}</legend>
      <label>Approved by<input maxLength={160} value={approver} onChange={e=>setApprover(e.target.value)}/></label>
      <label>Decision reference<input maxLength={160} value={reference} onChange={e=>setReference(e.target.value)}/></label>
      <label>Effective date (UTC)<input type="date" min={min} max={max} value={effective} onChange={e=>setEffective(e.target.value)}/></label>
    </fieldset>
    <label><input type="checkbox" checked={confirmed} disabled={register.pending} onChange={e=>confirm(e.target.checked)}/>
      I checked the approval for this company, environment and revision.</label>
    <button type="button" disabled={register.pending||!input.success||effective<min||effective>max}
      onClick={()=>{if(input.success)void register.record(input.data)}}>Set effective baseline</button>
  </details>
}
