import type { Collection } from './collections.js'
import { procedureCategory } from './procedure-category.js'
import { z } from 'zod'
import type { Blueprint, ProcessNode } from './contracts'
import { executionPlan, type Cadence } from './execution-plan.js'
export const methods = [
  'Person',
  'Rule',
  'Cowork recipe',
  'Skill',
  'Business skill',
  'App',
  'Workflow',
  'Workflow + inline agent',
  'Workflow + reusable agent',
] as const
export type Method = (typeof methods)[number]
const id = z.string().trim().min(1).max(300)
export const cadence = z.enum(['One case', 'Recurring'])
export const lookupContract = z.strictObject({
  workflow: id,
  revision: id,
  inputs: id,
  returns: id,
  access: z.literal('read-only'),
  onFailure: z.literal('human review'),
})
export type LookupContract = z.infer<typeof lookupContract>
export const decision = z
  .object({
    node: id,
    method: z.enum(methods),
    owner: id,
    reason: z.string().trim().min(1).max(700),
    reference: z.string().trim().max(300),
    checked: z.boolean(),
    lookup: lookupContract.optional(),
  })
  .strict()
  .refine((d) => !d.lookup || d.method === 'Workflow + reusable agent')
export type Decision = z.infer<typeof decision>
export const change = z.strictObject({
  process: id,
  processVersion: z.int().positive(),
  blueprint: id,
  blueprintVersion: z.int().positive(),
  cadence,
  previous: z.int().nonnegative(),
  node: id,
  choice: decision.nullable(),
})
export type SavedDecision = Decision & {
  processVersion: number
  blueprintVersion: number
  kind: ProcessNode['kind']
}
export type Plan = {
  process: string
  processVersion: number
  blueprint: string
  blueprintVersion: number
  cadence: Cadence
  revision: number
  choices: SavedDecision[]
}

export function candidates(
  n: ProcessNode,
  preferred: string,
  hasEvidence: boolean,
  conserve = false,
) {
  const control = ['approval', 'action'].includes(n.kind)
  const rule =
    !n.evidenceIds.includes('local-parser-policy') &&
    ['rule', 'decision'].includes(n.kind)
  const first =
    control || n.evidenceIds.includes('local-parser-policy') || !hasEvidence
      ? 'Person'
      : rule
        ? 'Rule'
        : preferred === 'Cowork'
          ? 'Cowork recipe'
          : preferred
  return methods
    .map((method) => {
      const human = method === 'Person'
      const blocked =
        (!human && control) ||
        (!human && rule && !['Rule', 'Workflow'].includes(method))
      const assist = [
        'Skill',
        'Business skill',
        'Cowork recipe',
        'Workflow + inline agent',
        'Workflow + reusable agent',
      ].includes(method)
      const fit = blocked
        ? 99
        : method === first
          ? 0
          : human
            ? 1
            : !hasEvidence && assist
              ? 8
              : method === 'Workflow'
                ? 2
                : method === 'App'
                  ? 4
                  : method === 'Rule'
                    ? 5
                    : 3
      // Compare model calls qualitatively. Do not infer financial savings.
      const rank = fit + (conserve && assist && !blocked ? 6 : 0)
      const cost = human
        ? 'Staff time'
        : assist
          ? 'Model usage varies by host and context'
          : method === 'App'
            ? 'App licensing and maintenance'
            : 'Workflow and connector usage'
      const reason = blocked
        ? 'Requires a person or an explicit control.'
        : human
          ? 'Keep the judgment with an accountable owner.'
          : method === 'Rule'
            ? 'Use explicit inputs and repeatable criteria.'
            : method === 'App'
              ? 'Give a person a screen to inspect or correct records.'
              : method === 'Skill'
                ? 'Reuse written instructions with supplied evidence.'
                : method === 'Business skill'
                  ? 'Use a reviewed procedure and authorized business data.'
                  : method === 'Cowork recipe'
                    ? 'Supervise a single case with a reusable prompt.'
                    : method === 'Workflow'
                      ? 'Use for predictable routing and integrations.'
                      : method === 'Workflow + reusable agent'
                        ? 'Call an independently maintained agent. Specify the evidence it can request and where control returns.'
                        : 'Scope model judgment to one bounded workflow step.'
      return { method, blocked, rank, cost, reason }
    })
    .sort((a, b) => a.rank - b.rank)
}

export function planRows(
  b: Blueprint,
  owner: string,
  mode: Cadence,
  plan?: Plan,
  conserve = false,
  collection?: Collection,
) {
  const byId = new Map(b.sources.map((s) => [s.id, s]))
  return executionPlan(b, owner, mode, collection).map((row) => {
    const n = row.node
    const evidence = n.evidenceIds
      .map((id) => byId.get(id))
      .filter((s) => s !== undefined)
      .filter((s) => s.id !== 'local-parser-policy' && !!s.text.trim())
    const missing =
      !evidence.length ||
      n.id === 'unstructured-review' ||
      n.id.startsWith('review-source-')
    const category = procedureCategory(n, byId)
    const allocationNode =
      category === 'Approval'
        ? { ...n, kind: 'approval' as const }
        : category === 'Rule'
          ? {
              ...n,
              kind: 'rule' as const,
              evidenceIds: n.evidenceIds.filter(
                (id) => id !== 'local-parser-policy',
              ),
            }
          : n
    const choices = candidates(allocationNode, row.method, !missing, conserve)
    const selected = plan?.choices.find((c) => c.node === n.id)
    const method = selected?.method ?? choices[0].method
    const { connector, mapping } = guidance(n, method, row.invoiceEvidence)
    return {
      ...row,
      reason:
        conserve && choices[0].method === 'Person' && row.method !== 'Person'
          ? 'A person can check the evidence without a model call. Compare staff time before adopting this choice.'
          : row.reason,
      category,
      preferred: row.method,
      selected,
      choices,
      method,
      missing,
      evidence,
      connector,
      mapping,
    }
  })
}

export function guidance(n: ProcessNode, method: Method, invoice = n.id === 'invoice-evidence' || n.id === 'invoice-explain') {
  const connector =
    method === 'Person' || method === 'Rule'
      ? 'No automatic connection'
      : invoice
        ? 'Dynamics 365 Finance · read-only invoice, order and receipt access'
        : 'Confirm the system of record and the minimum read permissions'
  const mapping =
    method === 'Person'
      ? 'Record review outside the draft unless a human approval is explicitly wired.'
      : method === 'Workflow + reusable agent'
        ? 'Design only. Verify the agent, its workflow dependencies and their permissions separately in Studio.'
        : method === 'Workflow + inline agent' && n.kind === 'agent'
          ? 'The compiler uses the existing agent instructions. Validate its tools in Studio.'
          : method === 'Workflow' || method === 'Rule'
            ? 'Check the actual routes and conditions in the compiled draft.'
            : 'Planning reference only. This choice is not automatically bound in Studio.'
  return { connector, mapping }
}
