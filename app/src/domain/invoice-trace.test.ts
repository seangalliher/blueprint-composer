import { it, expect } from 'vitest'
import { traceExample, reconcile } from './invoice-trace'
import { exampleRates } from './invoice-cost'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
const p = initialProcessCatalog([b])[0]
const check = (input: unknown) => reconcile(input, 'demo', p, b, exampleRates())
it('reconciles one credit total per case against the exact case mix and exposes incomplete evidence', () => {
  const t = traceExample('demo', p, b)
  expect(check(t)).toMatchObject({ count: 6, credits: 240, repeats: 1 })
  expect(check(t).model.credits).toBeCloseTo(220)
  t.records[0].events[1].credits = null
  t.records[0].events.splice(2, 1)
  expect(check(t)).toMatchObject({ credits: null, deviations: 1 })
})
it('counts visits even when the cost is zero or unknown and separates them from changes of route', () => {
  const t = traceExample('demo', p, b)
  const events = t.records[0].events
  events.splice(2, 0, { ...events[1], minutes: 0, credits: 0 }, { ...events[1], minutes: null, credits: null })
  expect(check(t)).toMatchObject({ repeats: 3, deviations: 0, minutes: null, credits: null })
  expect(check(t).paths[0].rework).toBe(2)
})

it('identifies the first missing, replaced or extra step including early termination', () => {
  const t = traceExample('demo', p, b)
  const events = t.records[0].events
  const end = events.pop()!
  expect(check(t).paths[0].difference).toMatchObject({expected: end.step, actual: null})
  const extra = { ...end, step: events[0].step }
  events.push(extra)
  expect(check(t).paths[0].difference).toMatchObject({expected: end.step, actual: extra.step})
  events.splice(-1, 1, end, extra)
  expect(check(t).paths[0].difference).toMatchObject({expected: null, actual: extra.step})
})

it('requires distinct cases, steps, revision and exact deployment context', () => {
  const t = traceExample('demo', p, b)
  for (const bad of [
    { company: 'second' },
    { version: 22 },
    { source: 'observed' },
    { records: [t.records[0], t.records[0]] },
  ])
    expect(() => check({ ...t, ...bad })).toThrow()
  t.records[0].events[0].step = 'unknown'
  expect(() => check(t)).toThrow()
})

it('reconciles observed cases only with a published link at the correct service revision', () => {
  const t = traceExample('demo', p, b)
  const deployment =
    'https://copilotstudio.microsoft.com/environments/00000000-0000-4000-8000-000000000000/flows/00000000-0000-4000-8000-000000000001'
  const observed = { ...t, source: 'observed', deployment, revision: 'service-2' }
  const process = {
    ...p,
    workflows: [
      {
        name: 'Demo',
        url: deployment,
        blueprintVersion: b.version,
        linkedAt: '2026-01-01T00:00:00Z',
        lifecycle: 'published' as const,
        verification: 'user-linked' as const,
        serviceRevision: 'service-2',
      },
    ],
  }
  for (const revision of ['unknown','Unversioned']) {
    const ambiguous={...process,workflows:[{...process.workflows[0],serviceRevision:revision}]}
    expect(()=>reconcile({...observed,revision},'demo',ambiguous,b,exampleRates())).toThrow('Deployment mismatch')
  }
  expect(reconcile(observed, 'demo', process, b, exampleRates()).source).toBe('observed')
  expect(() =>
    reconcile({ ...observed, revision: 'service-1' }, 'demo', process, b, exampleRates()),
  ).toThrow()
})
