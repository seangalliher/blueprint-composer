import { it,expect } from 'vitest'
import { assess } from './company-design'
import { invoiceCollection } from './collections'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import { platformDependencies } from './implementation-progress'

const env=crypto.randomUUID()
function company() {
  const blueprint=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
  const process=initialProcessCatalog([blueprint])[0]
  const company={id:crypto.randomUUID(),name:'Regional',entity:'',version:1}
  const adoption={processId:process.id,companyId:company.id,blueprintId:blueprint.id,sourceId:process.id,
    sourceVersion:process.version,baseId:blueprint.id,baseVersion:blueprint.version,reviewer:'Lead',today:'',changes:''}
  const collection=invoiceCollection()
  process.workflows=[{
    name:'Supplier brief',url:'https://copilotstudio.microsoft.com/environments/'+env+'/flows/'+crypto.randomUUID(),
    lifecycle:'published',verification:'user-linked',linkedAt:new Date().toISOString(),blueprintVersion:blueprint.version,
    context:{stepId:'invoice-explain',cowork:'Draft discrepancy',agent:'Assistant',skill:'Find receipts',startDetail:'private'},
  }]
  const other={...process,id:'other',name:'Other company'}
  const current=()=>assess(company.id,{pack:'Acquisition',environment:'Independent'},{
    companies:[company],adoptions:[adoption,{...adoption,processId:other.id,companyId:crypto.randomUUID()}],
  },[process,other],[blueprint],{[blueprint.id]:{restricted:false,credits:[],hash:'',collection}})
  return {process,current,collection,blueprint,entity:company}
}

it('tracks an upstream agent separately from the agent and app used by a workflow',()=>{
  const {current,process}=company()
  process.workflows[0].context={trigger:'agent',caller:'Buyer assistant',agent:'Analyst',app:'Review desk'}
  expect(platformDependencies(current().processes[0]).tasks[0]).toMatchObject({
    trigger:'agent',caller:'Buyer assistant',agent:'Analyst',app:'Review desk'})
})

it('compares an adopted trigger without copying the event rule to progress',()=>{
  const {blueprint,entity,current}=company()
  blueprint.nodes.find(n=>n.kind==='trigger')!.startPlan={kind:'finance',scope:'One legal entity',company:'NORTH',
    caseKey:'Invoice ID',category:'AP',event:'Example',filter:'Private eligibility rule'}
  entity.entity='SOUTH'
  expect(current().processes[0].start?.status).toBe('different')
  expect(JSON.stringify(current())).not.toContain('Private eligibility rule')
  entity.entity='North'
  expect(current().processes[0].start?.status).toBe('matches')
})

it('ties all collection designs and local tasks to their business steps without surfacing prompts or other companies',()=>{
  const {current,collection}=company()
  const result=current()
  expect(result.processes).toHaveLength(1)
  const design=result.processes[0]
  const planned=platformDependencies(design)
  expect(planned.assets.map(a=>a.type)).toEqual(['Workflow','App','Agent','Skill','Business skill'])
  expect(planned.assets.every(a=>!!a.label)).toBe(true)
  expect(planned.assets[0].requires).toEqual([collection.assets.app.name,collection.assets.agent.name])
  expect(planned.agents.some(a=>a.id==='invoice-explain')).toBe(true)
  expect(planned.tasks[0]).toMatchObject({cowork:'Draft discrepancy',step:planned.assets[2].label})
  expect(JSON.stringify(design)).not.toContain(collection.assets.agent.instructions)
  expect(JSON.stringify(design)).not.toContain('private')
  expect(platformDependencies(design,env.toUpperCase()).tasks).toHaveLength(1)
  expect(platformDependencies(design,crypto.randomUUID())).toMatchObject({tasks:[],excluded:1})
})

it('excludes stale descriptions and flags an invalid collection without losing the company plan',()=>{
  const {current,process,collection}=company()
  collection.assets.app.reviewStep='removed'
  process.workflows[0].context!.stepId='missing'
  expect(platformDependencies(current().processes[0])).toMatchObject({invalid:true,assets:[],tasks:[],excluded:1})
  process.workflows[0].context={trigger:'finance',startDetail:'Owner-only filter'}
  expect(platformDependencies(current().processes[0]).tasks[0]).toMatchObject({trigger:'finance',environment:env})
  expect(JSON.stringify(current())).not.toContain('Owner-only filter')
  expect(platformDependencies(current().processes[0]).tasks[0].step).toBe('Whole process')
  process.workflows[0].blueprintVersion++
  expect(platformDependencies(current().processes[0])).toMatchObject({tasks:[],excluded:1})
})
