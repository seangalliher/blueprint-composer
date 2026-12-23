import { expect, it } from 'vitest'
import {
  createSampleAgentInventoryFixture,
  projectAgentInventory,
  sampleAgentInventorySourceIds,
} from './agent-inventory'
import { reviewRuntime, type RuntimeReviewInput } from './runtime-review'

const now = '2026-09-11T12:00:00.000Z'
const view = projectAgentInventory(
  [createSampleAgentInventoryFixture()],
  {
    workspaceId: 'workspace',
    processId: 'invoice',
    principal: { id: 'human', kind: 'human', authentication: 'isolated-local' },
    sourceIds: sampleAgentInventorySourceIds(),
  },
  now,
)
function input(): RuntimeReviewInput {
  const scope = {
    tenant: 'fixture:tenant-alpha',
    environment: 'fixture:sandbox',
    company: 'fixture:acquired',
    workspace: 'workspace',
  }
  const agent = {
    kind: 'agent' as const,
    owner: 'fixture:owner',
    runtime: 'fixture:runtime-one',
    revision: '1',
    useCase: 'Invoice review',
  }
  return {
    scope,
    plan: {
      processId: 'invoice',
      processVersion: 1,
      blueprintId: 'match',
      blueprintVersion: 2,
      version: 3,
      objective: 'Resolve exceptions faster',
      metric: 'Review minutes',
      capability: 'AP',
      direction: 'reduce',
      period: 'Quarter',
      target: 10,
      assignments: [
        {
          stepId: 'explain',
          owner: 'AP lead',
          authority: 'Read only',
          contribution: 'Explain mismatches',
          budget: 5,
          quality: 'Cite evidence',
          escalation: 'Controller',
        },
      ],
    },
    bindings: [{ ...agent, step: 'explain', pin: view.agents[0].pin }],
    snapshot: {
      scope,
      complete: true,
      periodStart: '2026-09-01T00:00:00.000Z',
      observedAt: now,
      validUntil: '2026-09-12T12:00:00.000Z',
      assets: [{ ...agent, lifecycle: 'enabled', access: 'read', sessions: 0 }],
    },
  }
}
it('links a specific mandate to its pinned instance without inferring value or authorization', () => {
  const report = reviewRuntime(input(), view, now)
  expect(report.rows[0]).toMatchObject({ issues: [], sessions: 0, mandate: { authority: 'Read only' } })
  expect(report.attributedValue).toBeNull()
  expect(report.executionAuthorized).toBe(false)
})
it('explains drift, gaps, conflicting ownership and orphan candidates by kind', () => {
  const s = input()
  s.bindings.push({ ...s.bindings[0], owner: 'fixture:other', step: 'another' })
  const a = s.snapshot.assets[0]
  Object.assign(a, { revision: '2', useCase: 'Other', lifecycle: 'disabled' })
  s.snapshot.assets.push(
    { ...a, kind: 'app' },
    { ...a, kind: 'skill', access: 'denied' },
    { ...a, kind: 'workflow' },
  )
  const r = reviewRuntime(s, view, now)
  expect(r.rows[0].issues).toEqual(
    expect.arrayContaining([
      'Revision drift',
      'Review use case',
      'Conflicting accountable owners',
      'Disabled',
    ]),
  )
  expect(r.unmapped.map((x) => x.kind)).toEqual(['app', 'workflow'])
  expect(r.rows[1].issues).toContain('Incomplete agent mandate')
  s.bindings = []
  expect(reviewRuntime(s, view, now).unbound).toEqual(['explain'])
})
it('rejects scope confusion and withholds expired, duplicate or denied activity', () => {
  const s = input()
  s.snapshot.scope = { ...s.scope, environment: 'fixture:other' }
  expect(() => reviewRuntime(s, view, now)).toThrow('Scope mismatch')
  s.snapshot.scope = s.scope
  expect(reviewRuntime(s, view, s.snapshot.validUntil).rows[0].sessions).toBeUndefined()
  s.snapshot.assets.push({ ...s.snapshot.assets[0] })
  expect(reviewRuntime(s, view, now).rows[0].issues).toContain('Ambiguous runtime records')
  s.snapshot.assets.forEach((x) => (x.access = 'denied'))
  s.snapshot.complete = false
  const r = reviewRuntime(s, { ...view, agents: [] }, now)
  expect(r.rows[0].sessions).toBeUndefined()
  expect(r.rows[0].issues).toContain('Registry evidence missing or ambiguous')
  expect(r.unmapped).toEqual([])
})

it('distinguishes an unknown session count from zero and checks exact registry pins', () => {
  const s = input()
  delete s.snapshot.assets[0].sessions
  s.bindings[0].pin = view.agents[1].pin
  const report = reviewRuntime(s, view, now)
  expect(report.rows[0].issues).toEqual(expect.arrayContaining(['Usage unknown', 'Recheck registry version']))
  s.snapshot.periodStart = now
  expect(() => reviewRuntime(s, view, now)).toThrow('Invalid activity window')
})
