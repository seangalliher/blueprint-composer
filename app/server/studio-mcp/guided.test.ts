import { expect, it } from 'vitest'
import { duplicateEvidence, pilotGrants } from './guided.js'
import { StudioPolicy, approvedPublishGrants } from './policy.js'

it('limits the guided session to disable and keeps normal sessions unchanged', () => {
  const name = 'manage_workflows'
  const tool = { name, inputSchema: {} }
  const guided = new StudioPolicy(pilotGrants)
  for (const enabled of [true, undefined, 'false', null, 0, false]) {
    const args = { action: 'set_enabled', parameters: { enabled } }
    expect(guided.decide(name, tool, args).allowed).toBe(enabled === false)
    expect(new StudioPolicy(approvedPublishGrants).decide(name, tool, args).allowed).toBe(false)
  }
  for (const action of ['delete', 'update']) expect(guided.decide(name, tool, { action }).allowed).toBe(false)
})

it('only claims prevention with explicit run evidence', () => {
  const evidence = ['Existing', 'Already_recorded', 'Approval', 'Create_note'].map((actionName, i) => ({
    actionName, status: i < 2 ? 'Succeeded' : 'Skipped',
  }))
  expect(duplicateEvidence(evidence)).toBe(true)
  for (const item of evidence) {
    expect(duplicateEvidence(evidence.filter(x => x !== item))).toBe(false)
    expect(duplicateEvidence(evidence.map(x => x === item ? { ...x, status: 'Failed' } : x))).toBe(false)
  }
})
