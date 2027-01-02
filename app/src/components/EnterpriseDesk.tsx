import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {BookOpen,Building2,Network,Target,Boxes,Compass,Workflow,Users,ChartNoAxesCombined,House,PanelLeftClose,PanelLeftOpen,Settings,Search,RefreshCw,ArrowRight} from 'lucide-react'
import {type Directory,companyLabel} from '../domain/companies'
import type {BootstrapData,Blueprint} from '../domain/contracts'
import type {ManagedProcess} from '../domain/process-catalog'
import type {Strategy} from '../domain/strategy'
import type {EnterpriseIndex} from '../domain/enterprise-direction'
import {requestJson} from '../ui/workbench'
import {useEnterpriseHierarchy} from '../ui/use-enterprise-hierarchy'
import {useExistingAssets} from '../ui/use-existing-assets'
import {companyIndex} from '../ui/company-index'
import {matchingObjects} from '../domain/object-tree'
import {types,workflowCount} from '../ui/room-layer'
import {type ModelItem,findItem} from '../ui/model-item'
import {ModelBranch} from './ModelBranch'
import {EnterpriseCanvas} from './EnterpriseCanvas'
import {EnterpriseEditor} from './EnterpriseDirection'
import {EnterpriseReports} from './EnterpriseReports'

type Props={
  focus:string
  directory:Directory
  blueprints:Blueprint[]
  origins:BootstrapData['origins']
  records:ManagedProcess[]
  plans:Strategy[]
  home:()=>void
  open:(company:string,item?:string,process?:string)=>void
  structure:(reload:()=>void)=>ReactNode
  utility:(name:'Blueprint library'|'Settings')=>void
  refresh:()=>void
}
type Entry={title:string;source:string;info:string;kind?:string;company?:string;item?:string;process?:string}
type Section=ModelItem & {items:Entry[];groups?:Section[]}

