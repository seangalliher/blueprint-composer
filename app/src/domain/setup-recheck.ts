import { baselineReport } from './setup-baseline'
import type { CompanyView, Proposal } from './company-design'
import type { SetupFinding } from './setup-follow-up'

function comparison(a:SetupFinding,b:SetupFinding){
  if(!b.manual && !b.imported)return 'Evidence missing from latest save'
  if(!a.manual && !a.imported)return 'First evidence in this pair'
  if(!a.comparable || !b.comparable)return 'Check coverage'
  if((a.manual && a.imported) || (b.manual && b.imported))return 'Check multiple sources'
  const sameSource=a.manual && b.manual ? a.manual.source===b.manual.source :
    a.imported && b.imported && a.imported.host===b.imported.host
  if(!sameSource)return 'Source changed'
  const first=a.manual?.date ?? a.imported?.readAt
  const last=b.manual?.date ?? b.imported?.readAt
  if(!first || !last)return 'Check observation dates'
  const previous=a.manual?.value ?? a.imported?.value
  const current=b.manual?.value ?? b.imported?.value
  const interval=Date.parse(last)-Date.parse(first)
  if(interval<0)return 'Latest save has older evidence'
  if(!interval)return previous===current?'No newer evidence':'Sequence unconfirmed'
  if(current===previous)return current===b.expected?'Still matches':'Still differs'
  if(current===b.expected)return 'Now matches'
  return previous===b.expected?'New difference':'Different again'
}

export function recheckSetup(view:{history:Proposal[];current:Pick<CompanyView['current'],'company'>},base:Proposal,effective?:string){
  const [latest,prior]=view.history
  const {company}=view.current
  if(!latest || !prior || prior.version+1!==latest.version || prior.version<base.version ||
    latest.company!==company.id || prior.company!==company.id)return
  const previous=baselineReport(company,prior.draft,base,effective)
  const current=baselineReport(company,latest.draft,base,effective)
  if(!previous || !current)return
  const rows=current.flatMap(after=>{
    const before=previous.find(item=>item.key===after.key)
    if(!before || (!before.manual && !before.imported && !after.manual && !after.imported))return []
    return [{before,after,status:comparison(before,after)}]
  })
  if(!rows.length)return
  return {previous:prior.version,current:latest.version,rows}
}
