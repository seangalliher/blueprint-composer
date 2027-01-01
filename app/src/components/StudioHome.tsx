import { Settings, ChartNoAxesCombined, PanelLeftClose, PanelLeftOpen, House, Search, History, ListTree, Workflow, Target, Users, Box, RefreshCw, ChevronRight, Building2, Plus, ArrowRight, BookOpen, Boxes, FileText, Compass, Layers, Network } from 'lucide-react'
import { EnterpriseCanvas } from './EnterpriseCanvas'
import { EnterpriseBranch } from './EnterpriseBranch'
import { HomeScope, type ScopeProps } from './HomeScope'
import { scopeMembers } from '../domain/home-scope'
import { EnterpriseReports } from './EnterpriseReports'
import { companyLabel, type Directory } from '../domain/companies'
import { financePaths } from '../domain/company-design'
import { FinancePreview } from './FinancePreview'
import { FinanceModel, type FinanceFocus } from './FinanceModel'
import { CompanyProcessMap } from './CompanyProcessMap'
import { CompanyInvoiceCheck } from './CompanyInvoiceCheck'
import { InvoiceLibraryEntry, InvoiceScope } from './InvoiceLibraryEntry'
import { CompanyGallery } from './CompanyGallery'
import type { Starter } from '../domain/industry-starters'
import { CompanyDesign } from './CompanyDesign'
import type { CompanyView } from '../domain/company-design'
import { requestJson } from '../ui/workbench'
import { useEffect, useRef, useState, type RefObject, type ReactNode } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import { templateLayers } from '../domain/template-layers'
import { collectionFit } from '../domain/collection-fit'
import { CompanyFit, CollectionRequirements } from './LayerReview'
import { ProcessStages, ProcessLifecycle, type Stage } from './ProcessLifecycle'
import { useCompanyGoals } from './useCompanyGoals'
import { traceGoals } from '../domain/goal-trace'
import { companyIndex } from '../ui/company-index'
import { ModelBranch } from './ModelBranch'
import {findItem,type ModelItem} from '../ui/model-item'
import { types } from '../ui/room-layer'
import { matchingObjects } from '../domain/object-tree'
import { ObjectInspector, RoomContents, XRay, type DirectoryChoice } from './CompanyDirectory'
import { roomLayer } from '../ui/room-layer'
import { roomObjects } from '../domain/object-tree'
import type { Strategy } from '../domain/strategy'
import { useExistingAssets } from '../ui/use-existing-assets'
import { useProcessHandoffs } from '../ui/use-process-handoffs'
import { useHandoffTrace,type TraceReturn } from './HandoffTrace'
import { ProcessHandoffs } from './ProcessHandoffs'
import { CompanyCutaway } from './CompanyCutaway'
import './StudioHome.css'
import './CompanyDesk.css'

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

