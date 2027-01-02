import { ArrowRight, Building2, ChevronRight, List, Network, Search } from 'lucide-react'
import type { Company } from '../domain/companies'
import type { ManagedProcess } from '../domain/process-catalog'
import { useEnterpriseHierarchy } from '../ui/use-enterprise-hierarchy'
import './HomeModels.css'

type Entry = { c:Company; title:string; processes:ManagedProcess[]; hits:ManagedProcess[]; groups:string[] }

export function HomeModels({entries,query,search,list,setList,open}:{
  entries:Entry[];query:string;search:(value:string)=>void;list:boolean;setList:(list:boolean)=>void
  open:(id:string,library?:boolean,process?:string)=>void
}) {
  const companies=entries.map(entry=>entry.c)
  const {rows,status,names}=useEnterpriseHierarchy(companies,true)
  const index=new Map(entries.map(entry=>[entry.c.id,entry]))
  const branches:(typeof rows)[]=[]
  const independent:typeof rows=[]
  for(const row of rows){
    if(row.depth===0)branches.push([])
    branches[branches.length-1].push(row)
  }
  const families=branches.filter(branch=>{
    if(branch.length>1)return true
    independent.push(branch[0])
    return false
  })

  function card({company:c,parents,depth}:typeof rows[number],indent=false){
    const {title,processes,hits,groups}=index.get(c.id)!
    return <section className="home-entry" aria-label={title} key={c.id}
      style={indent ? {marginInlineStart:Math.min(depth,5)*14}:undefined}>
      <button className="studio-company" onClick={()=>open(c.id)}>
        <Building2/><span><strong>{title}</strong>
          <small>{c.entity || 'Local model'} · {processes.length===1?'1 process':processes.length+' processes'}</small>
          {!!parents.length && <small className={parents.length===1 && parents[0].basisPoints===10000?'home-wholly-owned':undefined}>
            Owned by {parents.map(p=>names.get(p.owner)+' ('+p.basisPoints/100+'%)').join(', ')}
          </small>}
          {!!groups.length && <small>Groups · {groups.join(', ')}</small>}
        </span><ArrowRight/>
      </button>
      {hits.map(p=><button key={p.id} className="home-hit" onClick={()=>open(c.id,false,p.id)}>
        <span><small>{p.businessArea} · {p.ownerRole}</small>{p.name}</span><ChevronRight/>
      </button>)}
    </section>
  }
  return <section className="home-models" aria-label="Company models">
    <div className="home-model-bar">
      <h2>Company models <small>{entries.length}</small></h2>
      <label><Search/><input type="search" aria-label="Find a company or process"
        placeholder="Company, group, process or owner" value={query} onChange={e=>search(e.target.value)}/></label>
      <div role="group" aria-label="Company view">
        <button aria-pressed={!list} onClick={()=>setList(false)}><Network/>Hierarchy</button>
        <button aria-pressed={list} onClick={()=>setList(true)}><List/>List</button>
      </div>
    </div>
    {query.trim() && <p role="status">{entries.length?entries.length+' '+(entries.length===1?'company':'companies')+' found':'No matching companies or processes.'} <button className="pf-link" onClick={()=>search('')}>Clear search</button></p>}
    {entries.length>0 && <div className="home-model-board" data-list={list}>
      {list ? rows.map(row=>card(row)) : <>
        {families.map(([owner,...children])=>{
          const shallow=children.length<=3 && children.every(row=>row.depth===1)
          return <div className="home-family" key={owner.company.id} data-shallow={shallow}>
            {card(owner)}
            <div className="home-children" style={shallow?{gridTemplateColumns:'repeat('+children.length+', minmax(0,1fr))'}:undefined}>
              {children.map(row=>card(row,!shallow))}
            </div>
          </div>
        })}
        {!!independent.length && <div className="home-unlinked">{independent.map(row=>card(row))}</div>}
      </>}
    </div>}
    {!!entries.length && <small>{families.length?'Ownership among visible companies. Groups are filters.':status}</small>}
  </section>
}
