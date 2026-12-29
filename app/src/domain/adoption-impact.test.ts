import { expect,it } from 'vitest'
import { invoiceCollection } from './collections'
import { getSeedBlueprints } from './seeds'
import { adoptionImpact } from './adoption-impact'
import type { Requirement } from './company-design'

const b={...getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!,version:1}
const process={id:'north',workflows:[]}
const c=invoiceCollection()
const step=b.nodes.find(n=>n.id===c.assets.skill.ruleStep)!
const setting:Requirement={process:process.id,blueprint:b.id,revision:1,step:step.id,label:step.label,setting:'matching',reason:'Check receipts'}

it('projects a shared evidence edit through a local branch and every linked step',()=>{
  const adopted=structuredClone({...b,id:'source',version:4,edges:[]})
  const latest=structuredClone(adopted)
  latest.version++
  const rule=latest.nodes.find(n=>n.id===step.id)!
  const source=latest.sources.find(s=>rule.evidenceIds.includes(s.id))!
  source.text='Private replacement evidence'
  const local=structuredClone(b)
  local.version=2
  const downstream=local.nodes.find(n=>!n.evidenceIds.includes(source.id))!
  local.edges=[{...b.edges[0],from:step.id,to:downstream.id}]
  const shared=adoptionImpact(b,local,process,[{...setting,step:downstream.id,label:downstream.label,revision:2}],c,
    undefined,{adopted,latest})
  const linked=latest.nodes.filter(n=>n.evidenceIds.includes(source.id))
  expect(linked.length).toBeGreaterThan(1)
  expect(shared?.stepsToReview).toEqual(linked.map(n=>({id:n.id,label:n.label,local:true})))
  expect(shared?.settings[0].reason).toBe('Downstream of a change')
  expect(JSON.stringify(shared)).not.toContain(source.text)
  expect(adoptionImpact(b,b,process,[],c,undefined,{adopted,latest:adopted})).toBeUndefined()
  expect(adoptionImpact(b,b,process,[],c,undefined,{adopted,latest:{...latest,id:'elsewhere'}})).toBeUndefined()
})

it('keeps company settings and linked workflow revisions separate and omits URLs',()=>{
  const local={...b,version:2}
  const report=adoptionImpact(b,local,{...process,workflows:[{name:'North review',url:'private',blueprintVersion:1,linkedAt:'',lifecycle:'draft',verification:'user-linked'}]},
    [setting,{...setting,process:'other',setting:'ledger'}])
  expect(report?.settings).toEqual([expect.objectContaining({reason:'Recheck the link to this revision'})])
  expect(report?.workflows).toEqual([{name:'North review',revision:1,reason:'Review version mismatch'}])
  expect(report?.collection).toBeUndefined()
  expect(adoptionImpact(local,local,process,[])).toBeUndefined()
  expect(adoptionImpact(b,{...local,id:'other'},process,[])).toBeUndefined()
})

it('follows removed paths and reports unexpected sample results independently',()=>{
  const copy=structuredClone(c)
  copy.cases[0].expected='match'
  const local={...b,version:2,edges:b.edges.filter(e=>e.from!==step.id)}
  const report=adoptionImpact(b,local,process,[],copy)
  expect(report?.changed).toBe(1)
  expect(report?.collection?.components.find(row=>row.name===c.assets.app.name)?.reason).toBe('Downstream of a change')
  expect(report?.collection?.cases[0]).toMatchObject({expected:'match',actual:'investigate'})
})

it('traces reverse skill dependencies even outside the downstream path and flags broken bindings',()=>{
  const source={...b,edges:[]}
  const local=structuredClone(source)
  local.nodes.find(n=>n.id===step.id)!.description='New rule'
  local.version=2
  const rows=adoptionImpact(source,local,process,[],c)?.collection?.components
  const proposal=adoptionImpact(source,source,process,[],c,undefined,{adopted:source,latest:local})
  expect(proposal?.collection?.components.find(row=>row.name===c.assets.agent.name)?.reason).toBe('Uses '+c.assets.skill.name)
  expect(rows?.find(row=>row.name===c.assets.agent.name)?.reason).toBe('Uses '+c.assets.skill.name)
  expect(rows?.find(row=>row.name===c.assets.workflow.name)?.reason).toBe('Uses '+c.assets.agent.name)
  local.nodes=local.nodes.filter(n=>n.id!==step.id)
  expect(adoptionImpact(source,local,process,[],c)?.collection?.valid).toBe(false)
})
