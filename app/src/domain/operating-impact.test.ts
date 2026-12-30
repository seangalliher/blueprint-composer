import {expect,it} from 'vitest'
import {goalReading,validMeasure,covers,impactResult,measurement} from './operating-impact'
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
  const early=measurement.parse({...data,after:{...data.after,through:'2025-03-18'}})
  expect(impactResult(early)).toEqual({result:null,gaps:['Follow-up source ends 2 days before the period closes']})
  for(const through of ['2025-03-20','2025-03-31']){
    expect(impactResult(measurement.parse({...data,after:{...data.after,through}}))).toEqual(impactResult(data))
  }
  expect(measurement.safeParse({...data,after:{...data.after,through:'2025-04-01'}}).success).toBe(false)
  const flagged=measurement.parse({...data,comparable:false,issues:['mix','definition']})
  expect(impactResult(flagged)).toEqual({result:null,gaps:['Case mix or complexity changed','The measure or population changed']})
  expect(measurement.safeParse({...flagged,comparable:true}).success).toBe(false)
  for(const issues of [[],['mix','mix'],['other']])expect(measurement.safeParse({...flagged,issues}).success).toBe(false)
  const target={company:'North',revision:1,result:'time',owner:'Controller',period:'March',metric:'Case time',
    objective:'Reduce effort',strategy:'Service',baseline:20,target:15,capabilities:['AP']}
  const goal={company:target.company,revision:1,result:target.result,measure:'minutes' as const}
  const scoped={...data,baseline:{...data.baseline,goal},scopeConfirmed:true}
  expect(goalReading({...scoped,after:early.after},target)).toBeUndefined()
  expect(goalReading(scoped,target)).toMatchObject({actual:14,gap:-1,breach:true})
  for(const patch of [{revision:2},{company:'West'},{result:'different'},{target:25}]){
    expect(goalReading(scoped,{...target,...patch})).toBeUndefined()
  }
  expect(goalReading({...scoped,scopeConfirmed:false},target)).toBeUndefined()
  expect(goalReading({...scoped,comparable:false},target)).toBeUndefined()
  expect(goalReading({...scoped,after:{...scoped.after,minutes:null}},target)).toBeUndefined()
  expect(goalReading({...scoped,baseline:{...scoped.baseline,goal:{...goal,measure:'context'}}},target)).toBeUndefined()
  expect(goalReading({...scoped,baseline:{...scoped.baseline,goal:{...goal,measure:'reopened'}}},
    {...target,metric:'Reopenings',baseline:8,target:3})).toMatchObject({actual:5,gap:2,unit:'percentage points'})
  expect(validMeasure({...target,baseline:105},'reopened')).toBe(false)
  for(const change of [{eligible:null},{minutes:null},{reopened:null},{cases:500},{reopened:1001}]){
    expect(impactResult({...data,after:{...data.after,...change}}).result).toBeNull()
  }
})
