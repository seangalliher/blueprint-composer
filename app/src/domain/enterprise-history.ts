import {z} from 'zod'
import { decisions, impactInput } from './operating-impact.js'
import type { GoalItem } from './goal-history.js'
import {ownershipProblem, responsibilityProblem, type Structure} from './ownership.js'
import {companyLabel, type Company} from './companies.js'

export type Milestone = { version:number; effective:string; recorded:string|null }
export type NameChange = { company:string; version:number; recorded:string; prior:string|null; label:string }
export type EnterpriseIndex = { revisions:Milestone[]; names:NameChange[] }
export type SavedWorkflow = {id:string; name:string; stage:string; revision?:string}
export type Assignment = {key:string; kind:'agent'|'approval'; label:string; lane:string}

export function assignmentDifferences(before:Assignment[] | undefined, after:Assignment[] | undefined) {
  const a=new Map(before?.map(step=>[step.key,step]))
  const b=new Map(after?.map(step=>[step.key,step]))
  return [...new Set([...a.keys(),...b.keys()])].map(key=>{
    const left=a.get(key), right=b.get(key)
    const status=!before || !after ? 'Recorded'
      : !left ? 'Later design only' : !right ? 'Earlier design only'
      : left.kind!==right.kind ? 'Step type changed'
      : left.lane!==right.lane ? 'Role changed'
      : left.label!==right.label ? 'Step renamed' : 'Unchanged'
    return {key,status,left,right}
  })
}

type LinkedAsset = { name:string; step?:string }
export type CollectionSummary = {
  name:string; revision:number; app:LinkedAsset & {owner?:string}; skill:LinkedAsset; businessSkill:LinkedAsset
}

const period=impactInput.shape.after.omit({source:true}).extend({version:z.int(),revision:z.int()})
const thresholds=impactInput.shape.baseline.pick({
  days:true,minimumCases:true,ceilingPercent:true,targetMinutes:true,minimumMinutes:true,
})
export const rolloutRecord=z.strictObject({
  evidence:thresholds.extend({before:period}).optional(),
  site:z.string().min(1).max(160),planned:z.iso.date(),baseline:z.iso.date(),due:z.iso.date(),
  status:z.enum(['Reported','Check adoption evidence','No eligible follow-up','Follow-up missing','Awaiting follow-up']),
  reading:z.strictObject({
    evidence:z.strictObject({after:period,decision:z.enum(decisions),revisit:z.iso.date(),
      comparable:z.boolean(),issues:impactInput.shape.issues}).optional(),
    adopted:z.iso.date(),date:z.iso.date(),shift:z.int(),version:z.int(),revision:z.int(),
    outcome:z.enum(['Mixed','Improved','Worse','No meaningful change','Insufficient evidence']),breach:z.boolean(),
  }).nullable(),
})
export type RolloutRecord=z.infer<typeof rolloutRecord>
type ProcessDesign = {
  rollouts?:RolloutRecord[]
  collection?:CollectionSummary|null
  id:string; name:string; area:string; owner:string; metric:string; goal:string
  version:number; revision:number; agents:number; assignments?:Assignment[]; links:number; workflows?:SavedWorkflow[]
}
type Portfolio = {items:ProcessDesign[]; incomplete:boolean}
export type GoalRecord = {revision:number; rows:[string,GoalItem][]}
export type EnterpriseSnapshot = Structure & { origin?:{company:string;name:string;reason:string}; relationshipsComplete?:boolean; goals?:Record<string,GoalRecord|null>; labels:Record<string,string>; processes?:Record<string,Portfolio> }

