import { procedureCategory } from './procedure-category.js'
import { z } from 'zod'
import type { Blueprint } from './contracts'
import type { StudioDraftPlan } from './studio-draft'
import { invoicePricePolicy } from './invoice-price.js'

export const coverageSchema = z.array(
  z.object({
    id: z.string(),
    status: z.enum([
      'Manual start',
      'Agent review',
      'Price rule',
      'Review check',
      'Missing',
      'Goal',
    ]),
    behavior: z.string(),
  }),
)

/** Describe the validated MCP review plan. A diagram label is never evidence of execution. */
export function studioCoverage(
  blueprint: Blueprint,
  plan: StudioDraftPlan,
): z.infer<typeof coverageSchema> {
  if (
    plan.blueprintId !== blueprint.id ||
    plan.blueprintVersion !== blueprint.version
  )
    throw new Error('The workflow plan belongs to another blueprint revision.')
  const sources = new Map(blueprint.sources.map((s) => [s.id, s]))
  const decisions = new Map(plan.decisions?.map((d) => [d.sourceNodeId, d]))
  const agents = new Map(plan.agents.map((a, i) => [a.sourceNodeId, i + 1]))
  return blueprint.nodes.map((n) => {
    const id = n.id
    const agent = agents.get(id)
    if (n.kind === 'trigger')
      return {
        id,
        status: 'Manual start',
        behavior: 'A person supplies Case details. No automatic trigger.',
      }
    if (n.kind === 'end')
      return {
        id,
        status: 'Goal',
        behavior: 'The draft does not verify this business outcome.',
      }
    if (n.kind === 'agent' && agent)
      return {
        id,
        status: 'Agent review',
        behavior:
          'Review ' +
          agent +
          ' uses supplied information. No tools or authority to act.',
      }
    const d = decisions.get(id)
    if (n.kind === 'decision' && d) {
      if (d.rule) {
        const { percent, lineCents } = invoicePricePolicy(
          d.rule === 'invoice-line-strict-v1',
        )
        return {
          id,
          status: 'Price rule',
          behavior:
            'Checks supplied USD line data, prior posting and quantity. Flags price differences above ' +
            percent +
            '% or $' +
            (lineCents / 100).toFixed(2) +
            ' per line. No Finance lookup.',
        }
      }
      const check = d.afterAgentSourceNodeId
        ? 'Checks whether review ' +
          agents.get(d.afterAgentSourceNodeId) +
          ' listed zero missing facts.'
        : 'Checks whether Case details contains any text.'
      return {
        id,
        status: 'Review check',
        behavior:
          check +
          ' Records a branch note only. The stated business rule is not enforced.',
      }
    }

    if (procedureCategory(n, sources) === 'Approval')
      return {
        id,
        status: 'Missing',
        behavior:
          'The SOP assigns approval to ' +
          n.lane +
          '. Studio does not request or wait for this approval.',
      }
    const gaps = {
      approval: 'No approval is requested. No one is required to respond.',
      read: 'No data is retrieved. Supply the evidence manually.',
      rule: 'No automated step runs. No data is retrieved or changed.',
      action: 'No business action runs or record changes.',
      decision: 'No branch runs for this decision.',
      agent: 'This agent is missing from the plan.',
    }
    return { id, status: 'Missing', behavior: gaps[n.kind] }
  })
}
