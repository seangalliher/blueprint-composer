import {expect,it} from 'vitest'
import {compareCaseRun} from './case-run.js'

it('compares exact run IDs and absolute instants without returning the ID or inferring outcomes',()=>{
  const start='2026-01-01T01:00:00.000Z'
  const end='2026-01-01T02:00:00.000Z'
  const item={runId:'Secret',startedAt:start,completedAt:end,status:'succeeded' as const,durationSeconds:3600}
  const report={runs:[item],checkedAt:end}
  expect(compareCaseRun(report,item.runId,[start,end,'2026-01-01T03:30:00+02:00','2026-01-01T02:00:01Z'])).toEqual({
    checkedAt:end,status:'succeeded',window:{start,end,within:3,total:4}
  })
  expect(compareCaseRun(report,'secret',[]).status).toBeNull()
  expect(compareCaseRun({...report,runs:[item,item]},item.runId,[]).status).toBeNull()
  for(const completedAt of ['invalid','2026-01-01T02:00:00','2026-01-01T00:00:01Z'])
    expect(compareCaseRun({...report,runs:[{...item,completedAt}]},item.runId,[start]).window).toBeNull()
})
