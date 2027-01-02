import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { workflowCount } from '../ui/room-layer'
import { exampleStrategy } from './strategy'
import { AgentResponsibility, ObjectTree } from '../components/ObjectTree'
import { it, expect } from 'vitest'
import { assetLinks, indexLocalAssets, indexObjects, matchingObjects, roomObjects, type TreeEntry } from './object-tree'
import { traceGoals } from './goal-trace'
import type { BusinessModel } from './business-model'
import { getSeedBlueprints } from './seeds'
import { invoiceCollection } from './collections'
import { initialProcessCatalog } from './process-catalog'

const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
const p = initialProcessCatalog([b])[0]
const collection = invoiceCollection()
it('shares an existing agent by ID, counts uses across steps and omits stale references',()=>{
  const a=entry('a','north'),other=entry('b','south')
  const use={id:'one',company:'north',companyVersion:1,process:'a',processVersion:a.p.version,
    blueprint:b.id,blueprintVersion:b.version,owner:'Buyer',responsibility:'Check order',goal:'Fewer delays'}
  const asset={id:'first',kind:'Agent' as const,name:'Supplier follow-up',provider:'Partner',
    environment:'Trial',technicalOwner:'Operations',uses:[use,{...use,id:'two',step:b.nodes[0].id},
      {...use,id:'three',company:'south',process:'b'}]}
  const lookup=indexLocalAssets({revision:1,items:[asset,{...asset,id:'second',uses:[{...use,id:'four'}]}]})
  for(const e of [a,other])e.existing=lookup(e.p,b,{id:e.companyId,version:1})
  const result=indexObjects([a,other],'')
  const existing=[...result.objects.values()].filter(o=>o.kind==='Existing agent')
  expect(existing.map(o=>o.uses.length)).toEqual([3,1])
  const counts=roomObjects(existing,'Agents')
  expect(counts.get('a')).toEqual(existing)
  expect(counts.get('b')).toEqual([existing[0]])
  expect(roomObjects(existing,'Apps').size).toBe(0)
  expect([...roomObjects(existing,'All',existing[1]).keys()]).toEqual(['a'])
  const north=indexObjects([a,other],'north')
  expect(roomObjects([...north.objects.values()],'Agents').has('b')).toBe(false)
  expect(result.processes.get('a')?.filter(o=>o.kind==='Existing agent')).toHaveLength(2)
  expect(lookup(a.p,b,{id:'north',version:2})).toEqual([])
  expect(lookup(a.p,b,{id:'south',version:1})).toEqual([])
  expect(lookup(a.p,{...b,version:2},{id:'north',version:1})).toEqual([])
})
const env = '11111111-1111-4111-8111-111111111111'
const workflow = '22222222-2222-4222-8222-222222222222'
function entry(
  id: string,
  companyId: string,
  blueprint = b,
  environment = env,
): TreeEntry {
  return {
    name: companyId,
    companyId,
    valid: false,
    b: blueprint,
    collection,
    links: [
      {
        type: 'Agent',
        asset: collection.assets.agent,
        step: collection.assets.agent.agentStep,
      },
    ],
    p: {
      ...p,
      id,
      blueprintId: blueprint.id,
      workflows: [
        {
          name: 'Review',
          url:
            'https://copilotstudio.microsoft.com/environments/' +
            environment +
            '/flows/' +
            workflow,
          blueprintVersion: 1,
          lifecycle: 'draft',
          verification: 'user-linked',
          linkedAt: '2026-01-01T00:00:00Z',
        },
      ],
    },
  }
}
it('distinguishes designed, linked and mixed workflow counts',()=>{
  const design={kind:'Workflow'}, link={kind:'Linked workflow'}
  expect(workflowCount([])).toBe('0')
  expect(workflowCount([design])).toBe('1 design')
  expect(workflowCount([link,link])).toBe('2 links')
  expect(workflowCount([design,link,{kind:'Cowork task'}])).toBe('3 items')
})
it('labels approval responsibilities by role and keeps the step in the details',()=>{
  const roles=(e:TreeEntry)=>[...indexObjects([e],'a').objects.values()].filter(x=>x.kind==='Responsibility')
  const e={...entry('one','a'),reviewer:'AP lead'}
  expect(roles(e)[0]).toMatchObject({title:'AP lead',uses:[{detail:'AP owner reviews proposed resolution'}]})
  expect(roles(entry('one','a'))[0].title).toBe('AP owner')
  const approval=b.nodes.find(n=>n.kind==='approval')!
  const second={...approval,id:'second'}
  const nodes=[{...approval,lane:'Controller'},second]
  expect(roles({...e,b:{...b,nodes}}).map(x=>x.title)).toEqual(['Controller','Unassigned reviewer'])
})
it('checks each use of one workflow in a company against its own business target', () => {
  const entries=['current','missing','earlier','outdated','unknown'].map(id=>{
    const e=entry(id,'a')
    e.p.name=id+' invoice'
    const w=e.p.workflows[0]
    w.blueprintVersion=id==='earlier'?b.version+1:b.version
    if(id==='missing') w.context={stepId:'lost-step'}
    return e
  })
  const model: BusinessModel = {
    companyId:'a',companyVersion:1,version:1,strategy:'Protect liquidity',
    capabilities:[{id:'ap',name:'Payables',processes:entries.slice(0,4).map(({p})=>({
      processId:p.id,processVersion:p.version+(p.id==='outdated'?1:0),blueprintId:b.id,blueprintVersion:b.version,
    }))}],
    objectives:[{id:'cash',name:'Keep terms',owner:'Buyer',results:[
      {id:'time',metric:'Days',baseline:5,target:3,period:'Q1',capabilities:['ap']},
    ]}],
  }
  const traces=traceGoals({id:'a',version:1,name:'A',entity:''},model,entries)
  function render(scope:'Current target'|'Needs review',goalsState:'ready'|'failed'|'loading'='ready') {
    return renderToStaticMarkup(createElement(ObjectTree,{
      company:'a',entries,matches:entries,term:'',traces,goalsState,
      restore:{group:'Workflows',scope,object:'',branch:'',process:''},
      select:()=>{},inspect:()=>{},workflows:()=>{},
    }))
  }
  const gaps=render('Needs review')
  expect(gaps).toContain('4 matching processes')
  expect(gaps).toContain('Missing step')
  expect(gaps).toContain('No target')
  expect(gaps.match(/Review revision/g)).toHaveLength(2)
  expect(gaps).not.toContain('current invoice')
  const current=render('Current target')
  expect(current).toContain('1 matching process')
  expect(current).toContain('current invoice')
  expect(current).not.toContain('earlier invoice')
  for(const state of ['failed','loading'] as const) {
    expect(render('Needs review',state)).not.toContain('No target')
    expect(render('Current target',state)).not.toContain('current invoice')
  }
})

