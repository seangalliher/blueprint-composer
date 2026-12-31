// The illustrative clock is independent of the browser's animation clock.
// An event may be absent. Never invent its actor or carry forward an approval.
export function orderCase(model, events) {
  const rows = new Map(model.rows.map((o) => [o.id, o]))
  const ids = new Set()
  const list = events.map(({ at, order, event, actor, step, evidence, id, text, metric }) => {
    if (
      !event ||
      ids.has(event) ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      !Number.isSafeInteger(order) ||
      order < 0 ||
      ![actor, step].includes(id) ||
      !['role', 'agent'].includes(rows.get(actor)?.kind) ||
      rows.get(step)?.kind !== 'step' ||
      !Array.isArray(evidence) ||
      !evidence.length ||
      evidence.some((e) => typeof e !== 'string' || !e.trim())
    )
      throw Error('Invalid case event')
    ids.add(event)
    const person = rows.get(actor)
    const kind = person.kind === 'agent' ? 'Agent advice' : 'Human action'
    return Object.freeze({
      at,
      order,
      event,
      actor,
      step,
      evidence: Object.freeze([...new Set(evidence)]),
      id,
      text,
      metric,
      kind,
    })
  })
  if (!list.length) throw Error('Missing case')
  list.sort((a, b) => a.at - b.at || a.order - b.order)
  if (list.some((item, index) => item.order !== index)) throw Error('Incomplete or ambiguous case sequence')
  return Object.freeze(list)
}
