import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Network } from 'lucide-react'
import { companyLabel, type Company } from '../domain/companies'
import { groupKey, scopeMembers, type HomeGroup } from '../domain/home-scope'

export function EnterpriseBranch({structure,scope, groups, companies, current, open}:{
  structure?:ReactNode
  scope:string;groups:HomeGroup[];companies:Company[];current:string;open:(id:string)=>void
}) {
  const id=useId()
  const [expanded,toggle]=useState(false)
  const [query,filter]=useState('')
  const members=scopeMembers(scope,companies,groups)
  const title=scope==='enterprise'?'Enterprise':groups.find(g=>groupKey(g)===scope)?.name ?? 'Company scope'
  const other=members.filter(c=>c.id!==current)
  const matches=other.filter(c=>(companyLabel(c)+' '+(c.entity??'')).toLowerCase().includes(query.trim().toLowerCase()))
  const Arrow=expanded?ChevronDown:ChevronRight
  return <div className="enterprise-branch">
    <button type="button" aria-expanded={expanded} aria-controls={id} onClick={()=>toggle(!expanded)}>
      <Arrow/><Network/><span>{title} · {members.length}</span>
    </button>
    <div id={id} hidden={!expanded}>
      {structure}
      {other.length>0 && <input type="search" aria-label="Find another company" placeholder="Find another company" value={query} onChange={e=>filter(e.target.value)}/>}
      <div className="enterprise-peers">
        {matches.map(c=><button key={c.id} type="button" onClick={()=>open(c.id)}>
          <span>{companyLabel(c)}{c.entity && <small> · {c.entity}</small>}</span>
        </button>)}
      </div>
      {!matches.length && <p>{other.length?'No matching companies.':'No other companies in this scope.'}</p>}
      <button type="button" onClick={()=>open('')}>Manage scope on Home</button>
    </div>
  </div>
}
