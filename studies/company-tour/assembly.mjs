// Presentation order does not identify a scenario or its evidence.
export function supportsReview(model, review) {
  const pin = review.identity
  return (
    !!pin?.digest &&
    model.digest === pin.digest &&
    model.source === pin.source &&
    model.revision === pin.revision &&
    model.process === pin.process
  )
}

// Derive every stage from one projection. New roles never imply new authority.
export function assemble(model) {
  const byId = new Map(model.rows.map((row) => [row.id, row]))
  const seen = new Set()
  const stages = []
  const intro = model.frames[0]
  const layers = [
    ['Company plan', ['company'], 'Start with the company. Each floor will represent a business area.'],
    ['Core records', ['core'], 'Check the source of the facts before deciding what to automate.'],
    [
      'Business areas',
      ['area'],
      'Follow the work across teams. These floors describe responsibilities, even for remote teams.',
    ],
    [
      'Processes',
      ['process', 'room'],
      'Find the process and the teams it connects. Each room groups related work.',
    ],
    ['People and agents', ['role', 'agent'], 'Look for the person who owns the decision.'],
    [
      'Apps and skills',
      ['app', 'skill', 'businessSkill', 'connector'],
      'See which tools and connections support the work.',
    ],
    [
      'Workflow connections',
      ['workflow', 'step', 'control'],
      'Follow the handoffs and check who makes the decision.',
    ],
    ['Operating model', [], intro.metric + ' · ' + intro.text],
  ]
  for (const [title, kinds, caption] of layers) {
    const last = !kinds.length
    const added = model.rows.filter((o) => !seen.has(o.id) && (last || kinds.includes(o.kind)))
    if (!last && !added.length) continue
    const selected = last ? intro.id : kinds.flatMap((kind) => added.filter((o) => o.kind === kind))[0].id
    for (const o of added) for (const id of o.path) seen.add(id)
    const rows = model.rows.filter((o) => seen.has(o.id))
    const links = model.links.filter((e) => seen.has(e.from) && seen.has(e.to))
    const floors = model.floors
      .filter((f) => seen.has(f.id))
      .map((f) => ({
        ...f,
        spaces: f.spaces
          .map((s) => ({ ...s, items: s.items.filter((id) => seen.has(id)) }))
          .filter((s) => s.items.length),
      }))
      .filter((f) => f.spaces.length || byId.get(f.id).kind === 'area')
    const decision = model.links.find((e) => e.type === 'approves' && seen.has(e.from))
    const lead = decision && kinds.includes('role') ? decision.from : selected
    const detail =
      decision && kinds.includes('role')
        ? 'This role makes the decision. The workflow will show where.'
        : caption
    stages.push({
      title: title === 'People and agents' && !added.some((o) => o.kind === 'agent') ? 'People' : title,
      caption: detail,
      selected: lead,
      display: last ? model : { ...model, rows, links, floors, plan: model.floors },
    })
  }
  return stages
}
