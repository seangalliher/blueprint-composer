import { expect,it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { caseRoute,estimateRoute } from './case-route'
import { illustrative } from './process-comparison'
const b=getSeedBlueprints().find(x=>x.id==='invoice-exception-triage')!
const [start,task,approval,yes,no]=(['trigger','action','approval','end','end'] as const)
  .map((kind,i)=>({...b.nodes[0],kind,id:'n'+i}))
const example={...b,nodes:[start,task,approval,yes,no],edges:[
  {id:'a',from:start.id,to:task.id},{id:'b',from:task.id,to:approval.id},
  {id:'c',from:approval.id,to:yes.id},{id:'d',from:approval.id,to:no.id}]}
it('requires explicit route choices and recomputes only the path selected',()=>{
  const choices=new Map<string,string>()
  expect(caseRoute(example,choices).branch).toBe(approval)
  for(const [route,end] of [['c',yes],['d',no]] as const){
    choices.set(approval.id,route)
    expect(caseRoute(example,choices)).toEqual({steps:[start,task,approval,end],stop:''})
  }
  expect(caseRoute({...example,edges:[{id:'a',from:start.id,to:start.id}]},choices).stop).toMatch(/repeat/)
  expect(caseRoute({...example,edges:[]},choices).stop).toMatch(/missing/)
})
it('shortens only the longest queue and preserves the time to decide',()=>{
  const times=new Map([[task.id,{work:30,wait:10}],[approval.id,{work:5,wait:480}]])
  const steps=[start,task,approval,yes]
  expect(estimateRoute(steps,times,task.id,illustrative,50)).toMatchObject({
    wait:490,work:35,savedWait:240,quicker:285,combined:263.5})
  expect(estimateRoute(steps,times,'',illustrative,100)).toMatchObject({
    savedWait:480,quicker:45,combined:45})
  times.set(task.id,{work:30,wait:480})
  expect(estimateRoute(steps,times,'',illustrative,50).savedWait).toBe(240)
  for(const rate of [-1,101,NaN])expect(()=>estimateRoute(steps,times,'',illustrative,rate)).toThrow()
})
it('keeps waits and approvals even when AI replaces all investigation work',()=>{
  const times=new Map([[task.id,{work:30,wait:10}],[approval.id,{work:5,wait:480}]])
  const steps=[start,task,approval,yes]
  expect(estimateRoute(steps,times,task.id,{...illustrative,success:100})).toMatchObject({
    work:35,wait:490,assisted:9,longest:{n:approval}})
  expect(estimateRoute(steps,times,approval.id,illustrative).assisted).toBe(35)
  expect(estimateRoute(steps,times,task.id,{...illustrative,success:0}).assisted).toBe(39)
  times.delete(approval.id)
  expect(estimateRoute(steps,times,task.id,illustrative)).toEqual({missing:[approval]})
})
