import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { compare } from './impact-review.mjs'
const header =
  'Sequence,Round,Task,Assigned,Finished,Fallback,Seconds,Companies,Goal,Control,Monthly increase\r\n'
const a = header + 'A,1,Agent,Flat,Flat,false,15,1,1,1,1\r\nA,2,App,Layered,Layered,false,12,1,1,1,1'
const b = header + 'B,1,Agent,Layered,Layered,false,5,1,1,0,1\r\nB,2,App,Flat,Flat,false,7,1,1,1,1'
const c = header + 'C,1,App,Flat,Flat,false,8.1,1,1,1,1\r\nC,2,Agent,Layered,Layered,false,10,1,1,1,1'
const d = header + 'D,1,App,Layered,Layered,false,3,1,1,1,1\r\nD,2,Agent,Flat,Flat,false,8,1,1,1,1'
test('CLI emits only aggregate results and refuses a mixed batch without leaking paths or answers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'impact-comparison-'))
  const first = join(dir, 'private-example.csv'),
    second = join(dir, 'second.csv')
  const run = () =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./impact-review.mjs', import.meta.url)), first, second],
      { encoding: 'utf8' },
    )
  try {
    await writeFile(first, a)
    await writeFile(second, b)
    const success = run()
    assert.equal(success.status, 0)
    assert.deepEqual(JSON.parse(success.stdout), compare([a, b]))
    await writeFile(second, 'private-response')
    const rejected = run()
    assert.equal(rejected.status, 1)
    assert.equal(rejected.stdout, '')
    assert.match(rejected.stderr, /number 2/)
    assert.doesNotMatch(rejected.stderr, /private|second.csv|impact-comparison/)
  } finally {
    await unlink(first)
    await unlink(second)
    await rmdir(dir)
  }
})

test('separates control errors and excludes incorrect times', () => {
  const report = compare([a, b, c, d])
  assert.equal(report.balanced, true)
  const [, agent, app] = report.completedByTask
  assert.equal(agent.missed.control, 1)
  assert.equal(agent.allCorrect, 1)
  assert.equal(agent.medianCorrectSeconds, 10)
  assert.equal(app.medianCorrectSeconds, 7.55)
})
test('switches stay visible without counting either round in paired results', () => {
  const report = compare([a, b, c, d.replace('Layered,Layered,false', 'Layered,Flat,true')])
  assert.equal(report.balanced, false)
  assert.equal(report.completedPairs, 3)
  assert.equal(report.completedByTask[0].rounds, 1)
  assert.equal(report.completedByTask[3].rounds, 1)
  assert.equal(report.allByAssignment[0].rounds, 2)
  assert.equal(report.switchedToFlat[1].rounds, 1)
  assert.equal(report.completedByTask[1].medianCorrectSeconds, 10)
  assert.equal(compare([b]).completedByTask[1].medianCorrectSeconds, null)
})
test('rejects duplicate, incomplete, altered or inconsistent records', () => {
  assert.throws(() => compare([]))
  assert.throws(() => compare([a, a.replaceAll('\r', '')]))
  for (const invalid of [
    a.split('\r\n').slice(0, 2).join('\n'),
    a + ',note',
    a.replace('A,2', 'B,2'),
    a.replace('15', '-4'),
    a.replace('Flat,false', 'Flat,true'),
    a.replace('Agent', 'App'),
    a.replace('Flat,Flat', 'Flat,Layered'),
    a.replace('Companies', 'Name'),
  ])
    assert.throws(() => compare([b, invalid]))
})
