import { expect, it } from 'vitest'
import { sampleOrganization } from './portfolio'
import { deploymentScope, inspectDesign, revisionKey, type Design } from './deployment-review'
import type { StudioConnectionStatus } from './studio-mcp-client'

const sample = sampleOrganization()
const invoice = sample.processes.find(p=>p.blueprintId==='invoice-exception-triage')!
const blueprint = sample.blueprints.find(b=>b.id===invoice.blueprintId)!
const design:Design = {process:invoice, blueprint, companyId:'west', company:'West'}
const pin = revisionKey(design)
const env = {id:'00000000-0000-4000-8000-000000000000',name:'West',type:'Sandbox'}
const status:StudioConnectionStatus = {
  transport:'mcp',bridgeVersion:'test',ring:'test',signedIn:true,signingIn:false,ready:true,
  account:'owner@example.org',signInKey:'key',onlineToolCount:10,environmentAllowed:true,
  environment:env,contractVerified:true,checkedAt:'2026-01-01T00:00:00Z',
}

it('separates target links from blueprint versions and other environments',()=>{
  const match = inspectDesign(design,pin,env.id)
  expect(match.receipts).toHaveLength(1)
  expect(match.blocked).toContain('existing workflow')
  expect(inspectDesign(design,pin).receipts).toEqual([])
  const next = inspectDesign(design,pin,'another')
  expect(next.receipts).toEqual([])
  expect(next.blocked).toBeUndefined()
  expect(next.agents).toHaveLength(1)
  expect(next.controls.some(n=>n.kind==='approval')).toBe(true)
})

it('invalidates changes of scope even with identical display names',()=>{
  const current = deploymentScope(status,env.id,true)
  expect(current).toBeTruthy()
  for (const change of [{account:'other@example.org'},{signInKey:'another'},{contractCapturedAt:'new'}])
    expect(deploymentScope({...status,...change},env.id,true)).not.toBe(current)
  for (const environment of [{...env,type:'Production'},{...env,isDefault:true},{...env,canAuthor:false}])
    expect(deploymentScope({...status,environment},env.id,true)).toBeUndefined()
  expect(deploymentScope(status,'another',true)).toBeUndefined()
  expect(deploymentScope(status,env.id,false)).toBeUndefined()
  expect(deploymentScope(null,env.id,true)).toBeUndefined()
})

it('requires re-selection for source or company drift and blocks unsupported designs',()=>{
  for (const change of [{companyId:'elsewhere'}, {process:{...invoice,version:invoice.version+1}},
    {blueprint:{...blueprint,version:blueprint.version+1}}])
    expect(inspectDesign({...design,...change},pin).blocked).toContain('selection changed')
  expect(inspectDesign({...design,blueprint:undefined},pin).blocked).toContain('missing')
  const empty={...design,blueprint:{...blueprint,nodes:[]}}
  expect(inspectDesign(empty,revisionKey(empty)).blocked).toContain('no agent')
})
