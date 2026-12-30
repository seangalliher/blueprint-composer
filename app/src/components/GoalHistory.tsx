import { RolloutMarker } from './RolloutMarker'
import { useEffect, useState } from 'react'
import type { BusinessModel } from '../domain/business-model'
import { compareGoals, traceGoal, type GoalSnapshot } from '../domain/goal-history'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'

function OperatingReadings({snapshot,id}:{snapshot:GoalSnapshot;id:string}) {
  const reviews=snapshot.readings.filter(r=>'result:'+r.result===id)
  if(!reviews.length)return <p>No operating reviews linked to this target revision.</p>
  return <div className="goal-reviews">
    <strong>Operating reviews · {reviews.length}</strong>
    <p>Owner reports linked to this revision, including later corrections. Each review covers one process and site. Company performance may differ.</p>
    {reviews.map((row,i)=>{
      const result=row.comparison
      const unit=result?.percent?'% reopened':' min per case'
      return <details key={i}>
        <summary>{row.process} · Review {row.number} · {row.followUp} · {row.decision}</summary>
        {result?<p><strong>Reported {result.from.toLocaleString()} → {result.to.toLocaleString()}{unit}</strong>
          {result.breach && ' Reopening ceiling exceeded.'}</p>:
          <p>{row.warning??'Context only. No comparable reading confirmed for this target.'}</p>}
        <details>
          <summary>What changed?</summary>
          <p>{row.change.sameReport?'Both periods use the same operating report.':
            row.change.changes.length?row.change.changes.join(' · '):'No reported difference in revisions, roles or controls.'}</p>
          {!row.change.versionsKnown && <p>Component versions are missing for at least one period.</p>}
          <p>These reports cannot establish what caused the result.</p>
        </details>
        <RolloutMarker marker={row.rollout}/>
        <p>Periods of {row.days} {row.days===1?'day':'days'} ending on</p>
        <p>{row.baseline} · {row.before}</p>
        <p>{row.followUp} · {row.after}</p>
        <p>Recorded {row.recorded.slice(0,10)} UTC · Revisit {row.revisit}</p>
      </details>
    })}
  </div>
}

function GoalTrace({data,id,process}:{data:[GoalSnapshot,GoalSnapshot];id:string;process:boolean}) {
  return <div className="goal-row">
    {data.map(snapshot=>{
      const path=traceGoal(snapshot,id)
      return <div key={snapshot.model.version}>
        <small>Revision {snapshot.model.version}</small>
        {!path?<p>Absent from this design</p>:<>
          <p>Strategy · {path.strategy}</p>
          {!process && <OperatingReadings snapshot={snapshot} id={id}/>}
          {!path.groups.length && <p>No linked capabilities in this revision.</p>}
          {path.groups.map((group,i)=><div key={i}>
            <strong>Through {group.name}</strong>
            {!group.links.length && <p>{process?'No linked targets':'No linked processes'} in this revision.</p>}
            {group.links.map((link,n)=><div className="goal-link" key={n}>
              <strong>{link.unavailable?'Process name unknown':link.label}</strong>
              {link.details.map((detail,j)=><p key={j}>{detail}</p>)}
            </div>)}
          </div>)}
        </>}
      </div>
    })}
  </div>
}

