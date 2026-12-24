import type { Blueprint } from './contracts'
import { procedureCategory } from './procedure-category.js'
import type { Passage } from './procedure-review'

export function approvalRoutes(rows: Passage[]) {
  return rows.flatMap((row, i) =>
    row.kind === 'Approval'
      ? [{ step: i + 1, role: row.role.trim(), action: row.action.trim() }]
      : [],
  )
}

// Only for a freshly parsed, explicitly reviewed procedure table.
export function modelApprovals(draft: Blueprint, routes: ReturnType<typeof approvalRoutes>) {
  const evidence = new Map(draft.sources.map(s => [s.id, s]))
  const gates = draft.nodes.filter(n => procedureCategory(n, evidence) === 'Approval')
  if (!gates.length || gates.length !== routes.length) return
  const model = structuredClone(draft)
  for (const [i, gate] of gates.entries()) {
    const { step, role, action } = routes[i]
    const node = model.nodes.find(n => n.id === gate.id)
    const outgoing = model.edges.filter(e => e.from === gate.id)
    if (!node || node.id !== 'step-' + step || node.lane !== role || node.label !== action ||
        role.toLowerCase() === 'unassigned' || outgoing.length !== 1 || outgoing[0].label) return
    node.kind = 'approval'
    node.description = 'Human approval assigned to ' + role + '. Rejection or timeout stops the process for revision. No approval request is configured.'
    outgoing[0].label = 'Approved'
    model.edges.push({
      id: 'reject-' + gate.id, from: gate.id, to: 'document-revise', label: 'Rejected or timed out',
    })
  }
  model.assumptions.push('Reviewed SOP approvals continue on approval and stop for revision on rejection or timeout. Approval requests require configuration.')
  return model
}

// This rehearsal follows a single straight review path up to a terminal approval.
export function rehearsalGate(b: Blueprint) {
  const gates = b.nodes.filter(n => n.kind === 'approval' && n.id !== 'document-approval')
  const gate = gates[0]
  if (gates.length !== 1 || b.generator !== 'local-parser' ||
      procedureCategory(gate, new Map(b.sources.map(s => [s.id, s]))) !== 'Approval') return
  const exits = b.edges.filter(e => e.from === gate.id)
  if (exits.length !== 2 ||
      !exits.some(e => e.label === 'Approved' && e.to === 'document-approval') ||
      !exits.some(e => e.label === 'Rejected or timed out' && e.to === 'document-revise')) return
  const agents = b.nodes.filter(n => n.kind === 'agent')
  if (agents.length !== 1 || !b.edges.some(e => e.from === agents[0].id && e.to === gate.id)) return
  if (b.nodes.some(n => n.kind === 'action' || n.kind === 'decision' || n.kind === 'read')) return
  return gate
}
