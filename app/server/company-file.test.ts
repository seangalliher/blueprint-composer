import { expect,it } from 'vitest'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { starterKeys } from '../src/domain/industry-starters.js'
import { conflictingDefinitions } from '../src/domain/finance-template.js'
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
    const finance={schema:'composer.finance.v1',name:'Group accounts',version:2,ledger:'Shared',
      calendar:'Fiscal',dimensions:'Department',structures:'Group structure'}
    expect(()=>source.copyWithFinance({id:template.id,name:'Leak',finance:{...finance,entity:'USMF'}})).toThrow()
    const linked=source.copyWithFinance({id:template.id,name:'Linked division',finance})
    expect(linked.basedOn).toBe(template.id)
    expect(linked.items).toEqual(template.items)
    expect(source.copyWithFinance({id:linked.id,name:'Independent division'}).finance).toBeUndefined()
    expect(()=>source.copyWithFinance({id:linked.id,name:'Same',finance})).toThrow()
    expect((await source.exportCompanyFile({...credit,id:template.id})).finance).toBeUndefined()
    const file=await source.exportCompanyFile({...credit,id:linked.id})
    expect(file.finance).toEqual(finance)
    expect(()=>readCompanyFile(JSON.stringify({...file,finance:{...finance,environmentId:'hidden'}}))).toThrow()
    const requirements=file.designs[0].requirements!
    expect(requirements.rows.map(r=>r.setting)).toEqual(['organization','procurement'])
    const wrong=structuredClone(file)
    wrong.designs[0].requirements!.rows[0].label='Unknown task'
    expect(()=>readCompanyFile(JSON.stringify(wrong))).toThrow()
    const duplicateLink=structuredClone(file)
    duplicateLink.designs[0].requirements!.rows.push(requirements.rows[1])
    expect(()=>readCompanyFile(JSON.stringify(duplicateLink))).toThrow()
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
    expect(imported.finance).toEqual(finance)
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
    expect(target.companyDesign(company.id).linkedFinance).toMatchObject([{finance,id:imported.id}])
    expect(target.companyDesign(company.id).history).toEqual([])
    expect(target.companyDesign(company.id).linkedRequirements).toEqual([{process:local[0].id,template:imported.name,file:requirements}])
    const attach={id:imported.id,processId:selected[0],name:'Revised requirements'}
    expect(()=>target.copyWithRequirements({...attach,requirements:wrong.designs[0].requirements})).toThrow()
    const renamed=target.copyWithRequirements({...attach,requirements:{...requirements,name:'New guidance'}})
    expect(renamed.finance).toEqual(finance)
    expect(renamed.items[0].requirements?.name).toBe('New guidance')
    expect(target.companyDesign(company.id).linkedRequirements?.[0].file).toEqual(requirements)
    const other=target.saveCompany({name:'Other',entity:'NW01',version:1})
    expect(target.companyDesign(other.id).linkedFinance).toBeUndefined()
    const alternate=target.copyWithFinance({id:imported.id,name:'Alternate',finance:{...finance,ledger:'Alternate'}})
    target.applyCompanyTemplate({...adoption,companyId:other.id,selected:selected.slice(0,1)})
    const optional=target.saveCompanyTemplate({name:'Other settings',items:[{...alternate.items[1],required:true}]})
    const competing=target.copyWithFinance({id:optional.id,name:'Other finance',finance:alternate.finance})
    target.applyCompanyTemplate({...adoption,id:competing.id,companyId:other.id,selected:selected.slice(1)})
    expect(target.companyDesign(other.id).linkedFinance?.map(r=>r.finance.ledger).sort()).toEqual(['Alternate','Shared'])
    expect(target.companyDesign(company.id).linkedFinance).toHaveLength(1)
    expect(conflictingDefinitions(target.companyDesign(other.id).linkedFinance!)).toEqual(['Chart of accounts'])
    expect(conflictingDefinitions(target.companyDesign(company.id).linkedFinance!)).toEqual([])
    source.saveEditedBlueprint(source.getBlueprint(base.items[0].blueprintId)!)
    const review=source.reviewCompanyTemplate({id:linked.id})
    expect(source.reviseCompanyTemplate({name:'Updated',basedOn:linked.id,items:review.items}).finance).toEqual(finance)
    await expect(source.exportCompanyFile({...credit,id:template.id})).rejects.toThrow()
    const changed=source.getBlueprint(base.items[0].blueprintId)!
    changed.nodes.find(n=>n.label===requirements.rows[0].label)!.label='New request'
    source.saveEditedBlueprint(changed)
    expect(()=>source.reviewCompanyTemplate({id:linked.id})).toThrow()
    const clean=source.copyWithRequirements({id:linked.id,name:'Remap',processId:linked.items[0].processId,requirements:null})
    expect(source.reviewCompanyTemplate({id:clean.id}).items[0].requirements).toBeUndefined()
  } finally {
    source.close()
    target.close()
    rmSync(path,{recursive:true,force:true})
  }
})
