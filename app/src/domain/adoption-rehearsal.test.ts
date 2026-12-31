import {expect,it} from 'vitest'
import {rehearseAdopters} from './adoption-rehearsal'

const check={id:'review',label:'Review',role:'Manager',issues:[],review:[]}
const north={process:'invoice',company:'N',label:'North',local:2,checks:[check],price:{percent:2,linked:1,blocked:true,message:'Mismatch'}}
const south={...north,process:'copy',company:'S',label:'South'}
it('isolates a proposed change and compares both boundaries in every adopting company',()=>{
  const rows=[south,north]
  const snapshot=structuredClone(rows)
  const result=rehearseAdopters(rows,'invoice','1%')!
  expect(result).toMatchObject({cases:13,failed:0,skipped:0,approvalGaps:0})
  const [control,test]=result.projections
  expect(test.changed).toBe(5)
  expect(control.changed).toBe(0)
  expect(control.tests.map(t=>t.title)).toEqual(test.tests.map(t=>t.title))
  expect(test.tests.find(t=>t.title==='$101.50 invoice')).toMatchObject({
    from:'AP - routine review',to:'Buyer - verify price',changed:true,failed:false})
  for(const title of ['$101.00 invoice','$100.99 invoice','$102.01 invoice','Prior posting','No receipt']){
    expect(test.tests.find(t=>t.title===title)?.changed).toBe(false)
  }
  for(const title of ['$101.01 invoice','$101.99 invoice','$102.00 invoice']){
    expect(test.tests.find(t=>t.title===title)?.changed).toBe(true)
  }
  expect(rows).toEqual(snapshot)
})
it('separates saved failures and missing evidence from correct simulated routes',()=>{
  const saved={...north,replay:{result:'Matched' as const,cases:13},price:{...north.price,linked:2,blocked:false}}
  const result=rehearseAdopters([saved,
    {...saved,process:'bad',replay:{result:'Route mismatch',example:'No receipt'}},
    {...saved,process:'short',replay:{result:'Matched',cases:12}},
    {...saved,process:'ok'},
    {...saved,process:'control',checks:[{...check,issues:['Approval removed']}],replay:undefined},
    {...saved,process:'unlinked',price:{...saved.price,linked:undefined}},
    {...saved,process:'missing',price:undefined,replay:undefined},
  ],'invoice','1%')!
  expect(result).toMatchObject({failed:0,failedDesigns:2,review:1,incomplete:2,matched:1,skippedDesigns:1})
  expect(result.projections.map(p=>p.verdict)).toEqual([
    'Review needed','Failed','Incomplete','Local checks matched','Failed','Incomplete','Skipped'])
  expect(result.projections[4].reasons).toContain('Review · Manager · Approval removed')
  expect(result.projections[0].reasons.join(' ')).toContain('linked company policy of 2%')
  expect(result.projections[1].reasons.join(' ')).toContain('unexpected route')
  expect(rehearseAdopters([{...saved,review:['Owner changed']}],'invoice','2%')?.review).toBe(1)
})

it('keeps a missing approval and unavailable designs visible independently of correct sample routing',()=>{
  const missing={...north,checks:[{...check,issues:['Approval removed']}]}
  const unavailable={...south,local:undefined,checks:undefined}
  const result=rehearseAdopters([missing,unavailable],'invoice','1.25%')!
  expect(result).toMatchObject({cases:16,failed:0,approvalGaps:1,unknown:1,skipped:1})
  expect(result.projections[1].tests).toEqual([])
  for(const limit of ['101%','1.005%','-1%',''])expect(rehearseAdopters([north],'invoice',limit)).toBeUndefined()
  expect(rehearseAdopters([north,north],'invoice','1%')).toBeUndefined()
  expect(rehearseAdopters([north],'other','1%')).toBeUndefined()
})
