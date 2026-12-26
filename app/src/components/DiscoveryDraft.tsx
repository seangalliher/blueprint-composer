import { useLayoutEffect, useRef, useState } from 'react'
import type { CurrentState } from '../domain/current-state'
import { discoveryDraft, type ProposalRow } from '../domain/discovery-draft'

export function DiscoveryDraft({map,busy,save,discard}:{map:CurrentState;busy:boolean;discard:()=>void;save:(draft:ReturnType<typeof discoveryDraft>)=>void}) {
  const [fields,update]=useState({name:'',area:'',owner:''})
  const [rows,change]=useState<(ProposalRow & {key:number})[]>([])
  const nextKey=useRef(0)
  const [checked,mark]=useState<number[]>([])
  const [ready,review]=useState(false)
  const added=useRef(false)
  useLayoutEffect(()=>{
    if(added.current)panel.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus()
    added.current=false
  },[rows.length])
  const panel=useRef<HTMLFieldSetElement>(null)
  useLayoutEffect(()=>{
    const form=panel.current
    form?.closest('dialog')?.scrollTo(0,0)
    form?.querySelector<HTMLElement>(ready?'strong':'input')?.focus({preventScroll:true})
  },[ready])
  const available=map.steps.filter(s=>!rows.some(r=>r.ids.includes(s.id)))
  function revise(i:number,patch:Partial<ProposalRow>) {
    change(rows.map((r,index)=>index===i?{...r,...patch}:r))
  }
  let proposal:ReturnType<typeof discoveryDraft>|undefined
  let problem=''
  try{proposal=discoveryDraft(map,fields,rows)}catch(e){problem=e instanceof Error?e.message:'Review the draft.'}
  return <fieldset className="cs-proposal" ref={panel} disabled={busy}>
    <legend>New process draft</legend>
    {!ready && <div className="cs-fields">
      {([['name','Process name'],['area','Business area'],['owner','Process owner role']] as const).map(([key,label])=>
        <label key={key} className="field">{label}<input value={fields[key]} maxLength={120}
          onChange={e=>update({...fields,[key]:e.target.value})}/></label>)}
    </div>}
    {ready && <strong tabIndex={-1}>{fields.name} · {fields.area} · {fields.owner}</strong>}
    <div className={ready?'cs-confirm':'cs-columns'}>
    {!ready && <div>
      <h3>Studio operations · {available.length}</h3>
      <p>Select related operations to group them into one business step.</p>
      {available.length>0 && <div className="cs-available">
        {available.map(s=><label key={s.id}>
          <input type="checkbox" checked={checked.includes(s.id)} onChange={e=>mark(e.target.checked?[...checked,s.id]:checked.filter(id=>id!==s.id))}/>
          #{s.id} · {s.label} · {s.role}{s.branch?' · '+s.branch:''}
        </label>)}
      </div>}
      <button className="button button-secondary" disabled={!checked.length || rows.length>=20}
        onClick={()=>{added.current=true;change([...rows,{key:nextKey.current++,ids:checked,role:fields.owner,action:''}]);mark([])}}>Group into a business step</button>
      <p>Does someone check with a supplier or another team outside Studio?</p>
      <button className="button button-secondary" disabled={rows.length>=20 || !!checked.length}
        onClick={()=>{added.current=true;change([...rows,{key:nextKey.current++,ownerStep:true,ids:[],role:'',action:''}])}}>Add a handoff outside Studio</button>
    </div>}
    <div>
    <h3>Proposed steps · {rows.length}</h3>
    {!ready && <p>Set the order for this draft. Review branches and parallel work separately.</p>}
    <ol>{rows.map((r,i)=><li key={r.key}>
      <small>{r.ownerStep?'Owner-reported handoff · Outside Studio':'Studio · '+r.ids.map(id=>'#'+id).join(', ')}</small>
      {ready ? <p>{r.role} · {r.action}</p> : <>
        <div className="cs-step-fields">
        <label className="field">Business action {i+1}<input maxLength={120} value={r.action} onChange={e=>revise(i,{action:e.target.value})}/></label>
        <label className="field">Responsible role {i+1}<input maxLength={120} value={r.role} onChange={e=>revise(i,{role:e.target.value})}/></label>
        </div>
        <div className="cs-row-actions">
        {i>0 && <button className="button button-secondary" onClick={()=>{const next=rows.slice();next.splice(i,1);next.splice(i-1,0,r);change(next)}}>Move step {i+1} up</button>}
        <button className="button button-secondary" onClick={()=>change(rows.filter(x=>x!==r))}>{r.ownerStep?'Remove':'Ungroup'} step {i+1}</button>
        </div>
      </>}
    </li>)}</ol>
    </div></div>
    {ready && proposal ? <>
      <p>{available.length} Studio operations left out. The local blueprint adds a design review. No workflow is linked, deployed or run.</p>
      <details><summary>Review the exact source text</summary><p style={{whiteSpace:'pre-wrap'}}>{proposal.text}</p></details>
      <button className="button button-primary" onClick={()=>save(proposal)}>Save and open draft</button>
      <button className="button button-secondary" onClick={()=>review(false)}>Keep editing</button>
    </> : <>
      <p>Only the business wording you enter, step numbers and operation types go into the draft. Leave out sensitive information.</p>
      {rows.length>0 && problem && <small>{problem}</small>}
      <button className="button button-primary" disabled={!proposal || !!checked.length} onClick={()=>review(true)}>Review proposed process</button>
    </>}
    <button className="button button-secondary" onClick={discard}>Discard proposal</button>
  </fieldset>
}
