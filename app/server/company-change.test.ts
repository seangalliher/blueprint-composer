import { DatabaseSync } from 'node:sqlite'
import { spendingComparison, spendingInput } from '../src/domain/operating-spending.js'
import { rollout } from '../src/domain/group-coverage.js'
import { asOf } from '../src/domain/operating-history.js'
import { it, expect, vi } from 'vitest'
import * as policy from './reviewer-key.js'
import { generateKeyPairSync,sign,randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { libraryPack } from '../src/domain/library-pack.js'
import { encodeProcessPack } from '../src/domain/process-packs.js'
import { emptyFoundation } from '../src/domain/core-foundation.js'
import { compareChanges, estimateComparison, reportedRoles } from '../src/domain/company-change.js'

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
    const proposals=()=>db.groupCoverage('2025-03-15').rows.find(r=>r.id===process.id)!.proposals
    expect(proposals()).toMatchObject([{aligned:true,current:true,tolerance:'2%',exception:'1%'}])
    policy('3%')
    expect(proposals()).toMatchObject([{aligned:false,current:true}])
    expect(rollout(db.groupCoverage('2025-03-15').rows)).toMatchObject([{aligned:0,stale:1,state:'Unknown'}])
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
    expect(proposals()).toMatchObject([{aligned:true,current:true,tolerance:'3%',exception:'1%'}])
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

it('withdraws rule export when a later report replaces even one day inside a reviewed period',()=>{
  const path=mkdtempSync(join(tmpdir(),'rule-coverage-'))
  const db=new BlueprintStore(path,getSeedBlueprints())
  try {
    const shared=db.listProcesses().find(p=>p.blueprintId==='invoice-exception-triage')!
    const company=db.saveCompany({name:'Team',entity:'',version:1}).id
    const process=db.adoptProcess({companyId:company,companyVersion:1,processId:shared.id,
      processVersion:shared.version,blueprintVersion:db.getBlueprint(shared.blueprintId)!.version,
      owner:'AP',reviewer:'Controller',metric:'Days',direction:'reduce',goal:'Shorten review',today:'Manual',changes:'Investigate'}).id
    const {fingerprint}=db.companyChanges(company)
    const report={fingerprint,process,owner:'AP',target:'North',control:'Two reviewers',confirmed:true,reference:'Local register'}
    db.confirmManualWork(company,{...report,previous:0,start:'2025-01-01',end:'2025-01-31'})
    const totals={source:'Register',eligible:1000,cases:1000,minutes:20000,reopened:20}
    const [row]=db.saveOperatingImpact(company,{process,previous:0,
      selection:{date:'2025-01-15',compare:'2025-01-05',before:0,after:0,cutoff:new Date().toISOString().slice(0,10)},
      baseline:{population:'All cases',days:3,minimumCases:100,ceilingPercent:3,targetMinutes:15,minimumMinutes:1,before:totals},
      after:{...totals,minutes:14000,reopened:50},comparable:true,decision:'Tune',
      reason:'Review reopening',revisit:'2099-01-01',confirmed:true})
    const name='Check limits'
    const {id}=db.changeCompanyPlan(company,{action:'copy',name,fingerprint,policy:'inherit',processes:[process],
      impact:{company,process,previous:row.previous,recorded:row.recorded}}).plans[0]
    db.changeCompanyPlan(company,{action:'save',id,version:1,name,fingerprint,edits:[{key:'tolerance',value:'2%'}]})
    db.changeCompanyPlan(company,{action:'review',id,version:2,fingerprint,owner:'AP lead'})
    const download=()=>db.exportInvoiceRule(company,{id,version:3,fingerprint})
    const correction={...report,start:'2025-01-14',end:'2025-01-14',control:'Independent approval'}
    db.confirmManualWork(company,{...correction,previous:1,target:'South'})
    expect(download().limit).toBe('2%')
    db.confirmManualWork(company,{...correction,previous:2})
    expect(db.companyChanges(company).fingerprint).toBe(fingerprint)
    expect(download).toThrow()
  } finally {db.close();rmSync(path,{recursive:true,force:true})}
})

it('separates site coverage from parallel plans and preserves reports without ERP after restart',async()=>{
  const path=mkdtempSync(join(tmpdir(),'manual-history-'))
  const seeds=getSeedBlueprints()
  let db=new BlueprintStore(path,seeds)
  try {
    const shared=db.listProcesses().find(p=>p.blueprintId==='invoice-exception-triage')!
    const b=db.getBlueprint(shared.blueprintId)!
    const other=db.saveCompany({name:'Unrelated',entity:'',version:1})
    const company=db.saveCompany({name:'Acquired team',entity:'',version:1})
    const p=db.adoptProcess({companyId:company.id,companyVersion:1,processId:shared.id,
      processVersion:shared.version,blueprintVersion:b.version,
      owner:'AP',reviewer:'Local controller',metric:'Days',direction:'reduce',goal:'Shorten review',today:'Manual',changes:'Investigate'})
    const view=()=>db.companyChanges(company.id)
    const fingerprint=view().fingerprint
    const base={fingerprint,process:p.id,previous:0,owner:'AP',target:'North',control:'Two reviewers',
      start:'2025-01-01',end:'2025-01-31',confirmed:true,reference:'Local register'}
    const record=(input:unknown)=>db.confirmManualWork(company.id,input)
    for(const patch of [{owner:'Other'},{confirmed:false},{end:'2024-01-01'},{end:'9999-01-01'},
      {process:shared.id},{fingerprint:'a'.repeat(64)},{revision:7}]) expect(()=>record({...base,...patch})).toThrow()
    expect(()=>db.confirmManualWork(other.id,base)).toThrow()
    const agent={kind:'Agent',name:'Triage',version:'v2'}
    const supportingVersions=[agent,{kind:'Workflow',name:'Triage',version:'v4'}]
    for(const invalid of [[],[agent,{...agent,name:' TRIAGE '}],[{...agent,version:' '}],[{...agent,kind:'Other'}],
      [{...agent,secret:'excluded'}],Array.from({length:21},(_,i)=>({...agent,name:String(i)}))]){
      expect(()=>record({...base,supportingVersions:invalid})).toThrow()
    }
    record({...base,supportingVersions})
    expect(()=>record(base)).toThrow()
    record({...base,previous:1,target:'South'})
    record({...base,previous:2,target:'NORTH',start:'2025-01-10',end:'2025-01-12',control:'Dual signature'})
    const copy={action:'copy',name:'Acquisition',processes:[p.id],policy:'inherit',fingerprint}
    db.changeCompanyPlan(company.id,copy)
    db.changeCompanyPlan(company.id,{...copy,name:'Venture',schedule:{owner:'Lead',start:'2025-03-01',end:'2025-06-01'}})
    db.close()
    db=new BlueprintStore(path,seeds)
    const {plans,source,reports}=view()
    expect(plans).toHaveLength(2)
    expect(plans[0].schedule?.owner).toBe('Lead')
    expect(JSON.stringify(plans)).not.toContain('Local register')
    expect(reports).toHaveLength(3)
    expect(reports[0].supportingVersions).toEqual(supportingVersions)
    expect(reports[1].supportingVersions).toBeUndefined()
    expect(JSON.stringify(plans)).not.toContain('supportingVersions')
    expect(db.companyChanges(other.id).reports).toEqual([])
    const at=(date:string)=>asOf(source,plans,reports,date)
    expect(at('2025-01-10')).toMatchObject({total:1,operating:1,proposed:1,unknown:0})
    expect(at('2025-01-12').active.map(r=>r.control)).toEqual(['Dual signature','Two reviewers'])
    expect(at('2025-01-13').active[0].control).toBe('Two reviewers')
    expect(at('2025-02-01')).toMatchObject({operating:0,unknown:1})
    const coverage=(date:string)=>rollout(db.groupCoverage(date).rows)
    expect(coverage('2025-01-10')).toMatchObject([{state:'Current revision',matching:2,aligned:2,earlier:0}])
    expect(coverage('2025-02-01')).toMatchObject([{state:'Unknown',matching:0,aligned:2}])
    db.saveProcess({...p, ownerRole:'Acquisition AP'})
    expect(coverage('2025-01-10')).toMatchObject([{state:'Earlier revision only',matching:0,earlier:2,stale:2}])
    record({...base,owner:'Acquisition AP',fingerprint:view().fingerprint,target:'West',previous:3})
    expect(coverage('2025-01-10')).toMatchObject([{state:'Mixed revisions',matching:1,earlier:2,stale:2}])
    const req={date:'2025-01-10',cutoff:new Date().toISOString().slice(0,10),compare:'2025-01-09',before:0,after:2}
    expect(db.reportedDesign(company.id,req)).toMatchObject({paired:true,before:{owner:'AP'},after:{owner:'AP'}})
    expect(()=>db.reportedDesign(other.id,req)).toThrow()
    for(const change of [{after:0},{after:1},{before:undefined},{process:p.id},{cutoff:'2000-01-01'}])
      expect(()=>db.reportedDesign(company.id,{...req,...change})).toThrow()
    record({...base,owner:'Acquisition AP',fingerprint:view().fingerprint,previous:4,start:'2025-01-10'})
    expect(()=>db.reportedDesign(company.id,req)).toThrow()
    db.close()
    db=new BlueprintStore(path,seeds)
    const saved=view()
    const result=db.reportedDesign(company.id,{...req,after:4})
    expect(result.before).toMatchObject({owner:'AP',version:p.version})
    expect(result.after).toMatchObject({owner:'Acquisition AP',version:p.version+1})
    expect(result.rows.length).toBe(b.nodes.length)
    expect(result.rows.every(r=>!r.changes.length)).toBe(true)
    expect(view()).toEqual(saved)
    const totals={source:'Register',eligible:1000,cases:1000,minutes:20000,reopened:20}
    const impact={selection:{...req,after:4},process:p.id,previous:0,
      baseline:{population:'All cases including manual and failed',days:1,minimumCases:100,
        ceilingPercent:3,targetMinutes:15,minimumMinutes:1,before:totals},
      after:{...totals,minutes:14000,reopened:50},comparable:true,decision:'Tune',
      reason:'Review reopening',revisit:'2099-01-01',confirmed:true}
    const submit=(change:object={})=>db.saveOperatingImpact(company.id,{...impact,...change})
    expect(()=>db.saveOperatingImpact(other.id,impact)).toThrow()
    for(const patch of [{after:{...impact.after,through:'9999-12-31'}},
      {baseline:{...impact.baseline,before:{...totals,through:'2025-01-08'}}},{issues:['mix']},{selection:req},{confirmed:false},{process:shared.id},{revisit:'2001-01-01'},
      {selection:{...impact.selection,cutoff:'2020-01-01'}},{baseline:{...impact.baseline,days:2}}])
      expect(()=>submit(patch)).toThrow()
    expect(submit()).toMatchObject([{beforeReport:{version:p.version},afterReport:{version:p.version+1}}])
    expect(()=>submit()).toThrow()
    expect(()=>submit({previous:1,baseline:{...impact.baseline,targetMinutes:80}})).toThrow()
    expect(submit({previous:1,after:{...impact.after,reopened:10},reason:'Corrected count'})).toHaveLength(2)
    expect(submit({previous:2,after:{...impact.after,through:'2025-01-13'},comparable:false,issues:['mix','overlap'],selection:{...impact.selection,date:'2025-01-15'}})).toHaveLength(3)
    db.close()
    db=new BlueprintStore(path,seeds)
    expect(db.operatingImpacts(company.id,p.id,'2000-01-01')).toEqual([])
    expect(db.operatingImpacts(company.id,p.id,req.cutoff)).toMatchObject([
      {selection:{date:'2025-01-15'},after:{through:'2025-01-13'},issues:['mix','overlap']},{after:{reopened:10}},{after:{reopened:50}},
    ])
    expect(view()).toEqual(saved)
    const historical={action:'history',fingerprint:saved.fingerprint,process:p.id,name:'Previous team',
      reports:saved.reports.length,side:'before',selection:{...req,after:4}}
    const derive=(change:object={})=>db.changeCompanyPlan(company.id,{...historical,...change})
    const current=db.getProcess(p.id)
    const currentDesign=db.getBlueprint(p.blueprintId)
    for(const patch of [{process:shared.id},{reports:4},{selection:req},{side:'other'},
      {fingerprint},{edits:[]},{selection:{...req,after:4,cutoff:'2001-01-01'}},
      {selection:{date:req.date,cutoff:req.cutoff,compare:'',after:4}}])
      expect(()=>derive(patch)).toThrow()
    expect(()=>db.changeCompanyPlan(other.id,{...historical,fingerprint:db.companyChanges(other.id).fingerprint})).toThrow()
    expect(view()).toEqual(saved)
    const selected=saved.source.processes.find(row=>row.source===p.id)!
    const design=currentDesign!
    const roles=design.nodes.filter(n=>['action','read','approval'].includes(n.kind))
    expect(roles.length).toBeGreaterThan(0)
    const fields=reportedRoles(selected,saved.reports[0],design,design)
    expect(fields.edits).toHaveLength(roles.length+2)
    for(const patch of [{label:'Renamed step'},{kind:'agent' as const},{id:'different-step'}]) {
      const modified={...design,nodes:design.nodes.map(n=>n===roles[0]?{...n,...patch}:n)}
      const limited=reportedRoles(selected,saved.reports[0],design,modified)
      expect(limited.skipped).toBe(1)
      expect(limited.edits).toHaveLength(fields.edits.length-1)
    }
    expect(()=>reportedRoles(selected,saved.reports[0],{...design,version:9},design)).toThrow()
    const prior=derive().plans[0]
    expect(prior.reported).toMatchObject({date:'2025-01-09',version:p.version,previous:0})
    expect(prior.baseline.processes[0].version).toBe(p.version+1)
    const ownerKey=JSON.stringify([p.id,p.blueprintId,'owner'])
    expect(prior.edits).toContainEqual({key:ownerKey,value:'AP'})
    expect(prior.edits).toContainEqual({key:JSON.stringify([p.id,p.blueprintId,'reviewer']),value:'Local controller'})
    expect(prior.edits.some(e=>e.key.includes('role:'))).toBe(true)
    expect(JSON.stringify(prior)).not.toContain('Local register')
    expect(()=>derive()).toThrow()
    const latest=derive({side:'after',name:'Current team'}).plans[0]
    expect(latest.reported).toMatchObject({date:req.date,version:p.version+1,previous:4})
    expect(latest.edits).toContainEqual({key:ownerKey,value:'Acquisition AP'})
    db.changeCompanyPlan(company.id,{action:'save',version:1,id:prior.id,name:prior.name,
      fingerprint:saved.fingerprint,edits:[{key:ownerKey,value:'Regional AP'}]})
    db.close()
    db=new BlueprintStore(path,seeds)
    expect(view().plans.find(plan=>plan.id===prior.id)).toMatchObject({
      reported:prior.reported,version:2,edits:[{key:ownerKey,value:'Regional AP'}]})
    const decision=db.operatingImpacts(company.id,p.id,req.cutoff)[1]
    const expenseScope={process:p.id,review:decision.previous,recorded:decision.recorded,cutoff:req.cutoff}
    expect(db.operatingPeers(company.id,expenseScope)).toMatchObject({selected:{result:{delta:-6}},options:[]})
    expect(()=>db.operatingPeers(other.id,expenseScope)).toThrow()
    expect(()=>db.operatingPeers(company.id,{...expenseScope,cutoff:'2000-01-01'})).toThrow()
    await expect(db.checkOperatingReceipt(other.id,expenseScope)).rejects.toThrow()
    const scopeResult=await db.checkOperatingReceipt(company.id,expenseScope)
    if(!('scope' in scopeResult))throw Error('Missing scope')
    const {scope}=scopeResult
    expect(scope.before.processVersion).toBe(p.version)
    expect(scope.after.processVersion).toBe(p.version+1)
    expect(scope.before.steps).toEqual(design.nodes.map(n=>n.id))
    expect(JSON.stringify(scope)).not.toContain('Register')
    const {privateKey,publicKey}=generateKeyPairSync('ed25519')
    const spki=publicKey.export({type:'spki',format:'der'}).toString('base64')
    const authority=vi.spyOn(policy,'operatingReviewerKey').mockResolvedValue(spki)
    try{
      const period=(day:string,source:string,staffSeconds:number,reopens:number)=>({source,complete:true,
        cases:Array.from({length:1000},(_,i)=>({id:source+i,day,staffSeconds,reopened:i<reopens,steps:[0],execution:null}))})
      const before=period(scope.before.end,'A',1200,20),after=period(scope.after.end,'B',840,10)
      const check=(patch:object={},tamper=false)=>{
        const message=JSON.stringify({purpose:'composer.operating-results.v1',scope,issuedAt:new Date().toISOString(),
          before,after,...patch})
        const signature=sign(null,Buffer.from(message),privateKey).toString('base64')
        return db.checkOperatingReceipt(company.id,{...expenseScope,receipt:{message:message+(tamper?' ':''),
          signature}})
      }
      expect(await check()).toMatchObject({status:'matched',after:{seconds:840000,linked:0,reopened:10,count:1000}})
      expect(authority).toHaveBeenCalledWith(company.id)
      expect(await check({after:period(scope.after.end,'B',841,11)})).toMatchObject({status:'disputed',after:{matches:false}})
      for(const patch of [{issuedAt:'2000-01-01T00:00:00Z'},{issuedAt:'2099-01-01T00:00:00Z'},
        {scope:{...scope,after:{...scope.after,version:99}}},{after:{...after,complete:false}},
        {after:period(scope.after.end,'A',840,10)},...[
          {steps:[99999]},{execution:{link:0,run:'one'}},{day:scope.before.end},
        ].map(fields=>({after:{...after,cases:[{...after.cases[0],...fields}]}}))])
        await expect(check(patch)).rejects.toThrow()
      await expect(check({},true)).rejects.toThrow()
      authority.mockResolvedValueOnce(generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).toString('base64'))
      await expect(check()).rejects.toThrow()
      authority.mockResolvedValueOnce(undefined)
      expect(await check()).toEqual({status:'unconfigured'})
    }finally{authority.mockRestore()}
    const expense={currency:'USD',labor:'12000',credits:'0',licenses:'200',operations:'300',implementation:'0',
      source:'Expense register',basis:'AP only',allocation:'AP-A',reviewed:true}
    const spending={...expenseScope,previous:0,before:expense,after:{...expense,allocation:'AP-B',implementation:'500'},reason:'First statement'}
    const spend=(patch:object={})=>db.saveOperatingSpending(company.id,{...spending,...patch})
    expect(()=>db.saveOperatingSpending(other.id,spending)).toThrow()
    expect(()=>db.operatingSpending(company.id,{...expenseScope,cutoff:'2001-01-01'})).toThrow()
    for(const patch of [{process:shared.id},{recorded:'2025-01-01T00:00:00Z'},{previous:1},
      {before:{...expense,implementation:'45'}},{after:{...spending.after,currency:'CAD'}},
      {after:{...spending.after,allocation:'ap-a'}},{before:{...expense,reviewed:false}},{roi:100}])
      expect(()=>spend(patch)).toThrow()
    const statement=spendingInput.parse(spending)
    expect(spendingComparison(decision,statement).result).toMatchObject({
      operatingReduction:0,investment:500,net:-500,roiPercent:-100,
    })
    for(const category of ['labor','credits','licenses','operations','implementation']){
      const missing={...statement,after:{...statement.after,[category]:null}}
      expect(spendingComparison(decision,missing).result).toBeNull()
    }
    expect(spendingComparison(decision,{...statement,after:{...statement.after,implementation:'0'}}).result)
      .toMatchObject({net:0,roiPercent:null})
    expect(spend().entries).toHaveLength(1)
    expect(()=>spend()).toThrow()
    expect(spend({previous:1,reason:'Reconcile licenses',after:{...spending.after,licenses:null}}).entries)
      .toMatchObject([{after:{licenses:null}},{after:{licenses:'200'}}])
    const link={company:company.id,process:p.id,previous:decision.previous,recorded:decision.recorded}
    const create=(patch:object={})=>db.changeCompanyPlan(company.id,{...copy,name:'Revisit invoice policy',impact:link,
      fingerprint:saved.fingerprint,...patch})
    const original=db.operatingImpacts(company.id,p.id,req.cutoff)[2]
    for(const patch of [{impact:{...link,company:other.id}},{impact:{...link,process:shared.id}},
      {impact:{...link,previous:original.previous,recorded:original.recorded}},{impact:{...link,recorded:'2024-01-01T00:00:00Z'}},
      {impact:{...link,reason:'Other'}},{policy:'local'},{fingerprint},{processes:[p.id,shared.id]}])expect(()=>create(patch)).toThrow()
    const proposal=create().plans[0]
    expect(proposal.impact).toEqual(link)
    expect(proposal.edits).toEqual([])
    expect(JSON.stringify(proposal)).not.toContain('Corrected count')
    expect(JSON.stringify(proposal)).not.toContain('Expense register')
    expect(()=>create()).toThrow()
    db.changeCompanyPlan(company.id,{action:'save',version:1,id:proposal.id,name:'New owner',
      fingerprint:saved.fingerprint,edits:[{key:ownerKey,value:'Regional AP'},{key:'tolerance',value:'2%'}]})
    db.close()
    db=new BlueprintStore(path,seeds)
    expect(view().plans.find(plan=>plan.id===proposal.id)).toMatchObject({version:2,impact:link})
    expect(db.operatingSpending(company.id,expenseScope).entries).toHaveLength(2)
    const request={id:proposal.id,version:3,fingerprint:saved.fingerprint}
    const review={action:'review',owner:'West owner',...request}
    expect(()=>db.exportInvoiceRule(company.id,request)).toThrow()
    db.changeCompanyPlan(company.id,{...review,version:2})
    const file=db.exportInvoiceRule(company.id,request)
    expect(file.limit).toBe('2%')
    expect(JSON.stringify(file)).not.toMatch(/West owner|Regional AP|Corrected count|Acquired team/)
    for(const patch of [{version:2},{fingerprint:'0'.repeat(64)},{id:randomUUID()},{limit:'1%'}])
      expect(()=>db.exportInvoiceRule(company.id,{...request,...patch})).toThrow()
    expect(()=>db.exportInvoiceRule(other.id,request)).toThrow()
    const [keep]=submit({previous:3,decision:'Keep'})
    expect(()=>db.exportInvoiceRule(company.id,request)).toThrow()
    expect(()=>db.changeCompanyPlan(company.id,review)).toThrow()
    expect(view().plans.find(plan=>plan.id===proposal.id)).toMatchObject({version:3,reviewedBy:'West owner'})
    expect(db.operatingSpending(company.id,expenseScope).superseded).toBe(true)
    await expect(db.checkOperatingReceipt(company.id,expenseScope)).rejects.toThrow()
    expect(()=>spend({previous:2})).toThrow()
    expect(db.operatingSpending(company.id,{...expenseScope,review:keep.previous,recorded:keep.recorded}).entries).toEqual([])
    db.changeCompanyPlan(company.id,{action:'discard',id:proposal.id,version:3})
    expect(()=>create()).toThrow()
    expect(()=>create({impact:{...link,previous:keep.previous,recorded:keep.recorded}})).toThrow()
    expect(db.operatingImpacts(company.id,p.id,req.cutoff)).toHaveLength(4)
    const capability=randomUUID(),resultId=randomUUID()
    const model=db.saveCompanyModel({companyId:company.id,companyVersion:company.version,version:0,
      strategy:'Improve supplier experience',capabilities:[{id:capability,name:'Invoice review',processes:[{
        processId:p.id,processVersion:p.version+1,blueprintId:p.blueprintId,blueprintVersion:design.version}]}],
      objectives:[{id:randomUUID(),name:'Speed up review',owner:'Controller',results:[{
        id:resultId,metric:'Minutes per case',period:'January',baseline:20,target:15,capabilities:[capability]}]}]})
    const goal={company:company.id,revision:1,result:resultId,measure:'minutes'}
    const scoped={selection:{...impact.selection,compare:'2025-01-08'},previous:4,
      baseline:{...impact.baseline,goal},scopeConfirmed:true}
    for(const patch of [{company:other.id},{revision:2},{result:randomUUID()},{measure:'context'},{target:0}]){
      expect(()=>submit({...scoped,baseline:{...scoped.baseline,goal:{...goal,...patch}}})).toThrow()
    }
    expect(submit(scoped)[0].goalSnapshot).toMatchObject({objective:'Speed up review',owner:'Controller',
      revision:1,target:15,capabilities:['Invoice review']})
    db.saveCompanyModel({...model,strategy:'Revised priorities'})
    expect(()=>submit({...scoped,previous:5,selection:{...scoped.selection,compare:'2025-01-07'}})).toThrow()
    expect(()=>submit({...scoped,previous:5,baseline:{...scoped.baseline,goal:{...goal,revision:2}}})).toThrow()
    const [later]=submit({...scoped,previous:5,scopeConfirmed:false,selection:{...scoped.selection,date:'2025-01-16'}})
    expect(later.goalSnapshot).toMatchObject({revision:1,strategy:'Improve supplier experience'})
    expect(later.scopeConfirmed).toBe(false)
    const evidence=db.goalSnapshot(company.id,1).readings
    expect(evidence).toMatchObject([
      {result:resultId,number:6,comparison:null,warning:null},
      {result:resultId,number:5,comparison:{from:20,to:14,percent:false,breach:true},decision:'Tune'},
    ])
    expect(evidence[1].change.changes).toContain('Process owner changed')
    expect(JSON.stringify(evidence)).not.toMatch(/Register|Review reopening|All cases including|Two reviewers|Triage/)
    expect(db.goalSnapshot(company.id,2).readings).toEqual([])
    const forecast={selection:{date:'2025-01-20',cutoff:req.cutoff,compare:'',after:4},process:p.id,
      owner:'Finance',hypothesis:'Reduce handling time without extra corrections',
      baseline:{...impact.baseline,days:2,goal:{...goal,revision:2}},
      rollout:'2090-01-01',followUp:'2090-01-03',review:'2090-01-05',currency:'USD',hourly:45,credit:null,confirmed:true}
    const pin=(patch:object={})=>db.savePerformancePlan(company.id,{...forecast,...patch})
    for(const patch of [{rollout:req.cutoff},{review:'2090-01-03'},{followUp:'2090-01-02'},
      {baseline:{...forecast.baseline,before:{...totals,through:'2025-01-19'}}},
      {baseline:{...forecast.baseline,before:{...totals,cases:null}}},{confirmed:false},
      {selection:{...forecast.selection,after:0}},{currency:'$'},{hourly:-1}])
      expect(()=>pin(patch)).toThrow()
    expect(()=>db.savePerformancePlan(other.id,forecast)).toThrow()
    expect(()=>pin({scope:{company:'Unverified'}})).toThrow()
    const fixed=pin()
    const structure=db.saveOwnership({version:0,effective:'2025-01-20',edges:[
      {owner:other.id,child:company.id,basisPoints:8000}
    ]})
    const rollouts=(version:number)=>db.enterpriseSnapshot(version).processes![company.id].items.find(item=>item.id===p.id)!.rollouts
    const waiting=rollouts(structure.version)
    expect(waiting).toMatchObject([{planned:forecast.rollout,status:'Awaiting follow-up',reading:null}])
    expect(fixed.scope).toMatchObject({company:company.name,version:company.version,
      measures:{handling:expect.stringContaining('total staff minutes divided by measured cases'),
        reopening:expect.stringContaining('reopened cases divided by measured cases'),
        coverage:expect.stringContaining('manual work and failures')}})
    expect(fixed.goalSnapshot).toMatchObject({objective:'Speed up review',revision:2,target:15})
    expect(()=>pin()).toThrow()
    expect(db.performancePlans(company.id,p.id,'2001-01-01')).toEqual([])
    db.close()
    db=new BlueprintStore(path,seeds)
    expect(db.performancePlans(company.id,p.id,req.cutoff)).toEqual([fixed])
    expect(view().reports).toEqual(saved.reports)
    try{
      vi.setSystemTime(new Date('2090-01-10T12:00:00Z'))
      record({...base,owner:'Acquisition AP',fingerprint:view().fingerprint,previous:5,start:'2090-01-01',end:'2090-01-10'})
      const follow={previous:6,selection:{cutoff:'2090-01-10',compare:'2025-01-20',date:'2090-01-03',before:4,after:5},
        plan:{id:fixed.id,adopted:'2090-01-01'},baseline:forecast.baseline,revisit:'2090-02-01'}
      for(const patch of [{plan:undefined},{plan:{...follow.plan,id:randomUUID()}},
        {plan:{...follow.plan,adopted:'2090-01-02'}},{plan:{...follow.plan,adopted:req.cutoff}},
        {baseline:{...forecast.baseline,days:1}}])expect(()=>submit({...follow,...patch})).toThrow()
      expect(()=>submit({...follow,rolloutEvidence:{began:'2089-12-01',adopted:'2090-01-01',source:'Other'}})).toThrow()
      const firstReview=submit(follow)[0]
      expect(firstReview.performancePlan).toEqual(fixed)
      const updated=db.saveOwnership({...structure,effective:'2090-01-10',edges:[{...structure.edges[0],basisPoints:9000}]})
      const calendar=rollouts(updated.version)
      expect(calendar).toMatchObject([{status:'Reported',reading:{date:'2090-01-03',adopted:'2090-01-01',shift:0}}])
      expect(Object.keys(calendar![0]).sort()).toEqual(['baseline','due','evidence','planned','reading','site','status'])
      expect(waiting![0].evidence).toMatchObject({days:2,ceilingPercent:3,before:{cases:1000,minutes:20000,reopened:20}})
      expect(calendar![0].evidence).toEqual(waiting![0].evidence)
      expect(calendar![0].reading?.evidence).toMatchObject({decision:'Tune',after:{cases:1000,minutes:14000,reopened:50}})
      expect(JSON.stringify(calendar)).not.toMatch(/Register|Review reopening|All cases including/)
      expect(rollouts(structure.version)).toEqual(waiting)
      const peers=db.operatingPeers(company.id,{process:p.id,review:firstReview.previous,recorded:firstReview.recorded,cutoff:follow.selection.cutoff})
      expect(peers.selected.timing).toMatchObject({adopted:'2090-01-01',afterEnd:2})
      expect(()=>submit({...follow,previous:7,plan:{...follow.plan,adopted:'2089-12-31'}})).toThrow()
      expect(submit({...follow,previous:7,selection:{...follow.selection,date:'2090-01-05'}})[0].performancePlan).toEqual(fixed)
      const past={...follow,plan:undefined,baseline:impact.baseline,previous:8,
        selection:{...follow.selection,compare:'2025-01-21',date:'2090-01-06'},
        rolloutEvidence:{began:'2089-12-01',adopted:'2090-01-04',source:'Site record'}}
      for(const change of [{adopted:'2090-01-06'},{began:'2025-01-21'},{began:'2090-01-05'},{source:''}])
        expect(()=>submit({...past,rolloutEvidence:{...past.rolloutEvidence,...change}})).toThrow()
      expect(submit(past)[0].rolloutEvidence).toEqual(past.rolloutEvidence)
      for(const evidence of [undefined,{...past.rolloutEvidence,source:'Other'}])
        expect(()=>submit({...past,previous:9,rolloutEvidence:evidence})).toThrow()

      // Each owner decision is a new review. Even proposing a reversal starts from today's design.
      const untouched=view()
      for(const [i,choice] of ['Keep','Tune','Investigate','Expand','Propose reversal'].entries()){
        const [row]=submit({...past,decision:choice,previous:9+i})
        expect(row).toMatchObject({decision:choice,revisit:past.revisit,baseline:impact.baseline,
          afterReport:{owner:'Acquisition AP'}})
        expect(view().plans).toEqual(untouched.plans)
        const source={company:company.id,process:p.id,previous:row.previous,recorded:row.recorded}
        const propose=()=>create({fingerprint:view().fingerprint,impact:source})
        if(choice==='Keep')expect(propose).toThrow()
        else {
          const plan=propose().plans.find(item=>item.impact?.previous===row.previous)!
          expect(plan).toMatchObject({impact:source,edits:[],baseline:{processes:[
            {source:p.id,version:current.version,revision:currentDesign.version},
          ]}})
          expect(plan.schedule).toBeUndefined()
          db.changeCompanyPlan(company.id,{action:'discard',id:plan.id,version:plan.version})
        }
        expect(view().reports).toEqual(untouched.reports)
        expect(db.performancePlans(company.id,p.id,past.selection.cutoff)).toEqual([fixed])
      }
      db.close()
      db=new BlueprintStore(path,seeds)
      const retained=db.operatingImpacts(company.id,p.id,past.selection.cutoff).slice(0,5)
      expect(retained.map(r=>r.decision)).toEqual(['Propose reversal','Expand','Investigate','Tune','Keep'])
      expect(retained.every(r=>r.revisit===past.revisit)).toBe(true)
      expect(rollouts(structure.version)).toEqual(waiting)
      expect(rollouts(updated.version)).toEqual(calendar)
      db.close()
      const sql=new DatabaseSync(join(path,'blueprints.sqlite'))
      try{
        sql.prepare('DELETE FROM ownership_rollouts WHERE version=?').run(structure.version)
        sql.prepare("UPDATE ownership_rollouts SET record='[]' WHERE version=?").run(updated.version)
      }finally{sql.close();db=new BlueprintStore(path,seeds)}
      expect(rollouts(structure.version)).toBeUndefined()
      expect(rollouts(updated.version)).toBeUndefined()
    }finally{vi.useRealTimers()}
    expect(view().reports.slice(0,5)).toEqual(saved.reports)
    expect(db.getProcess(p.id)).toEqual(current)
    expect(db.getBlueprint(p.blueprintId)).toEqual(currentDesign)
    expect(db.companyChanges(other.id).plans).toEqual([])
    expect(db.goalSnapshot(company.id,2).readings.map(r=>r.number)).toEqual([8,7])
    record({...base,owner:'Acquisition AP',fingerprint:view().fingerprint,previous:6,start:'2025-01-08',end:'2025-01-08'})
    expect(db.goalSnapshot(company.id,1).readings).toMatchObject([
      {comparison:null,warning:expect.stringContaining('coverage')},
      {comparison:null,warning:expect.stringContaining('coverage')},
    ])
  } finally {
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
})
