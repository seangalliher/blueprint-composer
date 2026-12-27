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

export function invoiceMix(before: Trace, after: Trace) {
  if (before.company !== after.company || before.process !== after.process ||
      before.blueprint !== after.blueprint || before.source !== after.source ||
      !before.records.length || !after.records.length) return
  const rows = cases.map(scenario => ({
    scenario, prior: group(before, scenario), later: group(after, scenario),
  })).filter(row => row.prior || row.later)
  return {
    rows,
    changed: rows.some(({ prior, later }) =>
      (prior?.count ?? 0) * after.records.length !== (later?.count ?? 0) * before.records.length),
    partial: [before, after].some(t => t.records.length !== t.population),
    synthetic: before.source === 'synthetic',
  }
}
