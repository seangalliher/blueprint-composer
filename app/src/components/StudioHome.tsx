import { ArrowUp, Settings, ChartNoAxesCombined, PanelLeftClose, PanelLeftOpen, House, Search, History, ListTree, Workflow, Target, Users, Box, RefreshCw, ChevronRight, Building2, ArrowRight, BookOpen, Boxes, Compass, Layers, Network } from 'lucide-react'
import { HomeModels } from './HomeModels'
import { HomeScope, type ScopeProps } from './HomeScope'
import { scopeMembers } from '../domain/home-scope'
import { EnterpriseReports } from './EnterpriseReports'
import { companyLabel, type Directory } from '../domain/companies'
import { ApprovalCover } from './ApprovalCover'
import { coverage } from '../domain/approval-cover'
import { approvalRoles } from '../domain/approval-roles'
import { ApprovalRoleReview } from './ApprovalRoleReview'
import { invoiceDesignCheck } from '../domain/invoice-design-check'
import { InvoiceLimitReview } from './InvoiceDesignCheck'
import { financePaths } from '../domain/company-design'
import { ledgerFinding } from '../domain/build-progress'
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
import { lazy, Suspense, useMemo, useEffect, useRef, useState, type RefObject, type ReactNode } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import { templateLayers } from '../domain/template-layers'
import { collectionFit } from '../domain/collection-fit'
import { CompanyFit, CollectionRequirements } from './LayerReview'
import { ProcessStages, ProcessLifecycle, type Stage } from './ProcessLifecycle'
import { CompanyGoals } from './CompanyGoals'
import { Comparison } from './WhatIf'
import { StageCanvas } from './StageCanvas'
import './Operate.css'
import { OperatingView } from './OperatingView'
import { PerformanceCanvas } from './PerformanceCanvas'
import { useCompanyGoals } from './useCompanyGoals'
import { traceGoals } from '../domain/goal-trace'
import { companyIndex } from '../ui/company-index'
import { ModelBranch } from './ModelBranch'
import {findItem,type ModelItem} from '../ui/model-item'
import { types, workflowCount } from '../ui/room-layer'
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

const SummitOperate=lazy(()=>import('./SummitOperate'))

