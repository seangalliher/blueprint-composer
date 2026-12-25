import { it, expect } from 'vitest'
import { generateExamples, standard, readExamples, quantities, industries, regions } from './invoice-examples'
import { warehouseRehearsal } from './warehouse-rehearsal'

it('separates quantity matching from available inventory across warehouse samples',()=>{
  const industry='Wholesale distribution'
  for (const specialty of Object.keys(industries[industry]))
    for (const scale of Object.keys(quantities) as (keyof typeof quantities)[])
      for (const region of Object.keys(regions) as (keyof typeof regions)[]) {
        const pack=generateExamples({...standard,industry,specialty,scale,region,seed:999999})
        const saved=JSON.stringify(pack)
        const row=pack.rows[1]
        const units=quantities[scale]
        const gap=units/5
        expect(warehouseRehearsal(row,'At the dock')).toMatchObject({short:gap,outstanding:gap,quantityMatch:false,varianceMinor:gap*row.order.unitMinor})
        expect(warehouseRehearsal(row,'In inspection')).toMatchObject({short:gap,held:gap,outstanding:0,quantityMatch:true,varianceMinor:0})
        expect(warehouseRehearsal(row,'Released')).toMatchObject({short:0,available:units,quantityMatch:true})
        expect(pack).toEqual(readExamples(saved))
      }
})
it('requires matching documents and an actual short receipt',()=>{
  const pack=generateExamples(standard)
  for (const row of pack.rows.filter((_,i)=>i!==1)) expect(()=>warehouseRehearsal(row,'Released')).toThrow()
  const row=pack.rows[1]
  expect(()=>warehouseRehearsal({...row,invoice:{...row.invoice,order:'different'}},'Released')).toThrow()
})
