import { goalEvidence, sampleMeasures } from './goal-evidence.js'
import type { Journal } from './improvements'
import type { TreeEntry } from './object-tree'

type Scope = Pick<TreeEntry, 'companyId' | 'p' | 'b'>
type Source = { entry: Scope; journal: Journal }
const topics = ['Incorrect outcomes', 'Route differences', 'Incomplete evidence', 'Check deployment'] as const
type Topic = typeof topics[number]

// Count affected companies, never add overlapping case samples or average
// percentages from different populations. Keep the route back to each sample.
export function enterpriseReports(sources: Source[], since: number, now: number) {
  if (!Number.isFinite(since) || !Number.isFinite(now) || since > now) throw new RangeError('Invalid report period')
  const rows = sources.flatMap(({ entry, journal }) =>
    goalEvidence(entry, journal, now).flatMap(row => {
      if (row.simulation || row.last < since) return []
      const { count, population, deviations, correct } = row.sample.summary
      const { incorrect, unknown } = sampleMeasures(row.sample)
      const themes: Topic[] = []
      const current = row.revisionCurrent && row.last <= now && row.first >= since && row.first <= row.last
      const historical = row.gaps.includes('Process or blueprint changed')
      if (!historical && !row.revisionCurrent) themes.push('Check deployment')
      if (!historical && (row.gaps.length || !current)) themes.push('Incomplete evidence')
      if (current && incorrect) themes.push('Incorrect outcomes')
      if (current && deviations) themes.push('Route differences')
      return [{
        company: entry.companyId, process: entry.p.id, reference: row.reference, stage: row.stage,
        environment: row.identity?.environmentId, workflow: row.identity?.workflowId,
        first: row.first, last: row.last, historical, themes,
        sample: current ? { count, population, correct, unknown, deviations } : null,
      }]
    }),
  )
  const distinct = new Map(rows.map(row => [
    JSON.stringify([row.company, row.process, row.reference, row.stage]), row,
  ]))
  const reports = [...distinct.values()].sort((a, b) => b.last - a.last)
  const companies = (items: typeof reports) => new Set(items.map(row => row.company)).size
  const attention = reports.filter(row => row.themes.length)
  return {
    reports,
    reportingCompanies: companies(reports.filter(row => row.sample)),
    attentionCompanies: companies(attention),
    themes: topics.flatMap(topic => {
      const matches = attention.filter(row => row.themes.includes(topic))
      return matches.length ? [{ topic, companies: companies(matches), matches }] : []
    }),
  }
}
