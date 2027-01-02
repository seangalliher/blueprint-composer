import {useEffect,useState} from 'react'
import {Building2} from 'lucide-react'
import {companyLabel,type Company} from '../domain/companies'
import {ownershipRows,ownershipProblem,type Structure} from '../domain/ownership'
import {requestJson} from '../ui/workbench'

export function EnterpriseCanvas({companies,current,focus,choose}:{
  companies:Company[];current:string;focus:string;choose:(company:string)=>void
}){
  const [list,showList]=useState(false)
  const [saved,load]=useState<Structure|null>()
  const [failed,warn]=useState(false)
  useEffect(()=>{
    let live=true
    requestJson<Structure|null>('/api/company-ownership?date='+new Date().toISOString().slice(0,10))
      .then(value=>{if(live)load(value)})
      .catch(()=>{if(live)warn(true)})
    return ()=>{live=false}
  },[])
  const names=new Map(companies.map(c=>[c.id,companyLabel(c)]))
  const links=saved?.edges.filter(e=>names.has(e.owner)&&names.has(e.child))??[]
  const unavailable=failed || !!ownershipProblem(companies,links)
  const rows=ownershipRows(companies,unavailable?[]:links).filter(r=>!r.reference)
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
    <p>{unavailable?'Ownership unavailable. Showing companies only.':saved===undefined?'Reading company structure…':
      links.length?'Current ownership within this scope':'No ownership links recorded in this scope.'}</p>
    {branches.map(branch=><div className="owner-group" key={branch[0].company.id} data-shallow={!list && branch.length>1 && branch.length<=4 && branch.every(r=>r.depth<=1)} style={{gridTemplateColumns:!list && branch.length>1 && branch.length<=4 && branch.every(r=>r.depth<=1)?`repeat(${branch.length-1},minmax(0,1fr))`:undefined}}>
      {branch.map(({company:c,depth,parents})=><div key={c.id} style={{marginInlineStart:list?0:Math.min(depth,6)*12}}>
        <button aria-pressed={c.id===focus} onClick={()=>choose(c.id)}>
          <Building2/><strong>{companyLabel(c)}</strong>
          <small>{[c.entity,c.id===current?'Current company':''].filter(Boolean).join(' · ')}</small>
          {!!parents.length && <small>Owned by {parents.map(e=>names.get(e.owner)+' ('+e.basisPoints/100+'%)').join(', ')}</small>}
        </button>
      </div>)}
    </div>)}
  </section>
}
