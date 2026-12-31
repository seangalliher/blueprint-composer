import { useState,type RefObject } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Company } from '../domain/companies'
import type { RouteChange } from '../domain/process-handoffs'
import type { useProcessHandoffs } from '../ui/use-process-handoffs'

export function ProcessHandoffs({org,model,source,local,select,blocked,editing}:{
  editing:RefObject<HTMLDivElement|null>
  org:Company;model:ReturnType<typeof useProcessHandoffs>;source:ManagedProcess
  local:ManagedProcess[];select:(id:string)=>void;blocked:boolean
}){
  const [draft,edit]=useState<{id?:string;target:string;output:string;revision:number}>()
  const [pending,busy]=useState(false)
  const [error,report]=useState('')
  const [removal,confirm]=useState('')
  const {active,links,refs}=model
  const involved=links.filter(l=>l.from.process===source.id || l.to.process===source.id)
  const options=local.filter(p=>p.id!==source.id && refs.get(p.id) &&
    !links.some(l=>l.from.process===source.id && l.to.process===p.id && l.id!==draft?.id))
  async function apply(change:RouteChange){
    busy(true)
    try{
      if(await model.save(change)){
        edit(undefined)
        confirm('')
        report('')
      }else report('Enter a short description without links, email addresses or credentials.')
    }catch{report('Could not verify the change. Reload handoffs before making another change.')}
    finally{busy(false)}
  }
  if(model.failed)return <p role="alert">Handoffs unavailable. <button onClick={model.refresh}>Retry</button></p>
  if(!active || (!involved.length && !options.length))return null
  const from=refs.get(source.id)
  const to=draft && refs.get(draft.target)
  return <details className="process-handoffs" open={involved.length>0 || !!draft}>
    <summary>Process handoffs · {involved.length}</summary>
    <small>Design only. No work is sent or triggered.</small>
    {involved.map(link=>{
      const outgoing=link.from.process===source.id
      const other=local.find(p=>p.id===(outgoing?link.to.process:link.from.process))
      return <article key={link.id}>
        <strong>{outgoing?'Sends':'Receives'} · {link.output}</strong>
        {other?<button className="pf-link" onClick={()=>select(other.id)}>{outgoing?'To':'From'} {other.businessArea} / {other.name}</button>:<p>Process unavailable</p>}
        {!link.current && <p role="status">Review required. The saved versions no longer match.</p>}
        {outgoing && !draft && !blocked && (removal===link.id?<div ref={editing} className="pf-actions">
          <button disabled={pending} onClick={()=>apply({action:'remove',revision:active.revision,id:link.id})}>Confirm removal</button>
          <button disabled={pending} onClick={()=>confirm('')}>Keep</button>
        </div>:<div className="pf-actions">
          {other && refs.get(other.id) && <button disabled={!!removal} onClick={()=>edit({id:link.id,target:other.id,output:link.output,revision:active.revision})}>{link.current?'Edit handoff':'Review versions'}</button>}
          <button disabled={!!removal} onClick={()=>confirm(link.id)}>Remove handoff</button>
        </div>)}
      </article>
    })}
    {!blocked && !removal && (draft?<div ref={editing} className="route-fields">
      <label>Next process<select value={draft.target} disabled={pending || !!draft.id} onChange={e=>edit({...draft,target:e.target.value})}>
        <option value="">Choose a process</option>
        {options.map(p=><option key={p.id} value={p.id}>{p.businessArea} / {p.name}</option>)}
      </select></label>
      <label>What passes to the next process?<input value={draft.output} disabled={pending} maxLength={160} placeholder="Example: Approved return request" onChange={e=>edit({...draft,output:e.target.value})}/></label>
      {from && to && <small>{org.name} v{org.version} · From blueprint v{from.blueprintVersion} to v{to.blueprintVersion}</small>}
      <div className="pf-actions">
        <button disabled={pending || !from || !to || !draft.output.trim()} onClick={()=>from && to && apply({action:'save',revision:draft.revision,replace:draft.id,record:{companyVersion:org.version,from,to,output:draft.output}})}>Save handoff</button>
        <button disabled={pending} onClick={()=>{edit(undefined);report('')}}>Cancel</button>
      </div>
    </div>:options.length>0 && <button onClick={()=>edit({target:'',output:'',revision:active.revision})}>Add handoff</button>)}
    {error && <p role="alert">{error} <button onClick={()=>{model.refresh();edit(undefined);confirm('');report('')}}>Reload handoffs</button></p>}
  </details>
}
