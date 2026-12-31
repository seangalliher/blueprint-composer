import {periodSignals} from './period-comparison.js'
import {pool,siteMix} from './invoice-impact.js'
import {followUps,impactResult,impactWarning,start,validTransition,type PerformancePlan,type SavedImpact} from './operating-impact.js'
import {reportKey,type Report} from './operating-history.js'

export function grouped<T>(rows:T[],key:(row:T)=>string){
  const groups=new Map<string,T[]>()
  for(const row of rows){
    const id=key(row)
    const group=groups.get(id)
    if(group)group.push(row)
    else groups.set(id,[row])
  }
  return groups
}
const norm=(value:string)=>value.normalize('NFKC').trim().toLowerCase()
export function timing(row:SavedImpact){
  const adopted=row.plan?.adopted??row.rolloutEvidence?.adopted
  if(!adopted || !validTransition(row) || (row.plan && (!row.performancePlan ||
    row.plan.id!==row.performancePlan.id || adopted<=row.performancePlan.recorded.slice(0,10))))return
  const {compare,date}=row.selection
  const days=row.baseline.days
  if(!compare || adopted<=compare || adopted>=start(date,days))return
  const offset=(end:string)=>(Date.parse(end)-Date.parse(adopted))/86400000
  return {adopted,began:row.rolloutEvidence?.began,source:row.rolloutEvidence?.source,
    beforeEnd:offset(compare),afterEnd:offset(date),days,compare,date}
}
// Only the dates and offsets belong in a historical goal projection.
export function rolloutMarker(row:SavedImpact){
  const window=timing(row)
  if(!window)return null
  const planned=row.plan && row.performancePlan?.rollout
  return {
    began:window.began??null,adopted:window.adopted,daysAfter:window.afterEnd,
    planned:planned??null,
    shift:planned?(Date.parse(window.adopted)-Date.parse(planned))/86400000:null,
  }
}
// A calendar comparison, not a pooled impact estimate. Include plans with no readings.
export function rolloutWaves(report:Pick<Report,'company'|'process'>,cutoff:string,plans:PerformancePlan[],rows:SavedImpact[],reports:Report[]){
  const visible=(r:Report)=>r.company===report.company && r.process===report.process && r.recorded.slice(0,10)<=cutoff
  const scoped=reports.filter(visible)
  const reviews=rows.filter(r=>r.process===report.process && visible(r.beforeReport) && visible(r.afterReport) &&
    r.recorded.slice(0,10)<=cutoff)
  const entries=plans.filter(p=>p.process===report.process && visible(p.report) && p.recorded.slice(0,10)<=cutoff)
    .sort((a,b)=>a.rollout.localeCompare(b.rollout)||a.report.target.localeCompare(b.report.target))
    .map(plan=>{
      const series=reviews.filter(r=>r.plan?.id===plan.id)
      const matches=series.filter(r=>r.performancePlan?.id===plan.id &&
        r.performancePlan.rollout===plan.rollout && r.selection.compare===plan.selection.date &&
        r.beforeReport.previous===plan.report.previous && reportKey(r.beforeReport)===reportKey(plan.report) &&
        reportKey(r.afterReport)===reportKey(plan.report))
      const {included,excluded}=followUps(matches,{...plan.selection,cutoff},scoped,plan)
      const last=included.at(-1)
      const conflict=series.length!==matches.length || new Set(included.map(r=>r.plan?.adopted)).size>1
      const marker=last && !conflict ? rolloutMarker(last) : null
      const status=conflict || (last && !marker)?'Check adoption evidence':
        marker?'Reported':excluded.length?'No eligible follow-up':
        cutoff>plan.followUp?'Follow-up missing':'Awaiting follow-up'
      return {plan,marker,status,latest:marker?last:undefined,excluded}
    })
  return grouped(entries,e=>e.plan.rollout)
}

export function aligned(a:SavedImpact,b:SavedImpact,relative=false){
  if(a.baseline.days!==b.baseline.days || a.baseline.population!==b.baseline.population ||
    (a.process!==b.process && norm(a.afterReport.name)!==norm(b.afterReport.name)))return false
  if(!relative)return a.selection.compare===b.selection.compare && a.selection.date===b.selection.date
  const left=timing(a),right=timing(b)
  return !!left && !!right && left.beforeEnd===right.beforeEnd && left.afterEnd===right.afterEnd
}
export function peer(row:SavedImpact,company:string,rows:SavedImpact[],reports:Report[]){
  if(impactWarning(row,rows,reports,false))return
  const {result,gaps}=impactResult(row)
  const {beforeReport:a,afterReport:b}=row
  if(reportKey(a)!==reportKey(b))return
  const transition=rows.some(r=>{
    if(reportKey(r.afterReport)!==reportKey(b))return false
    const end=r.plan?.adopted??r.rolloutEvidence?.adopted
    const began=r.rolloutEvidence?.began??end
    return end && began && end>=start(row.selection.compare,row.baseline.days) && began<=row.selection.date
  })
  const stable=!row.plan && !row.rolloutEvidence && !transition && a.previous===b.previous && !reports.some(r=>
    reportKey(r)===reportKey(a) && r.previous>a.previous && r.end>=row.selection.compare && r.start<=row.selection.date)
  return {company,companyId:b.company,target:b.target,process:b.name,recorded:row.recorded,
    signals:periodSignals({start:start(row.selection.compare,row.baseline.days),end:row.selection.compare,eligible:row.baseline.before.eligible},
      {start:start(row.selection.date,row.baseline.days),end:row.selection.date,eligible:row.after.eligible}),
    evidence:[a,b].map(r=>({reference:r.reference,owner:r.owner,start:r.start,end:r.end,
      supportingVersions:r.supportingVersions})),
    through:[row.baseline.before.through??null,row.after.through??null],
    sources:[row.baseline.before.source,row.after.source],controls:[a.control,b.control],timing:timing(row),
    revisions:[a,b].map(r=>'Process v'+r.version+' · Blueprint v'+r.revision),
    stable,result,gaps}
}
export type Peer=NonNullable<ReturnType<typeof peer>>
export type Role='group'|'reference'|'skip'
export function comparison(group:Peer[],reference?:Peer){
  const all=reference?[...group,reference]:group
  if(!group.length || all.length<2)return {gap:'Choose another site.'}
  if(all.length>1000)return {gap:'Compare up to 1,000 sites.'}
  if(all.some(p=>!p.result))return {gap:'Every selected site needs a complete review.'}
  if(new Set(all.map(p=>JSON.stringify([p.companyId,norm(p.target)]))).size!==all.length)
    return {gap:'Choose only one reading for each site.'}
  if(reference && !reference.stable)return {gap:'Choose a reference with unchanged operating evidence.'}
  const totals=(sites:Peer[])=>{
    const read=(side:'before'|'after')=>{
      const t=pool(sites.map(p=>p.result![side]))
      return {...t,mean:t.minutes/t.cases,rate:100*t.reopened/t.cases}
    }
    const before=read('before'),after=read('after')
    return {before,after,change:after.mean-before.mean,points:after.rate-before.rate,
      mix:siteMix(sites.map(p=>p.result!))}
  }
  const overall=totals(group)
  const byCompany=grouped(group,p=>p.companyId)
  const companies=[...byCompany.values()].map(sites=>({name:sites[0].company,...totals(sites)}))
  return {overall,companies,offset:reference?{
    minutes:overall.change-reference.result!.delta,points:overall.points-reference.result!.percentagePoints,
  }:undefined}
}
