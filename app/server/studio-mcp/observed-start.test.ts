import { expect,it } from 'vitest'
import { compareStart,financeVerdict } from '../../src/domain/observed-start.js'
import { inspectLinkedStart, readStart, type FinanceProposal } from './observed-start.js'

const checkedAt = new Date().toISOString()
const environmentId = '11111111-1111-4111-8111-111111111111'
const workflowId = '22222222-2222-4222-8222-222222222222'
const inspect = (triggers:object,actions:object={},patch:object={}) => readStart({
  environmentId,workflowId,definition:{triggers,actions},...patch,
},environmentId,workflowId,checkedAt)
const connector = (operationId:string,connector='shared_dynamicsax')=>({
  type:'OpenApiConnection',inputs:{host:{apiId:'/providers/Microsoft.PowerApps/apis/'+connector,operationId},parameters:{note:'private'}},
})

it('separates the observed recurrence from task types without returning owner text',()=>{
  const result = inspect({private:{type:'Recurrence',recurrence:{frequency:'Hour',interval:1}}},{
    private:{type:'If',actions:{a:connector('GetItems')},else:{actions:{b:connector('InvokeMCP')}}},
    loop:{type:'Foreach',actions:{c:connector('InvokeDefinition','shared_agentnode')}},
    misleading:{type:'Compose',inputs:{actions:{invocation:connector('InvokeMCP')}}},
    custom:connector('InvokeMCP','custom'),
  })
  expect(result).toEqual({kind:'schedule',interval:'Every hour',checkedAt,agents:1,financeReads:1,erpMcp:1})
  expect(compareStart(result,'finance')).toMatch(/Different/)
  const plan = {kind:'schedule',frequency:'Every hour',zone:'UTC',daylight:'Keep UTC time',caseKey:'Invoice',checkpoint:'Last'} as const
  expect(compareStart(result,'schedule',plan)).toMatch(/interval match/)
  expect(compareStart(result,'schedule',{...plan,frequency:'Every 4 hours'})).toMatch(/different interval/)
})

it('warns about additional recurrence settings without exposing conditions or assuming an equivalent schedule',()=>{
  const plan = {kind:'schedule',frequency:'Every hour',zone:'UTC',daylight:'Keep UTC time',caseKey:'Invoice',checkpoint:'Last'} as const
  const trigger={type:'Recurrence',conditions:['private'],recurrence:{frequency:'Hour',interval:1,timeZone:'private',
    schedule:{hours:[4]},startTime:'private',additional:'private'}}
  const result=inspect({a:trigger})
  expect(result.scheduleLimits).toEqual(['Time zone','Calendar','Start time','Trigger conditions','Other settings'])
  expect(JSON.stringify(result)).not.toContain('private')
  expect(compareStart(result,'schedule',plan)).toContain('Review timing')
  expect(compareStart(result,'schedule',{...plan,zone:'Local'})).toContain('Compare timing')
  const dynamic=inspect({a:{type:'Recurrence',recurrence:{frequency:'Week',interval:1}}})
  expect(compareStart(dynamic,'schedule',plan)).toContain('Compare timing')
})

it('recognizes the connector operation independently from the event name',()=>{
  const event = {...connector('SubscribeOnABusinessEvent'),type:'OpenApiConnectionWebhook'}
  expect(inspect({a:event}).kind).toBe('finance')
  expect(inspect({a:{...event,inputs:connector('SubscribeOnABusinessEvent','other').inputs}}).kind).toBe('event')
  expect(inspect({a:event,b:event}).kind).toBe('unknown')
  expect(inspect({manual:{type:'Request',kind:'Http'}}).kind).toBe('unknown')
  expect(inspect({a:{type:'Request',kind:'Skills'}}).kind).toBe('agent')
  expect(inspect({a:{type:'Request',kind:'Button'}}).kind).toBe('manual')
})

it('compares only static Finance event settings without returning connector data',()=>{
  const proposal:FinanceProposal={version:3,plan:{kind:'finance',caseKey:'Invoice',scope:'One legal entity',
    instance:'private.example',company:'north',category:'Accounts payable',event:'InvoiceSubmitted'}}
  const settings={dataset:'private.example',legalEntity:'NORTH',businesseventcategory:'Accounts payable',businessevent:'InvoiceSubmitted'}
  const {inputs}=connector('SubscribeOnABusinessEvent')
  function check(patch:object,plan=proposal.plan,extra:object={}) {
    const event={type:'OpenApiConnectionWebhook',inputs:{...inputs,parameters:{...settings,...patch}},...extra}
    const payload={environmentId,workflowId,definition:{triggers:{entry:event},actions:{}}}
    expect(readStart(payload,environmentId,workflowId,checkedAt)).not.toHaveProperty('financeComparison')
    const result=inspectLinkedStart(payload,environmentId,workflowId,checkedAt,{version:3,plan})
    expect(JSON.stringify(result)).not.toMatch(/private|north|InvoiceSubmitted|Accounts payable/i)
    return 'financeComparison' in result ? result.financeComparison : undefined
  }
  expect(check({})).toEqual({version:3,instance:'Same',category:'Same',event:'Same',company:'Same'})
  const restricted=check({privateFilter:'private'},proposal.plan,{
    conditions:['private'],splitOn:'@private',runtimeConfiguration:{private:'setting'},privateRule:1})
  expect(restricted?.limits).toEqual(['Trigger conditions','Batch splitting','Runtime settings','Additional parameters','Other settings'])
  expect(financeVerdict(restricted,3)).toMatch(/Four settings match.*Confirm eligibility/)
  expect(financeVerdict(restricted,4)).toMatch(/unavailable/)
  expect(financeVerdict(check({legalEntity:'SOUTH',dataset:'other'}),3)).toMatch(/Different legal entity/)
  expect(financeVerdict(check({businessevent:'other'}),3)).toMatch(/settings differ/)
  expect(financeVerdict(check({dataset:null}),3)).toMatch(/need review/)
  expect(check({legalEntity:'SOUTH',dataset:'private2',businesseventcategory:'other',businessevent:'other'}))
    .toMatchObject({instance:'Different',category:'Different',event:'Different',company:'Different'})
  expect(check({legalEntity:undefined,dataset:'',businesseventcategory:null,businessevent:undefined}))
    .toMatchObject({instance:'Missing',category:'Missing',event:'Missing',company:'Missing'})
  expect(check({legalEntity:'@parameters(private)',dataset:{},businesseventcategory:' private',businessevent:'@private'}))
    .toMatchObject({instance:'Review',category:'Review',event:'Review',company:'Review'})
  expect(check({}, {...proposal.plan,scope:'Named legal entities',company:'NORTH,SOUTH'})).toMatchObject({company:'Review'})
  expect(check({}, {...proposal.plan,scope:undefined,instance:undefined})).toMatchObject({company:'Review',instance:'Review'})
})

it('rejects mismatched identities, missing branches and oversized definitions',()=>{
  for (const patch of [{workflowId:environmentId},{environmentId:workflowId},{editUrl:'https://invalid.example/'}])
    expect(()=>inspect({},{},patch)).toThrow()
  for(const invalid of [{type:'If'},{},{type:['Switch']},{type:'Switch'},{type:'Switch',cases:[]},{type:'Switch',cases:{}}])
    expect(()=>inspect({},{x:invalid})).toThrow()
  expect(()=>inspect({},Object.fromEntries(Array.from({length:1001},(_,i)=>[i,{}])))).toThrow()
})
