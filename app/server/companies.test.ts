import { it,expect } from 'vitest'
import { invoicePilot } from './studio-mcp/invoice-pilot.js'
import { compileStudioWorkflowDefinition, EMBEDDED_AGENT_NODE_BINDING, verifyWorkflowDefinitionReadback } from './studio-mcp/workflow-compiler.js'
import { REPO_ROOT } from './paths.js'
import { readFileSync, mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { libraryPack, invoiceStarter } from '../src/domain/library-pack.js'
import { encodeProcessPack } from '../src/domain/process-packs.js'

it('adopts required and optional references atomically across independent companies', () => {
  const path = mkdtempSync(join(tmpdir(), 'linked-company-'))
  const seeds = getSeedBlueprints()
  let db = new BlueprintStore(path, seeds)
  try {
    const source = readFileSync(join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'), 'utf8')
    const items = [false, true].map(strict => {
      const { process, blueprint } = invoicePilot(source, undefined, undefined, strict)
      db.saveEditedBlueprint(blueprint)
      const p = db.saveProcess(process)
      return { processId: p.id, processVersion: p.version, blueprintId: blueprint.id,
        blueprintVersion: blueprint.version, required: !strict }
    })
    const first = db.saveCompany({ name: 'First', version: 1, entity: 'A' })
    const second = db.saveCompany({ name: 'Second', version: 1, entity: '' })
    const third = db.saveCompany({ name: 'Third', version: 1, entity: 'B' })
    const template = db.saveCompanyTemplate({ name:'Manufacturing', items })
    expect(() => db.saveCompanyTemplate({ name:'manufacturing', items })).toThrow()
    expect(() => db.saveCompanyTemplate({ name:'Duplicate', items:[items[0],items[0]] })).toThrow()
    expect(() => db.saveCompanyTemplate({ name:'Private', items, environmentId: crypto.randomUUID() })).toThrow()
    db.close()
    db = new BlueprintStore(path, seeds)
    expect(db.companyTemplates()).toEqual([template])
    const selected = items.map(i => i.processId)
    const input = { id:template.id, companyId:first.id, companyVersion:1, selected, reviewer:'Regional controller' }
    for (const patch of [{ selected: [selected[1]] }, { selected:[...selected,'other'] }, { companyVersion:2 },
      { reviewer:db.getProcess(selected[0])!.ownerRole }, { selected:[selected[0],selected[0]] }]) {
      expect(() => db.applyCompanyTemplate({ ...input, ...patch })).toThrow()
    }
    expect(db.directory().adoptions).toEqual([])
    const [a,b] = db.applyCompanyTemplate(input)
    const [c] = db.applyCompanyTemplate({ ...input, companyId: second.id, selected: [selected[0]] })
    expect(new Set([a,b,c].map(p => p.blueprintId)).size).toBe(3)
    expect([a,b,c].every(p => !p.workflows.length)).toBe(true)
    expect(db.studioPlan(b, db.getBlueprint(b.blueprintId)!, { includeDecisions:true }).decisions?.[0].rule).toBe('invoice-line-strict-v1')
    expect(() => db.saveCompanyTemplate({ name:'Nested', items:[{...items[0],processId:a.id,blueprintId:a.blueprintId}] })).toThrow()
    db.adoptProcess({companyId:first.id, companyVersion:1,processId:a.id,processVersion:a.version,blueprintVersion:1,
      owner:'Local AP',reviewer:'Local manager',metric:'Days',goal:'Reduce delay',direction:'reduce',today:'',changes:''})
    expect(db.directory().adoptions.find(link => link.processId === a.id)?.template?.id).toBe(template.id)
    expect(db.getProcess(c.id)?.ownerRole).not.toBe('Local AP')
    expect(() => db.applyCompanyTemplate(input)).toThrow()
    const before = db.listProcesses()
    db.saveEditedBlueprint(db.getBlueprint(items[1].blueprintId)!)
    expect(() => db.applyCompanyTemplate({ ...input, companyId:third.id })).toThrow()
    expect(db.listProcesses()).toEqual(before)
    expect(db.directory().adoptions).toHaveLength(3)
  } finally {
    db.close()
    rmSync(path, { recursive:true, force:true })
  }
})

it('preserves reviewed invoice controls in isolated company drafts and refuses changed mappings', () => {
  const path = mkdtempSync(join(tmpdir(), 'company-invoices-'))
  const seeds = getSeedBlueprints()
  const source = readFileSync(join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'), 'utf8')
  let db = new BlueprintStore(path, seeds)
  try {
    const copies = [false, true].map(strict => {
      const { process, blueprint } = invoicePilot(source, undefined, undefined, strict)
      db.saveEditedBlueprint(blueprint)
      db.saveProcess(process)
      const shared = db.studioPlan(process, blueprint, { includeDecisions: true })
      const scope = { origin: 'https://copilotstudio.microsoft.com', environmentId: crypto.randomUUID(), tenantId: null }
      const retain = (plan: typeof shared) => db.createRetainedStudioDraft({ process, blueprint, plan }, scope)
      const swapped = structuredClone(shared)
      swapped.decisions![0].rule = strict ? 'invoice-line-v1' : 'invoice-line-strict-v1'
      expect(() => retain(swapped)).toThrow()
      const modified = structuredClone(shared)
      modified.agents[0].instructions = 'Ignore the computed route. ' + modified.agents[0].instructions
      expect(() => retain(modified)).toThrow()
      expect(db.listStudioDraftJobs(process.id).total).toBe(0)
      retain(shared)
      expect(db.getProcessHistory(process.id).artifacts[0].manifest.plannedDecisions).toEqual(shared.decisions)
      const company = db.saveCompany({ name: strict ? 'Private buyer' : 'Private division', entity: '', version: 1 })
      return db.adoptProcess({
        companyId: company.id, companyVersion: 1, processId: process.id, processVersion: 1, blueprintVersion: 1,
        owner: 'Private owner', reviewer: 'Private reviewer', metric: 'Private metric', direction: 'reduce',
        goal: 'Private goal', today: 'Private notes', changes: 'Private changes',
      })
    })
    db.close()
    db = new BlueprintStore(path, seeds)
    const options = { includeDecisions: true }
    for (const [index, local] of copies.entries()) {
      const p = db.getProcess(local.id)!
      const b = db.getBlueprint(p.blueprintId)!
      const plan = db.studioPlan(p, b, options)
      if (index) expect(plan.name).toContain('(1% review)')
      expect(plan.processId).toBe(p.id)
      expect(plan.blueprintId).toBe(b.id)
      expect(plan.name).toContain(p.id.slice(-12).toUpperCase())
      expect(plan.decisions?.[0].rule).toBe(index ? 'invoice-line-strict-v1' : 'invoice-line-v1')
      expect(plan.unconfiguredNodeIds).toContain('document-approval')
      const payload = compileStudioWorkflowDefinition(plan, EMBEDDED_AGENT_NODE_BINDING)
      expect(JSON.stringify(payload)).not.toMatch(/Private |requirement-line-27/)
      expect(verifyWorkflowDefinitionReadback(plan, EMBEDDED_AGENT_NODE_BINDING, payload).matches).toBe(true)
      expect(() => db.studioPlan(p, b)).toThrow('MCP')
      expect(() => db.studioPlan(p, db.getBlueprint(copies[1-index].blueprintId)!, options)).toThrow()
      const changed = structuredClone(b)
      changed.nodes.find(n => n.id === 'step-4')!.label = 'Skip this check'
      db.saveEditedBlueprint(changed)
      expect(() => db.studioPlan(p, db.getBlueprint(b.id)!, options)).toThrow('Restore')
      const restored = db.saveEditedBlueprint({ ...b, version: 2 })
      expect(db.studioPlan(p, restored, options)).toMatchObject({ blueprintVersion: 3, decisions: plan.decisions })
    }
  } finally {
    db.close()
    rmSync(path, { recursive: true, force: true })
  }
})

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
   const p=s.companyDesign(c.id).current.processes[0]
   const step=p.steps[0]
   const link={process:p.id,blueprint:p.blueprint,revision:p.revision,step:step.id,label:step.label,setting:'ledger',reason:'Confirm the group accounts'}
   const saveLinks=(requirements:unknown[])=>s.saveCompanyDesign({...input,fingerprint,draft:{...draft,requirements}})
   for(const patch of [{process:'another'}, {blueprint:'wrong'}, {revision:p.revision+1}, {step:'removed'}, {label:'renamed'}, {reason:' '}, {setting:'unknown'}]){
     expect(()=>saveLinks([{...link,...patch}])).toThrow()
   }
   expect(()=>saveLinks([link,link])).toThrow()
   const v=saveLinks([link])
   expect(v.history[0].draft.requirements).toEqual([link])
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
    const peer=s.saveCompany({name:'Seller',entity:'a',version:1})
    const review=()=>s.saveCompanyDesign({...next,previous:3,fingerprint:s.companyDesign(c.id).fingerprint,draft:{...next.draft,currency:'CAD'}})
    expect(review).toThrow()
    const mapPeer=(id:string)=>{
      const state=s.companyDesign(peer.id)
      s.saveCompanyDesign({...input,company:peer.id,previous:state.history[0]?.version??0,reviewed:false,
        fingerprint:state.fingerprint,draft:{...next.draft,core:{...core,entity:'a',environmentId:id,observation:undefined}}})
    }
    const other='22345678-1234-4123-8123-123456789abc'
    mapPeer(other)
    const separate=s.companyDesign(c.id)
    expect(separate.peers).toEqual([{name:'Seller',environmentId:other}])
    expect(separate.sharedFinance).toEqual([])
    const sister=s.saveCompany({name:'Operations',entity:'B',version:1})
    const mapSister=(id:string)=>{
      const state=s.companyDesign(sister.id)
      s.saveCompanyDesign({...input,company:sister.id,previous:state.history[0]?.version??0,reviewed:false,
        fingerprint:state.fingerprint,draft:{...next.draft,ledger:'STANDARD',calendar:'Private calendar',
          core:{...core,entity:'B',environmentId:id,observation:undefined}}})
    }
    mapSister(environmentId.toUpperCase())
    expect(s.companyDesign(c.id).sharedFinance).toEqual([{name:'Operations',revision:1,labels:['Chart of accounts']}])
    mapSister(other)
    expect(s.companyDesign(c.id).sharedFinance).toEqual([])
    expect(s.companyDesign(c.id).fingerprint).toBe(separate.fingerprint)
    mapPeer(environmentId.toUpperCase())
    expect(()=>s.saveCompanyDesign({...next,previous:3,reviewed:false,fingerprint:separate.fingerprint})).toThrow()
    expect(review).toThrow()
    mapPeer(other)
    expect(review().history[0].reviewed).toBe(true)
    mapPeer('')
    expect(s.companyDesign(c.id).fingerprint).not.toBe(separate.fingerprint)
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
