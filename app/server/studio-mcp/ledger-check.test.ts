import { expect, it } from 'vitest'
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
