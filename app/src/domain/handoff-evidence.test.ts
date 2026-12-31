import { it,expect } from 'vitest'
import { handoffEvidence,handoffTarget } from './handoff-evidence'
import type { AssetUse } from './existing-assets'
import type { WorkflowLink } from './process-catalog'
import type { Baseline } from './workflow-baseline'

const linkedAt='2026-01-01T00:00:00Z'
const use:AssetUse={id:'one',company:crypto.randomUUID(),companyVersion:2,process:'p',processVersion:3,
  blueprint:'b',blueprintVersion:4,owner:'AP',responsibility:'Review',goal:'Reduce delays',
  handoff:{index:0,linkedAt,direction:'agent-starts'}}
const link:WorkflowLink={url:'https://copilotstudio.microsoft.com/environments/'+crypto.randomUUID()+'/flows/'+crypto.randomUUID(),
  name:'Review',linkedAt,blueprintVersion:4,verification:'user-linked',lifecycle:'unknown'}
const target=handoffTarget(use,link)!
const record:Baseline={id:crypto.randomUUID(),savedAt:linkedAt,target,
  map:{workflowId:target.workflowId,environmentId:target.environmentId,
    start:{kind:'manual',checkedAt:linkedAt,agents:1,financeReads:0,erpMcp:0},
    steps:[{id:1,label:'Review',role:'Inline agent',after:[]}]}}
it('separates trigger comparison, caller identity, inline logic and external task descriptions',()=>{
  expect(handoffEvidence(target,'agent-starts',[record])).toMatchObject({trigger:'Manual',candidates:[],
    inline:1,result:expect.stringContaining('differs')})
  for(const [kind,message] of [['agent','identity is unknown'],['unknown','cannot confirm']] as const) {
    const next=structuredClone(record)
    next.map.start.kind=kind
    expect(handoffEvidence(target,'agent-starts',[next])).toMatchObject({result:expect.stringContaining(message)})
  }
  expect(handoffEvidence(target,'calls-agent',[record])).toMatchObject({result:expect.stringContaining('external agent')})
  expect(handoffEvidence(target,'starts-task',[record])).toMatchObject({result:expect.stringContaining('cannot verify')})
})
it('identifies exact call sites without assigning an agent, a task or proof of use',()=>{
  const map=structuredClone(record)
  map.map.steps.push({id:2,label:'Exception',role:'Decision',after:[]},
    {id:3,label:'Review',role:'Agent call',after:[],parent:2,branch:'Yes'},
    {id:4,label:'Route',role:'Choice',after:[],parent:2,branch:'No'},
    {id:5,label:'Review',role:'Agent call and wait',after:[],parent:4,branch:'Default'})
  expect(handoffEvidence(target,'calls-agent',[map])).toMatchObject({
    candidates:[{step:3,role:'Agent call'},{step:5,role:'Agent call and wait'}],
    inline:1,result:expect.stringContaining('identity of the agent is unconfirmed'),
    calls:[{id:3,waits:false,path:'Step 2 · Exception → Yes → Step 3 · Review'},
      {id:5,waits:true,path:'Step 2 · Exception → No → Step 4 · Route → Default → Step 5 · Review'}],
  })
  expect(handoffEvidence(target,'starts-task',[map])).toMatchObject({result:expect.stringContaining('cannot verify')})
  expect(handoffEvidence(target,'agent-starts',[map])).toMatchObject({candidates:[],result:expect.stringContaining('differs')})
  expect(()=>handoffEvidence(target,'calls-agent',[record,map])).toThrow()
  expect(handoffEvidence(target,'calls-agent',[record,{...map,id:crypto.randomUUID()}])).toMatchObject({calls:[]})
})

it('does not fall back across revisions, companies, missing snapshots or a replacement link',()=>{
  expect(handoffEvidence(target,'agent-starts',[])).toContain('No definition')
  for(const key of ['companyVersion','processVersion','blueprintVersion']){
    const previous={...record,id:crypto.randomUUID(),target:{...target,[key]:1}}
    expect(handoffEvidence(target,'agent-starts',[previous,record])).toContain('earlier revision')
  }
  for(const key of ['company','process','blueprint','workflowId','environmentId','linkedAt']){
    expect(()=>handoffEvidence({...target,[key]:'different'},'agent-starts',[record])).toThrow()
  }
  expect(handoffTarget(use,{...link,linkedAt:'2026-01-02T00:00:00Z'})).toBeUndefined()
  expect(handoffTarget(use,{...link,blueprintVersion:5})).toBeUndefined()
})
