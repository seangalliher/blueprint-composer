import { z } from 'zod'
import type { Blueprint } from './contracts'

export const collectionKey = 'x-pbc-collection-v1'
const name = z.string().trim().min(1).max(100)
const text = z.string().trim().min(1).max(1200)
const step = z.string().min(1).max(200)
const kind = z.enum(['company', 'process', 'workflow', 'app', 'agent', 'skill', 'businessSkill'])
type Kind = z.infer<typeof kind>
const base = { name, purpose: text, requires: z.array(kind).max(6) }
const quantity = z.int().min(0).max(1000000)
// Slots are unique within the collection and pinned to the same revision.
// V1 uses one native blueprint as the workflow graph and one app screen.
export const collectionSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,79}$/),
  revision: z.int().positive(),
  name,
  assets: z.strictObject({
    company: z.strictObject({
      ...base,
      source: z.enum(['manual', 'dynamics365']),
      inputs: z.array(name).min(1).max(12),
    }),
    process: z.strictObject({ ...base, metric: text, objective: text }),
    workflow: z.strictObject({
      ...base,
      target: z.literal('Copilot Studio'),
      reviewStep: step,
      reviewer: name,
      policy: text,
    }),
    app: z.strictObject({
      ...base,
      ownerRole: name.optional(),
      target: z.literal('Copilot Studio Apps'),
      screen: z.literal('invoice-review'),
      reviewStep: step,
      fields: z.tuple([z.literal('ordered'), z.literal('received'), z.literal('invoiced')]),
      actions: z.tuple([z.literal('Keep draft'), z.literal('Return for investigation')]),
    }),
    agent: z.strictObject({ ...base, agentStep: step, instructions: text }),
    skill: z.strictObject({ ...base, ruleStep: step, prompt: text }),
    businessSkill: z.strictObject({
      ...base,
      readStep: step,
      access: z.literal('read-only'),
      procedure: text,
    }),
  }),
  cases: z
    .array(
      z.strictObject({
        name,
        ordered: quantity,
        received: quantity,
        invoiced: quantity,
        expected: z.enum(['match', 'investigate']),
      }),
    )
    .min(1)
    .max(30),
})
export type Collection = z.infer<typeof collectionSchema>
const required: Record<Kind, Kind[]> = {
  process: ['workflow'],
  workflow: ['app', 'agent'],
  app: ['company'],
  agent: ['skill'],
  skill: ['businessSkill'],
  businessSkill: ['company'],
  company: [],
}
export function validateCollection(c: Collection, b: Blueprint) {
  const visiting = new Set<Kind>()
  function visit(k: Kind) {
    if (visiting.has(k)) throw Error('Circular collection dependency')
    visiting.add(k)
    const refs = c.assets[k].requires
    if (new Set(refs).size !== refs.length || required[k].some((r) => !refs.includes(r)))
      throw Error('Incomplete or duplicate collection dependencies')
    refs.forEach(visit)
    visiting.delete(k)
  }
  visit('process')
  const { app, workflow, agent, skill, businessSkill } = c.assets
  const bound = (id: string, type: string) => b.nodes.some((n) => n.id === id && n.kind === type)
  if (
    app.reviewStep !== workflow.reviewStep ||
    !bound(app.reviewStep, 'approval') ||
    !bound(agent.agentStep, 'agent') ||
    !bound(skill.ruleStep, 'rule') ||
    !bound(businessSkill.readStep, 'read')
  )
    throw Error('Missing or incompatible collection step')
}

export function rebaseCollection(source: Collection, ids: Map<string, string>) {
  const c = structuredClone(source)
  const { app, workflow, agent, skill, businessSkill } = c.assets
  function resolve(id: string) {
    const next = ids.get(id)
    if (!next) throw Error('A required collection step was removed')
    return next
  }
  app.reviewStep = resolve(app.reviewStep)
  workflow.reviewStep = resolve(workflow.reviewStep)
  agent.agentStep = resolve(agent.agentStep)
  skill.ruleStep = resolve(skill.ruleStep)
  businessSkill.readStep = resolve(businessSkill.readStep)
  return c
}

export function matchInvoice(row: Collection['cases'][number]) {
  return row.invoiced === row.ordered && row.received === row.ordered ? 'match' : 'investigate'
}

export function invoiceCollection(): Collection {
  return {
    id: 'vendor-invoice-exceptions',
    revision: 1,
    name: 'Vendor invoice exceptions',
    assets: {
      process: {
        name: 'Resolve vendor invoice exceptions',
        purpose: 'Resolve discrepancies before payment and retain an explanation.',
        requires: ['workflow'],
        metric: 'Minutes per review',
        objective: 'Reduce review time while keeping every resolution under human control.',
      },
      company: {
        name: 'Accounts payable team',
        purpose:
          'Provide purchasing and receiving evidence. Connect Dynamics 365 Finance locally or supply records manually.',
        requires: [],
        source: 'manual',
        inputs: ['Vendor invoice', 'Purchase order', 'Goods receipts'],
      },
      workflow: {
        name: 'Invoice review',
        purpose: 'Follow the process diagram from evidence checks to a reviewed draft or escalation.',
        requires: ['app', 'agent'],
        target: 'Copilot Studio',
        reviewStep: 'invoice-approval',
        reviewer: 'AP owner',
        policy:
          'Require a person to review the evidence and proposed note. Return incomplete cases for investigation. Never post or pay.',
      },
      app: {
        name: 'Invoice Exception Workbench',
        purpose: 'Compare the three quantities and decide whether to retain the resolution draft.',
        requires: ['company'],
        target: 'Copilot Studio Apps',
        screen: 'invoice-review',
        reviewStep: 'invoice-approval',
        fields: ['ordered', 'received', 'invoiced'],
        actions: ['Keep draft', 'Return for investigation'],
      },
      agent: {
        name: 'Invoice investigator',
        purpose: 'Help the reviewer understand the mismatch.',
        requires: ['skill'],
        agentStep: 'invoice-explain',
        instructions:
          'Cite the invoice, order and receipts. Separate confirmed discrepancies from missing information. Suggest a next step and draft a note for review.',
      },
      skill: {
        name: 'Three-way matching',
        purpose: 'Compare invoice lines with purchase orders and receipts.',
        requires: ['businessSkill'],
        ruleStep: 'invoice-check',
        prompt:
          'Group receipts by order line and unit. Compare ordered, received and invoiced quantities. Flag missing records and differences. Check duplicates and price variance separately. Return evidence for each exception.',
      },
      businessSkill: {
        name: 'Retrieve invoice evidence',
        purpose: 'Gather records in one company scope.',
        requires: ['company'],
        readStep: 'invoice-evidence',
        access: 'read-only',
        procedure:
          'Look up the invoice and purchase order by company and reference. Read all related receipt lines. Return quantities, units, prices and record references. Stop on ambiguous matches.',
      },
    },
    cases: [
      { name: 'Short delivery', ordered: 10, received: 8, invoiced: 10, expected: 'investigate' },
      { name: 'Complete delivery', ordered: 10, received: 10, invoiced: 10, expected: 'match' },
      { name: 'Overbilling', ordered: 10, received: 10, invoiced: 12, expected: 'investigate' },
    ],
  }
}
