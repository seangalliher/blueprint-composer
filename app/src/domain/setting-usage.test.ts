import { it,expect } from 'vitest'
import { financeImpact, settingGraph, validateChecklist, settingUsage, setupPlan, setupPriorities } from './setup-plan'
import { packs, type Design } from './company-design'
import { emptyFoundation } from './core-foundation'

const process={name:'Review',id:'one',blueprint:'b',revision:1,owner:'Controller',
  steps:[{id:'review',kind:'approval' as const,label:'Approve'},{id:'check',kind:'rule' as const,label:'Compare'}],
  foundation:[{stepId:'check',step:'Compare',requires:['matching','tolerance'],purpose:'Compare receipts'}]}
const other={...process,id:'two',owner:'Purchasing',foundation:[]}
const link={process:'two',blueprint:'b',revision:1,step:'review',label:'Approve',setting:'procurement' as const,reason:'Confirm approver'}
const bundle={process:'two',template:'Group',file:{schema:'composer.requirements.v1' as const,name:'Controls',version:2,
  rows:[{label:'Approve',kind:'approval' as const,setting:'procurement' as const,reason:'Check company policy'}]}}

it('rejects broken foundation checklists before planning',()=>{
  const rows=settingGraph()
  expect(validateChecklist(rows)).toBe(true)
  expect(validateChecklist(rows.slice(0,-1))).toBe(false)
  expect(validateChecklist([...rows,rows[0]])).toBe(false)
  expect(validateChecklist([...rows].reverse())).toBe(false)
  expect(validateChecklist([{...rows[0],requires:['tolerance']},...rows.slice(1)])).toBe(false)
  expect(validateChecklist([...rows.slice(0,-1),{...rows.at(-1)!,requires:['matching','matching']}])).toBe(false)
})

it('previews downstream controls, missing prerequisites and stale links without editing the proposal',()=>{
  const draft:Design={
    ...packs.Acquisition,pack:'Acquisition',environment:'Dynamics 365',owner:'Controller',
    country:'US',currency:'USD',calendar:'New fiscal',ledger:'',
    core:{...emptyFoundation('ABC'),environmentId:crypto.randomUUID(),mode:'Existing company'},
    requirements:[{...link,setting:'tolerance'}],
  }
  const before=structuredClone(draft)
  const report=financeImpact(['calendar','currency'],'ABC',draft,[process,other],{duplicate:false})
  expect(report.count).toBe(2)
  expect(report.rows.find(r=>r.key==='calendar')?.uses[1]).toMatchObject({
    owner:'Purchasing',paths:[{path:['Fiscal calendar','Company ledger','Payables controls',
      'Invoice matching policy','Invoice tolerance policy'],via:['Linked · Approve · Confirm approver']}],
  })
  expect(report.missing).toContain('Chart of accounts')
  expect(report.first.map(s=>s.key)).toContain('ledger')
  expect(report.stale).toEqual([])
  expect(draft).toEqual(before)
  const old=financeImpact(['calendar'],'XYZ',draft,[process],{duplicate:false})
  expect(old.stale).toEqual(draft.requirements)
  expect(old.first).toEqual([])
  expect(old.blocked).toBe(true)
  expect(financeImpact(['calendar'],'ABC',{...draft,requirements:[link]},[other],{duplicate:false}).count).toBe(0)
})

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
