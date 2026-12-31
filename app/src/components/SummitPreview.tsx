import {summitTour} from '../domain/summit-tour'
import {snapshot} from '../domain/summit-scenario'
import {useEffect,useRef,useState} from 'react'
import {ChevronRight,Layers,Building2} from 'lucide-react'
import {ModelAdoption,type Destination} from './ModelAdoption'
import SummitRehearsal,{type CaseSession} from './SummitRehearsal'
import {checkVariant,encodeExample,type CompanyExample,type Variant} from '../domain/company-example'
import {canonicalJson,portableHash} from '../domain/process-packs'
import {downloadText} from '../ui/workbench'
import './SummitPreview.css'

const description={
  uses:'Uses',requires:'Requires',optional:'Optional',approves:'Decides',guards:'Guards',measures:'Measures',
}
type Props={destination:Destination;example:CompanyExample & {fileHash?:string;tour?:boolean;session?:CaseSession};remember:(value:CaseSession)=>void;customize:(values:Variant,firstArea?:string)=>void;pick:(id:string)=>void;back:()=>void;busy:boolean;status:string;review:(file:File,context:string)=>void}

export default function SummitPreview({destination,example,remember,customize,pick,back,busy,status,review}:Props){
  const {source,selected,values,defaults}=example
  const [target,pickTarget]=useState(destination.active??'')
  const [notice,tell]=useState('')
  const [dirty,edit]=useState(false)
  const [reset,restart]=useState(0)
  const [saving,save]=useState(false)
  const modified=canonicalJson(values)!==canonicalJson(defaults)
  const {company,...monthly}=values
  const data={...example.data,monthly:{...example.data.monthly,...monthly}}
  const momentState=example.session?.path.at(-1)??'hold'
  const count=snapshot(data,momentState).received
  const collection=canonicalJson(example.original.collection)
  async function exportFile(){
    save(true)
    try{
      const text=await encodeExample(example.original,modified?values:null,selected,example.firstArea)
      const hash=await portableHash(text)
      downloadText('summit-pumps.blueprint.json',text)
      tell('Download requested · SHA-256 '+hash.slice(7))
    }catch{tell('Could not verify the file. Check your example settings.')}
    finally{save(false)}
  }
  const [search,find]=useState('')
  const moment=useRef<HTMLHeadingElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{if(!example.tour)heading.current?.focus()},[selected,example.tour])
  const close=<button type="button" disabled={busy||saving} onClick={back}>← Back to library</button>
  const {model}=source
  const {relations,routes}=model
  const objects=model.objects.map(o=>o.id==='summit'?{...o,name:company}:o)
  const get=(key:string)=>objects.find(o=>o.id===key)!
  const code=(key:string)=>routes.find(r=>r.object===key)?.code
  const item=get(selected)
  const path=[item]
  while(path[0].parent)path.unshift(get(path[0].parent!))
  const children=objects.filter(o=>o.parent===selected)
  const links=relations.filter(r=>r.from===selected||r.to===selected)
  const asset=source.sources[0].collection.assets
  const steps=source.sources[0].pack.blueprints[0].nodes
  const detail=steps.find(n=>n.id===selected)
  const slot=Object.entries(model.collections[0].slots).find(([,key])=>key===selected)?.[0]
  const visible=search.trim()?objects.filter(o=>(o.name+' '+(code(o.id)??'')).toLowerCase().includes(search.trim().toLowerCase())):objects.filter(o=>o.kind==='area')
  const areaOf=(key:string)=>{
    let current=get(key)
    while(current.parent&&current.kind!=='area')current=get(current.parent)
    return current.kind==='area'?current:undefined
  }
  const bridges=relations.filter(r=>{
    const a=areaOf(r.from),b=areaOf(r.to)
    return a&&b&&a.id!==b.id
  })
  const areas=objects.filter(o=>o.kind==='area')
  const ordered=areas.slice().sort((a,b)=>Number(b.id===example.firstArea)-Number(a.id===example.firstArea))
  const navigate=(key:string)=>{find('');pick(key)}
  const context=company+' · Model v'+model.revision+' · '+(code(selected)??selected)+' · '+item.name
  return <article className="summit-preview" aria-label="Summit Pumps model">
    {close}
    <p>Company model · Revision {model.revision} · Illustrative data · {model.evidence.asOf}</p>
    <h2>{company}</h2>
    {(modified||example.firstArea) && <p>Customized Summit Pumps example · Review the assumptions before sharing.</p>}
    <p>{momentState==='hold'?'Ten pumps billed. Eight recorded. Who can resolve the hold?':
      data.billed+' pumps billed. '+count+' recorded. Payment remains on hold.'}</p>
    <SummitRehearsal spatial={summitTour(example)} session={example.session} remember={remember} title={moment} tour={example.tour} data={data} name={id=>get(id).name} select={id=>{
      navigate(id)
      if(id===selected)heading.current?.focus()
    }}/>
    <details className="summit-custom">
      <summary>Customize and download this company example</summary>
      <p>This preview lasts until you leave. Use a fictional name. The file includes the model, collection, rehearsal, selected object, map preference and applied assumptions. Decisions and workspace data stay out.</p>
      <form key={reset} onSubmit={e=>{
        e.preventDefault()
        const form=new FormData(e.currentTarget)
        try{
          customize(checkVariant({company:String(form.get('company')).trim(),current:Number(form.get('current')),
            earlierCheck:Number(form.get('earlierCheck')),manual:Number(form.get('manual')),assisted:Number(form.get('assisted'))}),String(form.get('area')||'')||undefined)
          edit(false)
          restart(reset+1)
          tell('Applied to this preview. Download to keep a copy.')
        }catch{tell('Use a fictional name with letters, spaces or numbers and whole numbers from 1 to 100,000.')}
      }} onChange={()=>{edit(true);tell('Apply your edits before downloading.')}}>
        <label>Example company<input name="company" required maxLength={80} defaultValue={company}/></label>
        {([['current','Current exceptions'],['earlierCheck','Exceptions with earlier checks'],
          ['manual','Manual review capacity'],['assisted','Assisted review capacity']] as const).map(([key,label])=>
          <label key={key}>{label} per month<input name={key} type="number" required min="1" max="100000" defaultValue={monthly[key]}/></label>)}
        <label>First area on the map<select name="area" defaultValue={example.firstArea??''}>
          <option value="">Original order</option>
          {areas.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
        </select></label>
        <button disabled={saving||busy}>Apply to preview</button>
      </form>
      <div className="summit-trail">
        <button disabled={saving||busy||dirty} onClick={()=>void exportFile()}>Download company example</button>
        <button disabled={saving||busy} onClick={()=>{customize(defaults);edit(false);restart(reset+1);tell('Original assumptions restored.')}}>Restore Summit Pumps</button>
      </div>
      <p role="status">{notice}</p>
      {example.fileHash && <p>Opened file · {example.fileHash} · Compare with the sender’s digest. The sender is unverified.</p>}
      <p>Original design by {model.author} · CC BY 4.0 · Model revision {model.revision}</p>
    </details>
    <details className="summit-custom">
      <summary>2D company map</summary>
      <div className="summit-map">
        {ordered.map(area=>{
          const entries=objects.filter(o=>areaOf(o.id)?.id===area.id&&['room','process','outcome'].includes(o.kind))
          return <section key={area.id} aria-label={area.name+' area'}>
            <h3>{area.name}</h3>
            {entries.map(o=><button key={o.id} aria-label={'Explore '+o.name}
              aria-current={path.some(p=>p.id===o.id)?'location':undefined}
              onClick={()=>navigate(o.id)}>{o.name}</button>)}
          </section>
        })}
      </div>
      <h3>Across business areas</h3>
      {bridges.map(r=><p key={r.from+r.type+r.to} className="summit-bridge">
        <button onClick={()=>navigate(r.from)}>{areaOf(r.from)?.name} · {get(r.from).name}</button>
        <span>{description[r.type].toLowerCase()}</span>
        <button onClick={()=>navigate(r.to)}>{areaOf(r.to)?.name} · {get(r.to).name}</button>
      </p>)}
    </details>
    <ModelAdoption key={canonicalJson(values)+selected+(example.firstArea??'')} {...destination} target={target} pick={pickTarget} example={example} disabled={busy||dirty||saving}/>
    <div className="summit-panels">
      <section aria-label="Browse company">
        <label>Find a role, step or code<input type="search" value={search} placeholder="Try AG-104" onChange={e=>find(e.target.value)}/></label>
        {!search && <button aria-pressed={selected==='summit'} onClick={()=>navigate('summit')}><Building2 size={16}/>Whole company</button>}
        {visible.map(o=><button key={o.id} aria-pressed={selected===o.id} onClick={()=>navigate(o.id)}><Layers size={16}/>{o.name} {code(o.id)}</button>)}
        {!visible.length && <p role="status">No matching objects.</p>}
      </section>
      <section aria-label="Selected model object">
        <div className="summit-trail">{path.slice(0,-1).map(o=><button key={o.id} onClick={()=>navigate(o.id)}>{o.name}<ChevronRight size={14}/></button>)}</div>
        <h3 tabIndex={-1} ref={heading}>{item.name} {code(selected)}</h3>
        {selected==='summit' && <p>Receiving checks the delivery. Finance investigates discrepancies. Leadership tracks review time.</p>}
        {selected==='finance' && <p>Accounts payable holds the invoice until a person checks the evidence.</p>}
        {selected==='discrepancy-analyst' && <p>{asset.agent.instructions} The agent cannot authorize payment.</p>}
        {slot && selected!=='summit' && selected!=='discrepancy-analyst' && <p>{asset[slot as keyof typeof asset].purpose}</p>}
        {detail && <p>{detail.description}</p>}
        {selected!=='summit' && children.map(o=><button key={o.id} onClick={()=>navigate(o.id)}>{o.name} {code(o.id)}</button>)}
        {links.filter(r=>r.to!=='summit').map(r=>{
          const reverse=r.to===selected
          const key=reverse?r.from:r.to
          const verb=reverse?({uses:'Used by',requires:'Required by',optional:'Optional for',approves:'Decision by',guards:'Control',measures:'Outcome'})[r.type]:
            description[r.type]
          return <button className="summit-link" key={JSON.stringify(r)} onClick={()=>navigate(key)}><span>{verb}</span> {get(key).name}<ChevronRight size={16}/></button>
        })}
        <div className="summit-trail">
          {example.session?.open && <button onClick={()=>moment.current?.focus()}>Return to walkthrough</button>}
          {selected!=='resolve' && <button onClick={()=>navigate('resolve')}>Follow the invoice hold</button>}
          {selected!=='invoice-approval' && <button onClick={()=>navigate('invoice-approval')}>Who decides?</button>}
        </div>
        <p>{asset.workflow.policy}</p>
        <button className="pf-primary" disabled={busy||saving||dirty} onClick={()=>review(new File([collection],'invoice-collection-r2.json'),context)}>Review invoice collection</button>
        {status && <p role="status">{status}</p>}
      </section>
    </div>
    <details><summary>What’s included and what needs setup</summary>
      <p>One invoice process with seven linked designs. Bring your own {asset.company.inputs.join(', ')}.
        A Finance connection is optional. Assign local owners and review permissions before use.</p>
      <p>Review invoice collection copies just the invoice design. Use Add to a company to include the model.</p>
      <p>{model.author} · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> ·
        Model v1 · Process pack v1 · Collection revision {source.sources[0].collection.revision}</p>
      <p>Model digest · {source.digest}</p>
      <p>Collection digest · {source.sources[0].hash}</p>
    </details>
  </article>
}
