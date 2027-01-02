import { invoiceDesignCheck } from '../src/domain/invoice-design-check.js'
import { unusedSeed } from '../src/domain/company-examples.js'
import { generateExamples,standard } from '../src/domain/invoice-examples.js'
import { portableTrial, readTrial } from '../src/domain/invoice-trial.js'
import { it,expect,vi } from 'vitest'
import * as invoiceRule from './studio-mcp/invoice-rule.js'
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

import { starterKeys, starters } from '../src/domain/industry-starters.js'

it('resumes only an adopted process in the same workspace and allows clearing after a restart', () => {
  const path = mkdtempSync(join(tmpdir(), 'company-home-'))
  let db = new BlueprintStore(path, getSeedBlueprints())
  try {
    expect(db.recentCompany()).toBeNull()
    expect(db.recentDesign()).toBeNull()
    const north = db.saveCompany({name:'North',entity:'',version:1})
    const south = db.saveCompany({name:'South',entity:'',version:1})
    const p = db.listProcesses().find(x => x.blueprintId==='invoice-exception-triage')!
    const draft = db.adoptProcess({
      companyId:north.id,companyVersion:north.version,processId:p.id,processVersion:p.version,
      blueprintVersion:db.getBlueprint(p.blueprintId)!.version,owner:'Finance',reviewer:'',
      metric:'Time',goal:'Resolve invoices',today:'',changes:'',direction:'reduce',
    })
    const saved = {company:north.id,process:draft.id,blueprint:draft.blueprintId}
    db.rememberDesign(saved)
    expect(db.recentCompany()).toBe(north.id)
    db.rememberDesign({company:south.id})
    expect(()=>db.rememberDesign({company:south.id,search:'private'})).toThrow()
    expect(()=>db.rememberDesign({company:'cde1b25c-8557-4506-bf5b-7347080b7aa8'})).toThrow()
    expect(()=>db.rememberDesign({...saved,company:south.id})).toThrow()
    expect(()=>db.rememberDesign({...saved,process:p.id,blueprint:p.blueprintId})).toThrow()
    expect(()=>db.rememberDesign({...saved,blueprint:p.blueprintId})).toThrow()
    expect(()=>db.rememberDesign({...saved,query:'confidential'})).toThrow()
    db.close()
    db = new BlueprintStore(path, [])
    expect(db.recentCompany()).toBe(south.id)
    expect(db.recentDesign()).toEqual(saved)
    db.rememberDesign(null)
    db.close()
    db = new BlueprintStore(path, [])
    expect(db.recentCompany()).toBeNull()
    expect(db.recentDesign()).toBeNull()
  } finally {
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
})

it('keeps live references, local reviews and rehearsal receipts outside a shared company revision',async()=>{
  const path=mkdtempSync(join(tmpdir(),'company-reuse-'))
  let db=new BlueprintStore(path,[])
  try {
    const template=await db.addManufacturingTemplate('Manufacturing')
    const invoice=template.items[1]
    const source=db.getProcess(invoice.processId)!
    const environment=crypto.randomUUID()
    const link={
      name:'Private test workflow',url:'https://copilotstudio.microsoft.com/environments/'+environment+'/flows/'+crypto.randomUUID(),
      lifecycle:'unknown',verification:'user-linked',linkedAt:new Date().toISOString(),
      blueprintVersion:invoice.blueprintVersion,context:{caller:'Private caller',trigger:'agent',cowork:'Private task'},
    }
    db.saveProcess({...source,workflows:[link]})
    const revision=db.reviewCompanyTemplate({id:template.id})
    const copy=db.reviseCompanyTemplate({basedOn:template.id,name:'New division',items:revision.items})
    const adopt=(name:string,entity:string)=>{
      const company=db.saveCompany({name,entity,version:1})
      const [,draft]=db.applyCompanyTemplate({id:copy.id,companyId:company.id,companyVersion:company.version,
        selected:copy.items.map(i=>i.processId),reviewer:name+' controller'})
      return {company,draft,trial:{company:company.id,process:draft.id,processVersion:draft.version,
        blueprint:draft.blueprintId,revision:1,pack:JSON.stringify(generateExamples(standard))}}
    }
    const north=adopt('North','NORTH')
    db.companyExamples({...north.trial,confirmCompanyVersion:1})
    const local=db.getBlueprint(north.draft.blueprintId)!
    const approval=local.nodes.find(n=>n.kind==='approval')!
    approval.lane='Local controller'
    db.saveEditedBlueprint(local)
    const south=adopt('South','')
    const shared=db.getBlueprint(invoice.blueprintId)!
    shared.nodes.find(n=>n.kind==='approval')!.lane='Group controller'
    db.saveEditedBlueprint(shared)
    db.close()
    db=new BlueprintStore(path,[])
    const next=db.reviewCompanyTemplate({id:copy.id})
    expect(next.changes[0].drafts).toEqual(expect.arrayContaining([
      {company:'North',reviewer:'North controller',comparison:{revision:2,changed:1,overlap:1}},
      {company:'South',reviewer:'South controller',comparison:{revision:1,changed:0,overlap:0}},
    ]))
    expect(db.getProcess(source.id)?.workflows[0].url).toBe(link.url)
    for(const {company,draft} of [north,south]){
      const p=db.getProcess(draft.id)!
      const design=db.getBlueprint(p.blueprintId)!
      expect(p.workflows).toEqual([])
      expect(design.reviewStatus).toBe('draft')
      expect(db.getProcessHistory(p.id).artifacts).toHaveLength(0)
      expect(db.directory().adoptions.find(a=>a.processId===p.id)).toMatchObject({
        companyId:company.id,sourceId:source.id,baseId:invoice.blueprintId,baseVersion:invoice.blueprintVersion,
        template:{id:copy.id},reviewer:company.name+' controller',
      })
      const content=JSON.stringify([p,design,db.companyDesign(company.id)])
      expect(content).not.toContain(environment)
      expect(content).not.toMatch(/Private (test workflow|caller|task)/)
    }
    expect(db.companyExamples(south.trial).saved).toEqual([])
    expect(db.companyDesign(north.company.id).rehearsals.packs).toHaveLength(1)
    expect(JSON.stringify(db.companyDesign(south.company.id))).not.toContain('Local controller')
  } finally {
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
})

it('previews company samples, reconciles retries and refuses same-seed changes after restart',async()=>{
  const path=mkdtempSync(join(tmpdir(),'company-samples-'))
  let db=new BlueprintStore(path,[])
  try {
    const template=await db.addManufacturingTemplate('Manufacturing')
    const [north,south]=['North','South'].map(name=>{
      const company=db.saveCompany({name,version:1,entity:''})
      const [,invoice]=db.applyCompanyTemplate({id:template.id,companyId:company.id,companyVersion:1,
        selected:template.items.map(i=>i.processId),reviewer:name+' controller'})
      return {company:company.id,process:invoice.id,processVersion:invoice.version,blueprint:invoice.blueprintId,
        revision:1,pack:JSON.stringify(generateExamples(standard))}
    })
    const confirm={...north,confirmCompanyVersion:1}
    const alternate={...north,pack:JSON.stringify(generateExamples({...standard,scale:'Large'}))}
    expect(db.companyExamples(north)).toMatchObject({added:19,saved:[],conflicts:[]})
    expect(db.companyExamples(alternate).saved).toEqual([])
    for(const invalid of [{company:south.company},{revision:2},{processVersion:2},{confirmCompanyVersion:2},
      {pack:north.pack.replace('DEMO-PO','WRONG')},{extra:true}])
      expect(()=>db.companyExamples({...confirm,...invalid})).toThrow()
    expect(db.companyExamples(north).saved).toEqual([])
    const before=db.companyDesign(north.company).fingerprint
    const receipt=db.companyExamples(confirm).existing
    expect(receipt).toMatchObject({process:north.process,revision:1,config:standard})
    db.close()
    db=new BlueprintStore(path,[])
    expect(db.companyExamples(confirm)).toMatchObject({unchanged:19,added:0,saved:[receipt]})
    const diff=db.companyExamples(alternate)
    expect(diff.conflicts).toHaveLength(17)
    expect(diff.differences.flatMap(d=>d.ids)).toEqual(diff.conflicts)
    expect(diff.differences[1]).toMatchObject({scenario:'Short receipt',changes:[
      'Ordered and invoiced · 10 → 1000','Received · 8 → 800','Invoice total · USD 250.00 → USD 25000.00']})
    expect(diff.differences[2].changes).toHaveLength(2)
    expect(db.companyExamples(confirm).differences).toEqual([])
    expect(unusedSeed(999998,[999998,999999,1,3])).toBe(2)
    expect(()=>db.companyExamples({...alternate,confirmCompanyVersion:1})).toThrow()
    expect(db.companyDesign(north.company)).toMatchObject({fingerprint:before,rehearsals:{packs:[{config:standard}],trials:[]}})
    expect(db.companyDesign(south.company).rehearsals).toEqual({packs:[],trials:[]})
    expect(db.companyExamples(south).saved).toEqual([])
    expect(db.companyExamples({...south,pack:alternate.pack,confirmCompanyVersion:1}).existing?.company).toBe(south.company)
    expect(db.companyExamples(north).saved).toEqual([receipt])
    const other={...confirm,pack:JSON.stringify(generateExamples({...standard,seed:2}))}
    const intact=db.companyExamples(other).existing
    {
      const replace=db['database'].prepare('UPDATE company_invoice_samples SET receipt=?,pack=? WHERE company=? AND seed=1')
      for(const [source,data] of [
        ['{',north.pack],[JSON.stringify(receipt),'{'],[JSON.stringify(receipt),alternate.pack],
        [JSON.stringify({...receipt,company:south.company}),north.pack],
        [JSON.stringify({...receipt,process:south.process}),north.pack],
        [JSON.stringify({...receipt,revision:999}),north.pack],
        [JSON.stringify(intact),other.pack],
      ]){
        replace.run(source,data,north.company)
        expect(db.companyExamples(north)).toMatchObject({added:0,saved:[intact],unavailable:[1]})
        expect(()=>db.companyExamples(confirm)).toThrow()
        expect(db.companyDesign(north.company)).toMatchObject({fingerprint:before,rehearsals:{unavailable:[1],packs:[{config:{seed:2}}]}})
        expect(db.companyExamples(south).unavailable).toEqual([])
        expect(db.companyExamples(other).existing).toEqual(intact)
      }
      replace.run(JSON.stringify(receipt),north.pack,north.company)
      expect(db.companyExamples(north).saved).toEqual([intact,receipt])
    }
  } finally {
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
})

it.each(starterKeys)('installs the %s pair atomically and keeps company drafts independent', async industry => {
  const path=mkdtempSync(join(tmpdir(),'manufacturing-'))
  let db=new BlueprintStore(path,[])
  try {
    const template=await db.addManufacturingTemplate(industry)
    expect(template.name).toBe(starters[industry].template)
    const selected=template.items.map(i=>i.processId)
    expect(selected).toHaveLength(2)
    const before=db.listBlueprints()
    await expect(db.addManufacturingTemplate(industry)).rejects.toThrow()
    expect(db.listBlueprints()).toEqual(before)
    expect(db.listProcesses()).toHaveLength(2)
    expect(Object.keys(db.blueprintOrigins())).toHaveLength(1)
    db.close()
    db=new BlueprintStore(path,[])
    expect(db.companyTemplates()).toEqual([template])
    const drafts=['North','South'].map((name,i)=>{
      const company=db.saveCompany({name,version:1,entity:i?'':'MFG1'})
      const input={id:template.id,companyId:company.id,companyVersion:1,selected,reviewer:name+' controller'}
      expect(()=>db.applyCompanyTemplate({...input,selected:selected.slice(0,1)})).toThrow()
      expect(()=>db.applyCompanyTemplate({...input,reviewer:'Buyer'})).toThrow()
      const [order,invoice]=db.applyCompanyTemplate(input)
      for (const process of [order, invoice]) {
        const plan=db.studioPlan(process,db.getBlueprint(process.blueprintId)!,{includeDecisions:true})
        const payload=compileStudioWorkflowDefinition(plan,EMBEDDED_AGENT_NODE_BINDING)
        expect(verifyWorkflowDefinitionReadback(plan,EMBEDDED_AGENT_NODE_BINDING,payload).matches).toBe(true)
        expect(plan.processId).toBe(process.id)
        if(process===order) expect(plan.unconfiguredNodeIds).toContain('step-3')
      }
      expect(order.workflows).toEqual([])
      expect(invoice.workflows).toEqual([])
      const b=db.getBlueprint(order.blueprintId)!
      expect(b.nodes.find(n=>n.id==='step-3')).toMatchObject({kind:'approval',lane:'Purchasing manager'})
      expect(b.nodes.some(n=>n.lane===starters[industry].role)).toBe(true)
      expect(db.blueprintOrigins()[invoice.blueprintId].collection?.id).toBe(starters[industry].collection)
      expect(b.edges.filter(e=>e.from==='step-3').map(e=>e.label)).toEqual(['Approved','Rejected or timed out'])
      expect(b.nodes.filter(n=>n.kind==='agent')).toHaveLength(1)
      expect(db.blueprintOrigins()[invoice.blueprintId].collection?.assets.app.name).toBe('Invoice Exception Workbench')
      return [order.blueprintId,invoice.blueprintId]
    })
    expect(new Set(drafts.flat()).size).toBe(4)
    expect(db.directory().adoptions.every(a=>a.template?.id===template.id)).toBe(true)
  } finally {db.close();rmSync(path,{recursive:true,force:true})}
})

it('keeps a shared Finance start intact across company copies and flags a different target on reopen',()=>{
  const path=mkdtempSync(join(tmpdir(),'company-start-'))
  const seeds=getSeedBlueprints()
  let db=new BlueprintStore(path,seeds)
  try {
    const source=readFileSync(join(REPO_ROOT,'samples/process-documents/source-to-pay/invoice-exception-triage.md'),'utf8')
    const {process,blueprint}=invoicePilot(source)
    const start=blueprint.nodes.find(n=>n.kind==='trigger')!
    start.startPlan={kind:'finance',scope:'One legal entity',company:'NORTH',event:'Synthetic hold',category:'AP',caseKey:'Invoice'}
    db.saveEditedBlueprint(blueprint)
    const p=db.saveProcess(process)
    const template=db.saveCompanyTemplate({name:'AP',items:[{processId:p.id,processVersion:p.version,
      blueprintId:blueprint.id,blueprintVersion:blueprint.version,required:true}]})
    const companies=['NORTH','SOUTH',''].map((entity,i)=>{
      const company=db.saveCompany({name:'Division '+i,version:1,entity})
      const [local]=db.applyCompanyTemplate({id:template.id,companyId:company.id,companyVersion:1,selected:[p.id],reviewer:'Regional controller'})
      expect(db.getBlueprint(local.blueprintId)!.nodes.find(n=>n.kind==='trigger')?.startPlan).toEqual(start.startPlan)
      return company.id
    })
    db.close()
    db=new BlueprintStore(path,seeds)
    expect(companies.map(id=>db.companyDesign(id).current.processes[0].start?.status)).toEqual(['matches','different','no-target'])
  } finally {db.close();rmSync(path,{recursive:true,force:true})}
})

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
    const impact = db.checkAdopters(selected[0])
    expect(impact.rows.map(r=>r.replay)).toEqual(Array(2).fill({result:'Matched',cases:13}))
    const expressions=invoiceRule.invoiceExpressions
    for(const fault of ['route','syntax']){
      const mock=vi.spyOn(invoiceRule,'invoiceExpressions').mockImplementation(()=>fault==='route'?
        expressions(false):{...expressions(true),invoiceRoute:'private invalid expression'})
      try{
        const replay=db.checkAdopters(selected[1]).rows[0].replay
        expect(replay).toMatchObject({result:fault==='route'?'Route mismatch':'Check incomplete',
          example:'$101.50 invoice',expected:'Buyer - verify price'})
        expect(JSON.stringify(replay)).not.toContain('private')
      }finally{mock.mockRestore()}
    }
    expect(db.checkAdopters(selected[1]).rows[0].replay).toEqual({result:'Matched',cases:13})
    expect(impact).toMatchObject({percent:2,excluded:1})
    expect(impact.rows.map(r=>r.process).sort()).toEqual([a.id,c.id].sort())
    for(const row of impact.rows) {
      expect(row.price).toMatchObject({percent:2,blocked:false})
      expect(row.checks?.length).toBeGreaterThan(0)
      expect(row.checks?.every(check=>!check.issues.length && !check.review.length)).toBe(true)
    }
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
    expect(db.checkAdopters(selected[1])).toMatchObject({percent:1,rows:[{process:b.id,review:[expect.stringContaining('Shared source changed')]}]})
    expect(db.checkAdopters(selected[0]).rows.every(row=>!row.review.length && !row.update)).toBe(true)
    const shared=db.getBlueprint(items[0].blueprintId)!
    shared.nodes.find(n=>n.kind==='approval')!.lane='Group reviewer'
    db.saveEditedBlueprint(shared)
    const revised=db.checkAdopters(selected[0])
    expect(revised.rows).toHaveLength(2)
    expect(revised.excluded).toBe(1)
    for (const row of revised.rows) {
      expect(row.sharedImpact?.changed).toBe(1)
      expect(row.sharedImpact?.stepsToReview[0].local).toBe(true)
      expect(row.impact?.changed).toBe(0)
      expect(row.update?.changes).toMatchObject([{status:'Shared change only',fields:['Owner']}])
      expect(row.update?.local?.[0].review[0]).toContain('Role changed')
      expect(row.checks?.every(check=>!check.issues.length && !check.review.length)).toBe(true)
    }
    expect(db.listProcesses()).toEqual(before)
    expect(db.directory().adoptions).toHaveLength(3)
    const edited=db.getBlueprint(a.blueprintId)!
    edited.nodes.find(n=>n.kind==='approval')!.lane='Controller'
    db.saveEditedBlueprint(edited)
    const compared=db.checkAdopters(selected[0]).rows
    expect(compared.find(row=>row.process===a.id)?.replay).toEqual({result:'Unavailable'})
    expect(compared.find(row=>row.process===c.id)?.replay).toEqual({result:'Matched',cases:13})
    expect(compared.find(row=>row.process===a.id)?.price).toMatchObject({blocked:true})
    expect(compared.find(row=>row.process===a.id)?.price?.percent).toBeUndefined()
    expect(compared.find(row=>row.process===c.id)?.price).toMatchObject({blocked:false,percent:2})
    const prior = db.directory()
    const pending = db.reviewCompanyTemplate({id:template.id})
    expect(pending.changes).toHaveLength(2)
    expect(pending.changes[0].details.join(' ')).toContain('Group reviewer')
    expect(pending.changes[1].details).toContain('No step edits')
    expect(pending.changes[0].drafts).toHaveLength(2)
    expect(pending.changes[0].drafts).toEqual(expect.arrayContaining([
      expect.objectContaining({reviewer:'Local manager',comparison:{revision:2,changed:1,overlap:1}}),
      expect.objectContaining({reviewer:'Regional controller',comparison:{revision:1,changed:0,overlap:0}}),
    ]))
    expect(pending.changes[1].drafts).toHaveLength(1)
    expect(JSON.stringify(pending.changes[0].drafts)).not.toContain('Controller')
    db.saveProcess({...db.getProcess(selected[0])!,ownerRole:'Shared finance'})
    const draft = {basedOn:template.id,name:'Manufacturing revised',items:pending.items}
    expect(()=>db.reviseCompanyTemplate(draft)).toThrow()
    const latest = db.reviewCompanyTemplate({id:template.id})
    expect(latest.changes[0].details.join(' ')).toContain('Shared finance')
    draft.items = latest.items
    expect(()=>db.reviseCompanyTemplate({...draft,items:draft.items.slice(0,1)})).toThrow()
    expect(()=>db.reviseCompanyTemplate({...draft,items:draft.items.map(i=>({...i,required:true}))})).toThrow()
    expect(()=>db.saveCompanyTemplate(draft)).toThrow()
    const copy = db.reviseCompanyTemplate(draft)
    db.close()
    db = new BlueprintStore(path,seeds)
    expect(db.companyTemplates()).toEqual([{...draft,id:copy.id},template])
    expect(db.directory()).toEqual(prior)
    expect(()=>db.reviseCompanyTemplate({...draft,basedOn:copy.id,name:'Another'})).toThrow()
    const adopt = {...input,companyId:third.id,id:copy.id}
    expect(()=>db.applyCompanyTemplate({...adopt,reviewer:'Shared finance'})).toThrow()
    expect(db.applyCompanyTemplate(adopt)).toHaveLength(2)
  } finally {
    db.close()
    rmSync(path, { recursive:true, force:true })
  }
})

