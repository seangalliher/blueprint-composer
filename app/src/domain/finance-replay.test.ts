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
    'Start','Wait','Ignore','Review','Ignore','Ignore','Review','Review','Review','Ignore','Start',
  ])
})

it('partitions a shared invoice key by explicitly selected companies', () => {
  const shared = rehearsalScope({...plan,scope:'Named legal entities',company:'North, South'})
  if (!shared.entities) throw Error(shared.error)
  expect(replayDeliveries(shared,sampleDeliveries(shared))[5].verdict).toBe('Start')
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

it('rejects a stale event even when the incoming evidence claims it is current', () => {
  const stale = {...examples[0],delivery:{...examples[0].delivery,version:1,current:1}}
  expect(replayDeliveries(scope,[{...examples[0],finish:true},stale])[1].verdict).toBe('Review')
})
