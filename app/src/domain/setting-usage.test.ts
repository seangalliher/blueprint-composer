import { it,expect } from 'vitest'
import { settingUsage, setupPlan, setupPriorities } from './setup-plan'
import { packs, type Design } from './company-design'
import { emptyFoundation } from './core-foundation'

const process={name:'Review',id:'one',blueprint:'b',revision:1,owner:'Controller',
  steps:[{id:'review',kind:'approval' as const,label:'Approve'},{id:'check',kind:'rule' as const,label:'Compare'}],
  foundation:[{stepId:'check',step:'Compare',requires:['matching','tolerance'],purpose:'Compare receipts'}]}
const other={...process,id:'two',owner:'Purchasing',foundation:[]}
const link={process:'two',blueprint:'b',revision:1,step:'review',label:'Approve',setting:'procurement' as const,reason:'Confirm approver'}
const bundle={process:'two',template:'Group',file:{schema:'composer.requirements.v1' as const,name:'Controls',version:2,
  rows:[{label:'Approve',kind:'approval' as const,setting:'procurement' as const,reason:'Check company policy'}]}}

it('groups by setting and process ID, even with duplicate names and overlapping prerequisite paths',()=>{
  const report=settingUsage([process,other],[],[bundle])
  const purchasing=report.rows.find(r=>r.key==='procurement')!
  expect(purchasing.uses.map(u=>u.id)).toEqual(['one','two'])
  expect(purchasing.uses[0].paths).toHaveLength(2)
  expect(purchasing.uses[1].reasons).toEqual(['Template suggestion · Approve · Check company policy'])
  expect(report.rows.find(r=>r.key==='tolerance')?.uses).toHaveLength(1)
  expect(report.rows.filter(r=>r.key==='ledger')).toHaveLength(1)
  expect(settingUsage([process],[],[bundle]).shared).toBe(0)
  const linked=settingUsage([process,other],[link],[bundle])
  expect(linked.rows.find(r=>r.key==='procurement')?.uses[1].reasons).toEqual(['Linked · Approve · Confirm approver'])
})

it('prioritizes a shared check once, then advances only when its prerequisites match',()=>{
  const environmentId=crypto.randomUUID()
  const draft:Design={
    ...packs.Acquisition,pack:'Acquisition',environment:'Dynamics 365',owner:'Controller',
    country:'US',currency:'USD',calendar:'Fiscal',ledger:'Standard',
    core:{...emptyFoundation('ABC'),environmentId,mode:'Existing company'},
  }
  const report=settingUsage([process,other,other],[{...link,setting:'structures'}])
  const rank=()=>setupPriorities(report,setupPlan('ABC',draft))
  expect(rank().map(r=>[r.key,r.count])).toEqual([['ledger',2],['entity',1],['country',1],['calendar',1]])
  expect(rank()[0].action).toBe('Collect evidence')
  draft.core!.observation={environmentId,entity:'ABC',date:'2025-01-01',source:'Finance',values:{ledger:'Legacy'}}
  expect(rank()[0].action).toBe('Resolve difference')
  draft.core!.observation.values.ledger='Standard'
  expect(rank()[0]).toMatchObject({key:'dimensions',count:2,action:'Define target'})
  expect(rank().some(r=>r.key==='structures')).toBe(false)
  expect(setupPriorities(report,setupPlan('XYZ',draft))).toEqual([])
  expect(setupPriorities(report,null)).toEqual([])
  expect(setupPriorities(settingUsage([other],[{...link,revision:2}]),setupPlan('ABC',draft))).toEqual([])
})

it('discloses stale and ambiguous requirements without attaching them to an unrelated step',()=>{
  const ambiguous={...other,steps:[...other.steps,{...other.steps[0],id:'second'}]}
  const report=settingUsage([process,ambiguous],[{...link,revision:2},{...link,process:'missing'}],[bundle])
  expect(report.shared).toBe(0)
  expect(report.stale).toBe(2)
  expect(report.unresolved).toEqual(['Review · Approve'])
  expect(report.absent).toEqual(['Review'])
})
