import { z } from 'zod'
import { agentVersionPinSchema, sameAgentVersion, type AgentInventoryView } from './agent-inventory.js'
import { strategy } from './strategy.js'

const id = z.string().regex(/^fixture:[a-z0-9._-]{1,100}$/)
const label = z.string().trim().min(1).max(160)
const kind = z.enum(['agent', 'workflow', 'app', 'skill'])
const key = z.strictObject({ kind, runtime: id })
const scope = z.strictObject({ tenant: id, environment: id, company: id, workspace: label })
const binding = key.extend({
  step: label,
  revision: label,
  owner: id,
  pin: agentVersionPinSchema.optional(),
  useCase: label.optional(),
})
const observed = key.extend({
  revision: label.optional(),
  owner: id.optional(),
  access: z.enum(['read', 'unknown', 'denied']),
  lifecycle: z.enum(['enabled', 'disabled', 'unknown']),
  sessions: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  useCase: label.optional(),
})
const report = z.strictObject({
  scope,
  plan: strategy,
  bindings: z.array(binding).max(256),
  snapshot: z.strictObject({
    scope,
    periodStart: z.iso.datetime(),
    observedAt: z.iso.datetime(),
    validUntil: z.iso.datetime(),
    complete: z.boolean(),
    assets: z.array(observed).max(512),
  }),
})
export type RuntimeReviewInput = z.input<typeof report>
const identity = (r: z.infer<typeof key>) => JSON.stringify([r.kind, r.runtime])

/** Isolated fixture prototype. Call with one approved company and process projection. */
export function reviewRuntime(input: RuntimeReviewInput, view: AgentInventoryView, asOf: string) {
  const { scope, plan, bindings, snapshot } = report.parse(input)
  const now = Date.parse(z.iso.datetime().parse(asOf))
  if (JSON.stringify(scope) !== JSON.stringify(snapshot.scope) || scope.workspace !== view.workspaceId)
    throw Error('Scope mismatch')
  if (Date.parse(snapshot.periodStart) >= Date.parse(snapshot.observedAt))
    throw Error('Invalid activity window')
  const fresh = Date.parse(snapshot.observedAt) <= now && now < Date.parse(snapshot.validUntil)
  const visible = fresh ? snapshot.assets.filter((a) => a.access === 'read') : []
  const rows = bindings.map((b) => {
    const problems = new Set<string>()
    const mandate = plan.assignments.find((m) => m.stepId === b.step)
    const claims = bindings.filter((x) => identity(x) === identity(b))
    const matches = visible.filter((a) => identity(a) === identity(b))
    const asset = matches.length === 1 ? matches[0] : undefined
    if (new Set(claims.map((c) => c.step)).size > 1)
      problems.add('Shared asset. Do not sum sessions across steps')
    if (asset && asset.sessions === undefined) problems.add('Usage unknown')
    if (!fresh) problems.add('Expired or future snapshot')
    if (!snapshot.complete) problems.add('Partial inventory')
    if (new Set(claims.map((c) => c.owner)).size > 1) problems.add('Conflicting accountable owners')
    if (matches.length > 1) problems.add('Ambiguous runtime records')
    if (!asset) problems.add('No unique readable observation')
    if (asset) {
      if (asset.revision !== b.revision) problems.add(asset.revision ? 'Revision drift' : 'Revision unknown')
      if (asset.owner !== b.owner) problems.add(asset.owner ? 'Owner drift' : 'Owner unknown')
      if (asset.lifecycle !== 'enabled')
        problems.add(asset.lifecycle === 'disabled' ? 'Disabled' : 'Lifecycle unknown')
      if (b.useCase && asset.useCase !== b.useCase)
        problems.add(asset.useCase ? 'Review use case' : 'Use case unknown')
    }
    if (b.kind === 'agent') {
      if (!mandate?.owner || !mandate.contribution || !mandate.authority)
        problems.add('Incomplete agent mandate')
      const candidates = view.agents.filter(
        (a) =>
          a.pin.reference.tenantId === scope.tenant &&
          a.pin.runtimeIdentity?.id === b.runtime &&
          a.inventoryState === 'complete' &&
          Date.parse(a.observedAt) <= now &&
          now < Date.parse(a.validUntil),
      )
      const agent = candidates.length === 1 ? candidates[0] : undefined
      if (!agent || !b.pin) problems.add('Registry evidence missing or ambiguous')
      else {
        if (!sameAgentVersion(agent.pin, b.pin)) problems.add('Recheck registry version')
        if (agent.owner?.id !== b.owner) problems.add('Registry owner differs or is unavailable')
        if (agent.lifecycle !== 'active' || agent.deployment !== 'deployed')
          problems.add('Registry deployment unconfirmed')
      }
    }
    return {
      step: b.step,
      kind: b.kind,
      runtime: b.runtime,
      mandate,
      expectedOwner: b.owner,
      expectedUseCase: b.useCase,
      observedUseCase: asset?.useCase,
      sessions: asset?.sessions,
      issues: [...problems],
    }
  })
  const unmapped = visible
    .filter((a) => !bindings.some((b) => identity(b) === identity(a)))
    .map(({ runtime, kind }) => ({ runtime, kind }))
  const unbound = plan.assignments
    .filter((m) => !bindings.some((b) => b.step === m.stepId && b.kind === 'agent'))
    .map((m) => m.stepId)
  return {
    scope,
    plan,
    rows,
    unmapped,
    unbound,
    periodStart: snapshot.periodStart,
    observedAt: snapshot.observedAt,
    coverage: !fresh ? 'stale' : snapshot.complete ? 'scoped' : 'partial',
    attributedValue: null,
    executionAuthorized: false as const,
  }
}