it('separates initiating and called agents, tasks, apps and skills even for identical owner descriptions',()=>{
  const entries=[entry('p1','north'),entry('p2','south')]
  for(const e of entries){
    const link=e.p.workflows[0]
    link.blueprintVersion=b.version
    link.context={trigger:'agent',caller:'Reviewer',agent:'Reviewer',app:'Workbench',skill:'Compare',cowork:'Prepare'}
  }
  const refs=()=>[...indexObjects(entries,'').objects.values()].filter(o=>o.id.includes('owner-reference'))
  expect(refs()).toHaveLength(10)
  expect(matchingObjects(refs(),'Agents').map(o=>o.kind)).toEqual(['Initiating agent','Referenced agent','Initiating agent','Referenced agent'])
  expect(refs().every(o=>o.uses.length===1 && o.uses[0].detail.includes('Unverified'))).toBe(true)
  expect(matchingObjects(refs(),'Apps')).toHaveLength(2)
  expect(matchingObjects(refs(),'Skills')).toHaveLength(2)
  expect(matchingObjects(refs(),'Workflows')).toHaveLength(2)
  entries[0].p.workflows[0].context!.stepId='missing'
  entries[1].p.workflows[0].blueprintVersion++
  expect(refs()).toHaveLength(0)
})

it('keeps owner descriptions and step references separate for each use of a shared workflow', () => {
  const north = entry('p1','a')
  const south = entry('p2','b')
  const link = north.p.workflows[0]
  link.blueprintVersion = b.version
  link.context = { stepId:b.nodes[1].id, trigger:'finance', cowork:'Prepare brief', agent:'Reviewer', skill:'Check lines' }
  const uses = () => [...indexObjects([north,south], '').objects.values()].find(o=>o.kind==='Linked workflow')!.uses
  expect(uses()[0].step).toBe(b.nodes[1].id)
  expect(uses()[0].detail).toContain('F&O business event · Cowork · Prepare brief · Agent · Reviewer · Skill · Check lines')
  expect(uses()[1].detail).not.toContain('Prepare brief')
  link.blueprintVersion++
  expect(uses()[0].step).toBeUndefined()
  expect(uses()[0].detail).not.toContain('Prepare brief')
})

