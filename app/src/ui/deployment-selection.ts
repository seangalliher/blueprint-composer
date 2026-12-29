import { z } from 'zod'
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
function parts(d:Design, key:string) {
  const {workflows,...process}=d.process
  return Promise.all([
    [d.companyId,d.companyVersion,d.company,d.entity],process,d.blueprint,workflows,d.origin,
  ].map((value,index)=>fingerprint([key,index,value])))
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
