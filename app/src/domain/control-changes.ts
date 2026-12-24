import type { Blueprint, EvidenceSource, ProcessNode } from './contracts'

export const isControl = (node: ProcessNode) =>
  ['approval', 'rule', 'decision'].includes(node.kind)

export function sameEvidence(a: EvidenceSource, b: EvidenceSource) {
  return a.id === b.id && a.title === b.title && a.text === b.text &&
    a.kind === b.kind && a.provenance === b.provenance && a.url === b.url &&
    JSON.stringify(a.structure) === JSON.stringify(b.structure)
}

function index(b: Blueprint) {
  const nodes = new Map(b.nodes.map(n => [n.id, n]))
  const sources = new Map(b.sources.map(s => [s.id, s]))
  type Route = { key: string; label: string }
  const routes = new Map<string, Route[]>(), incoming = new Map<string, Route[]>()
  for (const edge of b.edges) {
    const list = routes.get(edge.from) ?? []
    list.push({
      key: JSON.stringify([edge.label ?? '', edge.to]),
      label: (edge.label || 'Next') + ' → ' + (nodes.get(edge.to)?.label || 'Missing step'),
    })
    routes.set(edge.from, list)
    const entries = incoming.get(edge.to) ?? []
    entries.push({
      key: JSON.stringify([edge.label ?? '', edge.from]),
      label: (nodes.get(edge.from)?.label || 'Missing step') + ' → ' + (edge.label || 'Next'),
    })
    incoming.set(edge.to, entries)
  }
  return { nodes, sources, routes, incoming }
}

export function controlChanges(saved: Blueprint, draft: Blueprint) {
  const from = index(saved), to = index(draft)
  const ids = new Set([...saved.nodes, ...draft.nodes].filter(isControl).map(n => n.id))
  return [...ids].flatMap(id => {
    const before = from.nodes.get(id), after = to.nodes.get(id)
    const changes: { field: string; saved: string; proposed: string }[] = []
    function compare(field: string, a?: string, b?: string) {
      if (a !== b) changes.push({ field, saved: a || 'None', proposed: b || 'None' })
    }
    compare('Control type', before?.kind, after?.kind)
    compare('Owner', before?.lane, after?.lane)
    compare('Task', before?.label, after?.label)
    compare('Purpose', before?.description, after?.description)
    compare('Instructions', before?.instructions, after?.instructions)
    for (const direction of ['incoming', 'routes'] as const) {
      const left = from[direction].get(id) ?? [], right = to[direction].get(id) ?? []
      if (JSON.stringify(left.map(r => r.key).sort()) === JSON.stringify(right.map(r => r.key).sort())) continue
      const previous = left.map(r => r.label).join(' · ') || 'None'
      const current = right.map(r => r.label).join(' · ') || 'None'
      changes.push({
        field: direction === 'incoming' ? 'Entry paths' : 'Routes',
        saved: previous,
        proposed: current === previous ? current + ' (different step)' : current,
      })
    }
    for (const key of new Set([...(before?.evidenceIds ?? []), ...(after?.evidenceIds ?? [])])) {
      const a = before?.evidenceIds.includes(key) ? from.sources.get(key) : undefined
      const b = after?.evidenceIds.includes(key) ? to.sources.get(key) : undefined
      if (a && b && !sameEvidence(a, b))
        changes.push({ field: 'Source revised', saved: a.title, proposed: b.title + ' (check evidence)' })
      else compare('Evidence', a?.title, b?.title)
    }
    if (!changes.length) return []
    const unassigned = after && isControl(after) && (!after.lane.trim() || /^unassigned$/i.test(after.lane.trim()))
    return [{ id, label: after?.label || before?.label || 'Unnamed control', present: !!after,
      warning: !after || !isControl(after) ? 'Control removed' : unassigned ? 'Assign a control owner' : '', changes }]
  })
}
