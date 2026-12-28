import { z } from 'zod'
import { changes } from './invoice-impact.js'
import type { ImpactSource } from './company-change.js'
import { reportKey, type Report } from './operating-history.js'
import { reportedDesignRequest } from './reported-design.js'

const text=z.string().trim().min(1).max(160)
const count=z.int().min(0).max(1e9)
const reading=z.strictObject({
  source:text,eligible:count.nullable(),cases:count.nullable(),
  minutes:z.number().min(0).max(1e12).nullable(),reopened:count.nullable(),
})
export const decisions=['Investigate','Keep','Tune','Expand','Propose reversal'] as const
export const impactInput=z.strictObject({
  selection:reportedDesignRequest, process:z.string().min(1).max(1500),
  previous:z.int().nonnegative(),
  baseline:z.strictObject({
    population:text,days:z.int().min(1).max(366),minimumCases:count.positive(),
    ceilingPercent:z.number().min(0).max(100),targetMinutes:z.number().min(0).max(1e9),
    minimumMinutes:z.number().min(0).max(1e9),before:reading,
  }),
  after:reading,comparable:z.boolean(),decision:z.enum(decisions),reason:text,
  revisit:z.iso.date(),confirmed:z.literal(true),
})
export const measurement=impactInput.omit({decision:true,reason:true,revisit:true,confirmed:true})
export type Measurement=z.infer<typeof measurement>
export type ImpactInput=z.infer<typeof impactInput>
export type SavedImpact=ImpactInput & {beforeReport:Report;afterReport:Report;recorded:string}
export function start(end:string,days:number){
  return new Date(Date.parse(end)-(days-1)*86400000).toISOString().slice(0,10)
}

export function covers(report:Report,end:string,days:number,reports:Report[]) {
  const first=start(end,days)
  return first>=report.start && end<=report.end && !reports.some(r=>r.previous>report.previous &&
    reportKey(r)===reportKey(report) && r.start<=end && r.end>=first)
}

export function impactResult(input:Measurement){
  const {baseline:b,after,comparable}=input
  const gaps:string[]=[]
  if(!comparable)gaps.push('Check case mix and concurrent changes')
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

export function matchesReview(source:ImpactSource|undefined,row:SavedImpact){
  return source?.company===row.afterReport.company && source.process===row.process &&
    source.previous===row.previous && source.recorded===row.recorded
}

export function impactWarning(row:SavedImpact,rows:SavedImpact[],reports:Report[]){
  if(rows.some(other=>other.previous>row.previous && sameSeries(other,row.selection) &&
    other.selection.date===row.selection.date)) return 'A newer review replaces this reading.'
  if(!covers(row.beforeReport,row.selection.compare,row.baseline.days,reports) ||
     !covers(row.afterReport,row.selection.date,row.baseline.days,reports))
    return 'A later operating report changes coverage for this comparison.'
  if(row.decision==='Keep')return 'The decision was to keep the current process.'
}

export function sameSeries(row:SavedImpact, selection:ImpactInput['selection']){
  return row.selection.before===selection.before && row.selection.after===selection.after &&
    row.selection.compare===selection.compare
}
