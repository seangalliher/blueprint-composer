import { expect, it } from 'vitest'
import { compareBuyerLoad, exampleBatch, sampleLimit } from './buyer-load'
import { exampleLine } from './invoice-rehearsal'

it('compares the same sample under both controls, including the line cap and receipt priority', () => {
  const report = compareBuyerLoad(exampleBatch, '15', '60.00')!
  expect(report.standard).toEqual({ count:2, time:30, cents:3000 })
  expect(report.strict).toEqual({ count:4, time:60, cents:6000 })
  expect(report.extra).toEqual({ count:2, time:30, cents:3000 })
  expect(report.cases.filter(row => row.standard !== row.strict)).toHaveLength(2)
  expect(report.cases[5].strict).toContain('Receiving')
  expect(report.cases[6].strict).toContain('prior posting')
})

it('counts independent repeated invoices and rounds money once per estimate', () => {
  expect(compareBuyerLoad([exampleLine,exampleLine], '1','1')?.extra.cents).toBe(3)
  expect(compareBuyerLoad([exampleLine], '1','0')?.extra.cents).toBe(0)
  expect(compareBuyerLoad([exampleLine], '1','0.30')?.extra.cents).toBe(1)
})

it('keeps omitted and invalid assumptions unknown and never silently drops a bad invoice', () => {
  for (const value of ['', '-1', '1e3', '1.005', '1000000']) {
    expect(compareBuyerLoad(exampleBatch,value,'60')?.extra.time).toBeUndefined()
    expect(compareBuyerLoad(exampleBatch,'10',value)?.extra.cents).toBeUndefined()
  }
  expect(compareBuyerLoad(exampleBatch,'0','50')?.extra.cents).toBeUndefined()
  expect(compareBuyerLoad([], '1', '1')).toBeUndefined()
  expect(compareBuyerLoad(Array(sampleLimit+1).fill(exampleLine),'1','1')).toBeUndefined()
  expect(compareBuyerLoad([exampleLine,{...exampleLine,received:''}],'1','1')).toBeUndefined()
})
