import { reconcileSelection, localChanges, type LocalReview, maxFileSize, readSelection, saveSelection } from './deployment-selection'
import { expect, it } from 'vitest'
import { sampleOrganization } from './portfolio'
import type { StudioDraftJob } from '../domain/studio-draft'
import { attemptReview, deploymentScope, inspectDesign, revisionKey, type Design } from './deployment-review'
import type { StudioConnectionStatus } from './studio-mcp-client'

const sample = sampleOrganization()
const invoice = sample.processes.find(p=>p.blueprintId==='invoice-exception-triage')!
const blueprint = sample.blueprints.find(b=>b.id===invoice.blueprintId)!
const design:Design = {process:invoice, blueprint, companyId:'west',companyVersion:1, company:'West'}
it('rechecks the exact company, blueprint, owner, links and dependencies before validation',()=>{
  const local={...design,entity:'WST'}
  const adoption={companyId:'west',processId:invoice.id,blueprintId:blueprint.id,sourceId:'base',sourceVersion:1,
    baseId:'base',baseVersion:1,reviewer:'Finance',today:'',changes:''}
  const snapshot:LocalReview={records:[invoice],boot:{blueprints:[blueprint]},
    directory:{adoptions:[adoption],companies:[{id:'west',name:'West',entity:'WST',version:1}]}}
  const review=()=>localChanges(local,snapshot)
  expect(review()).toEqual({removed:false,changes:[]})
  snapshot.records=[{...invoice,workflows:invoice.workflows.map(({url,...rest})=>({...rest,url}))}]
  expect(review()).toEqual({removed:false,changes:[]})
  snapshot.directory.companies[0].entity='NEW'
  snapshot.records=[{...invoice,ownerRole:'Replacement',workflows:[]}]
  snapshot.boot={blueprints:[{...blueprint,name:'Updated'}],origins:{[blueprint.id]:{hash:'changed',credits:[],restricted:false}}}
  expect(review().changes).toEqual(['Company profile or legal entity','Process details or revision','Blueprint',
    'Workflow links','Library source or dependencies'])
  snapshot.directory.adoptions=[]
  expect(review().removed).toBe(true)
  snapshot.directory.adoptions=[{...adoption,companyId:'north'}]
  expect(review().removed).toBe(true)
  snapshot.directory.adoptions=[adoption,adoption]
  expect(review().removed).toBe(true)
  snapshot.directory.adoptions=[adoption]
  snapshot.records=[invoice,invoice]
  expect(review().removed).toBe(true)
  snapshot.records=[invoice]
  snapshot.boot.blueprints=[]
  expect(review().removed).toBe(true)
})
it('reviews every selected design together without accepting older changes or transferring company ownership',()=>{
  const designs=['retained','moved','changed','pending'].map(id=>({
    ...design,companyId:'shared',company:'Unassigned',companyVersion:undefined,process:{...invoice,id},
  }))
  const choices=designs.map(d=>({id:d.process.id,name:d.process.id,pin:revisionKey(d)}))
  const pending={...choices[3],pin:'changed',changes:['Blueprint']}
  const snapshot:LocalReview={records:designs.map(d=>d.process),boot:{blueprints:[blueprint]},directory:{
    companies:[],adoptions:[{companyId:'north',processId:'moved',blueprintId:blueprint.id,sourceId:'base',sourceVersion:1,
      baseId:'base',baseVersion:1,reviewer:'Manager',today:'',changes:''}]}}
  snapshot.records[2]={...snapshot.records[2],ownerRole:'New owner'}
  snapshot.records[3]={...snapshot.records[3],workflows:[]}
  const result=reconcileSelection([...choices.slice(0,3),pending],designs,snapshot)
  expect(result.removed).toEqual([{name:'moved',reason:'Company assignment changed'}])
  expect(result.revised).toEqual(['changed','pending'])
  expect(result.choices).toEqual([choices[0],{...choices[2],pin:'outdated',changes:['Process details or revision']},
    {...pending,pin:'outdated',changes:['Blueprint','Workflow links']}])
  const current=designs.map((d,i)=>({...d,process:snapshot.records[i]}))
  expect(reconcileSelection(result.choices,current,snapshot)).toEqual({choices:result.choices,removed:[],revised:[]})
})
const pin = revisionKey(design)
const env = {id:'00000000-0000-4000-8000-000000000000',name:'West',type:'Sandbox'}
it('distinguishes process-wide interruptions from a missing link in one destination',()=>{
  const workflowUrl='https://copilotstudio.microsoft.com/environments/'+env.id+'/flows/11111111-1111-4111-8111-111111111111'
  const now='2026-01-01T00:00:00Z'
  const job:StudioDraftJob={id:'example',processId:invoice.id,processVersion:1,blueprintId:blueprint.id,blueprintVersion:1,
    createdAt:now,updatedAt:now,status:'succeeded',stage:'Done',sourceNodeIds:[],unconfiguredNodeIds:[],workflowUrl}
  const empty={...invoice,workflows:[]}
  const complete = {processId:invoice.id,page:{limit:50,offset:0,total:1,hasMore:false}}
  expect(attemptReview(empty,{jobs:[]})).toBe('incomplete')
  expect(attemptReview(empty,{...complete,processId:'other',jobs:[job]})).toBe('incomplete')
  expect(attemptReview(empty,{...complete,jobs:[]})).toBe('incomplete')
  expect(attemptReview(empty,{...complete,jobs:[job,job],page:{...complete.page,total:2}})).toBe('incomplete')
  expect(attemptReview(empty,{...complete,jobs:[],page:{...complete.page,total:0}})).toBe('clear')
  const other='22222222-2222-4222-8222-222222222222'
  expect(attemptReview(empty,{...complete,jobs:[job]},env.id)).toBe('detached')
  expect(attemptReview(empty,{...complete,jobs:[job]},other)).toBe('clear')
  expect(attemptReview(empty,{...complete,jobs:[job]})).toBe('detached')
  expect(attemptReview(empty,{...complete,jobs:[{...job,workflowUrl:undefined}]},other)).toBe('detached')
  const link={url:workflowUrl,verification:'service-verified' as const,lifecycle:'draft' as const,
    name:'Recorded draft',blueprintVersion:1,linkedAt:now}
  expect(attemptReview({...empty,workflows:[link]},{...complete,jobs:[job]},env.id)).toBe('clear')
  expect(attemptReview({...empty,workflows:[{...link,url:workflowUrl.replace(env.id,other)}]},{...complete,jobs:[job]},env.id)).toBe('detached')
  expect(attemptReview(empty,{...complete,jobs:[{...job,status:'running'}]},other)).toBe('active')
  expect(attemptReview(empty,{...complete,jobs:[{...job,status:'failed'}]},other)).toBe('uncertain')
  expect(attemptReview(empty,{...complete,jobs:[{...job,status:'failed',workflowUrl:undefined,
    reconciliation:{outcome:'no-draft-found',note:'Checked',reconciledAt:now}}]},other)).toBe('clear')
  expect(attemptReview(empty,{...complete,jobs:[],page:{...complete.page,hasMore:true}},other)).toBe('incomplete')
  expect(attemptReview(empty,{...complete,jobs:Array.from({length:1001},(_,i)=>({...job,id:String(i)})),page:{...complete.page,total:1001}},other)).toBe('incomplete')
})

