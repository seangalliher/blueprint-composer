import { trace } from './layout.mjs'

// Slot identities persist across versions of the same adoption. Authoritative
// step keys always contain the actual version, even for unchanged steps.
export function timeline(models) {
  if (!models.length) throw Error('No snapshots')
  const lineage = (m) => JSON.stringify([m.scope[0], m.scope[2], m.scope[4]])
  const traced = models.map((m, i) => {
    if (
      lineage(m) !== lineage(models[0]) ||
      m.scope[5] !== m.revision ||
      (i && m.revision <= models[i - 1].revision)
    )
      throw Error('Check company and revision order')
    return trace(m)
  })
  const slots = new Map()
  for (const m of traced) for (const step of m.route) if (!slots.has(step.id)) slots.set(step.id, slots.size)
  const width = Math.max(2, Math.ceil(Math.sqrt(slots.size * 1.65))),
    depth = Math.ceil(slots.size / width)
  return traced.map((m, i) => {
    const prior = traced[i - 1]
    const byId = new Map(prior?.route.map((s) => [s.id, s]))
    const removed = prior?.route.filter((n) => !m.route.some((s) => s.id === n.id)).map((s) => s.label) ?? []
    const dependencies = (graph, id) =>
      graph.edges
        .filter((e) => e.from === id || e.to === id)
        .map((e) => JSON.stringify([e.from, e.to, e.label]))
        .sort()
        .join()
    const route = m.route.map((step) => {
      const prev = byId.get(step.id)
      const change = !prior
        ? ''
        : !prev
          ? 'Added'
          : dependencies(prior, step.id) !== dependencies(m, step.id)
            ? 'Links changed'
            : prev.label !== step.label || prev.role !== step.role || prev.kind !== step.kind
              ? 'Revised'
              : ''
      const slot = slots.get(step.id)
      const row = Math.floor(slot / width),
        col = row % 2 ? width - 1 - (slot % width) : slot % width
      const links = (graph) =>
        graph.edges
          .filter((e) => e.from === step.id || e.to === step.id)
          .map((e) => {
            const name = (id) => graph.nodes.find((n) => n.id === id).label
            return (
              (e.from === step.id ? 'Next: ' + name(e.to) : 'After: ' + name(e.from)) +
              (e.label ? ' (' + e.label + ')' : '')
            )
          })
      const detail =
        change === 'Links changed'
          ? 'Before   ' + links(prior).join('   ·   ') + '\nNow       ' + links(m).join('   ·   ')
          : step.detail
      return {
        ...step,
        change,
        slot,
        detail,
        point: [(col - (width - 1) / 2) * 4, 0.2, (row - (depth - 1) / 2) * 5],
      }
    })
    return { ...m, route, removed, layout: { width: width * 4, depth: depth * 5 } }
  })
}
