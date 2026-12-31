import { expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { deriveStructure, assignmentDifferences, effectiveRevision, enterpriseDifferences, processDifferences, workflowDifferences, visibleRevisions } from '../src/domain/enterprise-history.js'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { ownershipRows, ownershipProblem, visibleResponsibilities } from '../src/domain/ownership.js'

it('stages one past company design on the latest structure and appends only after review',()=>{
  const path=mkdtempSync(join(tmpdir(),'structure-draft-'))
  let db=new BlueprintStore(path,getSeedBlueprints())
  try{
    const companies=['Group','Plant','Other'].map(name=>db.saveCompany({name,entity:'',version:1}))
    const [group,plant,other]=companies.map(c=>c.id)
    const edge={owner:group,child:plant,basisPoints:8000}
    const service={id:randomUUID(),company:plant,responsible:group,kind:'service',activity:'Check invoices'}
    const peer={id:randomUUID(),company:other,responsible:plant,kind:'decision',activity:'Decide exceptions'}
    const first=db.saveOwnership({version:0,effective:'2026-01-01',edges:[edge],responsibilities:[service]})
    const current=db.saveOwnership({...first,effective:'2026-05-01',
      edges:[{...edge,basisPoints:5000},{...edge,child:other}],responsibilities:[peer]})
    const prior=db.enterpriseSnapshot(1)
    expect(deriveStructure(prior,current,companies,other).proposed).toBeUndefined()
    expect(deriveStructure(prior,{...current,edges:[{owner:plant,child:group,basisPoints:5000}]},companies,plant).problem)
      .toContain('circular')
    expect(deriveStructure({...prior,responsibilities:undefined},current,companies,plant).proposed?.responsibilities).toEqual([peer])
    const plan=deriveStructure(prior,current,companies,plant)
    expect(plan.differences?.map(d=>d.status)).toEqual(['Changed','Added'])
    expect(db.ownership()).toEqual(current)
    expect(plan.proposed).toMatchObject({version:2,derivedFrom:1,effective:current.effective,
      edges:[{...edge,child:other},edge],responsibilities:[peer,service]})
    expect(()=>db.saveOwnership({...plan.proposed,derivedFrom:2})).toThrow()
    expect(()=>db.saveOwnership({...plan.proposed,effective:first.effective})).toThrow()
    const origin={company:plant,reason:'Retain control after restructuring'}
    expect(()=>db.saveOwnership({...plan.proposed,origin:{...origin,company:other}})).toThrow()
    expect(()=>db.saveOwnership({...plan.proposed,origin:{...origin,reason:'x'.repeat(241)}})).toThrow()
    expect(()=>db.saveOwnership({...current,origin})).toThrow()
    db.saveCompany({...companies[1],name:'New plant'})
    const saved=db.saveOwnership({...plan.proposed,origin})
    expect(saved).not.toHaveProperty('origin')
    expect(saved.version).toBe(3)
    expect(()=>db.saveOwnership(plan.proposed)).toThrow()
    db.close()
    db=new BlueprintStore(path,getSeedBlueprints())
    expect(db.enterpriseSnapshot(3)).toMatchObject(saved)
    expect(db.enterpriseSnapshot(1)).toEqual(prior)
    expect(db.enterpriseSnapshot(2)).toMatchObject(current)
    expect(db.enterpriseSnapshot(3).origin).toEqual({...origin,name:'Plant'})
    expect(db.ownership()).not.toHaveProperty('origin')
    db.close()
    const sql=new DatabaseSync(join(path,'blueprints.sqlite'))
    try{
      sql.prepare('DELETE FROM company_name_history WHERE company=?').run(group)
      sql.prepare('DELETE FROM company_profiles WHERE id=?').run(group)
    }finally{sql.close()}
    db=new BlueprintStore(path,getSeedBlueprints())
    expect(db.enterpriseSnapshot(3).origin).toBeUndefined()
  }finally{db.close();rmSync(path,{recursive:true,force:true})}
})

it('compares enterprise revisions without backdating a rename, correction or legacy save', () => {
  const path=mkdtempSync(join(tmpdir(),'enterprise-history-'))
  let db=new BlueprintStore(path,getSeedBlueprints())
  try {
    const parent=db.saveCompany({name:'Buyer',entity:'',version:1})
    const plant=db.saveCompany({name:'Old Plant',entity:'',version:1})
    const other=db.saveCompany({name:'Other',entity:'',version:1})
    const edge={owner:parent.id,child:plant.id,basisPoints:6000}
    const one=db.saveOwnership({version:0,effective:'2025-03-01',edges:[edge]})
    db.saveCompany({...plant,name:'New Plant'})
    const two=db.saveOwnership({...one,effective:'2025-04-01',responsibilities:[
      {id:randomUUID(),company:plant.id,responsible:parent.id,kind:'service',activity:'Plan production'},
    ]})
    const correction=db.saveOwnership({...two,edges:[{...edge,basisPoints:7500}]})
    expect(()=>db.saveOwnership(two)).toThrow()
    const {names,revisions}=db.enterpriseIndex()
    expect(names.at(-1)).toMatchObject({company:plant.id,prior:'Old Plant',label:'New Plant'})
    expect(revisions).toHaveLength(3)
    expect(effectiveRevision(revisions,'2025-02-01')).toBeUndefined()
    expect(effectiveRevision(revisions,'2025-04-01')?.version).toBe(3)
    expect(visibleRevisions(revisions,'2000-01-01')).toEqual([])
    const a=db.enterpriseSnapshot(1), b=db.enterpriseSnapshot(2), c=db.enterpriseSnapshot(3)
    expect(a.labels[plant.id]).toBe('Old Plant')
    expect(b.labels[plant.id]).toBe('New Plant')
    expect(enterpriseDifferences(a,b).map(r=>r.status)).toEqual(['Label differs','Added'])
    expect(enterpriseDifferences(b,c,parent.id)[0]).toMatchObject({
      status:'Changed',before:{detail:'Buyer owns 60% of New Plant'},after:{detail:'Buyer owns 75% of New Plant'},
    })
    expect(enterpriseDifferences(b,c,other.id)).toEqual([])
    expect(enterpriseDifferences(undefined,a)[0].status).toBe('Recorded')
    expect(()=>db.enterpriseSnapshot(99)).toThrow()
    expect(db.ownership()).toEqual(correction)
    db.close()
    const sql=new DatabaseSync(join(path,'blueprints.sqlite'))
    try {
      sql.exec('DELETE FROM ownership_metadata WHERE version=1')
      sql.prepare('DELETE FROM company_name_history WHERE company=?').run(parent.id)
      sql.prepare('DELETE FROM company_profiles WHERE id=?').run(parent.id)
    } finally { sql.close() }
    db=new BlueprintStore(path,getSeedBlueprints())
    const reopened=db.enterpriseIndex()
    expect(reopened.revisions[0].recorded).toBeNull()
    expect(visibleRevisions(reopened.revisions,'9999-12-31')).toEqual(revisions.slice(1))
    expect(db.enterpriseSnapshot(1).labels[plant.id]).toBe('New Plant (current name)')
    expect(db.enterpriseSnapshot(3)).toMatchObject({edges:[],responsibilities:[],relationshipsComplete:false})
    expect(deriveStructure(db.enterpriseSnapshot(1),correction,[plant,other],plant.id).proposed).toBeUndefined()
    expect(()=>db.saveOwnership({...correction,edges:[],responsibilities:[],derivedFrom:1})).toThrow()
    expect(JSON.stringify([reopened,db.enterpriseSnapshot(3)])).not.toContain('Buyer')
    expect(db.ownership()).toEqual(correction)
  } finally {
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
})

it('compares saved workflow revisions across adopters only with consistent Studio evidence',()=>{
  const path=mkdtempSync(join(tmpdir(),'structure-links-'))
  const db=new BlueprintStore(path,getSeedBlueprints())
  try {
    const [buyer,plant]=['Buyer','Mill'].map(name=>db.saveCompany({name,entity:'',version:1}))
    const source=db.listProcesses().find(p=>p.blueprintId==='invoice-exception-triage')!
    const blueprintVersion=db.getBlueprint(source.blueprintId)!.version
    const processes=[buyer,plant].map(c=>db.adoptProcess({companyId:c.id,companyVersion:1,
      processId:source.id,processVersion:source.version,blueprintVersion,
      owner:c.name+' AP',reviewer:'Controller',metric:'Days',goal:'Resolve promptly',today:'',changes:'',direction:'reduce'}))
    function link(i:number,serviceRevision:string,verified=true,env='a'){
      const p=processes[i]
      const url='https://copilotstudio.microsoft.com/environments/'+env.repeat(8)+'-1234-4567-8123-123456789abc/flows/12345678-1234-4567-8123-123456789abc'
      const updated:typeof p={...p,version:p.version+1,workflows:[{name:'Review '+i,url,blueprintVersion,
        linkedAt:'2026-01-01T00:00:00Z',lifecycle:'published',verification:verified?'service-verified':'user-linked',serviceRevision}]}
      db['database'].prepare('UPDATE process_catalog SET record=? WHERE id=?').run(JSON.stringify(updated),p.id)
      db['appendRevision']('process_revisions',updated,'edit',p.version,'Synthetic link')
      processes[i]=updated
    }
    let version=0
    function capture(){
      const save=db.saveOwnership({version,effective:'2026-04-01',edges:[{owner:buyer.id,child:plant.id,basisPoints:6000}]})
      version=save.version
      return db.enterpriseSnapshot(version)
    }
    link(0,'private-one');link(1,'private-one')
    const first=capture()
    link(0,'private-two')
    const mixed=capture()
    expect(workflowDifferences(first,mixed).map(r=>r.status)).toEqual(['Conflicting records'])
    const conflict=workflowDifferences(first,mixed)[0]
    const byCompany=new Map(conflict.after.map((use,i)=>[use.company,conflict.comparisons[i]]))
    expect(byCompany.get(buyer.id)).toBe('Revision differs from earlier record')
    expect(byCompany.get(plant.id)).toBe('Revision matches earlier record')
    const duplicate=structuredClone(first)
    const links=duplicate.processes![plant.id].items[0].workflows!
    links.push({...links[0]})
    expect(workflowDifferences(duplicate,mixed,plant.id)[0]).toMatchObject({
      status:'Revision unconfirmed',comparisons:['Cannot compare saved revisions']})
    expect(workflowDifferences(first,mixed,plant.id).map(r=>r.status)).toEqual(['Same revision'])
    link(1,'private-two')
    const next=capture()
    const rows=workflowDifferences(first,next)
    expect(rows.map(r=>r.status)).toEqual(['Revision changed'])
    expect(rows[0].after).toHaveLength(2)
    expect(JSON.stringify(rows)).not.toMatch(/private-|copilotstudio|123456789abc/)
    expect(JSON.stringify(workflowDifferences(first,next,buyer.id))).not.toContain('Mill AP')
    link(1,'private-two',false)
    const unverified=workflowDifferences(first,capture())[0]
    expect(unverified.status).toBe('Revision unconfirmed')
    expect(unverified.comparisons).toContain('Cannot compare saved revisions')
    link(1,'private-two',true,'b')
    const moved=capture()
    expect(workflowDifferences(next,moved).find(r=>r.status==='Same revision')).toMatchObject({
      added:0,removed:1,check:false,earlier:expect.arrayContaining(['Link removed','Linked in both designs'])})
    expect(workflowDifferences(next,moved,buyer.id)[0]).toMatchObject({added:0,removed:0,check:false})
    expect(workflowDifferences(next,moved).find(r=>r.status==='Later record only')).toMatchObject({added:1,comparisons:[undefined]})
    const legacy=structuredClone(moved)
    delete legacy.processes![plant.id].items[0].workflows
    expect(workflowDifferences(next,legacy)[0]).toMatchObject({removed:0,check:true})
    expect(workflowDifferences(first,moved).map(r=>r.status).sort()).toEqual(['Later record only','Revision changed'])
  } finally {db.close();rmSync(path,{recursive:true,force:true})}
})

it('compares assignments by step identity and keeps unavailable evidence distinct from an empty design',()=>{
  const agent={key:'a',kind:'agent' as const,label:'Explain',lane:'AP'}
  const statuses=(other:typeof agent[])=>assignmentDifferences([agent],other).map(r=>r.status)
  expect(statuses([{...agent,key:'b'}])).toEqual(['Earlier design only','Later design only'])
  expect(statuses([{...agent,label:'Ask'}])).toEqual(['Step renamed'])
  expect(assignmentDifferences([agent],[{...agent,kind:'approval'}])[0].status).toBe('Step type changed')
  expect(assignmentDifferences(undefined,[agent])[0].status).toBe('Recorded')
  expect(assignmentDifferences([],[agent])[0].status).toBe('Later design only')
})

it('pins participating process owners at each save and withholds inaccessible details',()=>{
  const path=mkdtempSync(join(tmpdir(),'structure-process-'))
  let db=new BlueprintStore(path,getSeedBlueprints())
  try {
    const [buyer,plant,other]=['Buyer','Mill','Outside'].map(name=>db.saveCompany({name,entity:'',version:1}))
    const source=db.listProcesses().find(p=>p.blueprintId==='invoice-exception-triage')!
    const adopt=(companyId:string,owner:string)=>db.adoptProcess({companyId,companyVersion:1,
      processId:source.id,processVersion:source.version,blueprintVersion:db.getBlueprint(source.blueprintId)!.version,
      owner,reviewer:'Controller',metric:'Days',goal:'Resolve promptly',today:'',changes:'',direction:'reduce'})
    const first=adopt(plant.id,'Mill AP')
    adopt(other.id,'Outside AP')
    const one=db.saveOwnership({version:0,effective:'2026-04-01',edges:[{owner:buyer.id,child:plant.id,basisPoints:6000}]})
    const design=db.getBlueprint(first.blueprintId)!
    const agent=design.nodes.find(node=>node.kind==='agent')!
    const originalLane=agent.lane
    agent.lane='Shared services'
    db.saveEditedBlueprint(design)
    const next=db.saveProcess({...first,ownerRole:'Regional AP'})
    adopt(buyer.id,'Central AP')
    const two=db.saveOwnership({...one,edges:[{...one.edges[0],basisPoints:7500}]})
    db.saveProcess({...next,ownerRole:'Future owner'})
    const later=db.getBlueprint(first.blueprintId)!
    later.nodes.find(node=>node.kind==='agent')!.lane='Future team'
    db.saveEditedBlueprint(later)
    db.close()
    db=new BlueprintStore(path,getSeedBlueprints())
    const a=db.enterpriseSnapshot(one.version),b=db.enterpriseSnapshot(two.version)
    const [process]=processDifferences(a,b,plant.id)
    const old=process.before!.assignments!, updated=process.after!.assignments!
    expect(old).toHaveLength(2)
    expect(process.before!.agents).toBe(process.after!.agents)
    expect(assignmentDifferences(old,updated.slice().reverse())).toMatchObject([
      {status:'Role changed',left:{lane:originalLane},right:{lane:'Shared services'}},
      {status:'Unchanged',right:{kind:'approval'}},
    ])
    expect(JSON.stringify([a,b])).not.toMatch(/Future team|invoice-explain|instructions|agentModel|evidenceIds/)
    expect(processDifferences(a,b,plant.id)).toMatchObject([{status:'Changed',before:{owner:'Mill AP'},after:{owner:'Regional AP',metric:'Days'}}])
    expect(processDifferences(a,b,buyer.id)).toMatchObject([{status:'Added to design',after:{owner:'Central AP'}}])
    expect(processDifferences(a,b,other.id)).toEqual([])
    expect(JSON.stringify([a,b])).not.toMatch(/Outside AP|Future owner|copilotstudio|promptText/)
    expect(processDifferences({...a,processes:undefined},b,plant.id)[0].status).toBe('Earlier evidence unavailable')
    db['database'].prepare('DELETE FROM company_adoptions WHERE id=?').run(first.id)
    const restricted=db.enterpriseSnapshot(two.version)
    expect(restricted.processes?.[plant.id]).toEqual({items:[],incomplete:true})
    expect(JSON.stringify(restricted)).not.toMatch(/Regional AP|Mill AP|Shared services/)
    db['database'].exec('DELETE FROM ownership_processes WHERE version=1')
    expect(db.enterpriseSnapshot(one.version).processes).toBeUndefined()
    expect(db.ownership()).toEqual(two)
  } finally {db.close();rmSync(path,{recursive:true,force:true})}
})

it('preserves effective ownership, corrections and independent company data on reopen', () => {
  const path = mkdtempSync(join(tmpdir(), 'ownership-'))
  let db = new BlueprintStore(path, getSeedBlueprints())
  try {
    const companies = ['Parent', 'Target', 'Partner', 'Venture'].map((name) =>
      db.saveCompany({ name, entity: '', version: 1 }),
    )
    const [a, b, c, d] = companies.map((x) => x.id)
    const first = db.saveOwnership({
      version: 0,
      effective: '2026-02-01',
      edges: [{ owner: a, child: b, basisPoints: 8000 }],
    })
    const proposal = {
      ...first,
      effective: '2026-05-01',
      edges: [
        ...first.edges,
        { owner: b, child: d, basisPoints: 5000 },
        { owner: c, child: d, basisPoints: 5000 },
      ],
    }
    const second = db.saveOwnership(proposal)
    expect(() => db.saveOwnership(proposal)).toThrow()
    expect(() =>
      db.saveOwnership({ ...second, effective: '2026-03-01' }),
    ).toThrow()
    for (const [owner, child] of [
      [a, d],
      [b, a],
      [d, a],
      [a, b],
      [c, c],
      [randomUUID(), a],
    ]) {
      expect(() =>
        db.saveOwnership({
          ...second,
          edges: [...second.edges, { owner, child, basisPoints: 1 }],
        }),
      ).toThrow()
    }
    db.close()
    db = new BlueprintStore(path, getSeedBlueprints())
    expect(db.ownership('2026-01-31')).toBeNull()
    expect(db.ownership('2026-04-30')).toEqual(first)
    expect(db.ownership()).toEqual(second)
    const rows = ownershipRows(companies, second.edges)
    expect(rows.filter((r) => !r.reference)).toHaveLength(4)
    expect(rows.filter((r) => r.reference).map((r) => r.company.id)).toEqual([
      d,
    ])
    const scoped = ownershipRows(
      companies.filter((x) => x.id !== b),
      second.edges,
    )
    expect(JSON.stringify(scoped)).not.toContain(b)
    expect(scoped.find((x) => x.company.id === d)?.parents).toHaveLength(1)
    expect(db.saveOwnership({ ...second, edges: first.edges }).version).toBe(3)
    expect(db.ownership('2026-05-01')?.edges).toEqual(first.edges)
    expect(db.directory()).toEqual({ companies, adoptions: [] })
  } finally {
    db.close()
    rmSync(path, { recursive: true, force: true })
  }
})
it('supports same names without an ERP entity and rejects ambiguous labels', () => {
  const path = mkdtempSync(join(tmpdir(), 'companies-'))
  const db = new BlueprintStore(path, getSeedBlueprints())
  try {
    const input = { name: 'Northwind', entity: '', version: 1 }
    const a = db.saveCompany({ ...input, qualifier: 'Canada' })
    const b = db.saveCompany({ ...input, qualifier: 'Europe' })
    expect(a.id).not.toBe(b.id)
    expect(() => db.saveCompany({ ...input, qualifier: ' europe ' })).toThrow()
    expect(() =>
      db.saveCompany({ ...input, name: 'Northwind · Canada' }),
    ).toThrow()
    expect(() => db.saveCompany({ ...a, qualifier: 'Europe' })).toThrow()
    expect(db.directory().companies).toEqual([a, b])
  } finally {
    db.close()
    rmSync(path, { recursive: true, force: true })
  }
})

it('keeps 600 same-named companies distinct in a deep ownership chain', () => {
  const companies = Array.from({ length: 600 }, () => ({
    name: 'Same',
    id: randomUUID(),
    version: 1,
    entity: '',
  }))
  const edges = companies.slice(1).map((c, i) => ({
    owner: companies[i].id,
    child: c.id,
    basisPoints: 10000,
  }))
  expect(ownershipProblem(companies, edges)).toBe('')
  expect(ownershipRows(companies, edges).at(-1)?.depth).toBe(599)
})

it('keeps service and decision assignments independent of ownership and access', () => {
  const path = mkdtempSync(join(tmpdir(), 'operations-'))
  let db = new BlueprintStore(path, getSeedBlueprints())
  try {
    const [parent, partner, venture] = ['Parent', 'Partner', 'Venture'].map(name =>
      db.saveCompany({ name, entity: '', version: 1 }))
    const first = db.saveOwnership({ version: 0, effective: '2026-01-01', edges: [
      {owner: parent.id, child: venture.id, basisPoints: 5000},
      {owner: partner.id, child: venture.id, basisPoints: 5000},
    ] })
    const task = { id: randomUUID(), company: venture.id, responsible: parent.id, kind: 'service', activity: 'Invoice review' }
    const decision = { ...task, id: randomUUID(), responsible: venture.id, kind: 'decision' }
    const reciprocal = { ...task, id: randomUUID(), company: parent.id, responsible: venture.id, activity: 'Reporting' }
    const responsibilities = [task, decision, reciprocal]
    const second = db.saveOwnership({ ...first, effective: '2026-03-01', responsibilities })
    expect(second.edges).toEqual(first.edges)
    for (const bad of [
      { ...task, activity: '' }, { ...task, responsible: randomUUID() },
      { ...task, company: partner.id }, { ...task, kind: 'grant' }, { ...task, canPublish: true },
    ]) expect(() => db.saveOwnership({ ...second, responsibilities: [bad] })).toThrow()
    expect(() => db.saveOwnership({ ...second, responsibilities: [task, { ...task, id: randomUUID(), activity: ' INVOICE REVIEW ' }] })).toThrow()
    expect(() => db.saveOwnership({ ...second, responsibilities: [task, { ...decision, id: task.id }] })).toThrow()
    const third = db.saveOwnership({ version: second.version, effective: '2026-04-01', edges: [] })
    expect(() => db.saveOwnership({ ...second, responsibilities: [] })).toThrow()
    db.close()
    db = new BlueprintStore(path, getSeedBlueprints())
    expect(db.ownership('2026-02-01')).toEqual(first)
    expect(db.ownership('2026-03-01')).toEqual(second)
    expect(db.ownership()?.responsibilities).toEqual(responsibilities)
    expect(visibleResponsibilities([partner, venture], responsibilities)).toEqual([decision])
    expect(visibleResponsibilities([parent, partner], responsibilities)).toEqual([])
    expect(db.directory().adoptions).toEqual([])
    expect(db.saveOwnership({ ...third, responsibilities: [] }).responsibilities).toEqual([])
  } finally {
    db.close()
    rmSync(path, { recursive: true, force: true })
  }
})
