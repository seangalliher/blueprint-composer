import { expect, it } from 'vitest'
import { roomResult } from './room-result'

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
