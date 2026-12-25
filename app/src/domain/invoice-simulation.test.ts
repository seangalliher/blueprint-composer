import { expect, it } from 'vitest'
import { simulateTolerance } from './invoice-simulation'

it('compares the same invoices against both limits, including the cent on either side',()=>{
  const run = simulateTolerance('2%','1%')!
  expect(run.broken).toBe(0)
  expect(run.rows).toHaveLength(13)
  expect(run.rows.filter(r=>r.changed).map(r=>r.title)).toEqual([
    '$101.50 invoice','Lower invoice price','$101.01 invoice','$101.99 invoice','$102.00 invoice',
  ])
  expect(run.rows.find(r=>r.title==='Prior posting')!.next.route).toBe('AP - check prior posting')
  expect(run.rows.find(r=>r.title==='No receipt')!.next.route).toBe('Receiving - reconcile quantities')
  expect(run.rows.find(r=>r.title==='At $100 on the line')!.next.route).toBe('AP - routine review')
  expect(run.rows.find(r=>r.title==='Over $100 on the line')!.next.route).toBe('Buyer - verify price')
  expect(simulateTolerance('2%','2%')!.changed).toBe(0)
  expect(simulateTolerance('1%','2%')!.changed).toBe(run.changed)
})
it('uses exact decimal boundaries and refuses to silently guess a policy',()=>{
  for(const term of ['','2','1.%','-1%','1.001%','100.01%','1% or $10','2e1%','1,5%']) {
    expect(simulateTolerance(term,'2%')).toBeUndefined()
    expect(simulateTolerance('1%',term)).toBeUndefined()
  }
  for(const source of ['0%','0.01%','1.49%','1.50%','100%']) {
    expect(simulateTolerance(source,' 1.50 % ')?.broken).toBe(0)
  }
  const example = simulateTolerance('1.50%','1.49%')!.rows.find(r=>r.title==='$101.50 invoice')!
  expect(example.previous.route).toBe('AP - routine review')
  expect(example.next.route).toBe('Buyer - verify price')
})
