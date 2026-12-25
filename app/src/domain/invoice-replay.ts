import type { Blueprint } from './contracts'
import type { Collection } from './collections'
import { roles, type Mode } from './invoice-redesign'
export const cases = [
  'Matched',
  'Short receipt',
  'Missing evidence',
  'Duplicate',
  'Rejected',
  'Timed out',
] as const
export type Scenario = (typeof cases)[number]
export const defaults = { staff: 2, ahead: 4, hourly: 60, agentCost: 0.5, preventMinutes: 2 }
export function replay(base: Blueprint, mode: Mode, scenario: Scenario, options = defaults, c?: Collection, quantities = { ordered:10, received:8 }) {
  const r = roles(base, c)
  if (!r) throw Error('Requires invoice steps')
  const { staff, ahead, hourly, agentCost, preventMinutes } = options
  if (
    !Object.values(options).every((n) => Number.isFinite(n) && n >= 0 && n <= 100000) ||
    !Number.isInteger(staff) ||
    staff < 1 ||
    !Number.isInteger(ahead)
  )
    throw Error('Invalid assumptions')
  const frames: {
    id: string
    title: string
    minutes: number
    queue: number
    cost: number
    waiting: number
    failure: boolean
  }[] = []
  let minutes = 0,
    queue = 0,
    cost = 0,
    waiting = 0
  const stage = (id: string, title: string, touch = 0, wait = 0, charge = 0, failure = false) => {
    minutes += touch
    queue += wait
    cost += (touch * hourly) / 60 + charge
    frames.push({ id, title, minutes, queue, cost, waiting, failure })
  }
  stage(r.trigger.id, mode === 'Prevention' ? 'Delivery recorded' : 'Invoice received')
  if (mode === 'Prevention') {
    stage('early-order', 'Read order and receipt in parallel', preventMinutes)
    stage('early-receipt', 'Confirm received quantity from the same parallel check')
    if (scenario === 'Short receipt' || scenario === 'Missing evidence') {
      stage(
        'early-gate',
        scenario === 'Short receipt' ? quantities.received + ' received against ' + quantities.ordered + ' ordered' : 'Receipt unavailable',
        0,
        0,
        0,
        true,
      )
      stage(r.stop.id, 'Invoice exception prevented · Receiving must resolve the hold', 3)
      return frames
    }
    stage('early-gate', 'Receipt agrees · wait for invoice')
  }
  stage(r.read.id, 'Review the invoice, order and receipt', mode === 'Manual' ? 4 : 1)
  stage(r.check.id, 'Check for a duplicate note')
  if (scenario === 'Duplicate') {
    stage(r.stop.id, 'Duplicate stopped · no second note', 0, 0, 0, true)
    return frames
  }
  if (scenario === 'Missing evidence') {
    stage(r.stop.id, 'Evidence missing · refer to Receiving', 3, 0, 0, true)
    return frames
  }
  stage(
    r.agent.id,
    scenario === 'Short receipt' ? 'Investigate the shortage of ' + (quantities.ordered - quantities.received) + ' units' : 'Prepare the variance explanation',
    mode === 'Manual' ? 6 : 1,
    0,
    mode === 'Manual' ? 0 : agentCost,
  )
  if (mode === 'Manual') stage('manual-copy', 'Copy findings into review packet', 2)
  waiting = ahead
  stage(r.approval.id, 'Queue for an AP reviewer')
  const wait = Math.floor(ahead / staff) * 4
  const rounds = Math.floor(ahead / staff)
  const stride = Math.max(1, Math.ceil(rounds / 8))
  for (let i = stride; i < rounds; i += stride) {
    waiting = ahead - i * staff
    stage(r.approval.id, 'Reviewers clear earlier cases', 0, stride * 4)
  }
  const remaining = wait - queue
  waiting = 0
  if (scenario === 'Timed out') {
    stage(r.stop.id, 'Review timed out · escalate without a note', 0, remaining + 60, 0, true)
    return frames
  }
  stage(r.approval.id, 'AP reviewer checks the evidence', 4, remaining)
  if (scenario === 'Rejected' || scenario === 'Short receipt')
    stage(
      r.stop.id,
      scenario === 'Rejected'
        ? 'Rejected · retain the original record'
        : 'Hold for Receiving · do not draft a note',
      0,
      0,
      0,
      true,
    )
  else
    stage(
      base.edges.find((e) => e.from === r.approval.id && e.to !== r.stop.id)?.to ?? r.approval.id,
      'Approved for a draft only',
    )
  return frames
}
