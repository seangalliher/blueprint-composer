import { z } from 'zod'
import { sameRevision,type BusinessModel } from './business-model.js'
import { changes } from './invoice-impact.js'
import type { ImpactSource } from './company-change.js'
import { reportKey, type Report } from './operating-history.js'
import { reportedDesignRequest } from './reported-design.js'

const text=z.string().trim().min(1).max(160)
const count=z.int().min(0).max(1e9)
const reading=z.strictObject({
  source:text,through:z.iso.date().optional(),eligible:count.nullable(),cases:count.nullable(),
  minutes:z.number().min(0).max(1e12).nullable(),reopened:count.nullable(),
})
export const decisions=['Investigate','Keep','Tune','Expand','Propose reversal'] as const
const targetLink=z.strictObject({
  company:z.uuid(),revision:z.int().positive(),result:z.uuid(),
  measure:z.enum(['context','minutes','reopened']),
})
export type TargetLink=z.infer<typeof targetLink>
export function operatingTargets(model:BusinessModel|null,report:Pick<Report,'company'|'process'|'version'|'blueprint'|'revision'>){
  if(!model || model.companyId!==report.company)return []
  const link={processId:report.process,processVersion:report.version,blueprintId:report.blueprint,blueprintVersion:report.revision}
  const capabilities=new Map(model.capabilities.filter(c=>c.processes.some(p=>sameRevision(p,link))).map(c=>[c.id,c.name]))
  return model.objectives.flatMap(o=>o.results.flatMap(r=>{
    const names=r.capabilities.flatMap(id=>capabilities.get(id)??[])
    if(!names.length)return []
    return [{strategy:model.strategy,revision:model.version,company:model.companyId,objective:o.name,owner:o.owner,
      result:r.id,metric:r.metric,period:r.period,baseline:r.baseline,target:r.target,capabilities:names}]
  }))
}
export type OperatingTarget=ReturnType<typeof operatingTargets>[number]
export function validMeasure(target:OperatingTarget,measure:TargetLink['measure']){
  return measure==='context' || (target.baseline>=target.target && target.target>=0 &&
    (measure==='reopened'?target.baseline<=100:target.baseline<=1e12))
}

export const comparisonIssues={
  mix:'Case mix or complexity changed',
  definition:'The measure or population changed',
  timing:'Seasonal demand or timing differs',
  adoption:'Only part of the team adopted the change',
  overlap:'Other changes went live at the same time',
} as const
const issue=z.enum(Object.keys(comparisonIssues) as [keyof typeof comparisonIssues,...(keyof typeof comparisonIssues)[]])
function consistent(data:{comparable:boolean;issues?:string[]}){
  return !data.issues || (!data.comparable && new Set(data.issues).size===data.issues.length)
}
const review=z.strictObject({
  issues:z.array(issue).min(1).max(Object.keys(comparisonIssues).length).optional(),
  selection:reportedDesignRequest, process:z.string().min(1).max(1500),
  previous:z.int().nonnegative(),
  baseline:z.strictObject({
    goal:targetLink.optional(),population:text,days:z.int().min(1).max(366),minimumCases:count.positive(),
    ceilingPercent:z.number().min(0).max(100),targetMinutes:z.number().min(0).max(1e9),
    minimumMinutes:z.number().min(0).max(1e9),before:reading,
  }),
  rolloutEvidence:z.strictObject({began:z.iso.date(),adopted:z.iso.date(),source:text}).optional(),
  plan:z.strictObject({id:z.uuid(),adopted:z.iso.date()}).optional(),
  scopeConfirmed:z.boolean().optional(),after:reading,comparable:z.boolean(),decision:z.enum(decisions),reason:text,
  revisit:z.iso.date(),confirmed:z.literal(true),
})
// A baseline is immutable after saving. Never pin one known to end early.
function coveredBaseline(row:Pick<z.infer<typeof review>,'selection'|'baseline'>){
  const through=row.baseline.before.through
  return !through || (through>=(row.selection.compare || row.selection.date) && through<=row.selection.cutoff)
}
function reviewDates(row:Pick<z.infer<typeof review>,'selection'|'baseline'|'after'>){
  return coveredBaseline(row) && (!row.after.through || row.after.through<=row.selection.cutoff)
}
export const impactInput=review.refine(consistent).refine(reviewDates)
export const measurement=review.omit({decision:true,reason:true,revisit:true,confirmed:true}).refine(consistent).refine(reviewDates)
export type Measurement=z.infer<typeof measurement>
export type ImpactInput=z.infer<typeof impactInput>
const rate=z.number().nonnegative().max(1e9).nullable()
export const performanceInput=z.strictObject({
  selection:reportedDesignRequest,process:impactInput.shape.process,baseline:impactInput.shape.baseline,
  owner:text,hypothesis:z.string().trim().min(1).max(600),
  rollout:z.iso.date(),followUp:z.iso.date(),review:z.iso.date(),
  currency:z.string().regex(/^[A-Z]{3}$/),hourly:rate,credit:rate,
  confirmed:z.literal(true),
}).refine(coveredBaseline)
export const caseMeasures={
  handling:'Handling time = total staff minutes divided by measured cases. Lower is better.',
  reopening:'Reopening rate = reopened cases divided by measured cases × 100. Lower is better.',
  coverage:'Count all eligible cases, including manual work and failures. Count each reopened case once.',
} as const