export function StudioHome({recentCompany,homeQuery,findCompany,homeList,setHomeList,panel,outcomes,previewIndustry,scope:homeScope,groups:homeGroups,chooseScope,recent,forget,recentError,angles,traceReturn,choice,setChoice,plans,refresh,spatial,setSpatial,layer,stage,up,workspace,showLayer,phase,simulate,diagram,focusStep,build,directory,origins,records,blueprints,company,library,selection,navigate,tools,guide,go,open:visitDesign,visit,sample,blocked}:ScopeProps & {
  panel?:ReactNode
  outcomes:(p:ManagedProcess,b:Blueprint)=>ReactNode
  recentCompany?:string
  homeQuery:string
  findCompany:(query:string)=>void
  homeList:boolean
  setHomeList:(list:boolean)=>void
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
  up:()=>void
  workspace:(goals:ReturnType<typeof useCompanyGoals>)=>ReactNode
  showLayer:(next:CompanyLayer)=>void
  phase:(next:Stage)=>void
  simulate:(p:ManagedProcess,b:Blueprint)=>ReactNode
  diagram:(p:ManagedProcess,b:Blueprint,clashSteps?:ReadonlyMap<string,string>)=>ReactNode
  focusStep:(p:ManagedProcess,id:string)=>void
  build:(p:ManagedProcess)=>void
  directory: Directory
  origins: BootstrapData['origins']
  records: ManagedProcess[]
  blueprints: Blueprint[]
  company:string
  library:boolean
  selection:string
  navigate:(company:string,library?:boolean,process?:string,fromTree?:boolean,stage?:Stage)=>void
  tools:(intent:'create'|'core'|'attach',focus?:ManagedProcess)=>ReactNode
  guide:ReactNode
  go:(page:'Company model'|'Business Process Catalog'|'Blueprint library'|'Portfolio'|'Insights'|'Settings'|'Workflows'|'Agents',catalogQuery?:string)=>void
  open:(p:ManagedProcess,tab:'Overview'|'Blueprint'|'Workflows'|'Agents'|'Outcomes',step?:string,point?:TraceReturn)=>void
  visit:()=>void
  sample:boolean
  blocked:boolean
}) {
  const [summit,showSummit]=useState(false)
  const [result,inspectResult]=useState<string>()
  const [term,search]=useState('')
  const [reveal,revealItem]=useState(0)
  const [checkActions,placeChecks]=useState<HTMLDivElement|null>(null)
  const [operateActions,placeActions]=useState<HTMLDivElement|null>(null)
  const [assumptionsPanel,placeAssumptions]=useState<HTMLDivElement|null>(null)
  const inspectorRef=useRef<HTMLElement>(null)
  const canvasRef=useRef<HTMLDivElement>(null)
  const [collapsed,collapse]=useState(false)
  const [filter,filterTree]=useState('')
  const searchBox=useRef<HTMLInputElement>(null)
  const treeFilter=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(!company || sample)return
    function find(event:KeyboardEvent){
      if(!(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=='k' || event.altKey ||
        document.querySelector('dialog[open],[aria-modal=true]'))return
      event.preventDefault()
      collapse(false)
      requestAnimationFrame(()=>{const box=searchBox.current??treeFilter.current;box?.focus();box?.select()})
    }
    window.addEventListener('keydown',find)
    return ()=>window.removeEventListener('keydown',find)
  },[company,library,sample])
  const [mapRequested,mapView]=useState(false)
  const [manualView,setManualView]=useState(false)
  const [workflow,showWorkflow]=useState<boolean>()
  const {companies,adoptions}=directory
  const org=companies.find(c=>c.id===company)
  const [setup,setSetup]=useState<FinanceFocus>()
  const [buildRefresh,reloadBuild]=useState(0)
  const [seePlan,reviewPlan]=useState(false)
  const [saved,setSaved]=useState<{id:string; view?:CompanyView; revision?:CompanyView['history'][number]; failed?:boolean}>()
  const target=sample ? undefined : org?.id
  // Embedded tools load their own prerequisites on demand. Only the model needs a setup preview.
  const embedded=!!panel
  useEffect(()=>{
    if(!target || setup || embedded) return
    let live=true
    requestJson<CompanyView>('/api/company-design/'+target).then(data=>{
      if(live) setSaved({id:target,view:data,revision:data.history[0]})
    }).catch(()=>{if(live) setSaved({id:target,failed:true})})
    return ()=>{live=false}
  },[target,setup,directory,buildRefresh,embedded])
  const plan=saved?.id===company ? saved : undefined
  const foundation=plan?.revision?.draft
  const planned=foundation?.financeAreas ?? []
  const goals=useCompanyGoals(target)
  const adopted=(p:ManagedProcess)=>adoptions.find(a=>a.processId===p.id)
  const shared=records.filter(p=>!adopted(p))
  const local=org ? records.filter(p=>adopted(p)?.companyId===org.id) : []
  const checks=useMemo(()=>{
    const rooms=new Map<string,string>()
    const roles=new Map<string,ReturnType<typeof approvalRoles>>()
    const limits=new Map<string,ReturnType<typeof invoiceDesignCheck>>()
    if(org && !library && (stage==='Design' || stage==='Build')){
      const designs=new Map(blueprints.map(b=>[b.id,b]))
      for(const a of adoptions){
        if(a.companyId!==org.id)continue
        const design=designs.get(a.blueprintId)
        if(!design)continue
        const check=approvalRoles(design,coverage(plan?.view?.coverReports,org.id,a.processId,design.id))
        roles.set(a.processId,check)
        const limit=plan?.view && invoiceDesignCheck(plan.view,org.id,a.processId,design.version)
        limits.set(a.processId,limit)
        if(check.conflicts.length)rooms.set(a.processId,check.conflicts[0].absence?'Approval needs cover':'Approval role clash')
        else if(limit?.status==='clash')rooms.set(a.processId,'Invoice limit clash')
      }
    }
    return {rooms,roles,limits}
  },[org,library,stage,blueprints,adoptions,plan])
  const handoffs=useProcessHandoffs(sample || library?undefined:org,local,blueprints)
  const rehearsal=useHandoffTrace(handoffs.links,!library && layer==='Processes' && !term &&
    (choice?.company!==company || choice.lens==='All') && !blocked?selection:'',local,id=>navigate(company,false,id),
    company,handoffs.active?.revision,traceReturn)
  const open:typeof visitDesign=(p,tab,step)=>{
    if(!library && org && tab==='Outcomes'){inspectResult(p.id);return}
    visitDesign(p,tab,step,rehearsal.bookmark())
  }
  const assets=useExistingAssets(sample || !org || library)
  const mode:DirectoryChoice=choice?.company===company ? choice : {company,item:'company',lens:'All'}
  const update=(patch:Partial<DirectoryChoice>)=>{
    if(patch.item){
      canvasRef.current?.scrollTo({top:0})
      setManualView(false)
      inspectResult(undefined)
      revealItem(n=>n+1)
    }
    setChoice({...mode,...patch})
  }
  const matches=(s:string)=>s.toLowerCase().includes(term.trim().toLowerCase())
  const companyName=org && companyLabel(org)
  const stepTitle=library?(company?'Add a shared process':'Company blueprints and shared processes'):companyName
  if(sample) return <section className="studio-home"><h1>Northwind</h1><p>Explore the sample organization without changing your companies.</p>
    <button onClick={visit}>Start guided tour</button><button onClick={()=>go('Company model')}>Explore company model</button></section>
  const browse=<button onClick={()=>go('Blueprint library')}><Boxes/>All library designs</button>
  if(summit && !company && !library)return <Suspense fallback="Opening Summit Pumps…"><SummitOperate leave={()=>showSummit(false)}/></Suspense>
  const operatingExample=<button onClick={()=>showSummit(true)}><Building2/>Explore Summit Pumps</button>
  const newWork=<div className="home-other" role="group" aria-label="More ways to start">
    <button className="pf-link" onClick={()=>go('Portfolio')}>Review process portfolio <ArrowRight/></button>
    {guide}
    <button className="pf-link" onClick={()=>go('Business Process Catalog')}><BookOpen/>Browse catalog</button>
    <button className="pf-link" onClick={()=>go('Blueprint library')}><Boxes/>Explore blueprints</button>
    {operatingExample}
    <button className="pf-link" onClick={visit}><Compass/>Take a guided tour</button>
  </div>
  if (!company && !library) {
    const scope=homeScope, groups=homeGroups
    const query=homeQuery.trim().toLowerCase()
    const words=query.split(/\s+/)
    const includes=(text:string)=>words.every(w=>text.toLowerCase().includes(w))
    const included=scopeMembers(scope,companies,groups)
    const memberships=new Map<string,string[]>()
    if(scope==='enterprise')for(const group of groups)for(const id of group.members){
      const names=memberships.get(id)??[]
      names.push(group.name)
      memberships.set(id,names)
    }
    const entries=included.map(c=>{
      const title=companyLabel(c)
      const labels=memberships.get(c.id)??[]
      const identity=[title,c.entity,...labels].join(' ')
      const processes=records.filter(p=>adopted(p)?.companyId===c.id)
      const hits=query?processes.filter(p=>includes([identity,p.businessArea,p.name,p.ownerRole].join(' '))):[]
      return {c,title,processes,hits,groups:labels,match:includes(identity)}
    })
    const last=entries.find(row=>row.c.id===recent?.company)
    const process=last?.processes.find(p=>p.id===recent?.process && p.blueprintId===recent.blueprint && adopted(p)?.blueprintId===recent.blueprint)
    const design=process && blueprints.find(b=>b.id===process.blueprintId)
    const model=(!process || recentCompany!==last?.c.id) && entries.find(row=>row.c.id===recentCompany)
    const resume=last && process && <>
      <button onClick={()=>navigate(last.c.id,false,process.id)}>View in model</button>
      {design && <button className="pf-primary" onClick={()=>open(process,'Blueprint')}>Resume blueprint <ArrowRight/></button>}
    </>
    const found=entries.filter(e=>e.match || e.hits.length)
    const actions=<div className="pf-actions">{tools('create')}</div>
    return <div className="studio-home" data-returning={companies.length>0}>
    {companies.length>0 ? <header className="home-welcome">
      <h1>Home</h1>
      <HomeScope scope={scope} groups={groups} companies={companies} chooseScope={(key,next)=>{findCompany('');chooseScope(key,next)}}/>
      {actions}
    </header> :
    <CompanyGallery home preview={previewIndustry} created={company=>{refresh();navigate(company.id)}} disabled={blocked} blank={tools('create')}/>}
    {companies.length>0 && <section className="home-finder">
      {!query && (model || process) && <div className="home-shortcuts">
        <div className="home-recent">
          {model && <div><small><History/>Continue working</small><strong>{model.title}</strong>
            <span>Company model{model.c.entity && ' · '+model.c.entity}</span></div>}
          {!model && last && process && <div><small><History/>Last viewed · {last.title} / {process.businessArea}</small>
            <strong>{process.name}</strong><span>{process.ownerRole}{design && ' · Blueprint v'+design.version}</span>
          </div>}
          <div className="pf-actions">
            <button className="pf-link" title="Clear recent company and process shortcuts" onClick={forget}>Forget</button>
            {model ? <button className="pf-primary" onClick={()=>navigate(model.c.id)}>Resume model <ArrowRight/></button> : resume}
          </div>
        </div>
        {model && last && process && <div className="pf-between">
          <span>Recent process · {last.title} / {process.name} · {process.ownerRole}</span>
          <div className="pf-actions">{resume}</div>
        </div>}
      </div>}
      {!query && included.length>0 && <EnterpriseReports key={scope} scope={scope} count={included.length} directory={directory} records={records} navigate={navigate}/>}
      {recentError && <p role="status">Could not update the saved shortcut. Your design is unchanged.</p>}
      <HomeModels entries={found} query={homeQuery} search={findCompany} list={homeList} setList={setHomeList} open={navigate}/>
    </section>}
    {!query && scope==='enterprise' && shared.length>0 && <section className="studio-next">
      <Network/><div><strong>Shared and unassigned processes</strong>
      <span>{shared.length===1?shared[0].name:shared.length+' designs available to tailor for a company'}</span></div>
      <button onClick={()=>navigate('',true)}>Review shared work <ArrowRight/></button>
    </section>}
    {!query && (companies.length ? newWork : <div className="home-links">
      {operatingExample}
      <button onClick={visit}><Compass/>Take a guided tour</button>
      <button onClick={()=>go('Blueprint library')}><Boxes/>Explore blueprints</button>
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
  const index=companyIndex(org,local,blueprints,plans,adoptions,origins,assets.items)
  const allObjects=[...index.objects.values()]
  const object=activeKey.startsWith('object:')?index.objects.get(activeKey.slice(7)):undefined
  const matchesProcess=(p:ManagedProcess)=>matches(p.name+' '+p.businessArea+' '+p.ownerRole)
  const objects=library?allObjects:allObjects.filter(o=>matches(o.title+' '+o.kind) || o.uses.some(u=>matchesProcess(u.entry.p)))
  const searchHits=new Set(objects.flatMap(o=>o.uses.map(u=>u.entry.p.id)))
  const visible=pool.filter(p=>matchesProcess(p) || searchHits.has(p.id))
  const related=roomObjects(allObjects,mode.lens,object)
  const overlay=roomLayer(mode.lens,object)
  const counts=new Map(Array.from(related,([id,items])=>[id,items.length]))
  const chooseObject=(id:string)=>{reviewPlan(false);update({item:'object:'+id,lens:'All'});navigate(company)}
  const select=(id:string)=>{reviewPlan(false);if(!library)update({item:'company',lens:related.has(id)?overlay.key:'All'});navigate(company,library,id)}
  const searchField=<input ref={searchBox} type="search" aria-label="Find a process in this model" placeholder={library?'Find a shared process':'Find in this company'} value={term} onChange={e=>{search(e.target.value);collapse(false);if(!library){update({item:'company'});if(e.target.value && selection)navigate(company)}}}/>
  const overview=(area='')=>{reviewPlan(false);search('');update({item:area?'area:'+area:'company',lens:'All'});navigate(company)}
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
  const check=current && checks.limits.get(current.id)
  const roles=current && checks.roles.get(current.id)
  const roleClash=!!roles?.conflicts.length
  const clash=roleClash || check?.status==='clash'
  const marks=new Map<string,string>()
  for(const conflict of roles?.conflicts ?? []){
    marks.set(conflict.approval.id,conflict.absence?'Approval needs cover':'Approval role clash')
    for(const step of conflict.preparers)marks.set(step.id,'Approval role clash')
  }
  if(check?.status==='clash' && check.step)marks.set(check.step.id,'Invoice limit clash')
  const inspectStep=(step:string)=>{
    if(current){focusStep(current,step);showWorkflow(true);mapView(false)}
  }
  const refreshDesign=()=>{inspectorRef.current?.scrollTo({top:0});reloadBuild(n=>n+1);refresh()}
  const checkKey=JSON.stringify([company,current?.id,design?.version,plan?.view?.fingerprint,plan?.revision?.version,stage,buildRefresh])
  const inspector=<section ref={inspectorRef} aria-label="Selected design">
        {current && design ? <>
          <strong>{current.businessArea} · Blueprint v{design.version}</strong>
          {roleClash && org && roles ? <ApprovalRoleReview
            key={JSON.stringify([company,org.version,current.id,current.version,design.id,design.version,stage,buildRefresh,roles.conflicts.map(c=>c.absence?.sequence)])}
            company={org} process={current} design={design} roles={roles} view={plan?.view}
            reviewer={adopted(current)?.reviewer ?? ''} panel={checkActions}
            inspect={inspectStep} refresh={refreshDesign} blocked={blocked}/>
            : <h2>{check?.rule.linked && check.status!=='aligned'?check.title:current.name}</h2>}
          {roles?.unknown && <p role="status">{roles.unknown}</p>}
          {roleClash && check?.rule.blocked && <p>{check.title}. Review the limit after the approval.</p>}
          {!roleClash && check && plan?.view && (check.status==='aligned'
            ? <p role="status">{check.title} at {check.process.priceRule}%. Local design only{check.saved.reviewed?'.':' · Awaiting review.'}</p>
            : <InvoiceLimitReview key={checkKey} check={check} view={plan.view} blocked={blocked} panel={checkActions}
                settings={()=>setSetup({key:'tolerance'})} refresh={refreshDesign}
                inspect={()=>{if(check.step)inspectStep(check.step.id)}}/>)}
          {stage==='Build' && !library && plan?.view && foundation?.core?.mode==='New company' &&
            bundle?.collection.id==='vendor-invoice-exceptions' && <CompanyInvoiceCheck
              key={JSON.stringify([current.id,design.version,plan.view.fingerprint,plan.revision?.version,plan.view.buildProgress])}
              view={plan.view} process={current.id} blueprintVersion={design.version} blocked={blocked}
              review={()=>{overview();reviewPlan(true)}}/>}
          {requirements?.problems.map(problem=><p role="alert" key={problem}>{problem}</p>)}
          {!library && stage==='Simulate' && <div ref={placeAssumptions}/>}
          {!library && <ProcessLifecycle key={current.id} stage={stage} process={current} design={design}
            company={company} blocked={blocked} policyBlocked={roleClash || !!roles?.unknown || check?.rule.blocked} open={open} build={()=>build(current)}
            simulate={stage==='Simulate' && simulate(current,design)}/>}
          {!library && org && roles && plan?.view && <ApprovalCover key={'cover:'+checkKey}
            company={org} process={current} design={design} view={plan.view} inspect={inspectStep}
            blocked={blocked} refresh={refreshDesign}/>}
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
  const currentCompany:ModelItem={key:'company',title:companyName!,icon:Building2}
  const general:ModelItem[]=[
    {key:'strategy',title:'Strategy',icon:Compass,details:<><p>{model?.strategy || 'No direction recorded yet.'}</p>
      <button onClick={()=>showLayer('Strategy')}>Strategy and OKRs</button></>},
    {key:'goals',title:'Objectives and OKRs',note:String(objectives.length),icon:Target,children:objectives,details:<button onClick={()=>showLayer('Strategy')}>Review company goals</button>},
    {key:'capabilities',title:'Business capabilities',note:String(capabilities.length),icon:Boxes,children:capabilities,details:<button onClick={()=>showLayer('Strategy')}>Review capability links</button>}
  ]
  const areaItems:ModelItem[]=areas.flatMap(area=>{
    const processes=modelProcesses.filter(p=>p.businessArea===area)
    const enabled=planned.some(path=>path===area) && (library || !term)
    if(!enabled && !processes.length)return []
    const children=processes.map(processItem)
    if(enabled && area==='Source to pay' && !local.some(p=>origins?.[p.blueprintId]?.collection?.id==='vendor-invoice-exceptions')){
      children.push({key:'invoice',title:'Vendor invoice exceptions',area,note:'Planned',details:<InvoiceLibraryEntry disabled={blocked} review={id=>{refresh();navigate(company,true,id)}}/>})
    }
    return [{key:'area:'+area,title:area,area,icon:Layers,note:String(processes.length),children}]
  })
  const directories:ModelItem[]=types.flatMap(([title,key,icon])=>{
    if(key==='All')return []
    const items=matchingObjects(objects,key)
    const children=items.map(item=>({key:'object:'+item.id,title:item.title}))
    return [{key:'type:'+key,title,icon,children,note:key==='Workflows'?workflowCount(items):String(children.length),
      rooms:[...roomObjects(objects,key).keys()],
      details:key==='People'?<button onClick={()=>showLayer('People and tools')}>People and tools</button>:
        key==='Workflows'?<>
          <p>Workflow designs describe the work. The inventory lists saved links to workflows in Copilot Studio.</p>
          <button onClick={()=>go('Workflows')}>Review workflows</button></>:
        key==='Agents'?<button onClick={()=>go('Agents')}>Review agent steps</button>:
        !children.length?<p role="status">{term?'No matching '+title.toLowerCase()+' in this search.':'No '+title.toLowerCase()+' linked to a process in this company yet.'}</p>:null}]
  })
  const grouped=(key:string,title:string,icon:typeof Network,children:ModelItem[]):ModelItem=>({
    key,title,icon,children,note:String(children.reduce((total,node)=>total+(node.children?.length??0),0)),
    rooms:[...new Set(children.flatMap(node=>node.rooms??[]))]
  })
  const branches:ModelItem[]=[
    {key:'processes',title:'Business processes',icon:Network,note:String(local.length),children:areaItems,
      details:<><button onClick={()=>go('Company model')}>Full model</button>
        <button onClick={()=>go('Portfolio')}>Review process portfolio</button></>},
    grouped('participants','People and agents',Users,directories.filter(node=>node.key==='type:People'||node.key==='type:Agents')),
    grouped('tools','Workflows, apps and skills',Workflow,directories.filter(node=>!['type:People','type:Agents'].includes(node.key)))
  ]
  const financeSettings=<>
    {planned.includes('Record to report') && <button onClick={()=>setSetup('ledger')}>GL · Chart of accounts</button>}
    {planned.includes('Source to pay') && ([
      ['procurement','Purchase order policy'],['payables','Payables controls'],['matching','Invoice matching'],['tolerance','Invoice tolerance']
    ] as const).map(([key,title])=><button key={key} onClick={()=>setSetup({key})}>{title}</button>)}
    {planned.includes('Order to cash') && <p>Customer posting profiles need separate setup.</p>}
  </>
  const systems:ModelItem[]=[
    {key:'core',title:'Core business systems',icon:Building2,children:foundation?[{key:'finance',title:'Dynamics 365 Finance',details:<>
      <p>{foundation.ledger} · {foundation.currency} · {foundation.calendar}</p>
      {financeSettings}
      <button onClick={()=>setSetup('areas')}>Review company design</button>
      <button onClick={()=>{overview();reviewPlan(true)}}>Finance configuration</button></>}]:[],details:<>
      {plan?.failed?<p>Company settings unavailable</p>:plan && <button onClick={()=>setSetup('areas')}>{foundation?'Review company design':'Plan Core Finance'}</button>}
      {tools('core')}</>},
    {key:'performance',title:'Performance and outcomes',icon:ChartNoAxesCombined,details:<button onClick={()=>go('Insights')}>Review insights</button>,children:local.map(p=>({
      key:'outcome:'+p.id,title:p.name,rooms:[p.id],details:<><p>{p.outcome.metric}</p><button onClick={()=>open(p,'Outcomes')}>View outcomes</button></>
    }))}
  ]
  currentCompany.children=[...general,...branches,...systems]
  const nodes=[currentCompany]
  const picked=findItem(nodes,library?mode.item:activeKey)??currentCompany
  const rows=(items:ModelItem[])=>items.map(node=><ModelBranch key={node.key} node={node} active={picked.key} reveal={reveal} choose={choose} searching={!!term}/>)
  const extra=!current && !object && picked.key!=='company' && !picked.key.startsWith('area:')
  const areaFocus=picked.area??''
  const floor=groups.includes(areaFocus)?areaFocus:''

  // A tree click sets the initial canvas. A view switch keeps the same tree selection.
  const goalView=picked.key==='strategy' || picked.key==='goals' ? picked.key :
    picked.key.startsWith('goal:') ? picked.key as `goal:${string}` : undefined
  const context=!!goalView || picked.key==='performance'
  const showingContext=context && !manualView
  const system=picked.key==='core' || picked.key==='finance'
  const capability=picked.key==='capabilities' || picked.key.startsWith('capability:')
  const showMap=manualView ? mapRequested : picked.key==='processes' ||
    (mapRequested && !areaFocus && !context && !system && !capability)
  const linkedRooms=new Set((picked.key==='capabilities'?capabilities:[picked]).flatMap(node=>node.rooms??[]))
  const linkedAreas=new Set(capability?local.filter(p=>linkedRooms.has(p.id)).map(p=>p.businessArea):[])
  const emptyArea=picked.key.startsWith('area:') && !floor
  const focusAreas=system ? areas.filter(name=>planned.some(path=>path===name))
    : capability ? areas.filter(name=>linkedAreas.has(name))
    : emptyArea ? [areaFocus] : undefined
  const floorMessage=system ? plan?.failed?'Company settings unavailable':!plan?'Loading company settings…':
      !focusAreas?.length?'No Finance areas in this model':picked.key==='core'?'Dynamics 365 Finance':'Finance setup by business area'
    : capability ? goals.failed?'Company goals unavailable':model===undefined?'Loading capabilities…':
      model && !linkedGoals?'Company profile changed. Review capability links.':
      !capabilities.length?'No capabilities defined yet':!focusAreas?.length?'No current process links':picked.title
    : emptyArea ? areaFocus+' · No processes yet' : ''
  const scope=floor?local.filter(p=>p.businessArea===floor):local
  const scopedMatches=visible.filter(p=>(!focusAreas || focusAreas.includes(p.businessArea)) && (!picked.rooms?.length || picked.rooms.includes(p.id) || !!current) && (!floor || p.businessArea===floor) && (!object && mode.lens==='All' || related.has(p.id)))
  // One related room can be highlighted without changing the item in the inspector.
  const focusedRoom=current?.id ?? ((object || picked.rooms?.length===1) && scopedMatches.length===1?scopedMatches[0].id:undefined)
  const canInspect=current && design && !!design.nodes.length && !object && !rehearsal.active &&
    scopedMatches.some(p=>p.id===current.id)
  const lifecycle=!tool && layer==='Processes' && !object && !!org &&
    (!!(current && design) || picked.key==='company' || picked.key.startsWith('area:') || picked.key==='processes')
  const stageView=lifecycle && stage!=='Design' && !seePlan
  const operating=stageView && stage==='Operate'
  const operatingRooms=areaFocus ? local.filter(p=>p.businessArea===areaFocus) : local
  function inspectOperatingFloor(area:string){
    search('')
    update({item:area?'area:'+area:'company',lens:'All'})
    navigate(company,false,'',false,'Operate')
  }
  const inspecting=!!canInspect && !!workflow
  function selectForStage(id:string){
    if(id===current?.id)return
    search('')
    update({item:'company',lens:'All'})
    navigate(company,false,id,false,stage)
  }
  const areaList=focusAreas??(floor?[floor]:areas)
  const showPlanned=!!focusAreas || (!!current || !picked.rooms?.length) && !floor && !object && !term && mode.lens==='All'
  function goalAt(id:string){
    setManualView(false)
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
  const inspection=lifecycle && !stageView && !seePlan && picked.key==='company' && !selection &&
    !local.length && planned.length>0 ? plan?.view?.buildProgress?.inspection : undefined
  function reviewLedger(){
    reviewPlan(true)
    requestAnimationFrame(()=>{
      const history=canvasRef.current?.querySelector('.finance-build')
      history?.querySelector('h3')?.focus({preventScroll:true})
      history?.scrollIntoView({block:'start'})
    })
  }
  const linked=scope.reduce((total,p)=>total+p.workflows.length,0)
  const steps=scope.reduce((total,p)=>total+(blueprints.find(b=>b.id===p.blueprintId)?.nodes.filter(n=>n.kind==='agent').length??0),0)
  return <div className={'studio-home model-desk'+(operating?' operate-company':'')}>
    {setup && <CompanyDesign key={company} financeStart={setup} refresh={refresh} id={company} close={()=>setSetup(undefined)} open={id=>{setSetup(undefined);select(id)}}/>}
    <div className="desk-bar">
      <nav aria-label="Workspace">
        <button type="button" aria-controls="company-explorer" aria-expanded={!collapsed}
          title={collapsed?'Show model explorer':'Hide model explorer'} aria-label={collapsed?'Show model explorer':'Hide model explorer'}
          onClick={()=>collapse(!collapsed)}>{collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}</button>
        <button aria-label="Home" title="Back to all companies" onClick={()=>navigate('')}><House/>Home</button><h1>{companyName}</h1></nav>
      {lifecycle && <ProcessStages scope={current?'Process':areaFocus?'Business area':'Company'} stage={stage} change={next=>{
        if(next==='Build' && canInspect && workflow===undefined && !spatial && !showMap)showWorkflow(true)
        if(next!=='Design')reviewPlan(false)
        phase(next)
        canvasRef.current?.scrollTo({top:0})
        inspectorRef.current?.scrollTo({top:0})
      }}/>}
      <div className="desk-actions"><button onClick={refresh} title="Refresh" aria-label="Refresh"><RefreshCw/></button>
        {inspection && <button className="desk-add" onClick={reviewLedger}>Review ledger <ArrowRight/></button>}
        {clash && <div ref={placeChecks}/>}
        {operating && <div ref={placeActions}/>}
      </div>
    </div>
    <div className="studio-split desk-body" data-layer={layer}>
      {collapsed && <nav className="desk-shortcuts" aria-label="Company shortcuts">
        <button type="button" onClick={()=>overview()}><Building2/><span>Company overview</span></button>
        {layerButtons}
      </nav>}
      <section id="company-explorer" hidden={collapsed} className="desk-tree" aria-label="Model explorer">
        <button className="scope-up" onClick={up} title="Up to enterprise structure"><ArrowUp/>Up to enterprise</button>
        <div className="explorer-search"><Search/>{library?<input type="search" ref={treeFilter} aria-label="Filter company tree" placeholder="Find in this company" value={filter} onChange={e=>filterTree(e.target.value)}/>:searchField}
          <kbd>Ctrl K</kbd>
        </div>
        <div className="explorer-scroll">
        <div className="desk-layers explorer-model" role="group" aria-label="Company model views">
        {rows(nodes)}
        {assets.failed && <p role="status">Existing asset links unavailable. Showing saved designs.</p>}
        {!modelProcesses.length && !!term && <p>No matching processes.</p>}
        </div>
        </div>
        <footer>
          <button aria-pressed={library} onClick={()=>go('Blueprint library')}><BookOpen/>Blueprint Library</button>
          <button onClick={()=>go('Settings')}><Settings/>Settings</button>
        </footer>
      </section>
      {tool?<section className="desk-layer desk-tool" aria-label="Workspace content">{tool}</section>:layer!=='Processes'? <section className="desk-layer">{workspace(goals)}</section> : <>
        <div ref={canvasRef} className="desk-canvas" data-focus-item={picked.key}>
          <div className="desk-path" aria-label="Canvas selection" role="group">
            <button onClick={()=>overview()}>{companyName}</button>
            {(current || floor) && <><ChevronRight/><button onClick={()=>overview(current?.businessArea || floor)}>{current?.businessArea || floor}</button></>}
            {current && <><ChevronRight/><span>{current.name}</span></>}
            {object && <><ChevronRight/><span>{object.title}</span></>}
            {!current && !object && picked.key!=='company' && picked.title!==floor && <><ChevronRight/><span>{picked.title}</span></>}
          </div>
          {operating && <PerformanceCanvas company={org} goals={goals} local={local} blueprints={blueprints} areas={areas}
            scope={{area:areaFocus,process:current?.id}} select={selectForStage} frame={(details,period,row,origin)=>
            <OperatingView key={JSON.stringify([company,current?.id,current?.version,design?.version,row?.reference,row?.stage,origin])}
              row={row} origin={blocked?undefined:origin} process={current} design={design} panel={operateActions} details={details}
              single={!!current && operatingRooms.length===1}
              action={current || operatingRooms.length ?
                <button className="desk-add" onClick={()=>showLayer('Strategy')}>Review goals <ArrowRight/></button> :
                <button className="desk-add" onClick={()=>go('Business Process Catalog',areaFocus)}>Add a process <ArrowRight/></button>}>
            <h2 className="sr-only">Business areas and processes</h2>
            {current && showMap ? <CompanyProcessMap processes={scopedMatches} links={handoffs.links} selected={current.id}
                choose={selectForStage} failed={handoffs.failed}/> :
              areas.length ? <CompanyCutaway compact showPlanned period={period} company={company} angles={angles} overlay={roomLayer('All')}
                counts={new Map()} routes={[]} shared={false} area={areaFocus} highlight={current?.businessArea}
                focusAreas={!operatingRooms.length ? areaFocus?[areaFocus]:areas : undefined}
                areas={areas} local={local} visible={operatingRooms} designs={blueprints}
                selected={current?.id} inspect={inspectOperatingFloor} select={selectForStage}/> :
              <div className="desk-empty"><Building/></div>}
            </OperatingView>}/>}
          {stageView && stage!=='Operate' && <div className="stage-canvas" data-stage-content={stage}>
            {stage==='Simulate' && current && design ?
                <Comparison key={JSON.stringify([company,current.id,current.version,design.id,design.version])}
                  p={current} b={design} company={companyLabel(org)} companyId={company} inspector={assumptionsPanel}/>
              : <StageCanvas stage={stage} current={current} blueprints={blueprints} select={selectForStage}
                  processes={current?[current]:local.filter(p=>!areaFocus || p.businessArea===areaFocus)}/>}
          </div>}
          {stageView && (operating || !(current && (showMap || stage==='Build'))) ? null : plan?.revision && !context && !focusAreas && picked.key!=='processes' && planned.length>0 && !selection && !object && !floor && (!local.length || seePlan) ?
            <>
              {!local.length && <div className="desk-modes" role="group" aria-label="Company design view">
                <button aria-pressed={!seePlan} onClick={()=>reviewPlan(false)}><Box/>Building</button>
                <button aria-pressed={seePlan} onClick={()=>reviewPlan(true)}>Finance configuration</button>
              </div>}
              {!seePlan && <FinancePreview saved reviewLedger={!!inspection} paths={planned} disabled={false} toggle={inspectSettings}/>}
              <div hidden={!seePlan}><FinanceModel refreshBuild={()=>reloadBuild(n=>n+1)} view={plan.view} revision={plan.revision} entity={org?.entity ?? ''} open={setSetup}/></div>
            </> : local.length>0 || context || focusAreas || picked.key==='processes' ? <>
            {local.length>0 && <>
            <div className="desk-modes" role="group" aria-label="Process view">
              {context && <button aria-pressed={showingContext} onClick={()=>setManualView(false)}>{picked.title}</button>}
              <button aria-pressed={!showingContext && !inspecting && !showMap && spatial} onClick={()=>{setManualView(true);showWorkflow(false);mapView(false);setSpatial(true)}}><Box/>3D Explorer</button>
              <button aria-pressed={!showingContext && !inspecting && showMap} onClick={()=>{setManualView(true);showWorkflow(false);mapView(true)}}><Network/>Process map</button>
              <button aria-pressed={!showingContext && !inspecting && !showMap && !spatial} onClick={()=>{setManualView(true);showWorkflow(false);mapView(false);setSpatial(false)}}><ListTree/>Hierarchy</button>
              {canInspect && <button aria-pressed={inspecting} onClick={()=>showWorkflow(true)}><Workflow/>Workflow</button>}
              {rehearsal.controls}
              {!showingContext && !inspecting && <XRay active={object?.id} value={mode.lens} change={lens=>{update({lens,item:'company'});navigate(company)}}/>}
            </div>
            {rehearsal.panel}
            </>}
            {focusAreas && <section className="canvas-focus" aria-label="Business area connections" data-empty={!focusAreas.length}>
              <strong>{floorMessage}</strong>
              {capability && !focusAreas.length && !goals.failed && model!==undefined &&
                <span>Link a capability to a process in company goals to see the business areas it supports.</span>}
              {!emptyArea && focusAreas.map(name=><button key={name} onClick={()=>overview(name)}>
                <Layers/>Floor {areas.indexOf(name)+1} · {name}</button>)}
            </section>}
            {showingContext && org ? goalView ?
              <CompanyGoals key={picked.key} company={org} goals={goals} canvas={goalView} choose={select}
                processes={local.flatMap(p=>{
                  const b=blueprints.find(b=>b.id===p.blueprintId)
                  return b?[{name:p.name,processId:p.id,processVersion:p.version,blueprintId:b.id,blueprintVersion:b.version}]:[]
                })}/>
              : <PerformanceCanvas company={org} goals={goals} local={local} blueprints={blueprints} areas={areas}
                  select={id=>{
                    const outcome=findItem(nodes,'outcome:'+id)
                    if(outcome)choose(outcome)
                  }}/>
              : focusAreas && !focusAreas.length ? null
              : !local.length && !focusAreas ? <div className="desk-empty"><h2>No processes yet</h2></div>
              : scopedMatches.length===0 && !focusAreas ? <div className="desk-empty"><h2>No matches in this view</h2><button onClick={()=>overview()}>Show the company</button></div>
              : inspecting && current && design ? <section className="desk-workflow" aria-label="Workflow design">
                <div className="desk-workflow-title">
                  <strong>Design v{design.version}</strong>
                  <span>{stage==='Build' && bundle?.collection.id==='vendor-invoice-exceptions' && foundation?.core?.mode==='New company'
                    ? 'Proposed process. The sandbox tests only the checks you select.'
                    : 'Planned steps. Check Workflows for deployment status.'}</span>
                </div>
                {diagram(current,design,marks.size?marks:undefined)}
              </section>
              : showMap && !scopedMatches.length ? <div className="desk-empty">No processes to map yet</div>
              : showMap ? <CompanyProcessMap processes={scopedMatches} links={handoffs.links} selected={focusedRoom} choose={select} failed={handoffs.failed}/>
              : <>
              <h2 className="sr-only">Business areas and processes</h2>
              {spatial ? <CompanyCutaway clash={checks.rooms.size?checks.rooms:undefined} company={company} angles={angles} leg={rehearsal.leg} routes={handoffs.links.flatMap(l=>l.current && current && !counts.size &&
                (!rehearsal.active || rehearsal.leg?.id===l.id) &&
                (l.from.process===current.id || l.to.process===current.id)?[{from:l.from.process,to:l.to.process,label:l.output}]:[])} overlay={overlay} counts={counts} shared={!!object && related.size>1} area={floor} highlight={areaFocus} focusAreas={focusAreas} local={local} designs={blueprints} areas={areas} showPlanned={showPlanned} visible={scopedMatches} selected={focusedRoom} select={select} inspect={overview}/>
              : <div className="desk-plan">{areaList.map(area=>{
                const inArea=scopedMatches.filter(p=>p.businessArea===area)
                if(showPlanned && !groups.includes(area))return <section key={area}>
                  <button aria-pressed={areaFocus===area} onClick={()=>overview(area)}><Layers/>{area} · No processes yet</button></section>
                return inArea.length>0 && <section key={area}><h3>{area}</h3>{inArea.map(p=>
                  <button key={p.id} data-clash={checks.rooms.has(p.id)} aria-pressed={p.id===focusedRoom} onClick={()=>select(p.id)}><Network/><span>{p.name}<small>{checks.rooms.has(p.id) && checks.rooms.get(p.id)+' · '}{p.ownerRole}{counts.has(p.id) && <b> · {overlay.name} · {counts.get(p.id)}</b>}</small></span></button>)}</section>
              })}</div>}
              </>}
          </>:<div className="desk-empty">
            <Building/><h2>Design your first process</h2>
            {plan && !plan.failed && !foundation ? <>
              <p>Start with Dynamics 365 Finance. Choose a blueprint or select the catalog paths for {companyName} yourself.</p>
              <div className="pf-actions"><button className="pf-primary" onClick={()=>setSetup('areas')}>Use Core Finance</button><button onClick={()=>setSetup('blank')}>Choose paths</button></div>
            </> : <p>{planned.length ? 'Your planned paths are in the tree. Add a process from the catalog or library.' : 'Choose a process blueprint for '+companyName+'.'}</p>}
            <div className="pf-actions">{guide}<button onClick={()=>go('Business Process Catalog')}>Browse catalog</button></div>
          </div>}
        </div>
        {operating ? <section className="operate-context" ref={inspectorRef} aria-label="Selected design">
          <h2>{picked.title}</h2>
          {current && design ? <>
            <p>{current.ownerRole} · Blueprint v{design.version}</p>
            <ProcessLifecycle key={current.id} stage="Operate" process={current} design={design}
              company={company} blocked={blocked} open={open} build={()=>build(current)} simulate={null}/>
          </> : <p role="status">{operatingRooms.length
            ? 'Choose a process to review its workflow and outcomes.'
            : 'Add a process to start tracking outcomes.'}</p>}
        </section> : extra || (areaFocus && !floor)?<section className="desk-overview" aria-label="Selected design">
          <strong>{companyName}</strong><h2>{picked.title}</h2>
          {emptyArea && <>
            <p>No processes yet. Choose a process from the Business Process Catalog to review for {companyName}.</p>
            <button className="pf-primary" onClick={()=>go('Business Process Catalog',areaFocus)}>Add a process <ArrowRight/></button>
          </>}
          {picked.details}
          {emptyArea && <button onClick={()=>inspectSettings(areaFocus)}>Review planned settings</button>}
          {picked.key!=='company' && picked.children?.map(node=><button key={node.key} onClick={()=>choose(node)}>{node.title}<ArrowRight/></button>)}
          {picked.rooms?.map(id=>local.find(p=>p.id===id)).map(p=>p && <button key={p.id} onClick={()=>select(p.id)}>{p.name}<ArrowRight/></button>)}
          {picked.key==='performance' && !local.length && <p>No results yet</p>}
        </section>:object?<ObjectInspector item={object} select={select} step={(p,id)=>open(p,'Blueprint',id)}/>:selection?inspector:
          inspection ? <section className="desk-overview" aria-label="Selected design">
            <strong>{companyName} · {org?.entity}</strong>
            <h2>{inspection.finding==='blank'?'Ledger setup is incomplete':'Review the initial ledger'}</h2>
            <p>{ledgerFinding(inspection)}.</p>
            <small>Finance inspection · Revision {plan?.revision?.version} · <time dateTime={inspection.checkedAt}>{new Date(inspection.checkedAt).toLocaleString()}</time></small>
            <p>{plan?.view?.buildProgress?.ledger?'Check the previous submission before continuing.':inspection.finding==='blank'?'Review the four proposed settings before configuring this ledger.':'Review the result with your Finance owner before continuing.'}</p>
          </section>:
          seePlan && plan?.revision && !local.length && !floor && planned.length>0 && picked.key==='company' ?
          <section className="desk-overview" aria-label="Selected design">
            <strong>{companyName} · {org?.entity}</strong>
            <h2>{plan.view?.buildProgress?.inspection?'Record to report needs review':'Planned business areas'}</h2>
            <FinancePreview saved disabled paths={planned} toggle={inspectSettings}/>
            <p>Dynamics 365 Finance · Revision {plan.revision.version}</p>
          </section>:<section className="desk-overview" aria-label="Selected design">
          <strong>{floor?'Business area':org?.entity?'Legal entity · '+org.entity:'Company · Local model'}</strong>
          <h2>{floor || companyName}</h2>
          {scopedMatches.filter(p=>checks.rooms.has(p.id)).map(p=>
            <button key={p.id} onClick={()=>select(p.id)}>{checks.rooms.get(p.id)} · {p.name}{plan?.view?.ownerFlags?.some(flag=>flag.process===p.id && flag.revision===blueprints.find(b=>b.id===p.blueprintId)?.version) && ' · Flagged'}<ArrowRight/></button>)}
          {floor && planned.some(path=>path===floor) && <button onClick={()=>inspectSettings(floor)}>Review planned settings</button>}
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
              areas.filter(a=>showPlanned || scopedMatches.some(p=>p.businessArea===a)).map(a=><button key={a} onClick={()=>overview(a)}><Layers/>{a}{!groups.includes(a) && " · No processes yet"}<ArrowRight/></button>)}</>}
          {mode.lens!=='All' && <p role="status">{scopedMatches.length} of {scope.length} processes match X-Ray.</p>}
          <h3>Business direction</h3>
          <button onClick={()=>showLayer('Strategy')}><Target/>View company strategy <ArrowRight/></button>
        </section>}
      </>}
    </div>
  </div>
}
