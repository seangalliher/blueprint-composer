import {useLayoutEffect,useRef,useState} from 'react'
import {companyLabel,type Company} from '../domain/companies'
import {scopeFor,type Plan,type Receipt,type Selection} from '../domain/model-adoption'
import {encodeExample,type CompanyExample} from '../domain/company-example'
import {canonicalJson} from '../domain/process-packs'
import {downloadText,requestJson} from '../ui/workbench'

export type Destination={active?:string;companies:Company[];refresh:()=>void;visit:(company:string)=>void}
const endpoint='/api/companies/model-copies'

export function ModelAdoption({example,companies,visit,refresh,disabled,target,pick}:Destination & {target:string;pick:(id:string)=>void;example:CompanyExample;disabled:boolean}){
  const current=example.source.model.objects.find(o=>o.id===example.selected)!
  const [root,choose]=useState(current.kind==='step'?current.parent!:current.kind==='connector'?'evidence':current.id)
  const [connector,includeConnector]=useState(false)
  const [busy,lock]=useState(false)
  const [message,say]=useState('')
  const [review,show]=useState<{selection:Selection;plan:Plan}>()
  const [done,finish]=useState<Receipt>()
  const sheet=useRef<HTMLDetailsElement>(null)
  const model=example.source.model
  const scope=scopeFor(example,root,connector)
  const companyName=companies.find(c=>c.id===target)
  const destination=companyName?companyLabel(companyName):target?'Unavailable company':'New company'
  const frozen=disabled||busy
  const reviewHeading=useRef<HTMLHeadingElement>(null)
  // Focus when the review mounts. A queued frame can steal focus back
  // from Cancel or Confirm after the user has already started navigating.
  useLayoutEffect(()=>{
    if(review)reviewHeading.current?.focus()
  },[review])
  const submitted=useRef(false)
  async function check(form:HTMLFormElement){
    const fields=new FormData(form)
    const company=companies.find(c=>c.id===target)
    lock(true)
    say('')
    try{
      if(target&&!company)throw Error()
      const content=await encodeExample(example.original,
        canonicalJson(example.values)===canonicalJson(example.defaults)?null:example.values,example.selected,example.firstArea)
      const selection:Selection={content,root,connector,
        target:company?{id:company.id,version:company.version}:{name:String(fields.get('name')).trim()},
        owner:String(fields.get('owner')).trim(),reviewer:String(fields.get('reviewer')).trim()}
      const plan=await requestJson<Plan>(endpoint+'/preview',{method:'POST',body:JSON.stringify(selection)})
      show({selection,plan})
    }catch{say('Check your destination and choose different owner and reviewer roles.')}
    finally{lock(false)}
  }
  async function commit(){
    if(!review||frozen||review.plan.blocked.length||submitted.current)return
    submitted.current=true
    lock(true)
    try{
      const result=await requestJson<Receipt>(endpoint,{method:'POST',body:JSON.stringify({
        selection:review.selection,token:review.plan.token,confirmed:true,
      })})
      finish(result)
      refresh()
      show(undefined)
    }catch{submitted.current=false;show(undefined);say('Could not confirm this copy. Refresh and check My library before retrying.')}
    finally{lock(false)}
  }
  const plan=review?.plan
  return <details ref={sheet} className="summit-custom">
    <summary>Add to a company</summary>
    {done?<div>
      <p role="status">{done.process?'Invoice draft saved.':'Design references saved.'} Find the source in My library under Company copies.</p>
      <button onClick={()=>visit(done.company)}>Open destination company</button>
    </div>:<>
      <form hidden={!!review} style={review?{display:'none'}:undefined} onSubmit={e=>{e.preventDefault();void check(e.currentTarget)}}>
        <label>What to copy<select value={root} disabled={frozen} onChange={e=>{choose(e.target.value);includeConnector(false)}}>
          {model.objects.filter(o=>o.kind!=='step'&&o.kind!=='connector').map(o=>
            <option key={o.id} value={o.id}>{o.id==='summit'?'Whole company':o.name+' · '+(o.kind==='businessSkill'?'business skill':o.kind)}</option>)}
        </select></label>
        <label>Destination<select value={target} disabled={frozen} onChange={e=>pick(e.target.value)}>
          <option value="">Create a company</option>
          {companies.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}</option>)}
        </select></label>
        {scope.optional&&<label><input type="checkbox" disabled={frozen} checked={connector} onChange={e=>includeConnector(e.target.checked)}/> Include Finance connector reference</label>}
        <div className="summit-scope" role="status" aria-atomic="true">
          <strong>{destination} · {scope.items.length} objects</strong>
          <p>{scope.process?'Includes an editable invoice process.':'Design references only. This selection adds no process.'}
            {scope.optional && (connector?' Includes a Finance reference without credentials.':' Excludes the optional Finance connector.')} Nothing goes live.</p>
        </div>
        {!target&&<label>New company name<input name="name" defaultValue={example.values.company} disabled={frozen} required maxLength={160}/></label>}
        <label>Process owner role<input name="owner" disabled={frozen} required maxLength={160}/></label>
        <label>Independent reviewer role<input name="reviewer" disabled={frozen} required maxLength={160}/></label>
        <button disabled={frozen||!!target&&!companyName}>Review company copy</button>
      </form>
      {plan&&review&&<div className="summit-case">
        <h3 ref={reviewHeading} tabIndex={-1}>{plan.selected} → {plan.target}</h3>
        <p>{plan.process?'Creates a shared source and an editable company process. The AP owner reviews the proposed note.':'Saves design references only. No process will be created.'} No permissions, connections, posting or payments.</p>
        {plan.process&&<p>Local roles do not grant AP approval rights. Assign the AP owner before using the design.</p>}
        <p>Owner · {review.selection.owner} · Reviewer · {review.selection.reviewer}</p>
        <p>Summit Pumps v1 · {model.author} · CC BY 4.0</p>
        {plan.inputs.length>0&&<p>Supply locally · {plan.inputs.join(', ')}. Finance access {review.selection.connector?'included as a reference':'excluded'}.</p>}
        <details><summary>{plan.items.length} objects · {plan.reused.length} already mapped</summary>
          <ul>{plan.items.map(o=><li key={o.id}>{o.name} · {plan.reused.includes(o.id)?'Reuse mapping':o.kind==='company'?plan.target:'New'}</li>)}</ul>
        </details>
        {plan.matches.map((name,i)=><p key={i}>Local match · {name}</p>)}
        {plan.blocked.map(reason=><p role="alert" key={reason}>{reason}</p>)}
        <div className="summit-trail">
          <button disabled={frozen} onClick={()=>{show(undefined);sheet.current?.querySelector('summary')?.focus()}}>Cancel review</button>
          {!plan.blocked.length&&<button disabled={frozen} className="pf-primary" onClick={()=>void commit()}>Confirm local copy</button>}
        </div>
      </div>}
      {message&&<p role="alert">{message}</p>}
    </>}
  </details>
}

