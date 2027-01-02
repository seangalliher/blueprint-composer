import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { erpSession } from './erp-mcp.js'
import { checkInvoiceCollisions, readVisibility, readPrerequisites, reviewInvoiceRecords } from './erp-read.js'

const scope={id:randomUUID(),version:1,entity:'NW02',environment:randomUUID(),preflight:true as const,
  fingerprint:'f'.repeat(64),country:'US',currency:'USD',calendar:'Fiscal',ledger:'Shared'}
const target={tenantId:randomUUID(),clientId:randomUUID(),environment:scope.environment,
  sandbox:true as const,companyId:'DAT',host:'demo.operations.dynamics.com'}
const account={username:'example@example.invalid',tenant:target.tenantId,token:'test-secret'}
const prepare={action:'prepare',scope}
function fixture(auth=account,references=readPrerequisites) {
  const lookup=vi.fn(async()=>false)
  const select=vi.fn(()=>({...scope}))
  const load=vi.fn(()=>({...target}))
  const stop=new AbortController()
  const login=vi.fn(async()=>auth)
  const run=erpSession(select,load,login,lookup,stop.signal,undefined,undefined,undefined,references)
  async function start() {
    const result=await run(prepare)
    if (result.state!=='review') throw Error()
    const waiting=await run({action:'connect',scope,key:result.key})
    if (waiting.state!=='waiting') throw Error()
    return waiting.id
  }
  return {run,lookup,select,load,login,start,stop}
}

