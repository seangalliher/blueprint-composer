import { invoiceStarter } from '../src/domain/library-pack.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { randomUUID } from 'node:crypto'
import { mkdtempSync,rmSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect,it,vi } from 'vitest'
import { ledgerSelection } from '../src/domain/ledger-check.js'
import { companyRecord,type Attempt } from '../src/domain/finance-creation.js'
import { erpSession,creationEnabled } from './erp-mcp.js'
import { inspectCreation } from './erp-read.js'
import { buildProgress } from './build-progress.js'
import { buildMessage,stepStatus } from '../src/domain/build-progress.js'
import { BlueprintStore } from './store.js'

const profile={legalName:'North',language:'en-us',timeZone:'Test',localization:'USA',
  description:'Office',street:'Example',city:'Denver',region:'CO',postalCode:'80202',addressCountry:'USA',purpose:'Office'}
const scope={id:randomUUID(),version:1,entity:'NW02',environment:randomUUID(),afterSetup:true as const,
  fingerprint:'f'.repeat(64),country:'US',currency:'USD',calendar:'Fiscal',ledger:'Shared'}
const target={tenantId:randomUUID(),clientId:randomUUID(),environment:scope.environment,
  sandbox:true as const,companyId:'DAT',host:'demo.operations.dynamics.com'}
