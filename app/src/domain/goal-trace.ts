import { sameRevision, type BusinessModel } from './business-model.js'
import type { Company } from './companies.js'
import type { TreeEntry } from './object-tree.js'

type Objective = BusinessModel['objectives'][number]
type Result = Objective['results'][number]
export type GoalPath = {
  objective: Objective
  result: Result
  capabilities: BusinessModel['capabilities']
}
export type GoalTrace = {
  paths: GoalPath[]
  strategy: string
  revision: number
  outdated: boolean
  terms: string
}

// Group by stable result ID within each process. Several capabilities can
// support one target, and equal names can represent different objectives.
export function traceGoals(company: Company | undefined, model: BusinessModel | null | undefined, entries: Pick<TreeEntry,'p'|'b'|'companyId'>[]) {
  const traces = new Map<string, GoalTrace>()
  if (!company || !model || model.companyId !== company.id) return traces
  const byProcess = new Map(entries.filter(e => e.companyId === company.id).map(e => [e.p.id, e]))
  const byCapability = new Map<string, { objective: Objective; result: Result }[]>()
  for (const objective of model.objectives) {
    for (const result of objective.results) {
      for (const id of result.capabilities) {
        const refs = byCapability.get(id) ?? []
        refs.push({ objective, result })
        byCapability.set(id, refs)
      }
    }
  }
  const grouped = new Map<string, Map<string, GoalPath>>()
  for (const capability of model.capabilities) {
    const refs = byCapability.get(capability.id)
    if (!refs?.length) continue
    for (const link of capability.processes) {
      const entry = byProcess.get(link.processId)
      if (!entry) continue
      const trace: GoalTrace = traces.get(link.processId) ?? {
        paths: [], strategy: model.strategy, revision: model.version, outdated: false, terms: '',
      }
      traces.set(link.processId, trace)
      if (model.companyVersion !== company.version || !entry.b || entry.p.blueprintId !== entry.b.id ||
          !sameRevision(link, { processId: entry.p.id, processVersion: entry.p.version,
            blueprintId: entry.b.id, blueprintVersion: entry.b.version })) {
        trace.outdated = true
        continue
      }
      const paths = grouped.get(link.processId) ?? new Map<string, GoalPath>()
      grouped.set(link.processId, paths)
      for (const ref of refs) {
        let path = paths.get(ref.result.id)
        if (!path) {
          path = { ...ref, capabilities: [] }
          paths.set(ref.result.id, path)
          trace.paths.push(path)
        }
        path.capabilities.push(capability)
      }
    }
  }
  for (const trace of traces.values()) {
    if (trace.paths.length) trace.terms = [trace.strategy,
      ...trace.paths.flatMap(({ objective, result, capabilities }) => [
        objective.name, objective.owner, result.metric, result.period, ...capabilities.map(c => c.name),
      ]),
    ].join(' ').toLowerCase()
  }
  return traces
}
