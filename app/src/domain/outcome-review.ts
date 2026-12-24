import { z } from 'zod'
import type { Sample } from './improvements'
import type { GoalPath } from './goal-trace'

export const units = [
  'Effort minutes per case',
  'Credits per case',
  'Correct cases (%)',
  'Path deviations (%)',
] as const
const note = z.string().trim().min(1).max(500)
export const reviewInput = z
  .strictObject({
    reference: z.uuid(),
    stage: z.enum(['baseline', 'later']),
    revision: z.number().int().positive(),
    result: z.uuid(),
    previous: z.number().int().nonnegative(),
    unit: z.enum(units),
    population: note,
    start: z.iso.date(),
    end: z.iso.date(),
    aligned: z.boolean(),
    feedback: z.string().trim().max(500),
    decision: z.enum(['Collect more evidence', 'Keep current design', 'Explore a change']),
    reason: note,
  })
  .refine((v) => v.start <= v.end)

type Row = { sample: Sample; first: number; last: number; gaps: string[]; simulation: boolean }
export function assess(
  row: Row,
  data: Pick<z.infer<typeof reviewInput>, 'unit' | 'start' | 'end' | 'aligned'>,
) {
  const s = row.sample.summary
  const totals = [s.minutes, s.credits, s.correct, s.deviations]
  const index = units.indexOf(data.unit)
  const total = totals[index]
  const reading = total === null ? null : (total / s.count) * (index >= 2 ? 100 : 1)
  const reasons = [...row.gaps]
  if (row.simulation) reasons.push('Simulated cases')
  if (!data.aligned) reasons.push('Scope unconfirmed')
  if (row.first < Date.parse(data.start) || row.last >= Date.parse(data.end) + 86400000)
    reasons.push('Events outside the reporting period')
  return { reading, reasons }
}
export type OutcomeReview = z.infer<typeof reviewInput> &
  ReturnType<typeof assess> & {
    recorded: string
    target: Pick<GoalPath['result'], 'metric' | 'period' | 'baseline' | 'target'>
    owner: string
  }
