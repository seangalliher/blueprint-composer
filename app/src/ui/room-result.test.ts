import { expect, it } from 'vitest'
import { roomPeriod, roomResult } from './room-result'

const review={reading:95,aligned:true,reasons:[],target:{metric:'Quality',period:'January',baseline:90,target:95}}

it('compares a reviewed reading in the direction of the target',()=>{
  expect(roomResult(review,true)).toBe('Target met')
  expect(roomResult({...review,reading:94},true)).toBe('Target missed')
  const decrease={...review,target:{...review.target,baseline:100}}
  expect(roomResult({...decrease,reading:94},true)).toBe('Target met')
  expect(roomResult({...decrease,reading:96},true)).toBe('Target missed')
  expect(roomResult({...review,reading:96,target:{...review.target,baseline:95}},true)).toBe('Direction unspecified')
})

it('withholds a verdict when scope, evidence or the reading is missing',()=>{
  expect(roomResult(review,false)).toBeUndefined()
  expect(roomResult({...review,aligned:false},true)).toBeUndefined()
  expect(roomResult({...review,reasons:['Simulated cases']},true)).toBeUndefined()
  expect(roomResult({...review,reading:null},true)).toBeUndefined()
})

const closed=Date.parse('2026-03-01T00:00:00Z')
const january={context:'Scope confirmed at review',review:{...review,reading:91,start:'2026-01-01',end:'2026-01-31'}}
const february={context:january.context,review:{...review,start:'2026-02-01',end:'2026-02-28'}}

it('uses the latest reporting period even if the older miss was reviewed last',()=>{
  expect(roomPeriod([{reports:[january]}],closed)?.missed).toBe(true)
  for(const reports of [[january,february],[february,january]]){
    expect(roomPeriod([{reports}],closed)).toEqual({start:'2026-02-01',end:'2026-02-28',missed:false})
  }
  const miss={...february,review:{...february.review,reading:94}}
  expect(roomPeriod([{reports:[february]},{reports:[miss]}],closed)?.missed).toBe(true)
  expect(roomPeriod([{reports:[february,miss]}],closed)).toBeUndefined()
})

it('keeps the model neutral for gaps, different periods, incomplete or unconfirmed reviews',()=>{
  for(const reports of [[],[january],[{...february,context:'Context only'}],
    [{...february,review:{...february.review,start:'2026-02-02'}}]]){
    expect(roomPeriod([{reports:[february]},{reports}],closed)).toBeUndefined()
  }
  expect(roomPeriod([{reports:[january,february]}],closed-1)).toBeUndefined()
  expect(roomPeriod([],closed)).toBeUndefined()
})
