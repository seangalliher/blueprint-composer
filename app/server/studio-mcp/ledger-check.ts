import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { comparisons, ledgerScope, type LedgerScope } from '../../src/domain/ledger-check.js'
import { financeTarget } from '../../src/domain/finance-discovery.js'
import { manualCheck, type Binding } from './invoice-note.js'

const connectorId = 'shared_dynamicsax'
const fields = {
  LegalEntities: 'LegalEntityId,AddressCountryRegionISOCode',
  Ledgers: 'LegalEntityId,AccountingCurrency,FiscalCalendar,ChartOfAccounts',
}
export async function checkColumns(dataset: string, connectionId: string, discover: (action:string,args:object)=>Promise<unknown>, environment:string) {
  const descriptor = {
    operationId:'GetTable', parameters:{
      dataset:{parameterReference:'dataset',required:true}, table:{parameterReference:'table',required:true},
    }, itemValuePath:'Schema/Items',
  }
  for (const [table, names] of Object.entries(fields)) {
    const args = { connectorId, operationId:'GetItems', connectionId, descriptor, parameterValues:{dataset,table} }
    const schema = z.object({
      connectorId:z.literal(connectorId), connectionId:z.literal(connectionId), operationId:z.literal('GetItems'),
      environmentId:z.string(), result:z.object({ properties:z.record(z.string(),z.unknown()) }),
    }).parse(await discover('resolve_dynamic_schema',args))
    if (schema.environmentId.toLowerCase() !== environment.toLowerCase() ||
        names.split(',').some(k => !schema.result.properties[k])) throw Error('Finance fields unavailable')
  }
}

export function compileLedgerCheck(data: LedgerScope, dataset: string, bindings: Binding[]) {
  const target = ledgerScope.parse(data)
  financeTarget.shape.host.parse(dataset)
  const matches = bindings.filter(x => x.connectorId === connectorId && x.isOwner && x.status === 'Connected')
  const binding = matches[0]
  if (matches.length !== 1 || !binding?.connectionId || !binding.connectionReferenceLogicalName)
    throw Error('Review the Finance connection.')
  const connections = { [connectorId]: {
    api:{name:connectorId}, connectionName:binding.connectionId,
    connection:{connectionReferenceLogicalName:binding.connectionReferenceLogicalName},runtimeSource:'embedded',
  } }
  const actions:Record<string,unknown> = {}
  let prior = ''
  function add(key:string, action:object) {
    actions[key] = {metadata:{nodeId:key},...action,runAfter:prior ? {[prior]:['Succeeded']} : {}}
    prior = key
  }
  const branch = (key:string,stop = false) => ({[key]:{
    metadata:{nodeId:key},runAfter:{},
    ...(stop ? {type:'Terminate',inputs:{runStatus:'Cancelled'}} : {type:'Compose',inputs:key}),
  }})
  function gate(key:string, expressions:string[]) {
    add(key, {type:'If',expression:{and:expressions.map(x=>({equals:['@'+x,true]}))},
      actions:branch(key+'_passed'),else:{actions:branch(key+'_stop',true)}})
  }
  gate('Request_check',["equals(triggerBody()?['caseDetails'],'LEDGER/"+target.entity+"')"])
  const code = target.entity.toLowerCase()
  for (const [key,table] of [['Company','LegalEntities'],['Ledger','Ledgers']] as const) {
    add(key,{type:'OpenApiConnection',inputs:{
      host:{apiId:'/providers/Microsoft.PowerApps/apis/'+connectorId,connectionName:connectorId,operationId:'GetItems'},
      parameters:{dataset,table,'cross-company':true,$top:2,$select:fields[table],$filter:"LegalEntityId eq '"+code+"'"},
    }})
  }
  gate('Identity_check',['Company','Ledger'].flatMap(k=>[
    "equals(length(body('"+k+"')?['value']),1)",
    "empty(coalesce(body('"+k+"')?['@odata.nextLink'],''))",
    "equals(toLower(coalesce(body('"+k+"')?['value']?[0]?['LegalEntityId'],'')),'"+code+"')",
    ...comparisons.filter(row=>row[3]===k).map(row=>"not(empty(body('"+k+"')?['value']?[0]?['"+row[4]+"']))"),
  ]))
  for (const [name,key,,source,field] of comparisons) {
    add('Check_'+name,{ type:'If',expression:{and:[{equals:[
      "@body('"+source+"')?['value']?[0]?['"+field+"']",target[key],
    ]}]},actions:branch(name+'_matches'),else:{actions:branch(name+'_differs')} })
  }
  return manualCheck('PBC Ledger check '+target.entity+' '+randomUUID().slice(0,8),connections,actions)
}

export function ledgerEvidence(actions:{actionName:string;status:string}[]) {
  const states = new Map(actions.map(x=>[x.actionName,x.status]))
  const required = ['Request_check_passed','Company','Ledger','Identity_check_passed']
  const allowed = new Set([...required,'Request_check','Identity_check','Request_check_stop','Identity_check_stop',
    ...comparisons.flatMap(([name])=>['Check_'+name,name+'_matches',name+'_differs'])])
  if (states.size !== actions.length || required.some(k=>states.get(k)!=='Succeeded') ||
      actions.some(({actionName:k,status})=>!allowed.has(k) ||
        (k.endsWith('_stop') ? status!=='Skipped' : k.endsWith('_matches') || k.endsWith('_differs')
          ? !['Succeeded','Skipped'].includes(status) : status!=='Succeeded'))) return
  const result:Record<string,boolean> = {}
  for (const [name,key] of comparisons) {
    const match = states.get(name+'_matches')==='Succeeded'
    if (match === (states.get(name+'_differs')==='Succeeded')) return
    result[key] = match
  }
  return result
}
