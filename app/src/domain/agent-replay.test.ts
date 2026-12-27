import { expect, it } from 'vitest'
import { replayCall } from './agent-replay'

const plan = {
  kind: 'agent',
  caller: 'Purchasing',
  inputs: 'Invoice number',
  response: 'Status',
  caseKey: 'Company and invoice',
  executionRole: 'Reviewer',
  permissionRule: 'May read North',
  deadline: '30',
  timeout: 'Return pending status',
} as const

it('distinguishes a caller timeout from an unsuccessful workflow', () => {
  for (const timeout of ['Return pending status', 'Return a failure', 'Escalate for review'] as const) {
    const call = { ...plan, timeout }
    expect(replayCall(call, '45', '31', 'Same request')).toMatchObject({
      original: { at: 30, answer: timeout },
      again: 31,
      answer: 'Report that work is in progress.',
      finished: 45,
    })
    expect(replayCall(call, '45', '45', 'Same request').answer).toBe('Reuse the confirmed status.')
  }
  expect(replayCall(plan, '30', '5', 'Same request')).toMatchObject({
    original: { at: 30, answer: 'Return status' },
    onTime: true,
    answer: 'Report that work is in progress.',
  })
})

it('rechecks authorization before returning an existing response and never guesses a lost result', () => {
  for (const scenario of [
    'Access revoked',
    'Different company',
    'Different caller',
    'Missing case key',
    'Changed inputs',
  ] as const) {
    expect(replayCall(plan, '10', '60', scenario).answer).toMatch(/^(Deny|Reject|Stop)/)
  }
  expect(replayCall(plan, '10', '60', 'Completion unknown')).toMatchObject({
    finished: null,
    onTime: false,
    original: { at: 30, answer: plan.timeout },
  })
})

it('does not infer role, permission, deadline, caller, key or timing', () => {
  for (const key of Object.keys(plan)) {
    expect(replayCall({ ...plan, [key]: '' }, '45', '60', 'Same request').error).toBeTruthy()
  }
  for (const invalid of ['0', '1.5', '1e2', '1000000', '']) {
    expect(replayCall(plan, invalid, '1', 'Same request').error).toBeTruthy()
    expect(replayCall(plan, '1', invalid, 'Same request').error).toBeTruthy()
  }
})