export function CompanyCopies({companies,visit}:Destination){
  const [rows,list]=useState<Receipt[]>()
  const [error,fail]=useState(false)
  async function original(id:string){
    try{
      const {content}=await requestJson<{content:string}>(endpoint+'/'+id+'/source')
      downloadText('summit-source.json',content)
    }catch{fail(true)}
  }
  return <details onToggle={e=>{
    if(e.currentTarget.open)void requestJson<Receipt[]>(endpoint).then(list).catch(()=>fail(true))
  }}>
    <summary>Company copies</summary>
    {error&&<p role="alert">Unable to verify saved copies. Refresh and try again.</p>}
    {rows?.length===0&&<p>Choose Summit Pumps in Community to review a company copy.</p>}
    {rows?.map(row=><details key={row.id}>
      <summary>{companies.filter(c=>c.id===row.company).map(companyLabel).join('')||'Company'} · {row.bindings.find(b=>b.object===row.root)?.name} · {row.bindings.length} objects</summary>
      <p>Summit Pumps v{row.revision} · Original mappings at adoption. Later edits stay local.</p>
      <p>Owner · {row.owner} · Reviewer · {row.reviewer}</p>
      <ul>{row.bindings.map(b=><li key={b.object}>{b.name} · {b.kind}</li>)}</ul>
      <button onClick={()=>visit(row.company)}>Open destination company</button>
      <button onClick={()=>void original(row.id)}>Download original full example</button>
    </details>)}
  </details>
}
