import { expect,it } from 'vitest'
import { invoiceImpact } from './invoice-impact'
import sample from '../../../samples/invoice-impact.json'

it('keeps 100 hours of capacity separate from payroll, cash spending and quality',()=>{
  const r=invoiceImpact(sample)
  expect(r.pooled?.grossCapacityHours).toBe(100)
  expect(r.status).toBe('Mixed')
  expect(r.cash.result).toMatchObject({currency:'USD',operatingReduction:0,investment:500,net:-500,roiPercent:-100})
  expect(r.cash.result?.costs.map(c=>c.delta)).toEqual([0,75,25,-100])
})
it('aggregates signed cash changes before calculating the return and keeps decimal precision',()=>{
  const example=structuredClone(sample)
  const second=structuredClone(example.sites[0])
  second.company='South'
  const a=second.before.versions[0].cash,b=second.after.versions[0].cash
  a.allocation='South-Jan'
  b.allocation='South-Mar'
  a.labor='12000.000001'
  b.labor='10000.000001'
  b.implementation='1000'
  example.sites.push(second)
  const {result}=invoiceImpact(example).cash
  expect(result).toMatchObject({operatingReduction:2000,investment:1500,net:500})
  expect(result?.roiPercent).toBeCloseTo(100/3)
})
it('suppresses cash results for incomplete, unreviewed, inconsistent or overflowing inputs',()=>{
  for(const patch of [{credits:null},{operations:undefined},{labor:null},{implementation:null},
    {licenses:null},{source:null},{basis:null},{reviewed:false},{allocation:'north-jan'},
    {currency:'CAD'},{labor:'9999999999'}]){
    const example=structuredClone(sample)
    Object.assign(example.sites[0].after.versions[0].cash,patch)
    const r=invoiceImpact(example)
    expect(r.cash.result).toBeNull()
    expect(r.status).toBe('Mixed')
  }
  const shifted=structuredClone(sample)
  Object.assign(shifted.sites[0].after.versions[0],{cases:999,eligible:999})
  expect(invoiceImpact(shifted).cash.result).toBeNull()
})
it('respects a late correction without reusing a previous cash statement or dividing by zero',()=>{
  const example=structuredClone(sample)
  const versions=example.sites[0].after.versions
  const correction={...structuredClone(versions[0]),version:2,recorded:'2026-05-02T12:00:00Z'}
  versions.push(correction)
  correction.cash.implementation='0'
  expect(invoiceImpact(example).cash.result).toMatchObject({roiPercent:null,net:0})
  Object.assign(correction,{cash:undefined})
  expect(invoiceImpact(example).cash.result).toBeNull()
  expect(invoiceImpact(example).pooled?.breach).toBe(true)
})
