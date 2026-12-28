import { it, expect } from 'vitest'
import { compareCalendar, initialShift, exportShift, readShift } from './production-calendar'

it('compares both sites by intervals and does not infer hours from an inaccessible calendar', () => {
  const run = (trial: Parameters<typeof compareCalendar>[1]) => compareCalendar(initialShift, trial, 0)
  const baseline = run('repeat')
  expect(run('short').rows.map((r) => r.shortage)).toEqual([90, 90])
  expect(run('moved').rows.every((r) => r.finding === 'Unapproved change' && r.capacity === 480)).toBe(true)
  expect(run('partial').covered).toBe(1)
  expect(run('partial').rows[1]).toMatchObject({
    observed: null,
    capacity: null,
    shortage: null,
    finding: 'Unknown · no access',
  })
  expect(run('denied').covered).toBe(0)
  expect(run('missing').rows[0]).toMatchObject({ finding: 'Missing shared prerequisite', shortage: null })
  expect(run('repeat')).toEqual(baseline)
  expect(baseline.rows.every((r) => r.finding === 'Matches design')).toBe(true)
})
it('limits the simulated exception to one site, date and pattern', () => {
  const [west, north] = [1, 0].map((site) => compareCalendar(initialShift, 'override', site))
  expect(west.rows[1].finding).toBe('Approved site exception')
  expect(west.rows[0]).toEqual(compareCalendar(initialShift, 'repeat', 0).rows[0])
  expect(north.rows[0].pattern).toBe('late')
  expect(compareCalendar(initialShift, 'expired', 0).rows[0].finding).toBe('Expired exception')
  expect(() => compareCalendar(initialShift, 'repeat', 2)).toThrow()
})
it('keeps files independent of company bindings, evidence and approvals', () => {
  const text = exportShift(initialShift)
  expect(readShift(text)).toEqual(initialShift)
  for (const patch of [
    { site: 'West' },
    { approval: true },
    { pattern: 'unknown' },
    { required: 0 },
    { required: 1.2 },
    { format: 'v2' },
  ]) {
    expect(() => readShift(JSON.stringify({ ...initialShift, ...patch }))).toThrow()
  }
  expect(() => readShift(text.replace('{', '{"required":1,'))).toThrow()
})
