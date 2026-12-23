import { it, expect, vi } from 'vitest'
import { previewGrouping, sameGrouping, reviewGrouping } from './process-preview.js'
const environment = '10000000-0000-4000-8000-000000000001'
const other = '20000000-0000-4000-8000-000000000002'
const workflow = {
  environment,
  status: 'verified',
  revision: 'a1',
  steps: ['collect'],
  reference: { kind: 'Workflow', id: other },
}
const agent = {
  environment,
  status: 'verified',
  revision: 'b1',
  steps: ['explain'],
  reference: { kind: 'Agent', schemaName: 'sample_explainer' },
}
const fixture = {
  environment,
  environmentType: 'Sandbox',
  companyId: 'demo',
  processId: 'ap',
  processRevision: 3,
  blueprintId: 'inv',
  blueprintRevision: 2,
  displayName: 'AP review',
  name: 'Vendor invoice exception resolution',
  goal: 'Prepare evidence for a human decision.',
  steps: [
    { id: 'collect', label: 'Read receipts', mode: 'automated' },
    { id: 'explain', label: 'Explain variance', mode: 'assisted' },
    { id: 'review', label: 'Approve draft', mode: 'manual' },
  ],
  assets: [workflow, agent],
}
it('previews only references, never enables default publish, and detects scope changes', () => {
  const reviewed = previewGrouping(fixture)
  expect(reviewed.draft.publish).toBe(false)
  expect(reviewed.draft.definition.assets).toEqual([workflow.reference, agent.reference])
  expect(reviewed.draft.definition.steps[2]).not.toHaveProperty('assets')
  expect(sameGrouping(reviewed, structuredClone(fixture))).toBe(true)
  for (const change of [
    { blueprintRevision: 4 },
    { goal: 'Changed goal' },
    { assets: [workflow, { ...agent, revision: 'b2' }] },
  ])
    expect(sameGrouping(reviewed, { ...fixture, ...change })).toBe(false)
  reviewed.draft.publish = true
  expect(sameGrouping(reviewed, fixture)).toBe(false)
})
it('rejects unsafe or ambiguous groupings', () => {
  for (const change of [
    { environmentType: 'Production' },
    { publish: true },
    { workIqSources: [] },
    { steps: [...fixture.steps, fixture.steps[0]] },
    { displayName: 'x'.repeat(31) },
    { assets: [agent] },
    { assets: [agent, workflow, agent] },
    ...[
      { environment: other },
      { status: 'planned' },
      { steps: ['missing'] },
      { steps: ['review'] },
      { steps: ['collect', 'collect'] },
      { reference: { kind: 'Workflow', id: 'unknown' } },
    ].map((delta) => ({ assets: [{ ...workflow, ...delta }, agent] })),
  ])
    expect(() => previewGrouping({ ...fixture, ...change })).toThrow()
})

it('confirms one unpublished draft with an isolated company scope', () => {
  const review = reviewGrouping(fixture, 'session')
  const confirmation = { id: review.id, confirmed: true }
  const draft = review.confirm(confirmation, 'session', fixture)
  expect(draft).toEqual(previewGrouping(fixture).draft)
  expect(JSON.stringify(draft)).not.toContain('companyId')
  expect(() => review.confirm(confirmation, 'session', fixture)).toThrow('consumed')
})

it('invalidates a review after any mismatch, refusal or timeout', () => {
  vi.useFakeTimers()
  try {
    for (const mismatch of [
      { answer: { confirmed: false } },
      { answer: { id: 'different' } },
      { answer: { publish: true } },
      { session: 'another-session' },
      { delta: { companyId: 'other' } },
      { delta: { processRevision: 4 } },
      { delta: { assets: [workflow, { ...agent, revision: 'b2' }] } },
      { elapsed: 180000 },
      { elapsed: -1 },
    ]) {
      const review = reviewGrouping(fixture, 'session')
      const answer = { id: review.id, confirmed: true }
      vi.setSystemTime(Date.now() + (mismatch.elapsed ?? 0))
      expect(() =>
        review.confirm({ ...answer, ...mismatch.answer }, mismatch.session ?? 'session', {
          ...fixture,
          ...mismatch.delta,
        }),
      ).toThrow()
      expect(() => review.confirm(answer, 'session', fixture)).toThrow('consumed')
    }
  } finally {
    vi.useRealTimers()
  }
})
