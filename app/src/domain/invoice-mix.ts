import { studioWorkflowIdentity } from './process-catalog'
import { cases, type Scenario } from './invoice-replay'
import type { Trace } from './invoice-trace'

// Compare proportions using integer counts. Rounded percentages can hide mix shifts.
function group(trace: Trace, scenario: Scenario) {
  const rows = trace.records.filter(r => r.scenario === scenario)
  if (!rows.length) return
  const visits = rows.flatMap(r => r.events)
  const mean = (field: 'minutes' | 'credits') => visits.some(e => e[field] === null)
    ? null : visits.reduce((n, e) => n + e[field]!, 0) / rows.length
  return {
    count: rows.length,
    minutes: mean('minutes'),
    credits: mean('credits'),
    incorrect: rows.filter(r => r.correct === false).length,
    unknown: rows.filter(r => r.correct === null).length,
  }
}

type Group = NonNullable<ReturnType<typeof group>>
type Row = { prior?: Group; later?: Group }

// Direct standardization. Use the original case distribution, never extrapolate
// a missing scenario or silently drop cases with incomplete measurements.
function standardized(rows: Row[], before: Trace, after: Trace) {
  if (before.source === 'observed') {
    const environment = studioWorkflowIdentity(before.deployment)?.environmentId
    if (!environment || environment !== studioWorkflowIdentity(after.deployment)?.environmentId)
      return { reason: 'Confirm both samples come from the same Studio environment.' } as const
  }
  if (rows.some(row => !row.prior || !row.later))
    return { reason: 'Each scenario needs cases in both samples. Compare individual scenarios below.' } as const

  function mean(field: 'minutes' | 'credits' | 'incorrect', period: 'prior' | 'later', fixed: boolean) {
    let total = 0
    let count = 0
    for (const row of rows) {
      const group = row[period]!
      const weight = fixed ? row.prior!.count : group.count
      const value = field === 'incorrect'
        ? group.unknown ? null : 100 * group.incorrect / group.count
        : group[field]
      if (value === null) return null
      total += value * weight
      count += weight
    }
    return total / count
  }
  const compare = (field: Parameters<typeof mean>[0]) => ({
    before: mean(field, 'prior', false),
    after: mean(field, 'later', false),
    fixed: mean(field, 'later', true),
  })
  return { minutes: compare('minutes'), credits: compare('credits'), incorrectPercent: compare('incorrect') }
}

export function invoiceMix(before: Trace, after: Trace) {
  if (before.company !== after.company || before.process !== after.process ||
      before.blueprint !== after.blueprint || before.source !== after.source ||
      !before.records.length || !after.records.length) return
  const rows = cases.map(scenario => ({
    scenario, prior: group(before, scenario), later: group(after, scenario),
  })).filter(row => row.prior || row.later)
  const changed = rows.some(({ prior, later }) =>
    (prior?.count ?? 0) * after.records.length !== (later?.count ?? 0) * before.records.length)
  return {
    rows,
    changed,
    comparison: changed ? standardized(rows, before, after) : undefined,
    partial: [before, after].some(t => t.records.length !== t.population),
    synthetic: before.source === 'synthetic',
  }
}
