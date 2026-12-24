import { it,expect } from 'vitest'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { libraryPack, invoiceStarter } from '../src/domain/library-pack.js'
import { encodeProcessPack } from '../src/domain/process-packs.js'

it('pins two independent companies, preserves attribution and rejects stale or crossed saves',async()=>{
  const path=mkdtempSync(join(tmpdir(),'company-test-'))
  const seeds=getSeedBlueprints()
  let s=new BlueprintStore(path,seeds)
  try {
    const invoice=seeds.find(b=>b.id==='invoice-exception-triage')!
    const exported=await libraryPack(invoice,true)
    const imported=(await s.importPack(encodeProcessPack(exported),{namespace:'invoice',localOwner:'Test',idempotencyKey:'test',requestHash:'a'.repeat(64)})).result
    const p=imported.pack.processes[0].process
    const b=imported.pack.blueprints[0]
    const portable=await libraryPack(b,false,undefined,{metric:'Days',direction:'reduce'})
    expect(portable.blueprints[0].bpc).toEqual(b.bpc)
    expect(portable.processes[0].process.outcome.metric).toBe('Days')
    const a=s.saveCompany({name:'Parent',entity:'A',version:1})
    const j=s.saveCompany({name:'Joint venture',entity:'B',version:1})
    expect(()=>s.saveCompany({name:'parent',entity:'',version:1})).toThrow()
    const input={companyId:a.id,companyVersion:1,processId:p.id,processVersion:p.version,blueprintVersion:b.version,
      owner:'AP',reviewer:'Controller',metric:'Days',direction:'reduce',goal:'Shorten review',today:'Manual',changes:'Investigate'}
    const first=s.adoptProcess(input)
    expect(()=>s.adoptProcess(input)).toThrow()
    const second=s.adoptProcess({...input,companyId:j.id,owner:'Partner'})
    expect(first.workflows).toEqual([])
    expect(first.blueprintId).not.toBe(second.blueprintId)
    expect(s.blueprintOrigins()[first.blueprintId].credits[0].author).toBe('Sean Galliher')
    const [implementation]=s.companyDesign(a.id).current.processes
    expect(implementation.id).toBe(first.id)
    expect(implementation.changes).toBe('Investigate')
    expect(implementation.credits[0].author).toBe('Sean Galliher')
    expect(implementation.foundation).toEqual([]) // This older pack carries no step bindings.
    const local=s.getBlueprint(first.blueprintId)!
    expect(local.reviewStatus).toBe('draft')
    expect(local.sources[0].id).toBe('review')
    local.nodes[0].label='Local intake'
    s.saveEditedBlueprint(local)
    expect(()=>s.saveProcess({...first,blueprintId:second.blueprintId})).toThrow()
    const change={...input,processId:first.id,owner:'Local lead'}
    expect(()=>s.adoptProcess(change)).toThrow()
    expect(()=>s.adoptProcess({...change,blueprintVersion:2,companyId:j.id})).toThrow()
    s.adoptProcess({...change,blueprintVersion:2})
    s.saveCompany({...a,name:'Parent group'})
    expect(()=>s.adoptProcess({...change,processVersion:2,blueprintVersion:2})).toThrow()
    s.saveEditedBlueprint({...b,name:'Revised template'})
    s.close()
    s=new BlueprintStore(path,seeds)
    expect(s.directory().adoptions.map(x=>x.baseVersion)).toEqual([1,1])
    expect(s.getProcess(first.id)?.ownerRole).toBe('Local lead')
    expect(s.getProcess(second.id)?.ownerRole).toBe('Partner')
    expect(s.getBlueprint(second.blueprintId)?.nodes[0].label).toBe(b.nodes[0].label)
    expect(s.getBlueprint(first.blueprintId)?.nodes[0].label).toBe('Local intake')
    expect(s.getBlueprint(b.id)?.version).toBe(2)
  } finally {s.close();rmSync(path,{recursive:true,force:true})}
})

