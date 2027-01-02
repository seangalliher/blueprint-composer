import { useState, useRef, useMemo, useEffect, useLayoutEffect, type RefObject } from 'react'
import {CircleAlert,CircleCheck,Clock} from 'lucide-react'
import {routeCurve,visiblePins} from '../ui/room-projection'
import { companyFloors, sceneWindow, type Space } from '../ui/company-floors'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import type { Anchor } from '../ui/company-scene'
import type { roomLayer } from '../ui/room-layer'
import './CompanyCutaway.css'

type Room = Pick<ManagedProcess, 'id' | 'businessArea' | 'name' | 'blueprintId' | 'workflows'>

// Orthographic projection. A bay belongs to one process, never a physical address.
function Bay({room,level,badge,drawing,active,turned,choose,compact}:{
  compact?:boolean
  room:Space; level:number; badge?:string; drawing:boolean; active:boolean; turned:boolean; choose:()=>void
}) {
  const face=room.clash?'var(--pbc-danger)':active?'var(--pbc-link)':'var(--pbc-surface)'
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
  const {agents,revision,number}=room
  return <button onClick={choose} data-clash={room.clash} aria-pressed={active}>
    {drawing && <svg viewBox="0 0 252 160" aria-hidden="true" stroke="currentColor" strokeWidth=".8" strokeLinejoin="round">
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
      {room.links>0 && <g>
        {block(70,14,0,16,18,28,'var(--pbc-surface-soft)')}
        {[5,12,19].map(z=><g key={z}>{block(72,32,z,12,1,3,'var(--pbc-link)')}</g>)}
      </g>}
      {!!agents && <g>
        {block(65,57,0,20,20,8,'var(--pbc-accent-soft)')}
        <circle cx={point(75,67,23)[0]} cy={point(75,67,23)[1]} r="10" fill="var(--pbc-success)" stroke="var(--pbc-surface)" strokeWidth="2"/>
      </g>}
    </svg>}
    <span>Floor {level} · Room {number} · {room.name}</span>
    {badge && <strong>{badge}</strong>}
    {!compact && <small>{revision!==undefined?'v'+revision+' · '+agents+(agents===1?' agent step':' agent steps'):'Design unavailable'} · {room.links} workflow {room.links===1?'link':'links'}</small>}
  </button>
}

type SceneHandle=ReturnType<typeof import('../ui/company-scene').createScene>

type Leg={id:string;duration:number;elapsed:number;since?:number}

function Transfer({leg,d}:{leg:Leg;d:string}){
  const dot=useRef<SVGCircleElement>(null)
  useLayoutEffect(()=>{
    const marker=dot.current
    const path=marker?.previousElementSibling
    if(!marker || !(path instanceof SVGPathElement))return
    const length=path.getTotalLength()
    let frame=0
    const draw=()=>{
      const elapsed=leg.elapsed+(leg.since===undefined?0:performance.now()-leg.since)
      const at=path.getPointAtLength(length*Math.min(1,elapsed/leg.duration))
      marker.setAttribute('cx',String(at.x))
      marker.setAttribute('cy',String(at.y))
      if(leg.since!==undefined && elapsed<leg.duration)frame=requestAnimationFrame(draw)
    }
    draw()
    return ()=>cancelAnimationFrame(frame)
  },[leg,d])
  return <circle className="route-transfer" ref={dot} r="8" data-paused-fraction={leg.since===undefined?leg.elapsed/leg.duration:undefined}/>
}

