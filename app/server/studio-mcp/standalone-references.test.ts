import { expect, it } from 'vitest'
import { linkedAvailability, standaloneReferences } from './standalone-references.js'

const local = [
  { id: 'one', label: 'Check' },
  { id: 'two', label: 'Review' },
]
const first = { kind: 'Agent', schemaName: 'private_bot' }
const second = { kind: 'Agent', agentId: 'abcdef12-2345-4678-9123-123456789012' }
const workflow = { kind: 'Workflow', id: 'another' }
const saved = {
  schemaVersion: '1.0',
  assets: [workflow, first, second],
  steps: [
    { ...local[1], assets: [second] },
    { ...local[0], assets: [first, workflow] },
    { id: 'extra', label: 'private', assets: [first] },
  ],
}
it('maps moved steps by unique identifier and label and returns only ordinals', () => {
  const result = standaloneReferences(saved, local)
  expect(result).toEqual({
    unresolved: false,
    agents: [
      { number: 1, positions: [{ saved: 2, local: 1 }, { saved: 3 }] },
      { number: 2, positions: [{ saved: 1, local: 2 }] },
    ],
  })
  expect(standaloneReferences({ ...saved, assets: [workflow], steps: local }, local)).toBeUndefined()
})
it('keeps unused references separate and never guesses from duplicate IDs or changed labels', () => {
  const steps = [
    { ...local[0], assets: [first] },
    local[0],
    { ...local[1], label: 'changed', assets: [first] },
  ]
  expect(standaloneReferences({ ...saved, steps }, local)).toEqual({
    unresolved: false,
    agents: [
      { number: 1, positions: [{ saved: 1 }, { saved: 3 }] },
      { number: 2, positions: [] },
    ],
  })
})
it('withholds mappings on ambiguous, missing or malformed links', () => {
  const unknown = { unresolved: true, agents: [] }
  for (const assets of [
    [first, first],
    [first, { ...first, schemaName: 'PRIVATE_BOT' }],
    [{ ...first, ...second }],
    [{ kind: 'Agent' }],
    [second],
  ]) {
    expect(standaloneReferences({ ...saved, assets }, local)).toEqual(unknown)
  }
  for (const assets of [
    null,
    'bad',
    [null],
    [first, first],
    [{ kind: 'Agent', schemaName: 'other' }],
    Array(13).fill(first),
  ]) {
    expect(standaloneReferences({ ...saved, steps: [{ ...local[0], assets }] }, local)).toEqual(unknown)
  }
  expect(standaloneReferences({ ...saved, schemaVersion: 'unknown' }, local)).toEqual(unknown)
})

it('joins live statuses by typed identity in saved order and never assumes absence means deleted', () => {
  const flow = { kind: 'Workflow', id: second.agentId }
  const saved = { schemaVersion: '1.0', assets: [first, second, flow] }
  const active = { ...first, status: 'ok' }
  expect(linkedAvailability(saved, [{ ...flow, status: 'dangling' }, active])).toEqual({
    agents: ['ok', 'unknown'], workflows: ['dangling'],
  })
  for (const row of [{ unread: true }, { status: 'private' }, { schemaName: 'PRIVATE_BOT' }])
    expect(linkedAvailability(saved, [{ ...active, ...row }])?.agents[0]).toBe('unknown')
  expect(linkedAvailability(saved, [active, active])?.agents[0]).toBe('unknown')
  expect(linkedAvailability(saved, [{ ...first, status: 'noAccess' }])?.agents[0]).toBe('noAccess')
  expect(linkedAvailability(saved, [{ ...first, status: 'notPublished' }])?.agents[0]).toBe('notPublished')
  expect(linkedAvailability(saved, undefined)).toBeNull()
  expect(linkedAvailability(saved, [{ ...active, agentId: second.agentId }])).toBeNull()
  expect(linkedAvailability({ ...saved, assets: [first, first] }, [active])).toBeNull()
})
