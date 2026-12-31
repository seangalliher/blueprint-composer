import { expect,it } from 'vitest'
import { projectCurrentState } from './current-state.js'
const workflowId=crypto.randomUUID()
const environmentId=crypto.randomUUID()
const read=(actions:unknown,patch:object={})=>projectCurrentState({
  workflowId,environmentId,definition:{triggers:{Private:{type:'Request',kind:'Button'}},actions},...patch,
},environmentId,workflowId,new Date().toISOString())
const action={type:'Compose',inputs:'private'}
it('maps parallel starts, joins, nested conditions and failure routes without copying payloads',()=>{
  const {steps,start}=read({
    Report:{...action,runAfter:{Review:['Failed','TimedOut']}},
    Review:{type:'If',expression:'private',runAfter:{Source:['Succeeded'],Check:['Succeeded']},
      actions:{Check:action},else:{actions:{Send_back:{type:'Foreach',foreach:'private',actions:{Secret:action}}}}},
    Source:action,Check:{type:'OpenApiConnection',inputs:{host:{apiId:'/providers/Microsoft.PowerApps/apis/shared_dynamicsax',operationId:'GetItems'}}},
  })
  expect(start.kind).toBe('manual')
  expect(steps.map(s=>s.label)).toEqual(['Source','Check','Review','Report','Check','Send back','Step 7'])
  expect(steps[1]).toMatchObject({role:'Finance read',after:[]})
  expect(steps[2].after.map(p=>p.id)).toEqual([1,2])
  expect(steps[3].after).toEqual([{id:3,states:['Failed','TimedOut']}])
  expect(steps.slice(4).map(s=>[s.parent,s.branch])).toEqual([[3,'Yes'],[3,'No'],[6,'Inside']])
  expect(JSON.stringify(steps)).not.toMatch(/Secret|private|shared_dynamicsax/)
})
it('separates Studio agent calls, waits and inline definitions without copying their inputs',()=>{
  const studio='/providers/Microsoft.PowerApps/apis/shared_microsoftcopilotstudio'
  const call=(operationId:string,apiId=studio,type='OpenApiConnection')=>({
    type,inputs:{host:{apiId,operationId},parameters:{Copilot:'PrivateAgent',message:'PrivatePrompt'}},
  })
  const {steps,start}=read({
    Send:call('ExecuteCopilot'),
    Decide:{type:'If',expression:'private',actions:{
      Wait:call('ExecuteCopilotAsyncV2',studio,'OpenApiConnectionWebhook'),
      Inline:call('InvokeDefinition','/providers/Microsoft.PowerApps/apis/shared_agentnode'),
    }},
    Other:call('ExecuteCopilot',studio+'extra'),
    Unknown:call('ExecuteCopilotAsyncV20'),
    ExecuteCopilot:action,
  })
  expect(start.agents).toBe(1)
  expect(steps.map(s=>s.role)).toEqual(['Agent call','Decision','Connector','Connector','Action','Agent call and wait','Inline agent'])
  expect(steps[5]).toMatchObject({parent:2,branch:'Yes'})
  expect(JSON.stringify(steps)).not.toMatch(/PrivateAgent|PrivatePrompt|shared_microsoftcopilotstudio/)
})

it('keeps case values out of the projection and marks opaque actions',()=>{
  const {steps}=read({Choose:{type:'Switch',expression:'private',cases:{private:{case:'private',actions:{A:{type:'Custom'}}}},default:{actions:{B:action}}}})
  expect(steps[1]).toMatchObject({role:'Other',parent:1,branch:'Case 1'})
  expect(steps[2].branch).toBe('Default')
  expect(JSON.stringify(steps)).not.toContain('private')
})
it('refuses ambiguous identities, bad predecessor states, cycles, scope escapes and oversized graphs',()=>{
  for(const patch of [{environmentId:workflowId},{workflowId:environmentId},{editUrl:'about:blank'}]) expect(()=>read({a:action},patch)).toThrow()
  for(const runAfter of [{a:['Succeeded']},{b:['bogus']},{c:['Failed']}]) expect(()=>read({a:{...action,runAfter},b:action})).toThrow()
  expect(()=>read({a:{...action,runAfter:{b:['Succeeded']}},b:{...action,runAfter:{a:['Succeeded']}}})).toThrow()
  expect(()=>read({a:action,b:{type:'Scope',actions:{c:{...action,runAfter:{a:['Succeeded']}}}}})).toThrow()
  expect(()=>read(Object.fromEntries(Array.from({length:201},(_,i)=>['N'+i,action])))).toThrow()
})
