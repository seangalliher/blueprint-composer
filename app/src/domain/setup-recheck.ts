import { baselineReport } from './setup-baseline'
import type { CompanyView, Proposal } from './company-design'
import type { SetupFinding } from './setup-follow-up'

function comparison(a:SetupFinding,b:SetupFinding,historical=false){
  if(!b.manual && !b.imported)return historical?'Evidence missing from this save':'Evidence missing from latest save'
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
  if(interval<0)return historical?'This save has older evidence':'Latest save has older evidence'
  if(!interval)return previous===current?'No newer evidence':'Sequence unconfirmed'
  if(current===previous)return current===b.expected?'Still matches':'Still differs'
  if(current===b.expected)return 'Now matches'
  return previous===b.expected?'New difference':'Different again'
}

export function settingHistory(history:Proposal[],company:Parameters<typeof baselineReport>[0],base:Proposal,
  key:SetupFinding['key'],effective?:string){
  const entries:{version:number;date:string;owner:string;row:SetupFinding;gap:boolean;changed:boolean;status?:string}[]=[]
  for(const record of [...history].reverse()){
    if(record.version<base.version || record.company!==company.id)continue
    const row=baselineReport(company,record.draft,base,effective)?.find(item=>item.key===key)
    if(!row)continue
    const previous=entries.at(-1)
    const gap=previous?previous.version+1!==record.version:record.version!==base.version
    const prior=gap?undefined:previous?.row
    entries.push({version:record.version,date:record.date,owner:record.draft.owner,row,gap,
      changed:!!prior && prior.target!==row.target,
      status:prior && (prior.manual || prior.imported || row.manual || row.imported)?comparison(prior,row,true):undefined})
  }
  return entries
}

type SettingEntry=ReturnType<typeof settingHistory>[number]

function reading(entry:SettingEntry) {
  const {manual,imported,comparable}=entry.row
  if(!comparable || (manual && imported))return
  const date=manual?.date ?? imported?.readAt
  const value=manual?.value ?? imported?.value
  if(date && value)return {date,value,version:entry.version}
}

// Summarize recorded checks, never the duration of an ERP configuration.
export function settingEvidence(entries:SettingEntry[],latestVersion:number){
  const latest=entries.at(-1)
  if(!latest || latest.version!==latestVersion)return
  if(!latest.row.manual && !latest.row.imported){
    for(let i=entries.length-1;i>0 && !entries[i].gap;i--){
      const earlier=entries[i-1]
      if(earlier.row.manual || earlier.row.imported)
        return {kind:'missing' as const,prior:reading(earlier),version:earlier.version}
    }
    return {kind:'missing' as const}
  }
  const last=reading(latest)
  if(!last)return {kind:'review' as const}
  if(last.value===latest.row.expected)return {kind:'match' as const,last}
  let first=last
  let observations=1
  for(let i=entries.length-1;i>0;i--){
    const {gap,status}=entries[i]
    if(gap || (status!=='Still differs' && status!=='No newer evidence'))break
    const prior=reading(entries[i-1])
    if(!prior || prior.value!==last.value)break
    if(status==='Still differs')observations++
    first=prior
  }
  return {kind:'difference' as const,first,last,observations}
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
