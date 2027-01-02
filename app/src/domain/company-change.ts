import { z } from 'zod'
import { reportedDesignRequest } from './reported-design.js'
import type { Report } from './operating-history.js'
import { companyLabel, type Directory } from './companies.js'
import type { Structure } from './ownership.js'
import type { Proposal } from './company-design.js'
import type { Blueprint } from './contracts.js'
import type { ManagedProcess } from './process-catalog.js'
import { current, type Strategy } from './strategy.js'
import { DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS as rates, formatMoneyUsd, simulateBlueprintCredits } from './credit-simulation.js'
import { addMoney, money, multiplyMoney } from './economics.js'

const key = z.string().min(1).max(1500)
const name = z.string().trim().min(1).max(160)
const edit = z.strictObject({ key, value: z.string().trim().min(1).max(600) })
const ids = z.array(key).min(1).max(100)
const version = z.int().positive()
const planId = z.uuid()
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/)
export const invoiceRuleRequest=z.strictObject({id:planId,version,fingerprint})
const schedule = z.strictObject({ owner:name, start:z.iso.date(), end:z.iso.date() }).refine(s=>s.start<=s.end)
const reviewSource = z.strictObject({
  reference:z.uuid(), stage:z.enum(['baseline','later']), previous:z.int().nonnegative(),
  result:z.uuid(), revision:version,
})
export type ReviewSource = z.infer<typeof reviewSource>
const impactSource=z.strictObject({
  company:z.uuid(),process:key,previous:z.int().nonnegative(),recorded:z.iso.datetime(),
})
export type ImpactSource=z.infer<typeof impactSource>
export function stepRoleKey(process:string,blueprint:string,step:string){
  return JSON.stringify([process,blueprint,'role:'+step])
}

export const planCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('history'), name, fingerprint, process:key, reports:z.int().nonnegative(),
    selection:reportedDesignRequest, side:z.enum(['before','after']) }),
  z.strictObject({ action: z.literal('copy'), assignment:z.strictObject({step:key,value:edit.shape.value}).optional(),
    impact:impactSource.optional(), review:reviewSource.optional(), schedule:schedule.optional(), name, processes: ids, fingerprint, policy: z.enum(['inherit','local']) }),
  z.strictObject({ action: z.literal('save'), id: planId, version, fingerprint, name, edits: z.array(edit).max(2000), rebaseOwner: name.optional() }),
  z.strictObject({ action: z.literal('review'), id: planId, version, fingerprint, owner: name }),
  z.strictObject({ action: z.literal('discard'), id: planId, version }),
])
export type PlanCommand = z.infer<typeof planCommand>
type Field = { key:string; label:string; value:string; numeric?:boolean; signed?:boolean; cost?:'credits'|'minutes' }
export function validValue(field:Field, value:string) {
  if (!value.trim() || value.length>600) return false
  if (!field.numeric) return true
  return /^-?\d+(?:\.\d+)?$/.test(value.trim()) && Number.isFinite(Number(value)) &&
    (field.signed || Number(value)>=0)
}
export function sourceDesign(company: string, directory:Directory, structure:Structure | null,
  proposal: Proposal | undefined, processes:ManagedProcess[], blueprints:Blueprint[], goals:Strategy[]) {
  const labels = new Map(directory.companies.map(c=>[c.id,companyLabel(c)]))
  const profile = directory.companies.find(c=>c.id===company)
  if (!profile) throw Error('Company unavailable')
  const owners = structure?.edges.filter(e=>e.child===company)
    .map(e=>labels.get(e.owner)+' '+e.basisPoints/100+'%').join(', ')
  const fields:Field[] = [
    {key:'owners',label:'Ownership',value:owners || ''},
    {key:'policy',label:'Company policy',value:proposal?.draft.policy ?? ''},
    {key:'tolerance',label:'Invoice tolerance',value:proposal?.draft.core?.tolerance ?? ''},
  ]
  for (const r of structure?.responsibilities ?? []) {
    if (r.company===company) fields.push({key:'duty:'+r.id,label:r.activity+' · '+(r.kind==='service'?'Service':'Decision'),value:labels.get(r.responsible) ?? ''})
  }
  const variants = directory.adoptions.filter(a=>a.companyId===company).map(a=>{
    const p=processes.find(x=>x.id===a.processId)
    const b=blueprints.find(x=>x.id===a.blueprintId)
    if (!p || !b || b.id!==p.blueprintId) throw Error('Process design unavailable')
    const goal=goals.find(g=>g.processId===p.id && current(g,p,b))
    const estimate=simulateBlueprintCredits(b,'normal')
    const records:Field[]=[]
    function add(id:string,label:string,value:string,numeric=false) {
      records.push({key:JSON.stringify([p!.id,b!.id,id]),label,value,numeric,signed:id==='target',
        cost:id==='credits'||id==='minutes'?id:undefined})
    }
    add('owner','Process owner',p.ownerRole)
    add('reviewer','Reviewer',a.reviewer)
    add('target',p.outcome.metric+(goal?' · '+goal.period:''),goal?String(goal.target):'',true)
    add('credits','Estimated credits per normal case',String(estimate.totalCredits),true)
    add('minutes','Estimated human minutes',String(estimate.humanMinutes),true)
    for (const n of b.nodes) {
      if (!['agent','approval','action','read'].includes(n.kind)) continue
      const assignment=goal?.assignments.find(x=>x.stepId===n.id)
      add('role:'+n.id,(n.kind==='agent'?'Agent owner':'Role')+' · '+n.label,assignment?.owner || n.lane)
      if (n.kind==='agent') add('task:'+n.id,'Agent task · '+n.label,assignment?.contribution || '')
    }
    return {source:p.id,name:p.name,version:p.version,blueprint:b.id,revision:b.version,
      strategy:goal?.version,fields:records}
  })
  return {source:company,name:companyLabel(profile),version:profile.version,
    effective:structure?.effective,structureVersion:structure?.version,designVersion:proposal?.version,
    fields,processes:variants}
}
export type Baseline = ReturnType<typeof sourceDesign>
export type CompanyChange = {
  id:string; version:number; name:string; baseline:Baseline; fingerprint:string
  reported?: Pick<Report,'previous'|'recorded'|'version'|'revision'|'process'|'blueprint'> & {
    date:string; cutoff:string; skipped:number
  }
  impact?: ImpactSource
  origin?: ReviewSource & {recorded:string; simulation:boolean; contextual:boolean}
  schedule?: z.infer<typeof schedule>
  copies:{ source:string; id:string; version:number; blueprint:string; revision:number }[]
  edits:z.infer<typeof edit>[]; reviewedBy?:string; rebaseOwner?:string; updated:string
}
// The narrow review must show every change the owner would be signing for.
export function singleRoleReview(plan:CompanyChange, key:string) {
  const edit=plan.edits[0]
  const origin=plan.origin
  return !!origin && !origin.contextual && !origin.simulation && !plan.schedule &&
    !plan.impact && !plan.reported && !plan.rebaseOwner && plan.copies.length===1 &&
    plan.edits.length===1 && edit.key===key && !!edit.value.trim() &&
    plan.baseline.processes[0]?.fields.some(f=>f.key===key && f.value.trim()!==edit.value.trim())
}

