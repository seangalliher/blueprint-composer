import {it,expect} from 'vitest'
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