it('links shared objects within scope without combining separate designs or equal labels', () => {
  const entries = [
    entry('p1', 'a'),
    entry('p2', 'a'),
    entry('p3', 'a', { ...b, id: 'copy' }, crypto.randomUUID()),
    entry('p4', 'a', { ...b, version: b.version + 1 }),
    entry('secret', 'b'),
  ]
  const { objects, processes } = indexObjects(entries, 'a')
  const all = [...objects.values()]
  expect(processes.has('secret')).toBe(false)
  expect(JSON.stringify(all)).not.toContain('"secret"')
  expect(
    all.filter((x) => x.kind === 'Agent').map((x) => x.uses.length),
  ).toEqual([2, 1, 1])
  expect(
    all.filter((x) => x.kind === 'Linked workflow').map((x) => x.uses.length),
  ).toEqual([3, 1])
  expect(all.filter((x) => x.kind === 'Process owner')).toHaveLength(4)
  expect(processes.get('p1')?.find((o) => o.kind === 'Agent')).toBe(
    processes.get('p2')?.find((o) => o.kind === 'Agent'),
  )
})
it('shows the human owner of each agent use within the right company and revision', () => {
  const rows = ['Parent','Regional','Foreign'].map((owner, i) => {
    const e = entry('p' + i, i === 2 ? 'b' : 'a')
    e.s = exampleStrategy(e.p, b)
    e.s.assignments[0].owner = owner
    e.s.assignments[0].budget = 0
    e.valid = true
    return e
  })
  const { objects } = indexObjects(rows, 'a')
  const all = [...objects.values()]
  expect(all.filter(o => o.kind === 'Agent owner').map(o => o.title)).toEqual(['Parent','Regional'])
  const uses = all.find(o => o.kind === 'Agent')!.uses
  const render = (i: number) => renderToStaticMarkup(createElement(AgentResponsibility, uses[i]))
  expect(render(0)).toContain('Accountable role · Parent')
  expect(render(0)).toContain('Credit budget per case · 0')
  expect(render(0)).not.toContain('Regional')
  expect(render(1)).toContain('Regional')
  rows[0].s!.blueprintVersion++
  expect(render(0)).not.toContain('Parent')
  expect(render(0)).toContain('Review the agent assignment')
  expect(indexObjects(rows, 'a').processes.get('p0')?.some(o => o.kind === 'Agent owner')).toBe(false)
})

it('restores a shared agent from its searched branch only within the same scoped design', () => {
  const entries = [entry('from','a'), entry('use','a'), entry('outside','b')]
  const object = indexObjects(entries,'a').processes.get('from')!.find(o=>o.kind==='Agent')!.id
  const render = (process:string, matches:TreeEntry[],place:{step?:string;assignmentId?:string}={}) => renderToStaticMarkup(createElement(ObjectTree, {
    traces:new Map(), company:'a', entries, matches, term:'Invoice',
    restore:{group:'Agents',object,process,branch:'from',...place},
    select:()=>{}, inspect:()=>{}, workflows:()=>{},
  }))
  expect(render('use',[entries[0]])).toContain('Back to model')
  expect(render('use',[entries[0]],{step:collection.assets.agent.agentStep})).toContain('Back to model')
  expect(render('use',[entries[0]],{step:'removed'})).not.toContain('Back to model')
  expect(render('use',[entries[0]],{assignmentId:'removed'})).not.toContain('Back to model')
  expect(render('outside',[entries[0]])).not.toContain('Back to model')
  expect(render('use',[entries[1]])).not.toContain('Back to model')
  entries[1]=entry('use','a',{...b,version:b.version+1})
  expect(render('use',[entries[0]])).not.toContain('Back to model')
})

it('retains an unavailable step as a broken reference', () => {
  const a = entry('p1', 'a')
  a.links[0].step = 'missing'
  const { objects } = indexObjects([a], 'a')
  expect(
    [...objects.values()].find((o) => o.kind === 'Agent')?.uses[0].missing,
  ).toBe(true)
})

it('keeps a broad search compact and a focused result connected to its full company scope', () => {
  const entries = Array.from({ length: 2000 }, (_, i) => {
    const e = entry('p' + i, i < 1000 ? 'a' : 'b')
    e.p.businessArea = 'Area ' + (i % 20)
    e.p.name = 'Invoice ' + i
    return e
  })
  const render = (matches: TreeEntry[]) =>
    renderToStaticMarkup(
      createElement(ObjectTree, {
        traces: new Map(),
        company: 'a',
        entries,
        matches,
        term: 'Invoice',
        select: () => {},
        inspect: () => {},
        workflows: () => {},
      }),
    )
  const all = render(entries)
  expect(all.match(/<summary>/g)).toHaveLength(20)
  expect(all).toContain('Area 19 · 50')
  expect(all).not.toContain('Show process details')
  const single = render([entries[975]])
  expect(single).toContain('Invoice 975')
  expect(single).toContain('Used by 1000')
  expect(single).not.toContain('Used by 2000')
  const area = render(entries.filter((e) => e.p.businessArea === 'Area 0'))
  expect(area).toContain('Invoice 980')
  expect(area).not.toContain('Show process details')
})

