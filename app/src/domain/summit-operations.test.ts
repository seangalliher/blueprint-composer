import {expect,it} from 'vitest'
import {approvalQueue,reviewPeriod,reviewWeeks} from './summit-operations'

it('weights the four weeks by closed cases and keeps open approvals separate',()=>{
  expect(reviewPeriod()).toEqual({cases:228,onTime:198,approval:21,receipt:9,percent:87,missed:true})
  expect(reviewWeeks.map((_,i)=>reviewPeriod(i).percent)).toEqual([93,88,86,81])
  expect(new Set(approvalQueue.map(([id])=>id)).size).toBe(7)
  expect(()=>reviewPeriod(4)).toThrow(RangeError)
})
