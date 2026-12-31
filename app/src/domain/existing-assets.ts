import { z } from 'zod'
import { studioWorkflowIdentity, type WorkflowLink } from './process-catalog.js'
import { portableTextIssue } from './process-packs.js'

export const assetKinds=['Agent','App','Skill','Business skill','Cowork task'] as const
const label=z.string().trim().min(1).max(160).refine(s=>!portableTextIssue(s) &&
  !/[\p{Cc}@]|:\/\/|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/iu.test(s))
const key=z.string().min(1).max(500)
const version=z.int().positive()
const asset=z.strictObject({
  kind:z.enum(assetKinds),name:label,provider:label,environment:label,technicalOwner:label,
})
const handoff=z.strictObject({
  direction:z.enum(['agent-starts','calls-agent','starts-task']),
  index:z.int().min(0).max(29),linkedAt:z.iso.datetime(),
})
const assignment=z.strictObject({
  handoff:handoff.optional(),
  company:z.uuid(),companyVersion:version,process:key,processVersion:version,
  blueprint:key,blueprintVersion:version,step:key.optional(),
  owner:label,responsibility:label,goal:label,
})
const ref=z.uuid()
const referenceStep=z.strictObject({snapshot:ref,step:version.max(200)})
export type ReferenceStep=z.infer<typeof referenceStep>
export function externalAgentCall(role:string){return role==='Agent call' || role==='Agent call and wait'}
export function possibleTaskStep(role:string){return role==='Connector' || role==='Other'}
export const assetChange=z.discriminatedUnion('action',[
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('add'),asset}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('forget'),id:ref}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('link'),id:ref,use:assignment,replace:ref.optional()}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('task-step'),id:ref,link:ref,value:referenceStep.nullable()}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('agent-step'),id:ref,link:ref,value:referenceStep.nullable()}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('unlink'),id:ref,link:ref}),
])
export const assetList=z.strictObject({
  revision:z.int().nonnegative(),
  items:z.array(asset.extend({id:ref,uses:z.array(assignment.extend({id:ref,taskStep:referenceStep.optional(),agentStep:referenceStep.optional()})).max(100)})).max(200),
})
export type AssetList=z.infer<typeof assetList>
export type AssetUse=AssetList['items'][number]['uses'][number]
export type AssetChange=z.infer<typeof assetChange>

// Report explicit gaps only. Free text cannot establish whether a role is authorized.
export function needsOwner(label:string) {
  return /^(?:tbd|tba|unknown|unassigned|not assigned|to be (?:determined|confirmed|assigned)|none|n\/a|pending|[-?]+)$/i.test(label.trim())
}
export const reviewFilters=['Unassigned','Check responsibility','Outdated link','Missing process target','Used across companies'] as const
export type ReviewFilter=typeof reviewFilters[number]
export function reviewAsset(item:Pick<AssetList['items'][number],'technicalOwner'|'uses'>,
  resolve:(u:AssetUse)=>'outdated'|'target'|'missing') {
  const flags=new Set<ReviewFilter>()
  if(!item.uses.length)flags.add('Unassigned')
  if(needsOwner(item.technicalOwner))flags.add('Check responsibility')
  const companies=new Set<string>()
  for(const use of item.uses){
    const state=resolve(use)
    if(state==='outdated'){
      flags.add('Outdated link')
      continue
    }
    companies.add(use.company)
    if(needsOwner(use.owner)||needsOwner(use.responsibility))flags.add('Check responsibility')
    if(state==='missing')flags.add('Missing process target')
  }
  if(companies.size>1)flags.add('Used across companies')
  return [...flags]
}
export const handoffLabels = {
  'agent-starts':'Agent starts workflow',
  'calls-agent':'Workflow calls external agent',
  'starts-task':'Workflow starts Cowork task',
} as const

export function directions(kind:typeof assetKinds[number],workflow:WorkflowLink):Array<keyof typeof handoffLabels> {
  if(kind==='Cowork task')return ['starts-task']
  if(kind!=='Agent')return []
  return workflow.context?.trigger && workflow.context.trigger!=='agent'
    ? ['calls-agent'] : ['agent-starts','calls-agent']
}

export function handoffDescription(use:AssetUse,workflows:WorkflowLink[]) {
  const h=use.handoff
  if(!h)return
  const w=workflows[h.index]
  if(!w || w.linkedAt!==h.linkedAt || w.blueprintVersion!==use.blueprintVersion)return
  return handoffLabels[h.direction]+' · '+w.name+' · Link '+(h.index+1)
}

// Resolve only current owner descriptions attached to this exact workflow.
export function relatedHandoffs(list:AssetList,use:AssetUse,current:(use:AssetUse)=>boolean) {
  const h=use.handoff
  if(!h)return []
  return list.items.flatMap(asset=>asset.uses.flatMap(other=>
    other.id!==use.id && other.company===use.company && other.companyVersion===use.companyVersion &&
    other.process===use.process && other.processVersion===use.processVersion &&
    other.blueprint===use.blueprint && other.blueprintVersion===use.blueprintVersion &&
    other.handoff?.index===h.index && other.handoff.linkedAt===h.linkedAt && current(other)
      ? [{id:asset.id,use:other.id,name:asset.name,role:handoffLabels[other.handoff.direction],
        direction:other.handoff.direction,owner:other.owner,step:other.step}] : []))
}

export function validUse(use:Omit<AssetUse,'id'>,company?:{id:string;version:number},
  process?:{id:string;version:number;blueprintId:string;workflows?:WorkflowLink[]},
  blueprint?:{id:string;version:number;nodes:{id:string}[]}) {
  const h=use.handoff
  if(h){
    const w=process?.workflows?.[h.index]
    if(!w || !studioWorkflowIdentity(w.url) || w.linkedAt!==h.linkedAt || w.blueprintVersion!==use.blueprintVersion ||
      (h.direction==='agent-starts' && w.context?.trigger && w.context.trigger!=='agent'))return false
  }
  return company?.id===use.company && company.version===use.companyVersion &&
    process?.id===use.process && process.version===use.processVersion &&
    process.blueprintId===use.blueprint && blueprint?.id===use.blueprint && blueprint.version===use.blueprintVersion &&
    (!use.step || blueprint.nodes.some(n=>n.id===use.step))
}
