import { z } from 'zod'

const label = z.string().max(160).regex(/\S/)
const common = { caseKey: label }
export const workflowStart = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('event'), ...common, connector: label, event: label, filter: label }),
  z.strictObject({ kind: z.literal('finance'), ...common, category: label, event: label, company: label }),
  z.strictObject({ kind: z.literal('schedule'), ...common, frequency: label, zone: label, checkpoint: label }),
  z.strictObject({ kind: z.literal('agent'), ...common, caller: label, inputs: label, response: label }),
])
export type WorkflowStart = z.infer<typeof workflowStart>
export const starts = {
  manual: 'Manual rehearsal',
  event: 'Connector event',
  finance: 'F&O business event',
  schedule: 'Schedule',
  agent: 'Agent call',
}

export function startSummary(plan: WorkflowStart) {
  const fields = (() => {
    switch (plan.kind) {
      case 'event': return [plan.connector, plan.event, plan.filter]
      case 'finance': return [plan.category, plan.event, plan.company]
      case 'schedule': return [plan.frequency, plan.zone, plan.checkpoint]
      case 'agent': return [plan.caller, plan.inputs, plan.response]
    }
  })()
  return [starts[plan.kind], ...fields, 'Case key · ' + plan.caseKey].join(' · ')
}

export const startBlock = 'This start is a design proposal. Studio delivery currently requires a manual rehearsal. Save a separate manual revision to rehearse.'
