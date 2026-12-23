import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'

const label = z.string().trim().min(1)
const step = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)
const ref = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('Workflow'), id: z.guid() }),
  z.strictObject({ kind: z.literal('Agent'), schemaName: label.max(200) }),
])
const plan = z.strictObject({
  environment: z.guid(),
  environmentType: z.literal('Sandbox'),
  companyId: label.max(160),
  processId: label,
  processRevision: z.int().positive(),
  blueprintId: label,
  blueprintRevision: z.int().positive(),
  name: label.max(100),
  displayName: label.max(30),
  goal: label.max(2000),
  steps: z
    .array(
      z.strictObject({
        id: step,
        label: label.max(120),
        mode: z.enum(['manual', 'assisted', 'automated']),
      }),
    )
    .min(1)
    .max(30),
  assets: z
    .array(
      z.strictObject({
        environment: z.guid(),
        revision: label,
        status: z.literal('verified'),
        reference: ref,
        steps: z.array(step).min(1).max(30),
      }),
    )
    .min(1)
    .max(10),
})

/** Offline projection only. A parsed status is never proof of a live read or permission. */
export function previewGrouping(input: unknown) {
  const scope = plan.parse(input)
  const byStep = new Map(scope.steps.map((s) => [s.id, s]))
  if (byStep.size !== scope.steps.length) throw Error('Duplicate step')
  const identities = new Set<string>()
  for (const asset of scope.assets) {
    const r = asset.reference
    const key =
      r.kind === 'Workflow' ? 'workflow:' + r.id.toLowerCase() : 'agent:' + r.schemaName.toLowerCase()
    if (asset.environment !== scope.environment || identities.has(key))
      throw Error('Check asset scope and duplicates')
    identities.add(key)
    if (
      new Set(asset.steps).size !== asset.steps.length ||
      asset.steps.some((id) => !byStep.has(id) || byStep.get(id)?.mode === 'manual')
    )
      throw Error('Check asset step references')
  }
  const steps = scope.steps.map((s) => {
    const assets = scope.assets.filter((a) => a.steps.includes(s.id)).map((a) => a.reference)
    if (!assets.length && s.mode !== 'manual') throw Error('Missing verified asset')
    return assets.length ? { ...s, assets } : s
  })
  const definition = {
    schemaVersion: '1.0',
    name: scope.name,
    goal: scope.goal,
    steps,
    assets: scope.assets.map((a) => a.reference),
  }
  return { scope, draft: structuredClone({ displayName: scope.displayName, definition, publish: false }) }
}

/** Compare re-read projections, with no approval side effect. */
export function sameGrouping(reviewed: ReturnType<typeof previewGrouping>, fresh: unknown) {
  return isDeepStrictEqual(reviewed, previewGrouping(fresh))
}

/** Local review only. The resulting draft is not a StudioPolicy grant.
 * Pass the server's current sign-in key, never the user-facing account label.
 * Invalidation precedes every check, so failures require a fresh review. */
export function reviewGrouping(input: unknown, signInKey: string) {
  const session = z.string().regex(/^\S+$/u).parse(signInKey)
  const reviewed = previewGrouping(input)
  const id = randomUUID()
  const started = Date.now()
  let consumed = false
  return {
    id,
    preview: structuredClone(reviewed),
    confirm(confirmation: unknown, currentSignInKey: string, fresh: unknown) {
      if (consumed) throw Error('Review already consumed')
      consumed = true
      const elapsed = Date.now() - started
      z.strictObject({ id: z.literal(id), confirmed: z.literal(true) }).parse(confirmation)
      if (elapsed < 0 || elapsed >= 180_000 || currentSignInKey !== session || !sameGrouping(reviewed, fresh))
        throw Error('Review the current company, session and asset revisions again')
      return structuredClone(reviewed.draft)
    },
  }
}
