import { useState, type ReactNode } from 'react'
import type { ReviewSource } from '../domain/company-change'
import type { Company } from '../domain/companies'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { decisionsForTarget, goalEvidence } from '../domain/goal-evidence'
import { traceGoals, type GoalTrace } from '../domain/goal-trace'
import type { useCompanyGoals } from './useCompanyGoals'
import { roomPeriod, roomResult } from '../ui/room-result'
import { useReports } from './useReports'

type Entry={companyId:string;p:ManagedProcess;b?:Blueprint}

type Frame=(details:ReactNode,period?:ReturnType<typeof roomPeriod>,row?:ReturnType<typeof goalEvidence>[number],origin?:ReviewSource)=>ReactNode
const detailsOnly:Frame=details=>details

function RoomResults({entry,trace,operate,frame}:{entry:Entry;trace?:GoalTrace;operate:boolean;frame?:Frame}){
  const focused=!!frame
  const display:Frame=(content,period,row,origin)=>frame
    ? frame(<section className="canvas-results room-result" aria-label="Performance by business area">{content}</section>,period,row,origin)
    : content
  const journal=useReports(entry.p.id)
  const [now]=useState(Date.now)
  if(!journal)return display(<p role="status">{journal===null?'Results unavailable':'Loading results…'}</p>)
  const current=goalEvidence(entry,journal,now).filter(row=>row.revisionCurrent)
  const sampleCount=operate ? current.find(row=>row.simulation)?.sample.summary.count : undefined
  const rows=current.filter(row=>!row.simulation)
  const targets=trace?.paths.map(({objective,result})=>({
    objective,result,reports:decisionsForTarget(rows,result.id,trace.revision),
  }))??[]
  const hasReviews=targets.some(t=>t.reports.length)
  const period=focused ? roomPeriod(targets,now) : undefined
  const primary=period && targets.length===1
    ? targets[0].reports.find(r=>r.review.end===period.end)?.review : undefined
  const report=primary && rows.find(r=>r.reviews.includes(primary))
  const origin=primary?.decision==='Explore a change' && report && !report.simulation && report.identity ? {
    reference:report.reference,stage:report.stage,previous:primary.previous,result:primary.result,revision:primary.revision,
  } : undefined
  const percent=primary?.unit.endsWith('(%)')?'%':''
  const summary=!hasReviews?'No results yet':!period?'Check the review context':
    entry.p.name+(period.missed ? targets.length===1?' missed its target':' missed a target':
      targets.length===1?' met its target':' met its targets')
  return display(<>
    {focused && <header><h2>{summary}</h2>
      {primary && <div className="op-rate">
        <strong>{primary.reading?.toLocaleString(undefined,{maximumFractionDigits:2})}{percent}</strong>
        <span>{primary.unit.replace(' (%)','')} · Goal {primary.target.target}{percent}</span>
      </div>}
      {period && <p>Operator report · {period.start} – {period.end}</p>}
    </header>}
    {sampleCount!==undefined && <p>Sample · {sampleCount} simulated {sampleCount===1?'case':'cases'} · Excluded from goal reviews</p>}
    {targets.map(({objective,result,reports})=>{
      return <div key={result.id} className={focused?'review-target':'room-result'}>
        <strong>{objective.name}</strong>
        <p>{result.metric}{!primary && ' · Target '+result.target} · {result.period}</p>
        {primary && reports.length>1 && <h3>Earlier reviews</h3>}
        {!reports.length && (!focused || hasReviews) && <span>No results yet</span>}
        {reports.toSorted((a,b)=>b.review.end.localeCompare(a.review.end)).map(({review,context,index})=>{
          if(review===primary)return null
          const status=roomResult(review,context==='Scope confirmed at review')
          return <div key={index} data-result={status??'Unconfirmed'}>
            <strong>{status??context}</strong>
            {review.end!==period?.end && <p>Operator report · {review.start} – {review.end}</p>}
            {status && <span>{review.unit} · {review.reading?.toFixed(2)}</span>}
          </div>
        })}
      </div>
    })}
  </>,period,report,origin)
}

export function PerformanceCanvas({company,goals,local,blueprints,areas,select,scope,frame=detailsOnly}:{
  frame?:Frame
  scope?:{area:string;process?:string}
  company:Company;goals:ReturnType<typeof useCompanyGoals>;local:ManagedProcess[]
  blueprints:Blueprint[];areas:string[];select:(id:string)=>void
}){
  if(goals.failed)return frame(<p role="status">Company goals unavailable. <button onClick={goals.retry}>Try again</button></p>)
  if(goals.model===undefined)return frame(<p role="status">Loading company goals…</p>)
  const entries=local.map(p=>({companyId:company.id,p,b:blueprints.find(b=>b.id===p.blueprintId)}))
  const traces=traceGoals(company,goals.model,entries)
  const matches=({p}:Entry)=>scope?.process ? p.id===scope.process : !scope?.area || p.businessArea===scope.area
  const linked=entries.some(entry=>matches(entry) && traces.get(entry.p.id)?.paths.length)
  const selected=scope?.process && linked && entries.find(matches)
  if(selected)return <RoomResults key={selected.p.id} entry={selected} trace={traces.get(selected.p.id)} operate frame={frame}/>
  return frame(<section className="canvas-results" aria-label="Performance by business area">
    <header>{!scope && <small>Company goal reviews</small>}
      <h2>{linked?scope?'How are processes performing?':'Results by process':'No results yet'}</h2>
      {!(scope && linked) && <p>{!entries.some(matches)?'No processes yet. Results need a process and a linked key result.':linked?'Each room compares reviewed cases with its goal. Simulations are excluded.'
        :'A process needs a current link to a key result before a review can appear here.'}</p>}
    </header>
    {areas.map((area,i)=>{
      const rooms=entries.filter(entry=>entry.p.businessArea===area)
      return rooms.some(matches) && <section key={area}>
        <h3>Floor {i+1} · {area}</h3>
        <div className="result-rooms">{rooms.map((entry,j)=>{
          if(!matches(entry))return null
          const trace=traces.get(entry.p.id)
          return <article key={entry.p.id}>
            {scope?.process ? <strong>Room {j+1} · {entry.p.name}</strong> :
              <button onClick={()=>select(entry.p.id)}>Room {j+1} · {entry.p.name}</button>}
            {(!!trace?.paths.length || !!scope) && <RoomResults entry={entry} trace={trace} operate={!!scope}/>}
            {!trace?.paths.length &&
              <p>{trace?.outdated?'Review changed process link':'No linked key result'} · {entry.p.outcome.metric}</p>}
          </article>
        })}</div>
      </section>
    })}
  </section>)
}
