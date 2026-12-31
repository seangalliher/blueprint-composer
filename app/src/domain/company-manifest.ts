import {z} from 'zod'
import type {Report} from './operating-history.js'
import {type Collection} from './collections.js'
import {readCompanyFile} from './company-file.js'
import {originFor,cc} from './lineage.js'
import {assertPortableContent,canonicalJson,importProcessPack,decodeProcessPack,encodeProcessPack,parseBoundedJson,portableHash,type ProcessPack} from './process-packs.js'

const id=z.string().regex(/^[a-z][a-z0-9-]{0,79}$/)
const version=z.int().positive()
const digest=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const label=z.string().max(160).refine(s=>s.length>0 && s.trim()===s && !/[\p{Cc}\p{Cf}]|https?:|@|[a-f0-9]{8}-[a-f0-9]{4}-/iu.test(s))
const kind=z.enum(['company','area','room','process','step','workflow','agent','app','skill','businessSkill','role','core','connector','control','outcome'])
const object=z.strictObject({id,kind,name:label,parent:id.optional()})
const relation=z.strictObject({from:id,to:id,type:z.enum(['uses','requires','optional','approves','guards','measures'])})
const route=z.string().regex(/^[A-Z]{2,4}-[0-9]{3}$/)
const pin=z.strictObject({
  pack:id,revision:version,digest,collection:id,collectionRevision:version,
  slots:z.strictObject({process:id,workflow:id,agent:id,app:id,skill:id,businessSkill:id,company:id}),
  steps:z.array(z.strictObject({node:id,object:id})).min(1).max(500),
})
export const manifestSchema=z.strictObject({
  format:z.literal('composer.model/v1'),source:id,revision:version,author:label,
  license:z.literal('CC-BY-4.0'),evidence:z.strictObject({kind:z.literal('illustrative'),asOf:z.iso.date(),assumption:label}),
  objects:z.array(object).min(1).max(2000),relations:z.array(relation).max(5000),
  collections:z.array(pin).min(1).max(50),
  routes:z.array(z.strictObject({code:route,object:id.nullable()})).max(1000),
})
export type CompanyManifest=z.infer<typeof manifestSchema>
type ObjectNode=CompanyManifest['objects'][number]
type Kind=ObjectNode['kind']
const parents:Partial<Record<Kind,Kind[]>>={
  area:['company'],room:['area'],process:['area','room'],step:['process'],
}
const rules:Record<z.infer<typeof relation>['type'],[Kind[],Kind[]]>={
  uses:[['step','process','workflow'],['role','agent','workflow','app','skill','businessSkill','connector','core']],
  requires:[['process','workflow','agent','app','skill','businessSkill','connector','core','step'],['company','core','workflow','agent','app','skill','businessSkill','connector','control']],
  optional:[['step','process','workflow','agent','businessSkill'],['agent','app','skill','businessSkill','connector']],
  approves:[['role'],['step']],guards:[['control'],['step','process']],measures:[['outcome'],['process']],
}
function allowedParents(key:Kind):Kind[]{
  return key==='company'?[]:parents[key]??['company','area','room','process']
}
// Return copies so consumers cannot mutate the v1 validation rules.
export function modelRules(){
  return {
    kinds:kind.options.map(key=>({kind:key,parents:[...allowedParents(key)]})),
    relations:relation.shape.type.options.map(type=>({type,from:[...rules[type][0]],to:[...rules[type][1]]})),
  }
}
const summit:Record<string,[string,Kind]>={
  'CO-101':['summit','company'],'FL-102':['finance','area'],'AG-104':['discrepancy-analyst','agent'],
}
function ensure(test:unknown):asserts test{
  if(!test)throw Error('Invalid or unresolved company model reference')
}
function unique(values:string[]){ensure(values.length===new Set(values).size)}
export async function collectionSource(pack:ProcessPack){
  const validated=decodeProcessPack(encodeProcessPack(pack))
  const hash=await portableHash(encodeProcessPack(validated))
  const origin=originFor(validated,hash)
  ensure(!origin.restricted && origin.collection && validated.mode==='standalone' &&
    validated.processes.length===1 && !validated.parameters.length && origin.credits.length &&
    origin.credits.every(c=>c.author.trim() && c.author!=='Uncredited' && c.license.startsWith(cc)) &&
    validated.sources.every(s=>s.freshness.state!=='unavailable'))
  return {pack:validated,hash,credits:origin.credits,collection:origin.collection}
}
export function modelInputs(text:string){
  const raw=parseBoundedJson(text)
  if(raw && typeof raw==='object' && 'format' in raw){
    const file=readCompanyFile(text)
    return file.designs.map(d=>d.pack)
  }
  return [decodeProcessPack(text)]
}
export async function openManifest(text:string,inputs:ProcessPack[]){
  const raw=parseBoundedJson(text)
  assertPortableContent(raw)
  const model=manifestSchema.parse(raw)
  const {objects,relations,routes,collections}=model
  unique(objects.map(o=>o.id))
  unique(relations.map(r=>canonicalJson(r)))
  unique(routes.map(r=>r.code))
  unique(collections.map(p=>p.slots.process))
  unique(collections.map(p=>p.slots.workflow))
  const byId=new Map(objects.map(o=>[o.id,o]))
  const get=(key:string)=>{
    const o=byId.get(key)
    ensure(o)
    return o
  }
  const roots=objects.filter(o=>o.kind==='company')
  ensure(roots.length===1)
  for(const o of objects){
    if(o.kind==='company')ensure(!o.parent)
    else ensure(o.parent && allowedParents(o.kind).includes(get(o.parent).kind))
  }
  const needs=new Map<string,string[]>()
  for(const r of relations){
    const [from,to]=rules[r.type]
    ensure(r.from!==r.to && from.includes(get(r.from).kind) && to.includes(get(r.to).kind))
    if(r.type==='requires'||r.type==='optional')needs.set(r.from,[...(needs.get(r.from)??[]),r.to])
  }
  const seen=new Set<string>(),active=new Set<string>()
  function visit(key:string){
    if(seen.has(key))return
    ensure(!active.has(key))
    active.add(key)
    for(const child of needs.get(key)??[])visit(child)
    active.delete(key)
    seen.add(key)
  }
  objects.forEach(o=>visit(o.id))
  for(const r of routes)if(r.object)get(r.object)
  if(model.source==='summit-pumps'){
    if(byId.has('resolve')){
      ensure(get('resolve').parent==='payables' && get('payables').parent==='finance')
      if(byId.has('discrepancy-analyst'))ensure(collections.find(c=>c.slots.process==='resolve')?.slots.agent==='discrepancy-analyst')
    }
    for(const [code,[key,k]] of Object.entries(summit)){
      const r=routes.find(r=>r.code===code)
      ensure(r && (r.object===null?!byId.has(key):r.object===key && get(key).kind===k))
    }
  }
  ensure(inputs.length>0 && inputs.length<=collections.length)
  const sources=await Promise.all(inputs.map(collectionSource))
  unique(sources.map(s=>s.hash))
  ensure(sources.every(s=>collections.some(c=>c.digest===s.hash)))
  const graphSteps=new Set<string>(),approvalSteps=new Set<string>()
  const related=(from:string,to:string,type:string)=>relations.some(r=>r.from===from && r.to===to && r.type===type)
  for(const c of collections){
    const source=sources.find(s=>s.hash===c.digest)
    ensure(source && source.pack.id===c.pack && source.pack.revision===c.revision &&
      source.collection.id===c.collection && source.collection.revision===c.collectionRevision)
    const assets=source.collection.assets
    for(const key of Object.keys(c.slots) as (keyof Collection['assets'])[]){
      ensure(get(c.slots[key]).kind===key)
      for(const dep of assets[key].requires)ensure(related(c.slots[key],c.slots[dep],'requires'))
    }
    const b=source.pack.blueprints[0]
    unique(c.steps.map(s=>s.node))
    ensure(c.steps.length===b.nodes.length)
    const steps=new Map(c.steps.map(s=>[s.node,s.object]))
    for(const n of b.nodes){
      const key=steps.get(n.id)
      ensure(key && !graphSteps.has(key) && get(key).kind==='step' && get(key).parent===c.slots.process)
      graphSteps.add(key)
      if(n.kind==='approval'){
        approvalSteps.add(key)
        ensure(relations.some(r=>r.type==='approves' && r.to===key))
      }
    }
    for(const [node,asset] of [[assets.agent.agentStep,c.slots.agent],[assets.skill.ruleStep,c.slots.skill],
      [assets.businessSkill.readStep,c.slots.businessSkill],[assets.app.reviewStep,c.slots.app]]){
      ensure(related(steps.get(node)!,asset,'uses'))
    }
  }
  ensure(objects.every(o=>o.kind!=='step'||graphSteps.has(o.id)))
  ensure(objects.every(o=>o.kind!=='process'||collections.some(c=>c.slots.process===o.id)))
  ensure(relations.every(r=>r.type!=='approves'||approvalSteps.has(r.to)))
  const encoded=canonicalJson(model)
  return {model,digest:await portableHash(encoded),encoded,sources}
}
export type OpenModel=Awaited<ReturnType<typeof openManifest>>
export function resolveObject(models:OpenModel[],source:string,revision:number,code:string){
  const candidates=models.filter(m=>m.model.source===source && m.model.revision===revision)
  if(candidates.length>1)return {status:'ambiguous' as const}
  const selected=candidates[0]
  const hit=selected?.model.routes.find(r=>r.code===code)
  if(!hit)return {status:'missing' as const}
  if(!hit.object)return {status:'retired' as const}
  const object=selected.model.objects.find(o=>o.id===hit.object)!
  return {status:'found' as const,object,identity:{source,revision,digest:selected.digest,object:object.id}}
}

