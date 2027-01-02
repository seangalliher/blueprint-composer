import { useState } from 'react'
import type { Company } from '../domain/companies'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { decisionsForTarget, goalEvidence } from '../domain/goal-evidence'
import { traceGoals, type GoalTrace } from '../domain/goal-trace'
import type { useCompanyGoals } from './useCompanyGoals'
import { roomResult } from '../ui/room-result'
import { useReports } from './useReports'

type Entry={companyId:string;p:ManagedProcess;b?:Blueprint}

function RoomResults({entry,trace}:{entry:Entry;trace:GoalTrace}){
  const journal=useReports(entry.p.id)
  const [now]=useState(Date.now)
  if(!journal)return <p role="status">{journal===null?'Results unavailable':'Loading results…'}</p>
  const rows=goalEvidence(entry,journal,now).filter(row=>!row.simulation && row.revisionCurrent)
  return trace.paths.map(({objective,result})=>{
    const reports=decisionsForTarget(rows,result.id,trace.revision)
    return <div key={result.id} className="room-result">
      <strong>{objective.name}</strong>
      <p>{result.metric} · Target {result.target} · {result.period}</p>
      {!reports.length && <span>No results yet</span>}
      {reports.map(({review,context,index})=>{
        const status=roomResult(review,context==='Scope confirmed at review')
        return <div key={index} data-result={status??'Unconfirmed'}>
          <strong>{status??context}</strong>
          <p>Operator report · {review.start} – {review.end}</p>
          {status && <span>{review.unit} · {review.reading?.toFixed(2)}</span>}
        </div>
      })}
    </div>
  })
}

export function PerformanceCanvas({company,goals,local,blueprints,areas,select}:{
  company:Company;goals:ReturnType<typeof useCompanyGoals>;local:ManagedProcess[]
  blueprints:Blueprint[];areas:string[];select:(id:string)=>void
}){
  if(goals.failed)return <p role="status">Company goals unavailable. <button onClick={goals.retry}>Try again</button></p>
  if(goals.model===undefined)return <p role="status">Loading company goals…</p>
  const entries=local.map(p=>({companyId:company.id,p,b:blueprints.find(b=>b.id===p.blueprintId)}))
  const traces=traceGoals(company,goals.model,entries)
  const linked=[...traces.values()].some(trace=>trace.paths.length)
  return <section className="canvas-results" aria-label="Performance by business area">
    <header><small>Company goal reviews</small>
      <h2>{linked?'Results by process':'No results yet'}</h2>
      <p>{linked?'Each room compares reviewed cases with its goal. Simulations are excluded.'
        :'A process needs a current link to a key result before a review can appear here.'}</p>
    </header>
    {areas.map((area,i)=>{
      const rooms=entries.filter(entry=>entry.p.businessArea===area)
      return rooms.length>0 && <section key={area}>
        <h3>Floor {i+1} · {area}</h3>
        <div className="result-rooms">{rooms.map((entry,j)=>{
          const trace=traces.get(entry.p.id)
          return <article key={entry.p.id}>
            <button onClick={()=>select(entry.p.id)}>Room {j+1} · {entry.p.name}</button>
            {trace?.paths.length ? <RoomResults entry={entry} trace={trace}/> :
              <p>{trace?.outdated?'Review changed process link':'No linked key result'} · {entry.p.outcome.metric}</p>}
          </article>
        })}</div>
      </section>
    })}
  </section>
}
