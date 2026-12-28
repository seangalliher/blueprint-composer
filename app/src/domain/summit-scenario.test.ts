import {readFileSync} from 'node:fs'
import {beforeAll,expect,it} from 'vitest'
import {modelInputs,openManifest,type OpenModel} from './company-manifest.js'
import {advance,capacity,readScenario,snapshot,stages,type Example,type Stage} from './summit-scenario.js'

const read=(file:string)=>readFileSync('../samples/company-models/'+file+'.json','utf8')
let source:OpenModel,data:Example
beforeAll(async()=>{
  source=await openManifest(read('summit-pumps'),modelInputs(read('invoice-collection-r2')))
  data=readScenario(source,read('summit-scenario'))
})

it('ties the example to the dated model, known actions and an explicit AP decision',()=>{
  for(const [stage,{id,actions}] of Object.entries(stages)){
    expect(source.model.objects.some(o=>o.id===id)).toBe(true)
    for(const action of Object.keys(actions))expect(stages[advance(stage as Stage,action)]).toBeDefined()
    if(stage!=='decision')expect(()=>advance(stage as Stage,'accept')).toThrow()
  }
  expect(source.model.relations).toContainEqual({from:'ap-owner',type:'approves',to:stages.decision.id})
  for(const patch of [{kind:'observed'},{companyId:'private'},{modelDigest:'other'},{asOf:'2026-12-27'},
    {ordered:9},{billed:11},{receipts:[data.receipts[0],data.receipts[0]]}]){
    expect(()=>readScenario(source,JSON.stringify({...data,...patch}))).toThrow()
  }
})

it('holds for eight, requires confirmation and a new check for ten, and reopens on reversal',()=>{
  expect([data.ordered,data.billed]).toEqual([10,10])
  const slip=advance('hold','find')
  expect(snapshot(data,slip)).toMatchObject({received:8,gap:2})
  expect(()=>advance(slip,'check')).toThrow()
  expect(advance(slip,'missing')).toBe('unresolved')
  const verified=advance(slip,'confirm')
  expect(snapshot(data,verified)).toMatchObject({received:10,gap:0})
  const suggestion=advance(verified,'check')
  expect(snapshot(data,suggestion).step).toBe('discrepancy-analyst')
  const human=advance(suggestion,'review')
  expect(advance(human,'reject')).toBe('declined')
  const retained=advance(human,'accept')
  expect(retained).toBe('retained')
  for(const stage of [verified,suggestion,human,retained]){
    const reopened=advance(stage,'reverse')
    expect(snapshot(data,reopened)).toMatchObject({received:8,gap:2,step:'invoice-stop'})
    expect(stages[reopened].actions).toEqual({})
  }
})

it('compares like demand with manual and assisted limits without inferring observed savings',()=>{
  expect(capacity(data,100,true)).toEqual({limit:120,current:{cases:240,handled:120,queued:120,minutes:2400},
    earlier:{cases:210,handled:120,queued:90,minutes:2400}})
  expect(capacity(data,150,false).current).toEqual({cases:360,handled:300,queued:60,minutes:null})
  expect(capacity(data,150,false).earlier.queued).toBe(15)
  expect(capacity(data,50,true).earlier.minutes).toBe(2100)
  expect(()=>capacity(data,Infinity,false)).toThrow()
})
