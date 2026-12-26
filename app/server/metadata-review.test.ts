import {expect,it} from 'vitest'
import {beginMetadataReview} from './metadata-review'

const request=crypto.randomUUID()
const target={tenant:'demo',principal:'reviewer',workspace:'local',environment:'test',
  company:'north',process:'invoice',revision:1,step:'check',request}
const contract={provider:'Dataverse',server:'fixture',version:'synthetic',tool:'search',
  inputShape:'example-table-input',outputShape:'example-table-output'}
const permit={target,contract,purpose:'metadata',issued:'2026-05-01T12:00:00Z',expires:'2026-05-01T12:05:00Z'}
const current={target,contract,permitted:true}
const at=Date.parse(permit.issued)
const table={id:'demo_invoice',label:'Invoices',kind:'table'}
const page={request,cursor:null,next:null,truncated:false,items:[table]}
const begin=()=>beginMetadataReview(permit,current,at)!
it('declines unreviewed names and legacy search contracts even if the tool name matches',()=>{
  expect(beginMetadataReview(undefined,current,at)).toBeUndefined()
  for(const key of Object.keys(contract)) {
    const changed={...contract,[key]:'legacy'}
    expect(beginMetadataReview(permit,{...current,contract:changed},at)).toBeUndefined()
  }
  for(const tool of ['search_data','data_find_entities','data_find_entities_sql','ListRecords','fetch','describe_table']){
    const bad={...contract,tool}
    expect(beginMetadataReview({...permit,contract:bad},{...current,contract:bad},at)).toBeUndefined()
  }
  expect(beginMetadataReview({...permit,purpose:'data'},current,at)).toBeUndefined()
  expect(beginMetadataReview(permit,{...current,permitted:false},at)).toBeUndefined()
})
it('discards staged candidates on denial, identity changes, expiry, malformed rows or repeated cursors',()=>{
  for(const k of Object.keys(target)){
    const stage=begin()
    expect(stage.accept({...page,next:'second'},current,at)).toEqual({state:'more',cursor:'second'})
    const changed={...current,target:{...target,[k]:k==='revision'?2:crypto.randomUUID()}}
    expect(stage.accept({...page,cursor:'second'},changed,at)).toEqual({state:'unavailable'})
    expect(stage.accept({...page,cursor:'second'},current,at)).toEqual({state:'unavailable'})
  }
  for(const patch of [{next:'second'},{cursor:'wrong'},{request:crypto.randomUUID()},
    {items:[{...table,record:{amount:100}}]},{items:[{...table,label:'Other'}]},
    {items:Array(101).fill(table)},{items:[{...table,kind:'entity'}]},{content:'payload'}]) {
    const stage=begin()
    stage.accept({...page,next:'second'},current,at)
    expect(stage.accept({...page,cursor:'second',...patch},current,at)).toEqual({state:'unavailable'})
  }
  for(const time of [NaN,at-1,Date.parse(permit.expires)])
    expect(begin().accept(page,current,time)).toEqual({state:'unavailable'})
  const limited=begin()
  limited.accept({...page,next:'second'},current,at)
  expect(limited.accept({...page,cursor:'second'},{...current,permitted:false},at)).toEqual({state:'unavailable'})
})
it('distinguishes logical identities and marks incomplete results, even with zero visible candidates',()=>{
  const second={...table,id:'demo_ap_invoice'}
  const read=begin()
  read.accept({...page,next:'two'},current,at)
  const result=read.accept({...page,cursor:'two',items:[table,second]},current,at+1)
  expect(result).toMatchObject({state:'review',candidates:[table,second],source:{provider:'Dataverse'}})
  expect(JSON.stringify(result)).not.toContain('reviewer')
  expect(read.accept(page,current,at+1)).toEqual({state:'unavailable'})
  expect(begin().accept({...page,truncated:true,items:[]},current,at)).toMatchObject({state:'partial',candidates:[]})
  const capped=begin()
  for(let i=0;i<10;i++)expect(capped.accept({...page,cursor:i?String(i):null,next:String(i+1)},current,at).state)
    .toBe(i===9?'partial':'more')
})
it('restricts single-object reads to one explicitly selected metadata identity',()=>{
  for(const [provider,tool,kind,single] of [
    ['Dataverse','describe','table',true],['ERP','data_get_entity_metadata','entity',true],
    ['ERP','data_find_entity_type','entity',false],['FinOpsConnector','GetTables','entity',false],
  ] as const){
    const pin={...contract,provider,tool}
    const available={...current,contract:pin}
    const start=(selection?:string)=>beginMetadataReview({...permit,contract:pin,selection:selection?{id:selection,kind}:undefined},available,at)
    expect(start(single?undefined:table.id)).toBeUndefined()
    const staged=()=>start(single?table.id:undefined)!
    const result=staged().accept({...page,items:[{...table,kind}]},available,at)
    expect(result.state).toBe('review')
    if(single && provider==='Dataverse')
      expect(staged().accept({...page,items:[{...table,kind:'app'}]},available,at).state).toBe('unavailable')
    if(single)expect(staged().accept({...page,items:[{...table,kind,id:'other'}]},available,at).state).toBe('unavailable')
  }
})
