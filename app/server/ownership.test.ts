import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { ownershipRows, ownershipProblem, visibleResponsibilities } from '../src/domain/ownership.js'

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