export function StudioHome({panel,outcomes,previewIndustry,scope:homeScope,groups:homeGroups,chooseScope,recent,forget,recentError,angles,traceReturn,choice,setChoice,plans,refresh,spatial,setSpatial,layer,stage,structure,workspace,showLayer,phase,simulate,diagram,build,directory,origins,records,blueprints,company,library,selection,navigate,tools,guide,go,open:visitDesign,visit,sample,blocked}:ScopeProps & {
  panel?:ReactNode
  outcomes:(p:ManagedProcess,b:Blueprint)=>ReactNode
  recent?:{company:string;process:string;blueprint:string}
  previewIndustry:(key:Starter)=>void
  forget:()=>void
  recentError:boolean
  angles:RefObject<Map<string,number>>
  traceReturn?:TraceReturn
  choice?:DirectoryChoice
  setChoice:(value:DirectoryChoice|undefined)=>void
  plans:Strategy[]
  refresh:()=>void
  spatial:boolean
  setSpatial:(on:boolean)=>void
  layer:CompanyLayer
  stage:Stage
  structure:ReactNode
  workspace:(goals:ReturnType<typeof useCompanyGoals>)=>ReactNode
  showLayer:(next:CompanyLayer)=>void
  phase:(next:Stage)=>void
  simulate:(p:ManagedProcess,b:Blueprint)=>ReactNode
  diagram:(p:ManagedProcess,b:Blueprint)=>ReactNode
  build:(p:ManagedProcess)=>void
  directory: Directory
  origins: BootstrapData['origins']
  records: ManagedProcess[]
  blueprints: Blueprint[]
  company:string
  library:boolean
  selection:string
  navigate:(company:string,library?:boolean,process?:string,fromTree?:boolean)=>void
  tools:(intent:'create'|'core'|'attach',focus?:ManagedProcess)=>ReactNode
  guide:ReactNode
  go:(page:'Company model'|'Business Process Catalog'|'Blueprint library'|'Portfolio'|'Insights'|'Settings')=>void
  open:(p:ManagedProcess,tab:'Overview'|'Blueprint'|'Workflows'|'Agents'|'Outcomes',step?:string,point?:TraceReturn)=>void
  visit:()=>void
  sample:boolean
  blocked:boolean
}) {
  const [result,inspectResult]=useState<string>()
  const [term,search]=useState('')
  const [reveal,revealItem]=useState(0)
  const inspectorRef=useRef<HTMLElement>(null)
  const [collapsed,collapse]=useState(false)
  const [shelf,browseShelf]=useState(false)
  const [filter,filterShelf]=useState('')
  const searchBox=useRef<HTMLInputElement>(null)
  const shelfBox=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(!company || sample)return
    function find(event:KeyboardEvent){
      if(!(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=='k' || event.altKey ||
        document.querySelector('dialog[open],[aria-modal=true]'))return
      event.preventDefault()
      collapse(false)
      requestAnimationFrame(()=>{const box=shelf && !library?shelfBox.current:searchBox.current;box?.focus();box?.select()})
    }
    window.addEventListener('keydown',find)
    return ()=>window.removeEventListener('keydown',find)
  },[company,library,sample,shelf])
  const [showMap,mapView]=useState(false)
  const [workflow,showWorkflow]=useState<boolean>()
  const {companies,adoptions}=directory
  const org=companies.find(c=>c.id===company)
  const [setup,setSetup]=useState<FinanceFocus>()
  const [buildRefresh,reloadBuild]=useState(0)
  const [seePlan,reviewPlan]=useState(false)
  const [saved,setSaved]=useState<{id:string; view?:CompanyView; revision?:CompanyView['history'][number]; failed?:boolean}>()
  const target=sample ? undefined : org?.id
  useEffect(()=>{
    if(!target || setup) return
    let live=true
    requestJson<CompanyView>('/api/company-design/'+target).then(data=>{
      if(live) setSaved({id:target,view:data,revision:data.history[0]})
    }).catch(()=>{if(live) setSaved({id:target,failed:true})})
    return ()=>{live=false}
  },[target,setup,directory,buildRefresh])
  const plan=saved?.id===company ? saved : undefined
  const foundation=plan?.revision?.draft
  const planned=foundation?.financeAreas ?? []
  const goals=useCompanyGoals(target)
  const adopted=(p:ManagedProcess)=>adoptions.find(a=>a.processId===p.id)
  const shared=records.filter(p=>!adopted(p))
  const local=org ? records.filter(p=>adopted(p)?.companyId===org.id) : []
  const handoffs=useProcessHandoffs(sample || library?undefined:org,local,blueprints)
  const rehearsal=useHandoffTrace(handoffs.links,!library && layer==='Processes' && !term &&
    (choice?.company!==company || choice.lens==='All') && !blocked?selection:'',local,id=>navigate(company,false,id),
    company,handoffs.active?.revision,traceReturn)
  const open:typeof visitDesign=(p,tab,step)=>{
    if(!library && org && tab==='Outcomes'){inspectResult(p.id);return}
    visitDesign(p,tab,step,rehearsal.bookmark())
  }
  const assets=useExistingAssets(sample || !org || library)
  const mode:DirectoryChoice=choice?.company===company ? choice : {company,item:'company',byType:false,lens:'All'}
  const update=(patch:Partial<DirectoryChoice>)=>{
    if(patch.item){inspectResult(undefined);revealItem(n=>n+1)}
    setChoice({...mode,...patch})
  }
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
      <div><Boxes/><p>Choose a company blueprint or adapt a shared process.</p><button onClick={()=>navigate('',true)}>Explore blueprints <ArrowRight/></button></div>
    </div>
  </section>
  if (!company && !library) {
    const scope=homeScope, groups=homeGroups
    const query=term.trim().toLowerCase()
    const words=query.split(/\s+/)
    const includes=(text:string)=>words.every(w=>text.toLowerCase().includes(w))
    const included=scopeMembers(scope,companies,groups)
    const entries=included.map(c=>{
      const title=companyLabel(c)
      const identity=title+' '+(c.entity??'')
      const processes=records.filter(p=>adopted(p)?.companyId===c.id)
      const hits=query?processes.filter(p=>includes([identity,p.businessArea,p.name,p.ownerRole].join(' '))):[]
      return {c,title,processes,hits,match:includes(identity)}
    })
    const last=entries.find(row=>row.c.id===recent?.company)
    const process=last?.processes.find(p=>p.id===recent?.process && p.blueprintId===recent.blueprint && adopted(p)?.blueprintId===recent.blueprint)
    const design=process && blueprints.find(b=>b.id===process.blueprintId)
    const found=entries.filter(e=>e.match || e.hits.length)
    const actions=<div className="pf-actions">{tools('create')}<button onClick={visit}><Compass/>Take a guided tour</button></div>
    return <div className="studio-home">
    {companies.length>0 ? <header className="home-welcome">
      <h1>Your companies</h1>
      {actions}
    </header> :
    <CompanyGallery home preview={previewIndustry} created={company=>{refresh();navigate(company.id)}} disabled={blocked} blank={tools('create')}/>}
    {companies.length>0 && <section className="home-finder">
      <HomeScope scope={scope} groups={groups} companies={companies} chooseScope={(key,next)=>{search('');chooseScope(key,next)}}/>
      <label><Search/><input type="search" aria-label="Find a company or process" placeholder="Search companies, processes, areas or owners" value={term} onChange={e=>search(e.target.value)}/></label>
      {!query && last && process && <div className="home-recent">
        <History/>
        <div><small>Last viewed · {last.title} / {process.businessArea}</small>
          <strong>{process.name}</strong>
          <span>{process.ownerRole}{design && ' · Blueprint v'+design.version}</span>
        </div>
        <div className="pf-actions">
          <button className="pf-link" onClick={forget}>Forget</button>
          <button onClick={()=>navigate(last.c.id,false,process.id)}>View in model</button>
          {design && <button className="pf-primary" onClick={()=>open(process,'Blueprint')}>Resume blueprint <ArrowRight/></button>}
        </div>
      </div>}
      {!query && included.length>0 && <EnterpriseReports key={scope} scope={scope} count={included.length} directory={directory} records={records} navigate={navigate}/>}
      {recentError && <p role="status">Could not update the saved shortcut. Your design is unchanged.</p>}
      <div className="pf-between"><h2>{query?'Search results':'Open a company'}</h2>
        <button className="pf-link" onClick={()=>go('Company model')}>Enterprise view <ArrowRight/></button>
      </div>
      <div className="studio-paths">
        {found.map(({c,title,processes,hits})=><section className="home-entry" key={c.id} aria-label={title}>
          <button className="studio-company" onClick={()=>navigate(c.id)}>
            <Building2/><span><strong>{title}</strong><small>{c.entity || 'Local model'} · {processes.length===1?'1 process':processes.length+' processes'}</small></span><ArrowRight/>
          </button>
          {hits.map(p=><button className="home-hit" key={p.id} onClick={()=>navigate(c.id,false,p.id)}>
            <span><small>{p.businessArea} · {p.ownerRole}</small>{p.name}</span><ChevronRight/>
          </button>)}
        </section>)}
      </div>
      {query && <p role="status">{found.length?found.length+' '+(found.length===1?'company':'companies')+' found':'No matching companies or processes.'} <button className="pf-link" onClick={()=>search('')}>Clear search</button></p>}
    </section>}
    {!query && scope==='enterprise' && shared.length>0 && <section className="studio-next">
      <Network/><div><strong>Shared and unassigned processes</strong>
      <span>{shared.length===1?shared[0].name:shared.length+' designs available to tailor for a company'}</span></div>
      <button onClick={()=>navigate('',true)}>Review shared work <ArrowRight/></button>
    </section>}
    {!query && (companies.length ? newWork : <div className="home-links">
      <button onClick={visit}><Compass/>Take a guided tour</button>
      <button onClick={()=>navigate('',true)}><Boxes/>Explore blueprints</button>
      <button onClick={()=>go('Business Process Catalog')}><BookOpen/>Browse catalog</button>
      {guide}
    </div>)}
  </div>
  }

  const crumb=<div className="pf-actions">
    {!org && <button className="pf-link" onClick={()=>navigate('')}>Home</button>}
    {org && library && <button className="pf-link" onClick={()=>navigate(company)}>Back to {companyName}</button>}
  </div>
  if (company && !org) return <div>{crumb}<p role="status">Choose an available company to continue.</p></div>
  const pool=library?shared:local
  // The process route supplies the selection for direct links and stage changes.
  const activeKey=selection?'process:'+selection:mode.item
  const current=pool.find(p=>'process:'+p.id===activeKey)
  const design=current && blueprints.find(b=>b.id===current.blueprintId)
  const trace=org && current && traceGoals(org,goals.model,[{p:current,b:design,companyId:org.id}]).get(current.id)
  const requirements=current && design ? templateLayers([{ name:current.name, blueprint:design, collection:origins?.[design.id]?.collection }]) : undefined
  const bundle=requirements?.groups[0]
  const fit=org && design && bundle ? collectionFit(company,design,directory,records,blueprints,origins) : undefined
  const existing=current && org && adoptions.find(a=>a.companyId===company && a.sourceId===current.id)
  const groups=[...new Set((org?local:pool).map(p=>p.businessArea))].sort()
  const areas=[...new Set<string>([...financePaths.filter(path=>planned.includes(path)),...groups])]
  const inspectSettings=(path:string)=>{
    if(path==='Order to cash'){overview();reviewPlan(true)}
    else setSetup(path==='Record to report'?'ledger':{key:'payables'})
  }
  const index=companyIndex(org,local,blueprints,plans,origins,assets.items)
  const allObjects=[...index.objects.values()]
  const object=mode.byType && activeKey.startsWith('object:')?index.objects.get(activeKey.slice(7)):undefined
  const matchesProcess=(p:ManagedProcess)=>matches(p.name+' '+p.businessArea+' '+p.ownerRole)
  const objects=library?allObjects:allObjects.filter(o=>matches(o.title+' '+o.kind) || o.uses.some(u=>matchesProcess(u.entry.p)))
  const searchHits=new Set(objects.flatMap(o=>o.uses.map(u=>u.entry.p.id)))
  const visible=pool.filter(p=>matchesProcess(p) || searchHits.has(p.id))
  const related=roomObjects(allObjects,mode.lens,object)
  const overlay=roomLayer(mode.lens,object)
  const counts=new Map(Array.from(related,([id,items])=>[id,items.length]))
  const chooseObject=(id:string)=>{reviewPlan(false);update({byType:true,item:'object:'+id,lens:'All'});navigate(company)}
  const select=(id:string)=>{reviewPlan(false);if(!library)update({item:'company',lens:related.has(id)?overlay.key:'All'});navigate(company,library,id)}
  const searchField=<input ref={searchBox} type="search" aria-label="Find a process in this model" placeholder={library?'Find a shared process':'Find in this company'} value={term} onChange={e=>{search(e.target.value);collapse(false);if(!library){update({item:'company'});if(e.target.value && selection)navigate(company)}}}/>
  const overview=(area='')=>{reviewPlan(false);search('');update({item:area?'area:'+area:'company',byType:area?false:mode.byType,lens:'All'});navigate(company)}
  const tree=[...new Set(pool.map(p=>p.businessArea))].sort().map(area=>{
    const group=visible.filter(p=>p.businessArea===area)
    return group.length>0 && <details key={area} open={!!term || groups.length<5 || area===current?.businessArea}>
      <summary><Layers/> {area} · {group.length}</summary>
      {group.map(p=>{
        const collection=origins?.[p.blueprintId]?.collection
        return <button key={p.id} aria-pressed={current?.id===p.id} onClick={()=>select(p.id)}>
          <span>{p.name}{library && <small>{p.ownerRole}{collection?' · '+collection.name+' · v'+collection.revision:' · Process only'}</small>}</span>
        </button>
      })}
    </details>
  })
  const inspector=<section ref={inspectorRef} aria-label="Selected design">
        {current && design ? <>
          <strong>{current.businessArea} · Blueprint v{design.version}</strong>
          <h2>{current.name}</h2>
          {!library && <button onClick={()=>go('Company model')}>Full model</button>}
          {!library && planned.length>0 && <button onClick={()=>{overview();reviewPlan(true)}}>Finance configuration</button>}
          {stage==='Build' && !library && plan?.view && foundation?.core?.mode==='New company' &&
            bundle?.collection.id==='vendor-invoice-exceptions' && <CompanyInvoiceCheck
              key={JSON.stringify([current.id,design.version,plan.view.fingerprint,plan.revision?.version,plan.view.buildProgress])}
              view={plan.view} process={current.id} blueprintVersion={design.version} blocked={blocked}
              review={()=>{overview();reviewPlan(true)}}/>}
          {requirements?.problems.map(problem=><p role="alert" key={problem}>{problem}</p>)}
          {!library && <ProcessLifecycle key={current.id} stage={stage} process={current} design={design}
            company={company} blocked={blocked} open={open} build={()=>build(current)}
            simulate={stage==='Simulate' && simulate(current,design)}/>}
          {!library && related.has(current.id) && <RoomContents items={related.get(current.id)!} choose={chooseObject} lens={mode.lens}/>}
          {library && bundle?.collection.id==='vendor-invoice-exceptions'
            ? <InvoiceScope collection={bundle.collection} fit={fit} existing={!!existing} company={org?companyName:undefined}/>
            : <p>{current.outcome.description}</p>}
          {!library && org && <ProcessHandoffs editing={rehearsal.editing} key={JSON.stringify([company,current.id,current.version,design.version,org.version])}
            org={org} model={handoffs} source={current} local={local} blocked={blocked || rehearsal.active}
            select={id=>{search('');update({item:'company',lens:'All'});navigate(company,false,id)}}/>}
          {goals.failed && <p role="status">Company targets unavailable. <button onClick={goals.retry}>Retry</button></p>}
          {trace?.outdated && <p role="status">Check company goals for this revision.</p>}
          {trace && trace.paths.length>0 && <details className="studio-targets" key={'targets-'+current.id}>
            <summary>Company targets · {trace.paths.length}</summary>
            {trace.paths.map(({objective,result,capabilities})=><div key={result.id}>
              <strong>{objective.name} · {objective.owner}</strong>
              <p>{capabilities.map(c=>c.name).join(', ')} · {result.metric} · {result.baseline} → {result.target} · {result.period}</p>
            </div>)}
            <button onClick={()=>showLayer('Strategy')}>View company strategy <ArrowRight/></button>
          </details>}
          {library ? <div className="studio-review">
            {existing ? <><p>Already in {companyName}. Your local version is separate.</p>
              <button onClick={()=>navigate(company,false,existing.processId)}>Open company version <ArrowRight/></button></> :
              org && requirements?.problems.length ? <p>Check the shared design before adding it to {companyName}.</p> :
              org ? <>{tools('attach',current)}</> : <><p>Choose a destination above or create a company before adding this process.</p>{tools('create')}</>}
            <button onClick={()=>open(current,'Overview')}>View shared process</button>
            {org && !existing && !requirements?.problems.length && <p>Review the owner, target and local exceptions for {companyName}. Workflow links and approvals stay behind.</p>}
          </div> : null}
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
          <Building/>
          <h2>{library ? 'Choose a shared blueprint' : pool.length?'Explore your company':'Add your first process'}</h2>
          <p>{library?'Review the design before creating an independent company draft. Find starter collections and import files in All library designs.':
            pool.length?'Select a process to see its owner, how success is measured and where agents participate.':'Start with an existing blueprint. You can tailor responsibilities and goals before building a workflow.'}</p>
          {!library && <button onClick={()=>navigate(company,true)}>Browse shared processes <ArrowRight/></button>}
          {library && !pool.length && <button onClick={()=>go('Blueprint library')}>Find starter designs</button>}
        </>}
      </section>
  const sharedPanel=library && <div className="studio-home shared-designs">
    <section>{crumb}
      <div className="pf-between"><h1>{stepTitle}</h1>
        <div className="pf-actions">{guide}<button onClick={()=>go('Business Process Catalog')}>Browse catalog</button>{browse}</div>
      </div>
    </section>
    {!company && !selection && <CompanyGallery preview={previewIndustry} created={company=>{refresh();navigate(company.id)}} disabled={blocked} blank={tools('create')}/>}
    <section>
      <label className="studio-destination">Destination company
        <select value={company} onChange={e=>navigate(e.target.value,true,selection)}>
          <option value="">Choose a company</option>
          {companies.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}{c.entity && ' · '+c.entity}</option>)}
        </select>
      </label>
    </section>
    <div className="studio-split">
      <section aria-label="Shared processes">
        <h2>Shared processes</h2>
        {pool.length>0 && searchField}
        {tree}
        {!visible.length && (!!term || !planned.length) && <p>{pool.length?'No matching processes.':'No processes yet.'}</p>}
      </section>
      {inspector}
    </div>
  </div>
  if(library && !company)return sharedPanel
  const resultProcess=local.find(p=>p.id===result)
  const resultDesign=resultProcess && blueprints.find(b=>b.id===resultProcess.blueprintId)
  const tool=panel || sharedPanel || (resultProcess && resultDesign && <>
    <div className="pf-between"><h2>{resultProcess.name} · Outcomes</h2>
      <button onClick={()=>inspectResult(undefined)}>Back to model</button></div>
    {outcomes(resultProcess,resultDesign)}
  </>)
  const model=goals.model
  const linkedGoals=model && model.companyVersion===org?.version?model:undefined
  const modelProcesses=library?local.filter(p=>(p.name+' '+p.businessArea+' '+p.ownerRole).toLowerCase().includes(filter.trim().toLowerCase())):visible
  const members=scopeMembers(homeScope,companies,homeGroups)
  const processItem=(p:ManagedProcess):ModelItem=>({key:'process:'+p.id,title:p.name,rooms:[p.id]})
  const objectives:ModelItem[]=(model?.objectives??[]).map(o=>({
    key:'goal:'+o.id,title:o.name,details:<>{o.results.map(r=><button key={r.id} onClick={()=>goalAt(r.id)}>{r.metric}</button>)}</>
  }))
  const capabilities:ModelItem[]=(linkedGoals?.capabilities??[]).map(c=>{
    const linked=c.processes.flatMap(link=>local.filter(p=>p.id===link.processId && p.version===link.processVersion &&
      p.blueprintId===link.blueprintId && blueprints.some(b=>b.id===link.blueprintId && b.version===link.blueprintVersion)))
    return {key:'capability:'+c.id,title:c.name,rooms:linked.map(p=>p.id),details:<>
      {linked.length<c.processes.length && <p>Review changed process link</p>}
      {!c.processes.length && <p>No linked processes</p>}
      <button onClick={()=>showLayer('Strategy')}>Review capability links</button></>}
  })
  function choose(node:ModelItem){
    if(library){
      search('')
      const process=node.key.startsWith('process:')
      update({item:process?'company':node.key,lens:'All'})
      navigate(company,false,process?node.key.slice(8):'',true)
      return
    }
    if(node.key==='company')return overview()
    if(node.key.startsWith('process:'))return select(node.key.slice(8))
    if(node.key.startsWith('object:'))return chooseObject(node.key.slice(7))
    search('')
    reviewPlan(false)
    showWorkflow(false)
    update({item:node.key,lens:'All'})
    navigate(company)
  }
  const peers:ModelItem[]=members.filter(c=>c.id!==company).map(c=>({
    key:'peer:'+c.id,title:companyLabel(c),icon:Building2,details:<>
      <p>{c.entity || 'Local model'}</p>
      <button onClick={()=>{setChoice(undefined);navigate(c.id)}}>Open company</button></>
  }))
  const general:ModelItem[]=[
    {key:'enterprise',title:'Enterprise structure',icon:Network,note:String(members.length),children:[{key:'company',title:companyName!,icon:Building2},...peers],details:<>
      <p>{members.length} {members.length===1?'company':'companies'} in scope. Select a company to inspect it.</p>{structure}<EnterpriseBranch scope={homeScope} groups={homeGroups} companies={companies} current={company} open={id=>{if(id)choose(peers.find(p=>p.key==='peer:'+id)!);else navigate('')}}/></>},
    {key:'strategy',title:'Strategy',icon:Compass,details:<><p>{model?.strategy || 'No direction recorded yet.'}</p>
      <button onClick={()=>showLayer('Strategy')}>Strategy and OKRs</button></>},
    {key:'goals',title:'Objectives and OKRs',icon:Target,children:objectives,details:<button onClick={()=>showLayer('Strategy')}>Review company goals</button>},
    {key:'capabilities',title:'Business capabilities',icon:Boxes,children:capabilities,details:<button onClick={()=>showLayer('Strategy')}>Review capability links</button>}
  ]
  const areaItems:ModelItem[]=areas.flatMap(area=>{
    const processes=modelProcesses.filter(p=>p.businessArea===area)
    const enabled=planned.some(path=>path===area) && (library || !term)
    if(!enabled && !processes.length)return []
    const children=processes.map(processItem)
    if(enabled){
      if(area==='Source to pay' && !local.some(p=>origins?.[p.blueprintId]?.collection?.id==='vendor-invoice-exceptions')){
        children.push({key:'invoice',title:'Vendor invoice exceptions',area,details:<InvoiceLibraryEntry disabled={blocked} review={id=>{refresh();navigate(company,true,id)}}/>})
      }
      const settings:ModelItem[]=area==='Source to pay'?([
        ['procurement','Purchase order policy'],['payables','Payables controls'],['matching','Invoice matching'],['tolerance','Invoice tolerance']
      ] as const).map(([key,title])=>({key:'setting:'+key,title,area,details:<button onClick={()=>setSetup({key})}>Review setting</button>})):
        area==='Record to report'?[{key:'setting:ledger',title:'GL · Chart of accounts',area,details:<><p>{foundation?.ledger} · Draft setting</p><button onClick={()=>setSetup('ledger')}>Review setting</button></>}]:[]
      children.push({key:'apps:'+area,title:'Apps',area,children:[
        {key:'finance:'+area,title:'Dynamics 365 Finance',area,children:settings,details:!settings.length?<p>Customer posting profiles need separate setup.</p>:null}
      ]})
    }
    return [{key:'area:'+area,title:area,area,icon:Layers,note:processes.length?String(processes.length):'Planned',children}]
  })
  const directories:ModelItem[]=types.map(([title,key,icon])=>{
    const children=key==='All'?modelProcesses.map(processItem):matchingObjects(objects,key).map(item=>({key:'object:'+item.id,title:item.title}))
    return {key:'type:'+key,title,icon,children,note:String(children.length),
      rooms:key==='All'?undefined:[...roomObjects(objects,key).keys()],
      details:key==='People'?<button onClick={()=>showLayer('People and tools')}>People and tools</button>:
        key==='All'?<button onClick={()=>go('Company model')}>Full model</button>:null}
  })
  const systems:ModelItem[]=[
    {key:'core',title:'Core business systems',icon:Building2,children:foundation?[{key:'finance',title:'Dynamics 365 Finance',details:<>
      <p>{foundation.ledger} · {foundation.currency} · {foundation.calendar}</p>
      <button onClick={()=>setSetup('areas')}>Review company design</button>
      <button onClick={()=>{overview();reviewPlan(true)}}>Finance configuration</button></>}]:[],details:<>
      {plan?.failed?<p>Company settings unavailable</p>:plan && <button onClick={()=>setSetup('areas')}>{foundation?'Review company design':'Plan Core Finance'}</button>}
      {tools('core')}</>},
    {key:'performance',title:'Performance and outcomes',icon:ChartNoAxesCombined,children:local.map(p=>({
      key:'outcome:'+p.id,title:p.name,rooms:[p.id],details:<><p>{p.outcome.metric}</p><button onClick={()=>open(p,'Outcomes')}>View outcomes</button></>
    }))}
  ]
  const branches:ModelItem[]=mode.byType?directories:[{key:'processes',title:'Business processes',icon:Network,note:String(local.length),children:areaItems}]
  const nodes=[...general,...branches,...systems]
  const picked=findItem(nodes,library?mode.item:activeKey)??general[0].children![0]
  const rows=(items:ModelItem[])=>items.map(node=><ModelBranch key={node.key} node={node} active={picked.key} reveal={reveal} choose={choose} searching={!!term}/>)
  const extra=!current && !object && picked.key!=='company' && !picked.key.startsWith('area:')
  const areaFocus=picked.area??''
  const floor=groups.includes(areaFocus)?areaFocus:''

  const scope=floor?local.filter(p=>p.businessArea===floor):local
  const scopedMatches=visible.filter(p=>(!picked.rooms?.length || picked.rooms.includes(p.id) || !!current) && (!floor || p.businessArea===floor) && (!object && mode.lens==='All' || related.has(p.id)))
  // One related room can be highlighted without changing the item in the inspector.
  const focusedRoom=current?.id ?? ((object || picked.rooms?.length===1) && scopedMatches.length===1?scopedMatches[0].id:undefined)
  const canInspect=current && design && !!design.nodes.length && !object && !rehearsal.active &&
    scopedMatches.some(p=>p.id===current.id)
  const inspecting=!!canInspect && !!workflow
  const areaList=floor?[floor]:areas
  const showPlanned=(!!current || !picked.rooms?.length) && !floor && !object && !term && mode.lens==='All'
  const inspectArea=(area:string)=>{
    if(!groups.includes(area))return inspectSettings(area)
    overview(area)
  }
  const candidates=shared.filter(p=>(p.name+' '+p.ownerRole+' '+p.businessArea).toLowerCase().includes(filter.trim().toLowerCase()))
  function goalAt(id:string){
    showLayer('Strategy')
    requestAnimationFrame(()=>{
      const row=document.getElementById('company-result-'+id)
      const group=row?.closest('details')
      if(group)group.open=true
      row?.focus()
    })
  }
  const layerButtons=layers.map((item,i)=>{
    const Icon=[Box,Target,Users][i]
    const label=item==='Strategy'?'Strategy and OKRs':item
    return <button key={item} type="button" aria-pressed={item===layer} onClick={()=>showLayer(item)}>
      <Icon/><span>{label}</span>
    </button>
  })
  const linked=scope.reduce((total,p)=>total+p.workflows.length,0)
  const steps=scope.reduce((total,p)=>total+(blueprints.find(b=>b.id===p.blueprintId)?.nodes.filter(n=>n.kind==='agent').length??0),0)
  return <div className="studio-home model-desk">
    {setup && <CompanyDesign key={company} financeStart={setup} refresh={refresh} id={company} close={()=>setSetup(undefined)} open={id=>{setSetup(undefined);select(id)}}/>}
    <div className="desk-bar">
      <nav aria-label="Workspace">
        <button type="button" aria-controls="company-explorer" aria-expanded={!collapsed}
          title={collapsed?'Show model explorer':'Hide model explorer'} aria-label={collapsed?'Show model explorer':'Hide model explorer'}
          onClick={()=>collapse(!collapsed)}>{collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}</button>
        <button aria-label="Home" title="Back to all companies" onClick={()=>navigate('')}><House/>Home</button><h1>{companyName}</h1></nav>
      {!tool && layer==='Processes' && current && design && !object && <ProcessStages stage={stage} change={next=>{
        if(next==='Build' && canInspect && workflow===undefined && !spatial && !showMap)showWorkflow(true)
        phase(next)
        inspectorRef.current?.scrollTo({top:0})
      }}/>}
      <div className="desk-actions"><button onClick={refresh} title="Refresh" aria-label="Refresh"><RefreshCw/></button>
      {!library && !panel && <button className="desk-add" onClick={()=>navigate(company,true)}><Plus/>Add from library</button>}</div>
    </div>
    <div className="studio-split desk-body" data-layer={layer}>
      {collapsed && <nav className="desk-shortcuts" aria-label="Company shortcuts">
        <button type="button" onClick={()=>overview()}><Building2/><span>Company overview</span></button>
        {layerButtons}
      </nav>}
      <section id="company-explorer" hidden={collapsed} className="desk-tree" aria-label="Model explorer">
        <div className="desk-grouping explorer-tabs" role="group" aria-label="Explorer">
          <button aria-pressed={!shelf} onClick={()=>browseShelf(false)}>Model</button>
          <button aria-pressed={shelf} onClick={()=>browseShelf(true)}>Library</button>
        </div>
        <div className="explorer-search"><Search/>{library?<input type="search" ref={shelfBox} aria-label="Filter company tree" placeholder="Find in this company" value={filter} onChange={e=>filterShelf(e.target.value)}/>:shelf?
          <input type="search" ref={shelfBox} aria-label="Search blueprints" placeholder="Search blueprints" value={filter} onChange={e=>filterShelf(e.target.value)}/>:searchField}
          <kbd>Ctrl K</kbd>
        </div>
        <div className="explorer-scroll">
        {shelf && <section aria-label="Blueprints for this company">
          <h2>Add to {companyName}</h2>
          <button onClick={()=>navigate(company,true)}><Boxes/>Review shared designs</button>
          <button onClick={()=>go('Business Process Catalog')}><BookOpen/>Browse catalog</button>
          {guide}
          <h2>Shared processes · {candidates.length}</h2>
          {candidates.map(p=><button key={p.id} onClick={()=>navigate(company,true,p.id)}>
            <span>{p.name}<small>{p.businessArea} · {local.some(copy=>adopted(copy)?.sourceId===p.id)?'Already in model':'Review before adding'}</small></span>
          </button>)}
          {!candidates.length && <p>{filter?'No matches.':'Open Blueprint Library to find starter designs.'}</p>}
        </section>}
        <div hidden={shelf} className="desk-layers explorer-model" role="group" aria-label="Company model views">
        {rows(general)}
        <div className="desk-grouping" role="group" aria-label="Group company tree by">
          <button aria-pressed={!mode.byType} onClick={()=>update({byType:false})}>Business area</button>
          <button aria-pressed={mode.byType} onClick={()=>update({byType:true})}>Object type</button>
        </div>
        <div className={mode.byType?'desk-types':'explorer-areas'}>{rows(branches)}</div>
        {assets.failed && <p role="status">Existing asset links unavailable. Showing saved designs.</p>}
        {!modelProcesses.length && !!term && <p>No matching processes.</p>}
        {rows(systems)}
        </div>
        </div>
        <footer>
          <button onClick={()=>go('Blueprint library')}><BookOpen/>Blueprint Library</button>
          <button onClick={()=>go('Settings')}><Settings/>Settings</button>
        </footer>
      </section>
      {tool?<section className="desk-layer desk-tool" aria-label="Workspace content">{tool}</section>:layer!=='Processes'? <section className="desk-layer">{workspace(goals)}</section> : <>
        <div className="desk-canvas" data-focus-item={picked.key}>
          <div className="desk-path" aria-label="Canvas selection" role="group">
            <button onClick={()=>overview()}>{companyName}</button>
            {(current || floor) && <><ChevronRight/><button onClick={()=>overview(current?.businessArea || floor)}>{current?.businessArea || floor}</button></>}
            {current && <><ChevronRight/><span>{current.name}</span></>}
            {object && <><ChevronRight/><span>{object.title}</span></>}
            {!current && !object && picked.key!=='company' && picked.title!==floor && <><ChevronRight/><span>{picked.title}</span></>}
          </div>
          {picked.key==='enterprise' || picked.key.startsWith('peer:')?<EnterpriseCanvas companies={members} current={company}
            focus={picked.key==='enterprise'?company:picked.key.slice(5)}
            choose={id=>choose(findItem(nodes,id===company?'company':'peer:'+id)!)}/>:
          plan?.revision && planned.length>0 && !selection && !object && !floor && (!local.length || seePlan) ?
            <>
              {!local.length && <div className="desk-modes" role="group" aria-label="Company design view">
                <button aria-pressed={!seePlan} onClick={()=>reviewPlan(false)}><Box/>Building</button>
                <button aria-pressed={seePlan} onClick={()=>reviewPlan(true)}>Finance configuration</button>
              </div>}
              {!seePlan && <FinancePreview saved paths={planned} disabled={false} toggle={inspectSettings}/>}
              <div hidden={!seePlan}><FinanceModel refreshBuild={()=>reloadBuild(n=>n+1)} view={plan.view} revision={plan.revision} entity={org?.entity ?? ''} open={setSetup}/></div>
            </> : local.length>0 ? <>
            <div className="desk-modes" role="group" aria-label="Process view">
              <button aria-pressed={!inspecting && !showMap && spatial} onClick={()=>{showWorkflow(false);mapView(false);setSpatial(true)}}><Box/>3D Explorer</button>
              <button aria-pressed={!inspecting && showMap} onClick={()=>{showWorkflow(false);mapView(true)}}><Network/>Process map</button>
              <button aria-pressed={!inspecting && !showMap && !spatial} onClick={()=>{showWorkflow(false);mapView(false);setSpatial(false)}}><ListTree/>Hierarchy</button>
              {canInspect && <button aria-pressed={inspecting} onClick={()=>showWorkflow(true)}><Workflow/>Workflow</button>}
              {rehearsal.controls}
              {!inspecting && <XRay active={object?.id} value={mode.lens} change={lens=>{update({lens,item:'company'});navigate(company)}}/>}
            </div>
            {rehearsal.panel}
            {scopedMatches.length===0 ? <div className="desk-empty"><h2>No matches in this view</h2><button onClick={()=>overview()}>Show the company</button></div>
              : inspecting && current && design ? <section className="desk-workflow" aria-label="Workflow design">
                <div className="desk-workflow-title">
                  <strong>Design v{design.version}</strong>
                  <span>{stage==='Build' && bundle?.collection.id==='vendor-invoice-exceptions' && foundation?.core?.mode==='New company'
                    ? 'Proposed process. The sandbox tests only the checks you select.'
                    : 'Planned steps. Check Workflows for deployment status.'}</span>
                </div>
                {diagram(current,design)}
              </section>
              : showMap ? <CompanyProcessMap processes={scopedMatches} links={handoffs.links} selected={focusedRoom} choose={select} failed={handoffs.failed}/>
              : spatial ? <CompanyCutaway company={company} angles={angles} leg={rehearsal.leg} routes={handoffs.links.flatMap(l=>l.current && current && !counts.size &&
                (!rehearsal.active || rehearsal.leg?.id===l.id) &&
                (l.from.process===current.id || l.to.process===current.id)?[{from:l.from.process,to:l.to.process,label:l.output}]:[])} overlay={overlay} counts={counts} shared={!!object && related.size>1} area={floor} highlight={areaFocus} local={local} designs={blueprints} areas={areas} showPlanned={showPlanned} visible={scopedMatches} selected={focusedRoom} select={select} inspect={inspectArea}/>
              : <div className="desk-plan">{areaList.map(area=>{
                const inArea=scopedMatches.filter(p=>p.businessArea===area)
                if(showPlanned && !groups.includes(area))return <section key={area}><h3>{area}</h3>
                  <button onClick={()=>inspectSettings(area)}><Building2/>Review planned settings</button></section>
                return inArea.length>0 && <section key={area}><h3>{area}</h3>{inArea.map(p=>
                  <button key={p.id} aria-pressed={p.id===focusedRoom} onClick={()=>select(p.id)}><Network/><span>{p.name}<small>{p.ownerRole}{counts.has(p.id) && <b> · {overlay.name} · {counts.get(p.id)}</b>}</small></span></button>)}</section>
              })}</div>}
          </>:<div className="desk-empty">
            <Building/><h2>Design your first process</h2>
            {plan && !plan.failed && !foundation ? <>
              <p>Start with Dynamics 365 Finance. Choose a blueprint or select the catalog paths for {companyName} yourself.</p>
              <div className="pf-actions"><button className="pf-primary" onClick={()=>setSetup('areas')}>Use Core Finance</button><button onClick={()=>setSetup('blank')}>Choose paths</button></div>
            </> : <p>{planned.length ? 'Your planned paths are in the tree. Add a process from the catalog or library.' : 'Choose a process blueprint for '+companyName+'.'}</p>}
            <div className="pf-actions">{guide}<button onClick={()=>go('Business Process Catalog')}>Browse catalog</button></div>
          </div>}
        </div>
        {extra || (areaFocus && !floor)?<section className="desk-overview" aria-label="Selected design">
          <strong>{companyName}</strong><h2>{picked.title}</h2>
          {picked.details}
          {picked.key!=='enterprise' && picked.children?.map(node=><button key={node.key} onClick={()=>choose(node)}>{node.title}<ArrowRight/></button>)}
          {picked.rooms?.map(id=>local.find(p=>p.id===id)).map(p=>p && <button key={p.id} onClick={()=>select(p.id)}>{p.name}<ArrowRight/></button>)}
          {areaFocus && !floor && <p>Planned area · {areaFocus}</p>}
          {picked.key==='performance' && !local.length && <p>No results yet</p>}
        </section>:object?<ObjectInspector item={object} select={select} step={(p,id)=>open(p,'Blueprint',id)}/>:selection?inspector:<section className="desk-overview" aria-label="Selected design">
          <strong>{floor?'Business area':org?.entity?'Legal entity · '+org.entity:'Company · Local model'}</strong>
          <h2>{floor || companyName}</h2>
          {floor && planned.some(path=>path===floor) && <button onClick={()=>inspectSettings(floor)}>Review area settings</button>}
          {local.length>0 && planned.length>0 && <button onClick={()=>{overview();reviewPlan(!seePlan)}}>{seePlan?'Show processes':'Finance configuration'}</button>}
          {planned.length>0 && !floor && !local.length && <p>Local company design · {planned.length} planned paths</p>}
          {foundation && planned.length>0 && !local.length ? <>
            <h3>Dynamics 365 Finance</h3>
            <p>Planned ledger · {foundation.ledger} · {foundation.currency}</p>
            <p>Fiscal calendar · {foundation.calendar}</p>
            {!seePlan && <>
              <button onClick={()=>setSetup('areas')}>Edit scope <ArrowRight/></button>
              <button onClick={()=>reviewPlan(true)}>Review setup and build history <ArrowRight/></button>
            </>}
            <h3>Business processes</h3>
            <p>Choose a blueprint, a catalog process or your own procedure.</p>
            <button onClick={()=>go('Business Process Catalog')}>Browse catalog <ArrowRight/></button>
            {guide}
          </> : <div className="desk-metrics">
            <span>Processes<b>{scope.length}</b></span><span>Agent steps<b>{steps}</b></span><span>Workflow links<b>{linked}</b></span>
          </div>}
          {local.length>0 && <><h3>{floor?'Processes':'Business areas'}</h3>
            {floor?scopedMatches.map(p=><button key={p.id} onClick={()=>select(p.id)}><Network/>{p.name}<ArrowRight/></button>):
              areas.filter(a=>showPlanned || scopedMatches.some(p=>p.businessArea===a)).map(a=><button key={a} onClick={()=>inspectArea(a)}><Layers/>{a}{!groups.includes(a) && " · Planned"}<ArrowRight/></button>)}</>}
          {mode.lens!=='All' && <p role="status">{scopedMatches.length} of {scope.length} processes match X-Ray.</p>}
          <h3>Business direction</h3>
          <button onClick={()=>showLayer('Strategy')}><Target/>View company strategy <ArrowRight/></button>
        </section>}
      </>}
    </div>
  </div>
}
