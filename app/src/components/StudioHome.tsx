import { Building2, Plus, ArrowRight, BookOpen, Boxes, FileText, Compass, Layers, Network } from 'lucide-react'
import { companyLabel, type Directory } from '../domain/companies'
import { useState, type ReactNode } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import { templateLayers } from '../domain/template-layers'
import { collectionFit } from '../domain/collection-fit'
import { CompanyFit, CollectionRequirements } from './LayerReview'
import { ProcessLifecycle, type Stage } from './ProcessLifecycle'
import { useCompanyGoals } from './useCompanyGoals'
import { traceGoals } from '../domain/goal-trace'
import { CompanyCutaway } from './CompanyCutaway'
import './StudioHome.css'

const layers=['Processes','Strategy','People and tools'] as const
export type CompanyLayer=typeof layers[number]

function Building() {
  return <svg className="studio-building" viewBox="0 0 390 232" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round">
    <defs>
      <pattern id="floor" width="40" height="20" patternUnits="userSpaceOnUse">
        <path d="M0 10 20 0 40 10 20 20Z" strokeWidth=".6" opacity=".45"/>
      </pattern>
    </defs>
    <path d="M0 124 212 18 390 107 390 140 206 232 145 232 0 160Z" fill="url(#floor)" stroke="none"/>
    <path d="M48 73v91l142 71 143-71V73M190 132v103" strokeDasharray="3 5" opacity=".65"/>
    {[80,39,0].map((y,i)=><g key={y} transform={'translate(0 '+y+')'}>
      <path d="M48 74v9l142 71 143-71v-9" fill="var(--pbc-surface)"/>
      <path d="M48 74v9l142 71 143-71v-9" fill="currentColor" opacity=".22"/>
      <path d="M190 3 333 74 190 145 48 74Z" fill="var(--pbc-surface)"/>
      <path d="M190 3 333 74 190 145 48 74Z" fill="currentColor" opacity={i===0?.28:.08}/>
      <path d="M190 145v9M77 73l113 56 114-56" opacity=".7"/>
    </g>)}
    <g transform="matrix(1 .5 -1 .5 190 17)" fill="var(--pbc-surface)" strokeWidth="2">
      <path d="M0 0H114V114H0Z M39 0v60H0M39 34h75M68 34v80M68 83H0"/>
      <path d="M4 5h28v20H4zM4 31h28v22H4zM46 5h62v22H46zM75 42h32v32H75z" fill="currentColor" opacity=".45"/>
      <path d="M6 100H51V54H90V19" strokeWidth="3"/>
      {[[6,100],[51,54],[90,19]].map(([x,y])=><circle key={x} cx={x} cy={y} r="5"/>)}
    </g>
    <path d="M50 73 19 57H3M332 113l25-13h25M332 155l25 13h25"/>
    <circle cx="379" cy="100" r="3" fill="currentColor"/><circle cx="379" cy="168" r="3" fill="currentColor"/>
  </svg>
}

