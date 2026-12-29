import {readFileSync} from 'node:fs'
import {expect,it} from 'vitest'
import {canonicalJson} from './process-packs.js'
import {traceOperatingStep,checkSuccessor,draftModel,findInstanceObject,modelInputs,openManifest,readInstance,resolveObject,type CompanyManifest} from './company-manifest.js'

const read=(name:string)=>readFileSync('../samples/company-models/'+name+'.json','utf8')
const text=read('summit-pumps')
const pack=read('invoice-collection-r2')
const contents=modelInputs(pack)
const manifest=()=>JSON.parse(text) as CompanyManifest
const parse=(m:unknown)=>openManifest(JSON.stringify(m),contents)
const load=()=>openManifest(text,contents)

it('checks the library digest, process pack, company adapter and both revisions independently',async()=>{
  const model=await load()
  expect(model.digest).toBe('sha256:f78bf1bc9c17787d215162d881a134c7e85e7eda0ee98c89d5598dd0023fd7a9')
  const company={format:'composer.company-template/v1',name:'Example',designs:[{required:true,pack:contents[0]}]}
  const reopened=await openManifest(model.encoded,modelInputs(JSON.stringify(company)))
  expect(reopened).toEqual(model)
  expect(model.sources[0].credits[0].author).toBe('Sean Galliher')
  const earlier=modelInputs(readFileSync('../samples/collections/vendor-invoice-exceptions.blueprint.json','utf8'))
  expect(earlier[0].revision).toBe(contents[0].revision)
  await expect(openManifest(text,earlier)).rejects.toThrow()
  const restricted=structuredClone(contents)
  restricted[0].sources[0].rights.redistribute=false
  await expect(openManifest(text,restricted)).rejects.toThrow()
  const wrong=manifest()
  wrong.collections[0].collectionRevision=1
  await expect(parse(wrong)).rejects.toThrow()
})

it('keeps local identities independent through copies, renames, shared use and history',async()=>{
  const source=await load(),workspace=crypto.randomUUID()
  const draft=()=>draftModel(source,workspace,crypto.randomUUID(),'Same name','Local owner')
  const [a,b]=await Promise.all([draft(),draft()])
  const copies=[a,b].map(d=>readInstance(source,canonicalJson(d.local)))
  expect(copies[0].origin).toEqual(copies[1].origin)
  expect(copies[0].company).not.toBe(copies[1].company)
  const process=a.drafts[0].pack.processes[0].process
  expect(process.workflows).toEqual([])
  expect(copies[0].bindings.find(o=>o.object==='resolve')?.local).toBe(process.id)
  expect(copies[0].bindings.find(o=>o.object==='invoice-explain')?.local)
    .toBe(a.drafts[0].pack.blueprints[0].nodes.find(n=>n.kind==='agent')?.id)
  const report={company:a.local.company,process:process.id,version:process.version,
    blueprint:process.blueprintId,revision:a.drafts[0].pack.blueprints[0].version}
  const step=a.drafts[0].pack.blueprints[0].nodes.find(n=>n.kind==='agent')!.id
  expect(traceOperatingStep(source,copies[0],workspace,report,step)).toMatchObject({
    object:'invoice-explain',assets:['discrepancy-analyst'],revision:1,digest:source.digest})
  for(const patch of [{company:b.local.company},{version:9},{revision:9},{process:'other'},{blueprint:'other'}])
    expect(traceOperatingStep(source,copies[0],workspace,{...report,...patch},step)).toBeUndefined()
  expect(traceOperatingStep(source,copies[0],crypto.randomUUID(),report,step)).toBeUndefined()
  const agent='discrepancy-analyst'
  expect(source.model.relations.filter(r=>r.type==='uses' && r.to===agent)).toHaveLength(2)
  const next=structuredClone(copies[0])
  next.revision++
  next.bindings.find(b=>b.object===agent)!.name='Exception specialist'
  const all=[...copies,readInstance(source,canonicalJson(next))]
  const lookup=(company:string,revision:number)=>findInstanceObject(all,{workspace,company,revision,object:agent})
  const before=lookup(next.company,1),now=lookup(next.company,2)
  expect(before.binding?.name).toBe('Discrepancy analyst')
  expect(now.binding?.name).toBe('Exception specialist')
  expect(now.binding?.local).toBe(before.binding?.local)
  expect(lookup(copies[1].company,1).binding?.local).not.toBe(before.binding?.local)
  expect(lookup(copies[1].company,2).status).toBe('missing')
  expect(()=>readInstance(source,canonicalJson({...next,environmentId:'private'}))).toThrow()
  await expect(parse(next)).rejects.toThrow()
})

