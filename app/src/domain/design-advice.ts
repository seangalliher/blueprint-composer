import { guidance, type planRows, type Decision, type Method } from './choices'
import { invoiceRecipe } from './execution-plan'

type Row = ReturnType<typeof planRows>[number]
export function adviseStep(row: Row, draft: Decision) {
  const { node, choices, missing } = row
  const best = choices[0]
  if (missing || best.blocked || node.id !== draft.node) return
  const method = best.method
  const recipe =
    node.kind === 'read' &&
    node.id === 'invoice-evidence' &&
    row.handoff.includes('[vendor invoice]')
      ? invoiceRecipe
      : ''
  const reference =
    method === draft.method && draft.reference
      ? draft.reference
      : method === 'Cowork recipe'
        ? recipe
        : ''
  const control =
    ['approval', 'action'].includes(node.kind) || row.category === 'Approval'
  const reason = control
    ? 'Keep the final decision with the authorized reviewer. Stop on rejection or missing evidence.'
    : best.reason + ' Check supporting evidence before proceeding.'
  return {
    method,
    reference,
    reason,
    recipe,
    cost: best.cost,
    ...guidance(node, method),
    control,
  }
}

export function acceptAdvice(
  row: Row,
  draft: Decision,
  assignment: boolean,
  rationale: boolean,
): Decision {
  const proposal = adviseStep(row, draft)
  if (!proposal) return draft
  const next = { ...draft }
  if (assignment) {
    if (next.method !== proposal.method) delete next.lookup
    next.method = proposal.method
    next.reference = proposal.reference
  }
  if (rationale && next.method === proposal.method)
    next.reason = proposal.reason
  return next.method === draft.method &&
    next.reason === draft.reason &&
    next.reference === draft.reference
    ? draft
    : { ...next, checked: false }
}

export function modelCost(method: Method, cases: string, unit: string) {
  if (
    ![
      'Business skill',
      'Skill',
      'Cowork recipe',
      'Workflow + inline agent',
      'Workflow + reusable agent',
    ].includes(method)
  )
    return undefined
  if (!cases.trim() || !unit.trim()) return undefined
  const count = Number(cases),
    price = Number(unit)
  if (
    !Number.isSafeInteger(count) ||
    count <= 0 ||
    price < 0 ||
    !Number.isFinite(count * price)
  )
    return undefined
  return count * price
}
