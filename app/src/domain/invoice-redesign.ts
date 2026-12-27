import type { Blueprint, ProcessNode } from './contracts'
import type { Collection } from './collections'
import { validateCollection } from './collections'
import { isControl, sameEvidence } from './control-changes'
import { validateBlueprint } from './blueprint'

export const modes = ['Manual', 'Assisted', 'Prevention'] as const
export type Mode = (typeof modes)[number]
export function roles(b: Blueprint, c?: Collection) {
  const find = (id: string, kind: ProcessNode['kind']) => b.nodes.find((n) => n.id === id && n.kind === kind)
  const read = find(c?.assets.businessSkill.readStep ?? 'invoice-evidence', 'read')
  const check = find(c?.assets.skill.ruleStep ?? 'invoice-check', 'rule')
  const agent = find(c?.assets.agent.agentStep ?? 'invoice-explain', 'agent')
  const approval = find(c?.assets.app.reviewStep ?? 'invoice-approval', 'approval')
  const trigger = b.nodes.find((n) => n.kind === 'trigger')
  const stop = b.nodes.find(
    (n) => n.kind === 'end' && b.edges.some((e) => e.from === approval?.id && e.to === n.id),
  )
  const start = b.edges.find((e) => e.from === trigger?.id && e.to === read?.id)
  const route = b.edges.find((e) => e.from === agent?.id)
  if (!read || !check || !agent || !approval || !trigger || !stop || !start || !route) return
  return { read, check, agent, approval, trigger, stop, start, route }
}

// The simulator models a fixed receipt and approval path. A role match
// alone cannot establish that an edited graph still takes those routes.
export function replayRoles(b: Blueprint, c?: Collection) {
  const r = roles(b, c)
  if (!r || b.nodes.length !== 10 || b.edges.length !== 10) return
  const { trigger, read, check, agent, approval, stop } = r
  const targets = (node: ProcessNode, label = '') =>
    b.edges.filter(e => e.from === node.id && (e.label ?? '') === label)
  const next = (node: ProcessNode, kind: ProcessNode['kind'], label = '') => {
    const edges = targets(node, label)
    if (edges.length === 1) return b.nodes.find(n => n.id === edges[0].to && n.kind === kind)
  }
  const evidence = next(check, 'decision')
  const routing = next(agent, 'rule')
  const draft = next(approval, 'action', 'Approved')
  const end = draft && next(draft, 'end')
  if (!evidence || !routing || !draft || !end ||
      next(trigger, 'read') !== read || next(read, 'rule') !== check ||
      next(evidence, 'agent', 'Complete and supported') !== agent ||
      next(evidence, 'end', 'Otherwise') !== stop || next(routing, 'approval') !== approval ||
      next(approval, 'end', 'Rejected or timed out') !== stop) return
  const steps = [trigger, read, check, evidence, agent, routing, approval, draft, end, stop]
  if (new Set(steps.map(n => n.id)).size !== steps.length) return
  return { ...r, draft }
}

