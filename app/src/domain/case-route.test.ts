import { expect,it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { caseRoute,estimateRoute,routeInsight,routeMix } from './case-route'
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
it('tests a handoff against a brief without removing a control or inventing a role',()=>{
  const rows=[
    {n:{...task,lane:'Clerk'},wait:0,work:30,assisted:8.5},
    {n:{...approval,lane:'Manager'},wait:480,work:5,assisted:5}]
  expect(routeInsight(rows,task.id)).toMatch(/from Clerk to Manager.*Keep the approval.*5%/)
  expect(routeInsight(rows,approval.id)).not.toContain('brief')
  rows[0].n.lane='Unassigned'
  expect(routeInsight(rows,task.id)).not.toContain('handoff')
  rows[1].wait=10
  expect(routeInsight(rows,task.id)).toContain('less time')
  rows[0].assisted=34
  expect(routeInsight(rows,task.id)).toContain('no time')
  rows[1].wait=0
  expect(routeInsight(rows,task.id)).toBe('')
  expect(routeInsight([],task.id)).toBe('')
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

it('weights two branches and applies changes only at the selected steps',()=>{
  const review={...task,id:'review'}
  const graph={...example,nodes:[...example.nodes,review],edges:[
    ...example.edges.slice(0,3),{id:'d',from:approval.id,to:review.id,label:'Return'},
    {id:'e',from:review.id,to:no.id}]}
  const first=new Map([[approval.id,'c']])
  const second=new Map([[approval.id,'d']])
  const times=new Map([[task.id,{work:10,wait:0}],[approval.id,{work:5,wait:40}],[review.id,{work:30,wait:100}]])
  const mix=(share:number)=>routeMix(graph,first,second,times,review.id,{...illustrative,success:100},50,share)
  expect(mix(100)).toMatchObject({before:55,after:55})
  expect(mix(0)).toMatchObject({before:185,after:109})
  expect(mix(80)).toMatchObject({before:81,after:65.8,work:21,revisedWork:15.8,wait:60,revisedWait:50,second:'Return'})
  for(const n of [-1,101,NaN])expect(mix(n)).toBeUndefined()
  expect(routeMix(graph,first,first,times,'',illustrative,0,50)).toBeUndefined()
  expect(routeMix(graph,first,new Map(),times,'',illustrative,0,50)).toBeUndefined()
  times.set(review.id,{work:30,wait:0})
  expect(mix(100)).toMatchObject({before:55,after:35})
  times.delete(review.id)
  expect(mix(50)).toBeUndefined()
})
