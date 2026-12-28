// Display-only contract. Geometry never determines who can approve a step.
export function projection({ source, revision, process, objects, relations, events, asOf, credit, digest }) {
  const seen = new Map()
  const rows = objects.map(({ id, parent, kind, name, code }) => {
    if (seen.has(id) || !id) throw Error('Ambiguous object')
    const row = { id, parent, kind, name, code }
    seen.set(id, row)
    return row
  })
  const company = rows.find((o) => o.kind === 'company')
  if (
    !company ||
    rows.filter((o) => o.kind === 'company').length !== 1 ||
    seen.get(process)?.kind !== 'process'
  )
    throw Error('Missing scope')
  const floors = rows.filter((o) => o.kind === 'area').map((o) => ({ id: o.id, name: o.name, spaces: [] }))
  const common = { id: company.id, name: 'Shared services', spaces: [] }
  for (const o of rows) {
    const path = []
    for (let item = o; item; item = seen.get(item.parent)) {
      if (path.includes(item.id)) throw Error('Parent loop')
      path.unshift(item.id)
    }
    if (path[0] !== company.id) throw Error('Missing parent')
    const floor = floors.find((f) => path.includes(f.id)) ?? common
    const room = path.map((id) => seen.get(id)).find((x) => x.kind === 'room')
    o.path = path
    o.floor = floor.id
    o.space = room?.id ?? floor.id
    if (o.kind === 'company' || o.kind === 'area') continue
    let space = floor.spaces.find((s) => s.id === o.space)
    if (!space) {
      space = { id: o.space, name: room?.name ?? floor.name, items: [] }
      floor.spaces.push(space)
    }
    space.items.push(o.id)
  }
  if (common.spaces.length || !floors.length) floors.unshift(common)
  const links = relations.map(({ from, to, type, label }) => {
    const a = seen.get(from),
      b = seen.get(to)
    if (!a || !b) throw Error('Missing endpoint')
    return { from, to, type, label, cross: a.floor !== b.floor }
  })
  const frames = events.map(({ id, text, metric }) => {
    if (!seen.has(id)) throw Error('Missing event')
    return { id, text, metric }
  })
  if (!frames.length) throw Error('Missing scenario')
  return {
    source,
    revision,
    process,
    asOf,
    credit,
    digest,
    company: company.name,
    rows,
    links,
    floors,
    frames,
  }
}
