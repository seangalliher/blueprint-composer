import { useState } from 'react'
import { Flag } from 'lucide-react'
import type { CompanyView } from '../domain/company-design'
import type { ClashTarget } from '../domain/clash-follow-up'
import { missingOwner } from '../domain/control-changes'
import { requestJson } from '../ui/workbench'

export function ClashFollowUp({view,target,owner,blocked,refresh}:{
  view?:CompanyView;target:ClashTarget;owner:string;blocked:boolean;refresh:()=>void
}){
  const [state,set]=useState<'idle'|'saving'|'failed'>('idle')
  const flag=view?.ownerFlags?.find(f=>f.process===target.process && f.processVersion===target.processVersion &&
    f.company===target.company && f.revision===target.revision && f.blueprint===target.blueprint &&
    f.step===target.step && f.policy===target.policy && f.absence===target.absence)
  if(flag)return <p role="status"><Flag aria-hidden="true"/> Flagged for {flag.owner} · {flag.recorded.slice(0,10)}. Still open. No message sent.</p>
  if(missingOwner(owner))return <p>Assign a process owner to flag this for review.</p>
  if(state==='failed')return <p role="alert">Couldn’t confirm the flag. <button onClick={refresh}>Reload design</button></p>
  async function record(){
    set('saving')
    try{
      await requestJson('/api/company-design/flag-clash',{method:'POST',body:JSON.stringify(target)})
      refresh()
    }catch{set('failed')}
  }
  return <div className="clash-follow-up">
    <button disabled={!view || blocked || state==='saving'} onClick={record}><Flag aria-hidden="true"/>Flag for {owner}</button>
    <small>Local follow-up only. Deployment stays blocked.</small>
  </div>
}