// Only categorical differences cross into goal history. Keep owner notes and labels local to the report.
export function reportedChanges(row:SavedImpact){
  const {beforeReport:a,afterReport:b}=row
  const changes:string[]=[]
  if(a.version!==b.version)changes.push('Process revision changed')
  if(a.blueprint!==b.blueprint || a.revision!==b.revision)changes.push('Blueprint changed')
  if(a.owner!==b.owner)changes.push('Process owner changed')
  if(a.reviewer!==b.reviewer)changes.push('Reviewer changed')
  if(a.control!==b.control)changes.push('Reported control changed')
  const versions=(r:Report)=>r.supportingVersions?.map(v=>JSON.stringify([v.kind,v.name,v.version])).sort()
  if(a.supportingVersions && b.supportingVersions && JSON.stringify(versions(a))!==JSON.stringify(versions(b)))
    changes.push('Reported agent or workflow versions changed')
  return {changes,versionsKnown:!!a.supportingVersions && !!b.supportingVersions,
    sameReport:a.previous===b.previous}
}

export type PerformancePlan=z.infer<typeof performanceInput> & {
  id:string;recorded:string;report:Report;goalSnapshot?:OperatingTarget
  scope?:{company:string;version:number;measures:Record<keyof typeof caseMeasures,string>}
}
export type SavedImpact=ImpactInput & {performancePlan?:PerformancePlan;goalSnapshot?:OperatingTarget;beforeReport:Report;afterReport:Report;recorded:string}
export function start(end:string,days:number){
  return new Date(Date.parse(end)-(days-1)*86400000).toISOString().slice(0,10)
}

export function validTransition(row:Measurement){
  const t=row.rolloutEvidence
  return !t || (!row.plan && !!row.selection.compare && row.selection.compare<t.began &&
    t.began<=t.adopted && t.adopted<start(row.selection.date,row.baseline.days))
}

export function validPlan(input:z.infer<typeof performanceInput>,today:string){
  const {selection,rollout,followUp,review,baseline}=input
  const {eligible,cases,reopened,minutes}=baseline.before
  return coveredBaseline(input) && selection.cutoff===today && !selection.compare && selection.before===undefined &&
    selection.after!==undefined && selection.date<=today && rollout>today &&
    start(followUp,baseline.days)>rollout && review>followUp &&
    cases!==null && cases===eligible && cases>=baseline.minimumCases &&
    reopened!==null && reopened<=cases && minutes!==null
}

