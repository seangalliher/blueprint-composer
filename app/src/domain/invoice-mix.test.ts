import { expect, it } from 'vitest'
import { invoiceMix } from './invoice-mix'
import type { Trace } from './invoice-trace'

function sample(...types: Trace['records'][number]['scenario'][]): Trace {
  return {
    source: 'synthetic', company: 'A', process: 'p', blueprint: 'b', deployment: 'local',
    processVersion: 1, version: 1, revision: 'sample', population: types.length,
    records: types.map((scenario, i) => ({
      case: 'internal-' + i, scenario, correct: true,
      events: [{ step: 'review', at: '2026-01-01T00:00:00Z', minutes: scenario === 'Matched' ? 1 : 10, credits: 0 }],
    })),
  }
}

it('reveals faster averages from a different mix with unchanged handling times', () => {
  const before = sample('Matched','Short receipt','Short receipt')
  const after = sample('Matched','Matched','Short receipt')
  const result = invoiceMix(before, after)!
  expect(result.changed).toBe(true)
  expect(result.rows.map(r => [r.prior?.minutes, r.later?.minutes])).toEqual([[1,1],[10,10]])
  expect(JSON.stringify(result)).not.toContain('internal-')
  expect(invoiceMix(before, sample('Matched','Matched','Short receipt','Short receipt','Short receipt','Short receipt'))?.changed).toBe(false)
})

it('keeps missing scenarios, partial coverage, repeated effort and unknown judgments visible', () => {
  const before = sample('Matched','Matched','Timed out')
  const after = sample('Matched','Missing evidence')
  before.population = 20
  const [a,b] = before.records
  a.events.push({ ...a.events[0], minutes: 2, credits: null })
  a.correct = null
  b.correct = false
  const result = invoiceMix(before, after)!
  expect(result).toMatchObject({ changed: true, partial: true, synthetic: true })
  expect(result.rows[0].prior).toEqual({ count: 2, minutes: 2, credits: null, incorrect: 1, unknown: 1 })
  expect(result.rows[0].later?.credits).toBe(0)
  expect(result.rows[1].prior).toBeUndefined()
  expect(result.rows[2].later).toBeUndefined()
})

it('keeps unrelated companies, designs and evidence classes apart', () => {
  const a = sample('Matched')
  for (const field of ['company','process','blueprint','source']) {
    expect(invoiceMix(a, { ...a, [field]: 'observed' })).toBeUndefined()
  }
  expect(invoiceMix(a, sample())).toBeUndefined()
})
