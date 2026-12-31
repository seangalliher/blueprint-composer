import { expect, it } from 'vitest'
import { sampleOrganization } from './portfolio'
import { deploymentScope } from './deployment-review'
import { checkLinks, compareLink, linkCheck, processCoverage, reuseOptions } from './linked-checks'
import type { StudioConnectionStatus, StudioWorkflowDrift } from './studio-mcp-client'

const data = sampleOrganization()
const process = data.processes.find(p => p.blueprintId === 'invoice-exception-triage')!
const blueprint = data.blueprints.find(b => b.id === process.blueprintId)!
const design = { process, blueprint, companyId: 'north', companyVersion: 2, company: 'North' }
const environmentId = '00000000-0000-4000-8000-000000000000'
const workflowId = '11111111-1111-4111-8111-111111111111'
const link = { ...process.workflows[0], lifecycle: 'draft' as const, serviceRevision: 'r1',
  url: 'https://copilotstudio.microsoft.com/environments/' + environmentId + '/flows/' + workflowId,
  verification: 'service-verified' as const, blueprintVersion: blueprint.version }
const request = linkCheck(design, link, environmentId, 'key')!
const row = { design, link, request }
const report: StudioWorkflowDrift = { workflowId, environmentId, lifecycle:'draft', status:'aligned',
  revision:'r1', checkedAt:'2026-03-04T00:00:00Z', driftReasons:[] }
const session: StudioConnectionStatus = {
  transport:'mcp', bridgeVersion:'test',ring:'test',signedIn:true, signingIn:false,
  account:'owner@example.org',signInKey:'key',onlineToolCount:10,environmentAllowed:true,
  environment:{id:environmentId,type:'Sandbox',name:'Trial sandbox'},contractVerified:true,
  ready:true,checkedAt:report.checkedAt,
}
const scope = deploymentScope(session, environmentId, true)!

it('accounts for every selected process even when several links belong to the same process', () => {
  const selected = { id: process.id, name: process.name, state: 'current' as const }
  const another = { ...selected, id: 'other' }
  const matched = { outcome: 'Matches saved link' as const }
  const coverage = processCoverage([selected, another], [row, row], [matched, matched])
  expect(coverage[0]).toMatchObject({ matched: 2, total: 2, reason: undefined })
  expect(coverage[1].reason).toContain('No link here')
  for (const outcomes of [[matched], [matched, { outcome: 'Not found' as const }]]) {
    expect(processCoverage([selected], [row, row], outcomes)[0].reason).toContain('Review')
  }
  expect(processCoverage([selected], [{ ...row, request: undefined }], [matched])[0].matched).toBe(0)
  for (const state of ['changed', 'unavailable'] as const) {
    expect(processCoverage([{ ...selected, state }], [row], [matched])[0].reason).toBeTruthy()
  }
})

it('offers a Studio workflow once only when every selected use matches, preserving independent matches',()=>{
  const south={...design,company:'South',companyId:'south',process:{...process,id:'south'}}
  const selected=[design,south].map(d=>({id:d.process.id,name:d.process.name,state:'current' as const}))
  const alias={design:south,link:{...link,name:'Another name'},request:linkCheck(south,link,environmentId,'key')}
  const other={...link,url:link.url.replace(workflowId,'22222222-2222-4222-8222-222222222222')}
  const independent={design,link:other,request:linkCheck(design,other,environmentId,'key')}
  const rows=[row,alias,independent]
  const match={outcome:'Matches saved link' as const,checkedAt:report.checkedAt}
  const all=[match,match,match]
  expect([...reuseOptions(selected,rows,all)]).toEqual([[0,2],[1,0],[2,1]])
  for(const failed of [{...match,conflict:'Changed'},{...match,checkedAt:undefined},
    {outcome:'Definition changed' as const},{outcome:'Unverified' as const}]){
    expect([...reuseOptions(selected,rows,[match,failed,match])]).toEqual([[2,1]])
  }
  expect([...reuseOptions(selected,[row,{...alias,request:undefined},independent],all)]).toEqual([[2,1]])
  expect([...reuseOptions([selected[0],{...selected[1],state:'changed'}],rows,all)]).toEqual([[2,1]])
})

it('checks the exact company, target, revision, definition and lifecycle', () => {
  expect(request.deployment.company).toEqual({id:'north',version:2})
  expect(linkCheck(design,link,workflowId,'key')).toBeUndefined()
  expect(linkCheck(design,{...link,verification:'user-linked'},environmentId,'key')).toBeUndefined()
  expect(linkCheck({...design,companyVersion:undefined},link,environmentId,'key')).toBeUndefined()
  expect(compareLink(row,report)).toBe('Matches saved link')
  for (const change of [{environmentId:workflowId},{workflowId:environmentId},{checkedAt:'invalid'},
    {lifecycle:'unknown' as const},{revision:'unknown'},{revision:undefined}])
    expect(compareLink(row,{...report,...change})).toBe('Unverified')
  expect(compareLink(row,{...report,status:'missing'})).toBe('Not found')
  expect(compareLink(row,{...report,driftReasons:['changed']})).toBe('Definition changed')
  expect(compareLink(row,{...report,revision:'r2'})).toBe('Revision changed')
  expect(compareLink(row,{...report,lifecycle:'published'})).toBe('State changed')
  expect(compareLink({...row,link:{...link,blueprintVersion:link.blueprintVersion+1}},report))
    .toBe('Different blueprint revision')
})