it('traces distinct targets through multiple capabilities without crossing company or revision boundaries', () => {
  const company = { id: 'a', name: 'A', entity: '', version: 1 }
  const rows = [entry('p1','a'),entry('p2','a'),entry('foreign','b')]
  const links = rows.map(({p}) => ({
    processId: p.id, processVersion: p.version, blueprintId: b.id, blueprintVersion: b.version,
  }))
  const model: BusinessModel = {
    strategy:'Supplier relationships', companyId:company.id, companyVersion:1, version:3,
    capabilities: ['c1','c2'].map(id=>({id, name:'Payables', processes:links})),
    objectives: ['Controller','Buyer'].map((owner,i)=>({
      id:'objective'+i, name:'Pay on time', owner, results:[{
        id:'result'+i, period:'Q1', baseline:80, target:95+i, metric:'On time %', capabilities:['c1','c2'],
      }],
    })),
  }
  const traces=traceGoals(company,model,rows)
  expect([...traces.keys()]).toEqual(['p1','p2'])
  for(const trace of traces.values()) {
    expect(trace.paths.map(path=>path.result.target)).toEqual([95,96])
    expect(trace.paths.map(path=>path.capabilities.length)).toEqual([2,2])
    expect(trace.terms).toContain('buyer')
    expect(trace.terms).toContain('payables')
  }
  expect(traceGoals({...company,id:'b'},model,rows).size).toBe(0)
  for (const stale of [
    traceGoals({...company,version:2},model,rows),
    traceGoals(company,model,[entry('p1','a',{...b,version:b.version+1})]),
    traceGoals(company,model,[{...rows[0],p:{...rows[0].p,version:p.version+1}}]),
    traceGoals(company,model,[entry('p1','a',{...b,id:'other'})]),
  ]) expect(stale.get('p1')).toMatchObject({outdated:true,terms:'',paths:[]})
})

it('filters dependencies within the scoped process and keeps both skill and workflow forms', () => {
  const row = { ...entry('p1', 'a'), links: assetLinks(collection) }
  const { processes } = indexObjects([row, entry('outside', 'b')], 'a')
  expect(processes.has('outside')).toBe(false)
  const all = processes.get('p1')!
  expect(matchingObjects(all, 'All')).toBe(all)
  expect(matchingObjects(all, 'Agents').map(o => o.kind)).toContain('Agent')
  expect(matchingObjects(all, 'People').map(o => o.kind)).toContain('Process owner')
  expect(matchingObjects(all, 'Skills').map(o => o.kind)).toEqual(['Skill', 'Business skill'])
  expect(matchingObjects(all, 'Workflows').map(o => o.kind)).toEqual(['Workflow', 'Linked workflow'])
  expect(matchingObjects(all, 'Apps').map(o => o.title)).toEqual([collection.assets.app.name])
  expect(matchingObjects([], 'Apps')).toEqual([])
})

it('carries the correct revision for each use of the same linked workflow',()=>{
  const entries=[entry('p1','a',{...b,version:1}),entry('p2','a',{...b,version:2})]
  const {objects}=indexObjects(entries,'a')
  const linked=[...objects.values()].find(o=>o.kind==='Linked workflow')
  expect(linked?.uses.map(u=>u.priorRevision)).toEqual([false,true])
})

it('keeps shared targets distinct across 500 process variants and excludes other companies',()=>{
  const rows=Array.from({length:1000},(_,i)=>entry('p'+i,i<500?'a':'b'))
  const links=rows.slice(0,500).map(({p})=>({
    processId:p.id,processVersion:p.version,blueprintId:b.id,blueprintVersion:b.version,
  }))
  const traces=traceGoals({id:'a',version:1,name:'A',entity:''},{
    companyId:'a',companyVersion:1,version:1,strategy:'Cash flow',
    capabilities:[{id:'payables',name:'Payments',processes:links}],
    objectives:[{id:'objective',name:'Pay on time',owner:'Controller',
      results:Array.from({length:10},(_,i)=>({id:'r'+i,metric:'Days',period:'Period '+i,
        baseline:5,target:3,capabilities:['payables']}))}],
  },rows)
  expect(traces.size).toBe(500)
  expect(traces.get('p499')?.paths).toHaveLength(10)
  expect(traces.has('p500')).toBe(false)
})
