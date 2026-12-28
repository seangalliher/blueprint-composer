import {pool} from './invoice-impact.js'
import {impactResult,impactWarning,type SavedImpact} from './operating-impact.js'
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
export function aligned(a:SavedImpact,b:SavedImpact){
  return a.selection.compare===b.selection.compare && a.selection.date===b.selection.date &&
    a.baseline.days===b.baseline.days && a.baseline.population===b.baseline.population &&
    (a.process===b.process || norm(a.afterReport.name)===norm(b.afterReport.name))
}
export function peer(row:SavedImpact,company:string,rows:SavedImpact[],reports:Report[]){
  if(impactWarning(row,rows,reports,false))return
  const {result,gaps}=impactResult(row)
  const {beforeReport:a,afterReport:b}=row
  if(reportKey(a)!==reportKey(b))return
  const stable=!row.plan && a.previous===b.previous && !reports.some(r=>
    reportKey(r)===reportKey(a) && r.previous>a.previous && r.end>=row.selection.compare && r.start<=row.selection.date)
  return {company,companyId:b.company,target:b.target,process:b.name,recorded:row.recorded,
    sources:[row.baseline.before.source,row.after.source],controls:[a.control,b.control],adopted:row.plan?.adopted,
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
    return {before,after,change:after.mean-before.mean,points:after.rate-before.rate}
  }
  const overall=totals(group)
  const byCompany=grouped(group,p=>p.companyId)
  const companies=[...byCompany.values()].map(sites=>({name:sites[0].company,...totals(sites)}))
  return {overall,companies,offset:reference?{
    minutes:overall.change-reference.result!.delta,points:overall.points-reference.result!.percentagePoints,
  }:undefined}
}