it('rechecks the company and adopted processes before recording a local design review',()=>{
  const path=mkdtempSync(join(tmpdir(),'company-design-'))
  const s=new BlueprintStore(path,getSeedBlueprints())
  try{
   const c=s.saveCompany({name:'Buyer',entity:'',version:1})
   const draft={pack:'Acquisition',environment:'Independent',owner:'Controller',calendar:'Calendar',ledger:'Standard',country:'US',currency:'USD',policy:'Independent review',foundation:'Map suppliers',application:'Payables',technology:'Isolate data'}
   const input={draft,previous:0,company:c.id,reviewed:true,fingerprint:s.companyDesign(c.id).fingerprint}
   expect(()=>s.saveCompanyDesign(input)).toThrow()
   const [one,two]=s.listProcesses()
   for(const [p,area] of [[one,'Source to pay'],[two,'Record to report']] as const){
    const source=s.saveProcess({...p,businessArea:area})
    s.adoptProcess({companyId:c.id,companyVersion:1,processId:p.id,processVersion:source.version,blueprintVersion:s.getBlueprint(p.blueprintId)!.version,owner:'AP',reviewer:'Controller',metric:'Days',direction:'reduce',goal:'Shorten review',today:'Manual',changes:'Investigate'})
   }
   expect(()=>s.saveCompanyDesign(input)).toThrow()
   const fingerprint=s.companyDesign(c.id).fingerprint
   expect(()=>s.saveCompanyDesign({...input,fingerprint,draft:{...draft,environment:'Dynamics 365'}})).toThrow()
   const v=s.saveCompanyDesign({...input,fingerprint})
   expect(v.history[0].reviewed).toBe(true)
   expect(()=>s.saveCompanyDesign({...input,fingerprint})).toThrow()
   const mapped=s.saveCompany({...c,entity:'A',name:'Updated buyer'})
    const environmentId='12345678-1234-4123-8123-123456789abc'
    const core={environmentId,entity:mapped.entity,mode:'Existing company',structures:'',dimensions:'',matching:'',tolerance:'',
      observation:{environmentId,entity:'A',date:'2025-11-01',source:'Manual review',values:{currency:'CAD'}}}
    const next={...input,previous:1,fingerprint:s.companyDesign(c.id).fingerprint,draft:{...draft,environment:'Dynamics 365',core}}
    expect(()=>s.saveCompanyDesign(next)).toThrow()
    expect(()=>s.saveCompanyDesign({...next,reviewed:false,draft:{...next.draft,core:{...core,entity:'B',observation:undefined}}})).toThrow()
    expect(()=>s.saveCompanyDesign({...next,reviewed:false,draft:{...draft,core}})).toThrow()
    const comparison=s.saveCompanyDesign({...next,reviewed:false})
    expect(comparison.history[0].draft.core?.observation?.values.currency).toBe('CAD')
    expect(comparison.history[1].draft.core).toBeUndefined()
    const aligned=s.saveCompanyDesign({...next,previous:2,draft:{...next.draft,currency:'CAD'}})
    expect(aligned.history[0].reviewed).toBe(true)
   expect(s.companyDesign(c.id).fingerprint).not.toBe(fingerprint)
  }finally{s.close();rmSync(path,{recursive:true,force:true})}
})

it('maps the imported collection to suggested controls using its step bindings',async()=>{
  const path=mkdtempSync(join(tmpdir(),'company-plan-'))
  const seeds=getSeedBlueprints()
  const s=new BlueprintStore(path,seeds)
  try {
    const pack=await invoiceStarter(seeds.find(b=>b.id==='invoice-exception-triage')!)
    const {result:{pack:local}}=await s.importPack(encodeProcessPack(pack),{
      namespace:'example',localOwner:'AP',idempotencyKey:'starter',requestHash:'a'.repeat(64),
    })
    const c=s.saveCompany({name:'Holding',entity:'',version:1})
    const p=local.processes[0].process
    s.adoptProcess({companyId:c.id,companyVersion:c.version,processId:p.id,processVersion:p.version,
      blueprintVersion:local.blueprints[0].version,owner:'AP',reviewer:'Controller',metric:'Days',
      direction:'reduce',goal:'Shorten review',today:'Manual',changes:'Verify receipts'})
    const [review]=s.companyDesign(c.id).current.processes
    expect(review.foundation[1].requires).toEqual(['matching','tolerance'])
    expect(review.foundation[3].requires).toEqual(['payables'])
    expect(review.workflows).toEqual([])
  }finally{s.close();rmSync(path,{recursive:true,force:true})}
})
