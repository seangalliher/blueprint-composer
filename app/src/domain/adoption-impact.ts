import { validUse,type AssetList } from './existing-assets.js'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import type { Requirement } from './company-design'
import { currentStep } from './company-design.js'
import { setup } from './core-foundation.js'
import { matchInvoice, validateCollection, type Collection } from './collections.js'
import { designDifferences } from './design-differences.js'

// Use the first local copy to avoid treating the removal of private source
// evidence during adoption as an edit. Trace both removed and added paths.
export function adoptionImpact(original:Blueprint, local:Blueprint, process:Pick<ManagedProcess,'id'|'workflows'>,
  requirements:Requirement[], collection?:Collection,
  context?:{company:{id:string;version:number};record:ManagedProcess;list:AssetList}) {
  if(original.id!==local.id || original.version!==1 || local.version<original.version) return
  const changed=new Set(designDifferences(original,local).changes.map(c=>c.step))
  const affected=new Set(changed)
  const edges=new Map<string,Set<string>>()
  for (const b of [original,local]) for(const e of b.edges){
    const next=edges.get(e.from)??new Set<string>()
    next.add(e.to)
    edges.set(e.from,next)
  }
  for(const id of affected) for(const next of edges.get(id)??[]) affected.add(next)
  const steps=[{id:process.id,blueprint:local.id,revision:local.version,steps:local.nodes}]
  const reason=(id:string)=>changed.has(id)?'Step changed':affected.has(id)?'Downstream of a change':'No changed path found'
  const settings=requirements.filter(r=>r.process===process.id).map(r=>({
    name:setup.find(([key])=>key===r.setting)![1],label:r.label,revision:r.revision,
    reason:currentStep(steps,r)?reason(r.step):'Recheck the link to this revision',
  }))
  const workflows=process.workflows.map(w=>({name:w.name,revision:w.blueprintVersion,
    reason:w.blueprintVersion===local.version?'Linked to this design':'Review version mismatch'}))
  const existing=context?.list.items.flatMap(asset=>asset.uses.flatMap(use=>{
    if(use.process!==process.id || use.company!==context.company.id)return []
    const current=validUse(use,context.company,context.record,local)
    return [{
      name:asset.name,kind:asset.kind,reference:asset.id.slice(0,8),
      owner:current?use.owner:undefined,
      step:current?(use.step?local.nodes.find(n=>n.id===use.step)?.label:'Whole process'):undefined,
      reason:!current?'Review assignment in Existing assets':use.step?reason(use.step):'Review the whole process',
    }]
  })) ?? []
  const summary={changed:changed.size,settings,workflows,existing}
  if(!collection)return {...summary,collection:undefined}
  const assets=collection.assets
  const links=[
    ['workflow', assets.workflow.reviewStep],['app',assets.app.reviewStep],
    ['agent',assets.agent.agentStep],['skill',assets.skill.ruleStep],['businessSkill',assets.businessSkill.readStep],
  ] as const
  let valid=true
  try {validateCollection(collection,local)} catch {valid=false}
  type Kind=keyof typeof assets
  const impacted=new Set<Kind>(links.filter(([,id])=>affected.has(id)).map(([kind])=>kind))
  // Walk requires in reverse. An unchanged agent can use a changed skill.
  const dependents=new Map<Kind,Kind>()
  for(const dependency of impacted){
    for(const [key] of links) if(!impacted.has(key)&&assets[key].requires.includes(dependency)){
      impacted.add(key)
      dependents.set(key,dependency)
    }
  }
  const components=links.map(([kind,id])=>{
    const dependency=dependents.get(kind)
    return {name:assets[kind].name,step:local.nodes.find(n=>n.id===id)?.label,
      reason:!valid?'Check collection links':dependency?'Uses '+assets[dependency].name:reason(id)}
  })
  const cases=collection.cases.map(c=>({name:c.name,expected:c.expected,actual:matchInvoice(c)}))
  return {...summary,collection:{revision:collection.revision,valid,components,cases}}
}
