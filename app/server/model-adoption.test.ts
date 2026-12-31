import {it,expect,vi} from 'vitest'
import {randomUUID,generateKeyPairSync,sign} from 'node:crypto'
import {companyAgentTrace} from './company-agent-trace.js'
import * as policy from './reviewer-key.js'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {BlueprintStore} from './store.js'
import {readExample} from '../src/domain/company-example.js'
import {scopeFor,type Selection} from '../src/domain/model-adoption.js'

const content=readFileSync('../samples/company-models/summit-pumps.blueprint.json','utf8')
const input:Selection={content,target:{name:'East'},owner:'Purchasing',reviewer:'Controller',root:'summit',connector:false}
async function fixture(run:(s:BlueprintStore)=>Promise<void>){
  const dir=mkdtempSync(join(tmpdir(),'model-adopt-'))
  const store=new BlueprintStore(dir,[])
  try{await run(store)}finally{store.close();rmSync(dir,{recursive:true,force:true})}
}
const prepare=async(s:BlueprintStore,selection:Selection)=>({selection,token:(await s.previewModel(selection)).token,confirmed:true})

it('traces an adopted agent to the exact company goal and separates claims from independent evidence',()=>fixture(async s=>{
  const east=await s.adoptModel(await prepare(s,input))
  const west=await s.adoptModel(await prepare(s,{...input,target:{name:'West'}}))
  const company=east.company,process=east.process!
  const p=s.getProcess(process)!,b=s.getBlueprint(p.blueprintId)!
  const key={company,companyVersion:1,process,processVersion:p.version,blueprint:b.id,
    blueprintVersion:b.version,code:'AG-104',copy:east.id}
  const trace=(values:object={})=>companyAgentTrace(s,{...key,...values})
  const bare=await trace()
  expect(bare).toMatchObject({status:'unavailable',observed:null,ownerClaims:null,change:null,
    local:{owner:'Purchasing',reviewer:'Controller',objectives:[],workflows:[]}})
  expect(bare.local.task).toBe(b.nodes.find(n=>n.kind==='agent')!.id)
  for(const patch of [{company:west.company},{copy:west.id},{process:west.process},{companyVersion:2},
    {blueprintVersion:b.version+1},{processVersion:p.version+1},{code:'HU-104'}])await expect(trace(patch)).rejects.toThrow()

  const capability=randomUUID(),result=randomUUID()
  const model=s.saveCompanyModel({companyId:company,companyVersion:1,version:0,strategy:'Supplier service',
    capabilities:[{id:capability,name:'Payables',processes:[{processId:process,processVersion:p.version,
      blueprintId:b.id,blueprintVersion:b.version}]}],
    objectives:[{id:randomUUID(),name:'Faster reviews',owner:'Controller',results:[
      {id:result,metric:'Minutes per review',period:'January',baseline:20,target:15,capabilities:[capability]}]}]})
  expect((await trace()).local.objectives).toMatchObject([{company,revision:1,objective:'Faster reviews',result}])
  const report={fingerprint:s.companyChanges(company).fingerprint,process,owner:p.ownerRole,target:'East',
    control:'Two reviewers',confirmed:true,reference:'Local register',start:'2025-01-01',end:'2025-01-31'}
  s.confirmManualWork(company,{...report,previous:0})
  const totals={source:'Register',eligible:2,cases:2,minutes:40,reopened:0}
  const cutoff=new Date().toISOString().slice(0,10)
  const [row]=s.saveOperatingImpact(company,{process,previous:0,
    selection:{date:'2025-01-15',compare:'2025-01-05',before:0,after:0,cutoff},
    baseline:{population:'All cases',days:3,minimumCases:2,ceilingPercent:3,targetMinutes:15,minimumMinutes:1,
      before:totals,goal:{company,revision:1,result,measure:'minutes'}},
    after:{...totals,minutes:28},scopeConfirmed:true,comparable:true,decision:'Tune',
    reason:'Check results',revisit:'2099-01-01',confirmed:true})
  const review={process,review:row.previous,recorded:row.recorded,cutoff}
  const claims=await trace({review})
  expect(claims).toMatchObject({status:'unavailable',change:null,observed:null,ownerClaims:{
    baseline:{start:'2025-01-03',end:'2025-01-05',reading:{cases:2,eligible:2}},
    followUp:{start:'2025-01-13',end:'2025-01-15'},comparison:{result:{delta:-6}}}})
  await expect(trace({review:{...review,process:west.process}})).rejects.toThrow()
  const prepared=await s.checkOperatingReceipt(company,review)
  if(!('scope' in prepared))throw Error('Expected receipt scope')
  const {scope}=prepared
  const {privateKey,publicKey}=generateKeyPairSync('ed25519')
  const authority=vi.spyOn(policy,'operatingReviewerKey').mockResolvedValue(publicKey.export({type:'spki',format:'der'}).toString('base64'))
  try{
    const period=(source:string,day:string,staffSeconds:number)=>({complete:true,source,
      cases:[1,2].map(i=>({id:source+i,day,staffSeconds,reopened:false,steps:[0],execution:null}))})
    const signed=(seconds:number,step=0)=>{
      const after=period('B',scope.after.end,seconds)
      after.cases[0].steps=[step,step]
      const message=JSON.stringify({purpose:'composer.operating-results.v1',issuedAt:new Date().toISOString(),scope,
        before:period('A',scope.before.end,1200),after})
      return {...review,receipt:{message,signature:sign(null,Buffer.from(message),privateKey).toString('base64')}}
    }
    const matched=await trace({review:signed(840)})
    expect(matched).toMatchObject({status:'matched',observed:{after:{count:2,linked:0}},
      change:{unit:'staff minutes per case',baseline:20,followUp:14,delta:-6}})
    expect(matched.limits).toContain('No agent attribution')
    expect(matched.agentStepVisits).toBe(0)
    const index=scope.after.steps.indexOf(bare.local.task)
    expect(index).toBeGreaterThan(0)
    const visited=await trace({review:signed(840,index)})
    expect(visited.agentStepVisits).toBe(2)
    expect(visited.observed?.after?.linked).toBe(0)
    expect(matched.local.approvals[0].local).toBe(b.nodes.find(n=>n.kind==='approval')!.id)
    expect(await trace({review:signed(841)})).toMatchObject({status:'disputed',change:null})
    authority.mockResolvedValueOnce(undefined)
    expect(await trace({review:signed(840)})).toMatchObject({status:'unconfigured',change:null})
    s.saveCompanyModel({...model,strategy:'New priorities'})
    const later=await trace({review})
    expect(later.local.objectives[0].revision).toBe(2)
    expect(later.ownerClaims?.goalAtReview?.revision).toBe(1)
    s.confirmManualWork(company,{...report,previous:1,start:'2025-01-14',end:'2025-01-14'})
    await expect(trace({review:signed(840)})).rejects.toThrow()
  }finally{authority.mockRestore()}
}))

