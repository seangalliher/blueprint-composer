import { z } from 'zod'

const agent = z.union([
  z.object({
    kind: z.literal('Agent'),
    schemaName: z
      .string()
      .min(1)
      .max(200)
      .regex(/^\S(?:.*\S)?$/),
    agentId: z.never().optional(),
    id: z.never().optional(),
  }),
  z.object({ kind: z.literal('Agent'), agentId: z.uuid(), schemaName: z.never().optional(), id: z.never().optional() }),
])
const item = z.object({ kind: z.string() })
const list = z.array(z.unknown()).max(12)

function keyOf(value: unknown) {
  const result = agent.safeParse(value)
  if (!result.success) return
  const a = result.data
  return a.agentId ? 'id:' + a.agentId.toLowerCase() : 'schema:' + a.schemaName
}

type Saved = {
  schemaVersion: string
  assets: { kind: string }[]
  steps: { id: string; label?: unknown; assets?: unknown }[]
}
type Reference = { number: number; positions: { saved: number; local?: number }[] }

// Never project role text, schema names, IDs, or remote step labels into the report.
export function standaloneReferences(saved: Saved, local: { id: string; label: string }[]) {
  const unknown = { unresolved: true, agents: [] as Reference[] }
  const refs = new Map<string, Reference>()
  const normalized = new Set<string>()
  for (const asset of saved.assets) {
    if (asset.kind !== 'Agent') continue
    const key = keyOf(asset)
    if (!key || normalized.has(key.toLowerCase())) return unknown
    normalized.add(key.toLowerCase())
    refs.set(key, { number: refs.size + 1, positions: [] })
  }
  const counts = new Map<string, number>()
  for (const step of saved.steps) counts.set(step.id, (counts.get(step.id) ?? 0) + 1)
  const byId = new Map(local.map((step, index) => [step.id, { label: step.label, index }]))
  for (const [index, step] of saved.steps.entries()) {
    if (step.assets === undefined) continue
    const checked = list.safeParse(step.assets)
    if (!checked.success) return unknown
    const seen = new Set<string>()
    for (const asset of checked.data) {
      const entry = item.safeParse(asset)
      if (!entry.success) return unknown
      if (entry.data.kind === 'Workflow') continue
      const key = keyOf(asset)
      const ref = key && refs.get(key)
      if (!key || !ref || seen.has(key)) return unknown
      seen.add(key)
      const match = byId.get(step.id)
      const aligned = match && counts.get(step.id) === 1 && match.label === step.label
      ref.positions.push({ saved: index + 1, ...(aligned ? { local: match.index + 1 } : {}) })
    }
  }
  if (!refs.size) return
  if (saved.schemaVersion !== '1.0' || saved.assets.some((a) => !['Workflow', 'Agent'].includes(a.kind)))
    return unknown
  return { unresolved: false, agents: [...refs.values()] }
}
