import {it,expect} from 'vitest'
import {defaults,inputs,plantPlan,preparePlant,readPlant} from './manufacturing-design'
import type {CompanyView} from './company-design'

const company={id:crypto.randomUUID(),entity:'TEST',name:'Example'}
const core={entity:'TEST',environmentId:crypto.randomUUID(),mode:'New company',
  dimensions:'Department',structures:'Local',companyLedger:'Ledger'}
const view={current:{company},history:[{company:company.id,version:4,draft:{
  environment:'Dynamics 365',calendar:'Fiscal',country:'US',currency:'USD',ledger:'Main',core,
}}]} as unknown as CompanyView
const mapping=Object.fromEntries(Object.keys(inputs).map(key=>[key,'Private '+key]))

it('shows missing Finance, calendar and site dependencies up to the trial',()=>{
  const plan=plantPlan(view,company.id,mapping,defaults)
  expect(plan.ready).toBe(true)
  for(const row of plan.rows)expect(row.blocked).toEqual([])
  for(const key of Object.keys(mapping)){
    expect(plantPlan(view,company.id,{...mapping,[key]:' '},defaults).ready).toBe(false)
  }
  const incomplete=structuredClone(view)
  incomplete.history[0].draft.core!.structures=''
  const report=plantPlan(incomplete,company.id,{...mapping,calendar:''},defaults)
  expect(report.rows[0].missing).toContain('Account structures')
  expect(report.rows.find(r=>r.key==='resource')?.blocked).toEqual([7])
  expect(report.rows.at(-1)?.blocked).toEqual([9,10])
  expect(()=>plantPlan(view,'other',mapping,defaults)).toThrow()
})
it('branches only declared policies and anonymous history, never site details or transaction data',()=>{
  const text=preparePlant(defaults)
  const first=readPlant(text)
  expect(first.policy).toEqual(defaults)
  const next=readPlant(preparePlant({...defaults,shifts:'One weekday shift'},first))
  expect(next.lineage.slice(0,-1)).toEqual(first.lineage)
  expect(next.policy.shifts).toBe('One weekday shift')
  expect(Object.keys(next).sort()).toEqual(['format','lineage','policy','steps'])
  for(const edit of [{format:'v2'},{steps:first.steps.slice(1)},{steps:first.steps.toReversed()},
    {steps:first.steps.map(s=>({...s,requires:[s.key]}))},{lineage:[...first.lineage,...first.lineage]},
    {policy:{...defaults,posting:'Private posting account'}}, {approval:true},{environment:core.environmentId},
    {bindings:mapping},{orders:[]},{products:[]},{formula:'Private'},{transaction:'X'}])
    expect(()=>readPlant(JSON.stringify({...first,...edit}))).toThrow()
  expect(()=>readPlant(text.replace('{','{"policy":{},'))).toThrow()
  expect(()=>readPlant(' '.repeat(8192)+text)).toThrow()
})