const account={username:'tester',tenant:target.tenantId,token:'test-token'}
function fixture(mode='ok',initial?:Attempt,onCreate?:()=>void){
  let saved=initial
  let seen=mode==='existing'||mode==='different'
  let writes=0
  let signed=false
  let reads=0
  let interrupted=false
  const expected={...companyRecord(scope,profile),AddressCountryRegionISOCode:'US'}
  const send:typeof fetch=async(url,init)=>{
    expect(url).toBe('https://demo.operations.dynamics.com/mcp')
    const {id,params}=JSON.parse(String(init?.body))
    if(!id)return new Response(null,{status:202})
    const string={type:'string'}
    const tools=[{name:'data_find_entities_sql',inputSchema:{type:'object',properties:{companyId:string,sqlExpression:string}}}]
    const response=(result:object)=>Response.json({jsonrpc:'2.0',id,result})
    if(id===1)return response({protocolVersion:'2025-06-18',capabilities:{tools:{}}})
    const flag={type:'boolean'}
    const metadata={name:'data_get_entity_metadata',inputSchema:{type:'object',properties:{
      entitySetName:string,includeKeys:flag,includeFieldConstraints:flag,
    }}}
    if(id===2)return response({tools:mode==='unsupported'?tools:[...tools,...(mode==='no metadata'?[]:[metadata]),{name:'data_create_entities',
      inputSchema:{type:'object',properties:{odataPath:string,entityDefinitionsJson:string}}}]})
    const reply=(Result:object)=>response({content:[{type:'text',text:JSON.stringify({Result})}]})
    if(params.name==='data_get_entity_metadata'){
      expect(params.arguments).toEqual({entitySetName:'LegalEntities',includeKeys:true,includeFieldConstraints:true})
      const Fields=Object.fromEntries(Object.keys(companyRecord(scope,profile)).map(k=>[k,
        k==='LegalEntityId'?{Type:'String',IsReadOnly:true,IsEditableOnCreate:mode!=='locked',MaxLength:4}
          :{Type:'String',MaxLength:mode==='short'||(mode==='changed'&&reads>5)?1:250}]))
      return reply({Name:'LegalEntity',RootTableIsGlobal:true,Keys:{Primary:[mode==='wrong key'?'Other':'LegalEntityId']},Fields})
    }
    if(params.name==='data_create_entities'){
      writes++
      expect(saved?.state).toBe('pending')
      expect(params.arguments).toEqual({odataPath:'LegalEntities',entityDefinitionsJson:JSON.stringify([companyRecord(scope,profile)])})
      seen=true
      onCreate?.()
      init?.signal?.throwIfAborted()
      if(mode==='lost')throw Error('private failure')
      if(mode==='tool')return response({isError:true,content:[{type:'text',text:'private message'}]})
      if(mode==='malformed')return response({content:[{type:'text',text:'private text'}]})
      if(mode==='rpc')return Response.json({jsonrpc:'2.0',id,error:{message:'private message'}})
      const key="https://"+target.host+"/data/LegalEntities(LegalEntityId='"+scope.entity+"')"
      const references:Record<string,unknown>={
        'batch key':[key], 'batch short key':[key.replace('LegalEntityId=','')],
        'batch mismatch':[key.replace(scope.entity,'NW03')], 'batch host':[key.replace('demo.','other.')],
        'batch set':[key.replace('LegalEntities','Ledgers')], 'batch query':[key+'?private'],
        'batch extra':[key,key], 'batch none':[], 'batch malformed':[{Url:key}],
        'batch warning with key':[key], 'batch missing total':[key], 'batch failed':[key],
      }
      if(mode==='key only')return reply({SuccessCount:1,CreatedEntities:[key]})
      if(mode.startsWith('batch'))return response({content:[{type:'text',text:JSON.stringify({
        SessionId:randomUUID(),
        Result:{
          OperationType:mode==='batch other'?'Update':mode==='batch missing operation'?undefined:'Create',
          TotalRequests:mode==='batch multiple'?2:mode==='batch missing total'?undefined:1,
          SuccessCount:mode==='batch empty'?0:1,
          FailureCount:mode==='batch failed'?1:mode==='batch missing failures'?undefined:0,
          CreatedEntities:references[mode],
          ...(mode.startsWith('batch warning')?{Warning:'private warning'}:{}),
          ...(mode==='batch error'?{Errors:['private error']}:{}),
          ...(['batch citation','batch key'].includes(mode)?{DeepLinks:[{Url:'https://example.invalid',Label:'Example'}]}:{}),
        },
      })}]})
      if(mode.startsWith('metadata'))return response({content:[{type:'text',text:JSON.stringify({
        SessionId:mode==='metadata invalid'?'invalid':randomUUID(),
        Result:{SuccessCount:mode==='metadata count'?0:1,Errors:mode==='metadata error'?['failed']:[],
          DeepLinks:[{Url:'https://example.invalid',Label:mode==='metadata link'?'':'Example'}]},
        ...(mode==='metadata warning'?{privateField:'partial'}:{}),
      })}]})
      return reply({SuccessCount:1,Errors:[]})
    }
    expect(params.name).toBe('data_find_entities_sql')
    reads++
    const query:string=params.arguments.sqlExpression
    if(query.includes(' FROM LegalEntities ')){
      if(mode==='race' && reads>5)seen=true
      if(seen && mode==='interrupted' && !interrupted){interrupted=true;throw Error()}
      const row=mode==='different'||mode==='drift'?{...expected,Name:'Other'}:expected
      return reply({Value:seen?[row]:[]})
    }
    if(query.includes(' FROM Ledgers '))return reply({Value:mode==='orphan'?[{LegalEntityId:scope.entity}]:[]})
    if(query.includes(' FROM Currencies '))return reply({Value:mode==='missing'?[]:[{CurrencyCode:'USD'}]})
    if(query.includes(' FROM FiscalCalendarsEntity '))return reply({Value:[{CalendarId:'Fiscal'}]})
    if(query.includes(' FROM ChartOfAccounts '))return reply({Value:[{ChartOfAccounts:'Shared'}]})
    throw Error()
  }
  const run=erpSession(()=>scope,()=>target,async()=>account,undefined,undefined,
    {save:()=>{throw Error()},latest:()=>undefined},undefined,{
      profile:()=>profile,previous:()=>saved,save:value=>{
        if(saved && value.state==='pending')throw Error()
        if(saved?.state==='acknowledged' && value.state==='uncertain')throw Error()
        if(mode==='save failure' && value.state==='acknowledged')throw Error('private failure')
        saved=value
      },enabled:()=>signed,
      inspect:(t,s,p,token,signal,valid)=>inspectCreation(t,s,p,token,signal,valid,send),
    })
  async function recover(){
    const plan=await run({action:'prepare',scope})
    if(plan.state!=='review')throw Error()
    const auth=await run({action:'connect',scope,key:plan.key})
    if(auth.state!=='waiting')throw Error()
    const accountView=await run({action:'status',id:auth.id})
    if(accountView.state!=='confirm')throw Error()
    return run({action:'inspect',id:auth.id,confirmation:accountView.confirmation})
  }
  async function preview(){
    const value=await recover()
    if(value.state!=='planned')throw Error(JSON.stringify(value))
    return value
  }
  return {run,preview,recover,permit:(value=true)=>{signed=value},state:()=>({writes,reads,saved})}
}
it.each(['version','dependencies','target','tenant','pending','uncertain'])('does not credit a matching record to an invalid receipt · %s',async reason=>{
  const receipt:Attempt={
    started:new Date().toISOString(),
    state:reason==='pending'||reason==='uncertain'?reason:'acknowledged',
    host:reason==='target'?'other.operations.dynamics.com':target.host,
    tenant:reason==='tenant'?randomUUID():target.tenantId,
    selection:{...scope,version:reason==='version'?2:scope.version,
      fingerprint:reason==='dependencies'?'a'.repeat(64):scope.fingerprint},
  }
  const f=fixture('existing',receipt)
  const review=await f.preview()
  expect(review.plan.matches).toBe(true)
  expect(review.approval).toBeUndefined()
  expect(f.state().saved).toBe(receipt)
  expect(f.state().writes).toBe(0)
})
it('finishes an acknowledged entity by fresh inspection with write permission removed',async()=>{
  const f=fixture('interrupted')
  f.permit()
  const {id,approval}=await f.preview()
  await f.run({action:'create',id,approval,code:scope.entity,ownerConfirmed:true})
  const previous=f.state().saved
  expect(previous?.state).toBe('acknowledged')
  f.permit(false)
  expect(await f.recover()).toMatchObject({state:'reconciled',entity:scope.entity,ledger:false})
  expect(f.state().saved).toEqual({...previous,state:'confirmed',reconciledAt:expect.any(String)})
  expect((await f.preview()).approval).toBeUndefined()
  expect(f.state().writes).toBe(1)
})
it.each(['ok','lost','drift'])('reserves, submits once and checks the result · %s',async mode=>{
  const f=fixture(mode)
  f.permit()
  const {approval,id}=await f.preview()
  expect(approval).toBeTruthy()
  expect(f.state().writes).toBe(0)
  const command={action:'create',approval,id,code:scope.entity,ownerConfirmed:true}
  expect((await f.run(command)).state).toBe(mode==='ok'?'created':'stopped')
  expect(f.state().saved?.state).toBe(mode==='ok'?'confirmed':mode==='lost'?'uncertain':'acknowledged')
  expect((await f.run(command)).state).toBe('stopped')
  expect((await f.preview()).approval).toBeUndefined()
  expect(f.state().writes).toBe(1)
})
it.each(['slow','timeout'])('bounds the single submission independently of preflight and readback · %s',async mode=>{
  const limits:AbortController[]=[]
  const timeout=vi.spyOn(AbortSignal,'timeout').mockImplementation(()=>{
    const limit=new AbortController()
    limits.push(limit)
    return limit.signal
  })
  try{
    const f=fixture(mode,undefined,()=>{
      limits[1].abort()
      if(mode==='timeout')limits[2].abort()
    })
    f.permit()
    const {approval,id}=await f.preview()
    const value=await f.run({action:'create',approval,id,code:scope.entity,ownerConfirmed:true})
    expect(timeout.mock.calls.map(([ms])=>ms)).toEqual(mode==='slow'?[30000,30000,90000,30000]:[30000,30000,90000])
    expect(value.state).toBe(mode==='slow'?'created':'stopped')
    if(mode==='timeout')expect(f.state().saved).toMatchObject({state:'uncertain',failure:'timeout'})
    expect(f.state().writes).toBe(1)
  }finally{timeout.mockRestore()}
})
it.each([
  ['lost','transport'],['tool','tool'],['malformed','response'],['rpc','protocol'],['save failure','receipt'],
  ['metadata link','citations'],['metadata warning','metadata'],['metadata count','count'],
  ['batch other','metadata'],['batch multiple','count'],['batch failed','count'],['batch empty','count'],
  ['batch missing operation','metadata'],['batch missing total','metadata'],['batch missing failures','metadata'],
  ['batch warning','metadata'],['batch error','errors'],['batch warning with key','metadata'],
  ['batch mismatch','metadata'],['batch host','metadata'],['batch set','metadata'],['batch query','metadata'],
  ['batch extra','metadata'],['batch none','metadata'],['batch malformed','metadata'],['key only','metadata'],
  ['metadata invalid','session'],['metadata error','errors'],
])('retains only a fixed category after an uncertain submission · %s',async(mode,failure)=>{
  const f=fixture(mode)
  f.permit()
  const {approval,id}=await f.preview()
  const value=await f.run({action:'create',approval,id,code:scope.entity,ownerConfirmed:true})
  expect(value.state).toBe('stopped')
  const receipt=f.state().saved
  expect(receipt).toMatchObject({state:'uncertain',failure})
  const reopened=await fixture('existing',receipt).preview()
  expect(reopened.approval).toBeUndefined()
  expect(reopened.plan.attempt).toEqual(receipt)
  expect(JSON.stringify([value,reopened])).not.toContain('private')
  expect(f.state().writes).toBe(1)
})
it.each(['batch','batch citation','batch key','batch short key'])('confirms a complete one-record create summary only after exact readback · %s',async mode=>{
  const f=fixture(mode)
  f.permit()
  const {approval,id}=await f.preview()
  const result=await f.run({action:'create',approval,id,code:scope.entity,ownerConfirmed:true})
  expect(result.state).toBe('created')
  expect(f.state().saved?.state).toBe('confirmed')
  expect(JSON.stringify([result,f.state().saved])).not.toContain('/data/LegalEntities')
  expect((await f.preview()).approval).toBeUndefined()
  expect(f.state().writes).toBe(1)
})
it.each(['metadata','metadata count','metadata error','metadata warning','metadata invalid'])('requires a full acknowledgement despite citations · %s',async mode=>{
  const f=fixture(mode)
  f.permit()
  const {approval,id}=await f.preview()
  const result=await f.run({action:'create',approval,id,code:scope.entity,ownerConfirmed:true})
  expect(result.state).toBe(mode==='metadata'?'created':'stopped')
  expect(f.state().saved?.state).toBe(mode==='metadata'?'confirmed':'uncertain')
  expect((await f.preview()).approval).toBeUndefined()
  expect(f.state().writes).toBe(1)
})
it.each(['existing','different','orphan','missing','unsupported','no permission','no metadata','locked','short','wrong key'])('cannot offer submit · %s',async mode=>{
  const f=fixture(mode)
  f.permit(mode!=='no permission')
  const result=await f.preview()
  expect(result.approval).toBeUndefined()
  expect(result.plan.matches).toBe(mode==='existing')
  expect(f.state().writes).toBe(0)
})
it.each(['changed','race','revoked','wrong code','wrong approval','no owner'])('stops before write · %s',async mode=>{
  const f=fixture(mode)
  f.permit()
  const {approval,id}=await f.preview()
  if(mode==='revoked')f.permit(false)
  const result=await f.run({action:'create',id,approval:mode==='wrong approval'?randomUUID():approval,
    code:mode==='wrong code'?'BAD':scope.entity,ownerConfirmed:mode!=='no owner'})
  expect(result.state).toBe('stopped')
  expect(f.state().writes).toBe(0)
})
it('retains an uncertain category through restart without enabling another submission',()=>{
  const dir=mkdtempSync(join(tmpdir(),'creation-detail-'))
  let store=new BlueprintStore(dir,[])
  try{
    const {id}=store.startFinanceCompany({name:'North',entity:'NW02',owner:'Owner',country:'US',currency:'USD',
      ledger:'Shared',calendar:'Fiscal',paths:['Record to report'],version:1,id:'core-finance'})
    const first=store.companyDesign(id)
    const base=first.history[0].draft
    const draft={...base,core:{...base.core,environmentId:target.environment,profile}}
    const saved=store.saveCompanyDesign({company:id,reviewed:false,draft,previous:1,fingerprint:first.fingerprint})
    const selection=ledgerSelection(saved,true)!
    const entry={selection,host:target.host,tenant:target.tenantId,state:'pending' as const,started:new Date().toISOString()}
    expect(()=>store.saveCreationAttempt({...entry,failure:'timeout'})).toThrow()
    store.saveCreationAttempt(entry)
    store.saveCreationAttempt({...entry,state:'uncertain',failure:'timeout'})
    store.close()
    store=new BlueprintStore(dir,[])
    expect(store.creationAttempt(selection,target)).toEqual({...entry,state:'uncertain',failure:'timeout'})
    expect(()=>store.saveCreationAttempt(entry)).toThrow()
    expect(()=>store.saveCreationAttempt(entry,true)).toThrow()
    expect(()=>store.saveCreationAttempt({...entry,state:'acknowledged'})).toThrow()
  }finally{store.close();rmSync(dir,{recursive:true,force:true})}
})
it('binds the sandbox permit and keeps the reservation across restart and revisions',()=>{
  const dir=mkdtempSync(join(tmpdir(),'creation-'))
  let store=new BlueprintStore(dir,[])
  try{
    const {id}=store.startFinanceCompany({name:'North',entity:'NW02',owner:'Owner',country:'US',currency:'USD',
      ledger:'Shared',calendar:'Fiscal',paths:['Record to report'],version:1,id:'core-finance'})
    const first=store.companyDesign(id)
    const base=first.history[0].draft
    const draft={...base,core:{...base.core,environmentId:target.environment,profile}}
    const input={company:id,reviewed:false,draft,previous:1,fingerprint:first.fingerprint}
    const saved=store.saveCompanyDesign(input)
    const selected=ledgerSelection(saved,true)!
    const status=()=>buildProgress(store.companyDesign(id),store,()=>target)!
    expect(status()).toEqual({status:'ready'})
    expect(buildProgress(first,store,()=>target)).toEqual({status:'incomplete'})
    expect(buildProgress(saved,store,()=>{throw Error()})).toEqual({status:'mapping'})
    expect(buildProgress(saved,store,()=>({...target,environment:randomUUID()}))).toEqual({status:'mapping'})
    const comparison={country:true,ledger:true,calendar:true,currency:true}
    store.recordDirectFinance({selection:selected,target,comparison,checkedAt:new Date(Date.now()-60000).toISOString()})
    expect(status().check?.comparison).toEqual(comparison)
    expect(status().company).toBeUndefined()
    expect(buildMessage(status())).toContain('Inspect the legal entity')
    const path=join(dir,'erp-sandbox-create.json')
    const permit={target,company:id,revision:2,entity:'NW02',account:account.username,expires:new Date(Date.now()+300000).toISOString()}
    writeFileSync(path,JSON.stringify(permit))
    expect(creationEnabled(dir,selected,target,account.username)).toBe(true)
    expect(creationEnabled(dir,selected,target,'wrong')).toBe(false)
    expect(creationEnabled(dir,selected,{...target,tenantId:randomUUID()},account.username)).toBe(false)
    const entry={selection:selected,host:target.host,tenant:target.tenantId,state:'pending' as const,started:new Date().toISOString()}
    expect(creationEnabled(dir,selected,target,account.username,true)).toBe(false)
    expect(()=>store.saveCreationAttempt(entry,true)).toThrow()
    store.saveCreationAttempt(entry)
    expect(()=>store.saveCreationAttempt(entry,true)).toThrow()
    store.close()
    store=new BlueprintStore(dir,[])
    expect(store.creationAttempt(selected,target)).toEqual(entry)
    expect(status().check).toBeUndefined()
    expect(buildMessage(status())).toContain('Reconcile')
    expect(stepStatus(status().company)).toContain('unresolved')
    expect(buildProgress(saved,store,()=>({...target,tenantId:randomUUID()}))).toEqual({status:'unavailable'})
    expect(()=>store.saveCreationAttempt(entry)).toThrow()
    expect(()=>store.saveCreationAttempt({...entry,state:'confirmed'})).toThrow()
    store.saveCreationAttempt({...entry,state:'acknowledged'})
    store.close()
    store=new BlueprintStore(dir,[])
    expect(buildMessage(status())).toContain('Inspect company')
    const reconciledAt=new Date().toISOString()
    store.saveCreationAttempt({...entry,state:'confirmed',reconciledAt})
    expect(()=>store.saveCreationAttempt({...entry,state:'confirmed',reconciledAt})).toThrow()
    expect(status().company?.reconciledAt).toBe(reconciledAt)
    expect(buildMessage(status())).toContain('initial ledger')
    store.saveCreationAttempt(entry,true)
    store.close()
    store=new BlueprintStore(dir,[])
    expect(store.creationAttempt(selected,target,true)?.state).toBe('pending')
    expect(store.creationAttempt(selected,target)?.state).toBe('confirmed')
    expect(()=>store.saveCreationAttempt(entry,true)).toThrow()
    expect(buildMessage(status())).toContain('Reconcile')
    store.saveCreationAttempt({...entry,state:'acknowledged'},true)
    expect(stepStatus(status().ledger)).toContain('Acknowledged')
    store.saveCreationAttempt({...entry,state:'confirmed'},true)
    expect(buildMessage(status())).toContain('account structures')
    expect(buildMessage(buildProgress({...saved,fingerprint:'b'.repeat(64)},store,()=>target)!)).toContain('earlier')
    store.recordDirectFinance({selection:selected,target,comparison:{...comparison,ledger:false},checkedAt:new Date(Date.now()+1000).toISOString()})
    expect(buildMessage(status())).toContain('differences')
    expect(JSON.stringify(status())).not.toContain(target.tenantId)
    expect(JSON.stringify(status())).not.toContain(profile.street)
    const next=ledgerSelection(store.saveCompanyDesign({...input,previous:2,fingerprint:saved.fingerprint}),true)!
    expect(stepStatus(status().ledger)).toContain('earlier design')
    expect(status().check).toBeUndefined()
    const recheck={selection:next,target,checkedAt:new Date(Date.now()+2000).toISOString()}
    store.recordDirectFinance({...recheck,comparison:{...comparison,currency:false}})
    expect(buildMessage(status())).toContain('differences')
    store.recordDirectFinance({...recheck,checkedAt:new Date(Date.now()+3000).toISOString(),comparison})
    expect(buildMessage(status())).toContain('Four Finance settings matched')
    expect(status().ledger?.current).toBe(false)
    expect(creationEnabled(dir,next,target,account.username)).toBe(false)
    expect(()=>store.saveCreationAttempt({...entry,selection:next})).toThrow()
    expect(store.creationAttempt(next,target)?.state).toBe('confirmed')
  }finally{store.close();rmSync(dir,{recursive:true,force:true})}
})