export function EnterpriseDesk({focus,directory,blueprints,origins,records,plans,open,home,structure,utility,refresh}:Props){
  const companies=directory.companies
  const hierarchy=useEnterpriseHierarchy(companies,true)
  const assets=useExistingAssets(false)
  const [data,load]=useState<EnterpriseIndex>()
  const [error,fail]=useState(false)
  const [attempt,retry]=useState(0)
  const [selected,pick]=useState(focus?'peer:'+focus:'enterprise')
  const [collapsed,collapse]=useState(false)
  const [term,search]=useState('')
  const [reveal,show]=useState(0)
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    const controller=new AbortController()
    requestJson<EnterpriseIndex>('/api/enterprise-scope',{signal:controller.signal})
      .then(index=>{if(!controller.signal.aborted){load(index);fail(false)}})
      .catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[attempt,directory])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k' && !document.querySelector('[aria-modal=true]')){
        e.preventDefault()
        collapse(false)
        requestAnimationFrame(()=>input.current?.focus())
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  const sections=useMemo(()=>{
    const plan=data?.direction
    const strategy:Entry[]=[]
    const objectives:Entry[]=[]
    const capabilities:Entry[]=[]
    const processes:Entry[]=[]
    const directories=types.filter(([,key])=>key!=='All').map(([title,key,icon])=>({
      key:'type:'+key,title,icon,lens:key,items:[] as Entry[],
    }))
    function grouped(key:string,title:string,icon:typeof Workflow,groups:Section[]):Section{
      return {key,title,icon,groups,items:groups.flatMap(group=>group.items)}
    }
    const systems:Entry[]=[]
    const outcomes:Entry[]=[]
    const goals=(model:NonNullable<EnterpriseIndex['direction']>,source:string,company?:string)=>{
      strategy.push({title:model.strategy,info:'Revision '+model.version,source,company,item:'strategy'})
      for(const goal of model.objectives) objectives.push({title:goal.name,source,company,item:'goal:'+goal.id,
        info:[goal.owner,...goal.results.map(r=>r.metric+' · '+r.baseline+' → '+r.target+' · '+r.period)].join('\n')})
    }
    if(plan)goals(plan,'Entire enterprise')
    const models=new Map(data?.companies.map(c=>[c.id,c]))
    const ownership=new Map(directory.adoptions.map(a=>[a.processId,a.companyId]))
    for(const c of companies){
      const entry=models.get(c.id)
      const source=companyLabel(c)
      const base={company:c.id,source}
      if(entry?.model){
        goals(entry.model,source,c.id)
        if(entry.model.companyVersion===c.version)for(const cap of entry.model.capabilities)capabilities.push({...base,title:cap.name,info:cap.processes.length+' process links',item:'capability:'+cap.id})
      }
      if(entry?.financeAreas.length)systems.push({...base,title:'Dynamics 365 Finance',info:'Designed areas · '+entry.financeAreas.join(', '),item:'finance'})
      const local=records.filter(p=>ownership.get(p.id)===c.id)
      if(!local.length)continue
      for(const p of local){
        processes.push({...base,title:p.name,info:p.businessArea+' · '+p.ownerRole,process:p.id})
        outcomes.push({...base,title:p.outcome.metric,info:'Success measure · '+p.name,item:'outcome:'+p.id})
      }
      const objects=Array.from(companyIndex(c,local,blueprints,plans,directory.adoptions,origins,assets.items).objects.values())
      for(const group of directories){
        for(const o of matchingObjects(objects,group.lens))group.items.push({...base,title:o.title,kind:o.kind,item:'object:'+o.id,
          info:group.title+' · '+[...new Set(o.uses.map(u=>u.entry.p.name))].join(', ')})
      }
    }
    const result:Section[]=[
      {key:'strategy',title:'Strategy',icon:Compass,items:strategy},
      {key:'goals',title:'Objectives and OKRs',icon:Target,items:objectives},
      {key:'capabilities',title:'Business capabilities',icon:Boxes,items:capabilities},
      {key:'processes',title:'Business processes',icon:Network,items:processes},
      grouped('participants','People and agents',Users,directories.filter(d=>d.lens==='People'||d.lens==='Agents')),
      grouped('tools','Workflows, apps and skills',Workflow,directories.filter(d=>d.lens!=='People'&&d.lens!=='Agents')),
      {key:'core',title:'Core business systems',icon:Building2,items:systems},
      {key:'performance',title:'Performance and outcomes',icon:ChartNoAxesCombined,items:outcomes},
    ]
    return result
  },[data,companies,directory,records,blueprints,plans,origins,assets.items])
  const matches=(value:string)=>value.toLowerCase().includes(term.trim().toLowerCase())
  const children:ModelItem[]=[]
  const nodes=new Map<string,ModelItem>()
  const entityCodes=new Map<string,string>()
  for(const {company:c,via} of hierarchy.rows){
    const node:ModelItem={key:'peer:'+c.id,title:companyLabel(c),icon:Building2,open:()=>open(c.id)}
    nodes.set(c.id,node)
    if(c.entity)entityCodes.set(node.key,c.entity)
    const parent=via && nodes.get(via.owner)
    if(parent)(parent.children??=[]).push(node)
    else children.push(node)
  }
  const root:ModelItem={key:'enterprise',title:'Enterprise structure',icon:Network,note:String(companies.length),children}
  const count=(s:Section)=>s.key==='type:Workflows'?workflowCount(s.items):String(s.items.length)
  const entries=new Map<string,Entry>()
  const identity=(key:string,entry:Entry)=>(key.startsWith('type:')?'object':key)+':'+JSON.stringify([entry.company,entry.item,entry.process])
  const owners=new Map<string,Section>()
  const parents=new Map<string,Section>()
  function branch(section:Section,parent?:Section):ModelItem{
    owners.set(section.key,section)
    if(parent)parents.set(section.key,parent)
    const children=section.groups?.map(group=>branch(group,section)) ?? section.items.map(entry=>{
      const key=identity(section.key,entry)
      entries.set(key,entry)
      owners.set(key,section)
      return {key,title:entry.title,note:entry.source,icon:parent?section.icon:undefined}
    })
    return {...section,note:count(section),children}
  }
  const tree=[root,...sections.map(section=>branch(section))]
  const filter=(items:ModelItem[]):ModelItem[]=>items.flatMap(node=>{
    if(matches([node.title,node.note,entityCodes.get(node.key),entries.get(node.key)?.info].filter(Boolean).join(' ')))return [node]
    const nested=filter(node.children??[])
    return nested.length?[{...node,children:nested}]:[]
  })
  const active=findItem(tree,selected)??root
  const selectedId=active.key.startsWith('peer:')?active.key.slice(5):''
  const section=owners.get(active.key)
  const parent=section && parents.get(section.key)
  const Icon=parent && section?.icon
  const entry=entries.get(active.key)
  const choose=(node:ModelItem)=>{pick(node.key);show(n=>n+1);search('')}
  useEffect(()=>{
    if(entry)document.querySelector('.enterprise-inventory [aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  },[entry,reveal])
  const editor=section && ['strategy','goals'].includes(section.key) && !entry?.company && data && !error
  const filtered=term?filter(tree):tree
  const changeCompany=(id:string)=>{const node=nodes.get(id);if(node)choose(node)}
  return <div className="studio-home model-desk enterprise-desk">
    <div className="desk-bar"><nav aria-label="Workspace">
      <button aria-controls="company-explorer" aria-expanded={!collapsed} aria-label={collapsed?'Show model explorer':'Hide model explorer'} onClick={()=>collapse(!collapsed)}>{collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}</button>
      <button onClick={home}><House/>Home</button><h1>Entire enterprise</h1>
    </nav><div className="desk-actions"><button aria-label="Refresh" onClick={()=>{refresh();hierarchy.reload();retry(n=>n+1)}}><RefreshCw/></button></div></div>
    <div className="studio-split desk-body" data-layer="Processes">
      {collapsed && <nav className="desk-shortcuts" aria-label="Enterprise shortcuts"><button aria-label="Enterprise structure" onClick={()=>choose(root)}><Network/></button></nav>}
      <section id="company-explorer" hidden={collapsed} className="desk-tree" aria-label="Model explorer">
        <h2>Enterprise model</h2>
        <div className="explorer-search"><Search/><input type="search" aria-label="Find in enterprise" placeholder="Find in enterprise" ref={input} value={term} onChange={e=>search(e.target.value)}/><kbd>Ctrl K</kbd></div>
        <div className="explorer-scroll"><div className="desk-layers explorer-model" role="group" aria-label="Enterprise views">
          {filtered.map(node=><ModelBranch key={node.key} node={node} active={active.key} reveal={reveal} choose={choose} searching={!!term}/>)}
          {!filtered.length && <p>No matching items.</p>}
        </div></div>
        <footer><button onClick={()=>utility('Blueprint library')}><BookOpen/>Blueprint Library</button><button onClick={()=>utility('Settings')}><Settings/>Settings</button></footer>
      </section>
      <div className="desk-canvas" data-focus-item={active.key}>
        <div className="desk-path" role="group" aria-label="Canvas selection">
          {selectedId && <><button onClick={()=>choose(root)}>Enterprise structure</button><ArrowRight/></>}
          {parent && <><button onClick={()=>choose(parent)}>{parent.title}</button><ArrowRight/></>}
          {entry && section && <><button onClick={()=>choose(section)}>{section.title}</button><ArrowRight/></>}
          <span>{active.title}</span>
        </div>
        {!section?<EnterpriseCanvas hierarchy={hierarchy} current="" focus={selectedId} reveal={reveal} choose={changeCompany} open={open}/>:<div className="enterprise-inventory">
          {error && <p role="alert">Company plans unavailable. Refresh to retry.</p>}
          {assets.failed && <p>Existing asset links unavailable.</p>}
          {section.key==='performance' && <EnterpriseReports directory={directory} records={records} scope="enterprise" count={companies.length} navigate={(id,_,process)=>open(id,undefined,process)}/>}
          {!data && !error && <p role="status">Reading enterprise plans…</p>}
          {data && !error && !section.groups && !section.items.length && <p>No {section.title.toLowerCase()} recorded yet.</p>}
          {section.groups ? section.groups.map(group=>
            <button key={group.key} onClick={()=>choose(group)}>
              <strong>{group.icon && <group.icon/>}{group.title} · {count(group)}</strong>
            </button>) : section.items.map(row=>{
            const key=identity(section.key,row)
            return <button key={key} aria-pressed={entry===row} onClick={()=>choose({key,title:row.title})}>
              <small>{row.source}</small><strong>{Icon && <Icon/>}{row.title}</strong><span>{row.info}</span>
            </button>
          })}
        </div>}
      </div>
      <section className="desk-overview" aria-label="Selection details">
        <strong>{entry?.source??'Entire enterprise'}</strong><h2>{active.title}</h2>
        {selectedId?<><p>{companies.find(c=>c.id===selectedId)?.entity}</p><button className="pf-primary" onClick={()=>open(selectedId)}>Open company <ArrowRight/></button></>:
          !section?<><p>{companies.length} companies. Select a company to preview it or double-click to open it.</p>{structure(hierarchy.reload)}</>:
          entry?<p>{entry.info}</p>:<p>{section.items.length} {section.items.length===1?'entry':'entries'} · {companies.length} {companies.length===1?'company':'companies'} in scope</p>}
        {entry?.company && <button onClick={()=>open(entry.company!,entry.item,entry.process)}>Open in {entry.source}<ArrowRight/></button>}
        {editor && <><p>Enterprise goals are separate from each company’s own goals.</p><EnterpriseEditor current={data.direction} saved={direction=>{load({...data,direction});choose(section!)}}/></>}
      </section>
    </div>
  </div>
}