const instance=z.strictObject({
  format:z.literal('composer.private.model-instance/v1'),
  workspace:z.uuid(),company:z.uuid(),revision:version,name:label,
  origin:z.strictObject({source:id,revision:version,digest}),
  bindings:z.array(z.strictObject({object:id,local:id,revision:version,name:label})).min(1).max(2000),
})
export function readInstance(source:OpenModel,text:string){
  const local=instance.parse(parseBoundedJson(text))
  ensure(local.origin.digest===source.digest && local.origin.source===source.model.source &&
    local.origin.revision===source.model.revision)
  unique(local.bindings.map(b=>b.object))
  unique(local.bindings.map(b=>b.local))
  const ids=new Set(source.model.objects.map(o=>o.id))
  ensure(ids.size===local.bindings.length && local.bindings.every(b=>ids.has(b.object)))
  return local
}
export function instantiate(source:OpenModel,workspace:string,company:string,name:string){
  return readInstance(source,canonicalJson({
    format:'composer.private.model-instance/v1',workspace,company,name,revision:1,
    origin:{source:source.model.source,revision:source.model.revision,digest:source.digest},
    bindings:source.model.objects.map(o=>({object:o.id,local:'item-'+crypto.randomUUID(),revision:1,name:o.name})),
  }))
}
export function findInstanceObject(entries:ReturnType<typeof instantiate>[],key:{
  workspace:string;company:string;revision:number;object:string
}){
  const hits=entries.filter(l=>l.workspace===key.workspace && l.company===key.company && l.revision===key.revision)
  if(hits.length>1)return {status:'ambiguous' as const}
  const instance=hits[0]
  const binding=instance?.bindings.find(b=>b.object===key.object)
  if(!binding)return {status:'missing' as const}
  return {status:'found' as const,binding,origin:instance.origin}
}

