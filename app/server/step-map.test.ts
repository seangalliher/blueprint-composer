import { expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { initialLinks, inspectLinks, validLinks } from '../src/domain/step-map.js'

const seeds = getSeedBlueprints()
const source = seeds.find((b) => b.id === 'invoice-exception-triage')!
it('keeps control gaps visible after splits, merges and lost or altered sources', () => {
  const target = structuredClone(source)
  target.version++
  const approval = target.nodes.find((n) => n.kind === 'approval')!
  const links = initialLinks(source, target)
  const check = () =>
    inspectLinks(source, target, links).forward.find((x) => x.step.id === approval.id)!.concerns
  expect(check()).toEqual([])
  const evidence = target.sources.find((s) => approval.evidenceIds.includes(s.id))!
  evidence.text += ' changed'
  expect(check()).toContain('Evidence missing or changed')
  const other = target.nodes.find((n) => n.kind === 'agent')!
  links.push({ from: approval.id, to: other.id }, { from: other.id, to: approval.id })
  expect(validLinks(source, target, links)).toBe(true)
  expect(check()).toContain('Split or combined control')
  approval.lane = 'Unassigned'
  expect(check()).toContain('Missing owner')
  expect(check()).toContain('Control owner changed')
  target.edges.find((e) => e.from === approval.id)!.label = 'Bypass'
  expect(check()).toContain('Decision routes changed')
  links.splice(
    links.findIndex((l) => l.from === approval.id && l.to === approval.id),
    1,
  )
  expect(check()).toContain('Control type missing')
  const removed = inspectLinks(
    source,
    target,
    links.filter((l) => l.from !== approval.id && l.to !== approval.id),
  )
  expect(removed.forward.find((r) => r.step.id === approval.id)?.concerns).toContain('Unmapped control')
  expect(removed.added).toContain(approval)
})
it('traces instruction, model and responsibility changes without relying on step names',()=>{
  const target=structuredClone(source)
  const agent=target.nodes.find(n=>n.kind==='agent')!
  const links=initialLinks(source,target)
  const check=()=>inspectLinks(source,target,links).forward.find(r=>r.step.id===agent.id)!.concerns
  expect(check()).toEqual([])
  agent.instructions+=' Ask the owner to verify the receipt.'
  expect(check()).toEqual(['Agent instructions changed'])
  agent.agentModel={mode:'selected',complexity:'high',modelId:'synthetic-model'}
  expect(check()).toContain('Agent model settings changed')
  agent.lane='Regional controller'
  expect(check()).toContain('Agent owner changed')
  agent.kind='action'
  expect(check()).toContain('Agent replaced or removed')
})

it('checks evidence on every successor approval and the original source location',()=>{
  const target=structuredClone(source)
  const step=target.nodes.find(n=>n.kind==='approval')!
  const links=initialLinks(source,target)
  const check=()=>inspectLinks(source,target,links).forward.find(r=>r.step.id===step.id)!.concerns
  const original=target.sources.find(s=>step.evidenceIds.includes(s.id))!
  original.structure={format:'pdf',records:[{position:'Page 2',text:original.text}]}
  expect(check()).toContain('Evidence missing or changed')
  delete original.structure
  const second={...step,id:'second',evidenceIds:[] as string[]}
  target.nodes.push(second)
  links.push({from:step.id,to:second.id})
  expect(check()).toContain('Evidence missing or changed')
  second.evidenceIds=step.evidenceIds.slice()
  expect(check()).not.toContain('Evidence missing or changed')
})

it('retains local mappings and refuses stale or cross-company submissions', () => {
  const path = mkdtempSync(join(tmpdir(), 'step-map-'))
  let db = new BlueprintStore(path, seeds)
  try {
    const shared = db.listProcesses().find((p) => p.blueprintId === source.id)!
    const adopt = (name: string) => {
      const c = db.saveCompany({ name, entity: '', version: 1 })
      return db.adoptProcess({
        companyId: c.id,
        companyVersion: 1,
        processId: shared.id,
        processVersion: shared.version,
        blueprintVersion: source.version,
        owner: 'AP',
        reviewer: 'Controller',
        metric: 'Days',
        direction: 'reduce',
        goal: 'Shorten review',
        today: 'Manual',
        changes: 'Investigate',
      })
    }
    const p = adopt('Parent'),
      q = adopt('Acquisition')
    const edit = (id: string) => {
      const b = db.getBlueprint(id)!
      db.saveEditedBlueprint({
        ...b,
        reviewStatus: 'draft',
        nodes: b.nodes.map((n, i) => (i ? n : { ...n, label: n.label + ' updated' })),
      })
    }
    edit(p.blueprintId)
    edit(q.blueprintId)
    const view = db.stepMap(p.id)
    const links = initialLinks(view.before, view.after)
    const payload = {
      processVersion: p.version,
      company: view.company,
      blueprint: p.blueprintId,
      from: 1,
      to: 2,
      previous: 0,
      reason: 'Same intake',
      links,
    }
    const save = (patch: object) => db.saveStepMap(p.id, { ...payload, ...patch })
    expect(() => db.saveStepMap(q.id, payload)).toThrow()
    for (const patch of [
      { company: '' },
      { processVersion: p.version + 1 },
      { reason: '  ' },
      { links: [...links, links[0]] },
      { links: [{ from: 'invalid', to: links[0].to }] },
    ])
      expect(() => save(patch)).toThrow()
    expect(save({}).history).toHaveLength(1)
    expect(() => save({})).toThrow()
    expect(
      save({ previous: 1, links: links.slice(1), reason: 'Remove intake link' }).history,
    ).toHaveLength(2)
    edit(p.blueprintId)
    expect(() => save({ previous: 2 })).toThrow()
    db.close()
    db = new BlueprintStore(path, seeds)
    expect(db.stepMap(p.id).history).toEqual([])
    expect(db.stepMap(q.id).history).toEqual([])
    expect(db.stepMap(p.id, 1, 2).history.map((h) => h.reason)).toEqual([
      'Remove intake link',
      'Same intake',
    ])
  } finally {
    db.close()
    rmSync(path, { recursive: true, force: true })
  }
})