export function covers(report:Report,end:string,days:number,reports:Report[]) {
  const first=start(end,days)
  return first>=report.start && end<=report.end && !reports.some(r=>r.previous>report.previous &&
    reportKey(r)===reportKey(report) && r.start<=end && r.end>=first)
}

export function impactResult(input:Measurement){
  const {baseline:b,after,comparable}=input
  const gaps:string[]=[]
  if(!coveredBaseline(input))gaps.push('Baseline source does not cover the period at this cutoff')
  if(after.through && after.through<input.selection.date){
    const days=(Date.parse(input.selection.date)-Date.parse(after.through))/86400000
    gaps.push('Follow-up source ends '+days+(days===1?' day':' days')+' before the period closes')
  }
  if(after.through && after.through>input.selection.cutoff)gaps.push('Follow-up source exceeds the reporting cutoff')
  if(input.issues?.length)gaps.push(...input.issues.map(key=>comparisonIssues[key]))
  else if(!comparable)gaps.push('Check case mix and concurrent changes')
  function totals(row:ImpactInput['after'],name:string){
    const {eligible,cases,minutes,reopened}=row
    if(!cases || !eligible || minutes===null || reopened===null){
      gaps.push(name+' lacks complete counts or effort')
      return
    }
    if(cases!==eligible || reopened>cases)gaps.push(name+' has inconsistent coverage')
    if(cases<b.minimumCases)gaps.push(name+' is below the minimum volume')
    return {cases,minutes,reopened}
  }
  const a=totals(b.before,'Baseline'), c=totals(after,'Follow-up')
  return {gaps,result:a && c && !gaps.length ? changes(b,a,c) : null}
}

export function goalReading(data:Measurement,target:OperatingTarget){
  const goal=data.baseline.goal
  if(!goal || goal.company!==target.company || goal.revision!==target.revision ||
    goal.result!==target.result || goal.measure==='context' || !validMeasure(target,goal.measure) ||
    !data.scopeConfirmed)return
  const {result}=impactResult(data)
  if(!result)return
  const reopened=goal.measure==='reopened'
  const actual=reopened?result.rate:result.to
  return {actual,gap:actual-target.target,unit:reopened?(Math.abs(actual-target.target)===1?'percentage point':'percentage points'):'min per case',breach:result.breach}
}

export function matchesReview(source:ImpactSource|undefined,row:SavedImpact){
  return source?.company===row.afterReport.company && source.process===row.process &&
    source.previous===row.previous && source.recorded===row.recorded
}

export function impactWarning(row:SavedImpact,rows:SavedImpact[],reports:Report[],checkDecision=true){
  if(rows.some(other=>other.previous>row.previous && sameSeries(other,row.selection) &&
    other.selection.date===row.selection.date)) return 'A newer review replaces this reading.'
  if(!covers(row.beforeReport,row.selection.compare,row.baseline.days,reports) ||
     !covers(row.afterReport,row.selection.date,row.baseline.days,reports))
    return 'A later operating report changes coverage for this comparison.'
  if(checkDecision && row.decision==='Keep')return 'The decision was to keep the current process.'
}

export function followUps(rows:SavedImpact[],selection:Measurement['selection'],reports:Report[],plan?:PerformancePlan){
  const visible=reports.filter(r=>r.recorded.slice(0,10)<=selection.cutoff)
  const reviews=rows.filter(r=>r.recorded.slice(0,10)<=selection.cutoff)
  const included:SavedImpact[]=[]
  const excluded:{row:SavedImpact;reason:string}[]=[]
  const series=reviews.filter(r=>plan?r.plan?.id===plan.id:sameSeries(r,selection))
    .sort((a,b)=>a.selection.date.localeCompare(b.selection.date) || b.previous-a.previous)
  for(const row of series){
    const reason=impactWarning(row,reviews,visible,false)
    if(reason)excluded.push({row,reason})
    else included.push(row)
  }
  return {included,excluded}
}

export function sameSeries(row:SavedImpact, selection:ImpactInput['selection']){
  return row.selection.before===selection.before && row.selection.after===selection.after &&
    row.selection.compare===selection.compare
}