export function CompanyCutaway({clash,period,operating,compact,showPlanned,company,angles,overlay,counts,routes,leg,shared,area,highlight,focusAreas,areas,local,visible,designs,selected,select,inspect}:{
  compact?:boolean
  clash?:ReadonlyMap<string,string>
  period?:{missed:boolean;end:string}
  operating?:{summit?:boolean; missed?:boolean; waiting?:number; room?:string; follow?:()=>void}
  showPlanned?:boolean
  company:string
  angles:RefObject<Map<string,number>>
  overlay:ReturnType<typeof roomLayer>
  counts:Map<string,number>
  leg?:Leg
  routes:{from:string;to:string;label:string}[]
  shared:boolean
  area:string
  highlight?:string
  focusAreas?:string[]
  areas:string[]
  local:Room[]
  visible:Room[]
  designs:Blueprint[]
  selected?:string
  inspect:(area:string)=>void
  select:(id:string)=>void
}) {
  const summit=!!operating?.summit
  const [turned,rotate]=useState(false)
  const [mode,setMode]=useState<'loading'|'drawing'|'model'>('loading')
  const [hover,describe]=useState('')
  const [large,enlarge]=useState(false)
  const canvas=useRef<HTMLCanvasElement>(null)
  const scene=useRef<SceneHandle | undefined>(undefined)
  const floors=useMemo(()=>companyFloors(areas,local,new Set(visible.map(r=>r.id)),designs)
    .filter(f=>focusAreas?focusAreas.includes(f.name):!area || f.name===area)
    .map(f=>focusAreas?{...f,highlighted:true}:clash?{...f,rooms:f.rooms.map(room=>clash.has(room.id)?{...room,clash:true}:room)}:f),
  [area,focusAreas,areas,local,visible,designs,clash])
  const [isolation,isolate]=useState('')
  const addresses=new Map(floors.flatMap(f=>f.rooms.filter(r=>r.matched).map(r=>
    [r.id,'Floor '+f.level+' · Room '+r.number+' · '+r.name] as const)))
  const options=useMemo(()=>{
    const scope=new Set(visible.map(p=>p.id))
    return routes.filter(r=>scope.has(r.from) && scope.has(r.to))
      .map(r=>({...r,key:JSON.stringify([company,selected,r.from,r.to])}))
  },[routes,visible,company,selected])
  const single=options.length>1 && !leg?options.find(o=>o.key===isolation):undefined
  const shown=useMemo(()=>single?[single]:options,[single,options])
  const levels=useMemo(()=>{
    const partners=new Set(shown.flatMap(r=>r.from===selected?[r.to]:r.to===selected?[r.from]:[]))
    if(!visible.length && focusAreas)return floors.slice(0,3)
    return sceneWindow(floors,selected,partners)
  },[floors,selected,shown,focusAreas,visible.length])
  const [spread,spreadFloors]=useState(false)
  const multiRow=levels.some(f=>f.rooms.length>3)
  const separate=multiRow || (levels.length>1 && spread)
  const [furnished,showFloors]=useState(false)
  const [anchors,project]=useState<Anchor[]>([])
  const pick=useRef(select)
  useLayoutEffect(()=>{pick.current=select},[select])
  const available=!!visible.length || (!!focusAreas && floors.length>0)
  useEffect(()=>{
    const target=canvas.current
    if(!target || !available)return
    let disposed=false
    function fallback(){
      if(disposed)return
      scene.current?.dispose()
      scene.current=undefined
      setMode('drawing')
    }
    target.addEventListener('webglcontextlost',fallback)
    import('../ui/company-scene').then(({createScene})=>{
      if(disposed)return
      if(!target.getContext('webgl2',{alpha:true,antialias:true}))return fallback()
      scene.current=createScene(target,id=>pick.current(id),describe,showFloors,project,
        angles.current.get(company),angle=>angles.current.set(company,angle),summit)
      setMode('model')
    }).catch(fallback)
    return ()=>{
      disposed=true
      target.removeEventListener('webglcontextlost',fallback)
      scene.current?.dispose()
      scene.current=undefined
    }
  },[available,angles,company,summit])
  useEffect(()=>{
    if(mode!=='model' || !available)return
    const redraw=()=>scene.current?.update(levels,selected,separate)
    redraw()
    const observer=new MutationObserver(redraw)
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-palette','style']})
    return ()=>observer.disconnect()
  },[mode,levels,selected,available,separate])
  if(!available)return null
  const model=mode==='model'
  const {Icon,name}=overlay
  const rooms=new Map(levels.flatMap(f=>f.rooms.filter(r=>r.matched).map(r=>[r.id,r] as const)))
  const arrows=shown.flatMap(({from,to,key})=>{
    const a=anchors.find(p=>p.id===from)
    const b=anchors.find(p=>p.id===to)
    if(!a || !b || !rooms.has(from) || !rooms.has(to))return []
    const curve=routeCurve(a,b)
    if(!curve)return []
    const {d,angle,scale}=curve
    return [<g key={key}>
      <path d={d}/>
      {leg && <Transfer leg={leg} d={d}/>}
      <circle cx={a.x} cy={a.y} r="5"/>
      <polygon points="0,0 -15,-8 -15,8" transform={'translate('+b.x+' '+b.y+') rotate('+angle+') scale('+scale+')'}/>
    </g>]
  })
  const pins=anchors.filter(p=>counts.has(p.id) && rooms.has(p.id))
  const center=pins.reduce((a,p)=>({x:a.x+p.x/pins.length,y:a.y+p.y/pins.length}),{x:0,y:0})
  const verdict=period && (period.missed?'Target missed':'Target met')
  const reviewed=period && selected && rooms.has(selected) && anchors.find(point=>point.id===selected)
  const conflict=clash && anchors.find(point=>rooms.has(point.id) && clash.has(point.id) && (!selected || selected===point.id))
  const badge=(id:string)=>clash?.get(id) ?? (id===selected && verdict ? verdict : counts.has(id)?name+' · '+counts.get(id):undefined)
  const queued=operating?.room && anchors.find(point=>point.id===operating.room)
  return <div className="company-cutaway" data-operating={!!operating} data-scene={mode} data-large={large && model}>
    <div className="pf-between"><small>Floor = business area · Room = business process</small>
      {model && !summit && furnished && !multiRow && levels.length>1 && <button onClick={()=>spreadFloors(!spread)}>{spread?'Assemble floors':'Separate floors'}</button>}
      {model && <button aria-pressed={large} onClick={()=>enlarge(!large)}>{large?'Fit panel':'Enlarge model'}</button>}
      <button onClick={()=>{if(model)scene.current?.rotate();else rotate(!turned)}}>{model?'Rotate 90°':'Reverse view'}</button>
    </div>
    {visible.length>1 && (!compact || rooms.size<visible.length) && <div className="room-picker">
      <select aria-label="Go to a process room" value={rooms.has(selected??'')?selected:''}
        onChange={e=>select(e.target.value)}>
        <option value="" disabled>Go to a process room…</option>
        {floors.filter(f=>f.rooms.some(r=>r.matched)).map(f=>
          <optgroup key={f.level} label={'Floor '+f.level+' · '+f.name}>
            {f.rooms.filter(r=>r.matched).map(r=>
              <option key={r.id} value={r.id}>Floor {f.level} · Room {r.number} · {r.name}</option>)}
          </optgroup>)}
      </select>
      {model && rooms.size<visible.length && <small role="status">
        Showing {rooms.size} of {visible.length} matching rooms in 3D. All matches are listed below.
      </small>}
    </div>}
    {summit && operating?.waiting && (!model || !furnished || !queued) &&
      <button className="op-queue" onClick={operating.follow}><Clock/>{operating.room} · {operating.waiting} waiting for approval</button>}
    <div className="scene-window" hidden={!model}>
      <canvas ref={canvas} aria-hidden="true"/>
      {model && conflict && <span className="clash-pin" style={{left:conflict.x,top:conflict.y}}>
        <CircleAlert aria-hidden="true"/>{clash?.get(conflict.id)}
      </span>}
      {model && reviewed && period && <span className="reviewed-room" data-missed={period.missed}
        style={{left:reviewed.x,top:reviewed.y}} aria-hidden="true">
        {period.missed?<CircleAlert/>:<CircleCheck/>}{verdict}
      </span>}
      {model && furnished && queued && operating?.waiting && <button className="op-pin"
        style={{left:queued.x,top:queued.y}} onClick={operating.follow}>
        <Clock/>{operating.waiting} waiting for approval</button>}
      {model && arrows.length>0 && <svg className="room-routes" aria-hidden="true">{arrows}</svg>}
      {model && shared && pins.length>1 && <svg className="room-trace" aria-hidden="true">
        {pins.map(p=><line key={p.id} x1={center.x} y1={center.y} x2={p.x} y2={p.y}/>)}
      </svg>}
      {model && visiblePins(pins,selected).map(({id,x,y})=>{
        const label=badge(id)+' · '+rooms.get(id)!.name
        return <button key={id} className="room-pin" style={{left:x,top:y}} title={label}
          aria-label={label} aria-pressed={selected===id} onClick={()=>select(id)}>
          <Icon aria-hidden="true"/>{counts.get(id)}
        </button>
      })}
      <div className="scene-floors">
        {levels.filter(f=>showPlanned || f.rooms.length).map(floor=><button key={floor.level} data-late={summit && operating?.missed!==false && floor.name==='Finance'} onClick={()=>inspect(floor.name)} data-selected={floor.highlighted || floor.name===highlight || floor.rooms.some(room=>room.id===selected && room.matched)}>
          {operating?String(floor.level).padStart(2,'0')+'  ':'Floor '+floor.level+' · '}{floor.name}{!floor.rooms.length && " · No processes yet"}
        </button>)}
      </div>
    </div>
    {model && <p className="scene-guide">{hover || (!visible.length?'Drag to rotate.':arrows.length?'Arrows show proposed process handoffs.':shared?'Shared use across processes · Lines show where the same object is used.':pins.length?'Select a marker to see the mapped objects.':'Drag to rotate. Select a room to explore a process.')}{furnished && !hover && ' Interiors are illustrative.'}</p>}
    {mode==='drawing' && <p>Showing a drawing because interactive 3D is unavailable.</p>}
    {options.length>0 && <div className="room-directions" role="group" aria-label="Proposed process handoffs">
      {options.length>1 && <select aria-label="Show handoff" value={single?.key??''} onChange={e=>isolate(e.target.value)}>
        <option value="">All handoffs ({options.length})</option>
        {options.map(r=><option key={r.key} value={r.key}>{r.label} · {addresses.get(r.from)} → {addresses.get(r.to)}</option>)}
      </select>}
      {shown.length===1 && <div>
        {!compact && <strong>{shown[0].label}</strong>}
        <div>From {addresses.get(shown[0].from)}</div>
        <div>To {addresses.get(shown[0].to)}</div>
      </div>}
      {model && arrows.length<shown.length && <small>{shown.length===1?'Rooms overlap. Rotate to separate them.':'Some routes are hidden. Choose a handoff to see its rooms.'}</small>}
    </div>}
    {floors.map(floor=>{
      const rooms=floor.rooms.filter(room=>room.matched)
      if(!model && showPlanned && !floor.rooms.length)return <section key={floor.name} aria-label={floor.name}>
        <button onClick={()=>inspect(floor.name)}>Floor {floor.level} · {floor.name} · No processes yet</button>
      </section>
      if(!rooms.length)return null
      return <section key={floor.name} aria-label={floor.name}>
        <h3>Floor {floor.level} · {floor.name}</h3>
        <div className="room-grid">
          {rooms.map(room=><Bay compact={compact} key={room.id} level={floor.level} badge={badge(room.id)} room={room} drawing={!model}
            active={room.id===selected} turned={turned} choose={()=>select(room.id)}/>)}
        </div>
      </section>
    })}
  </div>
}
