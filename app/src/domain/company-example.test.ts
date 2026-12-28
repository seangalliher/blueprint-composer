import {readFileSync} from 'node:fs'
import {it,expect} from 'vitest'
import {canonicalJson,portableHash} from './process-packs.js'
import {encodeExample,readExample} from './company-example.js'
import {capacity} from './summit-scenario.js'

const read=(name:string)=>readFileSync('../samples/company-models/'+name+'.json','utf8')
const release=read('summit-pumps.blueprint')
const original={manifest:JSON.parse(read('summit-pumps')),collection:JSON.parse(read('invoice-collection-r2')),
  scenario:JSON.parse(read('summit-scenario'))}

it('reproduces the exact reference company from its three public inputs',async()=>{
  expect(await encodeExample(original,null,'summit')).toBe(release)
  expect(await portableHash(release)).toBe('sha256:e3305a82eeb33c75562c3ebdbd08ee5364cb4bc4d86a91668ba30b984e3e6572')
  const first=await readExample(release)
  expect(first.defaults).toEqual(first.values)
  const changes={...first.values,company:'Summit East',manual:150}
  const copy=await readExample(await encodeExample(first.original,changes,'discrepancy-analyst'))
  expect(copy.selected).toBe('discrepancy-analyst')
  expect(copy.values).toEqual(changes)
  expect(copy.digest).not.toEqual(first.digest)
  expect(copy.source).toEqual(first.source)
  expect(copy.data).toEqual(first.data)
  expect(copy.defaults).toEqual(first.defaults)
  expect(capacity(copy.data,100,true).limit).toBe(120)
  expect(await encodeExample(copy.original,null,'summit')).toBe(release)
})

it('rejects inconsistent files even if a sender recalculates the payload digest',async()=>{
  const base=await readExample(release)
  for(const patch of [
    {selected:'not-real'},{private:'data'},
    {original:{...original,scenario:{...original.scenario,ordered:42}}},
    {original:{...original,manifest:{...original.manifest,author:'Different'}}},
    {original:{...original,collection:{...original.collection,revision:9}}},
    ...[{manual:0},{current:1.5},{assisted:100001},{company:'https://example.org'},
      {company:'a@b.com'},{approval:true},{evidence:'private'},{connectionId:'private'}]
      .map(values=>({variant:{...base.defaults,...values}})),
  ]){
    const file=JSON.parse(release)
    Object.assign(file.payload,patch)
    file.digest=await portableHash(canonicalJson(file.payload))
    await expect(readExample(JSON.stringify(file))).rejects.toThrow()
  }
  await expect(readExample(release.replace('"selected":"summit"','"selected":"finance"'))).rejects.toThrow()
  await expect(readExample(release.replace('summit-example/v1','summit-example/v2'))).rejects.toThrow()
})
