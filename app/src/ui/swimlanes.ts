import type { Blueprint, ProcessNode } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import { executionPlan, type Cadence } from '../domain/execution-plan'

export const layers = ['People', 'Agents', 'Apps', 'Workflows'] as const
export type Layer = (typeof layers)[number]
export function participation(b: Blueprint, collection?: Collection, cadence: Cadence = 'Recurring') {
  const app = collection?.assets.app
  return new Map(
    executionPlan(b, 'Process owner', cadence).map(({ node, method }) => {
      const tags: Layer[] = []
      if (method === 'Person' || method === 'Cowork') tags.push('People')
      if (node.kind === 'agent' || method === 'Cowork') tags.push('Agents')
      if (node.kind === 'approval' && node.id === app?.reviewStep) tags.push('Apps')
      if (method.startsWith('Workflow') || method === 'Business skill') tags.push('Workflows')
      return [node.id, { tags, method }]
    }),
  )
}

export const laneHeight = 76
export const laneLabel = 128
export const cardWidth = 168
export const cardHeight = 52

// Order by dependency, using document order for siblings and loop entries.
export function laneLayout(b: Blueprint, available = 850, extraHeight = 0) {
  const laneHeight = 76 + extraHeight
  const cardHeight = 52 + extraHeight
  const pending = new Set(b.nodes)
  const ordered: ProcessNode[] = []
  const incoming = new Map(b.nodes.map((n) => [n.id, 0]))
  const outgoing = new Map(b.nodes.map((n) => [n.id, [] as string[]]))
  for (const e of b.edges) {
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1)
    outgoing.get(e.from)?.push(e.to)
  }
  while (pending.size) {
    const next = [...pending].find((n) => !incoming.get(n.id)) ?? [...pending][0]
    pending.delete(next)
    ordered.push(next)
    for (const id of outgoing.get(next.id) ?? []) incoming.set(id, incoming.get(id)! - 1)
  }
  const roles = [...new Set(ordered.map((n) => n.lane))]
  // Reuse the previous column when work passes to a different role.
  // Reserve space for the busiest lane rather than a column per step.
  const counts = roles.map((role) => ordered.filter((n) => n.lane === role).length)
  const columns = Math.max(2, ...counts)
  const gutter = 26
  const pitch = Math.max(cardWidth + gutter, Math.floor((available - laneLabel - 20) / columns))
  const width = laneLabel + pitch * columns + 18
  const taskWidth = pitch - gutter
  const positions = new Map<string, { x: number; y: number; row: number; index: number }>()
  const used = roles.map(() => new Set<number>())
  let column = 0
  ordered.forEach((n, index) => {
    const row = roles.indexOf(n.lane)
    const slots = used[row]
    const previous = ordered[index - 1]
    if (n.kind === 'end' && previous?.kind === 'end') column = 0
    else if (n.kind !== 'end') column = Math.min(column, columns - counts[row] + slots.size)
    while (slots.has(column)) column = (column + 1) % columns
    slots.add(column)
    positions.set(n.id, { x: laneLabel + pitch * (column + 0.5), y: (row + 0.5) * laneHeight, row, index })
  })

  const placed: { x: number; y: number; half: number }[] = []
  const routes = b.edges.map((e) => {
    const a = positions.get(e.from)!
    const t = positions.get(e.to)!
    const d = t.row >= a.row ? 1 : -1
    const dx = t.x > a.x ? 1 : -1
    const h = cardHeight / 2
    const w = taskWidth / 2
    const adjacent = Math.abs(a.row - t.row) === 1
    const straight = a.x === t.x && adjacent
    const half = Math.min(77, Math.ceil((e.label?.length ?? 0) * 4.5) + 6)
    let path: string
    let labelX = a.x
    let labelY = a.y + (d * laneHeight) / 2
    if (a.row === t.row && t.x === a.x + pitch) {
      path = ['M', a.x + w, a.y, 'H', t.x - w - 2].join(' ')
    } else if (straight) {
      path = ['M', a.x, a.y + d * h, 'V', t.y - d * (h + 2)].join(' ')
      // Leave the right-hand gutter clear if the next decision routes
      // back through this gap. Otherwise the two labels can overlap.
      const returnsRight = outgoing.get(e.to)?.some(id => {
        const target = positions.get(id)!
        return target.x > t.x && (t.row - target.row) * d > 1
      })
      const leftFits = a.x - 2 * half - 9 > laneLabel
      labelX = a.x + ((returnsRight && leftFits) || a.x + 2 * half + 9 >= width ? -half - 8 : half + 8)
    } else if (e.label && !adjacent && a.row !== t.row && a.x !== t.x) {
      // Keep a long alternate branch away from the primary vertical path.
      const rail = t.x - (dx * pitch) / 2
      const start = a.x + dx * 44
      // A second exit in the same direction would share the first line.
      // Use a clear horizontal span beside the task for the farther exit.
      const distance = (t.x - a.x) * dx
      const split = distance >= 2 * pitch && outgoing.get(e.from)?.some(id => {
        const other = positions.get(id)!
        const offset = (other.x - a.x) * dx
        return offset > 0 && offset < distance && (other.row - a.row) * d > 0
      })
      const clear = split && ![...positions.values()].some(p =>
        p.row === a.row && (p.x - a.x) * dx > 0 && (p.x - rail) * dx < 0)
      if (clear) {
        path = ['M', a.x + dx * w, a.y, 'H', rail, 'V', t.y, 'H', t.x - dx * (w + 2)].join(' ')
        labelY = a.y
        labelX = (a.x + dx * w + rail) / 2
      } else {
        path = ['M', start, a.y + d * h, 'V', labelY, 'H', rail, 'V', t.y, 'H', t.x - dx * (w + 2)].join(' ')
        labelX = start + dx * (half + 8)
      }
    } else if (a.row === t.row) {
      const y = a.y + laneHeight / 2 - 4
      path = ['M', a.x - 28, a.y + h, 'V', y, 'H', t.x + 28, 'V', t.y + h + 2].join(' ')
      labelY = y - 5
    } else {
      // Travel vertically inside a column gutter, never across a task.
      const side = a.x === t.x ? 1 : dx
      const rail = a.x + (side * pitch) / 2
      const approach = Math.abs(t.x - rail) <= pitch / 2
      const y = t.y - (d * laneHeight) / 2
      path = [
        'M',
        a.x + side * w,
        a.y,
        'H',
        rail,
        'V',
        approach ? t.y : y,
        ...(approach ? ['H', t.x - Math.sign(t.x - rail) * (w + 2)] : ['H', t.x, 'V', t.y - d * (h + 2)]),
      ].join(' ')
      labelX = rail + (side > 0 ? -82 : 82)
    }
    if (e.label) {
      labelY = Math.min(roles.length * laneHeight - 10, Math.max(10, labelY))
      const options = [
        labelX,
        a.x,
        t.x,
        ...Array.from({ length: Math.floor((width - laneLabel) / 160) }, (_, i) => laneLabel + 82 + i * 160),
      ]
      labelX =
        options.find(
          (x) =>
            x > laneLabel + half &&
            x < width - half &&
            !placed.some((p) => Math.abs(p.x - x) < p.half + half + 4 && Math.abs(p.y - labelY) < 20),
        ) ?? a.x
      placed.push({ x: labelX, y: labelY, half })
    }
    return { ...e, path, labelX, labelY }
  })
  return { roles, ordered, positions, routes, width, taskWidth, height: roles.length * laneHeight }
}

export function updateStep(
  b: Blueprint,
  id: string,
  changes: Partial<Pick<ProcessNode, 'lane' | 'label' | 'description' | 'instructions' | 'startPlan'>>,
): Blueprint {
  return { ...b, reviewStatus: 'draft', nodes: b.nodes.map(n => {
    if (n.id !== id) return n
    const result = { ...n, ...changes }
    if (!result.startPlan) delete result.startPlan
    return result
  }) }
}

export function insertStep(b: Blueprint, edgeId: string, step: ProcessNode): Blueprint {
  const edge = b.edges.find((e) => e.id === edgeId)
  if (!edge) throw Error('Choose a route')
  const nodes = [...b.nodes]
  nodes.splice(nodes.findIndex((n) => n.id === edge.from) + 1, 0, step)
  return {
    ...b,
    reviewStatus: 'draft',
    nodes,
    edges: b.edges.flatMap((e) =>
      e.id === edgeId
        ? [
            { ...edge, to: step.id },
            { id: 'route-' + step.id, from: step.id, to: edge.to },
          ]
        : [e],
    ),
  }
}
