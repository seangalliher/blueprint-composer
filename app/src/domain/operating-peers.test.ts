import {expect,it} from 'vitest'
import {aligned,comparison,peer} from './operating-peers'
import type {SavedImpact} from './operating-impact'
import type {Report} from './operating-history'

const report={company:'North',target:'West',process:'invoice',name:'Exceptions',previous:0,
  start:'2025-03-01',end:'2025-03-31'} as Report
const before={cases:1000,eligible:1000,minutes:20000,reopened:20,source:'Ledger'}
const row={previous:0,decision:'Keep',process:'invoice',comparable:true,beforeReport:report,afterReport:report,
  selection:{compare:'2025-03-02',date:'2025-03-15',before:0,after:0},
  baseline:{before,population:'All cases',days:2,minimumCases:100,minimumMinutes:1,ceilingPercent:3,targetMinutes:15},
  after:{...before,reopened:50,minutes:14000}} as SavedImpact
const main=peer(row,'North',[row],[report])!
const other={...report,company:'South'}
const ref=peer({...row,beforeReport:other,afterReport:other,after:{...before,minutes:17000}},'South',[],[other])!

it('compares the difference of changes and keeps the reference outside the totals',()=>{
  expect(comparison([main],ref)).toMatchObject({offset:{minutes:-3,points:3},overall:{after:{cases:1000}}})
  expect(comparison([main,ref],ref).gap).toBeTruthy()
  expect(comparison([main,{...main,target:'WEST'}]).gap).toBeTruthy()
  expect(comparison([main],{...ref,stable:false}).gap).toBeTruthy()
  expect(comparison([main,{...ref,result:null}]).gap).toBeTruthy()
})
it('weights by cases, preserving the smaller company regression',()=>{
  const small={...before,cases:100,eligible:100,minutes:2000,reopened:2}
  const local=peer({...row,beforeReport:other,afterReport:other,baseline:{...row.baseline,before:small},
    after:{...small,minutes:2500,reopened:5}},'South',[],[other])!
  const group=comparison([main,local])
  expect(group.overall?.after.mean).toBe(15)
  expect(group.companies?.[1]).toMatchObject({name:'South',change:5,points:3})
  expect(local.result?.breach).toBe(true)
})
it('excludes corrections, misaligned windows and different populations and checks intervening controls',()=>{
  expect(aligned(row,{...row,selection:{...row.selection,date:'2025-03-16'}})).toBe(false)
  expect(aligned(row,{...row,baseline:{...row.baseline,population:'Only completed'}})).toBe(false)
  expect(peer(row,'North',[{...row,previous:1}],[])).toBeUndefined()
  const change={...report,previous:1,start:'2025-03-03',end:'2025-03-12'}
  expect(peer(row,'North',[],[change])?.stable).toBe(false)
  expect(peer(row,'North',[],[{...change,end:'2025-03-14'}])).toBeUndefined()
  expect(peer({...row,plan:{id:'id',adopted:'2025-03-05'}},'North',[],[])?.stable).toBe(false)
})
