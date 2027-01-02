import { randomUUID } from 'node:crypto'
import { it,expect } from 'vitest'
import { companyRecord,type Attempt } from '../src/domain/finance-creation.js'
import { erpSession } from './erp-mcp.js'
import { inspectLedger } from './erp-read.js'
import { ledgerRecord } from '../src/domain/finance-creation.js'

const profile={legalName:'North',language:'en-us',timeZone:'Test',localization:'USA',
  description:'Office',street:'Example',city:'Denver',region:'CO',postalCode:'80202',addressCountry:'USA',purpose:'Office'}
const scope={id:randomUUID(),version:1,entity:'NW02',environment:randomUUID(),afterSetup:true as const,
  fingerprint:'f'.repeat(64),country:'US',currency:'USD',calendar:'Fiscal',ledger:'Shared'}
const target={tenantId:randomUUID(),clientId:randomUUID(),environment:scope.environment,
  sandbox:true as const,companyId:'DAT',host:'demo.operations.dynamics.com'}
const account={username:'tester',tenant:target.tenantId,token:'test-token'}
const string={type:'string'}
const properties={
  data_find_entities_sql:{sqlExpression:string,companyId:string},
  form_open_menu_item:{name:string,type:string,companyId:string},
  form_open_lookup:{lookupName:string},
  form_filter_grid:{gridName:string,gridColumnName:string,gridColumnValue:string},
  form_select_grid_row:{gridName:string,rowNumber:{type:'integer'},marking:string},
  form_save_form:{},
}
function fixture(mode:string){
  let opened=0,lookups=0,saves=0,step=0,interrupted=false
  const bound=mode.startsWith('bound')
  let current:Attempt|undefined
  const session=randomUUID()
  const picked:(number|string)[]=[]
  let ledgerReads=0
  const ledger={LegalEntityId:scope.entity,...ledgerRecord(scope)}
  const send:typeof fetch=async(url,init)=>{
    expect(url).toBe('https://demo.operations.dynamics.com/mcp')
    const {id,params}=JSON.parse(String(init?.body))
    if(!id)return new Response(null,{status:202})
    const result=(value:object)=>Response.json({jsonrpc:'2.0',id,result:value})
    if(id===1)return result({protocolVersion:'2025-06-18',capabilities:{tools:{}}})
    if(id===2)return result({tools:Object.entries(properties).map(([name,properties])=>({
      name,inputSchema:{type:'object',properties:name==='form_select_grid_row' && bound
        ? {...properties,expectedRowId:string} : name==='form_select_grid_row' && ['string','number','boolean'].includes(mode)
        ? {...properties,rowNumber:{type:mode}} : properties},
    })).filter(t=>mode!=='missing tool'||t.name!=='form_save_form')})
    const reply=(Result:unknown)=>result({content:[{type:'text',text:JSON.stringify({Result})}]})
    const rows=(...Value:unknown[])=>reply({Value})
    function form(Result:unknown){
      if(bound){
        const reference={HasLookup:true,Value:'',IsEditable:false}
        const currency={HasLookup:true,Value:'',...(mode==='bound locked'?{IsEditable:false}:{})}
        const parent='Ledger_'+name
        const lookup=typeof Result==='object'
        const Form=lookup?{Grid:{Grid:Result}}:{
          ReferenceGroup:{Ledger_ChartOfAccounts:reference,Ledger_FiscalCalendar:reference},
          Tab:{Currency:{Children:{Input:{Ledger_AccountingCurrency:currency,Ledger_ReportingCurrency:currency}}}},
        }
        return result({content:[{type:'text',text:JSON.stringify({
          Result:lookup?'Lookup opened':Result,SessionId:session,
          FormState:{Name:lookup?'Lookup':'Ledger',Company:scope.entity,Form,...(lookup?{
            LookupState:mode==='bound closed'?'Closed':'Open',Summary:'Options',
            ParentFormName:mode==='bound other form'?'Other':'Ledger',
            ParentControlName:mode==='bound other control'?'Other':parent,
          }:{})},
        })}]})
      }
      if(!mode.startsWith('state'))return reply(Result)
      const control={HasLookup:true,IsEditable:mode!=='state locked'}
      const lookup=typeof Result==='object'
      const Form=lookup
        ? {Grid:{[mode==='state wrong grid'?'Other':'Grid']:Result}}
        : {ReferenceGroup:{Ledger_ChartOfAccounts:control,Ledger_FiscalCalendar:control},
          Tab:{Currency:{Children:{Input:{Ledger_AccountingCurrency:control,Ledger_ReportingCurrency:control}}}}}
      return result({content:[{type:'text',text:JSON.stringify({
        Result:lookup?'Lookup opened':Result,SessionId:lookup&&mode==='state changed'?randomUUID():session,
        FormState:{Name:'Ledger',Company:mode==='state wrong company'?'OTHER':scope.entity.toLowerCase(),Form},
        Context:{controlValueFormatSettings:{},Guidance:'Example'},DeepLinks:[{Url:'https://example.invalid',Label:'Example'}],
        ...(mode==='state warning'?{Messages:[{Type:'Warning'}]}:{}),
      })}]})
    }
    const args=params.arguments
    if(params.name==='data_find_entities_sql'){
      const q=args.sqlExpression
      if(q.includes(' FROM LegalEntities '))return rows({...companyRecord(scope,profile),AddressCountryRegionISOCode:'US'})
      expect(args.companyId).toBe(scope.entity)
      if(q.includes(' FROM Ledgers ')){
        ledgerReads++
        const blank={LegalEntityId:scope.entity,ChartOfAccounts:'',FiscalCalendar:'',AccountingCurrency:'',ReportingCurrency:''}
        if(!saves){
          if(mode==='partial')return rows({...blank,ReportingCurrency:'USD'})
          if(mode==='blank race' && step===4)return rows({...blank,FiscalCalendar:'Other'})
          if(mode==='blank vanished' && opened)return rows()
          if(mode==='missing becomes blank')return ledgerReads>1?rows(blank):rows()
          if(mode==='late blank')return step===4?rows(blank):rows()
          if(mode==='blank on open')return opened?rows(blank):rows()
          if(mode==='blank disappears' && ledgerReads>1)return rows()
          if(mode==='blank null')return rows({...blank,AccountingCurrency:null})
          if(mode.startsWith('blank'))return rows(blank)
        }
        if(mode==='late race' && step===4)return rows(ledger)
        if(mode==='interrupted' && saves && !interrupted){interrupted=true;throw Error()}
        if(mode==='conflict'||(mode==='drift'&&saves))return rows({...ledger,ChartOfAccounts:'Other'})
        return mode==='existing'||saves||(mode==='race'&&opened)?rows(ledger):rows()
      }
      if(q.includes(' FROM Currencies '))return rows({CurrencyCode:'USD'})
      if(q.includes(' FROM FiscalCalendarsEntity '))return rows({CalendarId:'Fiscal'})
      if(q.includes(' FROM ChartOfAccounts '))return rows({ChartOfAccounts:'Shared'})
    }
    const [name,want]=Object.entries(ledgerRecord(scope))[step]??[]
    if(params.name==='form_open_menu_item'){
      expect(current?.state).toBe('pending')
      expect(args).toEqual({name:'Ledger',type:'Display',companyId:scope.entity})
      opened++
      return form('Ledger')
    }
    const column=bound && step===1?'SysGen_CalendarId':step<2?'SysGen_Name':'Sel'
    if(bound && (params.name==='form_open_lookup'||params.name==='form_filter_grid')){
      const filter=params.name==='form_filter_grid'
      if(!filter){
        lookups++
        expect(args.lookupName).toBe('Ledger_'+name)
      }else expect(args).toEqual({gridName:'Grid',gridColumnName:column,gridColumnValue:want})
      const key='Localized key'
      return form({Name:'Grid',Columns:[
        {Name:mode==='bound other key'?'Other':column,Label:key,IsFilterable:true},
        {Name:'Description',Label:mode==='bound same label'?key:'Description'},
      ],Pagination:{HasNextPage:!filter||mode==='bound paged'?'True':'False',HasPrevPage:'False'},
      Rows:[
        {RowNumber:'0',RowId:'other',Values:{[key]:mode==='bound duplicate'?want:'Wrong',Description:want}},
        {RowNumber:String(filter?step+4:1),RowId:mode==='bound no id'?undefined:mode==='bound reused id'?'other':'key-'+step,
          Values:{[key]:mode==='bound description only'?'Wrong':want}},
      ]})
    }
    const row=(index:number,value:string)=>({RowNumber:String(index),Values:{[column]:value}})
    if(params.name==='form_open_lookup'){
      lookups++
      expect(args.lookupName).toBe('Ledger_'+name)
      return form({Rows:[row(0,'Wrong')]})
    }
    if(params.name==='form_filter_grid'){
      expect(args).toEqual({gridName:'Grid',gridColumnName:column,gridColumnValue:want})
      if(mode==='missing row')return form({Rows:[row(0,'Wrong')]})
      if(mode==='duplicate')return form({Rows:[row(1,want),row(2,want)]})
      return form({Rows:[row(0,'Wrong'),row(step+4,want)]})
    }
    if(params.name==='form_select_grid_row'){
      if(bound){
        expect(args.expectedRowId).toBe('key-'+step)
        if(mode==='bound stale row')return result({isError:true,content:[]})
      }
      picked.push(args.rowNumber)
      step++
      return form('Selected')
    }
    if(params.name==='form_save_form'){
      saves++
      if(mode==='timeout')throw Error()
      return form(mode==='wrong form'?'Form _form saved successfully':'Form Ledger_form saved successfully')
    }
    throw Error()
  }
  const inspections:unknown[]=[]
  const run=erpSession(()=>scope,()=>target,async()=>account,undefined,undefined,{latest:()=>undefined,save:()=>{throw Error()}},undefined,{
    profile:()=>profile,enabled:()=>false,save:()=>{throw Error()},
    previous:()=>mode==='no receipt'?undefined:{state:'confirmed',host:target.host,tenant:target.tenantId,selection:scope,started:new Date().toISOString()},
    ledger:{previous:()=>current,save:value=>{current=value},enabled:()=>mode!=='blank disabled',
      inspected:(s,t,observation)=>{expect(s).toEqual(scope);expect(t).toEqual(target);inspections.push(observation)},
      inspect:(t,s,p,token,signal,valid)=>inspectLedger(t,s,p,token,signal,valid,send)},
  })
  async function review(){
    const plan=await run({action:'prepare',scope})
    if(plan.state!=='review')throw Error()
    const session=await run({action:'connect',scope,key:plan.key})
    if(session.state!=='waiting')throw Error()
    const who=await run({action:'status',id:session.id})
    if(who.state!=='confirm')throw Error()
    return run({action:'inspectLedger',id:session.id,confirmation:who.confirmation})
  }
  return {run,review,inspections,failure:()=>current?.failure,lookups:()=>lookups,stats:()=>({opened,picked,saves,state:current?.state})}
}
it.each(['existing','conflict','partial','blank disabled','missing tool','boolean','no receipt'])('keeps existing or ineligible ledgers untouched · %s',async mode=>{
  const f=fixture(mode)
  const result=await f.review()
  if(mode==='no receipt')expect(result.state).toBe('stopped')
  else{
    if(result.state!=='planned')throw Error()
    expect(result.plan.matches).toBe(mode==='existing')
    expect(result.approval).toBeUndefined()
  }
  expect(f.stats().opened).toBe(0)
})
it.each(['late blank','race','late race'])('blocks a ledger that appears during setup · %s',async mode=>{
  const f=fixture(mode)
  const first=await f.review()
  if(first.state!=='planned'||!first.approval)throw Error()
  const command={action:'ledger',initial:'unseen',code:scope.entity,id:first.id,approval:first.approval,ownerConfirmed:true}
  expect((await f.run(command)).state).toBe('stopped')
  expect(f.lookups()).toBe(mode==='late race'||mode==='late blank'?4:0)
  expect(f.stats()).toEqual({opened:1,saves:0,picked:mode==='late race'||mode==='late blank'?[4,5,6,7]:[],state:'uncertain'})
  expect((await f.run(command)).state).toBe('stopped')
  const review=await f.review()
  if(review.state!=='planned')throw Error()
  expect(review.approval).toBeUndefined()
  expect(review.plan.attempt?.state).toBe('uncertain')
  expect(review.plan.matches).toBe(mode!=='late blank')
  expect(review.plan.blankLedger===true).toBe(mode==='late blank')
  expect(f.stats()).toMatchObject({opened:1,saves:0})
})
it.each(['blank','blank null','blank on open'])('initializes only empty settings in the verified managed company · %s',async mode=>{
  const f=fixture(mode)
  const result=await f.review()
  if(result.state!=='planned'||!result.approval)throw Error()
  const initial=mode==='blank on open'?'unseen':'blank'
  expect(f.inspections).toEqual([{finding:initial,checkedAt:expect.any(String)}])
  expect(!!result.plan.blankLedger).toBe(initial==='blank')
  expect(f.stats()).toEqual({opened:0,picked:[],saves:0,state:undefined})
  const command={action:'ledger',initial,code:scope.entity,id:result.id,approval:result.approval,ownerConfirmed:true}
  expect(await f.run(command)).toMatchObject({state:'created',ledger:true})
  expect((await f.run(command)).state).toBe('stopped')
  expect(await f.review()).not.toHaveProperty('approval')
  expect(f.stats()).toEqual({opened:1,picked:[4,5,6,7],saves:1,state:'confirmed'})
})
it.each(['blank disappears','missing becomes blank','blank wrong approval','blank vanished','blank race'])('refuses a changed or unreviewed initial state · %s',async mode=>{
  const f=fixture(mode)
  const result=await f.review()
  if(result.state!=='planned'||!result.approval)throw Error()
  const initial=result.plan.blankLedger && mode!=='blank wrong approval'?'blank':'unseen'
  const command={action:'ledger',initial,code:scope.entity,id:result.id,approval:result.approval,ownerConfirmed:true}
  expect((await f.run(command)).state).toBe('stopped')
  const opened=mode==='blank vanished'||mode==='blank race'
  expect(f.stats()).toMatchObject({opened:opened?1:0,saves:0,state:opened?'uncertain':undefined})
  if(opened)expect(await f.review()).not.toHaveProperty('approval')
})
it.each(['interrupted','timeout','drift'])('reinspects the ledger without repeating a save · %s',async mode=>{
  const f=fixture(mode)
  const first=await f.review()
  if(first.state!=='planned'||!first.approval)throw Error()
  const result=await f.run({action:'ledger',initial:'unseen',code:scope.entity,id:first.id,approval:first.approval,ownerConfirmed:true})
  expect(result.state).toBe('stopped')
  expect(f.stats().state).toBe(mode==='timeout'?'uncertain':'acknowledged')
  const review=await f.review()
  expect(review.state).toBe(mode==='interrupted'?'reconciled':'planned')
  expect(f.stats().state==='confirmed').toBe(mode==='interrupted')
  expect(await f.review()).not.toHaveProperty('approval')
  expect(f.stats()).toMatchObject({opened:1,saves:1})
})
it.each(['state','state locked','state wrong company','state changed','state warning','state wrong grid','ok','string','number','wrong form','drift','duplicate','missing row','timeout','swapped action'])('checks all lookups and reconciles once · %s',async mode=>{
  const f=fixture(mode)
  const result=await f.review()
  if(result.state!=='planned'||!result.approval)throw Error()
  expect(result.plan.ledger).toBe(true)
  const command={action:mode==='swapped action'?'create':'ledger',...(mode!=='swapped action'?{initial:'unseen'}:{}),code:scope.entity,id:result.id,approval:result.approval,ownerConfirmed:true}
  const out=await f.run(command)
  const success=['state','ok','number','string'].includes(mode)
  expect(out.state).toBe(success?'created':'stopped')
  if(success)expect(f.stats()).toEqual({opened:1,saves:1,picked:mode==='string'?['4','5','6','7']:[4,5,6,7],state:'confirmed'})
  else expect(f.stats().state).not.toBe('confirmed')
  expect((await f.run(command)).state).toBe('stopped')
  expect(f.stats().saves).toBe(['state','ok','number','string','wrong form','drift','timeout'].includes(mode)?1:0)
})
it('binds each translated lookup to the requested field and the exact filtered row identity',async()=>{
  const f=fixture('bound')
  const review=await f.review()
  if(review.state!=='planned'||!review.approval)throw Error()
  const command={action:'ledger',initial:'unseen',code:scope.entity,id:review.id,approval:review.approval,ownerConfirmed:true}
  expect(await f.run(command)).toMatchObject({state:'created',ledger:true})
  expect(await f.review()).not.toHaveProperty('approval')
  expect(f.stats()).toEqual({opened:1,picked:[4,5,6,7],saves:1,state:'confirmed'})
})
it.each(['locked','other form','other control','closed','other key','same label','paged','no id','reused id',
  'duplicate','description only','stale row'])('stops a mismatched lookup without a save · %s',async reason=>{
  const f=fixture('bound '+reason)
  const review=await f.review()
  if(review.state!=='planned'||!review.approval)throw Error()
  const command={action:'ledger',initial:'unseen',code:scope.entity,id:review.id,approval:review.approval,ownerConfirmed:true}
  expect((await f.run(command)).state).toBe('stopped')
  expect(f.failure()).toBe(reason==='locked'?'ledgerOpen':reason==='stale row'?'ledgerSelect':'ledgerLookup')
  expect(await f.review()).not.toHaveProperty('approval')
  expect(f.stats()).toEqual({opened:1,picked:[],saves:0,state:'uncertain'})
})