it('keeps current responsibilities and user-linked workflows separate from original approval and publication',()=>fixture(async s=>{
  const copy=await s.adoptModel(await prepare(s,input))
  const company=copy.company,process=copy.process!
  const p=s.getProcess(process)!,b=s.getBlueprint(p.blueprintId)!
  const key={company,companyVersion:1,process,processVersion:p.version,blueprint:b.id,blueprintVersion:b.version,
    code:'AG-104',copy:copy.id}
  const revised=s.adoptProcess({companyId:company,companyVersion:1,processId:process,
    processVersion:p.version,blueprintVersion:b.version,owner:'Regional AP',reviewer:'Regional controller',
    metric:p.outcome.metric,goal:p.outcome.description,direction:p.outcome.direction,today:'',changes:'New reviewer'})
  await expect(companyAgentTrace(s,key)).rejects.toThrow()
  const linked=s.saveProcess({...revised,workflows:[{
    name:'Local invoice review',lifecycle:'published',verification:'user-linked',blueprintVersion:b.version,
    url:'https://copilotstudio.microsoft.com/environments/'+randomUUID()+'/flows/'+randomUUID(),
    linkedAt:new Date().toISOString(),
  }]})
  const report=await companyAgentTrace(s,{...key,processVersion:linked.version})
  expect(report.local).toMatchObject({owner:'Regional AP',reviewer:'Regional controller',
    workflows:[{stage:'published',verification:'user-linked',verifiedPublication:false}]})
  expect(report.design.designs[0].approvals[0].reviewers[0].name).toBe('AP owner')
  expect(report.agentStepVisits).toBeNull()
  expect(report.observed).toBeNull()
}))

it('keeps area boundaries and includes review controls and dependencies',async()=>{
  const example=await readExample(content)
  const keys=(id:string,withAccess=false)=>scopeFor(example,id,withAccess).items.map(o=>o.id)
  expect(keys('summit',true)).toHaveLength(29)
  expect(keys('finance')).toEqual(expect.arrayContaining(['resolve','dock-supervisor','hold','ap-owner','effort','records','evidence']))
  expect(keys('operations')).not.toContain('resolve')
  expect(keys('discrepancy-analyst')).toEqual(expect.arrayContaining(['evidence','matching','records']))
  expect(keys('discrepancy-analyst')).not.toContain('resolve')
  expect(keys('resolve')).not.toContain('finance-access')
  expect(keys('resolve',true)).toContain('finance-access')
  expect(()=>keys('operations',true)).toThrow()
})

