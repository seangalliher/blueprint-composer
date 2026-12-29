import { z } from 'zod'
import { schema, reconcile, type Trace } from './invoice-trace'
import { rateSchema, type Rates } from './invoice-cost'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import type { Collection } from './collections'

export const feedback = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('Optimize'),
    consent: z.literal(true),
    share: z.boolean(),
    trace: schema,
    rates: rateSchema,
  }),
  z.strictObject({ kind: z.literal('Reuse'), reference: z.uuid() }),
])
export const followup = z.strictObject({ reference: z.uuid(), consent: z.literal(true), trace: schema })
export type Feedback = z.infer<typeof feedback>
export type Sample = { trace: Trace; summary: ReturnType<typeof reconcile>; recorded: string }
export type Improvement = {
  id: string
  company: string
  process: string
  revision: number
  blueprint: string
  before: number
  after: number
  owner: string
  recorded: string
  action: Feedback
  reviews?: import('./outcome-review').OutcomeReview[]
  baseline?: Sample
  later?: Sample
}
export type Journal = { sharedDisputes?: Record<string,string>; studioChecks?: import('./company-design.js').StudioComparison[]; history: Improvement[]; patterns: { id: string; source: Trace['source'] }[] }
export function measure(
  trace: Trace,
  company: string,
  p: ManagedProcess,
  b: Blueprint,
  rates: Rates,
  c?: Collection,
  after?: Blueprint,
  prior?: Sample,
): Sample {
  if (prior) {
    const times = (t: Trace) => t.records.flatMap((r) => r.events.map((e) => Date.parse(e.at)))
    const seen = new Set(prior.trace.records.map((r) => r.case))
    if (
      trace.source !== prior.trace.source ||
      Math.min(...times(trace)) <= Math.max(...times(prior.trace)) ||
      trace.records.some((r) => seen.has(r.case))
    )
      throw Error('Use a later, independent cohort with the same evidence class.')
  }
  const summary = reconcile(trace, company, p, b, rates, c, after)
  if (!after && !summary.volumes[1] && !summary.volumes[2])
    throw Error('Receipt prevention requires shortages or missing evidence.')
  return { trace, summary, recorded: new Date().toISOString() }
}
export function journal(rows: Improvement[], company: string, p: ManagedProcess): Journal {
  return {
    history: rows.filter(
      (row) => row.company === company && row.process === p.id && row.blueprint === p.blueprintId,
    ),
    patterns: rows.flatMap((row) =>
      row.company !== company && row.action.kind === 'Optimize' && row.action.share
        ? [{ id: row.id, source: row.action.trace.source }]
        : [],
    ),
  }
}