it('withholds both matches when the same Studio workflow changes during the comparison', async()=>{
  const other={...design,company:'South',companyId:'south',process:{...process,id:'other'}}
  const selected=[design,other].map(d=>({id:d.process.id,name:d.process.name,state:'current' as const}))
  for(const change of [{revision:'r2'},{lifecycle:'published' as const},{status:'missing' as const}]){
    const second={...link,name:'Local alias',serviceRevision:change.revision??link.serviceRevision,
      lifecycle:change.lifecycle??link.lifecycle}
    const rows=[row,{design:other,link:second,request:linkCheck(other,second,environmentId,'key')}]
    let reads=0
    const results=await checkLinks(rows,scope,new AbortController().signal,()=>{},async url=>
      Response.json(url==='/api/studio/connection'?session:++reads===1?report:{...report,...change}))
    expect(reads).toBe(2)
    expect(processCoverage(selected,rows,results).map(r=>r.matched)).toEqual([0,0])
    expect(results[0].outcome).toBe('Matches saved link')
    expect(results.every(r=>r.conflict)).toBe(true)
  }
})

it.each([
  [{ lifecycle:'published' as const, revision:undefined }, 'different states'],
  [{ lifecycle:'unknown' as const, revision:'r2' }, 'different revisions'],
  [{ lifecycle:undefined, revision:'r2' }, 'different revisions'],
] as const)('uses the known part of an incomplete read to detect conflicting %j', async (change, reason) => {
  const other = {...design,companyId:'south',process:{...process,id:'south-process'}}
  const rows = [row,{design:other, link, request:linkCheck(other,link,environmentId,'key')}]
  const selected = rows.map(({design:d}) => ({id:d.process.id,name:d.process.name,state:'current' as const}))
  let reads=0
  const results = await checkLinks(rows,scope,new AbortController().signal,()=>{},async url =>
    Response.json(url==='/api/studio/connection'?session:++reads===1?report:{...report,...change}))
  expect(results.map(r=>r.outcome)).toEqual(['Matches saved link','Unverified'])
  expect(processCoverage(selected,rows,results).map(r=>r.matched)).toEqual([0,0])
  for (const result of results) expect(result.conflict).toContain(reason)
})

it('distinguishes missing saved details from an incomplete Studio response',async()=>{
  const partial={...row,link:{...link,serviceRevision:undefined}}
  const results=await checkLinks([partial,row],scope,new AbortController().signal,()=>{},async url=>
    Response.json(url==='/api/studio/connection'?session:{...report,lifecycle:'unknown'}))
  expect(results.map(r=>r.reason)).toEqual([
    'Check Studio state and saved revision before relying on this link.',
    'Check Studio state before relying on this link.',
  ])
})

it('keeps a partial read separate from a contradiction and ignores unrelated or undated responses',async()=>{
  for(const change of [{revision:undefined},{lifecycle:'unknown'}, {revision:'r2',checkedAt:'invalid'},
    {revision:'r2',workflowId:environmentId},{lifecycle:'published',environmentId:workflowId}]){
    let reads=0
    const results=await checkLinks([row,row],scope,new AbortController().signal,()=>{},async url=>
      Response.json(url==='/api/studio/connection'?session:++reads===1?report:{...report,...change}))
    expect(results.map(r=>r.outcome)).toEqual(['Matches saved link','Unverified'])
    expect(results.some(r=>r.conflict)).toBe(false)
  }
})

it('keeps process-specific definition differences separate from conflicting service observations',async()=>{
  let reads=0
  const results=await checkLinks([row,row],scope,new AbortController().signal,()=>{},async url=>
    Response.json(url==='/api/studio/connection'?session:++reads===1?report:{...report,status:'drifted',driftReasons:['Name changed']}))
  expect(results.some(r=>r.conflict)).toBe(false)
  expect(results.map(r=>r.outcome)).toEqual(['Matches saved link','Definition changed'])
})

it('keeps failed and manual links separate without retrying',async()=>{
  let reads=0
  const results=await checkLinks([row,{...row,request:undefined},row],scope,new AbortController().signal,()=>{},async url=>{
    if(url==='/api/studio/connection')return Response.json(session)
    expect(url).toBe('/api/studio/mcp/drift')
    return ++reads===1 ? new Response('',{status:503}) : Response.json(report)
  })
  expect(reads).toBe(2)
  expect(results.map(r=>r.outcome)).toEqual(['Unverified','Unverified','Matches saved link'])
})

it('stops between reads without checking a second draft or returning a partial report', async () => {
  const controller = new AbortController()
  let reads = 0
  await expect(checkLinks([row, row], scope, controller.signal, () => controller.abort(), async url => {
    if (url === '/api/studio/connection') return Response.json(session)
    reads++
    return Response.json(report)
  })).rejects.toMatchObject({ name: 'AbortError' })
  expect(reads).toBe(1)
})

it('discards the entire snapshot if the session changes during or after the reads',async()=>{
  for(const changeAt of [1,2,3]){
    let checks=0,reads=0
    await expect(checkLinks([row,row],scope,new AbortController().signal,()=>{},async url=>{
      if(url==='/api/studio/connection')
        return Response.json(++checks===changeAt?{...session,signInKey:'other'}:session)
      reads++
      return Response.json(report)
    })).rejects.toThrow('Target changed')
    expect(reads).toBe(changeAt-1)
  }
})