it('switches only an undeployed company invoice variant, retaining step links and history',()=>{
  const path=mkdtempSync(join(tmpdir(),'policy-switch-'))
  const seeds=getSeedBlueprints()
  let db=new BlueprintStore(path,seeds)
  try {
    const source=readFileSync(join(REPO_ROOT,'samples/process-documents/source-to-pay/invoice-exception-triage.md'),'utf8')
    const {process,blueprint}=invoicePilot(source)
    const other=invoicePilot(source,undefined,undefined,true)
    db.saveEditedBlueprint(blueprint)
    db.saveProcess(process)
    const company=db.saveCompany({name:'West',entity:'WEST',version:1})
    const adopt=(id:string,companyId=company.id)=>db.adoptProcess({companyId,companyVersion:1,processId:id,processVersion:1,
      blueprintVersion:1,owner:'AP',reviewer:'Controller',metric:'Minutes',direction:'reduce',goal:'Review promptly',today:'Manual',changes:'Check price'})
    const local=adopt(process.id)
    const sister=adopt(process.id,db.saveCompany({name:'East',entity:'EAST',version:1}).id)
    const design=(tolerance:string)=>{
      const view=db.companyDesign(company.id)
      const p=view.current.processes[0]
      const step=p.steps.find(s=>s.id==='step-4')!
      const draft={pack:'Acquisition',environment:'Dynamics 365',owner:'AP',calendar:'Fiscal',ledger:'Shared',
        country:'US',currency:'USD',policy:'Separate duties',foundation:'Map suppliers',application:'Payables',technology:'Isolate data',
        core:{entity:'WEST',environmentId:crypto.randomUUID(),mode:'Existing company',structures:'',dimensions:'',matching:'',tolerance},
        requirements:[{process:p.id,blueprint:p.blueprint,revision:p.revision,step:step.id,label:step.label,setting:'tolerance',reason:'Check price'}]}
      const saved=db.saveCompanyDesign({company:company.id,previous:view.history[0]?.version??0,reviewed:false,fingerprint:view.fingerprint,draft})
      return {company:company.id,version:saved.history[0].version,fingerprint:saved.fingerprint,process:local.id}
    }
    const initial=design('1%')
    const one={...initial,percent:1 as const}
    const before=db.companyDesign(company.id)
    const limit={company:company.id,process:local.id,processVersion:local.version,blueprint:local.blueprintId,
      revision:1,step:'step-4',policy:1}
    expect(()=>db.flagClash({...limit,policy:0})).toThrow()
    expect(()=>db.flagClash({...limit,step:'step-1'})).toThrow()
    expect(db.flagClash(limit)).toMatchObject({owner:'AP',policy:1})
    expect(db.ownerFlags(before)).toHaveLength(1)
    expect(db.companyDesign(company.id).fingerprint).toBe(before.fingerprint)
    expect(invoiceDesignCheck(before,company.id,local.id,1)).toMatchObject({
      status:'clash',step:{id:'step-4'},percent:1,rule:{blocked:true,points:100},
    })
    expect(invoiceDesignCheck(before,company.id,sister.id,1)).toBeUndefined()
    expect(invoiceDesignCheck(before,'another company',local.id,1)).toBeUndefined()
    expect(invoiceDesignCheck(before,company.id,local.id,2)).toBeUndefined()
    const unlinked=structuredClone(before)
    unlinked.history[0].draft.requirements=[]
    expect(invoiceDesignCheck(unlinked,company.id,local.id,1)).toMatchObject({
      status:'unknown',rule:{blocked:false},percent:undefined,
    })
    const stale=structuredClone(before)
    stale.history[0].draft.requirements![0].revision++
    expect(invoiceDesignCheck(stale,company.id,local.id,1)).toMatchObject({
      status:'unknown',rule:{blocked:true},percent:undefined,
    })
    const trial={...initial,previous:null,retry:null,owner:'Controller',feedback:'Ask buyer to check',expected:'Buyer - verify price',action:'Request a revision'}
    expect(()=>db.saveInvoiceTrial({...trial,action:'Accept local result'})).toThrow()
    expect(()=>db.saveInvoiceTrial({...trial,process:sister.id})).toThrow()
    const reference={format:'composer.invoice-feedback/1',scenario:'invoice-usd-100-10150/1',
      request:'Investigate',topics:['handoff'],expected:trial.expected,simulated:'Buyer - verify price'}
    expect(()=>db.saveInvoiceTrial({...trial,reference:{...reference,owner:'secret'}})).toThrow()
    expect(()=>db.saveInvoiceTrial({...trial,reference:{...reference,expected:'AP - routine review'}})).toThrow()
    const [baseline]=db.saveInvoiceTrial({...trial,reference})
    expect(baseline.reference).toEqual(reference)
    expect(baseline.action).toBe('Request a revision')
    expect(baseline).toMatchObject({percent:2,companyPercent:1,result:'AP - routine review',revision:1})
    const open=db.companyDesign(company.id).rehearsals!.trials[0]
    expect(open.followUps).toEqual([{number:1,revision:1,action:baseline.action,expected:baseline.expected,result:baseline.result}])
    expect(JSON.stringify(open)).not.toContain(trial.feedback)
    expect(()=>db.saveInvoiceTrial(trial)).toThrow()
    const portable=portableTrial(baseline)
    expect(Object.keys(readTrial(portable)).sort()).toEqual(['expected','scenario'])
    expect(()=>readTrial(JSON.stringify({...readTrial(portable),target:'other'}))).toThrow()
    expect(()=>readTrial(JSON.stringify({...readTrial(portable),scenario:'unknown'}))).toThrow()
    expect(()=>db.alignInvoice(source,{...one,percent:2})).toThrow()
    expect(()=>db.alignInvoice(source,{...one,process:sister.id})).toThrow()
    expect(db.getProcess(other.process.id)).toBeFalsy()
    const original=db.saveCompanyDesign.bind(db)
    try {
      db.saveCompanyDesign=()=>{throw Error('Interrupted before design save')}
      expect(()=>db.alignInvoice(source,one)).toThrow('Interrupted before design save')
    } finally {db.saveCompanyDesign=original}
    expect(db.getProcess(other.process.id)).toBeFalsy()
    expect(db.getProcess(local.id)).toEqual(local)
    expect(db.getBlueprint(local.blueprintId)!.version).toBe(1)
    expect(db.companyDesign(company.id).fingerprint).toBe(one.fingerprint)
    let editedPeer=false
    try {
      db.saveCompanyDesign=(input)=>{
        const saved=original(input)
        const peer=db.getBlueprint(sister.blueprintId)!
        editedPeer=db.saveEditedBlueprint({...peer,name:'Unexpected peer edit'}).version===2
        return saved
      }
      expect(()=>db.alignInvoice(source,one)).toThrow()
    } finally {db.saveCompanyDesign=original}
    expect(editedPeer).toBe(true)
    expect(db.getBlueprint(sister.blueprintId)?.version).toBe(1)
    expect(db.getBlueprint(local.blueprintId)?.version).toBe(1)
    expect(db.invoiceSwitchReports(company.id,local.id)).toEqual([])
    // A plausible plan with a faulty compiled condition or branch note
    // must fail independently of the local price simulation.
    const compileRule=invoiceRule.invoiceExpressions
    for(const mutation of ['wrong limit','wrong note','unsupported syntax','wrong branch']){
      const spy=vi.spyOn(invoiceRule,'invoiceExpressions').mockImplementation(strict=>{
        const rule=compileRule(strict)
        if(!strict)return rule
        if(mutation==='wrong limit')return compileRule(false)
        if(mutation==='wrong note')return {...rule,invoiceRoute:rule.invoiceRoute.replace('Buyer - verify price','AP - routine review')}
        if(mutation==='unsupported syntax')return {...rule,invoiceRoute:rule.invoiceRoute+'()'}
        return {...rule,invoiceCondition:rule.invoiceCondition.replace(',0,1)',',1,0)')}
      })
      try {
        expect(()=>db.alignInvoice(source,one)).toThrow(/Switch stopped. Proposed rule/)
      } finally {spy.mockRestore()}
      expect(db.getProcess(local.id)).toEqual(local)
      expect(db.getBlueprint(local.blueprintId)?.version).toBe(1)
      expect(db.invoiceSwitchReports(company.id,local.id)).toEqual([])
      expect(db.getProcess(other.process.id)).toBeFalsy()
    }
    const stopped=db.invoiceSwitchFailures(company.id,local.id)
    expect(stopped.map(f=>f.result)).toEqual(['Route mismatch','Check incomplete','Route mismatch','Route mismatch'])
    expect(stopped[3]).toMatchObject({side:'Proposed',example:'$101.50 invoice',expected:'Buyer - verify price',revision:1,before:2,proposed:1})
    expect(JSON.stringify(stopped)).not.toContain('triggerBody')
    expect(db.invoiceSwitchFailures(company.id,sister.id)).toEqual([])
    const updated=db.alignInvoice(source,one)
    expect(db.ownerFlags(updated)).toEqual([])
    expect(()=>db.flagClash(limit)).toThrow()
    expect(invoiceDesignCheck(updated,company.id,local.id,2)).toMatchObject({
      status:'aligned',rule:{blocked:false,points:100},percent:undefined,
    })
    const [report]=db.invoiceSwitchReports(company.id,local.id)
    expect(report).toMatchObject({suite:'invoice-tolerance/1',compiled:'invoice-branches/1',peers:1,unverified:0,changed:5,
      before:{design:1,process:1,revision:1,percent:2},after:{design:2,process:2,revision:2,percent:1}})
    expect(report.rows).toHaveLength(13)
    expect(report.rows.every(r=>r.expectedBefore===r.previous.route && r.expected===r.next.route)).toBe(true)
    expect(report.rows.find(r=>r.title==='$101.50 invoice')).toMatchObject({
      line:{order:'100.00',invoice:'101.50'},expectedBefore:'AP - routine review',expected:'Buyer - verify price',
    })
    expect(JSON.stringify(report)).not.toContain('East')
    expect(db.invoiceSwitchReports(company.id,sister.id)).toEqual([])
    expect(updated.isolation).toEqual({process:local.id,cases:13,changed:5,peers:[
      {label:'East',version:1,percent:2,route:'AP - routine review'},
    ]})
    expect(db.companyDesign(company.id).isolation).toBeUndefined()
    expect(updated.history[0]).toMatchObject({version:2,reviewed:false,draft:{requirements:[{revision:2,reason:'Check price',label:expect.stringContaining('1%')}]}})
    expect(updated.history[1].draft.requirements![0].revision).toBe(1)
    expect(()=>db.alignInvoice(source,one)).toThrow()
    db.close()
    db=new BlueprintStore(path,seeds)
    const compile=(p:typeof local)=>db.studioPlan(db.getProcess(p.id)!,db.getBlueprint(p.blueprintId)!,{includeDecisions:true})
    expect(compile(local).decisions![0].rule).toBe('invoice-line-strict-v1')
    expect(compile(sister).decisions![0].rule).toBe('invoice-line-v1')
    expect(db.invoiceTrials(company.id,local.id)).toEqual([baseline])
    const retry={...trial,previous:baseline.id,retry:baseline.id,feedback:'Correct handoff',action:'Accept local result'}
    expect(()=>db.saveInvoiceTrial(retry)).toThrow()
    const current={...retry,fingerprint:updated.fingerprint,version:2}
    expect(()=>db.saveInvoiceTrial({...current,expected:'AP - routine review',action:'Investigate'})).toThrow()
    expect(()=>db.saveInvoiceTrial({...current,reference})).toThrow()
    const [replay,prior]=db.saveInvoiceTrial(current)
    const summary=db.companyDesign(company.id).rehearsals!
    expect(summary.trials).toHaveLength(1)
    expect(summary.trials[0]).toMatchObject({revision:2,result:replay.result,followUps:[]})
    expect(summary.trials[0]).not.toHaveProperty('feedback')
    expect(prior).toEqual(baseline)
    expect(replay).toMatchObject({result:'Buyer - verify price',percent:1,revision:2,retry:baseline.id})
    expect(db.invoiceTrials(db.directory().companies.find(c=>c.entity==='EAST')!.id,sister.id)).toEqual([])
    expect(db.getProcess(local.id)).toMatchObject({version:2,ownerRole:'AP',outcome:local.outcome,workflows:[]})
    expect(db.getProcessRevision(local.id,1)!.snapshot).toEqual(local)
    const two={...design('2%'),percent:2 as const}
    const customized=db.saveEditedBlueprint({...db.getBlueprint(sister.blueprintId)!,name:'East custom review'})
    const reverse=db.alignInvoice(source,two)
    expect(reverse.isolation.peers).toEqual([{label:'East',version:2}])
    expect(db.getBlueprint(sister.blueprintId)).toEqual(customized)
    expect(compile(local).decisions![0].rule).toBe('invoice-line-v1')
    const next={...design('1%'),percent:1 as const}
    db.createStudioDraft(compile(local))
    expect(db.companyDesign(company.id).priceSwitchBlocks?.[local.id]).toContain('draft history')
    expect(invoiceDesignCheck(db.companyDesign(company.id),company.id,local.id,3)).toMatchObject({
      status:'clash',percent:undefined,reason:expect.stringContaining('draft history'),
    })
    expect(()=>db.alignInvoice(source,next)).toThrow()
    expect(db.getProcess(local.id)!.version).toBe(3)
    expect(db.companyDesign(company.id).history[0].version).toBe(next.version)
    db.close()
    db=new BlueprintStore(path,seeds)
    expect(db.invoiceSwitchFailures(company.id,local.id)).toEqual(stopped)
    expect(db.invoiceSwitchFailures(db.directory().companies.find(c=>c.entity==='EAST')!.id,local.id)).toEqual([])
    const history=db.invoiceSwitchReports(company.id,local.id)
    expect(history).toHaveLength(2)
    expect(history[1]).toEqual(report)
    expect(history[0]).toMatchObject({before:{percent:1},after:{percent:2},peers:1,unverified:1})
    expect(db.invoiceSwitchReports(db.directory().companies.find(c=>c.entity==='EAST')!.id,local.id)).toEqual([])
  } finally {db.close();rmSync(path,{recursive:true,force:true})}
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
    const references={company:c.id,version:mapped.version,entity:'A',environmentId,
      calendar:{before:'Old',after:'private CALENDAR'},ledger:{before:'Standard',after:'New'}}
    expect(s.previewFinanceReferences(references)).toEqual({checked:1,unresolved:0, matches:[
      {name:'Operations',revision:1,before:['Chart of accounts'],after:['Fiscal calendar']},
    ]})
    for(const change of [{entity:'Z'},{version:mapped.version+1},{environmentId:''},{calendar:{before:'X',after:''}},
      {currency:{before:'CAD',after:'USD'}},{ledger:undefined,calendar:undefined}])
      expect(()=>s.previewFinanceReferences({...references,...change})).toThrow()
    mapSister(other)
    expect(s.previewFinanceReferences(references)).toEqual({checked:0,unresolved:0,matches:[]})
    expect(s.companyDesign(c.id).sharedFinance).toEqual([])
    expect(s.companyDesign(c.id).fingerprint).toBe(separate.fingerprint)
    mapPeer(environmentId.toUpperCase())
    expect(s.previewFinanceReferences(references)).toEqual({checked:0,unresolved:1,matches:[]})
    expect(()=>s.saveCompanyDesign({...next,previous:3,reviewed:false,fingerprint:separate.fingerprint})).toThrow()
    expect(review).toThrow()
    mapPeer(other)
    expect(review().history[0].reviewed).toBe(true)
    mapPeer('')
    expect(s.previewFinanceReferences(references)).toEqual({checked:0,unresolved:1,matches:[]})
    expect(s.companyDesign(c.id).fingerprint).not.toBe(separate.fingerprint)
   expect(s.companyDesign(c.id).fingerprint).not.toBe(fingerprint)
  }finally{s.close();rmSync(path,{recursive:true,force:true})}
})

