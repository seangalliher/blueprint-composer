import { expect, it } from 'vitest'
import { getSeedBlueprints } from '../domain/seeds'
import { invoiceCollection, validateCollection } from '../domain/collections'
import { modelApprovals } from '../domain/procedure-approvals'
import { parseRequirementDocument,validateBlueprint } from '../domain/blueprint'
import { insertStep, laneLayout, participation, updateStep, cardWidth, cardHeight } from './swimlanes'

const b = getSeedBlueprints().find((n) => n.id === 'invoice-exception-triage')!
it('maps every starter role, preserves branch labels and separates tasks', () => {
  for (const design of getSeedBlueprints()) {
    const g = laneLayout(design)
    expect(g.roles.length).toBe(new Set(design.nodes.map((n) => n.lane)).size)
    expect(g.routes.map((r) => r.label)).toEqual(design.edges.map((e) => e.label))
    for (const [id, p] of g.positions) {
      expect(g.roles[p.row]).toBe(design.nodes.find((n) => n.id === id)?.lane)
      for (const [other, q] of g.positions)
        if (other !== id) {
          expect(Math.abs(p.x - q.x) >= cardWidth || Math.abs(p.y - q.y) >= cardHeight).toBe(true)
        }
    }
  }
})
it('fits the invoice on a laptop without shrinking its labels or merging the outcomes', () => {
  for (const size of [755, 850, 1180, 1480]) {
    const graph = laneLayout(b, size)
    expect(graph.width).toBeLessThanOrEqual(size)
    expect(graph.height).toBeLessThanOrEqual(536)
    expect(graph.taskWidth).toBeGreaterThanOrEqual(168)
    const check = graph.positions.get('invoice-approval')!
    const routes = graph.routes.filter((e) => e.from === 'invoice-approval')
    expect(routes.find((r) => r.label === 'Approved')!.labelX).toBeGreaterThan(check.x)
    expect(routes.find((r) => r.label !== 'Approved')!.labelX).toBeLessThan(check.x)
  }
})
it('keeps the two process owner exits distinct on a procedure preview', () => {
  const draft = parseRequirementDocument('Returns', '| Step | Action | Role |\n|---|---|---|\n| 1 | Check receipt | Clerk |\n| 2 | Decide | Manager |')
  for (const size of [320, 850, 1280]) {
    const graph = laneLayout(draft,size)
    const owner = graph.positions.get('document-approval')!
    const exits = graph.routes.filter(e=>e.from==='document-approval')
    expect(exits).toHaveLength(2)
    expect(exits[0].labelY).not.toBe(exits[1].labelY)
    const horizontal = exits.find(e=>e.labelY===owner.y)!
    expect(horizontal.labelX).toBeGreaterThan(owner.x + graph.taskWidth/2 + 77)
    expect(horizontal.path).toContain(' '+owner.y+' H ')
  }
})
it('keeps the owner approval label on its own return path after a manager check',()=>{
  const parsed=parseRequirementDocument('Returns','| Step | Classification | Action | Role | Source excerpt |\n|---|---|---|---|---|\n| 1 | Task | Check | Clerk | Check |\n| 2 | Approval | Decide | Manager | Decide |')
  const draft=modelApprovals(parsed,[{step:2,role:'Manager',action:'Decide'}])!
  for(const width of [320,850,1280]){
    const graph=laneLayout(draft,width)
    const owner=graph.positions.get('document-approval')!
    const retained=graph.positions.get('document-end')!
    const approved=graph.routes.find(r=>r.id==='review-approved')!
    expect(approved.labelX).toBeGreaterThan(owner.x)
    expect(approved.labelX).toBeLessThan((owner.x+retained.x)/2)
  }
})
it('only identifies an app at its mapped approval and separates advice from automation', () => {
  const c = invoiceCollection()
  expect(participation(b).get('invoice-approval')?.tags).toEqual(['People'])
  expect(participation(b, c).get('invoice-approval')?.tags).toEqual(['People', 'Apps'])
  expect(participation(b, c).get('invoice-explain')?.tags).toEqual(['Agents', 'Workflows'])
  expect(participation(b, c, 'One case').get('invoice-explain')?.tags).toEqual(['People', 'Agents'])
})
it('inserts on one approval branch, preserves bindings and keeps mandatory checks', () => {
  const approved = b.edges.find((e) => e.label === 'Approved')!
  const edit = updateStep(b, 'invoice-approval', { lane: 'Controller' })
  const inserted = insertStep(edit, approved.id, {
    ...b.nodes.find((n) => n.kind === 'read')!,
    id: 'recheck',
  })
  expect(inserted.edges.find((e) => e.id === approved.id)).toEqual({ ...approved, to: 'recheck' })
  expect(validateBlueprint(inserted).valid).toBe(true)
  expect(() => validateCollection(invoiceCollection(), inserted)).not.toThrow()
  expect(b.nodes.find((n) => n.id === 'invoice-approval')?.lane).not.toBe('Controller')
  expect(
    validateBlueprint({
      ...inserted,
      edges: [...inserted.edges, { id: 'bypass', from: 'invoice-event', to: approved.to }],
    }).valid,
  ).toBe(false)
})
