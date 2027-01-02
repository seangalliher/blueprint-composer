import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { caseDetail, stepWorkload, type goalEvidence } from '../domain/goal-evidence'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { ReviewSource } from '../domain/company-change'
import { ChangePlans } from './ChangePlans'
import { LaneBoard } from './LaneBoard'

type Report=ReturnType<typeof goalEvidence>[number]

export function OperatingView({row,origin,process,design,panel,action,children,details,single}:{
  row?:Report;origin?:ReviewSource;process?:ManagedProcess;design?:Blueprint;panel:HTMLDivElement|null
  action:ReactNode;children:ReactNode;details:ReactNode;single:boolean
}){
  const [following,follow]=useState(false)
  const [index,choose]=useState(0)
  const [visit,select]=useState<number|string>(0)
  const trace=row?.sample.trace
  const record=trace?.records[index]
  const detail=row && row.revisionCurrent && !row.simulation && row.identity && design && process &&
    trace && record && trace.process===process.id && trace.processVersion===process.version &&
    trace.blueprint===design.id && trace.version===design.version && caseDetail(row,index,design)
  const available=detail && detail.events.length>0 && detail.events.every(event=>event.label)
  const current=following && available && detail ? detail : undefined
  const selected=typeof visit==='number'?current?.events[visit]?.step:visit
  const visits=new Set(current?.events.map(e=>e.step))
  const step=current && visits.has(selected??'') && design?.nodes.find(n=>n.id===selected)
  const workload=row && step && origin && origin.reference===row.reference && origin.stage===row.stage
    ? stepWorkload(row,step.id) : undefined
  const propose=workload && origin && step && ['approval','agent','read','action'].includes(step.kind) && trace && process && design &&
    <ChangePlans company={trace.company} origin={{process:process.id,review:origin}}
      scope={{company:trace.company,source:process.id,version:process.version,blueprint:design.id,revision:design.version}}
      step={{id:step.id,label:step.label,workload}}/>
  return <>
    {panel && createPortal(propose || (available ?
      <button className="desk-add" onClick={()=>follow(!following)}>
        {current?<><ArrowLeft/>Back to results</>:<>Follow a case <ArrowRight/></>}
      </button> : action),panel)}
    <div className="operate-model" data-single={single}>
      {current && design && selected ?
        <LaneBoard blueprint={design} visits={visits} selected={selected} select={id=>{
          const first=current.events.findIndex(e=>e.step===id)
          select(first<0?id:first)
        }} studio/> : children}
    </div>
    <div className="stage-canvas" data-stage-content="Operate">
      {current && trace && record && design ?
        <section className="canvas-results reported-case" aria-label="Reported case">
          {propose && <button type="button" onClick={()=>follow(false)}><ArrowLeft/>Back to results</button>}
          <header><h2>{record.scenario}</h2>
            <p>Operator report · {current.correct===null?'No verdict':current.correct?'Marked correct':'Marked incorrect'}</p>
          </header>
          <label>Case in this report
            <select value={index} onChange={e=>{choose(Number(e.target.value));select(0)}}>
              {trace.records.map((r,i)=><option key={i} value={i}>{i+1} · {r.scenario}</option>)}
            </select>
          </label>
          <h3>Recorded visits · UTC</h3>
          <ol>{current.events.map((event,i)=><li key={i}>
            <button aria-pressed={visit===i} onClick={()=>select(i)}>
              <strong>{event.label}{event.repeat?' · Repeat visit':''}</strong>
              <span>{design.nodes.find(n=>n.id===event.step)?.lane}</span>
              <time dateTime={event.at}>{event.at.replace('T',' ').slice(0,19)}</time>
            </button>
          </li>)}</ol>
          {!visits.has(selected??'') && <p role="status">No recorded visit to this step.</p>}
        </section> : details}
    </div>
  </>
}
