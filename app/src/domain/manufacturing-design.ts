import {z} from 'zod'
import {ancestry,missingSetup} from './finance-contract'
import {canonicalJson,parseBoundedJson} from './process-packs'
import {plantTarget} from './plant-review'
import type {CompanyView} from './company-design'

export const policies={
  shifts:['Working times','One weekday shift','Two weekday shifts'],
  tracking:['Stock traceability','Batch tracking','Serial tracking'],
  posting:['Inventory posting','By item group','By item'],
  journals:['Production journals','Supervisor review','Planner review'],
  costing:['Costing approach','Standard cost','Moving average'],
} as const
type Policy=keyof typeof policies
export const policyKeys=Object.keys(policies) as Policy[]
const policy=z.strictObject({
  shifts:z.enum(policies.shifts.slice(1)),tracking:z.enum(policies.tracking.slice(1)),
  posting:z.enum(policies.posting.slice(1)),journals:z.enum(policies.journals.slice(1)),
  costing:z.enum(policies.costing.slice(1)),
})
export type PolicyChoices=Record<Policy,string>
export const defaults:PolicyChoices={shifts:policies.shifts[2],tracking:policies.tracking[1],
  posting:policies.posting[1],journals:policies.journals[1],costing:policies.costing[1]}

export const inputs={
  site:'Plant site',warehouse:'Warehouse',stock:'Item and tracking group',posting:'Posting profile',
  calendar:'Production calendar',resource:'Resource group',journal:'Production journal name',cost:'Costing version',
}
type Binding=keyof typeof inputs
export type Mappings=Partial<Record<Binding,string>>
type Step=Binding|'ledger'|'shifts'|'trial'
const plan:{key:Step;requires:Step[];task:string}[]=[
  {key:'ledger',requires:[],task:'Check company ledger and shared dimensions'},
  {key:'site',requires:[],task:'Confirm site in the selected entity'},
  {key:'warehouse',requires:['site'],task:'Verify warehouse ownership and storage policies'},
  {key:'stock',requires:['warehouse'],task:'Check item groups, storage and tracking dimensions'},
  {key:'posting',requires:['ledger','stock'],task:'Validate inventory posting accounts'},
  {key:'shifts',requires:[],task:'Confirm working times, breaks and holidays'},
  {key:'calendar',requires:['shifts'],task:'Generate and review calendar dates'},
  {key:'resource',requires:['site','calendar'],task:'Check resource assignments and effective dates'},
  {key:'journal',requires:['posting','resource'],task:'Review production parameters, groups and journal controls'},
  {key:'cost',requires:['posting','resource'],task:'Check costing setup and route prerequisites'},
  {key:'trial',requires:['journal','cost'],task:'Test scheduling, journal review and cost calculation in a sandbox'},
]
const graph=plan.map(({key,requires})=>({key,requires}))
const schema=z.strictObject({
  format:z.literal('composer.discrete-plant/v1'),lineage:ancestry,policy,
  steps:z.array(z.strictObject({key:z.string(),requires:z.array(z.string()).max(plan.length)}))
    .length(plan.length).refine(rows=>canonicalJson(rows)===canonicalJson(graph)),
})
export type PlantBlueprint=z.infer<typeof schema>
export function readPlant(text:string){
  if(new TextEncoder().encode(text).length>8192)throw Error('File too large')
  return schema.parse(parseBoundedJson(text))
}
export function preparePlant(choices:PolicyChoices,parent?:PlantBlueprint){
  const lineage=parent?schema.parse(parent).lineage:[]
  return canonicalJson(schema.parse({format:'composer.discrete-plant/v1',
    lineage:[...lineage,crypto.randomUUID().replaceAll('-','').slice(0,24)],policy:choices,steps:graph}))
}
export function plantPlan(view:CompanyView,id:string,mapping:Mappings,choices:PolicyChoices){
  const target=plantTarget(view,id)
  policy.parse(choices)
  const gaps=missingSetup('Company ledger',view.history[0].draft,target.entity)
  const ready=new Set<Step>()
  const rows=plan.map(({key,requires,task},i)=>{
    const blocked=requires.filter(r=>!ready.has(r)).map(r=>plan.findIndex(s=>s.key===r)+1)
    const field=key==='ledger'||key==='shifts'||key==='trial'?undefined:key
    const value=field?mapping[field]?.trim():undefined
    const missing=field?(!value?[inputs[field]]:[]):key==='ledger'?gaps:[]
    if(!blocked.length&&!missing.length&&key!=='trial')ready.add(key)
    const choice=key==='cost'?choices.costing:key==='journal'?choices.journals:key==='stock'?choices.tracking:
      key==='posting'?choices.posting:key==='shifts'?choices.shifts:undefined
    return {number:i+1,key,task,field,value,choice,blocked,missing}
  })
  return {target,rows,ready:rows.at(-1)!.blocked.length===0,fingerprint:view.fingerprint}
}
