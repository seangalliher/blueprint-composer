import type { Blueprint, EvidenceSource, ProcessNode } from './contracts'

export const missingOwner = (lane: string) => !lane.trim() || /^(unassigned|unknown|tbd)$/i.test(lane.trim())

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
      const wasLinked = before?.evidenceIds.includes(key)
      const isLinked = after?.evidenceIds.includes(key)
      const a = wasLinked ? from.sources.get(key) : undefined
      const b = isLinked ? to.sources.get(key) : undefined
      if (a && b && !sameEvidence(a, b))
        changes.push({ field: 'Source revised', saved: a.title, proposed: b.title + ' (check evidence)' })
      else if (wasLinked !== isLinked || !!a !== !!b)
        changes.push({
          field: 'Evidence',
          saved: wasLinked ? a?.title || 'Missing source' : 'None',
          proposed: isLinked ? b?.title || 'Missing source' : 'None',
        })
    }
    if (!changes.length) return []
    const unassigned = after && isControl(after) && missingOwner(after.lane)
    const warnings: string[] = []
    if (!after || !isControl(after)) warnings.push('Control removed')
    else {
      if (unassigned) warnings.push('Assign a control owner')
      if (before && isControl(before) && before.evidenceIds.some(key => !after.evidenceIds.includes(key)))
        warnings.push('Required evidence removed')
      if (!after.evidenceIds.length || after.evidenceIds.some(key => !to.sources.has(key)))
        warnings.push('Missing control evidence')
      if (changes.some(change => change.field === 'Source revised')) warnings.push('Review revised evidence')
    }
    return [{ id, label: after?.label || before?.label || 'Unnamed control', present: !!after,
      warning: warnings.join(' · '), changes }]
  })
}
