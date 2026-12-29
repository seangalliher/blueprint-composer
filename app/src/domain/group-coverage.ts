import { traceGoals } from './goal-trace.js'
import { decisionsForTarget, goalEvidence } from './goal-evidence.js'
import { compareLink, knownRevision, sharedWarning, type SharedState } from './studio-evidence.js'
import type { StudioComparison } from './company-design.js'
import type { BusinessModel } from './business-model.js'
import type { CompanyChange } from './company-change.js'
import type { Directory } from './companies.js'
import type { Improvement } from './improvements.js'
import type { TreeEntry } from './object-tree.js'
import type { Holding } from './ownership.js'
import { fieldValue } from './operating-history.js'
import { activeReports, type Report } from './operating-history.js'
import { componentKey, indexObjects } from './object-tree.js'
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
  baselines: ReadonlyMap<string, string> = new Map(),
  readChecks?: (company: string, process: TreeEntry['p']) => StudioComparison[],
) {
  const active = activeReports(reports, date)
  const objects = indexObjects(entries, '').processes
  const byId = new Map(entries.map((e) => [e.p.id, e]))
  const goalsByCompany = new Map<string, ReturnType<typeof traceGoals>>()
  const companies = directory.companies.map((c) => ({ id: c.id, name: companyLabel(c) }))
  const deploymentKey = (company:string, target:{environmentId:string; workflowId:string}) =>
    JSON.stringify([company,target.environmentId.toLowerCase(),target.workflowId.toLowerCase()])
  const bindings = directory.adoptions.map(a=>{
    const entry = byId.get(a.processId)
    const checks = entry && readChecks?.(a.companyId,entry.p)
    return {a,entry,checks}
  })
  // Include every current adopter before applying report dates or process filters.
  const groups = new Map<string,(SharedState & {process:string})[]>()
  for (const {a,entry,checks} of bindings) {
    if (!entry?.b || entry.companyId!==a.companyId || entry.b.id!==a.blueprintId) continue
    for (const w of entry.p.workflows) {
      const ref = studioWorkflowIdentity(w.url)
      if (!ref || w.blueprintVersion!==entry.b.version) continue
      const key = deploymentKey(a.companyId,ref)
      const uses = groups.get(key) ?? []
      const {discrepancy} = compareLink(checks,a.processId,ref.environmentId,ref.workflowId,w.lifecycle)
      uses.push({process:a.processId,stage:w.lifecycle,verification:w.verification,serviceRevision:w.serviceRevision,discrepancy})
      groups.set(key,uses)
    }
  }
  const disputes = new Map<string,string>()
  for (const [key,uses] of groups) {
    if (new Set(uses.map(u=>u.process)).size<2) continue
    const warning = sharedWarning(uses)
    if (warning) disputes.set(key,'Shared workflow · '+warning)
  }
  const rows = bindings.map(({a,entry,checks}) => {
    const id = a.processId
    const b = entry?.b
    const p = entry?.p
    function comparison(target: { environmentId:string; workflowId:string }, stage:string,revision:number) {
      const shared = revision===b?.version && disputes.get(deploymentKey(a.companyId,target))
      const {check,discrepancy} = compareLink(checks,id,target.environmentId,target.workflowId,stage)
      if (check && discrepancy) return { checkedAt:check.checkedAt, discrepancy }
      return shared ? {checkedAt:undefined,discrepancy:shared} : undefined
    }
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
    // The company filter groups by asset. Preserve each individual assignment
    // within a process so a report for one step never stands in for another.
    const components = (objects.get(id) ?? []).flatMap(o =>
      o.uses.filter(u => u.entry.p.id === id).map(use => {
      const assetId = componentKey(a.companyId, o.id)
      const node = b?.nodes.find((n) => n.id === use?.step)
      const assignment = entry?.valid
        ? entry.s?.assignments.find((x) => x.stepId === node?.id)
        : undefined
      const link = use?.workflow
        ? p?.workflows.find((w) => {
            const ref = studioWorkflowIdentity(w.url)
            return (
              ref &&
              w.blueprintVersion === b?.version &&
              JSON.stringify(['studio', ref.environmentId, ref.workflowId]) === o.id
            )
          })
        : undefined
      const owner = o.kind === 'Process owner'
      const agent = o.kind === 'Agent step' || o.kind === 'Agent'
      return {
        id: componentKey(a.companyId,o.id,use.assignmentId),
        assetId,
        name: o.kind + ' · ' + (link?.name ?? o.title),
        kind: o.kind,
        missing: use.missing || !!use.priorRevision || entry?.companyId !== a.companyId || b?.id !== a.blueprintId,
        detail: use?.detail,
        step: node?.id,
        stepName: node?.label,
        role: owner ? p?.ownerRole : assignment?.owner || node?.lane,
        task: agent ? assignment?.contribution : undefined,
        workflow: use?.workflow ? o.id : undefined,
      }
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
    const assignmentKeys = new Map(
      ['owner', ...(b?.nodes.flatMap((n) => ['role:' + n.id, 'task:' + n.id]) ?? [])].map((key) => [
        JSON.stringify([id, b?.id, key]),
        key,
      ]),
    )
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
            tolerance: c.baseline.fields.find((f) => f.key === 'tolerance')?.value,
            exception: c.edits.find((e) => e.key === 'tolerance')?.value,
            baselineOwner: fieldValue(q, 'owner'),
            baselineReviewer: fieldValue(q, 'reviewer'),
            owner: fieldValue(q, 'owner', c),
            reviewer: fieldValue(q, 'reviewer', c),
            current: q.blueprint === b?.id && q.revision === b.version && q.version === p?.version,
            aligned:
              baselines.get(a.companyId) === c.fingerprint &&
              c.baseline.version === directory.companies.find((co) => co.id === a.companyId)?.version &&
              q.strategy === (entry?.valid ? entry.s?.version : undefined),
            assignments: q.fields.flatMap((f) => {
              const field = assignmentKeys.get(f.key)
              return field ? [{ field, from: f.value, to: fieldValue(q, field, c) }] : []
            }),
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
      .flatMap(h => (['baseline','later'] as const).map(stage => ({ h, stage, sample:h[stage] })))
      .flatMap(({h,stage,sample}) => {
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
        const visits = new Map<string, number>()
        let count = 0
        for (const record of t.records) {
          const seen = new Set(
            record.events
              .filter(
                (e) => e.at.slice(0, 10) === date && Date.parse(e.at) <= Date.parse(sample.recorded),
              )
              .map((e) => e.step),
          )
          if (seen.size) count++
          for (const step of seen) visits.set(step, (visits.get(step) ?? 0) + 1)
        }
        if (!target || !count) return []
        const link = p?.workflows.find(
          (w) =>
            w.url === t.deployment &&
            w.lifecycle === 'published' &&
            w.verification === 'service-verified' &&
            knownRevision(w.serviceRevision) && w.serviceRevision === t.revision &&
            w.blueprintVersion === t.version,
        )
        const conflict = link && comparison(target,link.lifecycle,link.blueprintVersion)
        const current = !!link && !conflict && t.version === b.version && t.processVersion === p?.version
        // The selected day identifies activity. A saved decision covers its whole
        // cohort and can have been recorded later. Never project it onto a day.
        if (current && h.reviews?.length && !goalsByCompany.has(a.companyId))
          goalsByCompany.set(a.companyId,traceGoals(directory.companies.find(c=>c.id===a.companyId),model,entries))
        const trace = goalsByCompany.get(a.companyId)?.get(id)
        const rows = current && entry && trace?.paths.length && h.reviews?.length
          ? goalEvidence(entry, {history:[h], patterns:[], studioChecks:checks}, Date.now())
              .filter(row => row.stage===stage && !row.simulation && row.revisionCurrent)
          : []
        const outcomes = rows.length && trace ? trace.paths.flatMap(path => {
          const decision = decisionsForTarget(rows,path.result.id,trace.revision)[0]
          if (!decision || decision.review.reference!==h.id) return []
          const {review,context} = decision
          return [{
            strategy:trace.strategy, objective:path.objective.name, owner:review.owner,
            capabilities:path.capabilities.map(c=>c.name), goalRevision:trace.revision,
            metric:review.target.metric, target:review.target.target, period:review.target.period,
            start:review.start,end:review.end,recorded:review.recorded,unit:review.unit,
            reading:review.reading,decision:review.decision,context,
          }]
        }) : []
        return [
          {
            ...target,
            conflict,
            count,
            visits: Array.from(visits, ([step, cases]) => ({ step, cases })),
            service: t.revision,
            revision: t.version,
            version: t.processVersion,
            current, outcomes,
          },
        ]
      })
    const builds = p?.workflows.flatMap((w) => {
      const target = studioWorkflowIdentity(w.url)
      const service=knownRevision(w.serviceRevision)
      if (w.verification !== 'service-verified' || !service || w.lifecycle === 'unknown' || !target) return []
      const conflict = comparison(target,w.lifecycle,w.blueprintVersion)
      return [{
        name: w.name,
        workflow: JSON.stringify(['studio', target.environmentId, target.workflowId]),
        lifecycle: w.lifecycle,
        service,
        revision: w.blueprintVersion,
        conflict,
        current: !conflict && w.blueprintVersion === b?.version,
      }]
    }) ?? []
    return {
      id,
      company: a.companyId,
      label: company?.name ?? 'Unknown company',
      source: a.sourceId,
      name: p?.name ?? 'Missing process',
      blueprint: b?.id,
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
export function rollout(rows: Row[]) {
  return rows.map((row) => {
    const earlier = row.observations.filter((o) => !o.current).length
    const matching = row.observations.length - earlier
    const workflows = new Set(
      row.cases
        .filter((c) => c.current)
        .map((c) => JSON.stringify([c.environmentId, c.workflowId, c.service])),
    )
    const state =
      matching || workflows.size
        ? earlier
          ? 'Mixed revisions'
          : 'Current revision'
        : earlier
          ? 'Earlier revision only'
          : 'Unknown'
    const stale = row.proposals.filter((p) => !p.current || !p.aligned).length
    return {
      id: row.id,
      company: row.label,
      name: row.name,
      state,
      matching,
      earlier,
      workflows: workflows.size,
      stale,
      aligned: row.proposals.length - stale,
    }
  })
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
      (!component || r.components.some((c) => (c.assetId === component || c.id === component) && !c.missing)),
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

export function componentView(row: Row, id: string) {
  const selected = row.components.find((c) => c.id === id && !c.missing)
  if (!selected) return
  const owner = selected.kind === 'Process owner'
  const people = owner ? row.observations.filter((o) => o.current) : []
  const reports = row.cases.flatMap((c) => {
    if (!c.current) return []
    const workflow = selected.workflow === JSON.stringify(['studio', c.environmentId, c.workflowId])
    if (selected.workflow && !workflow) return []
    const count = workflow ? c.count : c.visits.find((v) => v.step === selected.step)?.cases
    return count
      ? [{ workflow, count, service: c.service, environment: c.environmentId, workflowId: c.workflowId }]
      : []
  })
  const keys = owner
    ? ['owner']
    : selected.step
      ? [
          'role:' + selected.step,
          ...(['Agent', 'Agent step'].includes(selected.kind) ? ['task:' + selected.step] : []),
        ]
      : []
  const plans = row.proposals.map((p) => ({
    id: p.id,
    name: p.name,
    version: p.version,
    current: p.current && p.aligned,
    changes:
      p.current && p.aligned
        ? p.assignments
            .filter((x) => keys.includes(x.field))
            .map((x) => ({
              ...x,
              label: x.field.startsWith('task:')
                ? 'Agent task'
                : owner
                  ? 'Process owner'
                  : 'Step responsibility',
            }))
        : [],
  }))
  const build = selected.workflow ? row.builds.find(b => b.workflow === selected.workflow) : undefined
  return { selected, people, reports, plans, build }
}
