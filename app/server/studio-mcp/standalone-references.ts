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
  z.object({
    kind: z.literal('Agent'),
    agentId: z.uuid(),
    schemaName: z.never().optional(),
    id: z.never().optional(),
  }),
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

const workflow = z.object({
  kind: z.literal('Workflow'),
  id: z.uuid(),
  agentId: z.never().optional(),
  schemaName: z.never().optional(),
})
const assetKey = (value: unknown) => {
  const w = workflow.safeParse(value)
  return w.success ? 'workflow:' + w.data.id.toLowerCase() : keyOf(value)
}
const rows = z.array(z.unknown()).max(500)
const state = z.object({
  status: z.enum(['ok', 'draft', 'notPublished', 'dangling', 'noAccess']),
  unread: z.literal(false).optional(),
})
type Status = z.infer<typeof state>['status'] | 'unknown'

// The guide specifies the status vocabulary but offers no typed output schema.
// Accept only identifiable flat rows. A failed join says nothing about deletion.
export function linkedAvailability(definition: unknown, assets: unknown) {
  const saved = z.object({ schemaVersion: z.literal('1.0'), assets: rows }).safeParse(definition)
  const live = rows.safeParse(assets)
  if (!saved.success || !live.success) return null
  const keys = saved.data.assets.map(assetKey)
  if (new Set(keys.map((k) => k?.toLowerCase())).size !== keys.length) return null
  const values = new Map<string, { key: string; status: Status }>()
  for (const row of live.data) {
    const key = assetKey(row)
    if (!key) return null
    const normalized = key.toLowerCase()
    const result = state.safeParse(row)
    values.set(normalized, {
      key,
      status: !values.has(normalized) && result.success ? result.data.status : 'unknown',
    })
  }
  const agents: Status[] = []
  const workflows: Status[] = []
  for (const key of keys) {
    if (!key) return null
    const match = values.get(key.toLowerCase())
    const statuses = key.startsWith('workflow:') ? workflows : agents
    statuses.push(match?.key === key ? match.status : 'unknown')
  }
  return { agents, workflows }
}
