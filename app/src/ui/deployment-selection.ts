import { z } from 'zod'
import { revisionKey, type Design } from './deployment-review'

export type Choice = { id: string; name: string; pin: string }
export const maxFileSize = 100_000
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const fileSchema = z
  .strictObject({
    format: z.literal('composer-selection-v1'),
    items: z
      .array(z.strictObject({ identity: digest, revision: digest }))
      .min(1)
      .max(500),
  })
  .refine((f) => new Set(f.items.map((i) => i.identity)).size === f.items.length)

async function fingerprint(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
const identity = (d: Design) => fingerprint([d.companyId, d.process.id])
const revision = (d: Design) => fingerprint([revisionKey(d), d.process, d.blueprint, d.company, d.entity])

export async function saveSelection(choices: Choice[], designs: Design[]) {
  const byId = new Map(designs.map((d) => [d.process.id, d]))
  const items = await Promise.all(
    choices.map(async (c) => {
      const d = byId.get(c.id)
      if (!d || !d.blueprint || c.pin !== revisionKey(d)) throw Error('Review changed items first.')
      return { identity: await identity(d), revision: await revision(d) }
    }),
  )
  return JSON.stringify(fileSchema.parse({ format: 'composer-selection-v1', items }))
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
    const same = !!d.blueprint && item.revision === (await revision(d))
    if (!same) changed++
    choices.push({ id: d.process.id, name: d.process.name, pin: same ? revisionKey(d) : 'changed' })
  }
  return { choices, changed, missing: items.length - choices.length }
}
