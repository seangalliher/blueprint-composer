import {useEffect,useEffectEvent,useRef,useState} from 'react'
import type {ManagedProcess} from '../domain/process-catalog'
import {handoffTrace,type Link} from '../ui/handoff-trace'

type Cursor={key:string;start:string;choices:string[];index:number;elapsed:number;since?:number}
export type TraceReturn={company:string;process:string;cursor:Cursor}
const duration=4500
function suspended(cursor:Cursor,now:number):Cursor{
  const delta=cursor.since===undefined?0:Math.max(0,now-cursor.since)
  return {...cursor,elapsed:Math.min(duration,cursor.elapsed+delta),since:undefined}
}

export function useHandoffTrace(links:Link[],selected:string,local:ManagedProcess[],move:(id:string)=>void,
  company:string,revision:number|undefined,point?:TraceReturn){
  const [pending,consume]=useState(point)
  const [changed,notice]=useState('')
  const focusReturn=useRef(!!point)
  const [cursor,set]=useState<Cursor>()
  const editing=useRef<HTMLDivElement>(null)
  const play=useRef<HTMLButtonElement>(null)
  const toggle=useRef<HTMLButtonElement>(null)
  const key=JSON.stringify([company,revision,links.map(l=>[l.id,l.current])])
  if(pending){
    if(pending.company!==company || pending.process!==selected)consume(undefined)
    else if(revision!==undefined){
      consume(undefined)
      if(pending.cursor.key===key)set(pending.cursor)
      else notice(selected)
    }
  }
  if(changed && changed!==selected)notice('')
  useEffect(()=>{
    if(!focusReturn.current || !cursor)return
    focusReturn.current=false
    const target=play.current?.disabled?toggle.current:play.current
    target?.focus()
  },[cursor])
  const path=handoffTrace(links,cursor?.start??selected,cursor?.choices??[])
  const index=cursor?.index??0
  const previous=path.route[index-1]
  const next=path.route[index]
  const running=cursor?.since!==undefined
  const here=previous?.to.process??cursor?.start
  if(cursor && (cursor.key!==key || here!==selected || index>path.route.length))set(undefined)
  function jump(i:number,started?:number){
    if(!cursor || i<0 || i>path.route.length)return
    set({...cursor,index:i,elapsed:0,since:path.route[i]?started:undefined})
    move(path.route[i-1]?.to.process??cursor.start)
  }
  function pause(now:number){
    if(cursor && cursor.since!==undefined)set(suspended(cursor,now))
  }
  const advance=useEffectEvent((now:number)=>{if(running)jump(index+1,now)})
  const hide=useEffectEvent((now:number)=>{if(document.hidden)pause(now)})
  useEffect(()=>{
    if(cursor?.since===undefined)return
    const timer=setTimeout(()=>advance(performance.now()),Math.max(0,duration-cursor.elapsed-(performance.now()-cursor.since)))
    const onHide=()=>hide(performance.now())
    document.addEventListener('visibilitychange',onHide)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',onHide)}
  },[cursor])
  const byId=new Map(local.map(p=>[p.id,p]))
  const place=(id:string)=>{
    const p=byId.get(id)
    return p?p.businessArea+' / '+p.name:'Unavailable process'
  }
  const available=!!selected && links.some(l=>l.current && l.from.process===selected)
  const start={key,start:selected,choices:[],index:0,elapsed:0}
  const controls=(available || cursor) && <button ref={toggle} aria-expanded={!!cursor}
    onClick={e=>{
      if(editing.current){
        editing.current.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')?.focus()
        return
      }
      if(cursor && !available)e.currentTarget.parentElement?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus()
      focusReturn.current=false
      notice('')
      set(cursor?undefined:start)
    }}>{cursor?'End rehearsal':'Rehearse handoffs'}</button>
  const panel=changed?<p role="status">Handoffs changed. Review the updated route before rehearsing again.</p>:cursor && <section className="handoff-trace" aria-label="Handoff rehearsal">
    <small>Design rehearsal · No workflows run</small>
    <div role="status" aria-atomic="true">
      <strong>{index+1} · {place(selected)}</strong>
      {previous && <div>Received {previous.output} from {place(previous.from.process)}</div>}
      <div>{next?next.output+' → '+place(next.to.process):path.reason}</div>
    </div>
    {!next && path.options.length>0 && <label>Next handoff
      <select value="" onChange={e=>{
        if(!e.target.value)return
        set({...cursor,choices:[...path.route.map(l=>l.id),e.target.value]})
        requestAnimationFrame(()=>play.current?.focus())
      }}>
        <option value="">Choose a route</option>
        {path.options.map(l=><option key={l.id} value={l.id} disabled={!l.current}>
          {l.output} → {place(l.to.process)}{!l.current?' · Review required':''}
        </option>)}
      </select>
    </label>}
    <div className="pf-actions">
      <button disabled={!index} onClick={()=>{jump(index-1);if(index===1)play.current?.focus()}}>Previous stop</button>
      <button ref={play} disabled={!next && !index} onClick={()=>{
        if(running)pause(performance.now())
        else if(!next)jump(0,performance.now())
        else set({...cursor,since:performance.now()})
      }}>{running?'Pause':!next && index?'Replay':cursor.elapsed?'Resume':'Play'}</button>
      <button disabled={!next} onClick={()=>{jump(index+1);if(index+1===path.route.length)play.current?.focus()}}>Next stop</button>
    </div>
  </section>
  function bookmark():TraceReturn|undefined{
    if(cursor)return {company,process:selected,cursor:suspended(cursor,performance.now())}
  }
  return {bookmark,editing,controls,panel,active:!!cursor,leg:cursor && next?{id:next.id,duration,elapsed:cursor.elapsed,since:cursor.since}:undefined}
}