export function deriveStructure(source:EnterpriseSnapshot,latest:Structure,companies:Company[],company:string) {
  if(source.version>=latest.version || !source.relationshipsComplete)
    return {problem:'Choose an earlier revision with complete relationships.'}
  const labels=Object.fromEntries(companies.map(c=>[c.id,companyLabel(c)]))
  if(!labels[company] || !source.labels[company])
    return {problem:'This company has no recorded participation in that design.'}
  const owners=source.edges.filter(e=>e.child===company)
  const duties=source.responsibilities?.filter(r=>r.company===company)
  if(!owners.length && !duties?.length)
    return {problem:'No direct owners or responsibilities were recorded for this company.'}
  const current=latest.responsibilities ?? []
  const edges=[...latest.edges.filter(e=>e.child!==company),...owners]
  const responsibilities=duties ? [...current.filter(r=>r.company!==company),...duties] : current
  const problem=ownershipProblem(companies,edges) || responsibilityProblem(companies,responsibilities)
  if(problem)return {problem}
  const proposed={edges,responsibilities,version:latest.version,effective:latest.effective,derivedFrom:source.version}
  const differences=enterpriseDifferences({...latest,labels},{...proposed,labels}).filter(r=>r.status!=='Unchanged')
  if(!differences.length)return {problem:'These relationships already match the latest design.'}
  return {proposed,differences}
}

export function processDifferences(past:EnterpriseSnapshot|undefined,current:EnterpriseSnapshot,scope='') {
  const companies = new Set([...Object.keys(past?.processes ?? {}),...Object.keys(current.processes ?? {})])
  return [...companies].filter(id=>!scope || scope===id).flatMap(company=>{
    const left=past?.processes?.[company],right=current.processes?.[company]
    const before=new Map(left?.items.map(p=>[p.id,p]))
    const after=new Map(right?.items.map(p=>[p.id,p]))
    return [...new Set([...before.keys(),...after.keys()])].map(id=>{
      const a=before.get(id),b=after.get(id)
      const status=!past?'Recorded'
        : !a ? !left || left.incomplete ? 'Earlier evidence unavailable' : 'Added to design'
        : !b ? !right || right.incomplete ? 'Later evidence unavailable' : 'Absent from later design'
        : a.version!==b.version || a.revision!==b.revision ||
          (a.collection!==undefined && b.collection!==undefined &&
            JSON.stringify(a.collection)!==JSON.stringify(b.collection)) ? 'Changed' : 'Unchanged'
      return {company,id,before:a,after:b,status}
    })
  })
}

type Use = {company:string; process:ProcessDesign; link:SavedWorkflow}

function linkedProcesses(snapshot:EnterpriseSnapshot|undefined,scope:string) {
  const groups=new Map<string,Use[]>()
  for(const [company,portfolio] of Object.entries(snapshot?.processes ?? {})){
    if(scope && company!==scope) continue
    for(const process of portfolio.items) for(const link of process.workflows ?? []){
      const uses=groups.get(link.id) ?? []
      uses.push({company,process,link})
      groups.set(link.id,uses)
    }
  }
  return groups
}

function conflict(uses:Use[]) {
  return new Set(uses.map(u=>u.link.revision).filter(Boolean)).size>1 ||
    new Set(uses.map(u=>u.link.stage).filter(s=>s!=='unknown')).size>1
}

function participation(use:Use,other:EnterpriseSnapshot|undefined,later:boolean) {
  if(!other) return ''
  const peer=other.processes?.[use.company]?.items.find(p=>p.id===use.process.id)
  if(peer?.workflows?.some(w=>w.id===use.link.id)) return 'Linked in both designs'
  if(peer && peer.revision!==use.process.revision) return 'Check links · Blueprint revision changed'
  if(!peer || peer.workflows?.length!==peer.links || use.process.workflows?.length!==use.process.links)
    return 'Check links · Incomplete history'
  return later?'Link added':'Link removed'
}

// Matching the same Studio asset is insufficient when companies share it.
// Index both saves so duplicate references cannot silently pick a winner.
function compareRecords(before:Use[],after:Use[]) {
  const key=(use:Use)=>JSON.stringify([use.company,use.process.id])
  function index(uses:Use[]) {
    const entries=new Map<string,string|undefined>()
    for(const use of uses){
      const id=key(use)
      entries.set(id,entries.has(id)?undefined:use.link.revision)
    }
    return entries
  }
  const prior=index(before), current=index(after)
  return after.map(use=>{
    const id=key(use)
    if(!prior.has(id))return undefined
    const left=prior.get(id),right=current.get(id)
    if(!left || !right)return 'Cannot compare saved revisions'
    return left===right?'Revision matches earlier record':'Revision differs from earlier record'
  })
}

