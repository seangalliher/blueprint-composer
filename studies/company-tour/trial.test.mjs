import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { assignment, sequences, decode, report, schema } from './trial-data.mjs'
const fixture = (sequence) => ({
  schema,
  sequence,
  path: 'Keyboard',
  rounds: [0, 1].map((i) => ({
    ...assignment(sequence, i),
    fallback: 'None',
    seconds: i ? 35 : 30,
    handoff: 10,
    scores: [true, true, true, true],
    hint: false,
    interrupted: false,
    stopped: false,
    comfort: 'Comfortable',
    again: 'Yes',
  })),
})
test('four sequences balance both task and view and compute paired medians', () => {
  const sessions = sequences.map(fixture)
  assert.equal(new Set(sessions.map((p) => p.rounds[0].task + p.rounds[0].view)).size, 4)
  const data = report(sessions)
  assert.ok(data.balanced)
  assert.equal(data.bothCorrect, 4)
  assert.equal(data.pairedDelta, 0)
  assert.deepEqual(data.counts, [1, 1, 1, 1])
  assert.deepEqual(
    data.tasks.map((rows) => rows.map((r) => r.rounds)),
    [
      [2, 2],
      [2, 2],
    ],
  )
  assert.deepEqual(
    data.comparison.map((r) => r.seconds),
    [32.5, 32.5],
  )
})
test('distinguishes balanced assignments from selective timing and order effects', () => {
  const sessions = sequences.map(fixture)
  for (const p of sessions) p.rounds[1].seconds = 15
  const all = report(sessions)
  assert.equal(all.timing.balanced, true)
  assert.deepEqual(all.timing.byFirst, [ -15, 15 ])
  assert.equal(all.timing.reversal, true)
  assert.equal(all.pairedDelta, 0)
  sessions[1].rounds[0].scores[1] = false
  const partial = report(sessions)
  assert.ok(partial.balanced)
  assert.equal(partial.timing.balanced, false)
  assert.deepEqual(partial.timing.counts, [1, 0, 1, 1])
  assert.equal(partial.newAuthorityErrors, 1)
  assert.equal(partial.first[1].misses[1], 1)
  assert.equal(partial.first[1].correct, 1)
  assert.equal(partial.first[1].seconds, 30)
})

test('preserves first exposure even if the second round needs assistance', () => {
  const a = fixture('A')
  a.rounds[1].hint = true
  const b = fixture('B')
  b.rounds[0].fallback = 'Preferred 2D'
  const result = report([a, b])
  assert.equal(result.usable, 0)
  assert.deepEqual(result.first.map(r => r.rounds), [1, 0])
  assert.deepEqual(result.assigned.map(r => r.rounds), [2, 2])
  assert.deepEqual(result.timing.byFirst, [null, null])
  assert.equal(result.timing.balanced, false)
  assert.equal(result.timing.reversal, false)
})

test('keeps stops, authority errors and fallbacks visible', () => {
  const sessions = sequences.map(fixture)
  sessions[0].rounds[1].fallback = 'Preferred 2D'
  sessions[1].rounds[0].hint = true
  sessions[2].rounds[1].interrupted = true
  sessions[3].rounds[0].scores[1] = false
  sessions[3].rounds[1].stopped = true
  sessions[3].rounds[1].scores.fill(false)
  const result = report(sessions)
  assert.equal(result.usable, 1)
  assert.equal(result.balanced, false)
  assert.equal(result.comparison[1].misses[1], 1)
  assert.equal(result.comparison[0].stopped, 1)
  assert.equal(result.comparison[0].seconds, null)
  assert.equal(result.access[1][1].fallbacks, 1)
})
test('refuses unexpected fields, duplicates, invalid timing and swapped tasks', () => {
  assert.throws(() => report([fixture('A'), fixture('A')]))
  for (const patch of [
    { name: 'Sample' },
    { seconds: 9 },
    { seconds: Infinity },
    { task: 'East' },
    { scores: [1, 1, 1, 1] },
    { fallback: 'Preferred 2D' },
  ]) {
    const session = fixture('A')
    Object.assign(session.rounds[0], patch)
    assert.throws(() => decode(session))
  }
})
test('paired difference uses correct rounds only and separates new authority errors', () => {
  const good = fixture('A')
  const missed = fixture('B')
  missed.rounds[0].scores[1] = false
  const result = report([good, missed])
  assert.equal(result.pairedDelta, 5)
  assert.equal(result.newAuthorityErrors, 1)
  assert.equal(report([missed]).pairedDelta, null)
})
