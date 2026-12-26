import { useState } from 'react'
import type { CurrentState } from '../domain/current-state'
import { starts } from '../domain/workflow-start'
import { GitBranch, Play, Repeat, Square, Workflow } from 'lucide-react'
import './CurrentStateMap.css'

type Step = CurrentState['steps'][number]
const labels = {...starts,manual:'Manual',unknown:'Unrecognized start'}
function icon(role:Step['role']) {
  if(role==='Decision'||role==='Choice') return GitBranch
  if(role==='Repeat until'||role==='For each') return Repeat
  if(role==='End') return Square
  return Workflow
}

export function CurrentStateMap({map,saved=false,review,annotate}:{map:CurrentState; saved?:boolean;
  review?:ReadonlyArray<{step:number;status:string}>;annotate?:(step:number)=>React.ReactNode}) {
  const [focus,select]=useState<number>()
  const active=map.steps.find(s=>s.id===focus)
  const byId=new Map(map.steps.map(s=>[s.id,s]))
  const children=new Map<number,Step[]>()
  for(const step of map.steps) {
    const parent=step.parent ?? 0
    const list=children.get(parent) ?? []
    list.push(step)
    children.set(parent,list)
  }
  function draw(parent:number) {
    const levels=new Map<number,number>()
    const groups=new Map<string,Step[]>()
    for(const s of children.get(parent) ?? []) {
      const level=1+Math.max(0,...s.after.map(p=>levels.get(p.id) ?? 0))
      levels.set(s.id,level)
      const key=JSON.stringify([s.branch,level])
      const row=groups.get(key) ?? []
      row.push(s)
      groups.set(key,row)
    }
    return [...groups].map(([key,row])=><div key={key} className="cs-level">
      {row[0].branch && <strong>{row[0].branch} · #{parent}</strong>}
      {row.length>1 && <small>Separate paths · {row.length} steps</small>}
      <div className="cs-paths">{row.map(step=>{
        const Icon=icon(step.role)
        const related=active && (active.parent===step.id || step.parent===active.id ||
          active.after.some(p=>p.id===step.id) || step.after.some(p=>p.id===active.id))
        return <div key={step.id}>
          <button type="button" aria-pressed={step.id===focus} data-related={!!related}
            onClick={()=>select(step.id===focus ? undefined : step.id)}>
            <span><Icon size={15} aria-hidden="true"/> #{step.id} · {step.role}</span>
            <strong>{step.label}</strong>
            {review?.some(i=>i.step===step.id) && <small>{review.find(i=>i.step===step.id)?.status==='confirmed' ?
              'Owner confirmed' : 'Open question'}</small>}
            <small>{step.after.length ? 'After '+step.after.map(p=>'#'+p.id+' '+p.states.join(' or ')).join(' and ') :
              step.parent ? 'Starts inside #'+step.parent : 'From start'}</small>
          </button>
          {step.id===focus && <div className="cs-detail" role="status">
            {step.after.map(p=><p key={p.id}>Requires {byId.get(p.id)?.label} · {p.states.join(' or ')}</p>)}
            {map.steps.filter(s=>s.after.some(p=>p.id===step.id)).map(s=><p key={s.id}>Leads to #{s.id} · {s.label} on {s.after.find(p=>p.id===step.id)?.states.join(' or ')}</p>)}
            {step.role==='Other'?'Check this operation in Studio.':step.role==='Decision'||step.role==='Choice'?
              'Ask the owner which business rule determines the path.':'Confirm who owns this step and what happens outside the workflow.'}
          </div>}
          {step.id===focus && annotate?.(step.id)}
          {children.has(step.id) && <details open={parent===0}><summary>Inside #{step.id} · {children.get(step.id)?.length} direct steps</summary>{draw(step.id)}</details>}
        </div>
      })}</div>
    </div>)
  }
  return <section className="cs-map" aria-label={saved?'Saved baseline':'Current-state blueprint'}>
    <h3>{saved?'Saved baseline':'Current-state blueprint'}</h3>
    <small>Studio definition · {new Date(map.start.checkedAt).toLocaleString()} · {map.steps.length} steps</small>
    <p>Configured paths only. Select a step to trace its dependencies. Numbers identify steps, not execution order.</p>
    <strong className="cs-start"><Play size={15} aria-hidden="true"/>{labels[map.start.kind]} {map.start.interval}</strong>
    {draw(0)}
    <p>Confirm the process boundaries, people and business outcome with the owner. Conditions, data values and actual runs are excluded. {saved?'Saved locally for this company process.':'Closing discards this preview.'}</p>
  </section>
}
