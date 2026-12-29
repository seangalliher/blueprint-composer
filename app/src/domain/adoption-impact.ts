import { validUse,type AssetList } from './existing-assets.js'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import type { Requirement } from './company-design'
import { currentStep } from './company-design.js'
import { setup } from './core-foundation.js'
import { matchInvoice, validateCollection, type Collection } from './collections.js'
import { sameEvidence } from './control-changes.js'
import { designDifferences } from './design-differences.js'

// Use the first local copy to avoid treating the removal of private source
// evidence during adoption as an edit. Trace both removed and added paths.
export function adoptionImpact(original:Blueprint, local:Blueprint, process:Pick<ManagedProcess,'id'|'workflows'>,
  requirements:Requirement[], collection?:Collection,
  context?:{company:{id:string;version:number};record:ManagedProcess;list:AssetList},
  shared?:{adopted:Blueprint;latest:Blueprint}) {
  if(original.id!==local.id || original.version!==1 || local.version<original.version) return
  if(shared && (shared.adopted.id!==shared.latest.id || shared.latest.version<=shared.adopted.version))return
  const from=shared?.adopted??original, to=shared?.latest??local
  const changed=new Set(designDifferences(from,to).changes.map(c=>c.step))
  const previous=new Map(from.nodes.map(n=>[n.id,n]))
  const latest=new Map(to.nodes.map(n=>[n.id,n]))
  const before=new Map(from.sources.map(s=>[s.id,s]))
  const after=new Map(to.sources.map(s=>[s.id,s]))
  for(const node of to.nodes){
    const prior=previous.get(node.id)
    if(!prior)continue
    if(prior.evidenceIds.length!==node.evidenceIds.length || node.evidenceIds.some(id=>{
      const a=before.get(id),b=after.get(id)
      return !prior.evidenceIds.includes(id) || (a && b ? !sameEvidence(a,b) : !!a!==!!b)
    }))changed.add(node.id)
  }
  // Project shared edits onto the local graph without merging either design.
  // Include removed and new shared paths as well as company-specific branches.
  const affected=new Set(changed)
  const edges=new Map<string,Set<string>>()
  for (const b of [from,to,local]) for(const e of b.edges){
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
    reason:w.blueprintVersion!==local.version?'Review version mismatch':
      shared && changed.size?'Retest the linked workflow':'Linked to this design'}))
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
  const stepsToReview=Array.from(changed,id=>({
    id,label:(latest.get(id)??previous.get(id))!.label,
    local:local.nodes.some(n=>n.id===id),
  }))
  const summary={changed:changed.size,stepsToReview,settings,workflows,existing}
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
