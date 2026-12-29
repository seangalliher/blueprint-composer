import { z } from 'zod'
import { companyLabel, type Directory } from '../domain/companies'
import type { BootstrapData } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { revisionKey, type Design } from './deployment-review'

export type Choice = { id: string; name: string; pin: string; changes?: string[] }
export const maxFileSize = 280_000
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const base = z.strictObject({ identity: digest, revision: digest })
const labels = ['Company profile or legal entity','Process details or revision','Blueprint','Workflow links','Library source or dependencies']
const detailed = base.extend({parts:z.array(digest).length(labels.length)})
const fileSchema = z.discriminatedUnion('format', [
  z.strictObject({format:z.literal('composer-selection-v1'),items:z.array(base).min(1).max(500)}),
  z.strictObject({format:z.literal('composer-selection-v2'),items:z.array(detailed).min(1).max(500)}),
])
  .refine((f) => new Set(f.items.map((i) => i.identity)).size === f.items.length)

async function fingerprint(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
const identity = (d: Design) => fingerprint([d.companyId, d.process.id])
const revision = (d: Design) => fingerprint([revisionKey(d), d.process, d.blueprint, d.company, d.entity])

// Keep the version 1 revision intact. A linked draft can also increment the process version.
function fields(d:Design) {
  const {workflows,...process}=d.process
  return [[d.companyId,d.companyVersion,d.company,d.entity],process,d.blueprint,workflows,d.origin]
}
function parts(d:Design, key:string) {
  return Promise.all(fields(d).map((value,index)=>fingerprint([key,index,value])))
}

export type LocalReview = {directory:Directory; records:ManagedProcess[]; boot:Pick<BootstrapData,'blueprints'|'origins'>}

// Studio responses pass through a schema that may reorder object keys.
// Preserve array order and the on-disk selection fingerprint format.
function comparable(value:unknown) {
  return JSON.stringify(value,(_,item)=>item && typeof item==='object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])) : item)
}

// A missing adoption is not permission to reuse a company process as shared.
export function localChanges(design:Design,{directory,records,boot}:LocalReview) {
  const processes=records.filter(p=>p.id===design.process.id)
  if(processes.length!==1) return {removed:true,changes:['Process unavailable']}
  const process=processes[0]
  const matches=directory.adoptions.filter(a=>a.processId===process.id)
  const companyId=matches[0]?.companyId ?? 'shared'
  if(matches.length>1 || companyId!==design.companyId || (matches.length && matches[0].blueprintId!==process.blueprintId))
    return {removed:true,changes:['Company assignment changed']}
  const profiles=directory.companies.filter(c=>c.id===companyId)
  if(companyId!=='shared' && profiles.length!==1) return {removed:true,changes:['Company unavailable']}
  const profile=profiles[0]
  const designs=boot.blueprints.filter(b=>b.id===process.blueprintId)
  if(designs.length!==1) return {removed:true,changes:['Blueprint unavailable']}
  const previous=fields(design)
  const current=fields({companyId,companyVersion:profile?.version,entity:profile?.entity,process,
    company:profile?companyLabel(profile):directory.adoptions.some(a=>a.sourceId===process.id)?'Shared':'Unassigned',
    blueprint:designs[0],origin:boot.origins?.[process.blueprintId]})
  return {removed:false,changes:labels.filter((_,i)=>previous[i]!==current[i] &&
    JSON.stringify(previous[i])!==JSON.stringify(current[i]) && comparable(previous[i])!==comparable(current[i]))}
}

// Compare against the same workspace read, including rows outside the current
// search results. A check can invalidate a pin but never accept a revision.
export function reconcileSelection(selection:Choice[],designs:Design[],snapshot:LocalReview) {
  const choices:Choice[]=[]
  const revised:string[]=[]
  const removed:{name:string;reason:string}[]=[]
  const byId=new Map(designs.map(d=>[d.process.id,d]))
  for(const choice of selection) {
    const design=byId.get(choice.id)
    const result=design?localChanges(design,snapshot):{removed:true,changes:['Process unavailable']}
    if(result.removed){
      removed.push({name:choice.name,reason:result.changes[0]})
    } else if(result.changes.length){
      revised.push(choice.id)
      choices.push({...choice,pin:'outdated',changes:[...new Set([...(choice.changes ?? []),...result.changes])]})
    } else choices.push(choice)
  }
  return {choices,revised,removed}
}

export async function saveSelection(choices: Choice[], designs: Design[]) {
  const byId = new Map(designs.map((d) => [d.process.id, d]))
  const items = await Promise.all(
    choices.map(async (c) => {
      const d = byId.get(c.id)
      if (!d || !d.blueprint || c.pin !== revisionKey(d)) throw Error('Review changed items first.')
      const key = await identity(d)
      return { identity:key, revision:await revision(d), parts:await parts(d,key) }
    }),
  )
  return JSON.stringify(fileSchema.parse({ format: 'composer-selection-v2', items }))
}

export async function readSelection(text: string, designs: Design[]) {
  if (text.length > maxFileSize) throw Error('Invalid file')
  const { items } = fileSchema.parse(JSON.parse(text))
  const byIdentity = new Map(await Promise.all(designs.map(async (d) => [await identity(d), d] as const)))
  if (byIdentity.size !== designs.length) throw Error('Ambiguous process')
  const choices: Choice[] = []
  let changed = 0
  for (const item of items) {
    const d = byIdentity.get(item.identity)
    if (!d) continue
    const changes:string[] = []
    if ('parts' in item) {
      const current = await parts(d,item.identity)
      changes.push(...labels.filter((_,i)=>current[i]!==item.parts[i]))
    }
    if (!changes.length && (!d.blueprint || item.revision !== await revision(d))) {
      changes.push('parts' in item ? 'Design fingerprint changed' : 'Earlier selection file · change details unavailable')
    }
    const choice = { id:d.process.id, name:d.process.name }
    if (changes.length) {
      changed++
      choices.push({...choice,pin:'changed',changes})
    } else choices.push({...choice,pin:revisionKey(d)})
  }
  return { choices, changed, missing: items.length - choices.length }
}