function GoalComparison({company,earlier,later}:{company:string;earlier:number;later:number}) {
  const [data,set]=useState<[GoalSnapshot,GoalSnapshot]|'error'>()
  const [all,show]=useState(false)
  const [trace,expand]=useState<string>()
  useEffect(()=>{
    const controller=new AbortController()
    async function read(version:number) {
      const value=await requestJson<GoalSnapshot>('/api/company-model/'+encodeURIComponent(company)+'/history/'+version,
        {signal:controller.signal})
      if(value.model.companyId!==company || value.model.version!==version) throw Error('Unexpected revision')
      return value
    }
    Promise.all([read(earlier),read(later)]).then(pair=>{
      if(!controller.signal.aborted)set(pair)
    }).catch(()=>{if(!controller.signal.aborted)set('error')})
    return ()=>controller.abort()
  },[company,earlier,later])
  if(!data) return <p role="status">Reading saved designs…</p>
  if(data==='error') return <p role="alert">Could not verify both revisions. Reopen goal history to try again.</p>
  const rows=compareGoals(...data)
  const changed=rows.filter(r=>r.status!=='Unchanged' && r.status!=='Unknown')
  const unknown=rows.filter(r=>r.status==='Unknown')
  return <>
    <div className="goal-row">
      {data.map(s=><div key={s.model.version}>
        <strong>Revision {s.model.version} · {s.company ?? 'Company name unavailable'}</strong>
        <p>{s.recorded?'Saved '+s.recorded.slice(0,10)+' UTC':'Save date unknown'}</p>
      </div>)}
    </div>
    <div className="pf-between">
      <strong role="status">{changed.length} {changed.length===1?'change':'changes'} · {unknown.length} unknown</strong>
      <button aria-pressed={all} onClick={()=>show(!all)}>{all?'Show changes only':'Include unchanged'}</button>
    </div>
    {!changed.length && !unknown.length && !all && <p>No differences in the saved goals or linked designs.</p>}
    {rows.filter(r=>all || r.status!=='Unchanged').map(({key,left,right,status})=>{
      const row=(right ?? left)!
      const sameLabel=left?.label===right?.label
      return <div className="goal-difference" key={key}>
        <h3>{status} · {row.kind}{sameLabel?' · '+row.label:''}</h3>
        <div className="goal-row">
          {[left,right].map((item,i)=><div key={i}>
            <small>Revision {data[i].model.version}</small>
            {!item?<p>Absent from this design</p>:<>
              {(!sameLabel || !item.details.length) && <strong>{item.label}</strong>}
              {item.details.map((value,n)=>{
                const different=status==='Changed' && !(i?left:right)?.details.includes(value)
                return <p key={n}>{different?<strong>{value}</strong>:value}</p>
              })}
            </>}
          </div>)}
        </div>
        {(row.kind==='Key result' || row.kind==='Process') && <>
          <button type="button" aria-expanded={trace===key} onClick={()=>expand(trace===key?undefined:key)}>
            {row.kind==='Process'?'Trace business targets':'Trace supporting work and results'}
            <span className="sr-only"> · {row.label}</span>
          </button>
          {trace===key && <GoalTrace data={data} id={key} process={row.kind==='Process'}/>}
        </>}
      </div>
    })}
  </>
}

export function GoalHistory({current,company}:{current:BusinessModel;company:string}) {
  const [pair,select]=useState<[number,number]>()
  if(current.version<2) return null
  const versions=Array.from({length:current.version},(_,i)=>i+1)
  return <>
    <button onClick={()=>select([current.version-1,current.version])}>Review history</button>
    {pair && <Modal className="strategy" title={'Goal history · '+company} titleId="goal-history"
      onClose={()=>select(undefined)} onKeyDown={e=>e.stopPropagation()}>
      <div className="goal-history">
        <p>Read only · Compare saved targets and process designs. These records do not confirm deployment or measured results.</p>
        <div className="goal-row">
          <label>Earlier revision
            <select value={pair[0]} onChange={e=>select([Number(e.target.value),pair[1]])}>
              {versions.filter(v=>v<pair[1]).map(v=><option key={v} value={v}>Revision {v}</option>)}
            </select>
          </label>
          <label>Later revision
            <select value={pair[1]} onChange={e=>select([pair[0],Number(e.target.value)])}>
              {versions.filter(v=>v>pair[0]).map(v=><option key={v} value={v}>Revision {v}</option>)}
            </select>
          </label>
        </div>
        {current.version>2 && <div className="pf-between">
          <button disabled={pair[0]<=1} onClick={()=>select([pair[0]-1,pair[1]-1])}>Earlier</button>
          <button disabled={pair[1]>=current.version} onClick={()=>select([pair[0]+1,pair[1]+1])}>Later</button>
        </div>}
        <GoalComparison key={current.companyId+':'+pair.join(':')} company={current.companyId} earlier={pair[0]} later={pair[1]}/>
      </div>
    </Modal>}
  </>
}
