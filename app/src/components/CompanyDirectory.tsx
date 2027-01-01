import type { ReactNode } from 'react'
import { Network, ArrowRight } from 'lucide-react'
import { matchingObjects, type CompanyObject } from '../domain/object-tree'
import type { ManagedProcess } from '../domain/process-catalog'

import { roomLayer, types, type Lens } from '../ui/room-layer'
export type DirectoryChoice={company:string;byType:boolean;object:string;lens:Lens}

export function ObjectDirectory({processes,objects,selected,active,term,choose,select,people,full}:{
  people:ReactNode
  full:ReactNode
  processes:ManagedProcess[]
  objects:CompanyObject[]
  selected:string
  active:string
  term:string
  choose:(id:string)=>void
  select:(id:string)=>void
}) {
  return <div className="desk-types">
    {types.map(([name,key,Icon])=>{
      const items=key==='All'?[]:matchingObjects(objects,key)
      const count=key==='All'?processes.length:items.length
      return <details key={key} open={!!term && count>0 || (key==='All'?!!selected && !active:items.some(item=>item.id===active))}>
        <summary><Icon/> {name} <small>{count}</small></summary>
        {key==='People' && people}
        {key==='All' && full}
        {!count && <p>{term?'No matches.':'None mapped.'}</p>}
        {key==='All'?processes.map(p=>
          <button key={p.id} aria-pressed={p.id===selected && !active} onClick={()=>select(p.id)}>
            <span>{p.name}<small>{p.businessArea}</small></span>
          </button>):items.map(item=>
          <button key={item.id} aria-pressed={item.id===active} onClick={()=>choose(item.id)}>
            <span>{item.title}<small>{item.kind} · {item.uses.length===1?item.uses[0].entry.p.name:item.uses.length+' uses'}</small></span>
          </button>)}
      </details>
    })}
  </div>
}

export function RoomContents({items,choose,lens}:{items:CompanyObject[];choose:(id:string)=>void;lens:Lens}) {
  const {name,Icon}=roomLayer(lens)
  return <section className="desk-overview room-contents" aria-label="Mapped objects">
    <h3>{name} · {items.length}</h3>
    {items.map(item=><button key={item.id} onClick={()=>choose(item.id)}>
      <Icon/><span>{item.title}<small>{item.kind} · {new Set(item.uses.map(u=>u.entry.p.id)).size===1?'This process only':'Shared across processes'}</small></span><ArrowRight/>
    </button>)}
  </section>
}

export function ObjectInspector({item,select,step}:{
  item:CompanyObject
  select:(id:string)=>void
  step:(p:ManagedProcess,id:string)=>void
}) {
  return <section className="desk-overview" aria-label="Selected object">
    <strong>{item.kind}</strong>
    <h2>{item.title}</h2>
    <h3>Used in this company</h3>
    {item.uses.map(({entry:{p,b},step:id,missing,priorRevision,detail},i)=>
      <div className="desk-use" key={i}>
        <small>{p.businessArea}</small>
        <button onClick={()=>select(p.id)}><Network/>{p.name}<ArrowRight/></button>
        <p>{detail}</p>
        {missing || priorRevision ? <p>Check the linked revision before using this step.</p> :
          b && id && <button onClick={()=>step(p,id)}>Open step in blueprint v{b.version} <ArrowRight/></button>}
      </div>)}
  </section>
}

export function XRay({value,active,change}:{value:Lens;active?:string;change:(value:Lens)=>void}) {
  return <label className="desk-xray">X-Ray
    <select aria-label="X-Ray" value={active?'selected':value} onChange={e=>change(e.target.value as Lens)}>
      {active && <option value="selected" disabled>Selected object</option>}
      {types.map(([name,key])=><option value={key} key={key}>{key==='All'?'All processes':name}</option>)}
    </select>
  </label>
}
