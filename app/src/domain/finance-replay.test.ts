import { expect, it } from 'vitest'
import { rehearsalScope, replayDeliveries, sampleDeliveries } from './finance-replay'

const plan = {
  kind:'finance', company:'North', category:'Payables', event:'Hold', scope:'One legal entity',
  instance:'Example', payloadVersion:'2', caseKey:'Company and invoice', filter:'Active holds',
} as const
const scope = rehearsalScope(plan)
if (!scope.entities) throw Error(scope.error)
const examples = sampleDeliveries(scope)

it('keeps each reservation through completion, discards repeats and allows a later revision', () => {
  expect(replayDeliveries(scope,examples).map(result => result.verdict)).toEqual([
    'Start','Wait','Complete','Ignore','Review','Ignore','Ignore','Review','Review','Review','Ignore','Review','Start',
  ])
})

it('partitions a shared invoice key by explicitly selected companies', () => {
  const shared = rehearsalScope({...plan,scope:'Named legal entities',company:'North, South'})
  if (!shared.entities) throw Error(shared.error)
  expect(replayDeliveries(shared,sampleDeliveries(shared))[6].verdict).toBe('Start')
})

it('keeps a pending or uncertain run from accepting another copy or revision',()=>{
  for (const outcome of ['Still running','Result unknown'] as const) {
    const rows=replayDeliveries(scope,sampleDeliveries(scope,outcome))
    const expected=outcome==='Still running'?'Wait':'Review'
    expect([rows[2].verdict,rows[3].verdict,rows.at(-1)?.verdict]).toEqual([expected,expected,expected])
  }
  const shared=rehearsalScope({...plan,scope:'Named legal entities',company:'North, South'})
  if(!shared.entities)throw Error(shared.error)
  expect(replayDeliveries(shared,sampleDeliveries(shared,'Result unknown'))[6].verdict).toBe('Start')
})

it('only a matching result releases the original reservation',()=>{
  const [first,duplicate,receipt]=examples
  const wrongRun={...receipt,result:{...receipt.result!,start:1}}
  for(const invalid of [wrongRun,...[{instance:'Other'},{schema:'other'},{allowed:false},{key:'Other'},{version:3},{entity:'Other'}]
    .map(patch=>({...receipt,delivery:{...receipt.delivery,...patch}}))]){
    expect(replayDeliveries(scope,[first,duplicate,invalid,duplicate,receipt,receipt,duplicate]).map(r=>r.verdict))
      .toEqual(['Start','Wait','Review','Wait','Complete','Review','Ignore'])
  }
  const uncertain=sampleDeliveries(scope,'Result unknown')[2]
  expect(replayDeliveries(scope,[first,uncertain,duplicate,receipt,duplicate]).map(r=>r.verdict))
    .toEqual(['Start','Review','Review','Complete','Ignore'])
})

it('requires explicit scope, complete evidence and distinct codes', () => {
  for (const missing of ['scope','payloadVersion','instance','filter','event','company','caseKey'])
    expect(rehearsalScope({...plan,[missing]:undefined}).error).toBeTruthy()
  for (const company of ['North,North','North,north','North',',South','*,South','North,'])
    expect(rehearsalScope({...plan,scope:'Named legal entities',company}).error).toBeTruthy()
  expect(rehearsalScope({...plan,company:'North,South'}).error).toBeTruthy()
})

it('untrusted or incomplete deliveries cannot reserve the case', () => {
  const first = examples[0]
  for (const patch of [{instance:'Other'},{event:'Other'},{category:'Other'},{schema:'1'},{origin:'unknown' as const},
    {allowed:null},{eligible:null},{current:0},{version:NaN},{version:3},{key:' '}]) {
    const invalid = {...first,delivery:{...first.delivery,...patch}}
    expect(replayDeliveries(scope,[invalid,first]).map(result=>result.verdict)).toEqual(['Review','Start'])
  }
})

it('retains a newer confirmed Finance revision even when it started no work', () => {
  const [first,,done] = examples
  const stale = {...first,delivery:{...first.delivery,version:3,current:3}}
  for (const cause of [{eligible:false},{origin:'self' as const}]) {
    const newer = {...first,delivery:{...first.delivery,version:4,current:4,...cause}}
    const decisions = replayDeliveries(scope,[first,done,newer,stale,examples.at(-1)!])
    expect(decisions.map(r=>r.verdict)).toEqual(['Start','Complete','Ignore','Review','Start'])
    expect(decisions[3].reason).toContain('revision 4')
  }
})

it('requires review when the same revision changes eligibility or origin',()=>{
  const first=examples[0]
  for(const patch of [{eligible:false},{origin:'self' as const}]){
    const skipped={...first,delivery:{...first.delivery,...patch}}
    expect(replayDeliveries(scope,[skipped,first])[1].verdict).toBe('Review')
  }
})

it('keeps newer evidence seen while busy when an older run completes', () => {
  const [first,,done] = examples
  const incoming = {...first,delivery:{...first.delivery,version:4,current:4}}
  const stale = {...first,delivery:{...first.delivery,version:3,current:3}}
  expect(replayDeliveries(scope,[first,incoming,done,stale,incoming]).map(r=>r.verdict))
    .toEqual(['Start','Wait','Complete','Review','Start'])
})

it('does not let invalid or unrelated newer records block a qualifying case',()=>{
  const first=examples[0]
  for(const patch of [{schema:'wrong'},{allowed:false},{origin:'unknown' as const},{key:'OTHER'},
    {eligible:null},{current:9},{version:0},{instance:'other'}]){
    const invalid={...first,delivery:{...first.delivery,version:8,current:8,...patch}}
    expect(replayDeliveries(scope,[invalid,first])[1].verdict).toBe('Start')
  }
})

it('rejects a stale event even when the incoming evidence claims it is current', () => {
  const stale = {...examples[0],delivery:{...examples[0].delivery,version:1,current:1}}
  expect(replayDeliveries(scope,[examples[0],examples[2],stale])[2].verdict).toBe('Review')
})
