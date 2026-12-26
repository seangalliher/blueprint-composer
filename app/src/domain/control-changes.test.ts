import { expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { controlChanges } from './control-changes'
import { sharedRevisionReview } from './approval-regression'
import { controlLoss } from './invoice-redesign'

const saved = getSeedBlueprints().find(b => b.id === 'invoice-exception-triage')!
it('requires attention when a referenced source disappears or is detached', () => {
  const draft = structuredClone(saved)
  const review = draft.nodes.find(n => n.kind === 'approval')!
  const key = review.evidenceIds[0]
  const result = () => controlChanges(saved, draft).find(row => row.id === review.id)
  draft.sources = draft.sources.filter(s => s.id !== key)
  expect(result()?.warning).toContain('Missing control evidence')
  expect(result()?.changes).toContainEqual(expect.objectContaining({proposed:'Missing source'}))
  review.evidenceIds = review.evidenceIds.filter(id => id !== key)
  expect(result()?.warning).toContain('Required evidence removed')
  review.lane = 'Unassigned'
  expect(result()?.warning).toContain('Assign a control owner')
})

it('does not report shared policy text as matched against a different local source', () => {
  const latest = structuredClone(saved)
  latest.version++
  const review = latest.nodes.find(n => n.kind === 'approval')!
  const policy = latest.sources.find(s => s.id === review.evidenceIds[0])!
  policy.text += ' Revised policy'
  const local = structuredClone(saved)
  const check = () => sharedRevisionReview(saved, latest, local, saved)?.changes.find(r => r.id === review.id)
  local.nodes.find(n => n.id === review.id)!.evidenceIds = ['substitute']
  local.sources.push({...policy, id:'substitute', text:'Local draft'})
  expect(check()?.status).toBe('Both designs changed')
  expect(check()?.remaining).toContain('Evidence')
  expect(JSON.stringify(check())).not.toContain('Local draft')
  expect(sharedRevisionReview(saved,latest,latest,saved)?.changes.find(r=>r.id===review.id)?.status)
    .toBe('Shared changes matched')
})

it('isolates control edits and ignores ordering and unrelated edits', () => {
  const draft = structuredClone(saved)
  draft.edges.reverse()
  draft.nodes.find(n => n.kind === 'read')!.description = 'Read invoice'
  expect(controlChanges(saved, draft)).toEqual([])
  const review = draft.nodes.find(n => n.kind === 'approval')!
  const old = review.lane
  review.lane = 'Unassigned'
  draft.edges.find(e => e.from === review.id)!.label = 'Hold'
  expect(controlChanges(saved, draft)).toMatchObject([{
    id:review.id, warning:'Assign a control owner',
    changes:[{field:'Owner',saved:old,proposed:'Unassigned'},{field:'Routes'}],
  }])
  draft.edges.find(e => e.to === review.id)!.from = 'different'
  expect(controlChanges(saved, draft).find(r => r.id === review.id)?.changes)
    .toContainEqual(expect.objectContaining({field:'Entry paths'}))
  draft.nodes = draft.nodes.filter(n => n !== review)
  expect(controlChanges(saved, draft).find(r => r.id === review.id)).toMatchObject({present:false,warning:'Control removed'})
})
it('flags changes behind a retained reference without duplicating source text', () => {
  const draft = structuredClone(saved)
  const review = draft.nodes.find(n => n.kind === 'approval')!
  const policy = draft.sources.find(s => s.id === review.evidenceIds[0])!
  policy.text += ' Revised terms for testing'
  const result = controlChanges(saved,draft)
  expect(result.find(r => r.id === review.id)?.changes[0].field).toBe('Source revised')
  expect(JSON.stringify(result)).not.toContain('Revised terms for testing')
  expect(controlLoss(saved,draft)).toContain('Control evidence revised · ' + review.label)
})
