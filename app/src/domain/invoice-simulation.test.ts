import { expect, it } from 'vitest'
import { compareInvoiceImport, simulateTolerance } from './invoice-simulation'

it('exposes both changes to a local proposal and differences from the company on one suite',()=>{
  const result=compareInvoiceImport('3%','1%','2%')!
  expect(result).toMatchObject({same:false,override:true,broken:false,changed:5,sourceChanged:3})
  expect(result.rows).toHaveLength(16)
  expect(result.rows[0]).toMatchObject({title:'$101.50 invoice',changed:true,sourceChanged:false,
    local:'Buyer - verify price',source:'AP - routine review',incoming:'AP - routine review'})
  expect(result.rows.find(r=>r.title==='$102.01 invoice')).toMatchObject({
    changed:false,sourceChanged:true,source:'AP - routine review',incoming:'Buyer - verify price'})
  for(const title of ['No receipt','Prior posting','Over $100 on the line'])
    expect(result.rows.find(r=>r.title===title)).toMatchObject({changed:false,sourceChanged:false})
})

it('blocks ambiguous limits and recognizes equivalent proposals without rewriting them',()=>{
  for(const bad of ['','3% or $10','1.234%','-1%']){
    expect(compareInvoiceImport('2%',bad,'1%')).toBeUndefined()
    expect(compareInvoiceImport(bad,'2%','1%')).toBeUndefined()
    expect(compareInvoiceImport('1%','2%',bad)).toBeUndefined()
  }
  expect(compareInvoiceImport('1%',' 2.00 % ','2%')).toMatchObject({same:true,changed:0})
  expect(compareInvoiceImport('0%','0.00%','100%')).toMatchObject({override:false,broken:false})
  const near=compareInvoiceImport('1.49%','1.50%','1.51%')!
  expect(new Set(near.rows.map(r=>r.title)).size).toBe(near.rows.length)
  expect(near.rows.find(r=>r.title==='$101.51 invoice')).toMatchObject({changed:true,sourceChanged:true})
})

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
