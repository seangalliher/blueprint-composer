import {expect,it} from 'vitest'
import {approvalQueue,reviewPeriod,reviewWeeks,replayApprovals,sampleFollowUp} from './summit-operations'

it('weights the four weeks by closed cases and keeps open approvals separate',()=>{
  expect(reviewPeriod()).toEqual({cases:228,onTime:198,approval:21,receipt:9,percent:87,missed:true})
  expect(reviewWeeks.map((_,i)=>reviewPeriod(i).percent)).toEqual([93,88,86,81])
  expect(new Set(approvalQueue.map(([id])=>id)).size).toBe(7)
  expect(()=>reviewPeriod(4)).toThrow(RangeError)
})

it('replays only closed reviews and leaves the original goal, holds and late receipts intact',()=>{
  const baseline=reviewPeriod()
  expect(replayApprovals(4)).toEqual({cases:228,onTime:217,approval:2,receipt:9,reviews:31,minutes:93,percent:95,missed:false})
  expect(replayApprovals(8)).toMatchObject({onTime:213,approval:6,receipt:9,reviews:31,missed:true})
  expect(replayApprovals(12)).toMatchObject({onTime:198,approval:21,receipt:9,reviews:21,missed:true})
  expect(reviewPeriod()).toEqual(baseline)
  expect(approvalQueue[0][2]).toBe(27)
})

it('shows a distinct illustrative period after rollout and can still miss the goal',()=>{
  expect(sampleFollowUp(4)).toMatchObject({cases:240,onTime:229,percent:95,missed:false})
  expect(sampleFollowUp(8).missed).toBe(true)
  expect(sampleFollowUp(12).missed).toBe(true)
})
