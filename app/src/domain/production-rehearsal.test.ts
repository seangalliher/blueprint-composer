import { it, expect } from 'vitest'
import { generateExamples, standard, quantities } from './invoice-examples'
import { productionRehearsal } from './production-rehearsal'

it('protects service reservations even after a planner requests more supply',()=>{
  for (const scale of Object.keys(quantities) as (keyof typeof quantities)[]) {
    const row=generateExamples({...standard,scale}).rows[0]
    const lot=quantities[scale]/10
    for (const decided of [false,true]) {
      expect(productionRehearsal(row,'Manufacturing',decided)).toMatchObject({
        available:4*lot,shortage:lot,reserved:2*lot,onHand:6*lot,requested:decided?lot:0,
      })
    }
  }
})
it('keeps a matched ingredient delivery short until quality release',()=>{
  const pack=generateExamples({...standard,industry:'Process manufacturing',specialty:'Food and beverage'})
  const initial=JSON.stringify(pack)
  const row=pack.rows[0]
  expect(productionRehearsal(row,'Process manufacturing',false)).toMatchObject({available:8,required:9,blocked:2,shortage:1})
  expect(productionRehearsal(row,'Process manufacturing',true)).toMatchObject({available:10,blocked:0,shortage:0})
  expect(JSON.stringify(pack)).toBe(initial)
  for (const other of pack.rows.slice(1)) expect(()=>productionRehearsal(other,'Process manufacturing',true)).toThrow()
})
