import type { BusinessModel } from './business-model.js'
import type { CompanyChange } from './company-change.js'
import type { Directory } from './companies.js'
import type { Improvement } from './improvements.js'
import type { TreeEntry } from './object-tree.js'
import type { Holding } from './ownership.js'
import { fieldValue } from './operating-history.js'
import { activeReports, type Report } from './operating-history.js'
import { indexObjects } from './object-tree.js'
import { companyLabel } from './companies.js'
import { studioWorkflowIdentity } from './process-catalog.js'

export function groupCoverage(
  directory: Directory,
  entries: TreeEntry[],
  goals: Map<string, BusinessModel | null>,
  edges: Holding[],
  reports: Report[],
  plans: CompanyChange[],
  history: Improvement[],
  date: string,
) {
  const active = activeReports(reports, date)
  const objects = indexObjects(entries, '').processes
  const byId = new Map(entries.map((e) => [e.p.id, e]))
  const companies = directory.companies.map((c) => ({ id: c.id, name: companyLabel(c) }))
  const rows = directory.adoptions.map((a) => {
    const id = a.processId
    const entry = byId.get(id)
    const b = entry?.b
    const p = entry?.p
    const company = companies.find((c) => c.id === a.companyId)
    const model = goals.get(a.companyId)
    const caps =
      model?.capabilities.flatMap((c) =>
        c.processes
          .filter((l) => l.processId === id)
          .map((l) => ({
            id: JSON.stringify([a.companyId, c.id]),
            name: c.name,
            current:
              model.companyId === a.companyId &&
              model.companyVersion === directory.companies.find((c) => c.id === a.companyId)?.version &&
              l.blueprintId === b?.id &&
              l.blueprintVersion === b.version &&
              l.processVersion === p?.version,
          })),
      ) ?? []
    const components = (objects.get(id) ?? []).map((o) => ({
      id: o.id,
      name: o.kind + ' · ' + o.title,
      missing: o.uses.filter((u) => u.entry.p.id === id).every((u) => u.missing || u.priorRevision),
    }))
    const observations = active
      .filter((r) => r.company === a.companyId && r.process === id)
      .map((r) => ({
        site: r.target,
        version: r.version,
        revision: r.revision,
        owner: r.owner,
        reviewer: r.reviewer,
        control: r.control,
        start: r.start,
        end: r.end,
        current: r.blueprint === b?.id && r.revision === b.version && r.version === p?.version,
      }))
    const proposals = plans
      .filter((c) => c.baseline.source === a.companyId)
      .flatMap((c) =>
        c.baseline.processes
          .filter((q) => q.source === id)
          .map((q) => ({
            id: c.id,
            name: c.name,
            version: c.version,
            revision: q.revision,
            schedule: c.schedule,
            owner: fieldValue(q, 'owner', c),
            reviewer: fieldValue(q, 'reviewer', c),
            current: q.blueprint === b?.id && q.revision === b.version && q.version === p?.version,
          })),
      )
    const simulations = history
      .filter((h) => h.company === a.companyId && h.process === id && h.blueprint === b?.id)
      .flatMap((h) => [h.baseline, h.later])
      .flatMap((s) =>
        s &&
        s.trace.source === 'synthetic' &&
        s.trace.company === a.companyId &&
        s.trace.process === id &&
        s.trace.blueprint === b?.id
          ? [
              {
                revision: s.trace.version,
                current: s.trace.version === b.version && s.trace.processVersion === p?.version,
              },
            ]
          : [],
      )
    const cases = history
      .filter(
        (h) =>
          h.company === a.companyId &&
          h.process === id &&
          h.blueprint === b?.id &&
          h.action.kind === 'Optimize',
      )
      .flatMap((h) => [h.baseline, h.later])
      .flatMap((sample) => {
        if (!sample || sample.summary.source !== 'observed') return []
        const t = sample.trace
        if (
          t.source !== 'observed' ||
          t.company !== a.companyId ||
          t.process !== id ||
          t.blueprint !== b?.id
        )
          return []
        const target = studioWorkflowIdentity(t.deployment)
        const count = t.records.filter((r) =>
          r.events.some(
            (e) => e.at.slice(0, 10) === date && Date.parse(e.at) <= Date.parse(sample.recorded),
          ),
        ).length
        if (!target || !count) return []
        const link = p?.workflows.find(
          (w) =>
            w.url === t.deployment &&
            w.lifecycle === 'published' &&
            w.verification === 'service-verified' &&
            w.serviceRevision === t.revision &&
            w.blueprintVersion === t.version,
        )
        return [
          {
            ...target,
            count,
            service: t.revision,
            revision: t.version,
            version: t.processVersion,
            current: !!link && t.version === b.version && t.processVersion === p?.version,
          },
        ]
      })
    const builds =
      p?.workflows.flatMap((w) =>
        w.verification === 'service-verified' &&
        w.serviceRevision &&
        w.lifecycle !== 'unknown' &&
        studioWorkflowIdentity(w.url)
          ? [
              {
                name: w.name,
                service: w.serviceRevision,
                revision: w.blueprintVersion,
                current: w.blueprintVersion === b?.version,
              },
            ]
          : [],
      ) ?? []
    return {
      id,
      company: a.companyId,
      label: company?.name ?? 'Unknown company',
      source: a.sourceId,
      name: p?.name ?? 'Missing process',
      shared: byId.get(a.sourceId)?.p.name ?? p?.name ?? 'Missing source',
      revision: b?.version,
      version: p?.version,
      caps,
      components,
      observations,
      cases,
      proposals,
      simulations,
      builds,
    }
  })
  return { date, companies, edges, rows }
}

export type Coverage = ReturnType<typeof groupCoverage>
type Row = Coverage['rows'][number]
export const reported = (row: Row) => row.observations.length > 0 || row.cases.some((c) => c.current)
export const phases = {
  Design: (r: Row) => r.proposals.length > 0,
  Simulate: (r: Row) => r.simulations.some((s) => s.current),
  Build: (r: Row) => r.builds.some((b) => b.current),
  Operate: reported,
  Unknown: (r: Row) => !reported(r),
}
export function coverageFor(
  data: Coverage,
  root: string,
  children: boolean,
  source: string,
  cap: string,
  component: string,
) {
  const group = new Set(root ? [root] : data.companies.map((c) => c.id))
  if (children && root)
    for (const owner of group)
      for (const edge of data.edges) if (edge.owner === owner) group.add(edge.child)
  const rows = data.rows.filter(
    (r) =>
      group.has(r.company) &&
      (!source || r.source === source) &&
      (!cap || r.caps.some((c) => c.id === cap && c.current)) &&
      (!component || r.components.some((c) => c.id === component && !c.missing)),
  )
  const count = (items: Row[]) => new Set(items.map((r) => r.source)).size
  return {
    rows,
    total: count(rows),
    counts: Object.entries(phases).map(([phase, test]) => ({ phase, value: count(rows.filter(test)) })),
    empty: data.companies.filter((c) => group.has(c.id) && !rows.some((r) => r.company === c.id)),
    partial: count(
      rows.filter((r) => !reported(r) && rows.some((o) => o.source === r.source && reported(o))),
    ),
  }
}
