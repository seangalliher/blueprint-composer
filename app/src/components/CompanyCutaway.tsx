import { useState } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import './CompanyCutaway.css'

type Room = Pick<ManagedProcess, 'id' | 'businessArea' | 'name' | 'blueprintId' | 'workflows'>

// Orthographic projection. A bay belongs to one process, never a physical address.
function Bay({room,number,design,active,turned,choose}:{
  room:Room; number:number; design?:Blueprint; active:boolean; turned:boolean; choose:()=>void
}) {
  const face=active?'var(--pbc-link)':'var(--pbc-surface)'
  const ink=active?'var(--pbc-surface)':'var(--pbc-link)'
  const point=(x:number,y:number,z:number)=>[126+(turned?y-x:x-y)*1.11,48+(x+y)*.48-z]
  function block(x:number,y:number,z:number,w:number,d:number,h:number,color:string) {
    const plane=(height:number)=>[point(x,y,height),point(x+w,y,height),point(x+w,y+d,height),point(x,y+d,height)]
    const a=plane(z),b=plane(z+h)
    return <g fill={color}>
      <polygon points={[a[1],a[2],b[2],b[1]].join(' ')}/>
      <polygon points={[a[2],a[3],b[3],b[2]].join(' ')}/>
      <polygon points={[a[2],a[3],b[3],b[2]].join(' ')} fill="currentColor" opacity=".22"/>
      <polygon points={b.join(' ')}/>
    </g>
  }
  const agents=design?.nodes.filter(n=>n.kind==='agent').length
  return <button onClick={choose} aria-pressed={active}>
    <svg viewBox="0 0 252 160" aria-hidden="true" stroke="currentColor" strokeWidth=".8" strokeLinejoin="round">
      {block(0,0,-7,100,100,7,face)}
      {block(0,0,0,100,3,38,'var(--pbc-accent-soft)')}
      {block(0,0,0,3,100,38,'var(--pbc-surface-soft)')}
      {[8,30,52,74].map(x=><g key={x}>
        {block(x,4,8,17,1,24,'var(--pbc-surface)')}
        {block(4,x,8,1,17,24,'var(--pbc-accent-soft)')}
      </g>)}
      {block(12,18,0,10,19,14,ink)}
      {block(43,18,0,10,19,14,ink)}
      {block(10,15,14,46,25,3,'var(--pbc-surface)')}
      {block(20,21,17,24,3,14,'var(--pbc-link)')}
      {block(26,45,0,12,12,10,'var(--pbc-accent-soft)')}
      {block(26,56,9,12,2,12,'var(--pbc-accent-soft)')}
      {room.workflows.length>0 && <g>
        {block(70,14,0,16,18,28,'var(--pbc-surface-soft)')}
        {[5,12,19].map(z=><g key={z}>{block(72,32,z,12,1,3,'var(--pbc-link)')}</g>)}
      </g>}
      {!!agents && <g>
        {block(65,57,0,20,20,8,'var(--pbc-accent-soft)')}
        <circle cx={point(75,67,23)[0]} cy={point(75,67,23)[1]} r="10" fill="var(--pbc-success)" stroke="var(--pbc-surface)" strokeWidth="2"/>
      </g>}
    </svg>
    <span>{number} · {room.name}</span>
    <small>{design?'v'+design.version+' · '+agents+(agents===1?' agent step':' agent steps'):'Design unavailable'} · {room.workflows.length} workflow {room.workflows.length===1?'link':'links'}</small>
  </button>
}

export function CompanyCutaway({areas,visible,designs,selected,select}:{
  areas:string[]
  visible:Room[]
  designs:Blueprint[]
  selected?:string
  select:(id:string)=>void
}) {
  const [turned,rotate]=useState(false)
  const floors=new Map<string,Room[]>()
  const revisions=new Map(designs.map(d=>[d.id,d]))
  for(const room of visible) {
    const group=floors.get(room.businessArea) ?? []
    group.push(room)
    floors.set(room.businessArea,group)
  }
  if(!visible.length) return null
  return <div className="company-cutaway">
    <div className="pf-between"><small>● Agent step · ▤ Linked workflow</small>
      <button aria-pressed={turned} onClick={()=>rotate(!turned)}>Reverse view</button>
    </div>
    {areas.map((area,index)=>{
      const rooms=floors.get(area)
      if(!rooms) return null
      return <section key={area} aria-label={area}>
        <h3>Floor {index+1} · {area}</h3>
        <div className="room-grid">
          {rooms.map((room,i)=><Bay key={room.id} room={room} design={revisions.get(room.blueprintId)}
            number={i+1} active={room.id===selected} turned={turned} choose={()=>select(room.id)}/>)}
        </div>
      </section>
    })}
  </div>
}
