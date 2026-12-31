import { useEffect, useRef, useState } from 'react'
import { WorkflowGoals } from './WorkflowGoals'
import { HandoffEvidence } from './HandoffEvidence'
import { ArrowDown, Blocks } from 'lucide-react'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'
import { studioWorkflowIdentity } from '../domain/process-catalog'
import { directions, handoffDescription, handoffLabels, relatedHandoffs, assetChange,assetKinds,assetList,validUse,needsOwner,reviewAsset,reviewFilters,type AssetList,type AssetUse } from '../domain/existing-assets'
import type { TreeEntry } from '../domain/object-tree'
import type { Company } from '../domain/companies'

type Entry=TreeEntry & {org?:Company}
const path='/api/existing-assets'
type Props={entries:Entry[];update:(list:AssetList)=>void;current?:string;visit:(e:Entry,step?:string)=>void}

export function ExistingAssets(props:Props) {
  const [open,show]=useState(false)
  return <>
    <button onClick={()=>show(true)}><Blocks/>Existing assets</button>
    {open && <AssetDialog {...props} close={()=>show(false)}/>}
  </>
}

function AssetContribution({entry,use}:{entry:Entry;use:AssetUse}) {
  const [open,toggle]=useState(false)
  const {org,p,b}=entry
  if(!org || !b || !validUse(use,org,p,b))return null
  const link=use.handoff ? p.workflows[use.handoff.index] : undefined
  return <div>
    <button type="button" aria-expanded={open} onClick={()=>toggle(!open)}>
      {open?'Hide business contribution':'Trace business contribution'}
    </button>
    {open && <WorkflowGoals asset company={org} process={p} blueprint={b} link={link}/>}
  </div>
}

function HandoffPath({list,item,use,entry,follow}:{
  list:AssetList;item:AssetList['items'][number];use:AssetUse;entry:Entry
  follow:(id:string,assignment:string)=>void
}){
  const h=use.handoff
  if(!h)return null
  const peers=relatedHandoffs(list,use,u=>validUse(u,entry.org,entry.p,entry.b))
  if(!peers.length)return <strong>{handoffDescription(use,entry.p.workflows)}</strong>
  const points=[{id:item.id,use:use.id,name:item.name,role:handoffLabels[h.direction],
    direction:h.direction,owner:use.owner,step:use.step},...peers]
  function group(incoming:boolean){
    const members=points.filter(p=>(p.direction==='agent-starts')===incoming)
    if(!members.length)return null
    const arrow=<ArrowDown size={16} aria-hidden="true"/>
    return <>
      {!incoming && arrow}
      {members.map(p=>{
        const step=p.step?entry.b?.nodes.find(node=>node.id===p.step)?.label:'Whole process'
        const content=<><b>{p.name}</b><small>{p.owner} · {step}</small></>
        return p.use===use.id
          ? <div key={p.use} className="handoff-current"><small>{p.role} · Selected</small>{content}</div>
          : <button type="button" key={p.use} onClick={()=>follow(p.id,p.use)}>
              <small>{p.role}</small>{content}<small>Open assignment · {p.id.slice(0,8)}</small>
            </button>
      })}
      {incoming && arrow}
    </>
  }
  return <div className="handoff-path" role="group" aria-label="Workflow handoffs described by owners">
    {group(true)}
    <strong>Workflow · {entry.p.workflows[h.index].name} · Link {h.index+1}</strong>
    {group(false)}
  </div>
}