export function workflowDifferences(past:EnterpriseSnapshot|undefined,current:EnterpriseSnapshot,scope='') {
  const a=linkedProcesses(past,scope), b=linkedProcesses(current,scope)
  return [...new Set([...a.keys(),...b.keys()])].map(id=>{
    const before=a.get(id) ?? [],after=b.get(id) ?? []
    const comparisons=compareRecords(before,after)
    const paired=comparisons.some(Boolean)
    const status=conflict(before)||conflict(after) ? 'Conflicting records'
      : !past ? 'Recorded'
      : !before.length ? 'Later record only' : !after.length ? 'Earlier record only'
      : !paired || comparisons.includes('Cannot compare saved revisions') || [...before,...after].some(u=>!u.link.revision) ? 'Revision unconfirmed'
      : before[0].link.revision!==after[0].link.revision ? 'Revision changed'
      : before[0].link.stage!==after[0].link.stage && [...before,...after].every(u=>u.link.stage!=='unknown') ?
        'Studio state changed' : 'Same revision'
    const earlier=before.map(use=>participation(use,current,false))
    const later=after.map(use=>participation(use,past,true))
    const changes=[...earlier,...later]
    const added=changes.filter(c=>c==='Link added').length
    const removed=changes.filter(c=>c==='Link removed').length
    const check=changes.some(c=>c.startsWith('Check links'))
    return {id,before,after,status,earlier,later,added,removed,check,comparisons}
  })
}

export function visibleRevisions(revisions:Milestone[], cutoff:string) {
  return revisions.filter(r=>!cutoff || (r.recorded && r.recorded.slice(0,10)<=cutoff))
}

export function effectiveRevision(revisions:Milestone[], day:string) {
  return revisions.findLast(r=>r.effective<=day)
}

type Relationship={ company:string; partner:string; type:string; value:string; detail:string; caption:string }

function relationships(snapshot:EnterpriseSnapshot) {
  const rows=new Map<string,Relationship>()
  const name=(id:string)=>snapshot.labels[id] ?? 'Name unavailable'
  for(const e of snapshot.edges) {
    rows.set(JSON.stringify([e.child,e.owner]),{company:e.child,partner:e.owner,type:'Ownership',value:String(e.basisPoints),
      caption:name(e.child),detail:name(e.owner)+' owns '+e.basisPoints/100+'% of '+name(e.child)})
  }
  for(const r of snapshot.responsibilities ?? []) {
    rows.set(r.id,{company:r.company,partner:r.responsible,type:r.kind==='decision'?'Decision':'Service',value:r.activity,
      caption:name(r.company),detail:name(r.responsible)+(r.kind==='decision'?' decides':' handles')+' “'+r.activity+'”'+
        (r.company===r.responsible?' internally':' for '+name(r.company))})
  }
  return rows
}

export function enterpriseDifferences(past:EnterpriseSnapshot|undefined, current:EnterpriseSnapshot, company='') {
  const before=past ? relationships(past) : new Map<string,Relationship>()
  const after=relationships(current)
  const rows=[]
  for(const key of new Set([...before.keys(),...after.keys()])) {
    const a=before.get(key), b=after.get(key)
    if(company && ![a,b].some(r=>r && (r.company===company || r.partner===company))) continue
    const status=!past?'Recorded':!a?'Added':!b?'Removed':a.company!==b.company || a.partner!==b.partner ||
      a.type!==b.type || a.value!==b.value?'Changed':
      a.detail!==b.detail || a.caption!==b.caption?'Label differs':'Unchanged'
    rows.push({key,before:a,after:b,status})
  }
  return rows
}
