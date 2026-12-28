import {useEffect,useState} from 'react'
import {decisions,impactInput,measurement,type Measurement,impactResult,sameSeries,start,type ImpactInput,type SavedImpact} from '../domain/operating-impact'
import {reportKey,type Report} from '../domain/operating-history'
import {requestJson} from '../ui/workbench'

type Props={report:Report;selection:ImpactInput['selection'];today:string}
const n=(value:number)=>Number(value.toFixed(3)).toLocaleString()
function Result({data}:{data:Measurement}){
  const {result:r,gaps}=impactResult(data)
  if(!r)return <p>Insufficient evidence · {gaps.join(' · ')}</p>
  return <div>
    <strong>{r.status} · {n(r.from)} → {n(r.to)} minutes per case</strong>
    <p>{n(r.delta)} min · {r.relativePercent===null?'Relative change unavailable':n(r.relativePercent)+'%'} ·
      Target {n(data.baseline.targetMinutes)} min · {n(Math.abs(r.minutesAboveTarget))} min {r.minutesAboveTarget>0?'above':'below or at'} target</p>
    <p>Reopened {n(r.prior)}% → {n(r.rate)}% · {n(r.percentagePoints)} percentage points ·
      {r.breach?' Above':' Within'} the {n(data.baseline.ceilingPercent)}% ceiling</p>
    <p>Gross capacity at follow-up volume · {n(Math.abs(r.grossCapacityHours))} hours {r.grossCapacityHours<0?'needed':'freed'}</p>
  </div>
}
function Totals({name,reading}:{name:string;reading:ImpactInput['after']}){
  return <p>{name} · {reading.source} · {reading.cases??'?'} of {reading.eligible??'?'} cases · {reading.minutes??'?'} minutes · {reading.reopened??'?'} reopened</p>
}
function Fields({prefix}:{prefix:string}){
  return <>
    <label>Source<input name={prefix+'source'} maxLength={160} required/></label>
    {Object.entries({eligible:'Eligible cases',cases:'Measured cases',minutes:'Total handling minutes',reopened:'Cases reopened'}).map(([key,label])=>
      <label key={key}>{label}<input name={prefix+key} type="number" min="0" step={key==='minutes'?'any':1}/></label>)}
  </>
}
function Review({report,selection,today}:{report:Report;selection:ImpactInput['selection'];today:string}){
  const {date,compare,cutoff,before,after}=selection
  const url='/api/company-changes/'+encodeURIComponent(report.company)+'/impact'
  const [rows,set]=useState<SavedImpact[]>()
  const [draft,preview]=useState<Measurement>()
  const [message,say]=useState('')
  const [busy,lock]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    requestJson<SavedImpact[]>(url+'?'+new URLSearchParams({process:report.process,cutoff}),{signal:controller.signal})
      .then(set).catch(()=>{if(!controller.signal.aborted)say('Unable to open reviews. Reopen operating history.')})
    return ()=>controller.abort()
  },[url,report.process,cutoff])
  const pinned=rows?.find(r=>sameSeries(r,selection))?.baseline
  const trend=rows?.filter((r,i)=>sameSeries(r,selection) &&
    !rows.slice(0,i).some(other=>sameSeries(other,selection)&&other.selection.date===r.selection.date))
    .sort((a,b)=>a.selection.date.localeCompare(b.selection.date))
  const history=rows?.filter(r=>reportKey(r.afterReport)===reportKey(report))
  async function save(data:ImpactInput){
    lock(true)
    try{
      set(await requestJson<SavedImpact[]>(url,{method:'POST',body:JSON.stringify(data)}))
      preview(undefined)
      say('Review saved locally.')
    }catch{say('Could not save. Reopen history and check coverage, overlapping periods and any newer reviews.')}
    finally{lock(false)}
  }
  return <div>
    <p>Retrospective review of reported work. These totals cannot verify deployment, savings or causation.</p>
    <div role="status">{message}</div>
    {trend && trend.length>1 && <>
      <strong>Follow-ups against {compare}</strong>
      <ol>{trend.map(r=>{
        const result=impactResult(r).result
        return <li key={r.previous}>{r.selection.date} · {result
          ? result.status+' · '+n(result.to)+' min · '+n(result.rate)+'% reopened'+(result.breach?' · Above ceiling':'')
          :'Insufficient evidence'}</li>
      })}</ol>
    </>}
    {history?.map((r,i)=>{
      const {beforeReport:a,afterReport:b,baseline:m,selection:s}=r
      const older=history.slice(0,i).some(x=>sameSeries(x,s)&&x.selection.date===s.date)
      return <details key={r.previous}>
        <summary>{s.compare} → {s.date} · {impactResult(r).result?.status??'Insufficient evidence'} · {r.decision}{older?' · Earlier review':''}</summary>
        {r.selection.before!==before || r.selection.after!==after ? <p>Different report selection. Review the original dates below.</p> : null}
        <p>As recorded {new Date(r.recorded).toLocaleString()} · {m.population} · Minimum {m.minimumCases} cases · Meaningful change {m.minimumMinutes} min</p>
        {[a,b].map((v,j)=><p key={j}>{j?'Follow-up':'Baseline'} · {start(j?s.date:s.compare,m.days)} – {j?s.date:s.compare} · {v.name} · Process v{v.version} · Blueprint v{v.revision} · {v.owner} · {v.control} · {v.reference}</p>)}
        <Totals name="Baseline" reading={m.before}/><Totals name="Follow-up" reading={r.after}/>
        <Result data={r}/>
        <p>Recorded decision for {b.owner} · {r.reason} · Review again {r.revisit}</p>
      </details>
    })}
    {rows && (cutoff!==today?<p>Use today’s reporting cutoff to add a review.</p>:
      before===undefined||after===undefined?<p>Select two covered dates for the same team to compare case handling.</p>:
      <form key={rows.length} onChange={e=>{
        if(!(e.target instanceof HTMLElement && e.target.closest('[data-decision]')))preview(undefined)
        say('')
      }} onSubmit={e=>{
        e.preventDefault()
        if(busy)return
        const f=new FormData(e.currentTarget)
        if(draft){
          const decision=impactInput.safeParse({...draft,decision:f.get('decision'),reason:f.get('reason'),
            revisit:f.get('revisit'),confirmed:f.has('confirmed')})
          if(!decision.success || decision.data.revisit<=today){say('Record a decision and a future review date.');return}
          void save(decision.data)
          return
        }
        const num=(key:string)=>f.get(key)?Number(f.get(key)):null
        const read=(prefix:string)=>({source:f.get(prefix+'source'),eligible:num(prefix+'eligible'),
          cases:num(prefix+'cases'),minutes:num(prefix+'minutes'),reopened:num(prefix+'reopened')})
        const parsed=measurement.safeParse({selection,process:report.process,previous:rows.length,baseline:pinned??{
          population:f.get('population'),days:num('days'),minimumCases:num('minimumCases'),ceilingPercent:num('ceiling'),
          targetMinutes:num('target'),minimumMinutes:num('minimum'),before:read('a')},
          after:read('b'),comparable:f.has('comparable')})
        if(!parsed.success || start(date,parsed.data.baseline.days)<=compare){
          say('Check all fields and use separate periods.')
          return
        }
        preview(parsed.data)
        say('Review the comparison before saving.')
      }}>
        <fieldset disabled={busy}>
          <legend>Case handling · {compare} → {date}</legend>
          {before===after && <p>Both dates use the same operating report. No model change is established.</p>}
          <p>Use equal windows ending on the selected days. Include failed, manual and reopened cases. Leave missing totals blank.</p>
          {pinned?<><p>Fixed baseline · {pinned.population} · {pinned.days} days · At least {pinned.minimumCases} cases · Target {pinned.targetMinutes} min · Change {pinned.minimumMinutes} min · Ceiling {pinned.ceilingPercent}%</p>
            <Totals name="Baseline" reading={pinned.before}/></>:<>
            <label>Eligible population and reopening rule<input name="population" required maxLength={160}/></label>
            <div className="timeline-dates">
              <label>Days per period<input type="number" min="1" max="366" name="days" required/></label>
              <label>Minimum cases<input type="number" min="1" name="minimumCases" required/></label>
              <label>Target minutes per case<input type="number" min="0" step="any" name="target" required/></label>
              <label>Meaningful change in minutes<input type="number" min="0" step="any" name="minimum" required/></label>
              <label>Reopening ceiling (%)<input type="number" min="0" max="100" step="any" name="ceiling" required/></label>
            </div>
          </>}
          <div className="timeline-dates">
            {!pinned&&<fieldset><legend>Baseline totals</legend><Fields prefix="a"/></fieldset>}
            <fieldset><legend>Follow-up totals</legend><Fields prefix="b"/></fieldset>
          </div>
          <label><input type="checkbox" name="comparable"/> Comparable case mix without overlapping changes</label>
          {draft&&<div data-decision="">
          <Result data={draft}/>
          <label>Decision for {report.owner}<select name="decision">{decisions.map(d=><option key={d}>{d}</option>)}</select></label>
          <label>Reason or proposed action<input name="reason" required maxLength={160}/></label>
          <label>Next review (UTC)<input type="date" name="revisit" required min={today}/></label>
          <label><input type="checkbox" name="confirmed" required/> I checked these totals and the owner’s decision. Save locally with both reports.</label>
          </div>}
          <button className="button button-secondary" type="submit">{draft?'Save impact review':'Preview impact'}</button>
        </fieldset>
      </form>)}
  </div>
}

export function OperatingImpact(props:Props){
  const [open,toggle]=useState(false)
  return <details onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Measure impact · Time and rework</summary>
    {open&&<Review {...props}/>}
  </details>
}
