import { z } from 'zod'
import type { Instruction } from './sop-diff'

export type ProcedureScope = {
  procedureDigest?: string
  company: string
  process: string
  processVersion: number
  blueprint: string
  version: number
}
const key = z.string().min(1).max(200)
const schema = z.strictObject({
  source: z.enum(['synthetic', 'reported']),
  origin: z.string().trim().min(1).max(100),
  procedureDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  company: key,
  process: key,
  processVersion: z.number().int().positive(),
  blueprint: key,
  version: z.number().int().positive(),
  population: z.number().int().min(1).max(10000000),
  records: z
    .array(
      z.strictObject({
        case: z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/),
        events: z
          .array(z.strictObject({ step: key.nullable(), at: z.iso.datetime({ precision: 3 }) }))
          .min(1)
          .max(400),
      }),
    )
    .min(1)
    .max(200),
})

export function exampleEvents(scope: ProcedureScope, steps: Instruction[]) {
  const ids = steps.map((s) => s.id)
  return {
    ...scope,
    source: 'synthetic',
    origin: 'Practice sample',
    population: 10,
    records: [ids, [ids[0], ids[0], ...ids.slice(2), null]].map((path, i) => ({
      case: 'example-' + (i + 1),
      events: path.map((step, j) => ({
        step,
        at: new Date(Date.UTC(2026, 0, i + 1, 9, j)).toISOString(),
      })),
    })),
  }
}
export function summarizeEvents(input: unknown, scope: ProcedureScope, steps: Instruction[]) {
  const result = schema.safeParse(input)
  if (!result.success)
    throw Error('Use the example JSON format with 1–200 cases and UTC times including milliseconds.')
  const t = result.data
  if (
    t.procedureDigest !== scope.procedureDigest ||
    t.company !== scope.company ||
    t.process !== scope.process ||
    t.processVersion !== scope.processVersion ||
    t.blueprint !== scope.blueprint ||
    t.version !== scope.version
  )
    throw Error('Select a log for this company, process and saved revision.')
  if (scope.company === 'shared' && t.source !== 'synthetic')
    throw Error('Use a company process for reported cases.')
  if (
    t.population < t.records.length ||
    new Set(t.records.map((r) => r.case.toLowerCase())).size !== t.records.length
  )
    throw Error('Use unique case keys and a population at least as large as the sample.')
  const index = new Map(steps.map((s, i) => [s.id, i]))
  const counts = steps.map((s) => ({ step: s.id, seen: 0, missing: 0, repeated: 0, outOfOrder: 0 }))
  let first = Infinity,
    last = -Infinity,
    unknown = 0,
    unknownCases = 0
  for (const record of t.records) {
    const visits = steps.map(() => 0)
    let high = -1,
      previous = -Infinity,
      unmapped = false
    for (const event of record.events) {
      const at = Date.parse(event.at)
      if (!Number.isFinite(at) || at <= previous)
        throw Error('Give each visit a distinct, increasing UTC time within its case.')
      previous = at
      first = Math.min(first, at)
      last = Math.max(last, at)
      if (event.step === null) {
        unknown++
        unmapped = true
        continue
      }
      const i = index.get(event.step)
      if (i === undefined) throw Error('Use original step IDs or null for unmapped activities.')
      if (++visits[i] === 1) {
        counts[i].seen++
        if (i < high) counts[i].outOfOrder++
        high = Math.max(high, i)
      } else if (visits[i] === 2) counts[i].repeated++
    }
    if (unmapped) unknownCases++
    for (const [i, v] of visits.entries()) if (!v) counts[i].missing++
  }
  return {
    source: t.source,
    origin: t.origin,
    firstDay: new Date(first).toISOString().slice(0, 10),
    lastDay: new Date(last).toISOString().slice(0, 10),
    population: t.population,
    cases: t.records.length,
    unknown,
    unknownCases,
    counts,
  }
}
export type ProcedureSummary = ReturnType<typeof summarizeEvents>