const status:StudioConnectionStatus = {
  transport:'mcp',bridgeVersion:'test',ring:'test',signedIn:true,signingIn:false,ready:true,
  account:'owner@example.org',signInKey:'key',onlineToolCount:10,environmentAllowed:true,
  environment:env,contractVerified:true,checkedAt:'2026-01-01T00:00:00Z',
}

it('retains links but blocks a proposed automatic start before connecting',()=>{
  const scheduled={...blueprint,nodes:blueprint.nodes.map(n=>n.kind==='trigger'
    ? {...n,startPlan:{kind:'schedule' as const,caseKey:'Invoice',frequency:'Hourly',zone:'UTC',checkpoint:'Last read'}}:n)}
  const proposed={...design,blueprint:scheduled}
  expect(inspectDesign(proposed,pin).blocked).toContain('manual rehearsal')
  const connected=inspectDesign(proposed,pin,env.id)
  expect(connected.blocked).toContain('manual rehearsal')
  expect(connected.receipts).toHaveLength(1)
  expect(inspectDesign(proposed,'old').blocked).toContain('selection changed')
  expect(inspectDesign(design,pin).blocked).toBeUndefined()
})

it('separates target links from blueprint versions and other environments',()=>{
  const match = inspectDesign(design,pin,env.id)
  expect(match.receipts).toHaveLength(1)
  expect(match.blocked).toContain('existing workflow')
  expect(inspectDesign(design,pin).receipts).toEqual([])
  const next = inspectDesign(design,pin,'another')
  expect(next.receipts).toEqual([])
  expect(next.blocked).toBeUndefined()
  expect(next.agents).toHaveLength(1)
  expect(next.controls.some(n=>n.kind==='approval')).toBe(true)
})

