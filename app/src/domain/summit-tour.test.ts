import {readFileSync} from 'node:fs'
import {beforeAll,expect,it} from 'vitest'
import {validateBlueprint} from './blueprint'
import {readExample,type CompanyExample} from './company-example'
import {summitTour} from './summit-tour'
import {companyFloors} from '../ui/company-floors'

let example:CompanyExample
beforeAll(async()=>{
  example=await readExample(readFileSync('../samples/company-models/summit-pumps.blueprint.json','utf8'))
})
it('gives every process its own valid design and room without changing the shared collection',()=>{
  const tour=summitTour(example)!
  const designs=tour.rooms.map(r=>r.design)
  for(const design of designs)expect(validateBlueprint(design).errors).toEqual([])
  const floors=companyFloors(tour.areas,tour.rooms,new Set(tour.rooms.map(r=>r.id)),designs)
  expect(floors.map(f=>[f.name,f.rooms.map(r=>r.id)])).toEqual([
    ['Operations',['verify-split']],['Finance',['resolve']],['Leadership',['review-effort']],
  ])
  expect(tour.finance.design).toBe(example.source.sources[0].pack.blueprints[0])
  expect(tour.at('decision').step).toBe('invoice-approval')
  expect(tour.at('proposed').step).toBe('invoice-explain')
  expect(tour.at('slip').room).toBe(tour.dock)
  expect(tour.at('recorded').route?.to).toBe('resolve')
  expect(tour.at('unresolved').step).toBe('investigate')
  expect(tour.at('retained').route?.to).toBe(tour.leaders.id)
})
it('follows IDs across layout changes and refuses mismatched versions',()=>{
  const tour=summitTour({...example,firstArea:'finance'})!
  expect(tour.areas[0]).toBe('Finance')
  expect(tour.at('hold').route?.to).toBe(tour.dock.id)
  expect(summitTour({...example,source:{...example.source,digest:'unknown'}})).toBeUndefined()
  const broken=structuredClone(example)
  broken.source.model.collections[0].steps=[]
  expect(summitTour(broken)).toBeUndefined()
})
