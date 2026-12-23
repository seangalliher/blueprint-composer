import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from '../store.js'
import { recoverGrouping, reviewForCreation } from './process-recovery.js'
import { it, expect, vi } from 'vitest'
import { compareSavedProcess } from './grouping.js'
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

it('keeps an interrupted reservation through restart and requires an exact, single-use readback', () => {
  const dir = mkdtempSync(join(tmpdir(), 'composer-recovery-'))
  let db = new BlueprintStore(dir, [])
  const reserve = (input = fixture) => {
    const review = reviewForCreation(db, input, 'session')
    return review.reserve({ id: review.id, confirmed: true }, 'session', input)
  }
  try {
    const refused = reviewForCreation(db, fixture, 'session')
    expect(() => refused.reserve({ id: refused.id, confirmed: false }, 'session', fixture)).toThrow()
    expect(recoverGrouping(db, fixture, 'session')).toBeUndefined()
    const { displayName, definition, publish } = reserve()
    expect(publish).toBe(false)
    const saved = { displayName, definition, agentId: other, revision: 'read-1' }
    db.close()
    db = new BlueprintStore(dir, [])
    expect(() => reserve()).toThrow()
    for (const change of [{ companyId: 'different' }, { processRevision: 5 }, { displayName: 'Changed' }]) {
      const modified = { ...fixture, ...change }
      expect(() => reserve(modified)).toThrow()
      expect(recoverGrouping(db, modified, 'session', saved)).toEqual({ state: 'pending', sameScope: false })
    }
    const pending = recoverGrouping(db, fixture, 'session', saved)
    const token = pending && 'challenge' in pending ? pending.challenge : undefined
    expect(token).toBeTruthy()
    expect(() => recoverGrouping(db, fixture, 'different', saved, token)).toThrow()
    for (const row of [undefined, { ...saved, agentId: environment }, { ...saved, revision: 'read-2' },
      { ...saved, definition: { ...definition, assets: [workflow.reference] } },
      { ...saved, definition: { ...definition, extra: 'not reviewed' } }, { ...saved, revision: ' ' },
      { ...saved, definition: { ...definition, goal: 'Other' } }])
      expect(() => recoverGrouping(db, fixture, 'session', row, token)).toThrow()
    expect(recoverGrouping(db, fixture, 'session', saved, token)).toMatchObject({ state: 'verified' })
    db.close()
    db = new BlueprintStore(dir, [])
    expect(() => reserve()).toThrow()
    expect(() => recoverGrouping(db, fixture, 'session', saved, token)).toThrow()
    expect(recoverGrouping(db, fixture, 'new session', saved)).toMatchObject({ currentMatch: true })
    expect(recoverGrouping(db, fixture, 'session', { ...saved, revision: 'read-2' })).toMatchObject({ currentMatch: false })
    const rows = db['database'].prepare('SELECT * FROM studio_grouping_intents').all()
    expect(rows).toHaveLength(1)
    for (const text of [displayName, environment, other, fixture.goal, 'sample_explainer', 'session', 'read-1'])
      expect(JSON.stringify(rows)).not.toContain(text)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('distinguishes additions from changed values without certifying or disclosing service fields', () => {
  const { draft } = previewGrouping(fixture)
  const saved = { ...structuredClone(draft), revision: 'r1' }
  expect(compareSavedProcess(draft, saved)).not.toHaveProperty('details')
  Object.assign(saved.definition, { PRIVATE_NAME: 'PRIVATE_VALUE' })
  Object.assign(saved.definition.steps[0], { PRIVATE_NAME: 'PRIVATE_VALUE' })
  Object.assign(saved.definition.assets[0], { PRIVATE_NAME: 'PRIVATE_VALUE' })
  const report = compareSavedProcess(draft, saved)
  expect(report).toMatchObject({ structure: false, references: false,
    details: { additionsOnly: true, referencesPreserved: true } })
  expect(JSON.stringify(report)).not.toContain('PRIVATE')
  saved.definition.steps[0].label = 'PRIVATE_LABEL'
  saved.definition.assets.reverse()
  const changed = compareSavedProcess(draft, saved)
  expect(changed.details).toMatchObject({ additionsOnly: false, referencesPreserved: false,
    changedFields: expect.arrayContaining([{ position: 1, fields: ['label'] }]) })
  expect(JSON.stringify(changed)).not.toContain('PRIVATE')
})
