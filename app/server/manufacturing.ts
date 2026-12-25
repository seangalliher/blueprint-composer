import { starters, type Starter } from '../src/domain/industry-starters.js'
import { parseRequirementDocument } from '../src/domain/blueprint.js'
import { bpcMetadataForArea } from '../src/domain/bpc-taxonomy.js'
import { modelApprovals, approvalRoutes } from '../src/domain/procedure-approvals.js'
import { reconcileProcedure, type Passage } from '../src/domain/procedure-review.js'
import { addReviewAgent } from '../src/domain/review-agents.js'
import type { ManagedProcess } from '../src/domain/process-catalog.js'

// A synthetic procedure. The request and review remain local design inputs.
export function purchaseApproval(id: string, industry: Starter) {
  const profile = starters[industry]
  const name = profile.process
  const rows: Passage[] = [
    { role: profile.role, kind: 'Task', action: profile.demand,
      quote: profile.evidence },
    { role: 'Buyer', kind: 'Task', action: profile.quote,
      quote: profile.quote + '. Compare with the approved budget. Flag gaps for review.' },
    { role: 'Purchasing manager', kind: 'Approval', action: profile.approval,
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
  blueprint.summary = profile.context + ' No order is placed.'
  const process: ManagedProcess = {
    id, name, version: 1, blueprintId: id, businessArea: 'Source to pay', bpc: blueprint.bpc,
    ownerRole: 'Buyer', workflows: [],
    outcome: { description: 'Reduce delays without bypassing purchase review.', metric: 'Hours to a reviewed request', direction: 'reduce' },
  }
  return { blueprint, process }
}
