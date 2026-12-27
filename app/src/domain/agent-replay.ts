import { validStartCount, workflowStart, type WorkflowStart } from './workflow-start'

type Call = Extract<WorkflowStart, { kind: 'agent' }>
export const retryCases = [
  'Same request',
  'Access revoked',
  'Different caller',
  'Different company',
  'Changed inputs',
  'Missing case key',
  'Completion unknown',
] as const
type RetryCase = (typeof retryCases)[number]

// Model a read-only status lookup with a single atomic reservation. A retry
// first rechecks the caller and scope, even when the answer is cached.
export function replayCall(plan: Call, seconds: string, retry: string, scenario: RetryCase) {
  if (
    !workflowStart.safeParse(plan).success ||
    !plan.executionRole ||
    !plan.permissionRule ||
    !plan.deadline ||
    !plan.timeout
  )
    return { error: 'Complete the agent start fields and all four operating decisions to try this example.' }
  if ((scenario !== 'Completion unknown' && !validStartCount(seconds)) || !validStartCount(retry))
    return { error: 'Use whole seconds from 1 to 999,999.' }
  const deadline = Number(plan.deadline)
  const finished = Number(seconds)
  const again = Number(retry)
  const unknown = scenario === 'Completion unknown'
  const onTime = !unknown && finished <= deadline
  const original = { at: onTime ? finished : deadline, answer: onTime ? 'Return status' : plan.timeout }
  const initial = {
    caller: plan.caller,
    role: plan.executionRole,
    company: 'NORTH',
    key: 'REQ-42',
    inputs: 'INV-42',
    access: true,
  }
  const second = { ...initial }
  switch (scenario) {
    case 'Access revoked':
      second.access = false
      break
    case 'Different caller':
      second.caller += ' (unrecognized)'
      break
    case 'Different company':
      second.company = 'SOUTH'
      break
    case 'Missing case key':
      second.key = ''
      break
    case 'Changed inputs':
      second.inputs = 'INV-99'
      break
  }
  const answer = (() => {
    if (second.caller !== initial.caller) return 'Reject the unrecognized caller.'
    if (second.company !== initial.company) return 'Reject the company outside the permitted scope.'
    if (!second.access || second.role !== initial.role) return 'Deny access before reading the case.'
    if (!second.key) return 'Reject the request without a case key.'
    if (second.inputs !== initial.inputs) return 'Stop for review. The same key carries different inputs.'
    if (unknown) return 'Check the original run before trying again. No result is confirmed.'
    return again < finished ? 'Report that work is in progress.' : 'Reuse the confirmed status.'
  })()
  return { original, again, answer, onTime, finished: unknown ? null : finished }
}
