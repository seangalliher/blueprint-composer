import {useEffect,useRef,useState} from 'react'
import {ChevronRight,Layers,Building2} from 'lucide-react'
import SummitRehearsal from './SummitRehearsal'
import scenario from '../../../samples/company-models/summit-scenario.json?raw'
import {readScenario,type Example} from '../domain/summit-scenario'
import manifest from '../../../samples/company-models/summit-pumps.json?raw'
import collection from '../../../samples/company-models/invoice-collection-r2.json?raw'
import {modelInputs,openManifest,type OpenModel} from '../domain/company-manifest'
import './SummitPreview.css'

const description={
  uses:'Uses',requires:'Requires',optional:'Optional',approves:'Decides',guards:'Guards',measures:'Measures',
}
type Props={selected:string;pick:(id:string)=>void;back:()=>void;busy:boolean;status:string;review:(file:File,context:string)=>void}

export default function SummitPreview({selected,pick,back,busy,status,review}:Props){
  const [example,set]=useState<{source:OpenModel;data:Example}>()
  const [error,fail]=useState(false)
  const [search,find]=useState('')
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    let live=true
    void openManifest(manifest,modelInputs(collection)).then(m=>{if(live)set({source:m,data:readScenario(m,scenario)})}).catch(()=>{if(live)fail(true)})
    return ()=>{live=false}
  },[])
  useEffect(()=>{heading.current?.focus()},[selected,example])
  const close=<button type="button" disabled={busy} onClick={back}>← Back to library</button>
  if(!example)return <article>{close}<p role="status">{error?'Could not validate the company example.':'Checking the model…'}</p></article>
  const {source,data}=example
  const {model}=source
  const {objects,relations,routes}=model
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
  const navigate=(key:string)=>{find('');pick(key)}
  const context='Summit Pumps · Model v'+model.revision+' · '+(code(selected)??selected)+' · '+item.name
  return <article className="summit-preview" aria-label="Summit Pumps model">
    {close}
    <p>Company model · Revision {model.revision} · Illustrative data · {model.evidence.asOf}</p>
    <h2>Summit Pumps</h2>
    <p>Ten pumps billed. Eight recorded. Who can resolve the hold?</p>
    <SummitRehearsal data={data} name={id=>get(id).name} select={id=>{
      navigate(id)
      if(id===selected)heading.current?.focus()
    }}/>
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
          {selected!=='resolve' && <button onClick={()=>navigate('resolve')}>Follow the invoice hold</button>}
          {selected!=='invoice-approval' && <button onClick={()=>navigate('invoice-approval')}>Who decides?</button>}
        </div>
        <p>{asset.workflow.policy}</p>
        <button className="pf-primary" disabled={busy} onClick={()=>review(new File([collection],'invoice-collection-r2.json'),context)}>Review invoice collection</button>
        {status && <p role="status">{status}</p>}
      </section>
    </div>
    <details><summary>What’s included and what needs setup</summary>
      <p>One invoice process with seven linked designs. Bring your own {asset.company.inputs.join(', ')}.
        A Finance connection is optional. Assign local owners and review permissions before use.</p>
      <p>Only the invoice collection moves into review. The company stays in this preview.</p>
      <p>{model.author} · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> ·
        Model v1 · Process pack v1 · Collection revision {source.sources[0].collection.revision}</p>
      <p>Model digest · {source.digest}</p>
      <p>Collection digest · {source.sources[0].hash}</p>
    </details>
  </article>
}
