import {existsSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {it,expect} from 'vitest'
import {exportFabric,reviewFabric} from './fabric-schema.js'

const read=(file:string)=>readFileSync('../samples/company-models/'+file+'.json','utf8')
const text=read('summit-pumps'),pack=read('invoice-collection-r2')

it('requires the full review digest and reproduces the reviewed schema without instances',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'fabric-schema-'))
  try{
    const {mapping,report,digest}=await reviewFabric(text,pack)
    expect(report).toMatchObject({serviceTested:false,expected:{entityTypes:15,properties:15,relationships:32}})
    expect(mapping.relationships).toContainEqual({relation:'approves',id:'BusinessRoleApprovesProcessStep',
      domain:'BusinessRole',range:'ProcessStep'})
    expect(mapping.relationships.filter(r=>r.relation==='contains')).toHaveLength(15)
    const dest=join(folder,'reviewed')
    for(const wrong of ['',mapping.origin.digest,digest+'0']){
      await expect(exportFabric(text,pack,wrong,dest)).rejects.toThrow()
      expect(existsSync(dest)).toBe(false)
    }
    await expect(exportFabric(text,pack,digest,dest)).resolves.toBe(digest)
    await expect(exportFabric(text,pack,digest,dest)).rejects.toThrow()
    expect(readdirSync(dest).sort()).toEqual(['compatibility.json','mapping.json','schema.ttl'])
    for(const name of readdirSync(dest)){
      const bytes=readFileSync(join(dest,name))
      expect(bytes.equals(readFileSync('../samples/fabric-schema/'+name))).toBe(true)
      const contents=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
      expect(contents).not.toMatch(/AG-104|AP owner|discrepancy-analyst|invoice-approval|INV-S01|PO-S01|[\w.-]+@[\w.-]+|[a-f0-9]{8}-[a-f0-9]{4}-|customer-secret|"(tenantId|workspace|bindings|evidenceIds|instructions|token|password)"\s*:/i)
    }
  }finally{rmSync(folder,{recursive:true,force:true})}
})

it('fails closed on other versions, modified public names, private fields and unrelated sources',async()=>{
  const model=JSON.parse(text)
  const updated=structuredClone(model)
  updated.objects[0].name='Customer-secret'
  for(const source of [updated,{...model,revision:2},{...model,tenantId:'private'},JSON.parse(read('summit-pumps.blueprint'))])
    await expect(reviewFabric(JSON.stringify(source),pack)).rejects.toThrow()
  await expect(reviewFabric(text,readFileSync('../samples/collections/vendor-invoice-exceptions.blueprint.json','utf8'))).rejects.toThrow()
  await expect(reviewFabric(text,'{}')).rejects.toThrow()
})