export type ChangeView = { reports: import('./operating-history.js').Report[]; source:Baseline; fingerprint:string; plans:CompanyChange[] }

export function reportedRoles(process:Baseline['processes'][number], report:Report, past:Blueprint, current:Blueprint) {
  if (report.process!==process.source || report.blueprint!==process.blueprint ||
      past.id!==current.id || past.id!==report.blueprint || current.version!==process.revision ||
      past.version!==report.revision) throw Error('Report does not match the current process')
  const fields=new Map(process.fields.map(f=>[f.key,f]))
  const edits:CompanyChange['edits']=[]
  let skipped=0
  function add(id:string,value:string) {
    const key=JSON.stringify([process.source,process.blueprint,id])
    const field=fields.get(key)
    if (!field || !validValue(field,value)) { skipped++; return }
    edits.push({key,value:value.trim()})
  }
  add('owner',report.owner)
  add('reviewer',report.reviewer)
  const nodes=new Map(current.nodes.map(n=>[n.id,n]))
  for(const n of past.nodes) {
    if(!['approval','action','read'].includes(n.kind)) continue
    const now=nodes.get(n.id)
    if(!now || now.kind!==n.kind || now.label!==n.label) { skipped++; continue }
    add('role:'+n.id,n.lane)
  }
  return {edits,skipped}
}

export function selectedBaseline(source:Baseline, processes:string[]) {
  const selected=source.processes.filter(p=>processes.includes(p.source))
  if(selected.length!==processes.length) throw Error('Select distinct processes from this company.')
  return {...source,processes:selected}
}
export function estimateComparison(rows:ReturnType<typeof compareChanges>, side:'latest'|'proposed') {
  const credits=rows.find(r=>r.cost==='credits')?.[side]
  const minutes=rows.find(r=>r.cost==='minutes')?.[side]
  if(!credits?.trim() || !minutes?.trim() || rates.creditPriceUsd===null || rates.humanHourlyRateUsd===null ||
      ![credits,minutes].every(v=>/^\d+(?:\.\d+)?$/.test(v.trim()))) return 'Unknown'
  try {
    const value=addMoney([
      multiplyMoney(money(rates.creditPriceUsd),[Number(credits)]),
      multiplyMoney(money(rates.humanHourlyRateUsd),[Number(minutes)],[60]),
    ],'USD')
    return formatMoneyUsd({state:'known',value})
  } catch { return 'Unknown' }
}
export function compareChanges(before:Baseline, latest:Baseline, edits:CompanyChange['edits']) {
  const rows=(s:Baseline)=>[...s.fields.map(f=>({...f,group:'Company',groupId:'company'})),
    ...s.processes.flatMap(p=>p.fields.map(f=>({...f,group:p.name,groupId:p.source})))]
  const fields=new Map(rows(before).map(f=>[f.key,f]))
  const updated=new Map(rows(latest).map(f=>[f.key,f]))
  const local=new Map(edits.map(e=>[e.key,e.value]))
  return Array.from(new Set([...fields.keys(),...updated.keys()])).map(key=>{
    const old=fields.get(key), next=updated.get(key)
    return {...(next ?? old!),before:old?.value,latest:next?.value,local:local.has(key),
      proposed:local.get(key) ?? next?.value, changed:old?.value!==next?.value || old?.label!==next?.label}
  })
}
