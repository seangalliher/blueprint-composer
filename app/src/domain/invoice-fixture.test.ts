import { expect, it } from 'vitest'
import { invoiceFixture } from './invoice-fixture'

it('pins the reviewed sandbox example to the US Missing evidence case and its independent marker expectation',()=>{
  expect(invoiceFixture()).toEqual({
    version:1,source:'composer-invoice-examples/1',seed:1,
    vendor:'DEMO-V-1',order:'DEMO-PO-1-3',invoice:'DEMO-INV-1-3',
    item:'Brake assemblies',quantity:10,unitMinor:2500,totalMinor:25000,currency:'USD',
    marker:'PBC TEST DEMO-INV-1-3',expected:'absent',
  })
})
