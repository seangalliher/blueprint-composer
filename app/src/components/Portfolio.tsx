import { WorkflowBaselines } from './WorkflowBaselines'
import { StepSetup } from './StepSetup'
import { WorkflowGoals } from './WorkflowGoals'
import { WorkflowPurpose } from './WorkflowContext'
import { InspectWorkflowLink, MapExistingWorkflow } from './WorkflowPicker'
import { CompanyStructure, type DirectoryPlace } from './CompanyStructure'
import { companyLabel } from '../domain/companies'
import { Fragment, lazy, Suspense, useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { House, PanelLeftClose, PanelLeftOpen, ArrowLeft, ArrowRight, Bot, BookOpen, Boxes, Building2, ChevronRight, Compass, FileText, LayoutGrid, List, Network, Plus, Search, Target, Workflow, X } from 'lucide-react'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import type { ManagedProcess, WorkflowLink } from '../domain/process-catalog'
import { invoiceCollection } from '../domain/collections'
import { ProcessDiagram } from './ProcessDiagram'
import { CollectionReview } from './CollectionReview'
import { CollectionPanel } from './CollectionPanel'
import { studioWorkflowIdentity } from '../domain/process-catalog'
import { BPC_END_TO_END_AREAS } from '../domain/bpc-taxonomy'
import { invoiceRehearsal, organizationRecords, sampleLink, sampleOrganization, summarizeAreas } from '../ui/portfolio'
import { requestJson } from '../ui/workbench'
import { navigationSearch, type NavigationContext } from '../ui/navigation'
import { FinanceMapping } from './FinanceMapping'
import { InstalledVersion } from './InstalledVersion'
import { EnterpriseDesk } from './EnterpriseDesk'
import { StudioHome, type CompanyLayer } from './StudioHome'
import type { Stage } from './ProcessLifecycle'
import { Appearance } from './Appearance'
import type { TraceReturn } from './HandoffTrace'
import type { DirectoryChoice } from './CompanyDirectory'
import { portfolioMenu, menuLabel, type PortfolioPage as Page } from '../ui/portfolio-navigation'
import type { readCompanyFile } from '../domain/company-file'
import { CompanyTemplates } from './CompanyTemplates'
import { starterKeys, starters, type Starter } from '../domain/industry-starters'
import { Modal } from '../ui/Controls'
import { ExecutionPlan } from './ExecutionPlan'
import { Attribution, BlueprintLibrary } from './BlueprintLibrary'
import { executionPlan, type Cadence } from '../domain/execution-plan'
import {InvoiceTask} from './InvoiceTask'
import { SkillEditor } from './SkillEditor'
import { CookbookTask } from './CookbookTask'
import { Companies } from './Companies'
import type { Directory } from '../domain/companies'
import { ProcessGrouping } from './ProcessGrouping'
import { ProcessGuide } from './ProcessGuide'
import type { OutcomeSession } from '../ui/outcome-scorecard-helpers'
import { InvoiceAlternative } from './InvoiceAlternative'
import {WhatIf} from './WhatIf'
import {InvoiceLab} from './InvoiceLab'
import {revisionKey as deploymentPin} from '../ui/deployment-review'
import type {Choice} from '../ui/deployment-selection'
import {CompanyModel, type ModelPlace} from './CompanyModel'
import {StrategyLink} from './Strategy'
import {ProcessPurpose} from './ProcessPurpose'
import {current as currentStrategy,exampleStrategy,type Strategy} from '../domain/strategy'
import type {Focus,Trail} from './MapLayers'
import {participation} from '../ui/swimlanes'
import './Portfolio.css'
import { WorkflowResponsibilities } from './WorkflowResponsibilities'
import {ReviewAgentSetup} from './ReviewAgentSetup'
import './PortfolioMap.css'
import './PortfolioStart.css'

const Studio = lazy(async () => ({ default: (await import('./StudioMcpPanel')).StudioMcpPanel }))
const Setup = lazy(async () => ({ default: (await import('./SetupCheckPanel')).SetupCheckPanel }))
const Scorecard = lazy(async () => ({ default: (await import('./OutcomeScorecard')).OutcomeScorecard }))
const tabs = ['Overview', 'Blueprint', 'Workflows', 'Agents', 'Outcomes'] as const
type Tab = typeof tabs[number]
const hints = [
  'Choose Source to pay to see the processes your purchasing and finance teams share.',
  'Open Vendor invoice exceptions to find the owner and business goal.',
  'Choose Blueprint to see where the agent helps and who makes the decision.',
  'Choose Workflows to see what runs against this blueprint.',
  'Open Review invoice discrepancies to test a case without contacting Finance.',
  'Compare the order and receipt. Run the duplicate check, then clear the note to investigate the shortage.',
  'Try changing the receipt or existing note. Then open Outcomes to compare review times.',
  'Compare the sample baseline with assisted reviews. Explore on your own or return to your workspace.',
]
const workbench = (context: NavigationContext) => navigationSearch(context, location.search) + '&from=portfolio'
const invoiceId = 'process-invoice-exception-triage'
const example = 'invoice-exception-triage'
const qty = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : word === 'process' ? 'es' : 's')
const start = { layer:'Processes' as CompanyLayer, stage:'Design' as Stage, homeRevision:'', homeOrigin:false, homeTarget:'', homeLibrary:false, homeProcess:'', invoiceExample:false, summitTour:false, drawing: false, company:'', page: 'Portfolio' as Page, area: '', id: '', tab: 'Overview' as Tab, workflow: '', search: '', gap: false, mode: 'Map' }
type LibraryOrigin = { company:string; process:string; revision:string; stage:Stage; layer:CompanyLayer }
type View = typeof start & { enterprise?:string; libraryOrigin?:LibraryOrigin; returning?:LibraryOrigin }

function matchesTrace(point:TraceReturn|undefined,v:View){
  if(!point || point.company!==v.company)return false
  return v.page==='Home' ? !v.homeLibrary && v.layer==='Processes' && point.process===(v.returning?.process??v.homeProcess) :
    v.homeOrigin && v.page==='Processes' && point.process===v.id
}
function designKey(company:string,p:ManagedProcess,blueprints:Blueprint[]) {
  return JSON.stringify([company,p.id,p.version,p.blueprintId,blueprints.find(b=>b.id===p.blueprintId)?.version])
}
function initial(): View {
  const url = new URLSearchParams(location.search)
  const page = url.get('section') as Page
  return { ...start, page: page==='Business Process Catalog' || page==='Processes' || page==='Connections' || page==='Diagnostics' || portfolioMenu.some(item => item.page === page) ? page : 'Portfolio' }
}
function rehearsalResult() { return invoiceRehearsal(true, 10, 10) }

