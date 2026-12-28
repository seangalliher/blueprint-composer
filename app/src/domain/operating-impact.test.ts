import {expect,it} from 'vitest'
import {covers,impactResult,measurement} from './operating-impact'
import type {Report} from './operating-history'

it('checks the entire window for interruptions from a newer report at the same site',()=>{
  const report={company:'North',process:'review',target:'West',previous:0,start:'2025-03-01',end:'2025-03-31'} as Report
  const later={...report,previous:1,target:'WEST',start:'2025-03-10',end:'2025-03-12'}
  expect(covers(report,'2025-03-15',7,[report,later])).toBe(false)
  expect(covers(report,'2025-03-15',3,[report,later])).toBe(true)
  expect(covers(report,'2025-03-15',16,[report])).toBe(false)
  expect(covers(report,'2025-03-15',7,[report,{...later,company:'South'}])).toBe(true)
})
it('derives the mixed outcome and suppresses incomplete and confounded comparisons',()=>{
  const before={source:'Register',cases:1000,eligible:1000,reopened:20,minutes:20000}
  const data=measurement.parse({selection:{compare:'2025-03-05',date:'2025-03-20',cutoff:'2025-03-31',before:0,after:1},
    process:'invoice',previous:0,baseline:{before,days:4,population:'All',minimumCases:100,
      minimumMinutes:1,targetMinutes:15,ceilingPercent:3},after:{...before,reopened:50,minutes:14000},comparable:true})
  expect(impactResult(data).result).toMatchObject({status:'Mixed',breach:true,percentagePoints:3,grossCapacityHours:100})
  expect(impactResult({...data,comparable:false}).result).toBeNull()
  for(const change of [{eligible:null},{minutes:null},{reopened:null},{cases:500},{reopened:1001}]){
    expect(impactResult({...data,after:{...data.after,...change}}).result).toBeNull()
  }
})
