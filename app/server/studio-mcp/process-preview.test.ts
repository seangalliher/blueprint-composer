import { it, expect } from 'vitest'
import { previewGrouping, sameGrouping } from './process-preview.js'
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
