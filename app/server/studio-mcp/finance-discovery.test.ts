import { expect, it } from 'vitest'
import { financeTarget } from '../../src/domain/finance-discovery.js'
import { inspectFinance } from './finance-discovery.js'
import { requireCompletePage } from './guided.js'
import type { StudioConnection } from './connection.js'
import { snapshotTool, type ContractSnapshot } from './contract.js'

const target = { account:'test@example.org',signInKey:'test',environment:crypto.randomUUID(),host:'demo.operations.dynamics.com' }
const tools = [{ name:'discover_resources',inputSchema:{type:'object'} }]
const baseline = async () => ({onlineTools:tools.map(snapshotTool)} as ContractSnapshot)
const owned = {connectorId:'shared_dynamicsax',isOwner:true,status:'Connected',connectionId:'private'}
function check(mode:string, calls:string[] = []) {
  const environmentId = target.environment
  const c = {
    runExclusive: (run:()=>Promise<unknown>) => run(),
    onlineToolDescriptors:async()=>tools,
    status:async()=>({
      signedIn:true,ready:true,environmentAllowed:true,signInKey:'test',
      account:mode==='switch' && calls.length===4 ? 'other' : target.account,
      environment:{id:environmentId,type:mode==='production'?'Production':'Sandbox'},
    }),
    clearReadCache:async()=>{},
    callOnlineTool:async(tool:string,{action,parameters}:{action:string;parameters:Record<string,unknown>})=>{
      expect(tool).toBe('discover_resources')
      const reply = (fields:object)=>({json:{environmentId,...fields}})
      if(action==='list_connections'){
        calls.push(action)
        const connections=mode==='ambiguous'?[owned,owned]:[owned]
        return reply({connections,count:connections.length,connectionsComplete:mode!=='incomplete'})
      }
      const ids={connectorId:'shared_dynamicsax',operationId:'GetItems'}
      if(action==='get_operation_schema'){
        calls.push(action)
        return reply({...ids,result:{Properties:{InputsDefinition:{properties:{
          dataset:{'x-ms-dynamic-list':{operationId:'GetDataSets'}},
          table:{'x-ms-dynamic-list':{operationId:mode==='drift'?'Other':'GetTables'}},
        }}}}})
      }
      expect(action).toBe('resolve_parameter_values')
      const key=(parameters.descriptor as {operationId:string}).operationId
      calls.push(key)
      const hosts=key==='GetDataSets'
      expect(parameters.parameterValues).toEqual(hosts?{}:{dataset:target.host})
      const names=hosts?[mode==='wrong URL'?'other':target.host]:['LegalEntities','CustomPrivateTable']
      return reply({...ids,connectionId:mode==='wrong connection'?'other':'private',
        environmentId:mode==='wrong environment'?'other':environmentId,
        result:{hasMore:!hosts && mode==='partial',value:names.map(value=>({value}))}})
    },
  } as unknown as StudioConnection
  return inspectFinance(c,baseline,target,requireCompletePage,()=>{})
}
it('returns only setup table names and scope after four fixed reads',async()=>{
  const calls:string[]=[]
  expect(await check('ok',calls)).toEqual({environment:target.environment,host:target.host,
    checkedAt:expect.any(String),listed:['LegalEntities']})
  expect(calls).toEqual(['list_connections','get_operation_schema','GetDataSets','GetTables'])
})
it.each(['switch','production','ambiguous','incomplete','drift','wrong URL','wrong connection','wrong environment','partial'])(
  'discards unverified metadata on %s',async mode=>{await expect(check(mode)).rejects.toThrow(mode==='partial'?'Guide check failed':'Unverified Finance metadata')})
it('rejects external hosts, proposal fields and caller-selected operations',()=>{
  for(const patch of [{host:'demo.operations.dynamics.com.example.org'},{profile:{}},{operationId:'GetItems'}])
    expect(financeTarget.safeParse({...target,...patch}).success).toBe(false)
})
