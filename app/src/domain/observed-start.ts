import { z } from 'zod'
import { fixedInterval, intervals } from './reconciliation'
import type { WorkflowStart } from './workflow-start'

const count = z.int().min(0).max(1000)
export const observedStart = z.strictObject({
  checkedAt:z.iso.datetime(),
  kind:z.enum(['manual','event','finance','schedule','agent','unknown']),
  interval:z.enum(intervals).optional(),
  scheduleLimits:z.array(z.enum(['Time zone','Calendar','Start time','Trigger conditions','Other settings'])).max(5).optional(),
  agents:count,financeReads:count,erpMcp:count,
})
export type ObservedStart = z.infer<typeof observedStart>

// A transient comparison for a linked workflow, never part of an imported snapshot.
const field = z.enum(['Same','Different','Missing','Review'])
export const linkedStart = observedStart.extend({
  financeComparison:z.strictObject({
    version:z.int().positive(), instance:field, category:field, event:field, company:field,
    limits:z.array(z.enum(['Trigger conditions','Batch splitting','Runtime settings','Additional parameters','Other settings'])).max(5).optional(),
  }).optional(),
})
export type LinkedStart = z.infer<typeof linkedStart>

export function financeVerdict(result:LinkedStart['financeComparison'],version:number) {
  if(result?.version!==version) return 'Finance settings unavailable. Refresh the process and check the linked revision.'
  const fields=[result.instance,result.category,result.event,result.company]
  if(result.company==='Different') return 'Different legal entity. Check the intended company in Studio.'
  if(fields.includes('Different')) return 'Finance event settings differ. Check the subscription in Studio.'
  if(fields.some(field=>field!=='Same')) return 'Finance settings need review. Check missing or dynamic values in Studio.'
  return 'Four settings match. Confirm eligibility and delivery in Studio.'
}

export function compareStart(observed:ObservedStart, kind:WorkflowStart['kind']|'manual'|undefined, plan?:WorkflowStart) {
  if (!kind) return 'No start recorded.'
  if (observed.kind==='unknown') return 'Cannot compare this trigger.'
  if (observed.kind!==kind) return 'Different trigger type.'
  const expected = fixedInterval(plan)
  if (expected && observed.interval && expected!==observed.interval) return 'Same type, different interval.'
  if (plan?.kind==='schedule' && observed.kind==='schedule') {
    if (!expected || !observed.interval) return 'Schedule found. Compare timing in Studio.'
    if (observed.scheduleLimits?.length) return 'Interval matches. Review timing and eligibility in Studio.'
    return 'Trigger type and interval match.'
  }
  return 'Trigger type matches.'
}