export function fork(base: Blueprint, mode: Mode, c?: Collection): Blueprint {
  const r = replayRoles(base, c)
  if (!r) throw Error('Requires the invoice review pattern.')
  const { agent, read, trigger, start, stop, route } = r
  const b = structuredClone(base)
  b.reviewStatus = 'draft'
  const replace = (id: string, patch: Partial<ProcessNode>) => {
    b.nodes = b.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n))
  }
  if (mode === 'Manual') {
    replace(read.id, {
      lane: 'AP clerk',
      label: 'Open the invoice, purchase order and receipt screens',
      description: 'Collect the invoice amount, ordered quantity and confirmed receipts for comparison.',
    })
    replace(agent.id, {
      kind: 'read',
      label: 'Investigate the variance by hand',
      lane: 'AP analyst',
      description: 'Compare receipts and prepare an explanation.',
      instructions: undefined,
      agentModel: undefined,
    })
    b.nodes.splice(b.nodes.findIndex((n) => n.id === agent.id) + 1, 0, {
      id: 'manual-copy',
      kind: 'read',
      lane: 'AP coordinator',
      label: 'Copy the investigation into the review packet',
      description: 'Re-enter the same facts for the reviewer.',
      evidenceIds: agent.evidenceIds,
    })
    b.edges = b.edges.map((e) => (e.id === route.id ? { ...e, to: 'manual-copy' } : e))
    b.edges.push({ id: 'manual-forward', from: 'manual-copy', to: route.to })
  }
  if (mode === 'Prevention') {
    replace(trigger.id, {
      label: 'Delivery recorded before invoicing',
      lane: 'Receiving',
      description: 'Start the comparison when a receipt arrives.',
    })
    const extra = (id: string, label: string, kind: ProcessNode['kind'] = 'read'): ProcessNode => ({
      id,
      kind,
      label,
      lane: id === 'early-order' ? 'Purchasing' : 'Receiving',
      description: label,
      evidenceIds: read.evidenceIds,
    })
    b.nodes.splice(
      b.nodes.findIndex((n) => n.id === trigger.id) + 1,
      0,
      extra('early-order', 'Read ordered quantity'),
      extra('early-receipt', 'Read confirmed receipt'),
      extra('early-gate', 'Both records present and quantities agree?', 'decision'),
    )
    b.edges = b.edges.filter((e) => e.id !== start.id)
    for (const id of ['early-order', 'early-receipt']) {
      b.edges.push(
        { id: 'begin-' + id, from: trigger.id, to: id },
        { id: 'join-' + id, from: id, to: 'early-gate' },
      )
    }
    b.edges.push(
      { id: 'precheck-pass', from: 'early-gate', to: read.id, label: 'Yes · await invoice' },
      { id: 'precheck-hold', from: 'early-gate', to: stop.id, label: 'No · receipt hold' },
    )
  }
  return b
}
export function controlLoss(base: Blueprint, next: Blueprint, c?: Collection) {
  const issues: string[] = []
  const routes = (b: Blueprint, id: string) => JSON.stringify(b.edges
    .filter(e => e.from === id).map(e => JSON.stringify([e.to, e.label ?? ''])).sort())
  for (const before of base.nodes.filter(isControl)) {
    const after = next.nodes.find(m => m.id === before.id && m.kind === before.kind)
    if (!after) {
      issues.push('Missing control · ' + before.label)
      continue
    }
    if (before.lane !== after.lane) issues.push('Control owner changed · ' + before.label)
    if (before.label !== after.label || before.description !== after.description ||
        before.instructions !== after.instructions) issues.push('Control purpose changed · ' + before.label)
    if (before.evidenceIds.some(id => !after.evidenceIds.includes(id)))
      issues.push('Required evidence removed · ' + before.label)
    if (before.evidenceIds.some(id => {
      const source = base.sources.find(s => s.id === id)
      const revised = next.sources.find(s => s.id === id)
      return source && revised && !sameEvidence(source, revised)
    })) issues.push('Control evidence revised · ' + before.label)
    if (routes(base, before.id) !== routes(next, after.id))
      issues.push('Control routing changed · ' + before.label)
  }
  for (const step of next.nodes.filter(isControl)) {
    if (!step.lane.trim() || /^unassigned$/i.test(step.lane.trim()))
      issues.push('Missing control owner · ' + step.label)
    if (!step.evidenceIds.length || step.evidenceIds.some(id => !next.sources.some(s => s.id === id)))
      issues.push('Missing control evidence · ' + step.label)
  }
  if (!validateBlueprint(next).valid) issues.push('Invalid routes or approval bypass')
  if (c)
    try {
      validateCollection(c, next)
    } catch {
      issues.push('Required collection bindings would be broken')
    }
  return issues
}
export function delta(before: Blueprint, after: Blueprint) {
  const rows: { id: string; change: string; label: string }[] = []
  for (const n of before.nodes) {
    const m = after.nodes.find((x) => x.id === n.id)
    if (!m)
      rows.push({
        id: n.id,
        change: n.id === 'manual-copy' ? 'Removed · combined with investigation' : 'Removed',
        label: n.label,
      })
    else if (
      m.lane !== n.lane ||
      m.kind !== n.kind ||
      m.label !== n.label ||
      m.description !== n.description ||
      n.instructions !== m.instructions
    )
      rows.push({
        id: n.id,
        change: n.kind === 'trigger' ? 'Moved upstream' : 'Changed',
        label: n.lane + ' → ' + m.lane + ' · ' + m.label,
      })
  }
  for (const n of after.nodes.filter((x) => !before.nodes.some((m) => m.id === x.id))) {
    const parallel = after.edges.some(
      (e) =>
        e.to === n.id &&
        after.edges.some((other) => other.from === e.from && other.to !== n.id) &&
        after.nodes.find((m) => m.id === e.from)?.kind === 'trigger',
    )
    rows.push({ id: n.id, change: parallel ? 'Parallel read' : 'Added', label: n.label })
  }
  return rows
}
