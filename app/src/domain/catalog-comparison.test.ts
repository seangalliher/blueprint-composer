import { expect,it } from 'vitest'
import type { CatalogEntry, CatalogParseResult } from './catalog'
import { compareCatalog } from './catalog-comparison'

const id='75.50.020.000', other='75.50.030.000'
const base=[id,other].map(id=>({id,name:'Review',area:'Finance',group:'AP',scenarios:[],products:''}))
const row=(id:string,title='Review',status='Active',parentId:string|null=null):CatalogEntry=>({
  id,title,status,parentId,row:2,level:null,products:[],referenceUrls:[],
})
const file=(...entries:CatalogEntry[]):CatalogParseResult=>({entries,sheetName:'Data',issues:[],sourceKind:'uploaded-catalog'})
const designs=['2026-11','2026-10'].map(bpcRelease=>({name:'Private review',version:3,bpc:{
  bpcSequenceId:id,bpcRelease,bpcAreaId:'finance',bpcAreaTitle:'Finance',
}}))

it('keeps titles separate by stable process ID and never rewrites a pinned local revision',()=>{
  const snapshot=structuredClone(designs)
  const result=compareCatalog(base,file(row(id,'Changed'),row('60.50.020.000')),designs)
  expect(result.map(r=>[r.id,r.kind])).toEqual([[id,'Revised'],['60.50.020.000','New'],[other,'Missing']])
  expect(result[0].linked).toEqual([designs[0]])
  expect(designs).toEqual(snapshot)
  expect(compareCatalog(base,file(row(id),row(other,'Review','2 - Retired')),[]).map(r=>r.kind)).toEqual(['Inactive','Same title'])
})
it('flags conflicts, including duplicates removed by the workbook parser',()=>{
  const f=file(row(id),row(id))
  f.duplicateIds=[other]
  expect(compareCatalog(base,f,[]).map(r=>r.kind)).toEqual(['Conflict','Conflict'])
  expect(compareCatalog(base,file(row(id,'Review','Active','unknown')),[])[0].kind).toBe('Conflict')
})
it('reviews parent title changes and avoids interpreting empty or non-process extracts as a retirement',()=>{
  const group='75.50.000.000'
  expect(compareCatalog(base,file(row(group,'Updated'),row(id,'Review','Active',group)),[])[0].kind).toBe('Revised')
  for(const f of [file(),file(row(group)),file(row('75.50.020.001'))])expect(compareCatalog(base,f,[])).toEqual([])
})
