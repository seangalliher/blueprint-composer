import { activeReports, reportKey, type Report } from './operating-history.js'

const day = 86400000

// Use only the filtered, chronologically ordered history returned by reportTimeline.
// Merge overlapping intervals without allocating a row for every day or site.
export function reportScale(history: Report[]) {
  if (!history.length) return
  const first = history[0].start
  const origin = Date.parse(first)
  const offset = (date: string) => (Date.parse(date) - origin) / day
  const dateAt = (index: number) => new Date(origin + index * day).toISOString().slice(0, 10)
  const bands: { start: number; end: number }[] = []
  for (const r of history) {
    const start = offset(r.start)
    const end = offset(r.end)
    const prior = bands.at(-1)
    if (prior && start <= prior.end + 1) prior.end = Math.max(prior.end, end)
    else bands.push({ start, end })
  }
  const last = Math.min(offset('9999-12-31'), bands.at(-1)!.end + 1)
  return { first, last, bands, offset, dateAt }
}

function difference(a: Report | undefined, b: Report | undefined) {
  if (!a) return 'Coverage begins'
  if (!b) return 'Coverage unknown'
  if (a.previous === b.previous) return 'Same report'
  const changes: string[] = []
  if (a.name !== b.name) changes.push('Process name')
  if (a.version !== b.version) changes.push('Process version')
  if (a.blueprint !== b.blueprint || a.revision !== b.revision) changes.push('Blueprint')
  if (a.control !== b.control) changes.push('Control')
  if (a.owner !== b.owner) changes.push('Owner')
  if (a.reviewer !== b.reviewer) changes.push('Reviewer')
  return changes.length ? changes.join(', ') + ' changed' : 'Evidence updated'
}

export function reportTimeline(
  company: string,
  reports: Report[],
  date: string,
  cutoff: string,
  compare: string,
) {
  // Only the append sequence breaks ties. Recorded timestamps can coincide.
  const known = reports
    .filter((r) => r.company === company && r.recorded.slice(0, 10) <= cutoff)
    .sort((a, b) => a.previous - b.previous)
  const dates = new Set<string>()
  for (const r of known) {
    dates.add(r.start)
    if (r.end < '9999-12-31') dates.add(new Date(Date.parse(r.end) + 86400000).toISOString().slice(0, 10))
  }
  const boundaries = [...dates].sort()
  const at = (d: string) => new Map(activeReports(known, d).map((r) => [reportKey(r), r]))
  const current = at(date)
  const prior = at(compare)
  const entries = Array.from(new Set([...current.keys(), ...prior.keys()]), (key) => {
    const before = prior.get(key),
      after = current.get(key)
    return { key, before, after, change: compare ? difference(before, after) : 'Reported' }
  })
  return {
    entries,
    boundaries,
    previous: boundaries.findLast((d) => d < date),
    next: boundaries.find((d) => d > date),
    history: known.sort((a, b) => a.start.localeCompare(b.start) || a.previous - b.previous),
  }
}
