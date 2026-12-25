import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readExamples, route } from '../src/domain/invoice-examples'
import { cases } from '../src/domain/invoice-replay'
import { warehouseRehearsal } from '../src/domain/warehouse-rehearsal'
import { productionRehearsal } from '../src/domain/production-rehearsal'

const directory=new URL('../../samples/invoice-packs/',import.meta.url)
const read=(name:string)=>readFileSync(new URL(name,directory),'utf8').replaceAll('\r\n','\n')

it('reproduces every documented pack from the bundled skill without extra fields or files',()=>{
  const guide=read('README.md')
  const seeds=new Set<number>()
  for(const file of readdirSync(directory,{withFileTypes:true})) {
    expect(file.isFile()).toBe(true)
    if(file.name==='README.md') continue
    expect(file.name).toMatch(/^[a-z]+(-[a-z]+)*\.json$/)
    expect(guide).toContain(']('+file.name+')')
    const raw=read(file.name)
    const pack=readExamples(raw)
    expect(raw).toBe(JSON.stringify(pack,null,2))
    expect(pack).toMatchObject({format:'composer-invoice-examples/1',license:'Apache-2.0',author:'Blueprint Composer contributors'})
    expect(pack.rows.map(route)).toEqual(cases)
    expect(seeds.has(pack.config.seed)).toBe(false)
    seeds.add(pack.config.seed)
  }
})

it('distinguishes a matching invoice from available material in each starter',()=>{
  const warehouse=readExamples(read('warehouse-shortage.json')).rows[1]
  expect(warehouseRehearsal(warehouse,'At the dock')).toMatchObject({outstanding:2,short:2})
  expect(warehouseRehearsal(warehouse,'In inspection')).toMatchObject({quantityMatch:true,short:2})
  expect(warehouseRehearsal(warehouse,'Released').short).toBe(0)
  const batch=readExamples(read('ingredient-hold.json')).rows[0]
  expect(productionRehearsal(batch,'Process manufacturing',false)).toMatchObject({shortage:1,blocked:2})
  expect(productionRehearsal(batch,'Process manufacturing',true).shortage).toBe(0)
  const shop=readExamples(read('assembly-reservation.json')).rows[0]
  expect(productionRehearsal(shop,'Manufacturing',true)).toMatchObject({available:4,reserved:2,requested:1,shortage:1})
})