it('resolves exact public identities and never silently redirects an older link',async()=>{
  const first=await load()
  const changed=manifest()
  changed.revision++
  changed.objects.find(o=>o.id==='finance')!.name='Financial services'
  const second=await parse(changed)
  checkSuccessor(first,second)
  const find=(revision:number,key:string)=>resolveObject([first,second],'summit-pumps',revision,key)
  expect(find(1,'CO-101').object?.name).toBe('Summit Pumps')
  expect(find(1,'FL-102').object?.name).toBe('Finance')
  expect(find(2,'FL-102').object?.name).toBe('Financial services')
  expect(find(2,'AG-104').object?.name).toBe('Discrepancy analyst')
  expect(find(3,'AG-104').status).toBe('missing')
  expect(resolveObject([first,first],'summit-pumps',1,'AG-104').status).toBe('ambiguous')
  changed.routes.find(r=>r.code==='FL-103')!.object=null
  changed.objects=changed.objects.filter(o=>o.id!=='leadership')
  changed.objects.find(o=>o.id==='effort')!.parent='summit'
  const retired=await parse(changed)
  checkSuccessor(first,retired)
  expect(resolveObject([retired],'summit-pumps',2,'FL-103').status).toBe('retired')
  changed.routes.find(r=>r.code==='FL-103')!.object='operations'
  expect(()=>checkSuccessor(first,second)).not.toThrow()
  const replaced=await parse(changed)
  expect(()=>checkSuccessor(first,replaced)).toThrow()
})

it('refuses private state, broken links, ambiguous IDs and invented authority',async()=>{
  const m=manifest(),r=m.relations
  for(const patch of [
    {format:'composer.model/v2'},{workspace:crypto.randomUUID()},{evidence:{...m.evidence,kind:'observed'}},
    {objects:m.objects.map(o=>o.id==='payables'?{...o,parent:'operations'}:o)},
    {objects:[...m.objects,m.objects[0]]},{objects:m.objects.filter(o=>o.id!=='finance')},
    {routes:[...m.routes,m.routes[0]]},{routes:m.routes.map(x=>x.code==='AG-104'?{...x,object:'summit'}:x)},
    {relations:[...r,{type:'uses',from:'resolve',to:'absent'}]},
    {relations:[...r,{type:'requires',from:'matching',to:'discrepancy-analyst'}]},
    {relations:r.filter(x=>x.type!=='approves')},{relations:r.filter(x=>x.type!=='requires')},
    {relations:r.map(x=>x.type==='approves'?{...x,from:'discrepancy-analyst'}:x)},
    {objects:m.objects.map(o=>({...o,connectionId:'private'}))},
  ])await expect(parse({...m,...patch})).rejects.toThrow()
})

it('keeps two area-specific process copies linked to one shared analyst through a portable round trip',async()=>{
  const model=manifest()
  model.source='two-area-review'
  const pin=model.collections[0]
  const remap=new Map([pin.slots.process,pin.slots.workflow,...pin.steps.map(s=>s.object)]
    .map(key=>[key,'second-'+key]))
  const next=(id:string)=>remap.get(id)??id
  model.objects.push(...model.objects.filter(o=>remap.has(o.id)).map(o=>({
    ...o,id:next(o.id),parent:o.kind==='step'?next(o.parent!):'receiving',
  })))
  model.relations.push(...model.relations.filter(r=>remap.has(r.from)||remap.has(r.to))
    .map(r=>({...r,from:next(r.from),to:next(r.to)})))
  model.collections.push({...pin,slots:{...pin.slots,process:next(pin.slots.process),workflow:next(pin.slots.workflow)},
    steps:pin.steps.map(s=>({...s,object:next(s.object)}))})
  const source=await parse(model)
  const local=await draftModel(source,crypto.randomUUID(),crypto.randomUUID(),'Private branch','Local owner')
  const reopened=await openManifest(source.encoded,modelInputs(pack))
  const copy=await draftModel(reopened,crypto.randomUUID(),crypto.randomUUID(),'Another branch','Reviewer')
  expect(reopened.model).toEqual(model)
  expect(copy.local.origin).toEqual(local.local.origin)
  expect(copy.drafts).toHaveLength(2)
  expect(new Set(copy.drafts.map(d=>d.pack.processes[0].process.id)).size).toBe(2)
  expect(reopened.model.relations.filter(r=>r.type==='requires'&&r.to===pin.slots.agent)
    .map(r=>r.from)).toEqual(['review','second-review'])
  for(const branch of [local,copy]){
    expect(branch.local.bindings.filter(b=>b.object===pin.slots.agent)).toHaveLength(1)
    expect(source.encoded).not.toContain(branch.local.company)
    for(const b of branch.local.bindings)expect(source.encoded).not.toContain(b.local)
  }
})
