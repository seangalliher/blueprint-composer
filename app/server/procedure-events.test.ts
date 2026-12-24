import { expect, it } from 'vitest'
import { exampleEvents, summarizeEvents } from '../src/domain/procedure-events.js'
const scope = {
  company: 'north',
  process: 'procure',
  processVersion: 2,
  blueprint: 'invoice',
  version: 5,
}
const steps = ['check', 'approve', 'record'].map((id) => ({
  id,
  action: id,
  role: 'Clerk',
  line: undefined,
  quote: undefined,
}))
const example = exampleEvents(scope, steps)
const review = (input: unknown) => summarizeEvents(input, scope, steps)

it('counts cases rather than visits and keeps the sample anonymous', () => {
  const summary = review(example)
  expect(summary).toMatchObject({
    cases: 2,
    population: 10,
    source: 'synthetic',
    firstDay: '2026-01-01',
    lastDay: '2026-01-02',
    unknown: 1,
    unknownCases: 1,
  })
  expect(summary.counts[0]).toMatchObject({ repeated: 1, seen: 2 })
  expect(summary.counts[1]).toMatchObject({ missing: 1, seen: 1 })
  expect(JSON.stringify(summary)).not.toMatch(/example-1|T09:|records/)
})
it('shows first visits out of order without counting repeated visits as inversions', () => {
  const row = example.records[0]
  const events = ['record', 'approve', 'approve', 'approve', 'check'].map((step, i) => ({
    step,
    at: new Date(Date.UTC(2026, 0, 1, 1, i)).toISOString(),
  }))
  const summary = review({ ...example, source: 'reported', records: [{ ...row, events }] })
  expect(summary.source).toBe('reported')
  expect(summary.counts.map((c) => [c.repeated, c.outOfOrder])).toEqual([
    [0, 1],
    [1, 1],
    [0, 0],
  ])
})
it('rejects stale and unrelated comparisons and self-attested verification', () => {
  for (const patch of [
    { company: 'south' },
    { process: 'sell' },
    { version: 6 },
    { processVersion: 1 },
    { blueprint: 'another' },
    { verified: true },
    { population: 1 },
    { source: 'verified' },
  ]) {
    expect(() => review({ ...example, ...patch })).toThrow()
  }
  expect(() =>
    summarizeEvents(
      { ...example, source: 'reported', company: 'shared' },
      { ...scope, company: 'shared' },
      steps,
    ),
  ).toThrow(/company process/)
})
it('rejects unknown IDs, duplicate cases, tied times and reversed ordering', () => {
  const row = example.records[0]
  expect(() => review({ ...example, records: [row, { ...row, case: row.case.toUpperCase() }] })).toThrow(
    /unique/,
  )
  const first = row.events[0]
  for (const events of [[{ ...first, step: 'x' }], [first, first], row.events.toReversed()]) {
    expect(() => review({ ...example, records: [{ ...row, events }] })).toThrow()
  }
})
