import { validateCollection, type Collection } from './collections.js'
import type { Blueprint, ProcessNode } from './contracts'

export type Cadence = 'Recurring' | 'One case'
export const invoiceRecipe = 'https://coworkcookbook.com/recipes/vendor-invoice-three-way-match-status'

export function invoiceMatchStep(blueprint: Blueprint, collection?: Collection) {
  if (collection) {
    try { validateCollection(collection, blueprint) } catch { return }
  }
  const rule = collection?.assets.skill.ruleStep ?? 'invoice-check'
  const agent = collection?.assets.agent.agentStep ?? 'invoice-explain'
  if (blueprint.nodes.some(n => n.kind==='rule' && n.id===rule) &&
      blueprint.nodes.some(n => n.kind==='agent' && n.id===agent)) return rule
}

export function executionPlan(blueprint: Blueprint, owner: string, cadence: Cadence, collection?: Collection) {
  const match = invoiceMatchStep(blueprint, collection)
  const invoice = !!match
  const assets = collection?.assets
  const reviewer = assets?.workflow.reviewStep ?? 'invoice-approval'
  const held = new Set(blueprint.edges.filter(e=>blueprint.nodes.some(n=>n.id===e.from&&n.kind==='approval')&&/reject|timeout|timed out/i.test(e.label??'')).map(e=>e.to))
  const once = cadence === 'One case'
  return blueprint.nodes.map((node: ProcessNode) => {
    const { kind, label, lane } = node
    const read = invoice && kind === 'read' && node.id === (assets?.businessSkill.readStep ?? 'invoice-evidence')
    const explain = invoice && kind === 'agent' && node.id === (assets?.agent.agentStep ?? 'invoice-explain')
    const choice = (method: string, reason: string, handoff: string, responsible = owner) =>
      ({ node, method, reason, handoff, responsible, invoiceEvidence: read || explain })
    const review = invoice && kind === 'approval' && node.id === reviewer
    if (kind === 'approval') return choice('Person', 'An independent reviewer must be able to reject the proposal.',
      review ? 'Compare the exact note with the invoice, PO and receipts. Reject or time out to a hold. Approval covers the note only.' : 'Review the evidence and exact scope. Hold on rejection or timeout.', review ? assets?.workflow.reviewer ?? 'Independent AP reviewer' : lane)
    if (kind === 'end' && (held.has(node.id)||node.id==='invoice-stop'||/hold|stop|unresolved|escalat|reject/i.test(label)))
      return choice('Person', 'An exception still needs an accountable owner.', 'Keep the case open and request missing evidence. Do not assume success.')
    if (kind === 'rule' || kind === 'decision')
      return choice('Workflow', 'Use explicit rules so the same evidence produces the same result.',
        invoice ? kind === 'decision' ? 'Require complete, supported evidence. Route every unknown to the AP owner.'
          : node.id!==match && blueprint.edges.some(e=>e.from===node.id && e.to===reviewer) ? 'Use the approved routing table. Stop if no independent reviewer is mapped.'
          : 'Use authoritative Dynamics matching results, configured tolerances and duplicate checks. Hold missing or conflicting results.'
          : 'Apply the approved rule and route unknown results to a person.')
    if (kind === 'action') return choice('Person', 'A change needs a separate authorization and a verified target.',
      invoice ? 'Retain the reviewed draft. Verify approval and recheck the invoice before any separately authorized note write. Never post or pay.' : 'Confirm authorization and verify the result before closing the case.')
    if (kind === 'agent') return choice(once ? 'Cowork' : 'Workflow + inline agent',
      once ? 'A person can refine the explanation interactively for this case.' : 'A repeatable review can pass a bounded explanation to the next step.',
      explain ? 'Explain price versus receipt discrepancies with source IDs. Draft a correction note for AP. Never select an approver, change tolerances or authorize payment.'
        : 'Summarize supplied evidence for “' + label + '”. Cite sources and flag uncertainty for human review.', lane)
    if (kind === 'read') return choice(once ? 'Cowork' : 'Business skill',
      once ? 'Gather evidence with a supervised, read-only prompt.' : 'Reuse a consistent evidence checklist across cases. A configured read-only connection supplies the records.',
      read ? 'For [legal entity] and [vendor invoice], list PO lines, receipts, matching status and tolerance sources. Cite record IDs and flag missing data. Read only. Do not approve or change records.'
        : 'Gather authorized evidence for “' + label + '”. Cite record IDs, list gaps and make no changes.')
    if (kind === 'trigger' && once) return choice('Person', 'A one-off case needs a clear starting point.', 'Confirm scope, access and the case reference before starting.')
    return choice('Workflow', kind === 'trigger' ? 'A consistent intake prevents incomplete requests.' : 'A repeatable close makes the outcome traceable.',
      kind === 'trigger' ? 'Validate the case reference and legal entity. Stop on missing inputs.' : 'Retain evidence and the actual outcome. Record any outstanding work.')
  })
}
