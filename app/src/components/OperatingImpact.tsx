import {PeriodSignals} from './PeriodSignals'
import {OperatingReceipt} from './OperatingReceipt'
import {OperatingPeers} from './OperatingPeers'
import {OperatingSpending} from './OperatingSpending'
import {useEffect,useId,useState} from 'react'
import type {ChangeView,ImpactSource,PlanCommand} from '../domain/company-change'
import type {BusinessModel} from '../domain/business-model'
import {performanceInput,validPlan,validTransition,type PerformancePlan,operatingTargets,validMeasure,goalReading,type OperatingTarget,type TargetLink} from '../domain/operating-impact'
import {rolloutWaves} from '../domain/operating-peers'
import {RolloutMarker} from './RolloutMarker'
import {OperatingTrend,BackToTrend} from './OperatingTrend'
import {caseMeasures,comparisonIssues,decisions,followUps,impactWarning,matchesReview,impactInput,measurement,type Measurement,impactResult,sameSeries,start,type ImpactInput,type SavedImpact} from '../domain/operating-impact'
import {reportKey,type Report} from '../domain/operating-history'
import {requestJson} from '../ui/workbench'

type Props={
  report:Report;selection:ImpactInput['selection'];today:string
  data:ChangeView;propose:(command:Extract<PlanCommand,{action:'copy'}>)=>void;openPlan:(id:string)=>void
}
const n=(value:number)=>Number(value.toFixed(3)).toLocaleString()
function useGoals(company:string,active:boolean){
  const [model,set]=useState<BusinessModel|null>()
  useEffect(()=>{
    if(!active)return
    const controller=new AbortController()
    requestJson<BusinessModel|null>('/api/company-model/'+encodeURIComponent(company),{cache:'no-store',signal:controller.signal})
      .then(set).catch(()=>{if(!controller.signal.aborted)set(null)})
    return ()=>controller.abort()
  },[company,active])
  return model
}
function Goal({target,data,model,version}:{target:OperatingTarget;data?:Measurement;model?:BusinessModel|null;version:number}){
  const reading=data && goalReading(data,target)
  return <div>
    <strong>Company goals v{target.revision} · {target.objective}</strong>
    <p>{target.strategy} · Owner {target.owner} · {target.capabilities.join(' · ')}</p>
    <p>{target.metric} · {target.period} · Company baseline {target.baseline} → target {target.target}</p>
    {model!==undefined && (model?.version!==target.revision || model.companyVersion!==version) &&
      <p>Current goals changed or could not be verified. This review retains its original target.</p>}
    {data && (reading?<p>Reported {n(reading.actual)}{data.baseline.goal?.measure==='reopened'?'%':' min per case'} · {reading.gap===0?'At the company target':
      n(Math.abs(reading.gap))+' '+reading.unit+(reading.gap>0?' above':' below')+' the company target'}.
      {reading.breach?' Reopening ceiling exceeded.':''} Company results remain unchanged.</p>:
      <p>Context only. No comparable reading confirmed for this target.</p>)}
  </div>
}
function Transition({entry}:{entry:ImpactInput['rolloutEvidence']}){
  return entry?<p>Reported rollout · {entry.began} to {entry.adopted} · Full adoption {entry.adopted} · {entry.source}</p>:null
}
function Comparison(){
  const [checked,confirm]=useState(false)
  const [issues,setIssues]=useState<string[]>([])
  return <>
    <label><input type="checkbox" name="comparable" checked={checked} disabled={!!issues.length}
      onChange={e=>confirm(e.target.checked)}/> Comparable case mix without overlapping changes</label>
    <details>
      <summary>What could skew the comparison?{issues.length?' ('+issues.length+')':''}</summary>
      <p>{checked?'Clear the comparison check to flag a concern.':'Flag any differences to keep the evidence without estimating impact.'}</p>
      {Object.entries(comparisonIssues).map(([key,label])=><label key={key}>
        <input type="checkbox" name="issues" value={key} checked={issues.includes(key)} disabled={checked}
          onChange={e=>setIssues(e.target.checked?[...issues,key]:issues.filter(i=>i!==key))}/> {label}
      </label>)}
    </details>
  </>
}
function Result({data}:{data:Measurement}){
  const {selection:{compare,date},baseline:{days,before},after}=data
  return <>
    {compare && <PeriodSignals before={{start:start(compare,days),end:compare,eligible:before.eligible}}
      after={{start:start(date,days),end:date,eligible:after.eligible}}/>}
    <p>Source coverage through (UTC) · Baseline {before.through??'unknown'} · Follow-up {after.through??'unknown'}</p>
    <ResultValues data={data}/>
  </>
}
function ResultValues({data}:{data:Measurement}){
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
function Fields({prefix,cutoff,minimum}:{prefix:string;cutoff:string;minimum?:string}){
  return <>
    <label>Source<input name={prefix+'source'} maxLength={160} required/></label>
    <label>Source current through (UTC, optional)<input type="date" name={prefix+'through'} min={minimum} max={cutoff}/></label>
    {Object.entries({eligible:'Eligible cases',cases:'Measured cases',minutes:'Total handling minutes',reopened:'Cases reopened'}).map(([key,label])=>
      <label key={key}>{label}<input name={prefix+key} type="number" min="0" step={key==='minutes'?'any':1}/></label>)}
  </>
}
export function ImpactOrigin({source,data}:{source:ImpactSource;data:ChangeView}){
  const [rows,set]=useState<SavedImpact[]>()
  const [failed,fail]=useState(false)
  const [cutoff]=useState(()=>new Date().toISOString().slice(0,10))
  const {company,process}=source
  const model=useGoals(company,company===data.source.source)
  useEffect(()=>{
    if(company!==data.source.source)return
    const controller=new AbortController()
    requestJson<SavedImpact[]>('/api/company-changes/'+encodeURIComponent(company)+'/impact?'+
      new URLSearchParams({process,cutoff}),{signal:controller.signal})
      .then(set).catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[company,process,data,cutoff])
  const row=rows?.find(r=>matchesReview(source,r))
  if(!row)return <p role="status">{failed || rows || company!==data.source.source
    ? 'Original impact review unavailable. Check operating history.' : 'Opening original impact review…'}</p>
  const warning=impactWarning(row,rows!,data.reports)
  const {beforeReport:a,afterReport:b,selection:s}=row
  return <div>
    <strong>Impact review · {row.decision} · {b.target}</strong>
    <p>{row.reason} · Review again {row.revisit} · Responsible owner {b.owner}</p>
    {warning && <p role="status">{warning} Recheck the proposal before acting.</p>}
    <details>
      <summary>Evidence behind this plan</summary>
      <p>{s.compare} → {s.date} · {row.baseline.days} days per period · {row.baseline.population}</p>
      <p>Reported process v{a.version} → v{b.version} · Blueprint v{a.revision} → v{b.revision}</p>
      <Totals name="Baseline" reading={row.baseline.before}/><Totals name="Follow-up" reading={row.after}/>
      <Transition entry={row.rolloutEvidence}/>
      {row.performancePlan && <PlanSummary plan={row.performancePlan} adopted={row.plan?.adopted}/>}
      <Result data={row}/>
      <OperatingSpending row={row} cutoff={cutoff}/>
      {row.goalSnapshot && <Goal target={row.goalSnapshot} data={row} model={model} version={data.source.version}/>}
      <small>Retrospective reports. Editing this plan does not change the decision or deploy a revision.</small>
    </details>
  </div>
}

function Definitions({measures}:{measures:Record<keyof typeof caseMeasures,string>}){
  return <details>
    <summary>How results are calculated</summary>
    <p>{measures.handling}</p>
    <p>{measures.reopening}</p>
    <p>{measures.coverage}</p>
  </details>
}

function PlanSummary({plan:p,adopted}:{plan:PerformancePlan;adopted?:string}){
  return <div>
    <strong>Planned before rollout · {p.owner}</strong>
    <p>{p.hypothesis}</p>
    {p.scope?<><p>{p.scope.company} · Company v{p.scope.version} · {p.report.target} · {p.report.name}</p>
      <Definitions measures={p.scope.measures}/></>:<p>Calculation rules were not captured with this plan.</p>}
    {!p.goalSnapshot && <p>No strategic objective linked at planning.</p>}
    <p>Baseline {start(p.selection.date,p.baseline.days)} – {p.selection.date} · Process v{p.report.version} · Blueprint v{p.report.revision} · Saved {p.recorded.slice(0,10)} UTC</p>
    <p>Baseline source · {p.baseline.before.source} · Current through (UTC) {p.baseline.before.through??'unknown'}</p>
    <p>Planned adoption {p.rollout} · First measurement {start(p.followUp,p.baseline.days)} – {p.followUp} · Review {p.review}</p>
    {adopted && <p>Reported adoption {adopted}{adopted!==p.rollout?' · Different from plan':''}</p>}
    <p>Assumptions in {p.currency} · Per labor hour {p.hourly??'unknown'} · Per credit {p.credit??'unknown'}</p>
  </div>
}

export function RolloutCalendar({report,cutoff,plans,rows,reports}:{
  report:Report;cutoff:string;plans:PerformancePlan[];rows:SavedImpact[];reports:Report[]
}){
  const waves=rolloutWaves(report,cutoff,plans,rows,reports)
  if(!waves.size)return null
  return <details className="operating-trend">
    <summary>Rollout calendar · {waves.size} planned {waves.size===1?'date':'dates'}</summary>
    <p>All sites for this process in this company through {cutoff} UTC. Shared dates do not establish a shared project.
      Missing reports cannot tell you whether a site went live.</p>
    {[...waves].map(([day,entries])=><div key={day}>
      <strong>Planned for {day} · {entries.filter(e=>e.marker).length} of {entries.length} with reported adoption</strong>
      {entries.map(({plan,marker,status,latest,excluded})=>{
        const result=latest && impactResult(latest)
        return <details key={plan.id}>
          <summary>{plan.report.target} · {marker?'Reported '+marker.adopted:status} · {plan.owner}</summary>
          {marker && <RolloutMarker marker={marker}/>}
          <p>{plan.hypothesis}</p>
          <p>Baseline ending {plan.selection.date} · Process v{plan.report.version} · Blueprint v{plan.report.revision}
            <br/>First measurement due {plan.followUp} · Review {plan.review}</p>
          <Totals name="Baseline" reading={plan.baseline.before}/>
          {latest && result && <>
            <p>Latest eligible reading · {latest.selection.date} · {result.result?.status??'Insufficient evidence'}
              {result.result?.breach && ' · Reopening ceiling exceeded'}</p>
            {result.gaps.length>0 && <p>{result.gaps.join(' · ')}</p>}
            <Totals name="Follow-up" reading={latest.after}/>
            <p>{latest.decision} · {latest.reason} · Review again {latest.revisit}</p>
          </>}
          {excluded.map(({row,reason})=><p key={row.previous}>Excluded {row.selection.date} · {reason}</p>)}
        </details>
      })}
    </div>)}
  </details>
}

function Review({report,selection,today,data,propose,openPlan}:Props){
  const {date,compare,cutoff,before,after}=selection
  const url='/api/company-changes/'+encodeURIComponent(report.company)+'/impact'
  const planUrl='/api/company-changes/'+encodeURIComponent(report.company)+'/performance-plans'
  const [plans,updatePlans]=useState<PerformancePlan[]>()
  const [rows,set]=useState<SavedImpact[]>()
  const [draft,preview]=useState<Measurement>()
  const [message,say]=useState('')
  const [busy,lock]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    const query='?'+new URLSearchParams({process:report.process,cutoff})
    Promise.all([requestJson<SavedImpact[]>(url+query,{signal:controller.signal}),
      requestJson<PerformancePlan[]>(planUrl+query,{signal:controller.signal})])
      .then(([reviews,items])=>{set(reviews);updatePlans(items)}).catch(()=>{if(!controller.signal.aborted)say('Unable to open reviews. Reopen operating history.')})
    return ()=>controller.abort()
  },[url,planUrl,report.process,cutoff])
  const planning=!compare && after!==undefined
  const plan=plans?.find(p=>p.report.previous===(planning?after:before) && p.selection.date===(planning?date:compare))
  const adoption=plan && rows?.find(r=>r.plan?.id===plan.id)?.plan?.adopted
  const series=rows?.find(r=>sameSeries(r,selection))
  const pinned=plan?.baseline??series?.baseline
  const model=useGoals(report.company,cutoff===today)
  const choices=model?.companyVersion===data.source.version && report.previous===after
    ?operatingTargets(model,report):[]
  const [result,choose]=useState('')
  const [measure,map]=useState<TargetLink['measure']>('context')
  const target=pinned?(plan?.goalSnapshot??series?.goalSnapshot):choices.find(t=>t.result===result)
  const link=pinned?pinned.goal:target?{company:target.company,result:target.result,revision:target.revision,measure}:undefined
  const prefix=useId()
  const trend=rows && followUps(rows,selection,data.reports,plan)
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
  async function savePlan(input:ReturnType<typeof performanceInput.parse>){
    lock(true)
    try{
      const saved=await requestJson<PerformancePlan>(planUrl,{method:'POST',body:JSON.stringify(input)})
      updatePlans(items=>[saved,...(items??[])])
      say('Performance baseline saved locally.')
    }catch{say('Could not pin this baseline. Check coverage, prior reviews and current company goals.')}
    finally{lock(false)}
  }
  return <div>
    <p>Reported work cannot verify deployment, savings or causation.</p>
    {plans && rows && <RolloutCalendar report={report} cutoff={cutoff} plans={plans} rows={rows} reports={data.reports}/>}
    {plans?.filter(p=>reportKey(p.report)===reportKey(report)).map(p=><details key={p.id}>
      <summary>Performance plan · {p.selection.date} · {p.owner}</summary>
      <PlanSummary plan={p}/>
      <Totals name="Baseline" reading={p.baseline.before}/>
      <p>{p.baseline.population} · Target {p.baseline.targetMinutes} min · Meaningful change {p.baseline.minimumMinutes} min · Minimum {p.baseline.minimumCases} cases · Reopening ceiling {p.baseline.ceilingPercent}%</p>
      {p.goalSnapshot && <Goal target={p.goalSnapshot} model={model} version={data.source.version}/>}
      <p>To measure results, select a covered follow-up day and use {p.selection.date} as the earlier day.</p>
    </details>)}
    <div role="status">{message}</div>
    {trend && <OperatingTrend rows={trend.included} excluded={trend.excluded} prefix={prefix}/>}
    {history?.map((r,i)=>{
      const {beforeReport:a,afterReport:b,baseline:m,selection:s}=r
      const older=history.slice(0,i).some(x=>sameSeries(x,s)&&x.selection.date===s.date)
      const existing=data.plans.find(p=>matchesReview(p.impact,r))
      const current=data.source.processes.find(p=>p.source===r.process)
      const warning=impactWarning(r,rows!,data.reports) ??
        (current?.blueprint!==b.blueprint?'The reviewed blueprint is no longer assigned.':
          data.plans.length>=30?'Discard an unused plan to make room for another.':undefined)
      const id=prefix+'-'+r.previous
      const excluded=trend?.excluded.find(item=>item.row===r)
      return <details key={r.previous} id={id}>
        <summary>{s.compare} → {s.date} · {impactResult(r).result?.status??'Insufficient evidence'} · {r.decision}{older?' · Earlier review':''}</summary>
        {excluded && <p><strong>Excluded from trend.</strong> {excluded.reason}</p>}
        {(excluded || trend?.included.includes(r)) && <BackToTrend id={id}/>}
        {r.selection.before!==before || r.selection.after!==after ? <p>Different report selection. Review the original dates below.</p> : null}
        {r.performancePlan?<PlanSummary plan={r.performancePlan} adopted={r.plan?.adopted}/>:<p>Retrospective baseline</p>}
        <Transition entry={r.rolloutEvidence}/>
        <p>As recorded {new Date(r.recorded).toLocaleString()} · {m.population} · Minimum {m.minimumCases} cases · Meaningful change {m.minimumMinutes} min</p>
        {[a,b].map((v,j)=><p key={j}>{j?'Follow-up':'Baseline'} · {start(j?s.date:s.compare,m.days)} – {j?s.date:s.compare} · {v.name} · Process v{v.version} · Blueprint v{v.revision} · {v.owner} · {v.control} · {v.reference}</p>)}
        <Totals name="Baseline" reading={m.before}/><Totals name="Follow-up" reading={r.after}/>
        <Result data={r}/>
        {cutoff===today && s.date<today && !impactWarning(r,rows!,data.reports,false) &&
          <OperatingReceipt key={r.recorded} row={r} cutoff={cutoff}/>}
        <OperatingSpending row={r} cutoff={cutoff} editable={cutoff===today && !older}/>
        {!older && <OperatingPeers key={cutoff} row={r} cutoff={cutoff}/>}
        {r.goalSnapshot && <Goal target={r.goalSnapshot} data={r} model={model} version={data.source.version}/>}
        <p>Recorded decision for {b.owner} · {r.reason} · Review again {r.revisit}</p>
        {cutoff===today && <>
          {warning && warning!==excluded?.reason && <p>{warning}</p>}
          {existing ? <button type="button" className="button button-secondary" disabled={busy}
            onClick={()=>openPlan(existing.id)}>Open linked change plan</button> :
            !warning && current && <>
              <p>Start a local proposal from {current.name} · Process v{current.version} · Blueprint v{current.revision}.
                The original review stays linked. Nothing will be deployed.</p>
              <button type="button" className="button button-secondary" disabled={busy}
                onClick={()=>propose({action:'copy',policy:'inherit',processes:[r.process],fingerprint:data.fingerprint,
                  name:(r.decision+' · '+s.date+' · '+current.name).slice(0,160),
                  impact:{company:report.company,process:r.process,previous:r.previous,recorded:r.recorded}})}>
                Create linked change plan
              </button>
            </>}
        </>}
      </details>
    })}
    {rows && (cutoff!==today?<p>Use today’s reporting cutoff to add a review.</p>:
      planning && plan?<p>Baseline fixed. Select a later day and compare with {date} to record a follow-up.</p>:
      !planning && (before===undefined||after===undefined)?<p>Select two covered dates for the same team to compare case handling.</p>:
      <form key={rows.length} onChange={e=>{
        if(!(e.target instanceof HTMLElement && e.target.closest('[data-decision]')))preview(undefined)
        const confirmation=e.currentTarget.elements.namedItem('confirmed')
        if(confirmation instanceof HTMLInputElement && e.nativeEvent.target!==confirmation)confirmation.checked=false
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
        const read=(prefix:string)=>({source:f.get(prefix+'source'),
          ...(f.get(prefix+'through')?{through:f.get(prefix+'through')}:{}),eligible:num(prefix+'eligible'),
          cases:num(prefix+'cases'),minutes:num(prefix+'minutes'),reopened:num(prefix+'reopened')})
        const baseline=pinned??{
          goal:link,population:f.get('population'),days:num('days'),minimumCases:num('minimumCases'),ceilingPercent:num('ceiling'),
          targetMinutes:num('target'),minimumMinutes:num('minimum'),before:read('a')}
        if(planning){
          const proposal=performanceInput.safeParse({selection,process:report.process,baseline,
            hypothesis:f.get('hypothesis'),owner:f.get('owner'),rollout:f.get('rollout'),followUp:f.get('followUp'),
            review:f.get('review'),currency:String(f.get('currency')).toUpperCase(),hourly:num('hourly'),credit:num('credit'),
            confirmed:f.has('confirmed')})
          if(!proposal.success || !validPlan(proposal.data,today)){
            say('Use complete baseline totals, future adoption, a full window after adoption and a later review date.')
            return
          }
          void savePlan(proposal.data)
          return
        }
        const entered=['began','fullAdoption','rolloutSource'].some(key=>f.get(key))
        const rolloutEvidence=series?.rolloutEvidence??(entered?
          {began:f.get('began'),adopted:f.get('fullAdoption'),source:f.get('rolloutSource')}:undefined)
        const parsed=measurement.safeParse({selection,process:report.process,previous:rows.length,baseline,rolloutEvidence,
          plan:plan?{id:plan.id,adopted:adoption??f.get('adopted')}:undefined,
          ...(f.has('issues')?{issues:f.getAll('issues')}:{}),
          after:read('b'),comparable:f.has('comparable'),scopeConfirmed:f.has('scopeConfirmed')})
        if(entered && (!f.get('began') || !f.get('fullAdoption') || !String(f.get('rolloutSource')??'').trim())){
          say('Complete both rollout dates and the source, or leave all three blank.')
          return
        }
        if(parsed.success && !validTransition(parsed.data)){
          say('Start rollout after the baseline. Full adoption must be on or after rollout starts and before the follow-up window.')
          return
        }
        if(!parsed.success || start(date,parsed.data.baseline.days)<=compare){
          say('Check all fields and use separate periods.')
          return
        }
        if(plan && parsed.data.plan && (parsed.data.plan.adopted<=plan.recorded.slice(0,10) ||
            parsed.data.plan.adopted>=start(date,plan.baseline.days))){
          say('Reported adoption must follow the saved plan and precede the entire measurement window.')
          return
        }
        preview(parsed.data)
        say('Review the comparison before saving.')
      }}>
        <fieldset disabled={busy}>
          <legend>{planning?'Plan before rollout · Baseline ending '+date:'Case handling · '+compare+' → '+date}</legend>
          {planning && <>
            <p>Expect faster case handling without more rework? Record the expected change before adoption, or select an earlier day to review past results.</p>
            <p>{data.source.name} · {report.target} · {report.name}</p>
            <Definitions measures={caseMeasures}/>
            <label>Expected improvement<input name="hypothesis" required maxLength={600}/></label>
            <label>Accountable owner<input name="owner" defaultValue={report.owner} required maxLength={160}/></label>
            <div className="timeline-dates">
              <label>Planned adoption (UTC)<input type="date" name="rollout" min={today} required/></label>
              <label>First follow-up ends (UTC)<input type="date" name="followUp" min={today} required/></label>
              <label>Review on (UTC)<input type="date" name="review" min={today} required/></label>
              <label>Currency code<input name="currency" placeholder="USD" required maxLength={3}/></label>
              <label>Cost per labor hour (optional)<input type="number" name="hourly" min="0" step="any"/></label>
              <label>Cost per credit (optional)<input type="number" name="credit" min="0" step="any"/></label>
            </div>
          </>}
          {plan && <><PlanSummary plan={plan} adopted={adoption}/>
            {!adoption && <label>Reported adoption (UTC)<input type="date" name="adopted" required max={date}/></label>}
          </>}
          {!planning && !plan && (series?<Transition entry={series.rolloutEvidence}/>:<details>
            <summary>Compare staggered rollouts (optional)</summary>
            <p>Enter dates from the site record to compare teams at the same point after go-live.
              Leave all three fields blank if unknown. The first review fixes these dates for this series.</p>
            <div className="timeline-dates">
              <label>Rollout started (UTC)<input type="date" name="began" max={date}/></label>
              <label>Full adoption (UTC)<input type="date" name="fullAdoption" max={date}/></label>
            </div>
            <label>Rollout source<input name="rolloutSource" maxLength={160}/></label>
          </details>)}
          {before===after && <p>Both dates use the same operating report. No model change is established.</p>}
          <p>Count failed, manual and reopened cases. {planning?'Use complete totals. Allow a full reporting period after adoption, excluding the transition day.':'Use equal periods ending on the selected days. Leave missing totals blank.'}</p>
          {!pinned && choices.length>0 && <label>Company key result (optional)
            <select value={result} onChange={e=>{choose(e.target.value);map('context')}}>
              <option value="">No company target</option>
              {choices.map(t=><option key={t.result} value={t.result}>{t.objective} · {t.metric} · {t.period} · {t.target}</option>)}
            </select>
          </label>}
          {!pinned && !choices.length && model!==undefined && <small>No current company targets available for this reported revision.</small>}
          {target && <>
            {!draft && <Goal target={target} model={model} version={data.source.version}/>}
            {!pinned && <label>How does this measure the key result?
              <select value={measure} onChange={e=>map(e.target.value as TargetLink['measure'])}>
                <option value="context">Context only</option>
                {validMeasure(target,'minutes') && <option value="minutes">Minutes per case · lower is better</option>}
                {validMeasure(target,'reopened') && <option value="reopened">Reopened (%) · lower is better</option>}
              </select>
            </label>}
          </>}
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
          <p>Use the last day covered by the source, even if you saved it later. A baseline must cover its full period. Leave unknown dates blank.</p>
          <div className="timeline-dates">
            {!pinned&&<fieldset><legend>Baseline totals</legend><Fields prefix="a" minimum={compare||date} cutoff={cutoff}/></fieldset>}
            {!planning&&<fieldset><legend>Follow-up totals</legend><Fields prefix="b" cutoff={cutoff}/></fieldset>}
          </div>
          {planning?<label><input type="checkbox" name="confirmed" required/> I checked this baseline. Save it permanently in this workspace.</label>:<>
          <Comparison/>
          {link && link.measure!=='context' && <label key={link.result+link.measure}>
            <input type="checkbox" name="scopeConfirmed"/> I checked that {link.measure==='minutes'?'minutes per case':'reopening percentage'}, population and reporting period match this company target and lower is better.
          </label>}
          {draft&&<div data-decision="">
          <Transition entry={draft.rolloutEvidence}/><Result data={draft}/>
          {target && <Goal target={target} data={draft} model={model} version={data.source.version}/>}
          <label>Decision for {report.owner}<select name="decision">{decisions.map(d=><option key={d}>{d}</option>)}</select></label>
          <label>Reason or proposed action<input name="reason" required maxLength={160}/></label>
          <label>Next review (UTC)<input type="date" name="revisit" required min={today}/></label>
          <label><input type="checkbox" name="confirmed" required/> I checked these totals and the owner’s decision. Save locally with both reports.</label>
          </div>}
          </>}
          <button className="button button-secondary" type="submit">{planning?'Save performance baseline':draft?'Save impact review':'Preview impact'}</button>
        </fieldset>
      </form>)}
  </div>
}

export function OperatingImpact(props:Props){
  const [open,toggle]=useState(false)
  return <div>
    <button type="button" className="button button-secondary" aria-expanded={open}
      onClick={()=>toggle(value=>!value)}>Measure impact · Time and rework</button>
    {open&&<Review {...props}/>}
  </div>
}
