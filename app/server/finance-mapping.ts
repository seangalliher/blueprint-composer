import { lstatSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { registration, type MappingState } from '../src/domain/erp-mcp.js'
import { readRegistration } from './erp-mcp.js'

const request=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('inspect')}),
  z.strictObject({action:z.literal('save'),approved:z.literal(true),target:registration}),
])

export function financeMapping(directory:string,input:unknown):MappingState{
  const parsed=request.safeParse(input)
  if(!parsed.success)return {state:'invalid'}
  try{
    const path=join(directory,'erp-mcp.json')
    if(lstatSync(path,{throwIfNoEntry:false})){
      if(parsed.data.action==='save')return {state:'blocked'}
      return {state:'configured',target:readRegistration(directory)}
    }
    if(['erp-sandbox-create.json','erp-sandbox-ledger.json'].some(name=>
      lstatSync(join(directory,name),{throwIfNoEntry:false})))return {state:'blocked'}
    if(parsed.data.action==='inspect')return {state:'empty'}
    const target=parsed.data.target
    const ids=[target.tenantId,target.clientId,target.environment].map(id=>id.toLowerCase())
    if(new Set(ids).size!==3 || ids.some(id=>id==='00000000-0000-0000-0000-000000000000'))return {state:'invalid'}
    writeFileSync(path,JSON.stringify(target,null,2),{flag:'wx',mode:0o600,flush:true})
    return {state:'configured',target:readRegistration(directory)}
  }catch{return {state:'blocked'}}
}
