// Keep node order independent of the source arrays. Prefer longer paths
// before terminal shortcuts so escalation is never the implicit "next".
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
export function trace(model) {
  const nodes = new Map(model.nodes.map((n) => [n.id, n]))
  const next = new Map(model.nodes.map((n) => [n.id, []]))
  for (const e of model.edges) next.get(e.from).push(e)
  const seen = new Set(),
    order = []
  function walk(root) {
    const stack = [root]
    while (stack.length) {
      const n = stack.pop()
      if (seen.has(n.id)) continue
      seen.add(n.id)
      order.push(n)
      const children = next
        .get(n.id)
        .map((e) => nodes.get(e.to))
        .sort((a, b) => Number(a.kind === 'end') - Number(b.kind === 'end') || byId(a, b))
      stack.push(...children.reverse())
    }
  }
  const sorted = [...model.nodes].sort(byId)
  sorted.filter((n) => n.kind === 'trigger').forEach(walk)
  sorted.forEach(walk)
  const wide = Math.max(2, Math.ceil(Math.sqrt(order.length * 1.65)))
  const deep = Math.ceil(order.length / wide)
  const route = order.map((n, i) => {
    const row = Math.floor(i / wide),
      column = row % 2 ? wide - 1 - (i % wide) : i % wide
    const name =
      {
        trigger: 'Start',
        read: 'Evidence',
        rule: 'Rule',
        approval: 'Approval',
        agent: 'Agent',
        decision: 'Decision',
        end: 'Outcome',
        action: 'Action',
      }[n.kind] || n.kind
    const links = next.get(n.id).map((e) => ({ to: e.to, label: e.label || nodes.get(e.to).label }))
    return {
      ...n,
      name,
      role: n.lane,
      title: n.label,
      links,
      detail:
        links.length === 0
          ? 'This branch ends here.'
          : links.length === 1
            ? 'Follow the next step or select any station.'
            : 'Choose a path to see where it leads.',
      point: [(column - (wide - 1) / 2) * 4, 0.2, (row - (deep - 1) / 2) * 5],
    }
  })
  return { ...model, route, unmapped: [], layout: { width: wide * 4, depth: deep * 5 } }
}
