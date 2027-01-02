import { describe, expect, it } from 'vitest'
import { libraryLocation, libraryTiles } from './library-areas'
import { catalogRelease } from './catalog-coverage'

const row = {area:'Source to pay', group:'Manage accounts payable', name:'Process supplier invoices',
  id:'75.50.020.000', products:'Finance', scenarios:[]}
const design = {id:'local-copy',domain:'Finance', bpc:{bpcAreaTitle:row.area,
  bpcSequenceId:row.id,bpcAreaId:'source-to-pay',bpcRelease:catalogRelease}}

describe('Library process map',()=>{
  it('matches current sequence IDs and curated starters, without rebinding an earlier release',()=>{
    const location={area:row.area,group:row.group}
    expect(libraryLocation(design,[row])).toEqual(location)
    expect(libraryLocation({id:'invoice-exception-triage',domain:'Finance'},[row])).toEqual(location)
    expect(libraryLocation({...design,bpc:{...design.bpc,bpcRelease:'2026-10'}},[row]).group).toBeUndefined()
  })
  it('counts area-only designs once and never counts a reference as a blueprint',()=>{
    const designs=[{area:row.area},libraryLocation(design,[row])]
    const rows=[row,{...row,id:'10.10.010.000',group:'Other area'}]
    expect(libraryTiles(designs,rows,'',false)).toEqual([{name:row.area,blueprints:2,references:2}])
    expect(libraryTiles(designs,rows,row.area,false)).toEqual([
      {name:row.group,blueprints:1,references:1},{name:'Other area',blueprints:0,references:1}])
    expect(libraryTiles([],[],'',true).map(t=>t.name)).toContain('Record to report')
    expect(libraryTiles([],[],'',false)).toEqual([])
  })
})
