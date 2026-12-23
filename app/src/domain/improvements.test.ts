import { it, expect } from 'vitest'
import { measure, journal, type Improvement } from './improvements'
import { getSeedBlueprints } from './seeds'
import { fork } from './invoice-redesign'
import { traceExample } from './invoice-trace'
import { exampleRates } from './invoice-cost'
import { initialProcessCatalog } from './process-catalog'
const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
const p = initialProcessCatalog([b])[0]
const after = { ...fork(b, 'Prevention'), version: b.version + 1 }
const rates = exampleRates()
const first = traceExample('A', p, b)
const later = traceExample('A', p, b, undefined, after)
it('checks independent cohorts with the correct precheck revision and immutable source', () => {
  const source = measure(first, 'A', p, b, rates)
  const follow = measure(later, 'A', p, b, rates, undefined, after, source)
  expect(follow.summary).toMatchObject({
    deviations: 0,
    correct: 6,
    repeats: 0,
    model: { mode: 'Prevention' },
  })
  expect(source.summary).toMatchObject({ correct: 5, repeats: 1, model: { mode: 'Assisted' } })
  const overlap = structuredClone(later)
  overlap.records[1].events[0].at = first.records[0].events[0].at
  const duplicate = structuredClone(later)
  duplicate.records[3].case = first.records[0].case
  for (const t of [overlap, duplicate, { ...later, version: b.version }])
    expect(() => measure(t, 'A', p, b, rates, undefined, after, source)).toThrow()
  expect(() => measure({ ...first, records: [first.records[0]] }, 'A', p, b, rates)).toThrow()
})
it('limits sharing to the opaque reference and evidence class', () => {
  const row: Improvement = {
    id: 'sample',
    company: 'A',
    process: p.id,
    blueprint: b.id,
    revision: 1,
    before: 1,
    after: 2,
    owner: 'Private role',
    recorded: '2026-01-01',
    action: { kind: 'Optimize', share: true, consent: true, rates, trace: first },
  }
  expect(journal([row], 'A', p)).toEqual({ history: [row], patterns: [] })
  expect(journal([row], 'B', p)).toEqual({ history: [], patterns: [{ id: 'sample', source: 'synthetic' }] })
  if (row.action.kind === 'Optimize') row.action.share = false
  expect(journal([row], 'B', p)).toEqual({ history: [], patterns: [] })
})
it('accepts distinct linked deployments without treating reported values as independent verification', () => {
  function link(n: number) {
    return {
      name: 'Deployment',
      url:
        'https://copilotstudio.microsoft.com/environments/00000000-0000-4000-8000-000000000000/flows/00000000-0000-4000-8000-00000000000' +
        n,
      blueprintVersion: n,
      linkedAt: '2025-12-01T00:00:00Z',
      lifecycle: 'published' as const,
      verification: 'service-verified' as const,
      serviceRevision: 'rev-' + n,
    }
  }
  const workflow = link(1)
  const before = measure(
    { ...first, source: 'observed', deployment: workflow.url, revision: workflow.serviceRevision },
    'A',
    { ...p, workflows: [workflow] },
    b,
    rates,
  )
  const next = link(2)
  const final = measure(
    { ...later, source: 'observed', processVersion: 2, deployment: next.url, revision: next.serviceRevision },
    'A',
    { ...p, version: 2, workflows: [next] },
    b,
    rates,
    undefined,
    after,
    before,
  )
  expect(final.summary.source).toBe('observed')
  expect(() => measure(later, 'A', p, b, rates, undefined, after, before)).toThrow()
})
