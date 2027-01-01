import {useState} from 'react'
import {Building2} from 'lucide-react'
import {companyLabel} from '../domain/companies'
import type {useEnterpriseHierarchy} from '../ui/use-enterprise-hierarchy'

export function EnterpriseCanvas({hierarchy,current,focus,choose,open}:{
  hierarchy:ReturnType<typeof useEnterpriseHierarchy>;current:string;focus:string;open?:(id:string)=>void;choose:(company:string)=>void
}){
  const [list,showList]=useState(false)
  const {rows,names,status}=hierarchy
  const branches:(typeof rows)[]=[]
  for(const row of rows){
    if(!row.depth || list)branches.push([])
    branches[branches.length-1].push(row)
  }
  return <section className="ownership-canvas" aria-label="Enterprise hierarchy">
    <div className="desk-modes" role="group" aria-label="Enterprise view">
      <button aria-pressed={!list} onClick={()=>showList(false)}>Hierarchy</button>
      <button aria-pressed={list} onClick={()=>showList(true)}>List</button>
    </div>
    <p>{status}</p>
    {branches.map(branch=><div className="owner-group" key={branch[0].company.id} data-shallow={!list && branch.length>1 && branch.length<=4 && branch.every(r=>r.depth<=1)} style={{gridTemplateColumns:!list && branch.length>1 && branch.length<=4 && branch.every(r=>r.depth<=1)?`repeat(${branch.length-1},minmax(0,1fr))`:undefined}}>
      {branch.map(({company:c,depth,parents})=><div key={c.id} style={{marginInlineStart:list?0:Math.min(depth,6)*12}}>
        <button aria-pressed={c.id===focus} onClick={()=>choose(c.id)} onDoubleClick={()=>open?.(c.id)}
          onKeyDown={e=>{if(open && e.key==='Enter'){e.preventDefault();open(c.id)}}}>
          <Building2/><strong>{companyLabel(c)}</strong>
          <small>{[c.entity,c.id===current?'Current company':''].filter(Boolean).join(' · ')}</small>
          {!!parents.length && <small>Owned by {parents.map(e=>names.get(e.owner)+' ('+e.basisPoints/100+'%)').join(', ')}</small>}
        </button>
      </div>)}
    </div>)}
  </section>
}