export async function draftModel(input:OpenModel,workspace:string,company:string,name:string,owner:string){
  // Resolve from the canonical source again. Callers can edit a preview in memory.
  const source=await openManifest(input.encoded,input.sources.map(s=>s.pack))
  ensure(source.digest===input.digest)
  const local=instantiate(source,workspace,company,name)
  const keys=new Map(local.bindings.map(b=>[b.object,b]))
  const drafts=[]
  for(const pin of source.model.collections){
    const dependency=source.sources.find(s=>s.hash===pin.digest)!
    const draft=await importProcessPack(encodeProcessPack(dependency.pack),{
      namespace:'cm-'+crypto.randomUUID(),localOwner:owner,importedAt:new Date().toISOString(),
      existingIds:local.bindings.map(b=>b.local),allowedClassifications:['public'],
    })
    ensure(draft.lineage.hash===pin.digest)
    const original=dependency.pack.blueprints[0]
    const copy=draft.pack.blueprints[0]
    keys.get(pin.slots.process)!.local=draft.pack.processes[0].process.id
    keys.get(pin.slots.workflow)!.local=copy.id
    // The importer preserves node order during this call. Persist the resulting
    // mapping immediately. Subsequent edits never depend on position.
    for(const step of pin.steps){
      const index=original.nodes.findIndex(n=>n.id===step.node)
      ensure(index>=0 && original.nodes[index].kind===copy.nodes[index].kind)
      keys.get(step.object)!.local=copy.nodes[index].id
    }
    drafts.push(draft)
  }
  return {local:readInstance(source,canonicalJson(local)),drafts}
}

export function checkSuccessor(previous:OpenModel,next:OpenModel){
  const prior=previous.model,model=next.model
  if(prior.source!==model.source)throw Error('Different model source. Open it separately.')
  if(model.revision!==prior.revision+1)throw Error('Expected the next revision. Review intervening versions in order.')
  for(const old of prior.routes){
    const current=model.routes.find(r=>r.code===old.code)
    if(!current)throw Error('Missing alias '+old.code+'. Keep a retired alias with a null target.')
    if(current.object!==old.object && !(current.object===null && !model.objects.some(n=>n.id===old.object)))
      throw Error('Cannot redirect alias '+old.code+'. Assign a new code to a replacement.')
  }
  for(const node of model.objects){
    const earlier=prior.objects.find(n=>n.id===node.id)
    if(earlier && node.kind!==earlier.kind)throw Error('Object kind changed for '+node.id+'. Use a new object ID.')
  }
}

export function traceOperatingStep(source:OpenModel,local:ReturnType<typeof readInstance>,
  workspace:string,report:Pick<Report,'company'|'process'|'version'|'blueprint'|'revision'>,step:string){
  if(local.workspace!==workspace || local.company!==report.company)return
  const snapshot=readInstance(source,canonicalJson(local))
  const bindings=new Map(snapshot.bindings.map(b=>[b.local,b]))
  const process=bindings.get(report.process),workflow=bindings.get(report.blueprint),visit=bindings.get(step)
  if(!process || !workflow || !visit || process.revision!==report.version || workflow.revision!==report.revision)return
  const pin=source.model.collections.find(c=>c.slots.process===process.object && c.slots.workflow===workflow.object)
  const node=pin?.steps.find(s=>s.object===visit.object)
  if(!pin || !node)return
  const assets=source.model.relations.filter(r=>r.from===visit.object && r.type==='uses').map(r=>r.to)
  return {...snapshot.origin,object:visit.object,node:node.node,pack:pin.digest,assets}
}
