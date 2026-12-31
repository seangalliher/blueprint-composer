import {useRef} from 'react'
import {CompanyCutaway} from './CompanyCutaway'
import {roomLayer} from '../ui/room-layer'
import type {summitTour} from '../domain/summit-tour'
import type {Stage} from '../domain/summit-scenario'

export type Tour=NonNullable<ReturnType<typeof summitTour>>

export function SummitRooms({tour,stage,room,leg,choose,locate}:{
  leg?:{id:string;elapsed:number;duration:number;since?:number};tour:Tour;stage:Stage;room?:string;choose:(id?:string)=>void;locate:(id:string)=>void
}){
  const angles=useRef(new Map<string,number>())
  const now=tour.at(stage)
  const current=tour.rooms.find(r=>r.id===room)??now.room
  const following=current===now.room
  const b=current.design
  const step=following?b.nodes.find(n=>n.id===now.step):undefined
  const origin=current===tour.finance?'Invoice collection':'Walkthrough only'
  return <section className="summit-rooms" aria-label="Invoice process rooms">
    <div className="desk-canvas">
      <CompanyCutaway compact company="summit" angles={angles} overlay={roomLayer('All')} counts={new Map()}
        shared={false} area="" areas={tour.areas} local={tour.rooms} visible={tour.rooms}
        designs={tour.rooms.map(r=>r.design)} selected={current.id} select={choose}
        inspect={area=>choose(tour.rooms.find(r=>r.businessArea===area)?.id)}
        leg={following?leg:undefined} routes={following && now.route?[now.route]:[]}/>
    </div>
    <div className="room-inspection">
      <div role="status" aria-atomic="true">
        <small>{current.businessArea} · {origin} · Blueprint v{b.version}</small>
        <h3>{current.name}</h3>
        {following && step?<p>{step.label}</p>:<p>{b.summary}</p>}
        {following && now.route && <p>{now.route.label}</p>}
        {current===tour.leaders && <p>Minutes per review · No observed results. The sample cannot establish savings.</p>}
      </div>
      {!following && <button onClick={()=>choose()}>Follow current step</button>}
      <button onClick={()=>locate(current.anchor)}>Inspect {current===tour.finance?'invoice process':current===tour.dock?'dock supervisor':'review metric'}</button>
      <details key={current.id}>
        <summary>Blueprint steps · {b.nodes.length}</summary>
        <ol>{b.nodes.map(n=><li key={n.id} aria-current={step===n?'step':undefined}>
          <b>{n.label}</b> · {n.lane}
          <p>{n.description}</p>
          {b.edges.filter(e=>e.from===n.id && e.label).map(e=><div key={e.id}>{e.label} → {b.nodes.find(d=>d.id===e.to)?.label}</div>)}
        </li>)}</ol>
      </details>
    </div>
  </section>
}