it('reopens the last incomplete ledger inspection only for this exact model, mapping and attempt',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ledger-observation-'))
  let store=new BlueprintStore(dir,[])
  try{
    const {id}=store.startFinanceCompany({name:'North',entity:'NW02',owner:'Owner',country:'US',currency:'USD',
      ledger:'Shared',calendar:'Fiscal',paths:['Record to report'],version:1,id:'core-finance'})
    const first=store.companyDesign(id)
    const base=first.history[0].draft
    const draft={...base,core:{...base.core,environmentId:target.environment,profile}}
    const view=store.saveCompanyDesign({company:id,reviewed:false,draft,previous:1,fingerprint:first.fingerprint})
    const selected=ledgerSelection(view,true)!
    const selection={...selected,afterSetup:true as const}
    const started=new Date(Date.now()-5000).toISOString()
    const observation={finding:'blank' as const,checkedAt:new Date().toISOString()}
    const inspect=()=>store.recordLedgerInspection(selection,target,observation)
    const progress=()=>buildProgress(store.companyDesign(id),store,()=>target)!
    expect(inspect).toThrow()
    for(const state of ['pending','acknowledged','confirmed'] as const)
      store.saveCreationAttempt({selection,host:target.host,tenant:target.tenantId,started,state})
    inspect()
    store.close()
    store=new BlueprintStore(dir,[])
    expect(progress().inspection).toEqual(observation)
    expect(buildMessage(progress())).toContain('empty')
    expect(progress().ledger).toBeUndefined()
    expect(progress().check).toBeUndefined()
    expect(JSON.stringify(progress())).not.toContain(target.clientId)
    for(const delta of [{tenantId:randomUUID()},{clientId:randomUUID()},{companyId:'XYZ'},{environment:randomUUID()},{host:'other.operations.dynamics.com'}])
      expect(buildProgress(view,store,()=>({...target,...delta}))?.inspection).toBeUndefined()
    expect(buildProgress({...view,fingerprint:'e'.repeat(64)},store,()=>target)?.inspection).toBeUndefined()
    expect(()=>store.recordLedgerInspection({...selection,entity:'NW03'},target,observation)).toThrow()
    expect(()=>store.recordLedgerInspection(selection,target,{...observation,secret:'not allowed'})).toThrow()
    store.recordLedgerInspection(selection,target,{...observation,finding:'same'})
    expect(progress().inspection?.finding).toBe('same')
    expect(progress().ledger).toBeUndefined()
    expect(progress().check).toBeUndefined()
    const pending={selection,host:target.host,tenant:target.tenantId,started,state:'pending' as const}
    store.saveCreationAttempt(pending,true)
    expect(progress().inspection).toBeUndefined()
    store.saveCreationAttempt({...pending,state:'uncertain'},true)
    inspect()
    expect(progress().inspection).toEqual(observation)
    expect(buildMessage(progress())).toContain('Reconcile')
    expect(progress().ledger?.state).toBe('uncertain')
    store.saveCompanyDesign({company:id,reviewed:false,draft,previous:2,fingerprint:view.fingerprint})
    expect(progress().inspection).toBeUndefined()
    expect(inspect).toThrow()
  }finally{store.close();rmSync(dir,{recursive:true,force:true})}
})

