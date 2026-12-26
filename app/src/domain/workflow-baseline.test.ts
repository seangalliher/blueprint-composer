import { it, expect } from 'vitest'
import { currentState, type CurrentState } from './current-state'
import { differences } from './workflow-baseline'

const first:CurrentState={
  environmentId:crypto.randomUUID(),workflowId:crypto.randomUUID(),
  start:{kind:'manual',checkedAt:'2026-01-01T00:00:00Z',agents:0,financeReads:0,erpMcp:0},
  steps:[{id:1,label:'Read invoice',role:'Action',after:[]},
    {id:2,label:'Check price',role:'Decision',after:[{id:1,states:['Failed','TimedOut']}]},
    {id:3,label:'Notify',role:'Connector',parent:2,branch:'No',after:[]}],
}
it('compares nested steps by their scope without treating display numbers or timestamps as changes',()=>{
  const next=structuredClone(first)
  next.start.checkedAt='2026-01-02T00:00:00Z'
  next.steps[0].id=4
  next.steps[1].after=[{id:4,states:['TimedOut','Failed']}]
  expect(differences(first,next)).toEqual([])
  next.start.kind='event'
  next.steps[1].after[0].states=['Succeeded']
  next.steps[2].branch='Yes'
  expect(differences(first,next)).toEqual(['Start or schedule summary changed','Operation or dependency changed · Check price',
    'Removed · Check price → No → Notify','Added · Check price → Yes → Notify'])
  next.environmentId=crypto.randomUUID()
  expect(()=>differences(first,next)).toThrow()
})
it('rejects duplicate IDs, forward references and dependencies outside a branch',()=>{
  expect(currentState.safeParse(first).success).toBe(true)
  const valid=first.steps
  for(const change of [{id:1},{parent:3},{after:[{id:1,states:['Succeeded']}]},{branch:undefined}]) {
    expect(currentState.safeParse({...first,steps:[...valid.slice(0,2),{...valid[2],...change}]}).success).toBe(false)
  }
})
it('flags names that cannot establish a unique step',()=>{
  const next=structuredClone(first)
  next.steps.push({...first.steps[0],id:4})
  expect(differences(first,next)).toEqual(['Check repeated step name · Read invoice'])
})