describe('one-use Finance session',()=>{
  it('reports service unavailability without leaking the gateway response, retrying or inferring absence',async()=>{
    const {run,start,lookup}=fixture()
    const send=vi.fn(async()=>new Response('private gateway diagnostics',{status:503}))
    lookup.mockImplementationOnce(()=>readVisibility(target,scope.entity,account.token,new AbortController().signal,send))
    const id=await start()
    const result=await run({action:'status',id})
    if(result.state!=='confirm') throw Error()
    const check={action:'check',id,confirmation:result.confirmation}
    const stopped=await run(check)
    expect(stopped).toMatchObject({state:'stopped',reason:expect.stringContaining('HTTP 503')})
    expect(JSON.stringify(stopped)).not.toMatch(/diagnostics|test-secret|visible/)
    expect((await run(check)).state).toBe('stopped')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('requires review for all reference reads and discards the result after a target change',async()=>{
    const observed={companyVisible:false,ledgerVisible:false,currency:true,calendar:true,ledger:true}
    const references=vi.fn(async()=>observed)
    const {run,start,load,lookup}=fixture(account,references)
    for(const changed of [false,true]){
      const id=await start()
      const review=await run({action:'status',id})
      if(review.state!=='confirm')throw Error()
      const request={action:'prerequisites',id,confirmation:review.confirmation}
      expect((await run({...request,entity:'other'})).state).toBe('stopped')
      if(changed)references.mockImplementationOnce(async()=>{load.mockReturnValue({...target,clientId:randomUUID()});return observed})
      const result=await run(request)
      expect(result).toMatchObject(changed?{state:'stopped'}:{state:'references',observed})
      expect((await run(request)).state).toBe('stopped')
    }
    expect(references).toHaveBeenCalledTimes(2)
    expect(lookup).not.toHaveBeenCalled()
  })
  it.each([
    [1,'starting the connection (HTTP 403)'],
    [2,'checking the read tool definition'],
    [3,'checking the result format for Legal entity'],
    [4,'validating the returned key for Company ledger'],
  ] as const)('identifies a stopped prerequisite at RPC %i without exposing the response',async(fail,expected)=>{
    const calls:number[]=[]
    const send:typeof fetch=async(url,options)=>{
      const {id}=JSON.parse(String(options?.body))
      calls.push(id??0)
      if(id===1 && fail===1)return new Response('private details',{status:403})
      if(id===2 && fail===2)return transport([],false,false).send(url,options)
      if(id===3 && fail===3)return transport([],false,true,{private:'private details'}).send(url,options)
      return transport(id===4?[{LegalEntityId:'private details'}]:[]).send(url,options)
    }
    const {run,start}=fixture(account,(t,s,k,a,v)=>readPrerequisites(t,s,k,a,v,send))
    const id=await start()
    const review=await run({action:'status',id})
    if(review.state!=='confirm')throw Error()
    const request={action:'prerequisites',id,confirmation:review.confirmation}
    const result=await run(request)
    expect(result).toEqual({state:'stopped',reason:expect.stringContaining(expected)})
    expect(JSON.stringify(result)).not.toMatch(/private|test-secret|NW02|SELECT|observed/i)
    expect((await run(request)).state).toBe('stopped')
    expect(calls).toEqual([1,0,2,3,4].slice(0,fail===1?1:fail+1))
  })
  it('stops on timeout without retrying or reporting invisible keys',async()=>{
    const send=vi.fn(async()=>{throw new DOMException('private error','TimeoutError')})
    const {run,start}=fixture(account,(t,s,k,a,v)=>readPrerequisites(t,s,k,a,v,send))
    const id=await start()
    const review=await run({action:'status',id})
    if(review.state!=='confirm')throw Error()
    const request={action:'prerequisites',id,confirmation:review.confirmation}
    const result=await run(request)
    expect(result).toMatchObject({state:'stopped',reason:expect.stringContaining('90 seconds')})
    expect(JSON.stringify(result)).not.toMatch(/private error|observed|visible/i)
    expect((await run(request)).state).toBe('stopped')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('checks only on request and never returns the token',async()=>{
    const {start,run,lookup}=fixture()
    const id=await start()
    const result=await run({action:'status',id})
    expect(result).toEqual({state:'confirm',id,username:account.username,confirmation:expect.any(String)})
    if (result.state!=='confirm') throw Error()
    const confirmation=result.confirmation
    expect(lookup).not.toHaveBeenCalled()
    expect((await run({action:'check',id,confirmation,sql:'override'})).state).toBe('stopped')
    expect(await run({action:'check',id,confirmation})).toMatchObject({state:'checked',visible:false})
    expect((await run({action:'check',id,confirmation})).state).toBe('stopped')
    expect(lookup).toHaveBeenCalledTimes(1)
  })
  it('cannot check with a device session ID alone or a different confirmation',async()=>{
    const {start,run,lookup}=fixture()
    const id=await start()
    expect((await run({action:'check',id})).state).toBe('stopped')
    expect((await run({action:'check',id,confirmation:randomUUID()})).state).toBe('stopped')
    expect(lookup).not.toHaveBeenCalled()
  })
  it('prevents a swapped host or an altered scope before login',async()=>{
    const {run,load,login}=fixture()
    const result=await run(prepare)
    if (result.state!=='review') throw Error()
    load.mockReturnValue({...target,host:'other.operations.dynamics.com'})
    expect((await run({action:'connect',scope,key:result.key})).state).toBe('stopped')
    expect((await run({...prepare,scope:{...scope,entity:'AB'}})).state).toBe('stopped')
    expect((await run({...prepare,scope:{...scope,preflight:false}})).state).toBe('stopped')
    expect(login).not.toHaveBeenCalled()
  })
  it.each(['cancel','identity','design','registration','shutdown','expired'])('stops on %s',async reason=>{
    const {run,lookup,start,load,select,stop}=fixture(reason==='identity'?{...account,tenant:randomUUID()}:account)
    const id=await start()
    const accountView=await run({action:'status',id})
    const confirmation=accountView.state==='confirm'?accountView.confirmation:randomUUID()
    if (reason==='cancel') await run({action:'cancel',id})
    if (reason==='design') select.mockReturnValue({...scope,version:2})
    if (reason==='registration') load.mockReturnValue({...target,clientId:randomUUID()})
    if (reason==='shutdown') stop.abort()
    if (reason==='expired') vi.spyOn(Date,'now').mockReturnValue(Date.now()+301000)
    try {
      expect((await run({action:'check',id,confirmation})).state).toBe('stopped')
      expect(lookup).not.toHaveBeenCalled()
    } finally { vi.restoreAllMocks() }
  })
  it('discards late results after a registration change',async()=>{
    const {run,start,load,lookup}=fixture()
    const id=await start()
    const review=await run({action:'status',id})
    if (review.state!=='confirm') throw Error()
    lookup.mockImplementation(async()=>{load.mockReturnValue({...target,clientId:randomUUID()});return true})
    expect((await run({action:'check',id,confirmation:review.confirmation})).state).toBe('stopped')
    expect(lookup).toHaveBeenCalledOnce()
  })
})

function transport(rows:unknown, streaming=false, supported=true, extra={}) {
  const requests:string[]=[]
  const send:typeof fetch=async (url,options)=>{
    expect(url).toBe('https://demo.operations.dynamics.com/mcp')
    expect(options).toMatchObject({method:'POST',redirect:'error'})
    const {method,id,params}=JSON.parse(String(options?.body))
    requests.push(method)
    if (!id) return new Response(null,{status:202})
    if (id!==1) expect(new Headers(options?.headers).get('mcp-session-id')).toBe('session')
    const string={type:'string'}
    const result=id===1?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:id===2?{
      tools:supported?[{name:'data_find_entities_sql',inputSchema:{type:'object',properties:{companyId:string,sqlExpression:string}}}]:[],
    }:{content:[{type:'text',text:JSON.stringify({Result:{Value:rows},...extra})}]}
    if (id===3) expect(params).toEqual({name:'data_find_entities_sql',arguments:{companyId:'DAT',
      sqlExpression:"SELECT TOP 2 LegalEntityId FROM LegalEntities WHERE LegalEntityId = 'NW02'"}})
    const body=JSON.stringify({id,jsonrpc:'2.0',result})
    return new Response(streaming?'data: '+body+'\r\n\r\n':body,{headers:{
      'Content-Type':streaming?'text/event-stream':'application/json','mcp-session-id':'session',
    }})
  }
  return {send,requests,run:(entity='NW02')=>readVisibility(target,entity,'test',new AbortController().signal,send)}
}
describe('simulated ERP MCP',()=>{
  it('checks the five reference keys in one read-only session',async()=>{
    const {send,requests}=transport([])
    const calls:string[]=[]
    const reader:typeof fetch=async(url,options)=>{
      const {id,params}=JSON.parse(String(options?.body))
      if(!id || id<3)return send(url,options)
      expect(params.name).toBe('data_find_entities_sql')
      expect(params.arguments.companyId).toBe('DAT')
      calls.push(params.arguments.sqlExpression)
      return transport([[],[],[{CurrencyCode:'USD'}],[{CalendarId:'Fiscal'}],[{ChartOfAccounts:'Shared'}]][id-3]).send(url,options)
    }
    const run=(valid=()=>true)=>readPrerequisites(target,scope,'test',new AbortController().signal,valid,reader)
    expect(await run()).toEqual({companyVisible:false,ledgerVisible:false,currency:true,calendar:true,ledger:true})
    expect(requests).toEqual(['initialize','notifications/initialized','tools/list'])
    expect(calls).toEqual([
      "SELECT TOP 2 LegalEntityId FROM LegalEntities WHERE LegalEntityId = 'NW02'",
      "SELECT TOP 2 LegalEntityId FROM Ledgers WHERE LegalEntityId = 'NW02'",
      "SELECT TOP 2 CurrencyCode FROM Currencies WHERE CurrencyCode = 'USD'",
      "SELECT TOP 2 CalendarId FROM FiscalCalendarsEntity WHERE CalendarId = 'Fiscal'",
      "SELECT TOP 2 ChartOfAccounts FROM ChartOfAccounts WHERE ChartOfAccounts = 'Shared'",
    ])
    let checks=0
    await expect(run(()=>++checks<3)).rejects.toThrow()
    expect(calls).toHaveLength(6)
  })
  it.each([true,false])('discards optional query citations without turning links into observations, stream %s',async streaming=>{
    const link={Url:'https://example.invalid/private',Label:'Private link'}
    const calls:string[]=[]
    const reader:typeof fetch=async(url,options)=>{
      const {id,method}=JSON.parse(String(options?.body))
      calls.push(method)
      const Value=[[],[],[{CurrencyCode:'USD'}],[{CalendarId:'Fiscal'}],[{ChartOfAccounts:'Shared'}]][id-3]
      return transport([],streaming,true,{Result:{Value,DeepLinks:id===4?[]:[link]}}).send(url,options)
    }
    const result=await readPrerequisites(target,scope,'test',new AbortController().signal,()=>true,reader)
    expect(result).toEqual({companyVisible:false,ledgerVisible:false,currency:true,calendar:true,ledger:true})
    expect(calls.filter(method=>method==='tools/call')).toHaveLength(5)
    // The separately reviewed direct lookup contract is unchanged.
    await expect(transport([],streaming,true,{Result:{Value:[],DeepLinks:[link]}}).run()).rejects.toThrow()
  })
  it.each([true,false])('uses projected keys in session replies and treats empty guidance as unseen, stream %s',async streaming=>{
    const SessionId=randomUUID()
    const Guidance='An empty result does not prove that the requested record is absent. Verify the context.'
    const DeepLinks=[{Url:'https://example.invalid/private',Label:'Private'}]
    const reader:typeof fetch=async(url,options)=>{
      const {id}=JSON.parse(String(options?.body))
      const Value=[[],[],[{CurrencyCode:'USD',RecId:41}],[{CalendarId:'Fiscal',RecId:42}],[{ChartOfAccounts:'Shared',RecId:43}]][id-3]
      return transport([],streaming,true,{SessionId,Result:{Value,DeepLinks},...(id<5?{Guidance}:{})}).send(url,options)
    }
    const observed=await readPrerequisites(target,scope,'test',new AbortController().signal,()=>true,reader)
    expect(observed).toEqual({companyVisible:false,ledgerVisible:false,currency:true,calendar:true,ledger:true})
    const row={LegalEntityId:scope.entity,RecId:44}
    await expect(transport([],streaming,true,{SessionId,Result:{Value:[row],DeepLinks}}).run()).resolves.toBe(true)
    await expect(transport([],streaming,true,{SessionId,Guidance}).run()).resolves.toBe(false)
    for(const extra of [
      {SessionId,Guidance,Result:{Value:[row]}},{SessionId,Guidance:'Failed'}, {Guidance},
      {SessionId:'private'}, {SessionId,Success:false}, {SessionId,Warning:'partial'},
      ...[{...row,RecId:-1},{...row,RecId:'1'},{...row,other:1},{RecId:45},{...row,LegalEntityId:'WRONG'}]
        .map(item=>({SessionId,Result:{Value:[item]}})),
    ]){
      await expect(transport([],streaming,true,extra).run()).rejects.toThrow()
    }
  })
  it('keeps strict prerequisite rows and rejects ambiguous or unsupported metadata',async()=>{
    const link={Url:'https://example.invalid/private',Label:'Private link'}
    const Result={Value:[],DeepLinks:[link]}
    for(const value of [
      {...Result,NextLink:'private'}, {...Result,DeepLinks:[{...link,extra:true}]},
      {...Result,DeepLinks:[link,link]}, {...Result,DeepLinks:null}, {DeepLinks:[link]},
      {...Result,Value:[{LegalEntityId:'OTHER'}]}, {...Result,Value:[{},{}]},
    ]){
      const {send,requests}=transport([],false,true,{Result:value})
      const run=readPrerequisites(target,scope,'test',new AbortController().signal,()=>true,send)
      await expect(run).rejects.toThrow(/for Legal entity\. .*No prerequisites were verified/)
      await expect(run).rejects.not.toThrow(/private|OTHER/i)
      expect(requests.filter(method=>method==='tools/call')).toHaveLength(1)
    }
  })
  it.each([
    ['private text','not valid JSON'],
    ['[]','Unexpected response type'],
    ['{"private":true}','Missing or invalid result object. Unexpected response fields'],
    ['{"Result":{"Value":[]},"Success":false}','Unconfirmed success flag'],
    ['{"Result":{"Value":"private"}}','Missing or invalid row list'],
    ['{"Result":{"Value":[],"private":1}}','Unexpected result fields'],
    ['{"Result":{"Value":[{},{}]}}','Multiple rows'],
    ['{"Result":{"Value":[],"DeepLinks":[{"Url":"private"}]}}','Unsupported citation format'],
  ])('explains malformed result %# without forwarding data or querying the next key',async(text,reason)=>{
    const {send,requests}=transport([])
    const reader:typeof fetch=async(url,options)=>{
      const {id}=JSON.parse(String(options?.body))
      if(id!==3)return send(url,options)
      return Response.json({id,jsonrpc:'2.0',result:{content:[{type:'text',text}]}})
    }
    const run=readPrerequisites(target,scope,'test',new AbortController().signal,()=>true,reader)
    await expect(run).rejects.toThrow(reason)
    await expect(run).rejects.not.toThrow(/private|NW02|SELECT|https:/i)
    expect(requests).toEqual(['initialize','notifications/initialized','tools/list'])
  })
  it('rejects wrong targets, unsafe keys and mismatched records',async()=>{
    const {requests,send}=transport([{LegalEntityId:'NW03'}])
    const run=(selected:typeof scope)=>readPrerequisites(target,selected,'test',new AbortController().signal,()=>true,send)
    await expect(run({...scope,environment:randomUUID()})).rejects.toThrow()
    await expect(run({...scope,calendar:"bad'"})).rejects.toThrow()
    expect(requests).toEqual([])
    await expect(run(scope)).rejects.toThrow()
    expect(requests).toHaveLength(4)
  })
  it.each([true,false])('makes only the scoped lookup, stream %s',async stream=>{
    const {requests,run}=transport([{LegalEntityId:'NW02'}],stream)
    expect(await run()).toBe(true)
    expect(requests).toEqual(['initialize','notifications/initialized','tools/list','tools/call'])
    expect(await transport([],stream).run()).toBe(false)
  })
  it('rejects malformed codes before any request and unsupported tools before invocation',async()=>{
    const {requests,run}=transport([],false,false)
    await expect(run("X'")).rejects.toThrow()
    expect(requests).toHaveLength(0)
    await expect(run()).rejects.toThrow()
    expect(requests).not.toContain('tools/call')
  })
  it('refuses unexpected and ambiguous results',async()=>{
    for (const marker of [{Success:false},{Error:'blocked'},{truncated:true}]) {
      await expect(transport([],false,true,marker).run()).rejects.toThrow()
    }
    const row={LegalEntityId:'NW02'}
    for (const rows of [null,undefined,[row,row],[{...row,Name:'extra'}],[{LegalEntityId:'OTHER'}]]) {
      await expect(transport(rows).run()).rejects.toThrow()
    }
  })
})

describe('sandbox invoice record review',()=>{
  const after={...scope,preflight:undefined,afterSetup:true as const}
  const keys={invoice:'SB-1',order:'PO-2'}
  const header={dataAreaId:'nw02',InvoiceNumber:'SB-1',PurchaseOrderNumber:'PO-2',Currency:'USD',VendorInvoiceReviewStatus:'Draft'}
  const status={dataAreaId:'NW02',Num:'SB-1',PurchId:'PO-2',VendInvoiceSaveStatus:'Pending',ParmJobStatus:'ContainErrors'}
  const line={dataAreaId:'NW02',PurchaseOrderNumber:'PO-2'}
  const good=[[header],[status],[line]]
  function prepareReader(rows:unknown[]=good,metadata:Record<string,unknown>={},extra:unknown[]=[]){
    const calls:string[]=[]
    const reader:typeof fetch=async(url,options)=>{
      const {id,params}=JSON.parse(String(options?.body))
      if(!id || id<3)return transport([]).send(url,options)
      expect(params.name).toBe('data_find_entities_sql')
      expect(params.arguments.companyId).toBe('NW02')
      calls.push(params.arguments.sqlExpression)
      return Response.json({id,jsonrpc:'2.0',result:{content:[{type:'text',text:JSON.stringify({Result:{Value:rows[id-3],...metadata}})},...extra]}})
    }
    const run=(valid=()=>true,input=keys)=>reviewInvoiceRecords(target,after,input,'test',new AbortController().signal,valid,reader)
    const collisions=(valid=()=>true)=>checkInvoiceCollisions(target,after,'test',new AbortController().signal,valid,reader)
    const identity=(valid=()=>true)=>reviewInvoiceRecords(target,after,keys,'test',new AbortController().signal,valid,reader,true)
    const marker=(valid=()=>true)=>reviewInvoiceRecords(target,after,keys,'test',new AbortController().signal,valid,reader,'withMarker')
    const receipt=(valid=()=>true)=>reviewInvoiceRecords(target,after,keys,'test',new AbortController().signal,valid,reader,'withReceipt')
    return {calls,run,collisions,identity,marker,receipt}
  }
  it('accepts only the exact company precedence note and still verifies company and row keys',async()=>{
    const note={type:'text',text:'Note: dataAreaId filter in WHERE was stripped; the companyId parameter takes precedence.'}
    expect(await prepareReader(good,{},[note]).run()).toBe('matched')
    expect(await prepareReader([[{...header,dataAreaId:'OTHER'}]],{},[note]).run()).toBe('header')
    expect(await prepareReader([[header],[{...status,Num:'OTHER'}]],{},[note]).run()).toBe('status')
    expect(await prepareReader([[],[],[]],{},[note]).collisions()).toEqual({vendor:false,order:false,invoice:false})
    for(const extra of [[note,note],[{...note,text:note.text+' Warning'}],[{...note,warning:true}],[{...note,type:'image'}]]){
      await expect(prepareReader(good,{},extra).run()).rejects.toThrow()
    }
  })
  it('ignores a valid citation on invoice lookups without treating it as a receipt, note or collision',async()=>{
    const link={Url:'https://example.invalid/private',Label:'Private'}
    const metadata={DeepLinks:[link]}
    const draft={...header,InvoiceAccount:'private',HeaderReference:'private'}
    const pending={...status,InvoiceAccount:'private'}
    const sample={...line,OrderedPurchaseQuantity:10,PurchasePrice:25}
    const lookup=prepareReader([[draft],[pending],[sample],[]],metadata)
    expect(await lookup.receipt()).toBe('receiptUnseen')
    expect(lookup.calls).toHaveLength(4)
    expect(lookup.calls.join(' ')).not.toContain('private')
    expect(await prepareReader([[draft],[pending],[line],[]],metadata).marker()).toBe('markerUnseen')
    expect(await prepareReader([[],[],[]],metadata).collisions()).toEqual({vendor:false,order:false,invoice:false})
    expect(await prepareReader(good,{DeepLinks:[]}).run()).toBe('matched')
    expect(await prepareReader([[{...header,dataAreaId:'OTHER'}]],metadata).run()).toBe('header')
    for(const extra of [{DeepLinks:[link,link]},{DeepLinks:[{Label:'private'}]},{...metadata,NextLink:'private'}]){
      const invalid=prepareReader(good,extra)
      await expect(invalid.run()).rejects.toThrow()
      expect(invalid.calls).toHaveLength(1)
    }
  })
  it('checks only the fixed sample values and receipt keys after private invoice identity matches',async()=>{
    const draft={...header,InvoiceAccount:'private',HeaderReference:'private'}
    const pending={...status,InvoiceAccount:'private'}
    const sample={...line,OrderedPurchaseQuantity:10,PurchasePrice:25}
    const row={dataAreaId:'nw02',OrigPurchid:keys.order}
    const read=(receipt:unknown)=>prepareReader([[draft],[pending],[sample],receipt])
    const lookup=read([row])
    expect(await lookup.receipt()).toBe('receiptVisible')
    expect(lookup.calls.slice(2)).toEqual([
      "SELECT TOP 2 dataAreaId, PurchaseOrderNumber, OrderedPurchaseQuantity, PurchasePrice FROM PurchaseOrderLinesV2 WHERE dataAreaId = 'NW02' AND PurchaseOrderNumber = 'PO-2'",
      "SELECT TOP 2 dataAreaId, OrigPurchid FROM VendPackingSlipTransBiEntities WHERE dataAreaId = 'NW02' AND OrigPurchid = 'PO-2'",
    ])
    expect(lookup.calls.join(' ')).not.toContain('private')
    expect(await read([]).receipt()).toBe('receiptUnseen')
    await expect(read([row,row]).receipt()).rejects.toThrow()
    await expect(prepareReader([[draft],[pending],[sample,sample]]).receipt()).rejects.toThrow()
    for(const rows of [[{...row,OrigPurchid:'other'}],[{...row,dataAreaId:'OTHER'}],[{...row,Qty:10}],[{}]]){
      expect(await read(rows).receipt()).toBe('receiptConflict')
    }
    const stale=read([])
    await expect(stale.receipt(()=>stale.calls.length<4)).rejects.toThrow()
    for(const rows of [[],[line],[{...sample,PurchasePrice:24}],[{...sample,OrderedPurchaseQuantity:'10'}],[{...sample,dataAreaId:'OTHER'}]]){
      const invalid=prepareReader([[draft],[pending],rows])
      expect(await invalid.receipt()).toBe('sampleMismatch')
      expect(invalid.calls).toHaveLength(3)
    }
    const conflict=prepareReader([[draft],[{...pending,InvoiceAccount:'other'}]])
    expect(await conflict.receipt()).toBe('account')
    expect(conflict.calls).toHaveLength(2)
  })
  it('looks for the fixed rehearsal IDs without accepting client filters or returning Finance data',async()=>{
    const vendor={dataAreaId:'nw02',VendorAccountNumber:'DEMO-V-1'}
    const {calls,collisions}=prepareReader([[vendor],[],[{dataAreaId:'NW02',InvoiceNumber:'DEMO-INV-1-3'}]])
    expect(await collisions()).toEqual({vendor:true,order:false,invoice:true})
    expect(calls).toEqual([
      "SELECT TOP 2 dataAreaId, VendorAccountNumber FROM VendorsV2 WHERE dataAreaId = 'NW02' AND VendorAccountNumber = 'DEMO-V-1'",
      "SELECT TOP 2 dataAreaId, PurchaseOrderNumber FROM PurchaseOrderHeadersV2 WHERE dataAreaId = 'NW02' AND PurchaseOrderNumber = 'DEMO-PO-1-3'",
      "SELECT TOP 2 dataAreaId, InvoiceNumber FROM VendorInvoiceHeaders WHERE dataAreaId = 'NW02' AND InvoiceNumber = 'DEMO-INV-1-3'",
    ])
    await expect(prepareReader([[{...vendor,dataAreaId:'USMF'}]]).collisions()).rejects.toThrow()
    await expect(prepareReader([[vendor,vendor]]).collisions()).rejects.toThrow()
    await expect(prepareReader([[vendor],[],[]]).collisions(()=>false)).rejects.toThrow()
  })
  it('looks for one internal marker on the exact draft without sending private fields back in the query',async()=>{
    const draft={...header,HeaderReference:"internal-header's",InvoiceAccount:'private-vendor'}
    const pending={...status,InvoiceAccount:draft.InvoiceAccount}
    const note={dataAreaId:'nw02',HeaderReference:draft.HeaderReference,Name:'PBC TEST SB-1',TypeId:'Note',Restriction:'Internal'}
    const records=[[draft],[pending],[line]]
    const lookup=(rows:unknown)=>prepareReader([...records,rows])
    const {marker,calls}=lookup([note])
    expect(await marker()).toBe('markerVisible')
    expect(calls).toHaveLength(4)
    expect(calls[3]).toBe("SELECT TOP 2 dataAreaId, HeaderReference, Name, TypeId, Restriction FROM VendorInvoiceDocumentAttachments WHERE dataAreaId = 'NW02' AND Name = 'PBC TEST SB-1'")
    expect(calls.join(' ')).not.toMatch(/private-vendor|internal-header|Notes|Amount/)
    expect(await lookup([]).marker()).toBe('markerUnseen')
    for(const diff of [{HeaderReference:'other'},{Name:'PBC TEST SB-2'},{TypeId:'File'},{Restriction:'External'},
      {dataAreaId:'USMF'},{Notes:'private'},{Restriction:undefined}]){
      expect(await lookup([{...note,...diff}]).marker()).toBe('markerConflict')
    }
    for(const invalid of [undefined,null,[note,note]])await expect(lookup(invalid).marker()).rejects.toThrow()
    const mismatch=prepareReader([[draft],[{...pending,InvoiceAccount:'other'}]])
    expect(await mismatch.marker()).toBe('account')
    expect(mismatch.calls).toHaveLength(2)
    const stale=lookup([note])
    await expect(stale.marker(()=>stale.calls.length<4)).rejects.toThrow()
  })
  it('compares private identity fields only when requested and returns no values',async()=>{
    const draft={...header,HeaderReference:'internal-header',InvoiceAccount:"private-vendor's-account"}
    const pending={...status,InvoiceAccount:draft.InvoiceAccount}
    const {calls,identity}=prepareReader([[draft],[pending],[line]])
    expect(await identity()).toBe('identityMatched')
    expect(calls).toHaveLength(3)
    expect(calls[0]).toContain('HeaderReference, InvoiceAccount FROM VendorInvoiceHeaders')
    expect(calls[1]).toContain('InvoiceAccount FROM VendInvoiceInfoTableBiEntities')
    expect(calls.join(' ')).not.toMatch(/private-vendor|internal-header|Note|Amount|USMF/i)
    expect(await prepareReader([[draft],[pending],[line]]).run()).toBe('header')
    for(const value of [null,'','  ',42,undefined]){
      expect(await prepareReader([[{...draft,HeaderReference:value}]]).identity()).toBe('reference')
      expect(await prepareReader([[{...draft,InvoiceAccount:value}]]).identity()).toBe('account')
    }
    const other=prepareReader([[draft],[{...pending,InvoiceAccount:'different'}],[line]])
    expect(await other.identity()).toBe('account')
    expect(other.calls).toHaveLength(2)
    expect(await prepareReader([[draft],[{...pending,dataAreaId:'USMF'}]]).identity()).toBe('status')
    expect(await prepareReader([[draft],[pending],[]]).identity()).toBe('order')
    let count=0
    await expect(prepareReader([[draft],[pending],[line]]).identity(()=>++count<5)).rejects.toThrow()
  })
  it('uses only the intended entity and three fixed, bounded queries',async()=>{
    const {calls,run}=prepareReader()
    expect(await run()).toBe('matched')
    expect(calls).toHaveLength(3)
    for(const sql of calls){
      expect(sql).toMatch(/^SELECT TOP 2 .* WHERE dataAreaId = 'NW02' AND /)
      expect(sql).not.toMatch(/InvoiceAccount|Notes|Amount|\bDAT\b|USMF/i)
    }
    expect(calls[0]).toContain("InvoiceNumber = 'SB-1'")
    expect(calls[1]).toContain("Num = 'SB-1' AND PurchId = 'PO-2'")
    expect(calls[2]).toContain("PurchaseOrderNumber = 'PO-2'")
  })
  it('stops at the first missing, mismatched or ambiguous record',async()=>{
    expect(await prepareReader([[]]).run()).toBe('header')
    expect(await prepareReader([[{...header,dataAreaId:'USMF'}]]).run()).toBe('header')
    expect(await prepareReader([[{...header,Currency:'EUR'}]]).run()).toBe('header')
    expect(await prepareReader([[header],[{...status,ParmJobStatus:'Executed'}]]).run()).toBe('status')
    expect(await prepareReader([[header],[status],[]]).run()).toBe('order')
    await expect(prepareReader([[header],[status],[line,line]]).run()).rejects.toThrow()
  })
  it('refuses unsafe identifiers and drops stale results',async()=>{
    const {calls,run}=prepareReader()
    await expect(run(()=>true,{...keys,invoice:"a' OR 1"})).rejects.toThrow()
    expect(calls).toHaveLength(0)
    let checks=0
    await expect(run(()=>++checks<3)).rejects.toThrow()
    expect(calls).toHaveLength(1)
  })
  it('requires current setup and explicit account confirmation and consumes the session once',async()=>{
    const read=vi.fn(async()=>'matched' as const)
    const collision=vi.fn(async()=>({vendor:true,order:false,invoice:false}))
    let ready=false
    const run=erpSession(()=>after,()=>target,async()=>account,undefined,undefined,
      {latest:()=>undefined,save:vi.fn(),eligibleInvoice:()=>ready},undefined,undefined,undefined,read,collision)
    async function startInvoice(){
      const review=await run({action:'prepare',scope:after})
      if(review.state!=='review')throw Error()
      const login=await run({action:'connect',scope:after,key:review.key})
      if(login.state!=='waiting')throw Error()
      const signed=await run({action:'status',id:login.id})
      if(signed.state!=='confirm')throw Error()
      return {action:'invoiceRecords',keys,id:signed.id,confirmation:signed.confirmation}
    }
    expect(await run(await startInvoice())).toMatchObject({state:'stopped'})
    ready=true
    expect(await run({...await startInvoice(),confirmation:randomUUID()})).toMatchObject({state:'stopped'})
    expect(read).not.toHaveBeenCalled()
    const cmd=await startInvoice()
    expect(await run(cmd)).toMatchObject({state:'invoiceRecords',result:'matched'})
    expect(await run(cmd)).toMatchObject({state:'stopped'})
    expect(read).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenLastCalledWith(expect.anything(),after,keys,expect.anything(),expect.anything(),expect.anything(),undefined,false)
    const extended={...await startInvoice(),identity:true}
    expect(await run(extended)).toMatchObject({state:'invoiceRecords'})
    expect(read).toHaveBeenLastCalledWith(expect.anything(),after,keys,expect.anything(),expect.anything(),expect.anything(),undefined,true)
    expect(await run(extended)).toMatchObject({state:'stopped'})
    const marker={...await startInvoice(),identity:'withMarker'}
    expect(await run({...marker,name:'other'})).toMatchObject({state:'stopped'})
    expect(await run(marker)).toMatchObject({state:'invoiceRecords'})
    expect(read).toHaveBeenLastCalledWith(expect.anything(),after,keys,expect.anything(),expect.anything(),expect.anything(),undefined,'withMarker')
    expect(await run(marker)).toMatchObject({state:'stopped'})
    const receipt={...await startInvoice(),identity:'withReceipt'}
    expect(await run({...receipt,quantity:5})).toMatchObject({state:'stopped'})
    expect(await run(receipt)).toMatchObject({state:'invoiceRecords'})
    expect(read).toHaveBeenLastCalledWith(expect.anything(),after,keys,expect.anything(),expect.anything(),expect.anything(),undefined,'withReceipt')
    expect(await run(receipt)).toMatchObject({state:'stopped'})
    const {id,confirmation}=await startInvoice()
    const probe={action:'invoiceCollisions',id,confirmation}
    expect(await run({...probe,keys})).toMatchObject({state:'stopped'})
    expect(collision).not.toHaveBeenCalled()
    expect(await run(probe)).toMatchObject({state:'invoiceCollisions',visible:{vendor:true,order:false,invoice:false}})
    expect(await run(probe)).toMatchObject({state:'stopped'})
    expect(collision).toHaveBeenCalledTimes(1)
  })
})
