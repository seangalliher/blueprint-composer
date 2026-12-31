import { expect,it } from 'vitest'
import { inventoryChanges, workflowCoverage, type WorkflowTarget } from './workflow-coverage'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import type { StudioInventoryReport } from '../ui/studio-mcp-client'

const environmentId=crypto.randomUUID()
const workflowId=crypto.randomUUID()
const url='https://copilotstudio.microsoft.com/environments/'+environmentId+'/flows/'+workflowId
const item={workflowId,name:'Prepare brief',registered:true,lifecycle:'published' as const,revision:'2'}
const report:StudioInventoryReport={environmentId,environmentName:'Sandbox',checkedAt:new Date().toISOString(),
  truncated:false,skippedEntries:0,workflows:[item],unregisteredCount:0}
function target(company:string):WorkflowTarget {
  const process=initialProcessCatalog(getSeedBlueprints())[0]
  return {company,companyId:company,revision:1,process:{...process,id:company,workflows:[{
    name:item.name,url,lifecycle:item.lifecycle,verification:'user-linked',blueprintVersion:1,
    linkedAt:report.checkedAt,context:{cowork:'Read receipts'},
  }]}}
}

it('compares consecutive reads by ID across unlinked, renamed and no longer visible results',()=>{
  const original={company:'North',ownerId:'north',signature:'session',report}
  const fresh={...original,report:{...report,truncated:true,workflows:[
    {...item,workflowId:workflowId.toUpperCase(),name:'Updated',lifecycle:'draft' as const,registered:false,revision:'3'},
    {...item,workflowId:crypto.randomUUID()},
  ]}}
  expect(inventoryChanges(original,fresh)).toMatchObject({incomplete:true,changes:[
    {id:workflowId,name:'Updated',notes:['Previously named Prepare brief','Status · published → draft','Revision · 2 → 3']},
    {name:'Prepare brief',notes:['Newly visible']},
  ]})
  expect(inventoryChanges(fresh,original)?.changes[1]).toMatchObject({notes:['No longer listed'],visible:false})
  for(const change of [{signature:'other'},{company:'South'},{ownerId:'other'},
    {report:{...report,environmentId:crypto.randomUUID()}}])
    expect(inventoryChanges(original,{...fresh,...change})).toBeUndefined()
})

it('never treats ambiguous IDs, local registration or unknown revisions as a service update',()=>{
  const prior={company:'',signature:'current',report}
  const compare=(workflows:StudioInventoryReport['workflows'])=>inventoryChanges(prior,{...prior,report:{...report,workflows}})
  expect(compare([item,{...item,name:'Duplicate'}])).toMatchObject({incomplete:true,changes:[]})
  expect(compare([item,{...item,workflowId:'invalid'}])).toMatchObject({incomplete:true,changes:[]})
  expect(compare([{...item,registered:false}])?.changes).toEqual([])
  expect(compare([{...item,revision:'unknown'}])?.changes[0].notes).toEqual(['Revision · 2 → unconfirmed'])
  const unknown={...prior,report:{...report,workflows:[{...item,revision:'unversioned'}]}}
  expect(inventoryChanges(unknown,{...prior,report:{...report,workflows:[{...item,revision:undefined}]}})?.changes).toEqual([])
})

it('joins by environment and workflow identity, never name, and counts only visible usage',()=>{
  const north=target('North')
  const south=target('South')
  south.process.workflows[0].url=url.replace('studio.microsoft','studio.preview.microsoft').toUpperCase().replace('/ENVIRONMENTS/','/environments/').replace('/FLOWS/','/flows/')
  const outside=target('Elsewhere')
  outside.process.workflows[0].url=url.replace(environmentId,crypto.randomUUID())
  const other={...item,workflowId:crypto.randomUUID(),registered:false}
  const {rows,absent}=workflowCoverage({...report,workflows:[item,other]},[north,south,outside])
  expect(rows[0].groups).toEqual(['All','Linked','Shared'])
  expect(rows[0].search).toContain('read receipts')
  expect(rows[0].search).not.toContain('elsewhere')
  expect(rows[1].groups).toEqual(['All','Unlinked'])
  expect(absent).toEqual([])
  expect(workflowCoverage(report,[outside]).rows[0].groups).toEqual(['All','Linked'])
})

it('keeps the visible model links when a shared workflow disappears, even with a namesake',()=>{
  const north=target('North'), south=target('South'), outside=target('Elsewhere')
  outside.process.workflows[0].url=url.replace(environmentId,crypto.randomUUID())
  south.process.workflows[0].url=url.replace(workflowId,workflowId.toUpperCase())
  const namesake={...item,workflowId:crypto.randomUUID()}
  const partial={...report,truncated:true,workflows:[namesake]}
  const {uses,absent}=workflowCoverage(partial,[north,south,outside])
  expect(uses.get(workflowId)).toEqual(absent)
  expect(uses.get(workflowId)?.map(l=>l.target.company)).toEqual(['North','South'])
  expect(uses.has(namesake.workflowId)).toBe(false)
  expect(workflowCoverage(partial,[north]).uses.get(workflowId)).toHaveLength(1)
})

it('does not select an ID that changes during URL parsing',()=>{
  for(const suffix of [' ', '/.', '/other/..']){
    const w={...item,workflowId:workflowId+suffix,registered:false}
    expect(workflowCoverage({...report,workflows:[w]},[]).rows[0]).toMatchObject({
      selectable:false,issues:['Check identity in Studio'],links:[],
    })
  }
})

it('distinguishes unavailable service versions from actual drift',()=>{
  const t=target('North')
  t.process.workflows[0].verification='service-verified'
  for (const serviceRevision of [undefined,'unknown','unversioned','2']) {
    t.process.workflows[0].serviceRevision=serviceRevision
    const row=workflowCoverage({...report,workflows:[{...item,revision:'unknown'}]},[t]).rows[0]
    expect(row.issues).toEqual(['Service revision unconfirmed'])
    expect(row.groups).toContain('Review')
  }
  expect(workflowCoverage(report,[t]).rows[0].issues).toEqual([])
})

it('identifies changed local links and keeps partial results, invalid IDs and ambiguous rows separate',()=>{
  const target1=target('North')
  const link=target1.process.workflows[0]
  link.serviceRevision='1'
  link.lifecycle='draft'
  link.name='Earlier name'
  target1.revision=2
  const stale=workflowCoverage(report,[target1]).rows[0]
  expect(stale.search).not.toContain('read receipts')
  expect(stale.search).toContain('north')
  expect(workflowCoverage(report,[target1,target('South')]).rows[0].search).toContain('read receipts')
  expect(workflowCoverage(report,[target1]).rows[0].issues).toEqual([
    'Name differs','Status differs','Service revision differs','Review blueprint revision',
  ])
  expect(workflowCoverage({...report,truncated:true,workflows:[]},[target1]).absent[0].link).toBe(link)
  const bad={...item,workflowId:'bad',registered:false}
  const duplicate={...item,workflowId:workflowId.toUpperCase(),name:'Other name'}
  const {rows}=workflowCoverage({...report,workflows:[bad,item,duplicate]},[target1])
  expect(rows.every(r=>!r.selectable && r.groups.includes('Review'))).toBe(true)
  expect(rows[0].groups).not.toContain('Unlinked')
  expect(workflowCoverage({...report,workflows:[{...item,registered:false}]},[target1]).rows[0].selectable).toBe(false)
})