it('invalidates changes of scope even with identical display names',()=>{
  const current = deploymentScope(status,env.id,true)
  expect(current).toBeTruthy()
  for (const change of [{account:'other@example.org'},{signInKey:'another'},{contractCapturedAt:'new'}])
    expect(deploymentScope({...status,...change},env.id,true)).not.toBe(current)
  for (const environment of [{...env,typeConflict:true as const},{...env,type:'Production'},{...env,isDefault:true},{...env,canAuthor:false}])
    expect(deploymentScope({...status,environment},env.id,true)).toBeUndefined()
  expect(deploymentScope(status,'another',true)).toBeUndefined()
  expect(deploymentScope(status,env.id,false)).toBeUndefined()
  expect(deploymentScope(null,env.id,true)).toBeUndefined()
})

it('requires re-selection for source or company drift and blocks unsupported designs',()=>{
  for (const change of [{companyId:'elsewhere'}, {companyVersion:2}, {process:{...invoice,version:invoice.version+1}},
    {blueprint:{...blueprint,version:blueprint.version+1}}])
    expect(inspectDesign({...design,...change},pin).blocked).toContain('selection changed')
  expect(inspectDesign({...design,blueprint:undefined},pin).blocked).toContain('missing')
  const empty={...design,blueprint:{...blueprint,nodes:[]}}
  expect(inspectDesign(empty,revisionKey(empty)).blocked).toContain('no agent')
})

it('restores only local references and requires a new review for changed or missing selections',async()=>{
  const saved=await saveSelection([{id:invoice.id,name:invoice.name,pin}],[design])
  const parsed=JSON.parse(saved)
  expect(parsed.format).toBe('composer-selection-v2')
  expect(Object.keys(parsed.items[0])).toEqual(['identity','revision','parts'])
  const {identity,revision}=parsed.items[0]
  const old=JSON.stringify({format:'composer-selection-v1',items:[{identity,revision}]})
  expect((await readSelection(old,[design])).choices[0].pin).toBe(pin)
  expect((await readSelection(old,[{...design,companyVersion:2}])).choices[0].changes)
    .toEqual(['Earlier selection file · change details unavailable'])
  const linked={...invoice,version:invoice.version+1,workflows:[{name:'Private review',url:'https://example.org/private',
    lifecycle:'draft' as const,verification:'user-linked' as const,linkedAt:'2026-01-01',blueprintVersion:blueprint.version}]}
  const origin={hash:'source',credits:[],restricted:false}
  const changes=async (patch:Partial<Design>)=>(await readSelection(saved,[{...design,...patch}])).choices[0].changes
  expect(await changes({companyVersion:2})).toEqual(['Company profile or legal entity'])
  expect(await changes({process:{...invoice,ownerRole:'Manager'}})).toEqual(['Process details or revision'])
  expect(await changes({process:linked})).toEqual(['Process details or revision','Workflow links'])
  expect(await changes({origin,blueprint:{...blueprint,version:2}})).toEqual(['Blueprint','Library source or dependencies'])
  const changedPart=structuredClone(parsed)
  changedPart.items[0].parts[3]='a'.repeat(64)
  expect((await readSelection(JSON.stringify(changedPart),[design])).choices[0].pin).toBe('changed')
  const malformed=structuredClone(parsed)
  malformed.items[0].parts.pop()
  await expect(readSelection(JSON.stringify(malformed),[design])).rejects.toThrow()
  for(const field of [invoice.name,invoice.id,env.id,design.company,blueprint.id]) expect(saved).not.toContain(field)
  expect((await readSelection(saved,[design])).choices[0].pin).toBe(pin)
  expect(await readSelection(saved,[{...design,companyId:'different'}])).toEqual({choices:[],missing:1,changed:0})
  for (const updated of [{...design,companyVersion:2},{...design,entity:'different'},
    {...design,blueprint:{...blueprint,name:'Different workspace'}}]){
    const restored=await readSelection(saved,[updated])
    expect(restored.changed).toBe(1)
    expect(inspectDesign(updated,restored.choices[0].pin).blocked).toMatch(/selection changed/)
  }
  for(const bad of [{...parsed,confirmed:true},{...parsed,items:[...parsed.items,...parsed.items]},
    {...parsed,items:[{...parsed.items[0],environment:env.id}]}])
    await expect(readSelection(JSON.stringify(bad),[design])).rejects.toThrow()
  await expect(saveSelection([{id:invoice.id,name:invoice.name,pin:'stale'}],[design])).rejects.toThrow()
})

it('round trips 500 private deployment selections within the file limit',async()=>{
  const designs=Array.from({length:500},(_,i)=>({...design,process:{...invoice,id:'local-'+i}}))
  const choices=designs.map(d=>({id:d.process.id,name:d.process.name,pin:revisionKey(d)}))
  const file=await saveSelection(choices,designs)
  expect(file.length).toBeLessThanOrEqual(maxFileSize)
  expect((await readSelection(file,designs)).choices).toEqual(choices)
})
