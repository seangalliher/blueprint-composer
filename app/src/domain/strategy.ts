import { z } from 'zod'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import type { Directory } from './companies'

const text = z.string().trim().max(500)
const required = text.min(1)
const version = z.number().int().positive()
export const mandate = z.strictObject({
  stepId: required,
  owner: text,
  contribution: text,
  authority: text,
  budget: z.number().finite().nonnegative().nullable(),
  quality: text,
  escalation: text,
})
export const strategy = z
  .strictObject({
    processId: required,
    processVersion: version,
    blueprintId: required,
    blueprintVersion: version,
    version: z.number().int().nonnegative(),
    objective: required,
    capability: required,
    metric: required,
    direction: z.enum(['reduce', 'increase', 'maintain']),
    target: z.number().finite(),
    period: required,
    assignments: z.array(mandate).max(500),
  })
  .refine((p) => new Set(p.assignments.map((a) => a.stepId)).size === p.assignments.length)
export type Strategy = z.infer<typeof strategy>
export type Mandate = z.infer<typeof mandate>
export const binding = (p: ManagedProcess, b: Blueprint) => ({
  processId: p.id,
  processVersion: p.version,
  blueprintId: b.id,
  blueprintVersion: b.version,
  metric: p.outcome.metric,
  direction: p.outcome.direction,
})
export function current(plan: Strategy, p: ManagedProcess, b: Blueprint) {
  return Object.entries(binding(p, b)).every(([key, value]) => plan[key as keyof Strategy] === value)
}
export function gaps(a: Mandate | undefined, agent: boolean) {
  if (!a) return true
  return (
    !a.owner.trim() ||
    !a.contribution.trim() ||
    (agent && (!a.authority.trim() || a.budget === null || !a.quality.trim() || !a.escalation.trim()))
  )
}
export function conflicts(plan: Strategy, plans: Strategy[], directory: Directory) {
  const source = (id: string) => directory.adoptions.find((a) => a.processId === id)?.sourceId ?? id
  return plans.flatMap((other) => {
    if (other.processId === plan.processId || source(other.processId) !== source(plan.processId)) return []
    const differences: string[] = []
    if (other.metric !== plan.metric || other.period !== plan.period)
      differences.push('KPI or period differs')
    else if (other.direction !== plan.direction || other.target !== plan.target)
      differences.push('KPI target conflict')
    for (const a of plan.assignments) {
      const peer = other.assignments.find((x) => x.stepId === a.stepId)
      if (!peer) continue
      if (a.quality && peer.quality && a.quality !== peer.quality) differences.push('Quality targets differ')
      if (a.budget !== null && peer.budget !== null && peer.budget !== a.budget)
        differences.push('Budgets differ')
    }
    return differences.length ? [{ other, differences: [...new Set(differences)] }] : []
  })
}
export function exampleStrategy(p: ManagedProcess, b: Blueprint): Strategy {
  return {
    ...binding(p, b),
    version: 1,
    capability: 'Invoice verification',
    objective: 'Pay suppliers on time without paying for missing goods',
    target: 8,
    period: 'Q1',
    assignments: b.nodes
      .filter((n) => n.kind === 'agent')
      .map((n) => ({
        stepId: n.id,
        owner: 'AP manager',
        contribution: 'Explain receipt discrepancies before the reviewer decides',
        authority: 'Read evidence and propose a resolution. No posting or payment.',
        budget: 5,
        quality: 'At least 98% of explanations supported by evidence',
        escalation: 'Send missing receipts to the AP manager for manual investigation.',
      })),
  }
}
