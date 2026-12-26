import type { Blueprint } from './contracts'
import { procedureCategory } from './procedure-category.js'
import type { Passage } from './procedure-review'

// Review cues only. The local table parser does not compile predicates.
export function approvalCondition(...passages: string[]) {
  return passages.some(value =>
    /\b(?:if|unless|when|whenever|except|above|below|over|under|exceeds?|exceeding|greater than|less than|more than|at least|at most|up to|only (?:for|after|once)|without|until|subject to|provided that|depending on|in excess of|higher than|lower than|must not|never|cannot|prohibited|forbidden)\b|[<>≤≥]/i.test(value),
  )
}

export function approvalRoutes(rows: Passage[]) {
  return rows.flatMap((row, i) =>
    row.kind === 'Approval' ? [{ step: i + 1, role: row.role.trim(), action: row.action.trim() }] : [],
  )
}

// Only for a freshly parsed, explicitly reviewed procedure table.
export function modelApprovals(draft: Blueprint, routes: ReturnType<typeof approvalRoutes>) {
  const evidence = new Map(draft.sources.map((s) => [s.id, s]))
  const gates = draft.nodes.filter((n) => procedureCategory(n, evidence) === 'Approval')
  if (!gates.length || gates.length !== routes.length) return
  const model = structuredClone(draft)
  for (const [i, gate] of gates.entries()) {
    const { step, role, action } = routes[i]
    const node = model.nodes.find((n) => n.id === gate.id)
    const outgoing = model.edges.filter((e) => e.from === gate.id)
    if (
      !node ||
      node.id !== 'step-' + step ||
      node.lane !== role ||
      node.label !== action ||
      role.toLowerCase() === 'unassigned' ||
      outgoing.length !== 1 ||
      outgoing[0].label
    )
      return
    node.kind = 'approval'
    node.description =
      'Human approval assigned to ' +
      role +
      '. Rejection or timeout stops the process for revision. No approval request is configured.'
    outgoing[0].label = 'Approved'
    model.edges.push({
      id: 'reject-' + gate.id,
      from: gate.id,
      to: 'document-revise',
      label: 'Rejected or timed out',
    })
  }
  model.assumptions.push(
    'Reviewed SOP approvals continue on approval and stop for revision on rejection or timeout. Approval requests require configuration.',
  )
  return model
}

// Do not flatten a changed decision, a second approver or an extra control into a straight-line test.
function straightReviewPath(b: Blueprint) {
  const seen = new Set<string>()
  const evidence = new Map(b.sources.map((s) => [s.id, s]))
  let cursor = 'document-start'
  let agent = false
  let reviewed = false
  while (cursor !== 'document-approval') {
    const node = b.nodes.find((n) => n.id === cursor)
    if (!node || seen.has(cursor)) return false
    seen.add(cursor)
    const next = b.edges.filter((e) => e.from === cursor)
    if (node.kind === 'approval') {
      if (!agent || reviewed || b.bpc) return false
      reviewed = true
      cursor = 'document-approval'
      continue
    }
    if (agent || next.length !== 1 || next[0].label) return false
    if (node.kind === 'agent') agent = true
    else if (cursor === 'document-start') {
      if (node.kind !== 'trigger') return false
    } else if (
      node.kind !== 'rule' ||
      !node.evidenceIds.includes('local-parser-policy') ||
      (!b.bpc && procedureCategory(node, evidence) !== 'Task')
    )
      return false
    cursor = next[0].to
  }
  const owner = b.nodes.find((n) => n.id === 'document-approval')
  const exits = b.edges.filter((e) => e.from === 'document-approval')
  return (
    agent &&
    (b.bpc || reviewed) &&
    owner?.kind === 'approval' &&
    exits.length === 2 &&
    exits.some((e) => e.to === 'document-end' && e.label === 'Approved') &&
    exits.some((e) => e.to === 'document-revise' && e.label === 'Rejected or timed out') &&
    ['document-end', 'document-revise'].every((id) => b.nodes.some((n) => n.id === id && n.kind === 'end')) &&
    seen.size + 3 === b.nodes.length
  )
}

// This rehearsal follows a single straight review path up to a terminal approval.
export function rehearsalGate(b: Blueprint) {
  if (!straightReviewPath(b)) return
  const gates = b.nodes.filter((n) => n.kind === 'approval' && n.id !== 'document-approval')
  const gate = gates[0]
  if (b.bpc) {
    const owner = b.nodes.find((n) => n.id === 'document-approval' && n.kind === 'approval')
    const reviewers = b.nodes.filter((n) => n.kind === 'agent')
    if (
      b.generator !== 'local-parser' ||
      b.bpc.bpcRelease !== '2026-11' ||
      b.bpc.bpcSequenceId !== '75.50.020.000' ||
      b.bpc.bpcScenario !== 'Record supplier invoices in Dynamics 365 Finance' ||
      gates.length ||
      !owner?.evidenceIds.includes('catalog-design') ||
      reviewers.length !== 1 ||
      !reviewers[0].evidenceIds.includes('catalog-design') ||
      b.nodes.some((n) => ['read', 'decision', 'action'].includes(n.kind))
    )
      return
    const exits = b.edges.filter((e) => e.from === owner.id)
    const previous = b.edges.filter((e) => e.to === owner.id)
    if (
      previous.length === 1 &&
      previous[0].from === reviewers[0].id &&
      exits.length === 2 &&
      exits.some((e) => e.label === 'Approved' && e.to === 'document-end') &&
      exits.some((e) => e.label === 'Rejected or timed out' && e.to === 'document-revise')
    )
      return owner
    return
  }
  if (
    gates.length !== 1 ||
    b.generator !== 'local-parser' ||
    procedureCategory(gate, new Map(b.sources.map((s) => [s.id, s]))) !== 'Approval'
  )
    return
  const exits = b.edges.filter((e) => e.from === gate.id)
  if (
    exits.length !== 2 ||
    !exits.some((e) => e.label === 'Approved' && e.to === 'document-approval') ||
    !exits.some((e) => e.label === 'Rejected or timed out' && e.to === 'document-revise')
  )
    return
  const agents = b.nodes.filter((n) => n.kind === 'agent')
  if (agents.length !== 1 || !b.edges.some((e) => e.from === agents[0].id && e.to === gate.id)) return
  if (b.nodes.some((n) => n.kind === 'action' || n.kind === 'decision' || n.kind === 'read')) return
  return gate
}
