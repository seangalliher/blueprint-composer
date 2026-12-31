import {readFileSync} from 'node:fs'
import {expect,it} from 'vitest'
import {modelInputs,type CompanyManifest} from './company-manifest.js'
import {explainAgent} from './agent-explanation.js'

const read=(name:string)=>readFileSync('../samples/company-models/'+name+'.json','utf8')
const text=read('summit-pumps'),scenario=read('summit-scenario')
const inputs=modelInputs(read('invoice-collection-r2'))
const model=()=>JSON.parse(text) as CompanyManifest

it('traces the actual agent node through routing to human review without granting authority',async()=>{
  const report=await explainAgent(text,inputs,'AG-104')
  expect(report.identity).toMatchObject({object:'discrepancy-analyst',revision:1,source:'summit-pumps'})
  expect(report.records.map(r=>r.path)).toEqual([['discrepancy-analyst','matching','evidence','records']])
  expect(report.designs).toHaveLength(1)
  const [d]=report.designs
  expect(d.source.digest).toBe(model().collections[0].digest)
  expect(d.source.blueprint).toEqual({id:inputs[0].blueprints[0].id,version:inputs[0].blueprints[0].version})
  expect(d.workflow.id).toBe('review')
  expect(d.agentTask).toMatchObject({node:'invoice-explain',kind:'agent'})
  expect(d.agentTask.references.map(r=>r.id)).toContain('MS-INVOICE-MATCH')
  expect(d.otherUses.map(s=>s.kind)).toEqual(['rule'])
  expect(d.skill.asset.id).toBe('matching')
  expect(d.businessSkill.step.kind).toBe('read')
  expect(d.approvals[0].possiblePath).toEqual(['invoice-explain','invoice-route','invoice-approval'])
  expect(d.approvals[0].reviewers.map(o=>o.id)).toEqual(['ap-owner'])
  expect(d.approvals[0].controls.map(o=>o.id)).toEqual(['hold'])
  expect(d.intended.metric).toBe('Minutes per review')
  expect(d.measures.map(o=>o.id)).toEqual(['effort'])
  expect(d.objective).toBeNull()
  expect(report.simulation).toBeNull()
  expect(report.authority).toContain('cannot release a hold, authorize payment or start a connected action')
})

it('keeps a second slip separate from a verified receipt and reopens the gap after reversal',async()=>{
  const report=await explainAgent(text,inputs,'AG-104',scenario)
  expect(report.simulation?.billed).toBe(10)
  expect(report.simulation?.moments.map(s=>s.received)).toEqual([8,8,10,10,10,10,8])
  expect(report.simulation?.moments.at(-1)?.gap).toBe(2)
  expect(report.simulation?.moments.at(-2)?.explanation).toContain('Payment remains on hold')
  expect(report).toMatchObject({deployment:null,ownerReports:null,observed:null})
  await expect(explainAgent(text,inputs,'AG-104',scenario.replace('"quantity": 8','"quantity": 7'))).rejects.toThrow()
})

it('uses explicit role links and gaps even when labels still refer to the old owner',async()=>{
  const revised=model()
  revised.revision++
  revised.relations.find(r=>r.type==='approves')!.from='ap-specialist'
  revised.relations=revised.relations.filter(r=>r.type!=='measures' && r.to!=='records')
  const updated=JSON.stringify(revised)
  const report=await explainAgent(updated,inputs,'AG-104')
  const [d]=report.designs
  expect(d.approvals[0].reviewers.map(o=>o.id)).toEqual(['ap-specialist'])
  expect(d.summary).toContain('AP specialist')
  expect(d.gaps).toContain('No outcome object linked to this process.')
  expect(d.gaps).toContain('No required core records linked to this agent.')
  expect(report.identity.revision).toBe(2)
  await expect(explainAgent(updated,inputs,'AG-104',scenario)).rejects.toThrow(/original/)
  await expect(explainAgent(text,inputs,'HU-104')).rejects.toThrow(/agent code/)
  await expect(explainAgent(text,inputs,'AG-999')).rejects.toThrow(/missing/)
  await expect(explainAgent(text,[],'AG-104')).rejects.toThrow()
})
