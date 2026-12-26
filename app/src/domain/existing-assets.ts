import { z } from 'zod'
import { portableTextIssue } from './process-packs.js'

export const assetKinds=['Agent','App','Skill','Business skill','Cowork task'] as const
const label=z.string().trim().min(1).max(160).refine(s=>!portableTextIssue(s) &&
  !/[\p{Cc}@]|:\/\/|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/iu.test(s))
const key=z.string().min(1).max(500)
const version=z.int().positive()
const asset=z.strictObject({
  kind:z.enum(assetKinds),name:label,provider:label,environment:label,technicalOwner:label,
})
const assignment=z.strictObject({
  company:z.uuid(),companyVersion:version,process:key,processVersion:version,
  blueprint:key,blueprintVersion:version,step:key.optional(),
  owner:label,responsibility:label,goal:label,
})
const ref=z.uuid()
export const assetChange=z.discriminatedUnion('action',[
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('add'),asset}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('forget'),id:ref}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('link'),id:ref,use:assignment,replace:ref.optional()}),
  z.strictObject({revision:z.int().nonnegative(),action:z.literal('unlink'),id:ref,link:ref}),
])
export const assetList=z.strictObject({
  revision:z.int().nonnegative(),
  items:z.array(asset.extend({id:ref,uses:z.array(assignment.extend({id:ref})).max(100)})).max(200),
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
export function validUse(use:Omit<AssetUse,'id'>,company?:{id:string;version:number},
  process?:{id:string;version:number;blueprintId:string},
  blueprint?:{id:string;version:number;nodes:{id:string}[]}) {
  return company?.id===use.company && company.version===use.companyVersion &&
    process?.id===use.process && process.version===use.processVersion &&
    process.blueprintId===use.blueprint && blueprint?.id===use.blueprint && blueprint.version===use.blueprintVersion &&
    (!use.step || blueprint.nodes.some(n=>n.id===use.step))
}
