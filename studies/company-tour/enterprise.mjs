import { trace } from './layout.mjs'

// One tile per company adoption in this study. Coordinates describe the
// relationship diagram, never geography or a physical shared office.
export function campus(companies, shared, capabilities) {
  const byId = new Map(capabilities.map((c) => [c.company, c]))
  if (byId.size !== capabilities.length || byId.size !== companies.length)
    throw Error('Ambiguous capability mapping')
  const ids = new Set()
  const rows = companies
    .map((c) => {
      const id = c.scope[0]
      const cap = byId.get(id)
      if (
        !cap ||
        ids.has(id) ||
        cap.companyVersion !== c.scope[1] ||
        cap.process !== c.scope[2] ||
        cap.processVersion !== c.scope[3] ||
        cap.revision !== c.scope[5] ||
        !cap.id ||
        !cap.name ||
        cap.blueprint !== c.scope[4]
      )
        throw Error('Check capability mapping')
      ids.add(id)
      const reviews = c.route.filter((s) => s.shared === shared.id)
      if (
        reviews.length > 1 ||
        reviews.some((s) => !c.nodes.some((n) => n.key === s.key && n.kind === 'approval'))
      )
        throw Error('Check shared review mapping')
      const outside = new Set(c.unmapped)
      const guided = new Set(c.route.map((s) => s.id))
      const extra = trace(c).route.filter((s) => outside.has(s.id))
      if (
        outside.size !== c.unmapped.length ||
        outside.size !== extra.length ||
        guided.size !== c.route.length ||
        c.nodes.some((s) => outside.has(s.id) === guided.has(s.id)) ||
        extra.some((s) => s.key !== JSON.stringify([...c.scope, s.id]))
      )
        throw Error('Check step coverage')
      return {
        id,
        extra: extra.map(({ key, title }) => ({ key, title })),
        key: JSON.stringify([...c.scope, cap.id]),
        company: c.company,
        capability: cap.name,
        area: c.area,
        process: c.name,
        revision: c.revision,
        review: reviews[0]?.key,
        outside: c.unmapped.length,
        total: c.nodes.length,
        style: cap.style,
      }
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  return rows.map((r, i) => ({ ...r, x: 7 * (i - (rows.length - 1) / 2) }))
}
