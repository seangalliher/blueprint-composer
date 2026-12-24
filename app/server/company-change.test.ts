import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { libraryPack } from '../src/domain/library-pack.js'
import { encodeProcessPack } from '../src/domain/process-packs.js'
import { emptyFoundation } from '../src/domain/core-foundation.js'
import { compareChanges, estimateComparison } from '../src/domain/company-change.js'

it('keeps venture exceptions through reviewed parent updates and never copies environment or execution data',async()=>{
  const path=mkdtempSync(join(tmpdir(),'company-changes-'))
  const seeds=getSeedBlueprints()
  let db=new BlueprintStore(path,seeds)
  try {
    const source=await libraryPack(seeds.find(b=>b.id==='invoice-exception-triage')!,true)
    const {pack}=(await db.importPack(encodeProcessPack(source),{
      namespace:'invoice',localOwner:'Test',idempotencyKey:'test',requestHash:'a'.repeat(64),
    })).result
    const parent=db.saveCompany({name:'Parent',entity:'TEST',version:1})
    const other=db.saveCompany({name:'Other',entity:'',version:1})
    const p=pack.processes[0].process
    const process=db.adoptProcess({companyId:parent.id,companyVersion:1,processId:p.id,
      processVersion:p.version,blueprintVersion:pack.blueprints[0].version,
      owner:'AP',reviewer:'Controller',metric:'Days',direction:'reduce',goal:'Shorten review',today:'Private note',changes:'Investigate'})
    const environmentId=randomUUID()
    function policy(tolerance:string) {
      const current=db.companyDesign(parent.id)
      db.saveCompanyDesign({company:parent.id,previous:current.history[0]?.version??0,fingerprint:current.fingerprint,reviewed:false,
        draft:{pack:'Joint venture',owner:'Controller',policy:'Invoice review',foundation:'Map',application:'Reconcile',
          technology:'Identity',environment:'Dynamics 365',country:'US',currency:'USD',calendar:'Jan',ledger:'Books',
          core:{...emptyFoundation('TEST'),environmentId,tolerance}}})
    }
    policy('2%')
    const view=()=>db.companyChanges(parent.id)
    const act=(input:unknown)=>db.changeCompanyPlan(parent.id,input)
    const copy={action:'copy',name:'Venture',processes:[process.id],policy:'inherit',fingerprint:view().fingerprint}
    expect(()=>act({...copy,processes:[p.id]})).toThrow()
    expect(()=>act({...copy,processes:[process.id,process.id]})).toThrow()
    const plan=act(copy).plans[0]
    expect(plan.id).not.toBe(parent.id)
    expect(plan.copies[0].id).not.toBe(process.id)
    expect(plan.baseline.processes[0].source).toBe(process.id)
    for(const value of [environmentId,'Private note','workflows','instructions','observations','evidenceIds','agentModel','TEST'])
      expect(JSON.stringify(plan)).not.toContain(value)
    const field=plan.baseline.processes[0].fields.find(f=>f.label==='Estimated human minutes')!
    const save={action:'save',id:plan.id,name:'Venture',version:1,fingerprint:plan.fingerprint,
      edits:[{key:'tolerance',value:'1%'},{key:field.key,value:'10.5'}]}
    for(const value of ['-2','3foo','1e7']) expect(()=>act({...save,edits:[{key:field.key,value}]})).toThrow()
    expect(()=>act({...save,edits:[{key:'environmentId',value:environmentId}]})).toThrow()
    expect(()=>db.changeCompanyPlan(other.id,{action:'discard',id:plan.id,version:1})).toThrow()
    act(save)
    expect(()=>act(save)).toThrow()
    expect(db.companyDesign(parent.id).history[0].draft.core?.tolerance).toBe('2%')
    db.close()
    db=new BlueprintStore(path,seeds)
    expect(view().plans[0].edits).toEqual(save.edits)
    policy('3%')
    const latest=view()
    const rows=compareChanges(plan.baseline,latest.source,latest.plans[0].edits)
    expect(estimateComparison(rows,'latest')).not.toBe('Unknown')
    expect(estimateComparison(rows,'proposed')).not.toBe(estimateComparison(rows,'latest'))
    expect(estimateComparison(rows.filter(r=>!r.cost),'proposed')).toBe('Unknown')
    expect(rows.find(r=>r.key==='tolerance')).toMatchObject({before:'2%',latest:'3%',proposed:'1%',local:true})
    expect(()=>act({...save,version:2,rebaseOwner:'Manager'})).toThrow()
    const update={...save,version:2,fingerprint:latest.fingerprint}
    expect(()=>act(update)).toThrow()
    const review={action:'review',version:2,id:plan.id,fingerprint:latest.fingerprint,owner:'Manager'}
    expect(()=>act(review)).toThrow()
    expect(act({...update,rebaseOwner:'Manager'}).plans[0].edits).toEqual(save.edits)
    expect(act({...review,version:3}).plans[0].reviewedBy).toBe('Manager')
    expect(act({...update,version:4,edits:[]}).plans[0].reviewedBy).toBeUndefined()
    expect(act({action:'discard',id:plan.id,version:5}).plans).toEqual([])
    expect(db.getProcess(process.id)).toEqual(process)
    expect(db.directory().companies).toEqual([parent,other])
    expect(act({...copy,fingerprint:latest.fingerprint,policy:'local'}).plans[0].edits).toContainEqual({key:'tolerance',value:'3%'})
  } finally {
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
})
