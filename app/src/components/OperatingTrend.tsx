import {goalReading,impactResult,start,type SavedImpact,type followUps} from '../domain/operating-impact'
import {rolloutMarker} from '../domain/operating-peers'
import {RolloutMarker} from './RolloutMarker'

function focusItem(id:string) {
  const element=document.getElementById(id)
  if(!element)return
  if(element instanceof HTMLDetailsElement)element.open=true
  const target=element instanceof HTMLDetailsElement?element.querySelector('summary'):element
  target?.focus({preventScroll:true})
  target?.scrollIntoView({block:'center'})
}

export function BackToTrend({id}:{id:string}) {
  return <button type="button" className="button button-secondary" onClick={()=>focusItem(id+'-point')}>
    Back to trend
  </button>
}

const number=(value:number)=>value.toLocaleString(undefined,{maximumFractionDigits:3})

function Target({row}:{row:SavedImpact}) {
  const goal=row.goalSnapshot
  if(!goal)return null
  const reading=goalReading(row,goal)
  const unit=row.baseline.goal?.measure==='reopened'?'%':' min per case'
  return <p>Saved goal v{goal.revision} · {goal.objective} · {goal.metric} · {goal.period}<br/>
    {reading ? <>Reported {number(reading.actual)}{unit} · Target {number(goal.target)}{unit}</>
      : 'Context only. No comparable reading for this goal.'}
  </p>
}

export function OperatingTrend({rows,prefix,excluded=[]}:{
  rows:SavedImpact[];prefix:string;excluded?:ReturnType<typeof followUps>['excluded']
}) {
  const first=rows[0]
  const omitted=excluded.length>0 && <details>
    <summary>Excluded reviews · {excluded.length}</summary>
    <p>These historical readings do not contribute to the trend.</p>
    {excluded.map(({row,reason})=>{
      const id=prefix+'-'+row.previous
      return <div key={id}>
        <p>{row.selection.date} · Review {row.previous+1} · Process v{row.afterReport.version} · Blueprint v{row.afterReport.revision}<br/>{reason}</p>
        <button type="button" className="button button-secondary" id={id+'-point'}
          aria-label={'Open excluded review '+(row.previous+1)+' for '+row.selection.date}
          onClick={()=>focusItem(id)}>Open excluded review</button>
      </div>
    })}
  </details>
  if(!first)return excluded.length ? <section aria-label="Rollout and results" className="operating-trend">
    <strong>Rollout and results · {excluded[0].row.afterReport.target}</strong>
    <p>No eligible follow-up remains for this selection.</p>{omitted}
  </section> : null
  const {before,days,ceilingPercent,targetMinutes}=first.baseline
  const entries=rows.map(row=>({row,marker:rolloutMarker(row),...impactResult(row)}))
  const initial=entries.find(item=>item.result)?.result
  const scales=entries.reduce((max,{result:r})=>r?{
    time:Math.max(max.time,r.from,r.to),rate:Math.max(max.rate,r.prior,r.rate),
  }:max,{time:0,rate:0})
  function measures(time:number,rate:number) {
    return <div className="trend-values">
      <div>{number(time)} min per case
        <div aria-hidden="true"><span style={{width:(scales.time?time/scales.time*100:0)+'%'}}/></div>
      </div>
      <div>{number(rate)}% reopened
        <div aria-hidden="true"><span style={{width:(scales.rate?rate/scales.rate*100:0)+'%'}}/></div>
      </div>
    </div>
  }
  return <section aria-label="Rollout and results" className="operating-trend">
    <strong>Rollout and results · {first.beforeReport.target}</strong>
    <p>Target {number(targetMinutes)} min per case · Reopening ceiling {number(ceilingPercent)}%</p>
    <p>Compare bars within each measure. These reports cannot establish what caused a change.</p>
    <ol>
      <li><strong>Baseline · {start(first.selection.compare,days)} – {first.selection.compare}</strong>
        <p>Process v{first.beforeReport.version} · Blueprint v{first.beforeReport.revision} · {before.cases??'Unknown'} cases</p>
        {initial?measures(initial.from,initial.prior):<p>No comparable follow-up yet.</p>}
      </li>
      <li className="trend-adoption"><RolloutMarker marker={entries[0].marker}/></li>
      {entries.map(({row:r,marker,result,gaps})=>{
        const id=prefix+'-'+r.previous
        return <li key={r.previous}>
          <strong>{start(r.selection.date,days)} – {r.selection.date}{marker?' · Day '+marker.daysAfter+' after adoption':''}</strong>
          <p>Process v{r.afterReport.version} · Blueprint v{r.afterReport.revision} · {r.after.cases??'Unknown'} cases</p>
          {result?<>
            {measures(result.to,result.rate)}
            <strong>{result.status}{result.breach?' · Reopening ceiling exceeded':''}</strong>
          </>:<p>Insufficient evidence · {gaps.join(' · ')}</p>}
          <Target row={r}/>
          <p>{r.decision} · Review again {r.revisit}</p>
          <button type="button" className="button button-secondary" id={id+'-point'}
            aria-label={'Open evidence for '+r.selection.date} onClick={()=>focusItem(id)}>Open evidence</button>
        </li>
      })}
    </ol>
    {omitted}
  </section>
}