function AssetDialog({entries,current,visit,close,update}:Props & {close:()=>void}) {
  const panel=useRef<HTMLDivElement>(null)
  const [list,set]=useState<AssetList>()
  const [id,select]=useState('')
  const [destination,locate]=useState('')
  const selected=useRef<HTMLElement>(null)
  const [term,search]=useState('')
  const [review,filter]=useState('')
  const [process,pick]=useState(current ?? '')
  const [edit,form]=useState<'add'|'link'|'forget'|'unlink'>()
  const [prior,choose]=useState<AssetUse>()
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [message,tell]=useState('')
  useEffect(()=>{
    const request=new AbortController()
    requestJson(path,{signal:request.signal}).then(result=>{const data=assetList.parse(result);if(!request.signal.aborted){set(data);update(data)}})
      .catch(()=>{if(!request.signal.aborted)fail('Could not load local assets. Close and try again.')})
    return ()=>request.abort()
  },[update])
  useEffect(()=>{
    if(!list || busy)return
    if(destination && selected.current){
      selected.current.focus({preventScroll:true})
      selected.current.scrollIntoView({block:'center'})
      return
    }
    const first=panel.current?.querySelector<HTMLElement>(edit ? 'fieldset :is(input,select,button):not(:disabled)' : 'button')
    first?.focus()
  },[edit,id,list,busy,destination])
  const item=list?.items.find(a=>a.id===id)
  const available=entries.filter(e=>e.org && e.b)
  const entry=available.find(e=>e.p.id===process)
  const options=entry && item ? entry.p.workflows.flatMap((w,index)=>{
    const identity=studioWorkflowIdentity(w.url)
    if(!identity || w.blueprintVersion!==entry.b?.version)return []
    return directions(item.kind,w).map(direction=>({
      label:handoffLabels[direction]+' · '+w.name+' · Link '+(index+1),
      identity, value:{direction,index,linkedAt:w.linkedAt},
    }))
  }) : []
  const [handoff,pickHandoff]=useState('')
  const chosen=options.find(o=>JSON.stringify(o.value)===handoff)
  const find=(u:AssetUse)=>available.find(e=>e.companyId===u.company && e.p.id===u.process)
  function outdated(u:AssetUse){
    const e=find(u)
    return !validUse(u,e?.org,e?.p,e?.b)
  }
  function start(mode?:typeof edit,use?:AssetUse){
    locate('')
    form(mode)
    choose(use)
    pickHandoff(use?.handoff?'':'none')
    pick(use?.process ?? current ?? '')
    fail('')
    tell('')
  }
  async function save(data?:FormData){
    if(!list || busy)return
    const fields=data && Object.fromEntries(data)
    let command:object={}
    if(edit==='add')command={action:edit,asset:fields}
    if(edit==='forget')command={action:edit,id}
    if(edit==='unlink')command={action:edit,id,link:prior?.id}
    if(edit==='link' && !chosen && handoff!=='none')return fail('Review the workflow handoff before saving.')
    if(edit==='link' && entry?.org && entry.b && fields?.step)command={
      action:edit,id,replace:prior?.id,use:{
        ...fields,handoff:chosen?.value,step:fields.step==='whole'?undefined:String(fields.step).slice(5),
        company:entry.companyId,companyVersion:entry.org.version,
        process:entry.p.id,processVersion:entry.p.version,
        blueprint:entry.b.id,blueprintVersion:entry.b.version,
      },
    }
    return commit(command)
  }
  async function commit(command:object,notice?:string){
    if(!list || busy)return
    const check=assetChange.safeParse({...command,revision:list.revision})
    if(!check.success)return fail('Use plain business labels. Remove links, addresses and identifiers.')
    wait(true)
    fail('')
    try {
      const next=assetList.parse(await requestJson(path,{method:'POST',body:JSON.stringify(check.data)}))
      set(next)
      update(next)
      if(notice){tell(notice);return}
      if(edit==='add'){search('');filter('');select(next.items.at(-1)!.id)}
      if(edit==='forget')select('')
      start()
      tell(edit==='add'?'Local reference added.':edit==='link'?'Process link saved.':
        edit==='unlink'?'Process link removed.':'Local reference removed.')
    }catch{
      fail('Check for a duplicate step or a changed revision. Reopen the company model before retrying.')
    }finally{wait(false)}
  }
  const inventory=list?.items.map(a=>({
    a,flags:reviewAsset(a,u=>outdated(u)?'outdated':find(u)?.valid?'target':'missing'),
  })) ?? []
  const filtered=inventory.filter(({a,flags})=>(!review || flags.some(f=>f===review)) &&
    [a.name,a.provider,a.environment,a.technicalOwner,a.kind,...a.uses.flatMap(u=>{
      const e=find(u)
      return [e?.name,e?.p.name,u.owner,u.responsibility,u.goal,
        e && !outdated(u) && handoffDescription(u,e.p.workflows),
        ...(!outdated(u) && e?.valid ? [e.s?.metric,e.s?.objective] : [])]
    })].join(' ').toLowerCase().includes(term.trim().toLowerCase()))
  const caption=(a:AssetList['items'][number])=>a.kind+' · '+a.provider+' · '+a.environment+(list?.items.some(x=>x.id!==a.id && x.name.toLowerCase()===a.name.toLowerCase())?' · Local ID '+a.id.slice(0,8):'')
  const input=(name:string,title:string,value='')=><label className="field">{title}
    <input required maxLength={160} name={name} defaultValue={value}/></label>
  return <Modal className="asset-dialog" title="Existing assets" titleId="existing-assets" onClose={()=>{if(!busy)close()}}>
    <div ref={panel} className="modal-body pc-picker existing-assets">
      <small>All companies · Owner descriptions saved locally</small>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!list && !error && <p role="status">Loading local references…</p>}
      {list && !item && !edit && <>
        <p>Record an agent, app, skill or Cowork task once. Link it to each process it supports.</p>
        <button className="button button-primary" onClick={()=>start('add')}>Add existing asset</button>
        <div className="asset-filters">
          <label className="field">Find an asset<input value={term} onChange={e=>search(e.target.value)}/></label>
          <label className="field">Show assets<select value={review} onChange={e=>filter(e.target.value)}>
            <option value="">All references</option>
            {reviewFilters.map(f=><option key={f} value={f}>{f} ({inventory.filter(i=>i.flags.includes(f)).length})</option>)}
          </select></label>
        </div>
        <small role="status">{filtered.length} of {list.items.length} local references</small>
        {review==='Check responsibility' && <small>Looks for placeholders like TBD in current roles and responsibilities.</small>}
        {review==='Missing process target' && <small>At least one current link needs a process objective and target for this revision.</small>}
        {filtered.map(({a,flags})=><button key={a.id} className="asset-row" onClick={()=>{select(a.id);start()}}>
          <strong>{a.name}</strong><small>{caption(a)}</small>
          {a.uses.length>0 && <span>Current companies · {new Set(a.uses.filter(u=>!outdated(u)).map(u=>u.company)).size} · Saved links · {a.uses.length}</span>}
          {flags.length>0 && <small>{flags.join(' · ')}</small>}
        </button>)}
        {!filtered?.length && list.items.length>0 && <p>No matching assets.</p>}
      </>}
      {item && <>
        <div className="asset-identity">
          <h3>{item.name}</h3>
          <small>{caption(item)}</small>
          <small>Technical owner · {item.technicalOwner}{needsOwner(item.technicalOwner) && ' · Check responsibility'}</small>
        </div>
      </>}
      {item && !edit && <>
        <div className="pf-tools">
          <button onClick={()=>{select('');start()}}>All assets</button>
          {available.length>0 && <button className="button button-primary" onClick={()=>start('link')}>Link to a process</button>}
          {!item.uses.length && <button onClick={()=>start('forget')}>Remove reference</button>}
        </div>
        {!available.length && <p>Assign a process to a company to link this asset.</p>}
        {!item.uses.length && <p>Unassigned</p>}
        <div className="asset-uses">
        {item.uses.map(u=>{
          const e=find(u)
          const stale=outdated(u)
          return <article key={u.id} tabIndex={-1} ref={destination===u.id?selected:null}
            aria-label={[item.name,e?.name,e?.p.name,u.owner].filter(Boolean).join(' · ')}>
            <strong>{e?.name ?? 'Company unavailable'}</strong>
            <small>Process v{u.processVersion} · Blueprint v{u.blueprintVersion}</small>
            <div><b>{e?.p.name ?? 'Process unavailable'}</b>
              <p>{stale?'Review needed':u.step?e?.b?.nodes.find(n=>n.id===u.step)?.label:'Whole process'}</p>
            </div>
            <p>{stale && 'Earlier assignment · '}<b>{u.owner}</b> · {u.responsibility}</p>
            {!stale && (needsOwner(u.owner)||needsOwner(u.responsibility)) && <small>Check responsibility</small>}
            <p>{stale?'Earlier expectation':'Expected result'} · {u.goal}</p>
            {u.handoff && (stale || !e ? <small>Review the earlier workflow handoff.</small> : <>
              <HandoffPath list={list!} item={item} use={u} entry={e}
                follow={(asset,assignment)=>{start();select(asset);locate(assignment)}}/>
              <small>Owner description only. The definition and actual use are unverified.</small>
              <HandoffEvidence use={u} link={e.p.workflows[u.handoff.index]} disabled={busy || !!edit}
                save={value=>void commit({action:u.handoff?.direction==='calls-agent'?'agent-step':'task-step',link:u.id,id:item.id,value},
                  value?'Step reference saved locally.':'Step reference removed.')}/>
            </>)}
            {!stale && <small>{e?.valid && e.s ? e.s.objective+' · Target · '+e.s.metric+' · '+e.s.direction+' to '+e.s.target+' · '+e.s.period : 'Check the process objective and key result'}</small>}
            {e && !stale && <AssetContribution key={JSON.stringify(u)} entry={e} use={u}/>}
            <div className="pf-tools">
              {e && !stale && <button onClick={()=>{close();visit(e,u.step)}}>View process</button>}
              {e && <button onClick={()=>start('link',u)}>Review link</button>}
              <button onClick={()=>start('unlink',u)}>Unlink</button>
            </div>
          </article>
        })}
        </div>
      </>}
      {edit && <form key={edit} onSubmit={e=>{e.preventDefault();void save(new FormData(e.currentTarget))}}>
        <fieldset disabled={busy}>
          <legend>{edit==='add'?'Describe the asset':edit==='link'?prior?'Review this use':'How is it used?':
            edit==='forget'?'Remove this local reference?':'Remove this process link?'}</legend>
          {(edit==='add'||edit==='link') && <small>Use role names and labels only. Leave out personal details, credentials and URLs.</small>}
          {edit==='add' && <>
            <label className="field">Asset type<select name="kind">{assetKinds.map(k=><option key={k}>{k}</option>)}</select></label>
            {input('name','Asset name')}{input('provider','Provider')}{input('environment','Environment label')}
            {input('technicalOwner','Technical owner role')}
          </>}
          {edit==='link' && <>
            <label className="field asset-target">Company and process<select required disabled={!!prior} value={entry?.p.id ?? ''} onChange={e=>{pick(e.target.value);pickHandoff('none')}}>
              <option value="">Choose a company process</option>
              {available.map(e=><option key={e.p.id} value={e.p.id}>{e.name} · {e.p.name}</option>)}
            </select></label>
            {entry && <div key={entry.p.id}>
              <label className="field">Process step<select name="step" required defaultValue="">
                <option value="">Choose a step or the whole process</option><option value="whole">Whole process</option>
                {entry.b?.nodes.map((n,i)=><option key={n.id} value={'step:'+n.id}>{i+1} · {n.label}</option>)}
              </select></label>
              {(options.length>0 || prior?.handoff) && <div>
                <label className="field">Workflow handoff
                  <select required value={handoff} onChange={e=>pickHandoff(e.target.value)}>
                    {prior?.handoff && <option value="">Review the earlier handoff</option>}
                    <option value="none">{prior?.handoff?'Remove handoff and keep process link':'Process link only'}</option>
                    {options.map(o=><option key={o.label} value={JSON.stringify(o.value)}>{o.label}</option>)}
                  </select>
                </label>
                {chosen && <small>Environment · {chosen.identity.environmentId}<br/>Workflow · {chosen.identity.workflowId}</small>}
                <small>Choose a current workflow. Inline agents belong to the workflow itself. This records your description only.</small>
              </div>}
              {input('owner','Business owner role',prior?.owner ?? entry.p.ownerRole)}
              {input('responsibility','Responsibility',prior?.responsibility)}
              {input('goal','Expected result',prior?.goal)}
            </div>}
          </>}
          {edit==='unlink' && prior && <p>{find(prior)?.name} · {find(prior)?.p.name} · {prior.responsibility} · {prior.goal}</p>}
          <div className="pf-tools">
            <button type="button" onClick={()=>start()}>Cancel</button>
            <button className="button button-primary" type="submit" disabled={edit==='link' && !entry}>
              {edit==='add'?'Save reference':edit==='link'?'Save process link':edit==='forget'?'Confirm removal':'Confirm unlink'}
            </button>
          </div>
        </fieldset>
      </form>}
    </div>
  </Modal>
}
