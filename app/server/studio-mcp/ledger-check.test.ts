import { expect, it } from 'vitest'
import { companyNextStep } from '../../src/domain/ledger-check.js'
import { compileLedgerCheck, ledgerEvidence } from './ledger-check.js'

const scope = {id:crypto.randomUUID(),version:1,fingerprint:'a'.repeat(64),environment:crypto.randomUUID(),
  entity:'TEST',country:'US',currency:'USD',calendar:'Year',ledger:'Shared'}
const connection = {connectorId:'shared_dynamicsax',isOwner:true,status:'Connected',connectionId:'finance',connectionReferenceLogicalName:'ref'}
const compile = (patch={})=>compileLedgerCheck({...scope,...patch},'demo.operations.dynamics.com',[connection])
it('selects a fixed projection from only the requested company',()=>{
  const flow = compile()
  expect(Object.keys(flow.connections)).toEqual(['shared_dynamicsax'])
  const actions = Object.values(flow.definition.actions) as {type:string;inputs:{host:{operationId:string};parameters:object}}[]
  const reads = actions.filter(x=>x.type==='OpenApiConnection')
  expect(reads.map(x=>x.inputs.host.operationId)).toEqual(['GetItems','GetItems'])
  expect(reads.map(x=>x.inputs.parameters)).toEqual(['LegalEntities','Ledgers'].map((table,i)=>({
    table,dataset:'demo.operations.dynamics.com','cross-company':true,$top:2,$filter:"LegalEntityId eq 'test'",
    $select:i?'LegalEntityId,AccountingCurrency,FiscalCalendar,ChartOfAccounts':'LegalEntityId,AddressCountryRegionISOCode',
  })))
  for (const patch of [{entity:"a'"},{ledger:'@triggerBody()'},{calendar:'@{body()}'},{address:'not allowed'}])
    expect(()=>compile(patch)).toThrow()
})
it('limits preflight to proposed keys and requires complete evidence for all five lookups',()=>{
  const flow=compile({preflight:true})
  const actions=Object.values(flow.definition.actions) as {type:string;inputs:{host:{operationId:string};parameters:object}}[]
  const reads=actions.filter(a=>a.type==='OpenApiConnection')
  expect(reads).toHaveLength(5)
  for(const row of reads)expect(row.inputs.host.operationId).toBe('GetItems')
  expect(reads.map(r=>r.inputs.parameters)).toEqual([
    ['LegalEntities','LegalEntityId','test'],['Ledgers','LegalEntityId','test'],['Currencies','CurrencyCode','USD'],
    ['FiscalCalendarsEntity','CalendarId','Year'],['ChartOfAccounts','ChartOfAccounts','Shared'],
  ].map(([table,column,key])=>({dataset:'demo.operations.dynamics.com',table,'cross-company':true,
    $select:column,$filter:column+" eq '"+key+"'", $top:2})))
  const evidence=['Request_check_passed','Identity_check_passed','Read_Entity','Read_Books','Read_Currency',
    'Read_Calendar','Read_Chart','Entity_differs','Books_matches','Currency_matches','Calendar_differs','Chart_matches']
    .map(actionName=>({actionName,status:'Succeeded'}))
  expect(ledgerEvidence(evidence,true)).toEqual({companyVisible:false,ledgerVisible:true,currency:true,calendar:false,ledger:true})
  expect(ledgerEvidence(evidence)).toBeUndefined()
  for (const item of evidence) expect(ledgerEvidence(evidence.filter(x=>x!==item),true)).toBeUndefined()
  expect(ledgerEvidence([...evidence,{actionName:'Entity_matches',status:'Succeeded'}],true)).toBeUndefined()
})
it('prioritizes partial setup over unresolved reference data and never treats invisibility as clearance',()=>{
  const ready={companyVisible:false,ledgerVisible:false,currency:true,calendar:true,ledger:true}
  expect(companyNextStep(ready,true)).toContain('similar legal names')
  expect(companyNextStep(ready,false)).toContain('Prepare legal entity')
  expect(companyNextStep({...ready,companyVisible:true,ledgerVisible:true},true)).toContain('existing company')
  expect(companyNextStep({...ready,ledgerVisible:true,currency:false},true)).toContain('reconcile')
  expect(companyNextStep({...ready,ledger:false},true)).toContain('Chart of accounts')
  expect(companyNextStep({},false)).toContain('incomplete')
})
it('discards missing, duplicate, contradictory or failed evidence',()=>{
  const actions=['Company','Ledger','Request_check_passed','Identity_check_passed','Country_matches',
    'Currency_matches','Calendar_matches','Chart_differs'].map(actionName=>({actionName,status:'Succeeded'}))
  expect(ledgerEvidence(actions)).toEqual({country:true,currency:true,calendar:true,ledger:false})
  for (const action of actions) {
    expect(ledgerEvidence(actions.filter(x=>x!==action))).toBeUndefined()
    expect(ledgerEvidence([...actions,action])).toBeUndefined()
    expect(ledgerEvidence(actions.map(x=>x===action?{...x,status:'Failed'}:x))).toBeUndefined()
  }
  for(const actionName of ['Chart_matches','Identity_check_stop','Unexpected'])
    expect(ledgerEvidence([...actions,{actionName,status:'Succeeded'}])).toBeUndefined()
})
