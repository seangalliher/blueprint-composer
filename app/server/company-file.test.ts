import { expect,it } from 'vitest'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { starterKeys } from '../src/domain/industry-starters.js'
import { readCompanyFile } from '../src/domain/company-file.js'

it.each(starterKeys)('moves %s as a complete company template or saves nothing',async industry=>{
  const path=mkdtempSync(join(tmpdir(),'company-file-'))
  const source=new BlueprintStore(join(path,'source'),[])
  const dest=join(path,'destination')
  let target=new BlueprintStore(dest,[])
  try {
    const base=await source.addManufacturingTemplate(industry)
    const template=source.saveCompanyTemplate({name:'Division',items:base.items.map((i,n)=>({...i,required:n===0}))})
    const credit={author:'Contributor',changes:'Paired processes'}
    const file=await source.exportCompanyFile({...credit,id:template.id})
    const content=JSON.stringify(file)
    for(const item of template.items) {
      expect(content).not.toContain(item.processId)
      expect(content).not.toContain(item.blueprintId)
      const b=source.getBlueprint(item.blueprintId)!
      expect(content).not.toContain(b.sources[0].text)
    }
    const input={content,name:'Imported',owners:['Purchasing','Finance'],reviewed:true}
    await expect(target.importCompanyFile({...input,reviewed:false})).rejects.toThrow()
    await expect(target.importCompanyFile({...input,owners:['Only']})).rejects.toThrow()
    const duplicate=JSON.stringify({...file,designs:[file.designs[0],file.designs[0]]})
    await expect(target.importCompanyFile({...input,content:duplicate})).rejects.toThrow()
    const altered=structuredClone(file)
    altered.designs[1].pack.sources[0].rights.redistribute=false
    expect(()=>readCompanyFile(JSON.stringify(altered))).toThrow()
    expect(()=>readCompanyFile(JSON.stringify({...file,name:'password=unsafe-example'}))).toThrow()
    expect(target.listProcesses()).toHaveLength(0)
    const imported=await target.importCompanyFile(input)
    await expect(target.importCompanyFile(input)).rejects.toThrow()
    target.close()
    target=new BlueprintStore(dest,[])
    expect(target.listProcesses()).toHaveLength(2)
    expect(target.listBlueprints()).toHaveLength(2)
    expect(target.companyTemplates()).toEqual([imported])
    expect(target.directory().adoptions).toHaveLength(0)
    expect(imported.items.map(i=>i.required)).toEqual([true,false])
    const origins=target.blueprintOrigins()
    expect(Object.keys(origins)).toHaveLength(2)
    expect(origins[imported.items[1].blueprintId].collection?.assets.app.name).toBeTruthy()
    imported.items.forEach((item,n)=>{
      expect(target.getProcess(item.processId)).toMatchObject({workflows:[],ownerRole:input.owners[n]})
      expect(origins[item.blueprintId].credits[0].author).toBe(credit.author)
    })
    const again=await target.exportCompanyFile({...credit,id:imported.id})
    expect(again.designs[1].pack.sources.length).toBeGreaterThan(file.designs[1].pack.sources.length)
    const company=target.saveCompany({name:'Regional operations',version:1,entity:''})
    const selected=imported.items.map(i=>i.processId)
    const adoption={id:imported.id,companyId:company.id,companyVersion:company.version,selected,reviewer:'Controller'}
    expect(()=>target.applyCompanyTemplate({...adoption,selected:selected.slice(1)})).toThrow()
    const local=target.applyCompanyTemplate(adoption)
    expect(local).toHaveLength(2)
    expect(local.every(p=>!selected.includes(p.id) && !p.workflows.length)).toBe(true)
    expect(target.blueprintOrigins()[local[1].blueprintId].restricted).toBe(true)
    expect(target.directory().adoptions.every(a=>a.template?.id===imported.id)).toBe(true)
    source.saveEditedBlueprint(source.getBlueprint(base.items[0].blueprintId)!)
    await expect(source.exportCompanyFile({...credit,id:template.id})).rejects.toThrow()
  } finally {
    source.close()
    target.close()
    rmSync(path,{recursive:true,force:true})
  }
})
