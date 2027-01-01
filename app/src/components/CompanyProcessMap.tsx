import dagre from '@dagrejs/dagre'
import { useId, useLayoutEffect, useRef } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { useProcessHandoffs } from '../ui/use-process-handoffs'
import './CompanyProcessMap.css'

type Routes=ReturnType<typeof useProcessHandoffs>['links']

export function CompanyProcessMap({processes,links,selected,choose,failed}:{
  processes:ManagedProcess[];links:Routes;selected?:string;choose:(id:string)=>void;failed:boolean
}){
  const panel=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    panel.current?.querySelector('button[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[selected])
  const arrow=useId().replace(/[^a-z0-9]/gi,'')
  const byId=new Map(processes.map((p,i)=>[p.id,{p,key:'p'+i}]))
  const visible=links.filter(l=>byId.has(l.from.process)&&byId.has(l.to.process))
  const current=visible.filter(l=>l.current)
  const areas=new Map<string,string>()
  const graph=new dagre.graphlib.Graph({compound:true,multigraph:true})
  graph.setGraph({rankdir:'LR',ranksep:28,nodesep:62,edgesep:38,marginx:12,marginy:12})
  for(const {p,key} of byId.values()){
    const area=areas.get(p.businessArea)??'area'+areas.size
    if(!areas.has(p.businessArea)){
      areas.set(p.businessArea,area)
      graph.setNode(area,{})
    }
    graph.setNode(key,{width:158,height:84})
    graph.setParent(key,area)
  }
  current.forEach((l,i)=>graph.setEdge(byId.get(l.from.process)!.key,byId.get(l.to.process)!.key,
    {labelpos:'c',width:132,height:42},'link'+i))
  dagre.layout(graph)
  const {width,height}=graph.graph()
  return <section className="company-map" aria-label="Company process map">
    <div className="company-map-info">
      {failed?'Handoffs unavailable.':current.length? 'Planned handoffs · '+current.length:'No current handoffs in this view.'}
      {visible.length>current.length && ' Review outdated links in the process details.'}
    </div>
    <div ref={panel} className="company-map-scroll">
      <div className="company-map-sheet" style={{width,height}}>
        {[...areas].map(([name,key])=>{
          const a=graph.node(key)
          return <div className="company-map-area" key={key} title={name}
            style={{left:a.x-a.width/2,top:a.y-a.height/2,width:a.width,height:a.height}}>{name}</div>
        })}
        <svg width={width} height={height} aria-hidden="true">
          <defs><marker id={arrow} orient="auto" markerWidth="6" markerHeight="6" refX="6" refY="3">
            <path d="M0 0L6 3L0 6Z" fill="currentColor"/>
          </marker></defs>
          {graph.edges().map(e=><polyline key={e.name} fill="none" stroke="currentColor" strokeWidth="1.6"
            points={graph.edge(e).points.map((p:{x:number;y:number})=>p.x+','+p.y).join(' ')} markerEnd={'url(#'+arrow+')'}/>)}
        </svg>
        {graph.edges().map(e=>{
          const edge=graph.edge(e)
          const link=current[Number(e.name!.slice(4))]
          return <span className="company-map-link" key={e.name} style={{left:edge.x,top:edge.y}} title={link.output}>
            {link.output}
          </span>
        })}
        {[...byId.values()].map(({p,key})=>{
          const point=graph.node(key)
          return <button key={key} type="button" style={{left:point.x,top:point.y}} aria-pressed={selected===p.id}
            title={p.name+' · '+p.ownerRole} aria-label={p.businessArea+' / '+p.name+' · '+p.ownerRole} onClick={()=>choose(p.id)}>
            <b>{p.name}</b><small>{p.ownerRole}</small>
          </button>
        })}
      </div>
    </div>
    {!!current.length && <details><summary>Handoff details</summary>
      <ul>{current.map(l=><li key={l.id}>{byId.get(l.from.process)!.p.name} sends <b>{l.output}</b> to {byId.get(l.to.process)!.p.name}</li>)}</ul>
    </details>}
  </section>
}
