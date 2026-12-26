import { knownRevision } from './studio-evidence.js'
import { z } from 'zod'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import type { Collection } from './collections'
import { cases, replay } from './invoice-replay'
import { invoiceCosts, type Rates } from './invoice-cost'
const id = z.string().min(1).max(160)
const reading = z.number().nonnegative().max(1e8).nullable()
export const schema = z.strictObject({
  source: z.enum(['synthetic', 'observed']),
  company: id,
  process: id,
  processVersion: z.number(),
  blueprint: id,
  version: z.number(),
  deployment: z.string().max(500),
  revision: id,
  population: z.number().int().positive().max(1e7),
  records: z
    .array(
      z.strictObject({
        case: z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/),
        scenario: z.enum(cases),
        correct: z.boolean().nullable(),
        events: z
          .array(z.strictObject({ step: id, at: z.iso.datetime(), credits: reading, minutes: reading }))
          .min(1)
          .max(100),
      }),
    )
    .min(1)
    .max(200),
})
export type Trace = z.infer<typeof schema>
export function traceExample(
  company: string,
  p: ManagedProcess,
  b: Blueprint,
  c?: Collection,
  after?: Blueprint,
) {
  const sample: Trace = {
    source: 'synthetic',
    company,
    process: p.id,
    processVersion: p.version,
    blueprint: b.id,
    version: (after ?? b).version,
    deployment: 'local',
    revision: 'fixture',
    population: 20,
    records: cases.map((scenario, i) => {
      const path = replay(b, after ? 'Prevention' : 'Assisted', scenario, undefined, c)
      const events = path.map((f, j) => ({
        step: f.id,
        at: new Date(Date.UTC(2026, after ? 1 : 0, i + 1, 12, j)).toISOString(),
        minutes: f.minutes - (path[j - 1]?.minutes ?? 0),
        credits: b.nodes.find((n) => n.id === f.id)?.kind === 'agent' ? 60 : 0,
      }))
      for (let j = events.length - 1; j > 0; j--)
        if (events[j].step === events[j - 1].step) {
          events[j - 1].minutes += events[j].minutes
          events[j - 1].credits += events[j].credits
          events.splice(j, 1)
        }
      if (!after && i === 1) events.splice(2, 0, { ...events[1], minutes: 3 })
      return { case: (after ? 'later-' : 'demo-') + i, scenario, correct: !!after || i !== 1, events }
    }),
  }
  return sample
}
type CasePath = {
  caseId: string
  deviation: boolean
  rework: number
  difference?: { expected: string | null; actual: string | null; description: string }
}

export function repeatedVisits(events: Trace['records'][number]['events']) {
  return events.length - new Set(events.map(event => event.step)).size
}

export function reconcile(
  trace: unknown,
  company: string,
  p: ManagedProcess,
  b: Blueprint,
  rates: Rates,
  c?: Collection,
  after?: Blueprint,
) {
  const t = schema.parse(trace)
  const target = after ?? b
  if (
    t.company !== company ||
    t.process !== p.id ||
    t.processVersion !== p.version ||
    t.blueprint !== b.id ||
    t.version !== target.version ||
    b.id !== p.blueprintId
  )
    throw Error('Different revision')
  if (
    t.source === 'observed' &&
    (company === 'shared' || !knownRevision(t.revision) ||
      !p.workflows.some(
        (w) =>
          w.url === t.deployment &&
          w.blueprintVersion === target.version &&
          w.lifecycle === 'published' &&
          w.serviceRevision === t.revision,
      ))
  )
    throw Error('Deployment mismatch')
  const count = t.records.length
  if (t.population < count || new Set(t.records.map((r) => r.case)).size !== count)
    throw Error('Duplicate cases or invalid sample')
  const volumes = cases.map((s) => t.records.filter((r) => r.scenario === s).length)
  const model = invoiceCosts(b, { ...rates, volumes }, c)[after ? 2 : 1]
  const paths: CasePath[] = []
  const labels = new Map(target.nodes.map(n => [n.id, n.label]))
  const describe = (id: string) => labels.get(id) || id
  let deviations = 0,
    repeats = 0
  for (const r of t.records) {
    const path = replay(b, after ? 'Prevention' : 'Assisted', r.scenario, undefined, c)
    const ids = r.events.map((e) => e.step)
    if (
      r.events.some(
        (e, i) =>
          !target.nodes.some((n) => n.id === e.step) ||
          (i > 0 && Date.parse(e.at) < Date.parse(r.events[i - 1].at)),
      )
    )
      throw Error('Invalid step or order')
    const distinct = (steps: string[]) => steps.filter((v, i) => v !== steps[i - 1])
    const actual = distinct(ids)
    if (after && actual[1] === 'early-receipt' && actual[2] === 'early-order')
      actual.splice(1, 2, 'early-order', 'early-receipt')
    const expected = distinct(path.map(f => f.id))
    let index = 0
    while (index < expected.length && expected[index] === actual[index]) index++
    const deviation = index < expected.length || index < actual.length
    const rework = repeatedVisits(r.events)
    repeats += rework
    const result: CasePath = { caseId: r.case, deviation, rework }
    if (deviation) {
      deviations++
      const wanted = expected[index] ?? null
      const found = actual[index] ?? null
      result.difference = {
        expected: wanted,
        actual: found,
        description: [
          wanted ? 'Expected “' + describe(wanted) + '”' : 'Expected the path to end',
          found ? 'recorded “' + describe(found) + '”' : 'the record ended',
        ].join(', but '),
      }
    }
    paths.push(result)
  }
  const events = t.records.flatMap((r) => r.events)
  const sum = (key: 'credits' | 'minutes') =>
    events.some((e) => e[key] === null) ? null : events.reduce((s, e) => s + e[key]!, 0)
  return {
    source: t.source,
    count,
    volumes,
    paths,
    population: t.population,
    deviations,
    repeats,
    credits: sum('credits'),
    minutes: sum('minutes'),
    correct: t.records.some((r) => r.correct === null) ? null : t.records.filter((r) => r.correct).length,
    model,
  }
}
