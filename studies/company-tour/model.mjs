// The renderer receives display fields only. Keep links scoped to the exact adoption.
export function project(current, graph, processId, stops) {
  const company = current.company
  const p = current.processes.find((x) => x.id === processId)
  if (!p || p.blueprint !== graph.id || p.revision !== graph.version || p.drift)
    throw Error('Refresh the process revision.')
  const scope = [company.id, company.version, p.id, p.version, p.blueprint, p.revision]
  const ids = new Map(p.steps.map((n) => [n.id, n]))
  const unknown = new Set(ids.keys())
  if (ids.size !== p.steps.length || graph.nodes.length !== p.steps.length) throw Error('Ambiguous step')
  const nodes = graph.nodes.map((n) => {
    const match = ids.get(n.id)
    if (!unknown.delete(n.id) || match?.kind !== n.kind || match.label !== n.label)
      throw Error('Step changed')
    return { id: n.id, key: JSON.stringify([...scope, n.id]), label: n.label, kind: n.kind, lane: n.lane }
  })
  const edges = graph.edges.map(({ from, to, label }) => {
    if (!ids.has(from) || !ids.has(to)) throw Error('Missing link')
    return { from, to, label }
  })
  const mapped = new Set()
  const route = stops.map(({ id, kind, name, role, title, detail, shared }) => {
    const step = nodes.find((n) => n.id === id)
    if (!step || step.kind !== kind || mapped.has(id)) throw Error('Review the stop mapping')
    mapped.add(id)
    return { id, name, role, title, detail, shared, key: step.key }
  })
  return {
    company: company.name,
    scope,
    name: p.name,
    area: p.area,
    revision: p.revision,
    route,
    nodes,
    edges,
    unmapped: nodes.filter((n) => !mapped.has(n.id)).map((n) => n.id),
  }
}
