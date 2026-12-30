import {expect,it} from 'vitest'
import {compareCatalog,filterEvents,sameCatalogSelection,type FinanceStart,type PayablesCatalog} from './payables-catalog'

const catalog:PayablesCatalog={
  instance:'west.operations.dynamics.com',category:'Accounts payable',
  events:[{value:'Matched',displayName:'Invoice matched'},{value:'Posted',displayName:'Invoice posted'}],
  event:'Matched',companies:['demo','north','east'],
}
const plan:FinanceStart={kind:'finance',instance:'WEST.operations.dynamics.com',category:'Accounts payable',
  event:'Matched',company:'DEMO,North',scope:'Named legal entities',caseKey:'Company and invoice',
  filter:'Pending only',payloadVersion:'v2'}

it('compares exact IDs and all requested codes without treating a catalog as a payload check',()=>{
  const match=compareCatalog(plan,catalog,'Matched')
  expect(match.instance).toBe('Host matches.')
  expect(match.event).toBe('Selected ID matches.')
  expect(match.scope).toContain('DEMO, NORTH')
  expect(match.scope).not.toContain('EAST')
  expect(match.filter).toContain('unverified')
  expect(match.payload).toContain('unverified')
  expect(compareCatalog({...plan,company:'DEMO, South, WEST'},catalog,'Matched').scope)
    .toBe('Not returned for this selection · SOUTH, WEST')
  expect(compareCatalog({...plan,scope:'One legal entity'},catalog,'Matched').scope).toContain('Choose a scope')
  expect(compareCatalog({...plan,company:'Demo,demo'},catalog,'Matched').scope).toContain('distinct')
})
it('never reports draft coverage for another instance, category or event',()=>{
  for(const patch of [{event:'Posted'},{event:'Invoice matched'},{category:'Receivables'},
    {instance:'Training'},{instance:undefined},{event:''}]){
    const draft=compareCatalog({...plan,...patch},catalog,'Matched')
    expect(draft.scope).toContain('Draft coverage unconfirmed')
    expect(draft.scope).not.toContain('DEMO')
  }
  expect(compareCatalog(plan,{...catalog,event:'Posted'},'Posted').scope).toContain('event ID')
  expect(compareCatalog(plan,catalog,'Matched').scope).toContain('All proposed codes listed')
})

it('accepts reordering but refuses changed event identities on the company read',()=>{
  const selected=catalog.events[0]
  expect(sameCatalogSelection(catalog,{...catalog,events:[...catalog.events].reverse()},'Matched')).toBe(true)
  for(const change of [{instance:'east'},{category:'Something else'},{event:'Posted'},{event:undefined},
    {events:[]},{events:[selected,selected]},{events:[{...selected,displayName:'Invoice posted'}]}]){
    expect(sameCatalogSelection(catalog,{...catalog,...change},'Matched')).toBe(false)
  }
  expect(sameCatalogSelection({...catalog,events:[]},catalog,'Matched')).toBe(false)
})

it('keeps ID and label matches separate, including duplicate display names',()=>{
  const label={...plan,event:'Invoice matched'}
  expect(compareCatalog(label,catalog,'Matched').event).toContain('Display name only')
  expect(compareCatalog(label,{...catalog,events:catalog.events.map(e=>({...e,displayName:label.event}))},'Matched').event)
    .toContain('Several events')
  expect(compareCatalog({...plan,event:'matched'},catalog,'Matched').event).toContain('not listed')
  expect(compareCatalog(plan,catalog,'Posted').event).toContain('differs')
  expect(compareCatalog(plan,catalog,'').event).toContain('ID listed')
})
it('never carries returned companies across a changed or absent selection',()=>{
  for(const id of ['','Posted','Unlisted'])expect(compareCatalog(plan,catalog,id).scope).not.toContain('DEMO')
  expect(compareCatalog(plan,{...catalog,companies:[]},'Matched').scope).toContain('unknown')
  expect(compareCatalog(plan,{...catalog,companies:undefined},'Matched').scope).toContain('Check legal entities')
})
it('filters only the visible choices without removing candidates from the catalog',()=>{
  expect(filterEvents(catalog,' invoice ')).toEqual(catalog.events)
  expect(filterEvents(catalog,'POST')).toEqual([catalog.events[1]])
  expect(filterEvents(catalog,'[')).toEqual([])
  expect(compareCatalog(plan,catalog,'Matched').event).toBe('Selected ID matches.')
})
