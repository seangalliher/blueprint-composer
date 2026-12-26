import { z } from 'zod'
import { fixedInterval, intervals } from './reconciliation'
import type { WorkflowStart } from './workflow-start'

const count = z.int().min(0).max(1000)
export const observedStart = z.strictObject({
  checkedAt:z.iso.datetime(),
  kind:z.enum(['manual','event','finance','schedule','agent','unknown']),
  interval:z.enum(intervals).optional(),
  agents:count,financeReads:count,erpMcp:count,
})
export type ObservedStart = z.infer<typeof observedStart>

export function compareStart(observed:ObservedStart, kind:WorkflowStart['kind']|'manual'|undefined, plan?:WorkflowStart) {
  if (!kind) return 'No start recorded.'
  if (observed.kind==='unknown') return 'Cannot compare this trigger.'
  if (observed.kind!==kind) return 'Different trigger type.'
  const expected = fixedInterval(plan)
  if (expected && observed.interval) return expected===observed.interval ?
    'Trigger type and interval match.' : 'Same type, different interval.'
  return 'Trigger type matches.'
}