it('requires confirmation, detects stale targets and saves nothing on rejected requests',()=>fixture(async s=>{
  const first=await prepare(s,input)
  expect(s.directory().companies).toEqual([])
  await expect(s.adoptModel({...first,confirmed:false})).rejects.toThrow()
  await expect(s.adoptModel({...first,selection:{...input,connector:true}})).rejects.toThrow()
  await expect(s.previewModel({...input,reviewer:input.owner})).rejects.toThrow()
  await expect(s.previewModel({...input,content:content.replace('Summit Pumps','Other')})).rejects.toThrow()
  const c=s.saveCompany({name:'East',entity:'',version:1})
  await expect(s.adoptModel(first)).rejects.toThrow()
  const stale=await prepare(s,{...input,target:{id:c.id,version:1}})
  s.saveCompany({...c,name:'East 2'})
  await expect(s.adoptModel(stale)).rejects.toThrow()
  expect(s.listProcesses()).toEqual([])
  expect(s.modelCopies()).toEqual([])
}))

it('creates independent company drafts and retains the original without local information',()=>fixture(async s=>{
  const east=await s.adoptModel(await prepare(s,input))
  const west=await s.adoptModel(await prepare(s,{...input,target:{name:'West'},connector:true}))
  expect(west.company).not.toBe(east.company)
  expect(west.process).not.toBe(east.process)
  expect(west.bindings).toHaveLength(29)
  expect(east.bindings).toHaveLength(28)
  for(const copy of [east,west]){
    const local=s.getProcess(copy.process!)!
    expect(local.workflows).toEqual([])
    expect(s.getBlueprint(local.blueprintId)!.reviewStatus).toBe('draft')
    expect(s.blueprintOrigins()[local.blueprintId].restricted).toBe(true)
    expect(copy.bindings.find(b=>b.object==='review')!.local).toBe(local.blueprintId)
    expect((await s.originalExample(copy.id)).content).toBe(content)
  }
  expect(s.directory().adoptions).toHaveLength(2)
}))

it('rolls back company, shared source and local process on a late save failure',()=>fixture(async s=>{
  const db=s['database']
  {
    db.exec("CREATE TRIGGER reject_copy BEFORE INSERT ON model_copies BEGIN SELECT RAISE(ABORT,'Test failure'); END")
    const request=await prepare(s,input)
    await expect(s.adoptModel(request)).rejects.toThrow('Test failure')
    expect(s.listProcesses()).toEqual([])
    expect(s.listBlueprints()).toEqual([])
    expect(s.directory()).toEqual({companies:[],adoptions:[]})
    db.exec('DROP TRIGGER reject_copy')
    await s.adoptModel(request)
    expect(s.modelCopies()).toHaveLength(1)
  }
}))

it('preserves local changes and shared mappings across restart and refuses stale plans',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'model-reopen-'))
  let store=new BlueprintStore(dir,[])
  try{
    const receipt=await store.adoptModel(await prepare(store,{...input,root:'resolve'}))
    const target={id:receipt.company,version:1}
    const extra={...input,target,root:'matching',connector:true}
    expect((await store.previewModel(extra)).blocked).toEqual([])
    const old=await prepare(store,extra)
    const draft=store.getProcess(receipt.process!)!
    const edited=store.saveProcess({...draft,name:'Local purchasing review'})
    store.close()
    store=new BlueprintStore(dir,[])
    await expect(store.adoptModel(old)).rejects.toThrow()
    const same=await prepare(store,{...input,target})
    await expect(store.adoptModel(same)).rejects.toThrow()
    expect(store.getProcess(draft.id)).toEqual(edited)
    expect((await store.originalExample(receipt.id)).content).toEqual(content)
    expect(store.modelCopies()[0]).toEqual(receipt)
  }finally{store.close();rmSync(dir,{recursive:true,force:true})}
})

it('maps a shared skill once and blocks repeat adoption after a competing change',()=>fixture(async s=>{
  const c=s.saveCompany({name:'South',version:1,entity:''})
  const selection={...input,target:{id:c.id,version:1},root:'resolve'}
  const early=await prepare(s,selection)
  const skill=await s.adoptModel(await prepare(s,{...selection,root:'matching'}))
  expect(s.listProcesses()).toEqual([])
  await expect(s.adoptModel(early)).rejects.toThrow()
  const later=await prepare(s,selection)
  const copy=await s.adoptModel(later)
  expect(copy.bindings.find(b=>b.object==='matching')).toEqual(skill.bindings.find(b=>b.object==='matching'))
  await expect(s.adoptModel(later)).rejects.toThrow()
  expect((await s.previewModel(selection)).blocked.length).toBeGreaterThan(0)
  expect(s.directory().adoptions).toHaveLength(1)
}))
