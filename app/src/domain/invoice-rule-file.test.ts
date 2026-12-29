import { expect, it } from 'vitest'
import { readRule, reviewedRule } from './invoice-rule-file'
import type { CompanyChange } from './company-change'

const plan:CompanyChange={
  id:'west',name:'Private plan',version:3,fingerprint:'local',updated:'today',reviewedBy:'Finance lead',
  baseline:{effective:undefined,structureVersion:undefined,designVersion:1,source:'west',version:1,name:'Local',fields:[{key:'tolerance',label:'Private',value:'3%'}],processes:[]},
  edits:[{key:'tolerance',value:'2.00 %'},{key:'policy',value:'Internal policy'}],copies:[],
}
const exportRule=(saved:CompanyChange)=>reviewedRule(plan,{fingerprint:'local',plans:[saved]})
it('derives all sample prices only from the selected rule',()=>{
  const file=exportRule(plan)!
  expect(file.limit).toBe('2%')
  expect(file.cases.find(c=>c.line.invoice==='101.50')?.expected).toBe('AP - routine review')
  expect(file).toEqual(exportRule({...plan,baseline:{...plan.baseline,fields:[]},edits:[{key:'tolerance',value:'2%'}]}))
  expect(JSON.stringify(file)).not.toMatch(/west|Finance lead|local|Private|Internal|103\.0/)
  for(const value of ['0%','1%','2%','1.25%','100%']){
    const rule=exportRule({...plan,edits:[{key:'tolerance',value}]})
    expect(readRule(JSON.stringify(rule,null,2))).toEqual(rule)
  }
})
it('requires the same reviewed plan and a single supported percentage',()=>{
  for(const change of [{reviewedBy:''},{fingerprint:'old'},{id:'other'},{version:4},{edits:[]},
    {edits:[...plan.edits,...plan.edits]},{edits:[{key:'tolerance',value:'101%'}]}])
    expect(exportRule({...plan,...change})).toBeUndefined()
})
it('rejects altered controls, routing, extra authority and unknown formats',()=>{
  const rule=exportRule(plan)!
  for(const patch of [{format:'next'},{company:'west'},{reviewedBy:'Owner'},{lineLimitUsd:200},
    {limit:'1%'},{cases:[]},{cases:rule.cases.map(c=>({...c,expected:'Approve'}))}])
    expect(()=>readRule(JSON.stringify({...rule,...patch}))).toThrow()
  expect(()=>readRule(JSON.stringify(rule).padEnd(16385))).toThrow()
})
