import { expect, it } from 'vitest'
import { generateExamples, industries, quantities, readExamples, regions, route, standard, type Settings } from './invoice-examples'
import { cases, replay } from './invoice-replay'
import { modes } from './invoice-redesign'
import { getSeedBlueprints } from './seeds'

it('round trips each industry, specialty, currency and scale with linked synthetic documents', () => {
  for(const industry of Object.keys(industries) as Settings['industry'][])
    for(const specialty of Object.keys(industries[industry]))
      for(const region of Object.keys(regions) as Settings['region'][])
        for(const scale of Object.keys(quantities) as Settings['scale'][]) {
          const config = {industry,specialty,region,scale,seed:999999}
          const pack = generateExamples(config)
          expect(readExamples(JSON.stringify(pack))).toEqual(generateExamples(config))
          expect(pack.rows.map(route)).toEqual(cases)
          expect(new Set(pack.rows.map(r=>r.invoice.id)).size).toBe(6)
          for(const {order,receipt,invoice} of pack.rows) {
            expect(order.vendor).toBe(pack.vendor.id)
            expect(invoice.order).toBe(order.id)
            expect(invoice.vendor).toBe(order.vendor)
            expect(order.totalMinor).toBe(order.quantity*order.unitMinor)
            expect(invoice.totalMinor).toBe(invoice.quantity*order.unitMinor)
            if(receipt) {
              expect(receipt.order).toBe(order.id)
              expect(order.date < receipt.date && receipt.date < invoice.date).toBe(true)
            }
          }
        }
})

it('refuses unknown content, unsupported versions and tampered evidence',()=>{
  const pack=generateExamples(standard)
  for (const change of [
    {format:'v2'}, {tenant:'other'}, {config:{...standard,seed:0}},
    {config:{...standard,specialty:'Residential'}},{config:{...standard,seed:2}},
    {rows:pack.rows.slice(1)}, {rows:pack.rows.toReversed()},
  ]) expect(()=>readExamples(JSON.stringify({...pack,...change}))).toThrow()
  for (const key of ['order','date','vendor','totalMinor','quantity','id']) {
    const copy=structuredClone(pack)
    Object.assign(copy.rows[1].invoice,{[key]:'changed'})
    expect(()=>readExamples(JSON.stringify(copy))).toThrow()
  }
  expect(()=>readExamples(' '.repeat(65000))).toThrow()
})

it('routes the six evidence sets through all three designs and scales the shortage',()=>{
  const b=getSeedBlueprints().find(v=>v.id==='invoice-exception-triage')!
  const examples=generateExamples({...standard,scale:'Medium'})
  for (const mode of modes) {
    for(const row of examples.rows) {
      const path=replay(b,mode,route(row),undefined,undefined,{ordered:row.order.quantity,received:row.receipt?.quantity??0})
      const result=path.at(-1)!.title
      if(row.receipt?.quantity===80) {
        expect(path.some(f=>f.title.includes(mode==='Prevention'?'80 received against 100':'shortage of 20 units'))).toBe(true)
      }
      expect(result).toMatch({
        Matched:/Approved for a draft/, Duplicate:/no second note/, Rejected:/Rejected/,
        'Short receipt':/Receiving/, 'Missing evidence':/Receiving/, 'Timed out':/escalate/,
      }[route(row)])
    }
  }
})