it('blocks a shared preparer and reviewer and saves only the chosen company approval role',()=>{
  const path=mkdtempSync(join(tmpdir(),'approval-role-'))
  let db=new BlueprintStore(path,getSeedBlueprints())
  try {
    const profile=db.saveCompany({name:'North',entity:'',version:1})
    const other=db.saveCompany({name:'South',entity:'',version:1})
    const source=db.listProcesses().find(p=>p.blueprintId==='invoice-exception-triage')!
    const adopt=(companyId:string)=>db.adoptProcess({companyId,companyVersion:1,processId:source.id,
      processVersion:source.version,blueprintVersion:1,owner:'Finance',reviewer:'Controller',metric:'Time',
      goal:'Review invoices',today:'',changes:'',direction:'reduce'})
    const p=adopt(profile.id)
    const peer=adopt(other.id)
    const draft=db.getBlueprint(p.blueprintId)!
    const step=draft.nodes.find(n=>n.kind==='approval')!
    step.lane=draft.nodes.find(n=>n.kind==='agent')!.lane
    const saved=db.saveEditedBlueprint(draft)
    const input={company:profile.id,companyVersion:1,process:p.id,processVersion:p.version,
      blueprint:saved.id,revision:saved.version,step:step.id,role:'Controller'}
    expect(()=>db.checkStudioDesign(p.id)).toThrow()
    expect(()=>db.checkStudioDesign(peer.id)).not.toThrow()
    for(const change of [{company:other.id},{process:peer.id},{step:'invoice-explain'},
      {companyVersion:2},{processVersion:2},{revision:1},{role:step.lane},{role:'TBD'}]){
      expect(()=>db.saveApprovalRole({...input,...change})).toThrow()
    }
    const target={company:profile.id,process:p.id,processVersion:p.version,
      blueprint:saved.id,revision:saved.version,step:step.id,policy:0}
    expect(()=>db.flagClash({...target,owner:'Review team'})).toThrow()
    expect(()=>db.flagClash({...target,company:other.id})).toThrow()
    expect(()=>db.flagClash({...target,revision:1})).toThrow()
    const flag=db.flagClash(target)
    expect(flag.owner).toBe('Finance')
    db.close()
    db=new BlueprintStore(path,[])
    expect(db.flagClash(target)).toEqual(flag)
    expect(db.ownerFlags(db.companyDesign(profile.id))).toEqual([flag])
    expect(db.ownerFlags(db.companyDesign(other.id))).toEqual([])
    expect(()=>db.checkStudioDesign(p.id)).toThrow()
    const fixed=db.saveApprovalRole(input)
    expect(db.ownerFlags(db.companyDesign(profile.id))).toEqual([])
    expect(()=>db.flagClash(target)).toThrow()
    expect(fixed).toMatchObject({version:3,reviewStatus:'draft'})
    expect(fixed.nodes).toEqual(saved.nodes.map(n=>n.id===step.id?{...n,lane:'Controller'}:n))
    expect(()=>db.saveApprovalRole(input)).toThrow()
    db.close()
    db=new BlueprintStore(path,[])
    expect(()=>db.checkStudioDesign(p.id)).not.toThrow()
    const report={company:profile.id,companyVersion:1,process:p.id,processVersion:p.version,
      blueprint:saved.id,revision:fixed.version,step:step.id,previous:0,away:true}
    const before=db.companyDesign(profile.id).fingerprint
    for(const change of [{company:other.id},{process:peer.id},{step:'invoice-explain'},
      {companyVersion:2},{processVersion:2},{revision:1},{previous:5},{role:'Controller'}]){
      expect(()=>db.reportApprovalCover({...report,...change})).toThrow()
    }
    const away=db.reportApprovalCover(report)
    expect(away.role).toBe('Controller')
    expect(()=>db.reportApprovalCover(report)).toThrow()
    expect(db.companyDesign(profile.id).fingerprint).toBe(before)
    expect(db.companyDesign(other.id).coverReports).toBeUndefined()
    expect(()=>db.checkStudioDesign(peer.id)).not.toThrow()
    db.close()
    db=new BlueprintStore(path,[])
    expect(db.companyDesign(profile.id).coverReports).toEqual([away])
    expect(()=>db.checkStudioDesign(p.id)).toThrow()
    const call={...target,revision:fixed.version,absence:away.sequence}
    expect(()=>db.flagClash({...call,absence:undefined})).toThrow()
    const raised=db.flagClash(call)
    expect(db.ownerFlags(db.companyDesign(profile.id))).toEqual([raised])
    const back=db.reportApprovalCover({...report,away:false,previous:away.sequence})
    expect(db.ownerFlags(db.companyDesign(profile.id))).toEqual([])
    expect(()=>db.checkStudioDesign(p.id)).not.toThrow()
    const again=db.reportApprovalCover({...report,previous:back.sequence})
    const fix={...input,revision:fixed.version,role:'Treasury lead',absence:again.sequence}
    expect(()=>db.saveApprovalRole({...fix,absence:away.sequence})).toThrow()
    expect(()=>db.saveApprovalRole({...fix,role:' controller '})).toThrow()
    const substitute=db.saveApprovalRole(fix)
    expect(substitute.nodes.find(n=>n.id===step.id)?.lane).toBe('Treasury lead')
    expect(()=>db.checkStudioDesign(p.id)).not.toThrow()
    db.saveEditedBlueprint({...substitute,nodes:fixed.nodes})
    expect(()=>db.checkStudioDesign(p.id)).toThrow()
    expect(db.getBlueprintRevision(draft.id,2)?.snapshot).toEqual(saved)
    expect(db.getBlueprint(peer.blueprintId)?.version).toBe(1)
    expect(db.getBlueprint(source.blueprintId)?.version).toBe(1)
  }finally{
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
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
    const template=s.saveCompanyTemplate({name:'Regional',items:[{
      processId:p.id,processVersion:p.version,blueprintId:p.blueprintId,blueprintVersion:local.blueprints[0].version,required:true,
    }]})
    const other=s.saveCompany({name:'Other',entity:'',version:1})
    const input={id:template.id,companyId:other.id,companyVersion:other.version,selected:[p.id],reviewer:'Independent reviewer'}
    const read=s.blueprintOrigins.bind(s)
    const broken=read()
    broken[p.blueprintId].collection!.assets.agent.agentStep='absent'
    s.blueprintOrigins=()=>broken
    try {
      expect(()=>s.applyCompanyTemplate(input)).toThrow()
      expect(s.directory().adoptions).toEqual([])
    } finally {s.blueprintOrigins=read}
    const [draft]=s.applyCompanyTemplate(input)
    expect(read()[draft.blueprintId].collection).toEqual(read()[p.blueprintId].collection)
    s.adoptProcess({companyId:c.id,companyVersion:c.version,processId:p.id,processVersion:p.version,
      blueprintVersion:local.blueprints[0].version,owner:'AP',reviewer:'Controller',metric:'Days',
      direction:'reduce',goal:'Shorten review',today:'Manual',changes:'Verify receipts'})
    const report=s.checkAdopters(p.id)
    expect(report.rows).toHaveLength(2)
    for(const row of report.rows){
      expect(row.impact?.changed).toBe(0)
      expect(row.impact?.collection?.valid).toBe(true)
      expect(row.impact?.collection?.components).toHaveLength(5)
      expect(row.impact?.collection?.cases.map(test=>test.actual)).toEqual(['investigate','match','investigate'])
    }
    const [review]=s.companyDesign(c.id).current.processes
    expect(review.foundation[1].requires).toEqual(['matching','tolerance'])
    expect(review.foundation[3].requires).toEqual(['payables'])
    expect(review.workflows).toEqual([])
  }finally{s.close();rmSync(path,{recursive:true,force:true})}
})
