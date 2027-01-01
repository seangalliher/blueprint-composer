import {expect,it} from 'vitest'
import {suggestCompany} from './company-match'

it('uses activities before location, warehouse space or ERP name',()=>{
  expect(suggestCompany('Ohio pump manufacturer. We assemble parts and warehouse pumps. Dynamics 365 Finance.')).toEqual(['Manufacturing'])
  expect(suggestCompany('We resell complete pumps and do not assemble them')).toEqual(['Wholesale distribution'])
  expect(suggestCompany('We blend ingredients in batches')).toEqual(['Process manufacturing'])
  expect(suggestCompany('Set up a ledger')).toEqual(['Core Finance'])
})
it('offers alternatives when ambiguous and clears irrelevant suggestions',()=>{
  expect(suggestCompany('Pump factory')).toEqual(['Manufacturing','Process manufacturing'])
  expect(suggestCompany('We assemble and resell pumps')).toEqual(['Manufacturing','Wholesale distribution'])
  expect(suggestCompany('')).toEqual([])
  expect(suggestCompany('A small law firm')).toEqual([])
})
