import {readFileSync} from 'node:fs'
import {beforeAll,expect,it} from 'vitest'
import {modelInputs,openManifest,type OpenModel} from './company-manifest.js'
import {guidedInvoice,advance,capacity,caseEvidence,compareMoments,readScenario,snapshot,stages,type Example,type Stage} from './summit-scenario.js'

const read=(file:string)=>readFileSync('../samples/company-models/'+file+'.json','utf8')
let source:OpenModel,data:Example
beforeAll(async()=>{
  source=await openManifest(read('summit-pumps'),modelInputs(read('invoice-collection-r2')))
  data=readScenario(source,read('summit-scenario'))
})

it('keeps quantity changes separate from human review and rejects impossible histories',()=>{
  const found:Stage[]=['hold','slip','recorded']
  const reviewed:Stage[]=[...found,'proposed','decision','retained']
  const reversal=compareMoments(data,[...reviewed,'reversed'],5)
  expect(reversal.before.received).toBe(10)
  expect(reversal.after.received).toBe(8)
  expect(reversal.impact).toBe('Gap increased by 2')
  expect(reversal.reason).toContain('retained draft')
  expect(compareMoments(data,reviewed,3).impact).toBe('Same gap')
  expect(compareMoments(data,found,0).impact).toBe('Gap decreased by 2')
  expect(compareMoments(data,[...found,'reversed'],2).reason).not.toContain('draft')
  expect(compareMoments(data,['hold','slip','unresolved'],0).reason).toContain('unverified')
  expect(()=>compareMoments(data,['hold','retained'],0)).toThrow()
  expect(()=>compareMoments(data,[...reviewed,'declined'],3)).toThrow()
  for(const index of [NaN,-1,1.5,2])expect(()=>compareMoments(data,found,index)).toThrow()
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

it('keeps the evidence available at each moment distinct from the count and authority',()=>{
  const slip=(stage:Stage)=>caseEvidence(data,stage).find(d=>d.id==='second')
  expect(slip('hold')).toBeUndefined()
  for(const stage of ['slip','unresolved'] as const)expect(slip(stage)?.lines[1]).toContain('unverified')
  for(const stage of ['recorded','proposed','decision','declined','retained'] as const){
    expect(slip(stage)?.lines[1]).toContain('Included')
    expect(caseEvidence(data,stage).find(d=>d.id==='invoice')?.lines[1]).toContain('hold remains')
  }
  expect(slip('reversed')?.lines[1]).toContain('Excluded')
  expect(caseEvidence(data,'reversed').find(d=>d.id==='invoice')?.lines[1]).toContain('2 pumps still unmatched')
  expect(caseEvidence(data,'hold').find(d=>d.id==='procedure')?.lines.join(' ')).toContain('Only the AP owner')
})

it('ends the guided path before the owner decision',()=>{
  const path=guidedInvoice()
  expect(path).toEqual(['hold','slip','recorded','proposed','decision'])
  expect(path.map(stage=>snapshot(data,stage).received)).toEqual([8,8,10,10,10])
})
