import { z } from 'zod'
import { bpcMetadataSchema } from './bpc-taxonomy'
import type { Blueprint } from './contracts'

const identifier = z.string().trim().min(1).max(160).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/)
const text = z.string().trim().min(1).max(500)
const workflowPath = /^\/environments\/([a-f0-9-]{36})\/flows\/([a-f0-9-]{36})$/i
const guid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

export function studioWorkflowIdentity(value: string): { environmentId: string; workflowId: string } | undefined {
  try {
    const url = new URL(value)
    const match = workflowPath.exec(url.pathname)
    if (url.protocol !== 'https:' || !['copilotstudio.microsoft.com', 'copilotstudio.preview.microsoft.com'].includes(url.hostname)
      || url.port || url.username || url.password || url.search || url.hash || !match || !guid.test(match[1]) || !guid.test(match[2])) return undefined
    return { environmentId: match[1].toLowerCase(), workflowId: match[2].toLowerCase() }
  } catch { return undefined }
}

export const workflowContextSchema = z.strictObject({
  stepId: text.optional(),
  trigger: z.enum(['manual', 'event', 'finance', 'schedule', 'agent']).optional(),
  startDetail: text.optional(),
  caller: text.optional(),
  app: text.optional(),
  cowork: text.optional(),
  agent: text.optional(),
  skill: text.optional(),
})
export type WorkflowContext = z.infer<typeof workflowContextSchema>

export const workflowLinkSchema = z.strictObject({
  name: text,
  url: z.string().max(500).refine(value => Boolean(studioWorkflowIdentity(value)), 'Use the canonical Copilot Studio workflow URL.'),
  blueprintVersion: z.number().int().positive(),
  linkedAt: z.iso.datetime(),
  context: workflowContextSchema.optional(),
  lifecycle: z.enum(['draft', 'published', 'unknown']),
  verification: z.enum(['user-linked', 'browser-verified', 'service-verified']),
  serviceRevision: z.string().trim().min(1).max(160).optional(),
  ownedFieldsHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
})

export const procedureContextSchema = z.strictObject({
  businessArea: text,
  ownerRole: text,
  outcome: z.strictObject({
    description: text,
    metric: text,
    direction: z.enum(['reduce', 'increase', 'maintain']),
  }),
})
export type ProcedureContext = z.infer<typeof procedureContextSchema>
export const procedureDefaults: ProcedureContext = {
  businessArea: 'Unclassified',
  ownerRole: 'Process owner',
  outcome: { description: 'Review the imported procedure', metric: 'Cycle time', direction: 'reduce' },
}

export const managedProcessSchema = z.strictObject({
  id: identifier,
  version: z.number().int().positive(),
  name: text,
  businessArea: procedureContextSchema.shape.businessArea,
  ownerRole: procedureContextSchema.shape.ownerRole,
  blueprintId: identifier,
  outcome: procedureContextSchema.shape.outcome,
  bpc: bpcMetadataSchema.optional(),
  workflows: z.array(workflowLinkSchema).max(30),
}).superRefine((record, context) => {
  if(record.workflows.some(w=>w.context?.caller && w.context.trigger!=='agent'))
    context.addIssue({code:'custom',path:['workflows'],message:'An initiating agent requires an agent trigger.'})
  const identities = record.workflows.map(workflow => {
    const identity = studioWorkflowIdentity(workflow.url)
    return identity && `${identity.environmentId}/${identity.workflowId}`
  }).filter(Boolean)
  if (new Set(identities).size !== identities.length) context.addIssue({ code: 'custom', path: ['workflows'], message: 'A workflow can be linked only once to this process.' })
})

export type ManagedProcess = z.infer<typeof managedProcessSchema>
export type WorkflowLink = z.infer<typeof workflowLinkSchema>

export function workflowAlignment(blueprint: Blueprint | undefined, workflow: WorkflowLink): 'current' | 'blueprint-changed' | 'blueprint-unavailable' {
  if (!blueprint) return 'blueprint-unavailable'
  return blueprint.version === workflow.blueprintVersion ? 'current' : 'blueprint-changed'
}

export function initialProcessCatalog(blueprints: Blueprint[]): ManagedProcess[] {
  const definitions = [
    { blueprintId: 'quality-hold-recovery', businessArea: 'Plan to produce', ownerRole: 'Supply chain operations', description: 'Protect customer commitments when a quality incident interrupts supply.', metric: 'Time from verified quality incident to reviewed recovery plan', direction: 'reduce' as const },
    { blueprintId: 'invoice-exception-triage', businessArea: 'Source to pay', ownerRole: 'Accounts payable', description: 'Resolve invoice exceptions consistently with the right evidence and approval.', metric: 'Time from exception receipt to a review-ready resolution brief', direction: 'reduce' as const },
    { blueprintId: 'employee-equipment-request', businessArea: 'Hire to retire', ownerRole: 'Workplace services', description: 'Prepare complete equipment requests for the right reviewer.', metric: 'Percentage of requests complete at first review', direction: 'increase' as const },
  ]
  return definitions.flatMap(definition => {
    const blueprint = blueprints.find(candidate => candidate.id === definition.blueprintId)
    return blueprint ? [{
      id: `process-${blueprint.id}`, version: 1, name: blueprint.name,
      blueprintId: blueprint.id, businessArea: definition.businessArea, ownerRole: definition.ownerRole,
      outcome: { description: definition.description, metric: definition.metric, direction: definition.direction },
      ...(blueprint.bpc ? { bpc: blueprint.bpc } : {}),
      workflows: [],
    }] : []
  })
}