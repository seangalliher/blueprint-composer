import type { Blueprint } from './contracts'
import type { Collection } from './collections'
import { roles, type Mode } from './invoice-redesign'

// Only the supported invoice forks define these split and merge relationships.
// Labels and array order are not identities.
export function redesignTrace(
  base: Blueprint,
  manual: Blueprint,
  target: Blueprint,
  mode: Mode,
  collection?: Collection,
) {
  const pinned = roles(base, collection)
  if (!pinned || [manual, target].some((b) => b.id !== base.id || b.version !== base.version))
    throw Error('The comparison requires a single pinned invoice design.')
  const pairs = manual.nodes.flatMap((n) =>
    target.nodes.some((m) => m.id === n.id) ? [{ from: n.id, to: n.id }] : [],
  )
  if (mode !== 'Manual') pairs.push({ from: 'manual-copy', to: pinned.agent.id })
  if (mode === 'Prevention') {
    for (const to of ['early-order', 'early-receipt']) pairs.push({ from: pinned.read.id, to })
    pairs.push({ from: pinned.check.id, to: 'early-gate' })
  }
  const rows = (reverse: boolean) => {
    const [left, right] = reverse ? [target, manual] : [manual, target]
    return left.nodes.map((step) => {
      const ids = pairs
        .filter((p) => (reverse ? p.to : p.from) === step.id)
        .map((p) => (reverse ? p.from : p.to))
      const linked = right.nodes.filter((n) => ids.includes(n.id))
      return { step, linked }
    })
  }
  return { forward: rows(false), reverse: rows(true) }
}

// Illustrative price check, in cents. Quantity and duplicate controls take precedence.
export function priceReview(percent: 1 | 2, scenario: string) {
  if (scenario === 'Duplicate') return 'Stop duplicate'
  if (scenario === 'Missing evidence' || scenario === 'Short receipt') return 'Hold for Receiving'
  return 150 * 100 > 10000 * percent ? 'Escalate the price variance' : 'Within price tolerance'
}