export function Portfolio() {
  const sample = new URLSearchParams(location.search).get('org') === 'sample'
  const [data, setData] = useState<{ processes: ManagedProcess[]; blueprints: Blueprint[]; origins?: BootstrapData['origins']; mode?: BootstrapData['capabilities']['mode'] }>(() => sample ? sampleOrganization() : { processes: [], blueprints: [] })
  const [place,rememberPlace]=useState<DirectoryPlace>()
  const [modelVisit,visitModel]=useState<{
    place:ModelPlace; company:string; assigned:string; blueprint:string; version:number; revision:number
  }>()
  const [modelSelection,setModelSelection]=useState({term:'',processId:''})
  const [plans,setPlans]=useState<Strategy[]>(()=>sample?[exampleStrategy(data.processes.find(p=>p.id===invoiceId)!,data.blueprints.find(b=>b.id===example)!)]:[])
  const [homeQuery,findCompany]=useState('')
  const [homeList,setHomeList]=useState(false)
  const [recentCompany,rememberCompany]=useState<string>()
  const [homeScope,scopeTo]=useState('enterprise')
  const [homeGroups,setGroups]=useState<import('../domain/home-scope').HomeGroup[]>([])
  const [directory,setDirectory] = useState<Directory>({companies:[],adoptions:[]})
  const [ready, setReady] = useState(sample)
  const [firstProcedure, holdWelcome] = useState(false)
  const [error, warn] = useState('')
  const [refresh, reload] = useState(0)
  const [view, setView] = useState<View>(initial)
  const [tour, teach] = useState(sample && new URLSearchParams(location.search).has('tour'))
  const [create, setCreate] = useState('')
  const [cadence, change] = useState<Cadence>('Recurring')
  const [planning, planDeployment] = useState<{initial?:Choice} | false>(false)
  function deploymentDesign(p:ManagedProcess) {
    const companyId=companyOf(p)
    const profile=directory.companies.find(c=>c.id===companyId)
    return {process:p,blueprint:blueprints.find(b=>b.id===p.blueprintId),
      company:label(p),companyId,companyVersion:profile?.version,entity:profile?.entity,origin:data.origins?.[p.blueprintId]}
  }
  const [draft, setDraft] = useState(0)
  const [score, setScore] = useState(false)
  const [sessions, remember] = useState<Record<string, OutcomeSession>>({})
  const [libraryView, showLibraryView] = useState<Starter | 'templates' | ReturnType<typeof readCompanyFile>>()
  const [busy, lock] = useState(false)
  const [result, report] = useState<ReturnType<typeof rehearsalResult>>()
  const [explain, feedback] = useState('')
  const [prior, setPrior] = useState(true)
  const [received, setReceived] = useState('8')
  const [previewId, preview] = useState<string>(()=>sample?'':history.state?.companyDrawing??'')
  const [focuses,focus]=useState<Record<string,Focus>>({})
  const [mapView,rememberMap]=useState<View>()
  const [paused,pause]=useState<{view:View;result:typeof result;received:string;prior:boolean}>()
  const [navPreference,setCompactNav]=useState<boolean>()
  const startingCompany=!sample && ready && view.page==='Home' && !view.company && !view.homeLibrary && !directory.companies.length
  const compactNav=navPreference??startingCompany
  const [collapsed,collapse]=useState(false)
  const [recovery, recover] = useState<{ pending: boolean; operation?: string; busy?: boolean; name?: string; url?: string; reference?: string }>()
  const [checkingRecovery, setCheckingRecovery] = useState(false)
  const [returnView, setReturnView] = useState<View>()
  const { page, area, id, tab, search, mode, gap } = view
  const { processes:records, blueprints } = data
  const companyOf = (p:ManagedProcess)=>directory.adoptions.find(a=>a.processId===p.id)?.companyId ?? 'shared'
  const label = (p:ManagedProcess)=>{
    const c=directory.companies.find(x=>x.id===companyOf(p))
    return c?companyLabel(c):directory.adoptions.some(a=>a.sourceId===p.id)?'Shared':'Unassigned'
  }
  function compare(p:ManagedProcess,b:Blueprint){
    return <><WhatIf key={JSON.stringify([companyOf(p),p.id,p.version,b.id,b.version])} p={p} b={b} company={sample?'Northwind':label(p)} companyId={sample?undefined:companyOf(p)}/>{invoiceComparison(p,b)}</>
  }
  function invoiceComparison(p:ManagedProcess,b:Blueprint){
    if(!sample && companyOf(p)==='shared' && ['procure-to-pay-invoice-review','procure-to-pay-invoice-review-strict'].includes(p.id))
      return <InvoiceAlternative key={p.id+'-'+p.version+'-'+b.version} process={p} blueprint={b} records={records} visit={({process,blueprint})=>{
        setData(old=>({...old,processes:[...old.processes.filter(r=>r.id!==process.id),process],blueprints:[...old.blueprints.filter(r=>r.id!==blueprint.id),blueprint]}))
        open(process,'Blueprint')
      }}/>
    return <InvoiceLab company={companyOf(p)} key={p.id+'-'+b.version} p={p} b={b} c={data.origins?.[b.id]?.collection??(sample&&p.id===invoiceId?invoiceCollection():undefined)}
      sample={sample} shared={records.filter(x=>x.blueprintId===b.id).length>1}
      onSaved={saved=>setData(old=>({...old,blueprints:old.blueprints.map(x=>x.id===saved.id?saved:x)}))}/>
  }
  function strategyLink(p:ManagedProcess,b:Blueprint,step?:string){
    if(!b.nodes.length)return null
    return <StrategyLink key={p.id} p={p} b={b} company={sample?'Northwind':label(p)} plans={plans} directory={directory} records={records} label={label} sample={sample} step={step??focuses[p.id]?.step}
      save={async plan=>{
        const saved=sample?{...plan,version:plan.version+1}:await requestJson<Strategy>('/api/strategy',{method:'POST',body:JSON.stringify(plan)})
        setPlans(old=>[...old.filter(x=>x.processId!==saved.processId),saved])
      }}
      jump={node=>{trail(p).update({step:node,flow:false,lens:undefined}); preview(p.id);go({page:'Portfolio',company:sample?'':companyOf(p),area:p.businessArea,mode:'Map'})}}/>
  }
  const angles=useRef(new Map<string,number>())
  const [traceReturn,rememberTrace]=useState<TraceReturn>()
  type Place = { company:string; process:string; blueprint:string }
  const [recentProcess,rememberProcess]=useState<Place>()
  const [recentError,recentWarning]=useState(false)
  const writes=useRef(Promise.resolve())
  const selectedId = page==='Home' && view.layer==='Processes' ? view.homeProcess : page==='Processes' ? id : ''
  const selectedCopy = !sample && ready && !view.homeLibrary && !view.returning && view.company
    ? directory.adoptions.find(a=>a.processId===selectedId && a.companyId===view.company) : undefined
  const openedCompany=!sample && ready && page==='Home' && !view.homeLibrary && !view.returning &&
    directory.companies.some(c=>c.id===view.company) ? view.company : undefined
  const locationKey = selectedCopy
    ? JSON.stringify({company:selectedCopy.companyId, process:selectedCopy.processId, blueprint:selectedCopy.blueprintId})
    : openedCompany && JSON.stringify({company:openedCompany})
  function keep(selection:Place|{company:string}|null) {
    const pending=writes.current.then(async()=>{
      await requestJson('/api/recent-design',{method:'POST',body:JSON.stringify({selection})})
    })
    writes.current=pending.catch(()=>{})
    return pending
  }
  useEffect(()=>{
    if(sample)return
    let active=true
    const pending=writes.current
    void requestJson<{selection:Place|null;company?:string}>('/api/recent-design').then(({selection,company})=>{
      if(active && pending===writes.current) {
        rememberProcess(selection??undefined)
        rememberCompany(company)
      }
    }).catch(()=>{})
    return ()=>{active=false}
  },[sample])
  useEffect(()=>{
    if(!locationKey)return
    const selection:Place|{company:string}=JSON.parse(locationKey)
    void keep(selection).then(()=>{
      recentWarning(false)
      rememberCompany(selection.company)
      if('process' in selection)rememberProcess(selection)
    }).catch(()=>{
      rememberCompany(selection.company)
      if('process' in selection)rememberProcess(selection)
      recentWarning(true)
    })
  },[locationKey])
  function forgetDesign() {
    void keep(null).then(()=>{rememberProcess(undefined);rememberCompany(undefined);recentWarning(false)}).catch(()=>recentWarning(true))
  }
  const [directoryChoice,chooseDirectory]=useState<DirectoryChoice>()
  const [flatCompany,showFlat]=useState('')
  const processes = view.company ? records.filter(p=>companyOf(p)===view.company) : records
  const shared = records.filter(p=>companyOf(p)==='shared')
  const templates = blueprints.filter(b=>!directory.adoptions.some(a=>a.blueprintId===b.id))
  const process = processes.find(p => p.id === id)
  const blueprint = blueprints.find(b => b.id === process?.blueprintId)
  const flow = process?.workflows.find(w => w.url === view.workflow)
  const rows = processes.filter(p => (!area || p.businessArea === area) && (!gap || !p.workflows.length) &&
    [p.name, p.ownerRole, p.businessArea, label(p), ...plans.filter(s=>s.processId===p.id).flatMap(s=>[s.objective,s.capability,...s.assignments.flatMap(a=>[a.owner,a.contribution])]), ...p.workflows.map(w => w.name), ...(blueprints.find(b=>b.id===p.blueprintId)?.nodes.flatMap(n=>[n.label,n.lane])??[])].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const areas = summarizeAreas(rows)
  const workflows = rows.flatMap(p => p.workflows.map(w => ({ p, w })))
  const roles = rows.flatMap(p => agents(p).map(n => ({ p, n })))
  const stage = !id ? area ? 1 : 0 : tab === 'Outcomes' ? 7 : flow ? result ? 6 : 5 : tab === 'Workflows' ? 4 : tab === 'Blueprint' ? 3 : 2
  const active = tour && !paused && !create && !draft && (id ? id === invoiceId && tab !== 'Agents' : area ? area === 'Source to pay' : page === 'Portfolio')
  function trail(p:ManagedProcess):Trail {
    const term=search.trim().toLowerCase()
    const match=term?plans.find(s=>s.processId===p.id)?.assignments.find(a=>(a.owner+' '+a.contribution).toLowerCase().includes(term))?.stepId??blueprints.find(b=>b.id===p.blueprintId)?.nodes.find(n=>(n.label+' '+n.lane).toLowerCase().includes(term))?.id:undefined
    const update=(patch:Focus)=>focus(all=>({...all,[p.id]:{...all[p.id],...patch}}))
    return {...focuses[p.id],step:focuses[p.id]?.step??match,update,implementation:step=>{
      update({step})
      open(p,'Workflows')
    }}
  }
  function revisionKey(p:ManagedProcess){
    return designKey(companyOf(p),p,blueprints)
  }
  function browseFromCompany():LibraryOrigin|undefined {
    if (sample || !view.company) return
    if (view.homeLibrary) return view.libraryOrigin
    const selected=records.find(p=>p.id===(view.id || view.homeProcess) && companyOf(p)===view.company)
    return {company:view.company,process:selected?.id ?? '',revision:selected?revisionKey(selected):'',
      stage:view.stage,layer:view.layer}
  }
  function returnToCompany(company:string) {
    if (busy) return
    const origin=view.libraryOrigin
    if (!origin || origin.company!==company) return go({page:'Home',company})
    go({page:'Home',company,returning:origin})
    warn('')
    reload(x=>x+1)
  }
  // Read the current navigation when the workspace request finishes. A late
  // response must never move someone back from a different page.
  const focusReturn=useRef<View | undefined>(undefined)
  const finishReturn=useEffectEvent((request:number,dir:Directory,processes:ManagedProcess[],designs:Blueprint[])=>{
    const origin=view.returning
    if(request!==refresh || !origin || page!=='Home' || view.company!==origin.company) return
    const company=origin.company
    const available=dir.companies.some(c=>c.id===company)
    const selected=available && dir.adoptions.some(a=>a.processId===origin.process && a.companyId===company)
      ? processes.find(p=>p.id===origin.process && designs.some(b=>b.id===p.blueprintId)) : undefined
    const changed=!!origin.process && (!selected || designKey(company,selected,designs)!==origin.revision)
    const next:View={...start,page:'Home',company:available?company:'',homeProcess:selected?.id ?? '',
      layer:changed || !available?'Processes':origin.layer,stage:changed || !available?'Design':origin.stage}
    if(changed || !available)rememberTrace(undefined)
    if(changed) {
      focus(old=>({...old,[origin.process]:{}}))
      setModelSelection({term:'',processId:selected?.id ?? ''})
    }
    if(!available) feedback('This company is no longer available. Choose another company.')
    else if(changed) feedback(selected?'This design changed. Review the current revision before continuing.':
      'This process is no longer available in this company. Choose another process.')
    history.replaceState({...history.state,composer:next},'',location.href)
    focusReturn.current=next
    setView(next)
  })
  useEffect(()=>{
    if(!focusReturn.current) return
    const match=focusReturn.current===view
    focusReturn.current=undefined
    if(match) document.querySelector<HTMLElement>(!view.company ? '.studio-home button' :
      view.layer==='Processes' && view.homeProcess ? '.studio-home .process-stages button[aria-pressed=true]'
      : '.model-desk .desk-layers button[aria-current=true]')?.focus()
  },[view])
  function returnMap(p:ManagedProcess){
    if (view.homeOrigin) {
      if(traceReturn && traceReturn.process===p.id && traceReturn.company===companyOf(p)){
        go({page:'Home',company:traceReturn.company,returning:{company:traceReturn.company,process:p.id,
          revision:view.homeRevision,stage:view.stage,layer:view.layer}})
        warn('')
        reload(x=>x+1)
        return
      }
      const unchanged=view.homeRevision===revisionKey(p)
      if(!unchanged) rememberTrace(undefined)
      if(!unchanged) focus(old=>({...old,[p.id]:{}}))
      const returnToObject=unchanged && directoryChoice?.company===companyOf(p) && directoryChoice.item.startsWith('object:')
      go({page:'Home',company:companyOf(p)==='shared'?view.homeTarget:companyOf(p),homeLibrary:companyOf(p)==='shared',homeProcess:returnToObject?'':p.id,libraryOrigin:view.libraryOrigin,
        stage:unchanged?view.stage:'Design',layer:unchanged?view.layer:'Processes'},unchanged && modelVisit?'return':undefined)
      if(!unchanged) feedback('This design changed. Review the current revision before continuing.')
      return
    }
    preview(p.id)
    const prior=mapView && (!mapView.area || mapView.area===p.businessArea) && (!mapView.company || mapView.company===companyOf(p))?mapView:undefined
    go({...prior,page:'Portfolio',company:prior?.company??view.company,mode:'Map',drawing:false})
  }
  const stepCompany=process && !sample ? directory.companies.find(c=>c.id===companyOf(process)) : undefined
  const selectedStep=blueprint?.nodes.find(n=>n.id===focuses[id]?.step)
  const method=blueprint && selectedStep ? participation(blueprint,data.origins?.[blueprint.id]?.collection,cadence).get(selectedStep.id)?.method:undefined
  const scope = process && blueprint ? { process: { id, version: process.version }, blueprint: { id: blueprint.id, version: blueprint.version } } : {}
  const sessionKey = JSON.stringify(scope)
  function agents(p: ManagedProcess) { return blueprints.find(b => b.id === p.blueprintId)?.nodes.filter(n => n.kind === 'agent') ?? [] }
  useEffect(() => {
    if (sample) return
    let cancelled = false
    void requestJson<NonNullable<typeof recovery>>('/api/guide/recovery').then(value=>{ if(!cancelled) recover(value) })
      .catch(()=>{ if(!cancelled) recover({pending:true}) })
    void Promise.all([requestJson<BootstrapData>('/api/bootstrap'), requestJson<ManagedProcess[]>('/api/process-catalog'),requestJson<Directory & {groups:typeof homeGroups}>('/api/companies?include=groups'),requestJson<Strategy[]>('/api/strategy')]).then(([boot, records, directory,loadedPlans]) => {
      if (cancelled) return
      setGroups(directory.groups??[])
      setDirectory({companies:directory.companies,adoptions:directory.adoptions})
      setPlans(loadedPlans)
      const processes=organizationRecords(records,boot.blueprints)
      setData({ processes, blueprints: boot.blueprints, origins:boot.origins, mode: boot.capabilities.mode })
      finishReturn(refresh,directory,processes,boot.blueprints)
      setReady(true)
      warn('')
    }).catch(() => { if (!cancelled) warn('Could not load the local workspace. Check that Composer is running.') })
    return () => { cancelled = true }
  }, [sample, refresh])
  // Browser Back and the model button must both recheck the pinned designs.
  const checkTraceReturn=useEffectEvent((destination:View):View=>{
    if(destination.page!=='Home' || !view.homeOrigin || !matchesTrace(traceReturn,destination))return destination
    return {...destination,returning:{company:destination.company,process:destination.homeProcess,
      revision:view.homeRevision,stage:destination.stage,layer:destination.layer}}
  })
  useEffect(() => {
    const back = () => {
      const restored=checkTraceReturn(history.state?.composer ?? initial())
      rememberTrace(old=>(restored.returning || restored.homeOrigin) && matchesTrace(old,restored)?old:undefined)
      if(restored.returning) reload(x=>x+1)
      planDeployment(false); holdWelcome(false); setView(restored); setDraft(0); setCreate(''); report(undefined)
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => { if (busy) { e.preventDefault(); e.returnValue = true } }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [busy])
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('.pf aside nav')
    if (!nav) return
    function revealPage() {
      if (!nav || nav.scrollWidth <= nav.clientWidth) return
      const selected = nav.querySelector<HTMLElement>('[aria-current="page"]')
      if (!selected) return
      const frame = nav.getBoundingClientRect()
      const item = selected.getBoundingClientRect()
      if (item.left < frame.left || item.right > frame.right)
        nav.scrollLeft += item.left - frame.left - (frame.width - item.width) / 2
    }
    const observer = new ResizeObserver(revealPage)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [page, ready, view.drawing])
  useEffect(() => {
    if (ready) document.title = (process?.name ?? (page === 'Portfolio' ? 'Process portfolio' : page)) + ' · Company Composer'
  }, [ready, page, process])

  useEffect(() => {
    if (!active) return
    const frame = requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>('.pf [data-focus=true]')
      if (target && target.getBoundingClientRect().bottom > innerHeight) target.scrollIntoView({ block:'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [active,stage])
  function go(next: Partial<View>, source?: ModelPlace | 'return') {
    if (busy) return
    planDeployment(false)
    if (source !== 'return') visitModel(source && modelOrigin(source))
    feedback('')
    if (next.id !== id) change('Recurring')
    const v = { ...start, company:view.company, ...next }
    rememberTrace(old=>view.homeOrigin && matchesTrace(old,v)?old:undefined)
    setDraft(0)
    report(undefined)
    if(!view.id)rememberMap(['Portfolio','Processes'].includes(page)?view:undefined)
    if(active && !paused && (v.id ? v.id!==invoiceId||v.tab==='Agents' : !['Portfolio','Processes'].includes(v.page)||!!v.area&&v.area!=='Source to pay'))pause({view,result,received,prior})
    history.replaceState({composer:view},'',location.href)
    history.pushState({ composer: v }, '', location.href)
    setView(v)
    const pickingRoom = page==='Home' && v.page==='Home' && v.company===view.company && !!view.company &&
      !view.homeLibrary && !v.homeLibrary && v.homeProcess && view.layer==='Processes' && v.layer==='Processes'
    if(!pickingRoom) document.querySelector('.pf-main')?.scrollTo(0, 0)
  }
  function open(p: ManagedProcess, t: Tab = 'Overview', w?: WorkflowLink, source?: ModelPlace) {
    const resume=view.homeOrigin && p.id===id
    go({libraryOrigin:page==='Home'||resume?view.libraryOrigin:undefined,homeTarget:page==='Home'?view.company:view.homeTarget,homeOrigin:(page==='Home'||resume) && !sample,
      layer:view.layer,stage:view.stage,homeRevision:resume?view.homeRevision:revisionKey(p),
      company:sample?'':companyOf(p), page:'Processes',area:p.businessArea,id:p.id,drawing:t==='Blueprint',tab:t,workflow:w?.url ?? ''},
      source ?? (resume && modelVisit?'return':undefined))
  }
  function choose(name: string) { go(sample?{page:'Processes',area:name,mode:'List'}:{page:'Portfolio',area:name,search,gap,mode:'Map'}) }
  function trial() { report(invoiceRehearsal(prior, 10, received === '' ? NaN : Number(received))) }
  function tourStep(n: number) {
    const ap = processes.find(p => p.id === invoiceId)!
    if (n === 0) go(start)
    else if (n === 1) choose(ap.businessArea)
    else if (n === 6 && flow) trial()
    else if (n === 6) { open(ap, 'Workflows', ap.workflows[0]); report(rehearsalResult()); setPrior(true) }
    else open(ap, n === 2 ? 'Overview' : n === 3 ? 'Blueprint' : n === 7 ? 'Outcomes' : 'Workflows', n === 5 ? ap.workflows[0] : undefined)
  }
  function visitSample() {
    collapse(false)
    pause(undefined)
    if (!sample) location.assign('?view=portfolio&org=sample&tour=1')
    else { setReturnView(view); teach(true); go(start) }
  }
  function finishTour() { teach(false); go(returnView ?? start);pause(undefined) }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    const text = (key: string) => String(values.get(key) ?? '').trim()
    const b = blueprints.find(item => item.id === text('blueprint'))
    if (!b || !text('name') || !text('area') || !text('owner')) return
    lock(true)
    try {
      const p: ManagedProcess = { id: 'process-' + crypto.randomUUID(), version: 1, name: text('name'), businessArea: text('area'),
        ...(b.bpc && text('area') === b.bpc.bpcAreaTitle ? { bpc:b.bpc } : {}),
        ownerRole: text('owner'), blueprintId: b.id, workflows: [], outcome: { description: text('goal') || b.summary.slice(0, 480), metric: text('metric') || 'Minutes per review', direction: 'reduce' } }
      const saved = sample ? p : await requestJson<ManagedProcess>('/api/process-catalog', { method: 'POST', body: JSON.stringify(p) })
      setData(current => ({ ...current, processes: [...current.processes, saved] }))
      setCreate('')
      setView(destination && (page==='Business Process Catalog'||page==='Blueprint library')
        ? {...start,page:'Home',company:destination.id,homeLibrary:true,homeProcess:saved.id}
        : { ...start, page: 'Processes', id: saved.id, area: saved.businessArea })
    } catch { warn('The process could not be saved. Check the workspace before trying again.'); setCreate('') }
    finally { lock(false) }
  }
  function updated(p: ManagedProcess) {
    setData(current => ({ ...current, processes: current.processes.map(x => x.id === p.id ? p : x) }))
  }
  function addSampleDraft() {
    if (!sample || !process || !blueprint) return
    const w = sampleLink(process.name + ' · Draft ' + (process.workflows.length + 1), blueprint.version, 1000 + processes.flatMap(p => p.workflows).length)
    updated({ ...process, workflows: [...process.workflows, w] })
    teach(false)
    open(process, 'Workflows', w)
  }
  const companies = (focus?:ManagedProcess) => <Companies origins={data.origins} directory={directory} companyId={view.company} records={records} designs={blueprints}
    focus={focus} disabled={busy} refresh={()=>reload(x=>x+1)} select={company=>go({company,page:page==='Home'?'Home':'Portfolio'})}
    open={(p,c)=>go({company:c ?? companyOf(p),page:'Processes',id:p.id,area:p.businessArea})}/>
  const newButton = <button className={page==='Portfolio' && !records.length ? undefined : "pf-primary"} onClick={() => setCreate('new')} disabled={!ready || busy}><Plus size={17}/>New process</button>
  // The first save populates the map. Keep its launching panel mounted until
  // the user opens the saved design or closes the procedure guide.
  const welcome = page === 'Portfolio' && ready && !sample && (firstProcedure ||
    (!records.length && !error && !recovery?.pending && !localStorage.getItem('composer.activeCheck')))
  const destination=!sample && directory.companies.find(c=>c.id===view.company)
  function reviewShared(p:ManagedProcess) {
    if(destination && companyOf(p)==='shared') go({page:'Home',company:destination.id,homeLibrary:true,homeProcess:p.id})
    else open(p,'Blueprint')
  }
  function savedShared(p:ManagedProcess) {
    reload(x=>x+1)
    reviewShared(p)
  }
  const guide = !sample && <ProcessGuide destination={destination?companyLabel(destination):undefined} onOpenChange={welcome ? holdWelcome : undefined} areas={[...new Set(records.map(p=>p.businessArea))].sort()} onRefresh={() => reload(x => x + 1)} demo={visitSample} blueprint={id => {
    const saved = records.find(p => p.id === id)
    return saved && blueprints.some(b => b.id === saved.blueprintId) ? () => reviewShared(saved) : undefined
  }}/>
  function purpose(p:ManagedProcess, earlier=false) {
    const b=blueprints.find(item=>item.id===p.blueprintId)
    return earlier ? <small>Earlier revision · Current targets do not apply.</small> :
      <ProcessPurpose p={p} b={b} plan={plans.find(s=>s.processId===p.id)}/>
  }
  function byProcess(p:ManagedProcess) {
    const flows=page==='Workflows'
    const steps=flows?[]:agents(p)
    if(!(flows?p.workflows.length:steps.length))return null
    const version=blueprints.find(b=>b.id===p.blueprintId)?.version
    return <div className="pf-purpose" key={p.id}>
      <small>{sample?'Northwind · Sample':label(p)} · {p.businessArea}</small>
      <h3>{p.name}</h3>
      {purpose(p,flows&&!p.workflows.some(w=>w.blueprintVersion===version))}
      <button className="pf-link" onClick={()=>open(p,'Outcomes')}>Review outcomes <ArrowRight/></button>
      <button className="pf-link" onClick={()=>{setModelSelection({term:'',processId:p.id});go({page:'Company model',company:sample?'':companyOf(p)})}}>Company model <ArrowRight/></button>
      {flows?p.workflows.map(w=>workflowRow(p,w)):steps.map(n=>roleRow({p,n}))}
    </div>
  }
  function linkExisting(current?: ManagedProcess) {
    return <MapExistingWorkflow key={JSON.stringify([view.company,current?.id,current?.version])}
      created={current ? undefined : p=>{reload(x=>x+1);open(p,'Blueprint')}}
      fromProcess={!!current} inspect={(p,w)=>open(p,'Workflows',w)}
      targets={(current?[current]:processes).map(p => ({ process:p, company:label(p), companyId:companyOf(p), revision:blueprints.find(b=>b.id===p.blueprintId)?.version }))}
      saved={p=>{
        setData(old=>({...old, processes:old.processes.map(r=>r.id===p.id?p:r)}))
        open(p,'Workflows')
      }}/>
  }
  const workflowRow = (p: ManagedProcess, w: WorkflowLink) => <button key={p.id + w.url} data-focus={active && stage === 4 && w === process?.workflows[0]} className="pf-row" onClick={() => open(p, 'Workflows', w)}>
    <Workflow/><span><strong>{w.name}</strong><small>{!sample && label(p)+' · '}{p.name} · Blueprint v{w.blueprintVersion}{w.blueprintVersion!==blueprints.find(b=>b.id===p.blueprintId)?.version && ' · Current targets unconfirmed'}</small></span><em>{w.lifecycle}</em><ChevronRight/></button>
  const processRow = (p: ManagedProcess) => <button className="pf-row" data-focus={active && stage === 1 && p.id === invoiceId} key={p.id} onClick={() => open(p)}>
    <FileText/><span><strong>{p.name}</strong><small>{!sample && label(p)+' · '}{p.businessArea} · {p.ownerRole}</small></span>
    <em>{p.workflows.length ? qty(p.workflows.length, 'workflow link') : 'No workflow link'}</em><ChevronRight/></button>
  const roleRow = ({ p, n }: typeof roles[number]) => {
    const b=blueprints.find(item=>item.id===p.blueprintId)
    const assignment=b&&plans.find(s=>currentStrategy(s,p,b))?.assignments.find(a=>a.stepId===n.id)
    return <details className="pf-role" key={p.id + n.id}><summary><Bot size={19}/> {n.label} · {n.lane}
      {assignment?.contribution && <small>{assignment.contribution}</small>}</summary>
    {assignment?.quality && <p>Quality target · {assignment.quality}</p>}
    {assignment?.owner && <small>Accountable · {assignment.owner}</small>}
    <p>{n.description}</p><button onClick={() => {trail(p).update({step:n.id});open(p, 'Blueprint')}}>{!sample && label(p)+' · '}{p.name} <ArrowRight/></button></details>
  }
  const noRows = <p className="pf-muted">{processes.length ? 'No matches. Try another search or clear the filters.' : 'Add your first process or explore the sample organization.'}</p>
  const filters = <div className="pf-tools"><label><Search/><input aria-label="Search portfolio" placeholder="Search processes, owners or steps" value={search} onChange={e => {focus(old=>Object.fromEntries(Object.entries(old).map(([key,value])=>[key,{...value,step:undefined}])));setView({ ...view, search: e.target.value })}}/></label>
    <select aria-label="Business area" value={area} onChange={e => setView({ ...view, area: e.target.value })}><option value="">All business areas</option>{summarizeAreas(processes).map(a => <option key={a.name}>{a.name}</option>)}</select>
    {['Portfolio','Processes'].includes(page) && <button aria-pressed={gap} onClick={() => setView({ ...view, gap: !gap })}>Without workflows</button>}
    {['Portfolio','Processes'].includes(page) && <div className="pf-tabs" aria-label="Portfolio view">
      {([['Map',Network],['Cards',LayoutGrid],['List',List]] as const).map(([label,Icon]) => <button key={label} aria-pressed={mode===label} onClick={() => setView({ ...view,mode:label })}><Icon/>{label}</button>)}</div>}
    {(area || search || gap) && <button onClick={() => setView({ ...view, area: '', search: '', gap: false })}>Clear</button>}</div>
  const grid = <div className="pf-grid">{areas.map(a => <button key={a.name} className="pf-tile" onClick={() => choose(a.name)} data-focus={active && stage === 0 && a.name === 'Source to pay'}>
    <span className="pf-between"><Boxes/><ArrowRight/></span><strong>{a.name}</strong>
    <span>{a.rows.length + (a.rows.length === 1 ? ' process' : ' processes')} · {qty(a.workflows,'workflow link')}</span>
    <span className="pf-meter"><i style={{ width: 100 * a.published / a.rows.length + '%' }}/><b style={{ width: 100 * (a.rows.length - a.published - a.uncovered) / a.rows.length + '%' }}/></span>
    <small>{a.published} with published workflows · {a.uncovered} unlinked</small></button>)}</div>
  const visualProps=(p:ManagedProcess,b:Blueprint)=>({
    collection:data.origins?.[b.id]?.collection ?? (sample && p.id===invoiceId ? invoiceCollection() : undefined), workflows:p.workflows, cadence,
    scope:(sample?'Sample only':label(p))+' · '+qty(records.filter(r=>r.blueprintId===b.id).length,'process')+' using this design',
    save:async (draft:Blueprint)=>{
      const saved=sample?{...draft,version:draft.version+1}:await requestJson<Blueprint>('/api/blueprints',{method:'POST',body:JSON.stringify(draft)})
      setData(prev=>({...prev,blueprints:prev.blueprints.map(old=>old.id===saved.id?saved:old)}))
      return saved
    }
  })
  const [previewOpen, setPreviewOpen] = useState(false)
  const tryInvoice = () => go({page:'Blueprint library', invoiceExample:true})
  const starter = !sample && !records.length && blueprints.find(b=>b.id===example)
  const current = rows.find(p=>p.id===previewId) ?? (sample && rows.find(p=>p.id===invoiceId) || areas[0]?.rows[0])
  const design = blueprints.find(b=>b.id===current?.blueprintId)
  // Keep the drill-down in memory only. Never restore an asset against a different revision.
  function modelOrigin(place: ModelPlace) {
    const p=records.find(item=>item.id===place.process)
    const b=blueprints.find(item=>item.id===p?.blueprintId)
    if (p && b) return {place, company:view.company, assigned:companyOf(p),
      blueprint:b.id, version:b.version, revision:p.version}
  }
  const visited=records.find(p=>p.id===modelVisit?.place.process)
  const sameDesign=modelVisit && visited && companyOf(visited)===modelVisit.assigned &&
    visited.version===modelVisit.revision && visited.blueprintId===modelVisit.blueprint &&
    blueprints.some(b=>b.id===modelVisit.blueprint && b.version===modelVisit.version)
  const modelBack = !view.homeOrigin && modelVisit && visited && (process ?? current)?.id===visited.id &&
    (sample || view.company===modelVisit.assigned) &&
    <button className="pf-link" disabled={busy} onClick={()=>{
      const company=modelVisit.company
      go({page:'Company model',company},'return')
      if(!sameDesign) {
        visitModel(undefined)
        setModelSelection({term:'',processId:''})
        feedback('This design changed. Choose the current revision in the company model.')
      }
    }}><ArrowLeft/>Back to company model</button>
  const goal=plans.find(s=>s.processId===current?.id)
  const participant=goal?.assignments.find(a=>a.stepId===trail(current).step)
  const mapHome=!welcome && page==='Portfolio' && mode==='Map' && !id && !!current && ready && !sample
  const subject = mapHome ? current : tab==='Blueprint' ? process : undefined
  const sheet = mapHome ? design : blueprint
  const companyDrawing = !sample && view.drawing && subject && companyOf(subject)!=='shared' ? subject.id : undefined
  useEffect(()=>{
    if(!ready||sample)return
    history.replaceState({...history.state,companyDrawing},'',location.href)
  },[ready,sample,companyDrawing,view])
  if (view.drawing && subject && sheet?.nodes.length && !sample && !create && !draft && !error &&
      !recovery?.pending && !localStorage.getItem('composer.activeCheck')) {
    return <main className="pf drawing-room">
      <h1 className="sr-only">Process diagram · {subject.name}</h1>
      <ProcessDiagram key={subject.id} trail={trail(subject)} blueprint={sheet} {...visualProps(subject,sheet)}
        workspace={{processId:subject.id,company:companyOf(subject),processVersion:subject.version,strategy:<>{strategyLink(subject,sheet)}{compare(subject,sheet)}</>,
          backLabel:view.homeOrigin?'Back to model':undefined,
          back:()=>{if(mapHome){preview(subject.id);go({...view,drawing:false})}else returnMap(subject)},
          details:()=>mapHome?open(subject):go({...view,drawing:false}),
          title:<div className="sheet-title">
            <small><button className="map-crumb" onClick={()=>{preview(subject.id);go({company:companyOf(subject)})}}>{label(subject)}</button> / <button className="map-crumb" onClick={()=>{preview(subject.id);choose(subject.businessArea)}}>{subject.businessArea}</button></small>
            {rows.length>1 ? <select aria-label="Switch process" value={subject.id} onChange={e=>{
              const next=rows.find(p=>p.id===e.target.value)
              if(next) {if(mapHome) preview(next.id); else open(next,'Blueprint')}
            }}>{areas.map(a=><optgroup label={a.name} key={a.name}>{a.rows.map(p=>
              <option key={p.id} value={p.id}>{p.name} · {label(p)}</option>)}</optgroup>)}</select>
            : <strong title={subject.name}>{subject.name}</strong>}
          </div>
        }}/>
    </main>
  }
  const actions=<div className="pf-actions">{!sample && records.length>0 && <button onClick={visitSample}><Compass/>Explore Northwind</button>}{newButton}</div>
  const totals=<p>{qty(areas.length,'business area')} · {qty(rows.length,'process')} · {qty(workflows.length,'workflow link')} · {qty(roles.length,'agent step')}</p>
  const covered=rows.filter(p=>p.workflows.some(w=>w.lifecycle==='published' && w.blueprintVersion===blueprints.find(b=>b.id===p.blueprintId)?.version)).length
  const map = current && <div className="pf-map" data-folded={collapsed}>
    <section id="process-areas" tabIndex={-1} className="area-tree" aria-label="Processes by business area">
      {(mapHome||sample) && <div className="map-totals">{mapHome&&<h1>Process portfolio</h1>}<strong>{covered} of {rows.length} with published flows</strong><progress aria-label="Published coverage" value={covered} max={rows.length}/><small>Current revisions · {rows.filter(p=>!p.workflows.length).length} unlinked</small></div>}
      {areas.map(a=><div key={a.name}>
        <button className="area-heading" onClick={()=>choose(a.name)} data-focus={active && stage===0 && a.name==='Source to pay'}>
          <span>{a.name}</span><small>{a.rows.length}</small><ChevronRight/>
        </button>
        {a.rows.map(p=><Fragment key={p.id}><button aria-pressed={p.id===current.id} onClick={()=>preview(p.id)}>
          <span><span>{p.name}</span><small>{!sample && label(p)+' · '}{qty(p.workflows.length,'workflow link')}</small></span>
        </button>
        {!sample && current.id===p.id && <a className="pf-skip" href="#workflow-actions" onClick={jumpToSection}>Skip to workflow actions</a>}
        </Fragment>)}
      </div>)}
    </section>
    <section className="map-preview">
      <div className="pf-between">
        <div className="map-heading">
          {modelBack}
          <small><button className="map-crumb" aria-expanded={!collapsed} onClick={()=>collapse(!collapsed)}>{collapsed?'Show areas':'Hide areas'}</button> · <button className="map-crumb" onClick={()=>go({company:sample?'':companyOf(current)})}>{sample?'Northwind':label(current)}</button> / <button className="map-crumb" onClick={()=>choose(current.businessArea)}>{current.businessArea}</button></small>
          <h2>{current.name}</h2><small>{current.ownerRole} · {design?'v'+design.version+' · '+design.reviewStatus:'No blueprint'}</small>
        </div>
        <div className="pf-actions">{design && <>{strategyLink(current,design)}{compare(current,design)}</>}<button onClick={()=>open(current)}>Open process <ArrowRight/></button>
      {design && !sample && design.nodes.length>0 && !recovery?.pending && !error && !localStorage.getItem('composer.activeCheck') && <button className="pf-primary" onClick={()=>mapHome?go({...view,drawing:true}):open(current,'Blueprint')}><Network/>Open blueprint</button>}</div></div>
      {goal && <div className="strategy-strip"><Target/><span>{goal.objective}</span><strong>{goal.metric} · {goal.target} · {goal.period}</strong>
        {trail(current).step && <span>Accountable · {participant?.owner||'Unassigned'}</span>}</div>}
      {design && <ProcessDiagram key={current.id} trail={trail(current)} blueprint={design} {...visualProps(current,design)} save={sample?visualProps(current,design).save:undefined}/>}
      <div className="pf-tools" id="workflow-actions" tabIndex={-1} role="group" aria-label={current.name+" workflow actions"}>
        <button onClick={()=>open(current,'Workflows')}><Workflow/>{qty(current.workflows.length,'workflow link')}</button>
        <button onClick={()=>open(current,'Agents')}><Bot/>{qty(agents(current).length,'agent step')}</button>
        <button onClick={()=>{open(current,'Workflows');setDraft(1)}}><Plus/>Create workflow</button>
      </div>
    </section>
  </div>
  function jumpToSection(event: React.MouseEvent<HTMLAnchorElement>){
    const target=document.getElementById(event.currentTarget.hash.slice(1))
    event.preventDefault()
    if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'})}
  }
  const settingsPage=['Settings','Connections','Diagnostics'].includes(page)
  const catalogRoute=page==='Business Process Catalog'
  const inLibrary=page==='Blueprint library'||catalogRoute
  const inDesk=!!destination && (inLibrary || settingsPage)
  const settings=settingsPage && <>
          <div className="settings-heading"><div role="group" aria-label="Settings sections" className="settings-sections">
            {(['Settings','Connections','Diagnostics'] as const).map(section=>
              <button key={section} type="button" aria-pressed={page===section} onClick={()=>{if(page!==section)go({page:section,libraryOrigin:view.libraryOrigin})}}>
                {section==='Settings'?'Appearance':section}
              </button>)}
          </div><InstalledVersion/></div>
          {page === 'Settings' && <><Appearance/>
            <article><details>
              <summary>About Company Composer</summary>
              <p>Design a company, map its processes and adapt shared blueprints in one workspace.</p>
              <p><a href="https://companycomposer.com/" target="_blank" rel="noreferrer">Company Composer ↗</a>
                {' · '}<a href="https://composerblueprints.com/#explorer" target="_blank" rel="noreferrer">Composer Blueprints ↗</a></p>
              <p>Previously Blueprint Composer and Process Blueprint Composer. Your existing files still use the same workspace.</p>
            </details></article></>}
          {page === 'Connections' && <article><h2>Connections</h2>{sample ? <p>Connections are disabled in the sample organization.</p> : <Suspense fallback="Loading connections…"><Studio mode={data.mode} heading="h3"/></Suspense>}</article>}
          {page==='Connections' && !sample && <FinanceMapping/>}
          {page === 'Diagnostics' && <article><h2>Workspace diagnostics</h2>{sample ? <p>Exit the sample organization to check your setup.</p> : <Suspense fallback="Checking setup…"><Setup refreshToken={refresh}/></Suspense>}</article>}
  </>
  const libraryContent=inLibrary && <>
    {catalogRoute && destination && <p>Save a shared design, then review it for {companyLabel(destination)}.</p>}
            {destination && view.libraryOrigin?.company===destination.id &&
              <button className="pf-link" onClick={()=>returnToCompany(destination.id)}><ArrowLeft/>Back to {companyLabel(destination)}</button>}
            {!sample && <button className="pf-library-add" onClick={()=>go({page:'Home',company:view.company==='shared'?'':view.company,homeLibrary:true,libraryOrigin:view.libraryOrigin})}>{destination?'Add a shared process to a company':'Company blueprints and shared processes'}</button>}
            <BlueprintLibrary key={JSON.stringify([catalogRoute,search])} initialMap={catalogRoute} initialQuery={catalogRoute?search:undefined} visit={reviewShared} destination={{active:destination?destination.id:undefined,companies:directory.companies,refresh:()=>reload(x=>x+1),visit:company=>{reload(x=>x+1);go({page:'Home',company})}}} initialSummit={view.summitTour} initialInvoice={view.invoiceExample} openTemplate={showLibraryView} companyDesigns={(community,matches,pending)=>community
            ? starterKeys.filter(key=>matches(['Industry company template',starters[key].label,starters[key].reference,starters[key].template,starters[key].process,'Source to pay invoice'].join(' '))).map(key=>
              <button key={key} className="pf-row" disabled={pending || busy} onClick={()=>showLibraryView(key)}>
                <Building2/><span>{starters[key].label}<small>{starters[key].process} and invoice exception review</small></span>Preview template
              </button>)
            : matches('Company templates required optional shared processes') && <button className="pf-row" disabled={pending || busy} onClick={()=>showLibraryView('templates')}>
              <Building2/><span>Company templates<small>Group shared processes and tailor them for a company.</small></span>Browse
            </button>} guide={guide} origins={data.origins} processes={shared} blueprints={templates} sample={sample} start={setCreate} saved={savedShared}/>
  </>
  // A company keeps its explorer even when a tool or a process tab owns the canvas.
  // Shared designs may be opened from a company, but never inherit its bindings.
  const context=destination || (!sample && view.homeOrigin ? directory.companies.find(c=>c.id===view.homeTarget) : undefined)
  const deskCompany=context?.id ?? view.company
  const useDesk=!!context || page==='Home'
  const enterprise=!sample && page==='Home' && view.enterprise!==undefined && !view.company
  const companyHome=!sample && ready && !enterprise && !context && !view.company && directory.companies.length>0 &&
    (page==='Home' || settingsPage || page==='Help & tours' || inLibrary)
  const selectedRoom=process && destination ? process.id : (inDesk && view.libraryOrigin?.company===deskCompany ? view.libraryOrigin.process : view.homeProcess)
  const content=<>
        {destination && page!=='Home' && !view.homeOrigin && !inDesk && <div className="pf-between">
          {companies()}{mapHome && actions}
        </div>}
        {process && blueprint ? <>
          <div className="pf-between">
            <div>{modelBack}<button className="pf-link" onClick={()=>returnMap(process)}><ArrowLeft/>{view.homeOrigin?'Back to model':'Back to process map'}</button>
            <button className="pf-link" onClick={()=>{preview(process.id);go({company:sample?'':companyOf(process)})}}>{sample?'Northwind':label(process)}</button>
            <button className="pf-link" onClick={() => {preview(process.id);choose(process.businessArea)}}>{process.businessArea}</button></div>
            {process.bpc && <button className="pf-link" onClick={()=>go({page:'Business Process Catalog',search:process.bpc?.bpcRelease==='2026-11'?process.bpc?.bpcSequenceId??'':''})}>Catalog {process.bpc.bpcRelease} / {[process.bpc.bpcAreaTitle,process.bpc.bpcGroup,process.bpc.bpcProcess,process.bpc.bpcScenario].filter(Boolean).join(' / ')} · {process.bpc.bpcSequenceId}</button>}
          </div>
          <div className="pf-between"><h1>{process.name}</h1><div className="pf-actions">{strategyLink(process,blueprint)}{!sample && <a href={workbench({ ...scope, view:'blueprint' })}>Open blueprint editor <ArrowRight/></a>}<button className="pf-primary" disabled={busy} onClick={() => setDraft(1)}><Plus/>Create workflow</button></div></div>
          <p>{process.ownerRole} · {qty(process.workflows.length,'workflow link')} · {qty(agents(process).length,'agent step')}</p>
          <div className="pf-tabs">{tabs.map(t => <button key={t} data-focus={active && ((stage === 2 && t === 'Blueprint') || (stage === 3 && t === 'Workflows') || (stage === 6 && t === 'Outcomes'))} disabled={busy} aria-pressed={t === tab} onClick={() => open(process, t)}>{t}</button>)}</div>
          {!sample && (tab==='Overview'||tab==='Blueprint') && blueprint.nodes.length>0 && <button className="pf-primary" onClick={()=>open(process,'Blueprint')}><Network/>Open blueprint</button>}
          {(sample || recovery?.pending || error || localStorage.getItem('composer.activeCheck')) && (tab==='Overview' || tab==='Blueprint') && <ProcessDiagram key={blueprint.id} trail={trail(process)} blueprint={blueprint} {...visualProps(process,blueprint)}/>}
          {!sample && tab==='Overview' && <details className="pf-step"><summary>Step assignments</summary><ExecutionPlan collection={data.origins?.[blueprint.id]?.collection} process={process} blueprint={blueprint} owner={process.ownerRole} cadence={cadence} change={change}/></details>}
          <article>
            {tab === 'Overview' && <>{!sample && companies(process)}{!directory.adoptions.some(a=>a.processId===id) && <><small>Business goal</small><h2>{process.outcome.description}</h2></>}
              <p><Target/> {process.outcome.metric} · {process.outcome.direction}</p>
              <h3>Who does the work?</h3>
              <div className="pf-chain">{[...new Set(blueprint.nodes.map(n => n.lane))].map(lane => <button key={lane} onClick={() => {trail(process).update({step:blueprint.nodes.find(n=>n.lane===lane)?.id});open(process, 'Blueprint')}}>{lane} <ChevronRight/></button>)}</div>
              <h3>Workflows</h3>{process.workflows.map(w => workflowRow(process,w))}
              {!process.workflows.length && <p>No workflow links yet. Create a workflow from this blueprint.</p>}
              {!sample && <a href={workbench({ ...scope, view:'processes' })}>Edit process details <ArrowRight/></a>}</>}
            {tab === 'Blueprint' && <><div className="pf-between"><h2>Process steps · v{blueprint.version}</h2></div>
              {data.origins?.[blueprint.id] && <Attribution origin={data.origins[blueprint.id]}/>}
              {data.origins?.[blueprint.id]?.collection && <CollectionPanel checkStudio={!sample} owner={process.ownerRole} blueprint={blueprint} key={blueprint.id} reviewer={directory.adoptions.find(a=>a.processId===process.id)?.reviewer} metric={process.outcome.metric} collection={data.origins[blueprint.id].collection!}/>}
              <ExecutionPlan collection={data.origins?.[blueprint.id]?.collection} process={sample?undefined:process} blueprint={blueprint} owner={process.ownerRole} cadence={cadence} change={change}/></>}
            {tab === 'Agents' && <>{purpose(process)}{!sample&&<SkillEditor key={'skill-'+sessionKey} p={process} b={blueprint} origin={data.origins?.[blueprint.id]}/>} <InvoiceTask key={'invoice-'+sessionKey} p={process} b={blueprint} c={data.origins?.[blueprint.id]?.collection} sample={sample}/><CookbookTask key={'custom-'+sessionKey} process={process} blueprint={blueprint} sample={sample}/><h2>Agent responsibilities</h2>{agents(process).map(n => roleRow({ p:process,n }))}{!agents(process).length && <p>No agent steps in this blueprint.</p>}</>}
            {tab==='Workflows' && selectedStep && <div className="map-step">
              <div><small>Selected step · {selectedStep.lane}</small><strong>{selectedStep.label}</strong>
              <p>Suggested method · {method??'Unknown'}. Workflow links cover the process. Step execution is unverified.</p>
              {stepCompany && blueprint && <StepSetup key={JSON.stringify([stepCompany.id,stepCompany.version,process.id,process.version,blueprint.id,blueprint.version,selectedStep.id])}
                selection={{company:stepCompany.id,version:stepCompany.version,entity:stepCompany.entity,process:process.id,processVersion:process.version,blueprint:blueprint.id,revision:blueprint.version}}
                step={selectedStep.id}/>}</div>
              <button onClick={()=>open(process,'Blueprint')}>Return to step</button></div>}
            {tab === 'Workflows' && !flow && <><h2>Linked workflows</h2>{process.workflows.map(w => workflowRow(process,w))}
              {!process.workflows.length && <p>No workflow linked to this process.</p>}
              {!sample && <button className="pf-primary" onClick={()=>planDeployment({initial:{
                id:process.id,name:process.name,pin:deploymentPin(deploymentDesign(process)),
              }})}>Plan deployment <ArrowRight/></button>}
              {!sample && linkExisting(process)}
              {!sample && <ProcessGrouping key={JSON.stringify([process.id,process.version,companyOf(process),blueprint.version])} process={process} companyId={companyOf(process)} companyName={label(process)} blueprint={blueprint}/>}
              {!sample && <a href={workbench({ ...scope, view:'workflows' })}>Inspect run history <ArrowRight/></a>}</>}
            {tab === 'Workflows' && flow && <><button className="pf-link" onClick={() => open(process,'Workflows')}>← All linked workflows</button>
              <h2>{flow.name}</h2>{purpose(process,flow.blueprintVersion!==blueprint.version)}<p>{flow.lifecycle} · Blueprint v{flow.blueprintVersion} {flow.blueprintVersion !== blueprint.version && ' · Earlier version'}</p>
              {!sample && <WorkflowGoals key={JSON.stringify([stepCompany?.id,stepCompany?.version,process.id,process.version,blueprint.version,flow.url])}
                process={process} blueprint={blueprint} company={stepCompany} link={flow}
                outcomes={()=>open(process,'Outcomes')} model={()=>{
                  setModelSelection({term:'', processId:process.id})
                  go({page:'Company model',company:companyOf(process)})
                }}/>}
              {!sample && <WorkflowPurpose key={JSON.stringify([process.id,process.version,flow.url,blueprint.version])} process={process} link={flow} blueprint={blueprint}
                company={label(process)} companyId={companyOf(process)}
                saved={p=>{
                  setData(old=>({...old, processes:old.processes.map(r=>r.id===p.id?p:r)}))
                  if(!p.workflows.some(w=>w.url===flow.url)) open(p,'Workflows')
                }}/>}
              {!sample && stepCompany && <WorkflowBaselines key={JSON.stringify(['maps',stepCompany.id,stepCompany.version,process.id,process.version,blueprint.version,flow.url])}
                company={stepCompany} process={process} link={flow} blueprint={blueprint}/>}
              {!sample && <InspectWorkflowLink key={JSON.stringify(['inspection',process.id,process.version,flow.url,blueprint.version])} link={flow} process={process} blueprint={blueprint}/>}
              {!sample && <a href={workbench({ ...scope, blueprint: { id: blueprint.id, version: flow.blueprintVersion }, view:'workflow', workflow: studioWorkflowIdentity(flow.url) })}>View workflow and run history <ArrowRight/></a>}
              {[example,'procure-to-pay-invoice-review'].includes(blueprint.id) || process.id === 'procure-to-pay-invoice-review' ? <>
                <h3>Try a local invoice scenario</h3><p>Illustrative rules only. No system calls or approvals.</p>
                {sample && <div className="pf-invoice">
                  <div><small>Northwind · Sample invoice</small><h3>INV-1042</h3>PO 4102 · Alpine Parts</div>
                  <div><small>Ordered</small><strong>10 units</strong></div><div><small>Received</small><strong>{received || '—'} units</strong></div>
                  <div><small>Resolution note</small><strong>{prior ? 'Already filed' : 'None'}</strong></div></div>}
                <label><input type="checkbox" checked={prior} onChange={e => { setPrior(e.target.checked); report(undefined) }}/> Resolution note already exists</label>
                {!prior && <label> Units received out of 10 <input type="number" value={received} onChange={e => { setReceived(e.target.value); report(undefined) }}/></label>}
                <p><button className="pf-primary" data-focus={active && stage === 5} onClick={trial}>Run {prior ? 'duplicate' : 'receipt'} check</button></p>
                {result && <section role="status" className="pf-result"><strong>{result.title}</strong><p>{result.detail}</p><button onClick={() => open(process,'Outcomes')}>View outcomes <ArrowRight/></button></section>}</> : <p>{process.outcome.description}</p>}</>}
            {tab === 'Outcomes' && <><small>Success measure</small><h2>{process.outcome.metric}</h2>
              {sample ? <><p>Illustrative comparison · Fictional data</p>{(process.outcome.direction === 'reduce' ? ['Before · 12 minutes','Assisted · 8 minutes'] : ['Before · 60%', 'Assisted · 90%']).map((t,i) => <div key={t} className="pf-bar" style={{width:(i === 1) === (process.outcome.direction === 'reduce') ? '67%' : '100%'}}>{t}</div>)}<p>Example only. The simulation does not measure actual performance.</p></>
                : <><p>Goal · {process.outcome.direction}. Open the scorecard to review baselines and evidence.</p>
                <button onClick={() => setScore(true)}>Open outcome scorecard</button>
                <a href={workbench({ ...scope, view:'decision-lab' })}>Estimate costs and value <ArrowRight/></a></>}</>}
          </article>
        </> : id ? <p>Process unavailable. Return to the portfolio and refresh.</p> : <>
          {page==='Home' && view.returning && <p role="status">{error ?
            'Could not check the current design. Choose Refresh to try again.' : 'Checking the current company design…'}</p>}
          {!mapHome && !inDesk && page!=='Home' && <div className="pf-between"><h1 {...(inLibrary?{id:'library-heading',tabIndex:-1}:{})}>{inLibrary ? 'Blueprint library' : page === 'Portfolio' ? 'Process portfolio' : area && page === 'Processes' ? area : page==='Connections'||page==='Diagnostics' ? 'Settings' : page}</h1>
            {['Portfolio','Processes'].includes(page) && actions}</div>}
          {['Portfolio','Processes','Workflows','Agents','Insights'].includes(page) && <>
            {!mapHome && !welcome && totals}
            {!ready ? <p>Loading workspace…</p> : <>
              {welcome ? <div className="portfolio-start">
                <section className="start-feature">
                  <div>
                    <h2>Start your process map</h2>
                    <p>Ten units billed. Eight received. See what an agent can check and choose who decides what happens next. Your draft stays on this device.</p>
                    <div className="pf-actions">
                      <button className="pf-primary" onClick={tryInvoice}>Try the invoice example <ArrowRight/></button>
                      <button onClick={()=>go({page:'Blueprint library'})}>Browse blueprints</button>
                    </div>
                  </div>
                  <div className="start-sketch" aria-hidden="true">
                    <span><FileText/>Invoice received</span><ChevronRight/>
                    <span><Bot/>Check evidence</span><ChevronRight/>
                    <span><Target/>Human review</span>
                  </div>
                </section>
                <section className="start-paths" aria-label="Other ways to start">
                  <div>{guide}<p>Turn an existing document into a process draft.</p></div>
                  <div><button onClick={() => go({page:'Business Process Catalog'})}><BookOpen/>Browse catalog</button><p>Find a Dynamics 365 business process.</p></div>
                  <div><button onClick={visitSample}><Compass/>Explore Northwind</button><p>Take a guided tour with a sample company.</p></div>
                </section>
                {starter && <details className="starter-preview" onToggle={e=>setPreviewOpen(e.currentTarget.open)}><summary>Preview the invoice exception blueprint</summary>
                  {previewOpen && <>
                    <button type="button" onClick={tryInvoice}>Customize this example <ArrowRight/></button>
                    <ProcessDiagram blueprint={starter}/>
                  </>}
                </details>}
                <button className="start-connect" onClick={()=>go({page:'Connections'})}>Choose or create a Copilot Studio environment <ChevronRight/></button>
              </div> : !sample && (!records.length || localStorage.getItem('composer.activeCheck')) && page === 'Portfolio' && <section className="pf-welcome">
                <h2>Start your process map</h2><p>Explore a sample company, import a procedure or choose a process from the Dynamics 365 catalog.</p>
                <div className="pf-tools"><button className="pf-primary" onClick={() => go({page:'Business Process Catalog'})}><BookOpen/>Browse catalog</button>{guide}<button onClick={visitSample}><Compass/>Explore Northwind</button>
                </div></section>}
              {!sample && view.company && view.company!=='shared' && !processes.length && <article><h2>Bring a process into this company</h2><p>{shared.length?'Choose Use shared process above to start from an existing design.':'Create a shared process first, then select Use in a company on its overview.'}</p></article>}
              {!welcome && starter && page==='Portfolio' && <section className="starter-preview">
                <div className="pf-between"><h3>Example · Vendor invoice exceptions</h3><button onClick={()=>go({page:'Blueprint library'})}>Browse blueprints <ArrowRight/></button></div>
                <ProcessDiagram blueprint={starter}/>
              </section>}
              {processes.length > 0 && filters}
              {['Portfolio','Processes'].includes(page) && processes.length > 0 && <>
                {mode==='Cards' && <h2>Business areas</h2>}
                {!rows.length ? noRows : mode==='Cards' ? grid : mode==='Map' ? map : <article>{rows.map(processRow)}</article>}
                {mode==='Cards' && rows.length > 0 && <><h2>Process directory</h2><article>{rows.slice(0,5).map(processRow)}<button className="pf-link" onClick={() => go({ page:'Processes',mode:'List' })}>All processes <ArrowRight/></button></article></>}
              </>}
              {page==='Workflows' && <article><h2>Workflow inventory</h2>
                {!sample && linkExisting()}
                {!sample && <button className="pf-primary" onClick={() => planDeployment({})}>Plan deployment <ArrowRight/></button>}
                <p>{!sample && 'Use Link an existing workflow to find unlinked or shared workflows in Studio. '}Select a local workflow to review its process and outcomes.</p>{rows.map(byProcess)}{!workflows.length && noRows}
                <button onClick={() => go({page:'Processes',mode:'List'})}>Choose a process to create a workflow</button></article>}
              {page==='Agents' && <article><h2>Agent responsibilities by process</h2><p>Expand a step to see who is accountable and how quality is assessed.</p>{rows.map(byProcess)}{!roles.length && noRows}</article>}
              {page==='Insights' && <article><h2>Process outcomes</h2><p>Choose a process to examine outcomes and costs.</p>{rows.map(p => <button key={p.id} className="pf-row" onClick={() => open(p,'Outcomes')}><Target/><span>{p.name}<small>{!sample && label(p)+' · '}{p.outcome.metric}</small></span><em>{sample?'Sample':'Goal'}</em><ChevronRight/></button>)}{!rows.length && noRows}</article>}
            </>}
          </>}
          {!inDesk && libraryContent}
          {page === 'Company model' && !sample && ready && <div className="pf-actions">
            <button onClick={()=>go({page:'Home',company:destination?destination.id:'',homeProcess:destination && processes.some(p=>p.id===modelSelection.processId && companyOf(p)===destination.id)?modelSelection.processId:''})}>
              {destination?'Explore '+companyLabel(destination):'Choose a company to explore'} <ArrowRight/>
            </button>
          </div>}
          {page === 'Company model' && explain && <p role="status">{explain}</p>}
          {page === 'Company model' && ready && <CompanyModel
            restore={sameDesign && modelVisit?.company===view.company ? modelVisit.place : undefined}
            refresh={()=>reload(x=>x+1)} place={place} rememberPlace={rememberPlace} directory={directory} company={view.company} sample={sample}
            records={records} blueprints={blueprints} origins={data.origins} plans={plans} strategy={strategyLink}
            selection={modelSelection} change={setModelSelection} follow={(p,tab,source)=>{setModelSelection(old=>({...old,processId:p.id}));open(p,tab,tab==='Workflows' && source?.workflowUrl ? p.workflows.find(w=>w.url===source.workflowUrl) : undefined,source)}}
            switchCompany={(company,processId)=>{setModelSelection({term:'',processId});go({page:'Company model',company})}}
            inspect={(p,step,source)=>{
              setModelSelection(old=>({...old,processId:p.id}))
              trail(p).update({step,flow:false,lens:undefined})
              preview(p.id)
              go({page:'Portfolio',company:sample?'':companyOf(p),area:p.businessArea,mode:'Map'},source)
            }}/>}
          {!inDesk && settings}
          {page === 'Help & tours' && <article><h2>Explore Northwind</h2><p>Follow an invoice exception through a sample company. No sign-in required.</p><button className="pf-primary" onClick={visitSample}>Start tour</button>
            {!sample && <><h3>Tour Summit Pumps</h3><p>Trace a split delivery from the dock to Finance, make the review decision and try a different staffing plan. No connection or workspace changes required.</p>
              <button onClick={()=>go({page:'Blueprint library',summitTour:true})}>Start Summit Pumps tour</button>
              <h3>Test your Studio connection</h3><p>Use the reviewed invoice procedure to rehearse a duplicate check in your sandbox.</p>{guide}</>}</article>}
        </>}
  </>
  const desk=enterprise?<EnterpriseDesk
    directory={directory} records={records} plans={plans} blueprints={blueprints} origins={data.origins}
    focus={view.enterprise??''} home={()=>go({page:'Home',company:''})}
    refresh={()=>reload(x=>x+1)} utility={page=>go({page,company:''})}
    structure={changed=><CompanyStructure changed={changed} place={place} rememberPlace={rememberPlace} companies={directory.companies}
      company={view.enterprise || directory.companies[0]?.id || ''} open={company=>go({page:'Home',company})}/>}
    open={(company,item='company',process='')=>{
      chooseDirectory({company,item,lens:'All'})
      go({page:'Home',company,homeProcess:process})
    }}/>
    :<StudioHome
            panel={view.returning?content:inDesk?<><div className="pf-between"><h2>{settingsPage?'Settings':'Blueprint Library'}</h2>
              {settingsPage && <button onClick={()=>returnToCompany(view.company)}>Back to model</button>}</div>
              {settingsPage?settings:libraryContent}</>:page!=='Home'||id?content:undefined}
            outcomes={(p,b)=>{
              const key=JSON.stringify({process:{id:p.id,version:p.version},blueprint:{id:b.id,version:b.version}})
              return <article><small>Success measure</small><h2>{p.outcome.metric}</h2>
                <p>{p.outcome.description}</p><p>Goal · {p.outcome.direction}. Open the scorecard to review baselines and evidence.</p>
                <button onClick={()=>setScore(true)}>Open outcome scorecard</button>
                <a href={workbench({process:{id:p.id,version:p.version},blueprint:{id:b.id,version:b.version},view:'decision-lab'})}>Estimate costs and value <ArrowRight/></a>
                {score && <Suspense fallback="Opening scorecard…"><Scorecard process={p} blueprint={b} session={sessions[key]} onChange={s=>remember(old=>({...old,[key]:s}))} onClose={()=>setScore(false)}/></Suspense>}
              </article>
            }} homeQuery={homeQuery} findCompany={findCompany} homeList={homeList} setHomeList={setHomeList} recentCompany={recentCompany}
            previewIndustry={showLibraryView} scope={homeScope} groups={homeGroups}
            chooseScope={(scope,groups)=>{scopeTo(scope);if(groups)setGroups(groups)}} recent={recentProcess} forget={forgetDesign} recentError={recentError} angles={angles} traceReturn={traceReturn} choice={directoryChoice} setChoice={chooseDirectory} plans={plans} refresh={()=>reload(x=>x+1)} spatial={flatCompany!==view.company} setSpatial={on=>showFlat(on?'':view.company)} key={JSON.stringify([deskCompany,view.homeLibrary,!!view.returning,page==='Home'||catalogRoute])} directory={directory} origins={data.origins} records={records} blueprints={blueprints}
            company={deskCompany} library={view.homeLibrary} selection={selectedRoom}
            layer={view.layer} stage={view.stage} simulate={invoiceComparison}
            focusStep={(p,step)=>trail(p).update({step,flow:false})}
            diagram={(p,b,clashSteps)=><ProcessDiagram clashSteps={clashSteps} key={revisionKey(p)} blueprint={b} trail={trail(p)}
              collection={data.origins?.[b.id]?.collection} workflows={p.workflows} cadence={cadence}/>}
            build={p=>{open(p,'Workflows');setDraft(1)}}
            phase={stage=>go({...view,stage})}
            showLayer={layer=>{
              setModelSelection({term:'',processId:view.homeProcess})
              go({...view,layer})
            }}
            up={()=>go({page:'Home',company:'',enterprise:deskCompany})}
            workspace={goals=>view.layer!=='Processes' && <CompanyModel sharedGoals={goals} key={view.layer} workspace={view.layer}
              chooseProcess={homeProcess=>go({page:'Home',company:view.company,homeProcess})}
              restore={sameDesign && modelVisit?.company===view.company ? modelVisit.place : undefined}
              refresh={()=>reload(x=>x+1)} rememberPlace={rememberPlace} directory={directory} company={deskCompany} sample={false}
              records={records} blueprints={blueprints} origins={data.origins} plans={plans} strategy={strategyLink}
              selection={modelSelection} change={setModelSelection}
              follow={(p,tab,source)=>open(p,tab,source?.workflowUrl?p.workflows.find(w=>w.url===source.workflowUrl):undefined,source)}
              switchCompany={(company,homeProcess)=>go({page:'Home',company,homeProcess})}
              inspect={(p,step,source)=>{
                trail(p).update({step,flow:false,lens:undefined})
                open(p,'Blueprint',undefined,source)
              }}/>}
            navigate={(company,homeLibrary=false,homeProcess='',fromTree=false,stage='Design')=>{
              if(!view.company && !view.homeLibrary && company)chooseDirectory(undefined)
              if(view.homeLibrary && company && !homeLibrary && !homeProcess && !fromTree) return returnToCompany(company)
              go({page:'Home',company,homeLibrary,homeProcess,stage,
                libraryOrigin:homeLibrary && company===view.company?view.libraryOrigin??browseFromCompany():undefined})
            }}
            tools={(intent,focus)=><Companies key={[intent,focus?.id,view.company].join('/')} intent={intent} focus={focus}
              directory={directory} records={records} designs={blueprints} origins={data.origins} companyId={deskCompany}
              disabled={busy || !!error} refresh={()=>reload(x=>x+1)}
              select={company=>go({page:'Home',company,homeLibrary:view.homeLibrary && (intent!=='create' || !!view.homeProcess),homeProcess:view.homeProcess})}
              open={(p,company)=>go({page:'Home',company:company ?? view.company,homeProcess:p.id})}/>}
            guide={guide} visit={visitSample} go={(page,catalogQuery='')=>{
              if(page==='Company model' && view.page==='Home' && view.homeProcess) setModelSelection({term:'',processId:view.homeProcess})
              go({page,company:deskCompany,search:catalogQuery,libraryOrigin:page==='Blueprint library' || page==='Business Process Catalog' || page==='Settings'?view.libraryOrigin??browseFromCompany():undefined})
            }} open={(p,tab,step,point)=>{
              if(step && tab==='Blueprint') trail(p).update({step,flow:false,lens:undefined})
              open(p,tab)
              if(!busy)rememberTrace(point)
            }} sample={sample}
            blocked={!!(error || recovery?.pending || localStorage.getItem('composer.activeCheck'))}/>
  return <div className="pf" data-compact-nav={compactNav} data-company-home={companyHome}>
    {mapHome&&!collapsed&&<a className="pf-skip" href="#process-areas" onClick={jumpToSection}>Skip to processes</a>}
    {!context && !enterprise && <aside><div className="pf-brand"><svg aria-hidden="true" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d="m3 12 15-8 15 8-15 8zM3 18l15 8 15-8M3 24l15 8 15-8"/>
        <path d="M18 4v16M3 12v12M33 12v12" strokeDasharray="2 3"/>
        <circle cx="18" cy="4" r="2.5" fill="currentColor"/>
      </svg><span>Company Composer</span>
        <button className="pf-nav-toggle" title={compactNav?'Expand navigation':'Collapse navigation'} aria-label={compactNav?'Expand navigation':'Collapse navigation'} aria-expanded={!compactNav} aria-controls={companyHome?'home-navigation':'workspace-navigation'} onClick={()=>setCompactNav(!compactNav)}>
          {compactNav?<PanelLeftOpen/>:<PanelLeftClose/>}
        </button></div>
      <nav id={companyHome?'home-navigation':'workspace-navigation'} aria-label="Workspace" className={companyHome?'home-utilities':undefined}>
        {companyHome && <>
          <button aria-current={page==='Home' && !view.homeLibrary?'page':undefined} title="Home" onClick={()=>go({page:'Home',company:''})}><House/><span>Home</span></button>
          <button title="Enterprise" onClick={()=>go({page:'Home',company:'',enterprise:''})}><Network/><span>Enterprise</span></button>
        </>}
        {portfolioMenu.filter(({page:name})=>!companyHome || ['Blueprint library','Settings','Help & tours'].includes(name)).map(({page:name, icon:Icon, group}) => <button key={name} data-group={group} title={menuLabel(name)} disabled={busy} aria-current={name === page || (inLibrary && name==='Blueprint library') || (name==='Portfolio' && page==='Processes') || (name==='Settings' && (page==='Connections'||page==='Diagnostics')) ? 'page' : undefined} onClick={event => {
        go({ page: name, ...(name==='Home'?{company:''}:{}), mode: 'Map' })
        if(!event.detail && name==='Blueprint library') requestAnimationFrame(()=>document.getElementById('library-heading')?.focus())
      }}><Icon/><span>{menuLabel(name)}</span></button>)}</nav>
      {!companyHome && <a href="https://coworkcookbook.com/" title="Cowork Cookbook" target="_blank" rel="noreferrer"><BookOpen/><span>Cowork Cookbook ↗</span></a>}
    </aside>}
    <main className="pf-main" data-map-home={mapHome}>{!context && !enterprise && <header className="pf-between">{companyHome?<strong><Building2/> Enterprise workspace</strong>:sample ? <span><Building2/> Northwind · Sample organization</span> : page==='Home' ? <span><Building2/> {startingCompany?'Company Composer':'Company workspace'}</span> : companies()}
      {mapHome && actions}
      {sample ? <div><button onClick={() => { if (confirm('Reset all sample changes?')) { const fresh=sampleOrganization();setData(fresh);setPlans([exampleStrategy(fresh.processes.find(p=>p.id===invoiceId)!,fresh.blueprints.find(b=>b.id===example)!)]); teach(false); go(start);pause(undefined);focus({});preview('');setPrior(true);setReceived('8') } }}>Reset sample</button>
        <a href="?view=portfolio">Exit sample <X/></a></div> : <button onClick={() => reload(x => x+1)} disabled={busy}>Refresh</button>}</header>}
      <div className="pf-content">
        {sample && <div className="pf-hint" role="status"><Compass/><span>{active ? <><strong>Tour · {stage + 1} of 8</strong> {hints[stage]}</> : 'Fictional data · Changes last for this visit. Cloud actions are off.'}</span>
          {active && stage > 0 && <button onClick={() => tourStep(stage - 1)}>Back</button>}
          {active && stage < 7 && <button onClick={() => {
            const target = document.querySelector<HTMLElement>('.pf [data-focus=true]')
            target?.scrollIntoView({ block:'center', behavior:'smooth' })
            target?.focus({preventScroll:true})
          }}>Find control</button>}
          {tour ? <button onClick={finishTour}>{stage === 7 ? 'Finish tour' : 'End tour'}</button> : <button onClick={visitSample}>Take tour</button>}
          {active && <button onClick={()=>pause({view,result,received,prior})}>Pause</button>}
          {tour && !active && <button onClick={() => {if(paused){go(paused.view);report(paused.result);setReceived(paused.received);setPrior(paused.prior);pause(undefined);collapse(false)}else tourStep(0)}}>Resume tour</button>}</div>}
        {!sample && recovery?.pending && <article role="alert"><h2>Check Studio before continuing</h2>
          <p>{recovery.busy ? 'Your guided check is running. Keep Composer open and refresh for status.'
            : !recovery.reference ? 'Refresh to check the current operation before another test.'
            : 'An earlier ' + recovery.operation + ' was interrupted. Check the sandbox and run history. Disable the workflow if active. Do not repeat an uncertain request.'}</p>
          {recovery.name && <p><strong>{recovery.name}</strong></p>}
          {recovery.url && studioWorkflowIdentity(recovery.url)
            ? <a href={recovery.url} target="_blank" rel="noreferrer">Open workflow in Studio ↗</a>
            : <a href="https://copilotstudio.microsoft.com/" target="_blank" rel="noreferrer">Open Studio ↗</a>}
          {!recovery.busy && recovery.reference && <button disabled={checkingRecovery} onClick={async () => {
            setCheckingRecovery(true)
            try {
              await requestJson('/api/guide/recovery/acknowledge',{method:'POST',body:JSON.stringify({checkedInStudio:true, reference:recovery.reference})})
              recover({pending:false})
              localStorage.removeItem('composer.activeCheck')
            } catch { recover({pending:true}) }
            finally { setCheckingRecovery(false) }
          }}>{recovery.operation === 'draft creation' ? 'I checked Studio and confirmed no active workflow' : 'I verified the workflow is inactive'}</button>}</article>}
        {active && stage === 2 && <section className="pf-welcome"><strong>Who should decide whether to accept a discrepancy?</strong>
          <div className="pf-tools"><button onClick={()=>feedback('The agent gathers evidence. The AP reviewer owns this decision.')}>The agent</button>
          <button onClick={()=>feedback('Correct. The agent prepares evidence for Accounts payable. Find its role on the Blueprint tab.')}>Accounts payable</button></div>
          <span role="status">{explain}</span></section>}
        {error && <p role="alert">{error}</p>}
        {page==='Home' && explain && <p role="status">{explain}</p>}
        {useDesk ? ready ? desk : <p>Loading workspace…</p> : content}
      </div>
    </main>
    {libraryView && !sample && (inLibrary || (page==='Home' && (view.homeLibrary || startingCompany) && !view.company && !view.homeProcess)) && <Modal title="Company templates" titleId="library-templates" onClose={()=>{if(!busy)showLibraryView(undefined)}}>
      <CompanyTemplates upload={typeof libraryView==='object'?libraryView:undefined}
        example={typeof libraryView==='string' && libraryView!=='templates'?libraryView:undefined} busy={busy} lock={lock}
        initial={view.company} origins={data.origins} directory={directory} shared={shared} designs={templates}
        refresh={()=>reload(x=>x+1)} finish={company=>{showLibraryView(undefined);reload(x=>x+1);go({company,page:page==='Home'?'Home':'Portfolio',homeLibrary:false,homeProcess:'',mode:'Map',area:'',id:''})}}/>
    </Modal>}
    {create && <Modal title={sample?'New process':'New shared process'} titleId="pf-new" onClose={() => setCreate('')}><form className="pf-form" onSubmit={save}>
      <label>Blueprint<select name="blueprint" defaultValue={create} onChange={e=>setCreate(e.target.value)} required><option value="new" disabled>Choose a blueprint</option>{templates.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Process name<input required key={create} name="name" maxLength={160} defaultValue={blueprints.find(b=>b.id===create)?.name}/></label>
      <label>Business area<input required key={create} name="area" list="pf-areas" defaultValue={area || blueprints.find(b=>b.id===create)?.bpc?.bpcAreaTitle}/></label>
      <datalist id="pf-areas">{BPC_END_TO_END_AREAS.map(a=><option key={a.bpcAreaTitle}>{a.bpcAreaTitle}</option>)}</datalist>
      <label>Owner role<input name="owner" required maxLength={160}/></label>
      <label>Business goal<input name="goal" maxLength={480}/></label><label>Measure to reduce<input name="metric" maxLength={160} placeholder="Minutes per review"/></label>
      <button disabled={busy || create==='new'} className="pf-primary">Save process</button>{!sample && <button type="button" onClick={() => {setCreate('');go({page:'Blueprint library'})}}>Import a procedure instead</button>}
    </form></Modal>}
    {planning && !sample && <Modal title="Plan deployment" titleId="pf-deploy" className="pf-draft deploy-dialog"
      onClose={() => { if(!busy) planDeployment(false) }}>
      <Suspense fallback="Loading deployment review…">
        <Studio mode={data.mode} onBusyChange={lock} onProcessUpdated={updated} deployment={{
          refreshDesigns:({directory,records,boot})=>{
            setDirectory(directory)
            setData(old=>({...old,processes:organizationRecords(records,boot.blueprints),blueprints:boot.blueprints,origins:boot.origins}))
          },
          savedLink:(current,base)=>setData(old=>({...old,processes:old.processes.map(
            entry=>entry.id===base.id && entry.version===base.version ? current : entry)})),
          initialChoice:planning.initial,
          designs:processes.map(deploymentDesign),
          unused:view.company && view.company!=='shared' ? [] : templates.filter(b=>!records.some(p=>p.blueprintId===b.id)),
          assign:key=>{planDeployment(false);setCreate(key)},
          visit:({process:p})=>{planDeployment(false);if(p.id!==id) open(p,'Workflows')},
        }}/>
      </Suspense>
    </Modal>}
    {draft>0 && process && blueprint && <Modal className="pf-draft" title="Create workflow" titleId="pf-draft" onClose={() => { if (!busy) setDraft(0) }}>
      <div className="pf-form"><small>{process.businessArea} / {process.name} · v{blueprint.version}</small>
        <h2>{['','Review the work','Confirm responsibilities','Connect and validate'][draft]}</h2>
        {!sample && <p><Building2/> {label(process)} · {process.name}</p>}
        {draft===1 && <><p>{process.outcome.description}</p><strong>{cadence} · Suggested responsibilities</strong>{executionPlan(blueprint,process.ownerRole,cadence).map(r=><span key={r.node.id}>{r.node.label} · {r.method}</span>)}<small>Studio uses advisory agents. These suggestions do not bind skills, connectors or approvals.</small></>}
        {draft===2 && !sample && !agents(process).length && <><ReviewAgentSetup key={sessionKey} blueprint={blueprint} scope={visualProps(process,blueprint).scope} save={visualProps(process,blueprint).save} busy={busy} lock={lock}/><a href={workbench({ ...scope,view:'blueprint' })}>Open blueprint editor</a></>}
        {draft===2 && (sample||agents(process).length>0) && <><p>{qty(agents(process).length,'advisory agent step')}. Decisions remain with the process owner.</p>{sample ? blueprint.nodes.filter(n=>['approval','agent','decision'].includes(n.kind)).map(n=><span key={n.id}><strong>{n.lane}</strong> · {n.label}</span>) : <WorkflowResponsibilities blueprint={blueprint}/>}
          {blueprint.sources.filter(s=>s.id==='catalog-design').map(s=><section key={s.id} className="pf-welcome"><strong>Studio setup</strong><p style={{whiteSpace:'pre-line'}}>{s.text}</p><small>The generated Studio draft runs the advisory review only. Bind and test the other steps separately.</small></section>)}
          {!sample && data.origins?.[blueprint.id]?.collection && <CollectionReview key={'review-'+sessionKey} reviewer={directory.adoptions.find(a=>a.processId===process.id)?.reviewer} process={process} blueprint={blueprint} collection={data.origins[blueprint.id].collection!}/>}
          <InvoiceTask key={'invoice-'+sessionKey} p={process} b={blueprint} c={data.origins?.[blueprint.id]?.collection} sample={sample}/><CookbookTask key={'custom-'+sessionKey} process={process} blueprint={blueprint} sample={sample}/>
          {!sample && <a href={workbench({ ...scope,view:'blueprint' })}>Adjust the blueprint before connecting</a>}</>}
        {draft===3 && (sample ? <><p>Save a rehearsal draft in Northwind. No real connection or deployment will be made.</p><button className="pf-primary" onClick={addSampleDraft}>Save sample draft</button></>
          : <Suspense fallback="Loading Studio…"><Studio heading="h3" mode={data.mode} process={process} blueprint={blueprint} onBusyChange={lock} onProcessUpdated={updated}/></Suspense>)}
        <div className="pf-between">{draft>1 && <button disabled={busy} onClick={()=>setDraft(draft-1)}>Back</button>}
          {draft<3 && (draft!==2||sample||agents(process).length>0) && <button disabled={busy} className="pf-primary" onClick={()=>setDraft(draft+1)}>Continue <ArrowRight/></button>}</div>
      </div></Modal>}
    {score && process && blueprint && !sample && <Suspense fallback="Opening scorecard…"><Scorecard process={process} blueprint={blueprint} session={sessions[sessionKey]} onChange={s=>remember(current=>({...current,[sessionKey]:s}))} onClose={()=>setScore(false)}/></Suspense>}
  </div>
}
