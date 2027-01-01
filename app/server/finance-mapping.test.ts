import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { financeMapping } from './finance-mapping.js'
import { readRegistration } from './erp-mcp.js'

const target={tenantId:randomUUID(),clientId:randomUUID(),environment:randomUUID(),companyId:'DAT',sandbox:true,host:'demo.operations.dynamics.com'}
const save={action:'save',approved:true,target}
const inspect={action:'inspect'}
it('only creates a first mapping with reviewed public identifiers and never overwrites it',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mapping-'))
  try{
    expect(financeMapping(dir,inspect)).toEqual({state:'empty'})
    for(const override of [{sandbox:false},{token:'example'},{companyId:'../'},{environment:target.clientId},
      {host:'demo.operations.dynamics.com.other.example'},{tenantId:'00000000-0000-0000-0000-000000000000'}])
      expect(financeMapping(dir,{...save,target:{...target,...override}})).toEqual({state:'invalid'})
    expect(financeMapping(dir,{...save,approved:false})).toEqual({state:'invalid'})
    expect(readdirSync(dir)).toEqual([])
    expect(financeMapping(dir,save)).toEqual({state:'configured',target})
    expect(financeMapping(dir,{...save,target:{...target,companyId:'ZZ'}})).toEqual({state:'blocked'})
    expect(readdirSync(dir)).toEqual(['erp-mcp.json'])
    expect(readRegistration(dir)).toEqual(target)
    expect(financeMapping(dir,inspect)).toEqual({state:'configured',target})
  }finally{rmSync(dir,{force:true,recursive:true})}
})
it.each(['erp-sandbox-ledger.json','erp-sandbox-create.json','erp-mcp.json'])('keeps %s untouched and refuses setup',file=>{
  const dir=mkdtempSync(join(tmpdir(),'mapping-'))
  try{
    writeFileSync(join(dir,file),'invalid')
    for(const command of [inspect,save])expect(financeMapping(dir,command)).toEqual({state:'blocked'})
    expect(readFileSync(join(dir,file),'utf8')).toBe('invalid')
    expect(readdirSync(dir)).toEqual([file])
  }finally{rmSync(dir,{force:true,recursive:true})}
})
