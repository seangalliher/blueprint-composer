import { expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { effectiveRevision, enterpriseDifferences, processDifferences, visibleRevisions } from '../src/domain/enterprise-history.js'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { ownershipRows, ownershipProblem, visibleResponsibilities } from '../src/domain/ownership.js'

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
    expect(db.enterpriseSnapshot(3)).toMatchObject({edges:[],responsibilities:[]})
    expect(JSON.stringify([reopened,db.enterpriseSnapshot(3)])).not.toContain('Buyer')
    expect(db.ownership()).toEqual(correction)
  } finally {
    db.close()
    rmSync(path,{recursive:true,force:true})
  }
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
    const next=db.saveProcess({...first,ownerRole:'Regional AP'})
    adopt(buyer.id,'Central AP')
    const two=db.saveOwnership({...one,edges:[{...one.edges[0],basisPoints:7500}]})
    db.saveProcess({...next,ownerRole:'Future owner'})
    db.close()
    db=new BlueprintStore(path,getSeedBlueprints())
    const a=db.enterpriseSnapshot(one.version),b=db.enterpriseSnapshot(two.version)
    expect(processDifferences(a,b,plant.id)).toMatchObject([{status:'Changed',before:{owner:'Mill AP'},after:{owner:'Regional AP',metric:'Days'}}])
    expect(processDifferences(a,b,buyer.id)).toMatchObject([{status:'Added to design',after:{owner:'Central AP'}}])
    expect(processDifferences(a,b,other.id)).toEqual([])
    expect(JSON.stringify([a,b])).not.toMatch(/Outside AP|Future owner|copilotstudio|promptText/)
    expect(processDifferences({...a,processes:undefined},b,plant.id)[0].status).toBe('Earlier evidence unavailable')
    db['database'].prepare('DELETE FROM company_adoptions WHERE id=?').run(first.id)
    const restricted=db.enterpriseSnapshot(two.version)
    expect(restricted.processes?.[plant.id]).toEqual({items:[],incomplete:true})
    expect(JSON.stringify(restricted)).not.toMatch(/Regional AP|Mill AP/)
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
