import { expect,it } from 'vitest'
import { handoffTrace } from './handoff-trace'

const pin=(process:string)=>({process,processVersion:1,blueprint:process,blueprintVersion:1})
const edge=(a:string,b:string,current=true)=>({id:a+b,from:pin(a),to:pin(b),current,companyVersion:1,output:'Receipt'})
it('uses directed links, stops at choices and honors only a choice from this process',()=>{
  const links=[edge('C','D'),edge('B','C'),edge('B','D'),edge('A','B')]
  expect(handoffTrace(links,'A',['AB','CD']).route).toEqual([links[3]])
  expect(handoffTrace(links,'A',['AB','BC']).route.map(l=>l.id)).toEqual(['AB','BC','CD'])
  expect(handoffTrace(links,'D',[]).route).toEqual([])
})
it('stops at a review or first return without guessing another route',()=>{
  const links=[edge('A','B'),edge('B','A'),edge('B','C',false)]
  expect(handoffTrace(links,'A',[]).options).toHaveLength(2)
  expect(handoffTrace(links,'A',['AB','BA']).reason).toContain('previous process')
  expect(handoffTrace([links[0],links[2]],'A',[]).route).toHaveLength(1)
  expect(handoffTrace([links[2]],'B',[]).reason).toContain('Review')
})
