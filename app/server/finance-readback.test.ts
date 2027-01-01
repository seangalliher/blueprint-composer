import { randomUUID } from 'node:crypto'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect,it,vi } from 'vitest'
import { ledgerSelection } from '../src/domain/ledger-check.js'
import { profileFields } from '../src/domain/entity-intent.js'
import { BlueprintStore } from './store.js'
import { compareFinance } from './erp-read.js'
import { erpSession } from './erp-mcp.js'

const scope={id:randomUUID(),version:1,entity:'NW02',environment:randomUUID(),afterSetup:true as const,
  fingerprint:'f'.repeat(64),country:'US',currency:'USD',calendar:'Fiscal',ledger:'Shared'}
const target={tenantId:randomUUID(),clientId:randomUUID(),environment:scope.environment,
  sandbox:true as const,companyId:'DAT',host:'demo.operations.dynamics.com'}
const comparison={country:true,currency:true,calendar:true,ledger:true}
const company={LegalEntityId:'NW02',AddressCountryRegionISOCode:'US'}
const ledger={LegalEntityId:'NW02',AccountingCurrency:'USD',FiscalCalendar:'Fiscal',ChartOfAccounts:'Shared'}
function transport(companies:unknown[],books:unknown[],valid=()=>true){
  const queries:string[]=[]
  const send:typeof fetch=async(url,init)=>{
    expect(url).toBe('https://demo.operations.dynamics.com/mcp')
    const {id,method,params}=JSON.parse(String(init?.body))
    if(!id)return new Response(null,{status:202})
    const field={type:'string'}
    if(id>2){
      expect(method).toBe('tools/call')
      expect(params.name).toBe('data_find_entities_sql')
      expect(params.arguments.companyId).toBe('DAT')
      queries.push(params.arguments.sqlExpression)
    }
    const result=id===1?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:id===2?{
      tools:[{name:'data_find_entities_sql',inputSchema:{type:'object',properties:{companyId:field,sqlExpression:field}}}],
    }:{content:[{type:'text',text:JSON.stringify({Result:{Value:id===3?companies:books}})}]}
    return Response.json({jsonrpc:'2.0',id,result})
  }
  return {queries,read:()=>compareFinance(target,scope,'temporary',new AbortController().signal,valid,send)}
}
it('checks the intended company twice and reports differences without returning business records',async()=>{
  const test=transport([company],[{...ledger,FiscalCalendar:'Other'}])
  expect(await test.read()).toEqual({...comparison,calendar:false})
  expect(test.queries).toEqual([
    "SELECT TOP 2 LegalEntityId, AddressCountryRegionISOCode FROM LegalEntities WHERE LegalEntityId = 'NW02'",
    "SELECT TOP 2 LegalEntityId, AccountingCurrency, FiscalCalendar, ChartOfAccounts FROM Ledgers WHERE LegalEntityId = 'NW02'",
  ])
})
it('rejects missing, duplicate, cross-company and partial responses and stops after a changed design',async()=>{
  for(const rows of [[],[company,company],[{...company,LegalEntityId:'NO'}],[{}]]){
    const test=transport(rows,[ledger])
    await expect(test.read()).rejects.toThrow()
    expect(test.queries).toHaveLength(1)
  }
  for(const rows of [[],[ledger,ledger],[{...ledger,LegalEntityId:'NO'}],[{...ledger,AccountingCurrency:''}]])
    await expect(transport([company],rows).read()).rejects.toThrow()
  let checks=0
  const stale=transport([company],[ledger],()=>++checks<3)
  await expect(stale.read()).rejects.toThrow()
  expect(stale.queries).toHaveLength(1)
})
it.each(['ok','late','wrong operation'])('binds direct comparison to one approved session · %s',async mode=>{
  const save=vi.fn()
  const login=vi.fn(async()=>({username:'user',tenant:target.tenantId,token:'temporary'}))
  const select=vi.fn(()=>scope)
  const compare=vi.fn(async()=>{
    if(mode==='late')select.mockReturnValue({...scope,version:2})
    return comparison
  })
  const run=erpSession(select,()=>target,login,undefined,undefined,{save,latest:()=>undefined},compare)
  expect(await run({action:'latest',scope})).toEqual({state:'none'})
  expect(login).not.toHaveBeenCalled()
  const review=await run({action:'prepare',scope})
  if(review.state!=='review')throw Error()
  const session=await run({action:'connect',scope,key:review.key})
  if(session.state!=='waiting')throw Error()
  const status=await run({action:'status',id:session.id})
  if(status.state!=='confirm')throw Error()
  const command={action:mode==='wrong operation'?'check':'compare',id:session.id,confirmation:status.confirmation}
  const result=await run(command)
  expect(result.state).toBe(mode==='ok'?'compared':'stopped')
  expect(save).toHaveBeenCalledTimes(mode==='ok'?1:0)
  expect((await run(command)).state).toBe('stopped')
  expect(compare).toHaveBeenCalledTimes(mode==='wrong operation'?0:1)
  expect(JSON.stringify([result,save.mock.calls])).not.toContain('temporary')
})
it('reopens historical comparisons only for the saved revision and registration',()=>{
  const path=mkdtempSync(join(tmpdir(),'readback-'))
  let store=new BlueprintStore(path,[])
  try{
    const {id}=store.startFinanceCompany({name:'North',entity:'NW02',owner:'Owner',country:'US',currency:'USD',
      ledger:'Shared',calendar:'Fiscal',paths:['Record to report'],version:1,id:'core-finance'})
    const first=store.companyDesign(id)
    const base=first.history[0].draft
    const draft={...base,core:{...base.core,environmentId:target.environment,profile:Object.fromEntries(profileFields.map(([key])=>[key,'Test']))}}
    const input={company:id,reviewed:false,draft,previous:1,fingerprint:first.fingerprint}
    const saved=store.saveCompanyDesign(input)
    const selection=ledgerSelection(saved,true)!
    const receipt={selection,comparison,target,checkedAt:new Date().toISOString()}
    store.recordDirectFinance(receipt)
    store.close()
    store=new BlueprintStore(path,[])
    expect(store.latestDirectFinance(selection,target)).toEqual(receipt)
    expect(store.latestDirectFinance(selection,{...target,tenantId:randomUUID()})).toBeUndefined()
    store.saveCompanyDesign({...input,previous:2,fingerprint:saved.fingerprint})
    expect(store.latestDirectFinance(selection,target)).toBeUndefined()
    expect(()=>store.recordDirectFinance(receipt)).toThrow()
  }finally{store.close();rmSync(path,{recursive:true,force:true})}
})
