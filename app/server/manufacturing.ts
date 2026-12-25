import { parseRequirementDocument } from '../src/domain/blueprint.js'
import { bpcMetadataForArea } from '../src/domain/bpc-taxonomy.js'
import { modelApprovals, approvalRoutes } from '../src/domain/procedure-approvals.js'
import { reconcileProcedure, type Passage } from '../src/domain/procedure-review.js'
import { addReviewAgent } from '../src/domain/review-agents.js'
import type { ManagedProcess } from '../src/domain/process-catalog.js'

// A synthetic procedure. The request and review remain local design inputs.
export function purchaseApproval(id: string) {
  const name = 'Production purchase approval'
  const rows: Passage[] = [
    { role: 'Production planner', kind: 'Task', action: 'Identify materials for the production order',
      quote: 'List the production order, item, quantity, delivery date and remaining stock.' },
    { role: 'Buyer', kind: 'Task', action: 'Check the quote and available budget',
      quote: 'Compare the supplier quote with the requested quantity, delivery date and available budget. Flag gaps for review.' },
    { role: 'Purchasing manager', kind: 'Approval', action: 'Approve the materials request',
      quote: 'An independent purchasing manager reviews the evidence. Return incomplete, late or over-budget requests for revision.' },
    { role: 'Buyer', kind: 'Task', action: 'Prepare the approved request for handoff',
      quote: 'Retain the approved request reference for later matching with the order, receipt and invoice. Do not place an order.' },
  ]
  const sop = reconcileProcedure(name, rows.map(r => r.quote).join('\n'), rows)
  const reviewed = modelApprovals(parseRequirementDocument(name, sop), approvalRoutes(rows))
  if (!reviewed) throw Error('Purchase review route missing')
  const { blueprint } = addReviewAgent(reviewed, { afterNodeId: 'step-2', purpose: 'summarize-evidence' })
  blueprint.id = id
  blueprint.name = name
  blueprint.bpc = bpcMetadataForArea('source-to-pay')
  blueprint.summary = 'Check material demand, quote and budget before an independent manager reviews the request. No order is placed.'
  const process: ManagedProcess = {
    id, name, version: 1, blueprintId: id, businessArea: 'Source to pay', bpc: blueprint.bpc,
    ownerRole: 'Buyer', workflows: [],
    outcome: { description: 'Reduce delays without bypassing purchase review.', metric: 'Hours to a reviewed request', direction: 'reduce' },
  }
  return { blueprint, process }
}