it('pins a company invoice check to the adopted starter and current matching Finance observation',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'invoice-binding-'))
  const store=new BlueprintStore(dir,[])
  try{
    const {id}=store.startFinanceCompany({name:'North',entity:'NW02',owner:'Owner',country:'US',currency:'USD',
      ledger:'Shared',calendar:'Fiscal',paths:['Record to report','Source to pay'],version:1,id:'core-finance'})
    const first=store.companyDesign(id)
    const base=first.history[0].draft
    const draft={...base,core:{...base.core,environmentId:target.environment,profile}}
    const saved=store.saveCompanyDesign({company:id,reviewed:false,draft,previous:1,fingerprint:first.fingerprint})
    const selected=ledgerSelection(saved,true)!
    const started=new Date(Date.now()-1800000).toISOString()
    for(const ledger of [false,true])for(const state of ['pending','acknowledged','confirmed'] as const)
      store.saveCreationAttempt({selection:{...selected,afterSetup:true},host:target.host,tenant:target.tenantId,started,state},ledger)
    const pack=await invoiceStarter(getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!)
    const namespace='finance-invoice-v'+pack.revision
    const imported=await store.importPack(JSON.stringify(pack),{namespace,idempotencyKey:namespace,localOwner:'Accounts payable',requestHash:'a'.repeat(64)})
    const source=imported.result.pack.processes[0].process
    const p=store.adoptProcess({companyId:id,companyVersion:1,processId:source.id,processVersion:1,blueprintVersion:1,
      owner:'Accounts payable',reviewer:'AP lead',today:'',changes:'',goal:'Resolve exceptions',metric:'Duration',direction:'reduce'})
    const changed=store.companyDesign(id)
    const input={company:id,process:p.id,version:3,blueprintVersion:1,fingerprint:changed.fingerprint}
    await expect(store.invoiceBinding(input,target)).rejects.toThrow()
    const current=store.saveCompanyDesign({company:id,reviewed:false,draft,previous:2,fingerprint:changed.fingerprint})
    const selection=ledgerSelection(current,true)!
    const comparison={country:true,currency:true,calendar:true,ledger:true}
    await expect(store.invoiceBinding(input,target)).rejects.toThrow()
    for(const [offset,ledger] of [[-1200000,true],[60000,true],[0,false]] as const){
      store.recordDirectFinance({selection,target,checkedAt:new Date(Date.now()+offset).toISOString(),comparison:{...comparison,ledger}})
      await expect(store.invoiceBinding(input,target)).rejects.toThrow()
    }
    store.recordDirectFinance({selection,target,comparison,checkedAt:new Date().toISOString()})
    await expect(store.invoiceBinding(input,target)).resolves.toMatchObject({process:p.id,selection:{entity:'NW02',version:3}})
    for(const delta of [{process:source.id},{company:randomUUID()},{fingerprint:'b'.repeat(64)},{version:2},{blueprintVersion:2}])
      await expect(store.invoiceBinding({...input,...delta},target)).rejects.toThrow()
    for(const delta of [{host:'other.operations.dynamics.com'},{tenantId:randomUUID()},{environment:randomUUID()}])
      await expect(store.invoiceBinding(input,{...target,...delta})).rejects.toThrow()
    store.saveEditedBlueprint({...store.getBlueprint(p.blueprintId)!,name:'New steps'})
    await expect(store.invoiceBinding(input,target)).rejects.toThrow()
  }finally{store.close();rmSync(dir,{recursive:true,force:true})}
})