export function StudioHome({spatial,setSpatial,layer,stage,structure,workspace,showLayer,phase,simulate,build,directory,origins,records,blueprints,company,library,selection,navigate,tools,guide,go,open,visit,sample,blocked}:{
  spatial:boolean
  setSpatial:(on:boolean)=>void
  layer:CompanyLayer
  stage:Stage
  structure:ReactNode
  workspace:ReactNode
  showLayer:(next:CompanyLayer)=>void
  phase:(next:Stage)=>void
  simulate:(p:ManagedProcess,b:Blueprint)=>ReactNode
  build:(p:ManagedProcess)=>void
  directory: Directory
  origins: BootstrapData['origins']
  records: ManagedProcess[]
  blueprints: Blueprint[]
  company:string
  library:boolean
  selection:string
  navigate:(company:string,library?:boolean,process?:string)=>void
  tools:(intent:'create'|'core'|'attach',focus?:ManagedProcess)=>ReactNode
  guide:ReactNode
  go:(page:'Company model'|'Business Process Catalog'|'Blueprint library'|'Portfolio'|'Insights')=>void
  open:(p:ManagedProcess,tab:'Overview'|'Blueprint'|'Workflows'|'Agents'|'Outcomes',step?:string)=>void
  visit:()=>void
  sample:boolean
  blocked:boolean
}) {
  const [term,search]=useState('')
  const {companies,adoptions}=directory
  const org=companies.find(c=>c.id===company)
  const goals=useCompanyGoals(!library && layer==='Processes' && selection?org?.id:undefined)
  const adopted=(p:ManagedProcess)=>adoptions.find(a=>a.processId===p.id)
  const shared=records.filter(p=>!adopted(p))
  const local=org ? records.filter(p=>adopted(p)?.companyId===org.id) : []
  const matches=(s:string)=>s.toLowerCase().includes(term.trim().toLowerCase())
  const companyName=org && companyLabel(org)
  const stepTitle=library?'Add a blueprint':companyName
  if(sample) return <section className="studio-home"><h1>Northwind</h1><p>Explore the sample organization without changing your companies.</p>
    <button onClick={visit}>Start guided tour</button><button onClick={()=>go('Company model')}>Explore company model</button></section>
  const browse=<button onClick={()=>go('Blueprint library')}><Boxes/>All library designs</button>
  const newWork=<section>
    <h2>Start with a process</h2>
    <div className="studio-paths">
      <div><FileText/><p>Turn your own procedure into an editable process.</p>{guide}</div>
      <div><BookOpen/><p>Find a Dynamics 365 process by business area.</p><button onClick={()=>go('Business Process Catalog')}>Browse catalog <ArrowRight/></button></div>
      <div><Boxes/><p>Adapt a shared design or import a collection.</p><button onClick={()=>navigate('',true)}>Explore blueprints <ArrowRight/></button></div>
    </div>
  </section>
  if (!company && !library) return <div className="studio-home">
    <div className="studio-intro">
      <div>
        <strong><Layers/> Company Composer</strong>
        <h1>{companies.length?'Your companies':'Design your company'}</h1>
        <p>{companies.length?'Open a model to explore its processes, review the work people and agents share, or plan a change.':
          'Connect business goals to the people, agents and workflows that deliver them. Start locally, with or without Dynamics 365.'}</p>
        <div className="pf-actions">{tools('create')}<button onClick={visit}><Compass/>Take a guided tour</button></div>
      </div>
      <Building/>
    </div>
    {companies.length>0 && <section>
      <div className="pf-between"><h2>Open a company</h2>
        {companies.length>4 && <input type="search" aria-label="Find a company" placeholder="Name or entity" value={term} onChange={e=>search(e.target.value)}/>}
        <button className="pf-link" onClick={()=>go('Company model')}>Enterprise view <ArrowRight/></button>
      </div>
      <div className="studio-paths">
        {companies.filter(c=>matches(companyLabel(c)+' '+c.entity)).map(c=>{
          const count=adoptions.filter(a=>a.companyId===c.id).length
          return <button className="studio-company" key={c.id} onClick={()=>navigate(c.id)}>
            <Building2/><span><strong>{companyLabel(c)}</strong><small>{c.entity || 'Local model'} · {count===1?'1 process':count+' processes'}</small></span><ArrowRight/>
          </button>
        })}
      </div>
      {!companies.some(c=>matches(companyLabel(c)+' '+c.entity)) && <p>No companies match your search.</p>}
    </section>}
    {shared.length>0 && <section className="studio-next">
      <Network/><div><strong>Shared and unassigned processes</strong>
      <span>{shared.length===1?shared[0].name:shared.length+' designs available to tailor for a company'}</span></div>
      <button onClick={()=>navigate('',true)}>Review shared work <ArrowRight/></button>
    </section>}
    {newWork}
  </div>

  const crumb=<div className="pf-actions">
    <button className="pf-link" onClick={()=>navigate('')}>Home</button>
    {org && library && <button className="pf-link" onClick={()=>navigate(company)}>{companyName}</button>}
  </div>
  if (company && !org) return <div>{crumb}<p role="status">Choose an available company to continue.</p></div>
  const pool=library?shared:local
  const current=pool.find(p=>p.id===selection)
  const design=current && blueprints.find(b=>b.id===current.blueprintId)
  const trace=org && current && traceGoals(org,goals.model,[{p:current,b:design,companyId:org.id}]).get(current.id)
  const requirements=current && design ? templateLayers([{ name:current.name, blueprint:design, collection:origins?.[design.id]?.collection }]) : undefined
  const bundle=requirements?.groups[0]
  const fit=org && design && bundle ? collectionFit(company,design,directory,records,blueprints,origins) : undefined
  const existing=current && org && adoptions.find(a=>a.companyId===company && a.sourceId===current.id)
  const groups=[...new Set(pool.map(p=>p.businessArea))].sort()
  const visible=pool.filter(p=>matches(p.name+' '+p.businessArea+' '+p.ownerRole))
  const select=(id:string)=>navigate(company,library,id)
  const cutaway=spatial && !library && !!pool.length
  return <div className="studio-home">
    <section>{crumb}
      <div className="pf-between"><h1>{stepTitle}</h1>
        <div className="pf-actions">{library ? <>{guide}<button onClick={()=>go('Business Process Catalog')}>Browse catalog</button>{browse}</> : <>
          {structure}
          {tools('core')}
          <button className="pf-primary" onClick={()=>navigate(company,true)}><Plus/>Add from library</button>
        </>}</div>
      </div>
      {library ? <label className="studio-destination">Destination company
        <select value={company} onChange={e=>navigate(e.target.value,true,selection)}>
          <option value="">Choose a company</option>
          {companies.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}{c.entity && ' · '+c.entity}</option>)}
        </select>
      </label>:<p>{org?.entity ? 'Legal entity · '+org.entity : 'Local model'} · {groups.length} {groups.length===1?'business area':'business areas'} · {local.length} {local.length===1?'process':'processes'}</p>}
    </section>
    {!library && <div className="studio-switch" role="group" aria-label="Company model views">
      {layers.map(item=><button key={item} aria-pressed={item===layer} onClick={()=>showLayer(item)}>{item==='Strategy'?'Strategy and OKRs':item}</button>)}
      <button onClick={()=>go('Company model')}>Full model <ArrowRight/></button>
    </div>}
    {!library && layer!=='Processes' ? workspace : <div className="studio-split" data-cutaway={cutaway}>
      <section aria-label="Model explorer">
        <h2>{library?'Shared processes':'Business processes'}</h2>
        {pool.length>0 && <input type="search" aria-label="Find a process in this model" placeholder="Search by name or owner" value={term} onChange={e=>search(e.target.value)}/>}
        {!library && pool.length>0 && <div className="studio-switch" role="group" aria-label="Process view">
          <button aria-pressed={!spatial} onClick={()=>setSpatial(false)}>Hierarchy</button>
          <button aria-pressed={spatial} onClick={()=>setSpatial(true)}>3D Explorer</button>
        </div>}
        {cutaway ? visible.length>0 && <CompanyCutaway local={local} designs={blueprints} areas={groups} visible={visible} selected={current?.id} select={select}/> : groups.map(area=>{
          const group=visible.filter(p=>p.businessArea===area)
          return group.length>0 && <details key={area} open={!!term || groups.length<5 || area===current?.businessArea}>
            <summary>{area} · {group.length}</summary>
            {group.map(p=>{
              const collection=origins?.[p.blueprintId]?.collection
              return <button key={p.id} aria-pressed={current?.id===p.id} onClick={()=>select(p.id)}>
                <span>{p.name}<small>{p.ownerRole}{collection?' · '+collection.name+' · v'+collection.revision:library?' · Process only':''}</small></span>
              </button>
            })}
          </details>
        })}
        {!visible.length && <p>{pool.length?'No matching processes.':'No processes yet.'}</p>}
      </section>
      <section aria-label="Selected design">
        {current && design ? <>
          <strong>{current.businessArea} · Blueprint v{design.version}</strong>
          <h2>{current.name}</h2>
          <p>{current.outcome.description}</p>
          {goals.failed && <p role="status">Company targets unavailable. <button onClick={goals.retry}>Retry</button></p>}
          {trace?.outdated && <p role="status">Check company goals for this revision.</p>}
          {trace && trace.paths.length>0 && <details className="studio-targets" key={current.id}>
            <summary>Company targets · {trace.paths.length}</summary>
            {trace.paths.map(({objective,result,capabilities})=><div key={result.id}>
              <strong>{objective.name} · {objective.owner}</strong>
              <p>{capabilities.map(c=>c.name).join(', ')} · {result.metric} · {result.baseline} → {result.target} · {result.period}</p>
            </div>)}
            <button onClick={()=>showLayer('Strategy')}>View company strategy <ArrowRight/></button>
          </details>}
          {requirements && <details key={design.id} className="studio-requirements">
            <summary>{bundle?'Required designs · '+bundle.collection.name+' · v'+bundle.collection.revision:'Roles and review steps'}</summary>
            <p>Roles · {requirements.designs[0].roles.join(', ') || 'No roles specified'}</p>
            <p>Approvals · {requirements.designs[0].reviews.join(', ') || 'No approvals specified'}</p>
            {bundle ? <>
              <CollectionRequirements {...bundle}/>
              <CompanyFit fit={fit}/>
              <p>These are design references. Confirm connections and permissions separately before deployment.</p>
            </> : !requirements.problems.length && <p>No collection attached. Review the steps for required tools and data access.</p>}
          </details>}
          {requirements?.problems.map(problem=><p role="alert" key={problem}>{problem}</p>)}
          {library ? <div className="studio-review">
            {existing ? <><p>Already in {companyName}. Your local version is separate.</p>
              <button onClick={()=>navigate(company,false,existing.processId)}>Open company version <ArrowRight/></button></> :
              org && requirements?.problems.length ? <p>Check the shared design before adding it to {companyName}.</p> :
              org ? <><p>Review the owner, target and local exceptions for {companyName}. Workflow links and approvals stay behind.</p>
              {tools('attach',current)}</> : <><p>Choose a destination above or create a company before adding this process.</p>{tools('create')}</>}
            <button onClick={()=>open(current,'Overview')}>View shared process</button>
          </div> : <ProcessLifecycle key={current.id} stage={stage} change={phase} process={current} design={design}
            company={company} blocked={blocked} open={open} build={()=>build(current)}
            simulate={stage==='Simulate' && simulate(current,design)}/>}
          <dl>
            <dt>Business owner</dt><dd>{current.ownerRole}</dd>
            <dt>Success measure</dt><dd>{current.outcome.metric}</dd>
            <dt>Agent steps</dt><dd>{design.nodes.some(n=>n.kind==='agent') ? design.nodes.filter(n=>n.kind==='agent').map(n=>
              <button key={n.id} className="pf-link" onClick={()=>open(current,'Blueprint',n.id)}>{n.label} <ArrowRight/></button>
            ) : 'None specified'}</dd>
            <dt>Workflow links</dt><dd>{current.workflows.length ? current.workflows.length+' recorded · Deployment unverified' : 'No linked workflows'}</dd>
          </dl>

          <details><summary>Review {design.nodes.length} blueprint steps</summary>
            <ol>{design.nodes.map(n=><li key={n.id}><button className="pf-link" onClick={()=>open(current,'Blueprint',n.id)}>{n.label} <ArrowRight/></button></li>)}</ol>
          </details>
        </> : selection ? <p role="status">This design is unavailable. Choose another process or refresh.</p> : <>
          {!cutaway && <Building/>}
          <h2>{library ? 'Choose a shared blueprint' : pool.length?'Explore your company':'Add your first process'}</h2>
          <p>{library?'Review the design before creating an independent company draft. Find starter collections and import files in All library designs.':
            pool.length?'Select a process to see its owner, how success is measured and where agents participate.':'Start with an existing blueprint. You can tailor responsibilities and goals before building a workflow.'}</p>
          {!library && <button onClick={()=>navigate(company,true)}>Browse shared processes <ArrowRight/></button>}
          {library && !pool.length && <button onClick={()=>go('Blueprint library')}>Find starter designs</button>}
        </>}
      </section>
    </div>}
  </div>
}
