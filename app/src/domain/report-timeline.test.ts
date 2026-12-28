import { expect, it } from 'vitest'
import { reportScale, reportTimeline } from './report-timeline'
import type { Report } from './operating-history'

const original: Report = {
  company: 'north',
  process: 'ap',
  name: 'Legacy review',
  target: 'East',
  previous: 0,
  version: 1,
  blueprint: 'original',
  revision: 1,
  start: '2024-02-01',
  end: '2024-03-31',
  recorded: '2024-04-05T15:00:00.000Z',
  owner: 'Finance',
  reviewer: 'Manager',
  reference: 'Register',
  control: 'Two signatures',
  confirmed: true,
  fingerprint: 'a'.repeat(64),
}
const corrected = {
  ...original,
  previous: 1,
  recorded: '2024-05-01T00:00:00.000Z',
  start: '2024-02-29',
  end: '2024-02-29',
  name: 'Invoice review',
  target: 'EAST',
  control: 'One signature',
  version: 2,
  blueprint: 'replacement',
}
const rows = [corrected, { ...original, company: 'south', start: '2020-01-01' }, original]
const replay = (day: string, cutoff = '2024-05-01', prior = '') =>
  reportTimeline('north', rows, day, cutoff, prior)

it('reconstructs effective dates with only evidence known at the selected UTC cutoff', () => {
  expect(replay('2024-02-29', '2024-04-04')).toMatchObject({ history: [], entries: [], boundaries: [] })
  const earlier = replay('2024-02-29', '2024-04-30')
  expect(earlier.entries[0].after).toEqual(original)
  expect(earlier.boundaries).toEqual(['2024-02-01', '2024-04-01'])
  const current = replay('2024-02-29', undefined, '2024-02-28')
  expect(current.entries).toMatchObject([
    {
      before: original,
      after: corrected,
      change: 'Process name, Process version, Blueprint, Control changed',
    },
  ])
  expect(current.previous).toBe('2024-02-01')
  expect(current.next).toBe('2024-03-01')
  expect(current.history).toEqual([original, corrected])
  expect(replay('2024-03-01').entries[0].after).toEqual(original)
  expect(replay('2024-04-01', undefined, '2024-03-31').entries[0].change).toBe('Coverage unknown')
})

it('scrubs UTC days through leap day, gaps and the first unconfirmed day using only visible reports', () => {
  expect(reportScale(replay('2024-02-29', '2024-04-04').history)).toBeUndefined()
  const scale = reportScale(replay('2024-02-29').history)!
  expect(scale.first).toBe('2024-02-01')
  expect(scale.dateAt(28)).toBe('2024-02-29')
  expect(scale.dateAt(scale.last)).toBe('2024-04-01')
  expect(scale.bands).toEqual([{ start: 0, end: 59 }])
  const next = { ...original, start: '2024-04-03', end: '2024-04-03' }
  expect(reportScale([original, next])!.bands).toEqual([{ start: 0, end: 59 }, { start: 62, end: 62 }])
  expect(reportScale([original, { ...next, start: '2024-04-01' }])!.bands).toEqual([{ start: 0, end: 62 }])
  const limit = reportScale([{ ...original, end: '9999-12-31' }])!
  expect(limit.dateAt(limit.last)).toBe('9999-12-31')
})

it('preserves distinct processes and sites, resolving timestamp ties by journal sequence', () => {
  const other = { ...corrected, previous: 2, process: 'other' }
  const west = { ...corrected, previous: 3, target: 'West' }
  const last = { ...corrected, previous: 4, owner: 'Operations' }
  const actual = reportTimeline(
    'north',
    [last, west, other, ...rows],
    '2024-02-29',
    '2024-06-01',
    '2024-02-01',
  )
  expect(actual.entries.map((e) => e.after)).toEqual([last, other, west])
  expect(actual.entries[2].change).toBe('Coverage begins')
  expect(actual.history).toHaveLength(5)
})
