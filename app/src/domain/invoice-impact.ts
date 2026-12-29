import { decimal } from './economics.js'
import { z } from 'zod'
import { cashRecord, compareCash } from './invoice-cash.js'

const key = z.string().trim().min(1).max(160)
const count = z.int().nonnegative().max(1_000_000_000)
const period = z.strictObject({
  start: z.iso.date(),
  end: z.iso.date(),
  revision: key,
  source: key,
  versions: z
    .array(
      z.strictObject({
        version: z.int().positive(),
        cash: cashRecord.nullish(),
        recorded: z.iso.datetime(),
        reason: key,
        eligible: count.nullable(),
        cases: count.nullable(),
        reopened: count.nullable(),
        minutes: z.number().nonnegative().max(1e12).nullable(),
      }),
    )
    .min(1)
    .max(100),
})
const site = z.strictObject({
  company: key,
  site: key,
  environment: key,
  adopted: z.iso.date().nullable(),
  before: period,
  after: period,
  comparable: z.boolean(),
  overlappingChanges: z.boolean(),
})
const input = z.strictObject({
  process: key,
  population: key,
  definition: key,
  ceilingPercent: z.number().min(0).max(100),
  targetMinutes: z.number().nonnegative(),
  minimumMinutes: z.number().nonnegative(),
  minimumCases: count.positive(),
  sites: z.array(site).min(1).max(1000),
  reference: site.optional(),
})
type Period = z.infer<typeof period>
type Site = z.infer<typeof site>
type Plan = z.infer<typeof input>
type Totals = { cases: number; minutes: number; reopened: number }
const day = 86400000
const duration = (p: Period) => Date.parse(p.end) - Date.parse(p.start) + day

function read(p: Period, minimum: number, gaps: string[]): Totals | undefined {
  if (duration(p) <= 0) gaps.push('Invalid reporting period')
  let last = Date.parse(p.end) + day - 1
  for (const [i, v] of p.versions.entries()) {
    if (v.version !== i + 1 || Date.parse(v.recorded) <= last)
      gaps.push('Check version order and reporting close')
    last = Date.parse(v.recorded)
  }
  const { eligible, cases, minutes, reopened } = p.versions.at(-1)!
  if (!eligible || !cases || minutes === null || reopened === null) {
    gaps.push('Missing totals or denominator')
    return
  }
  if (cases !== eligible || reopened > cases) gaps.push('Check full coverage and reopened cases')
  if (cases < minimum) gaps.push('Below minimum case count')
  return { cases, minutes, reopened }
}

// Align the submitted decimals before summing or comparing means. Rounding
// a displayed average first can change an inclusive threshold decision.
function minuteUnits(values:number[]) {
  const parts = values.map(decimal)
  const scale = parts.reduce((max,p) => p.denominator > max ? p.denominator : max, 1n)
  const units = parts.map(p => p.numerator * (scale / p.denominator))
  const minutes = (n:bigint) => Number(String(n) + 'e-' + (String(scale).length - 1))
  return {units,minutes}
}

export function changes(plan: Pick<Plan,'ceilingPercent'|'minimumMinutes'|'targetMinutes'>, before: Totals, after: Totals) {
  const from = before.minutes / before.cases
  const to = after.minutes / after.cases
  const {units:[a,b,minimum,target],minutes} = minuteUnits([
    before.minutes,after.minutes,plan.minimumMinutes,plan.targetMinutes,
  ])
  const left = BigInt(before.cases)
  const right = BigInt(after.cases)
  const difference = b * left - a * right
  const threshold = minimum * left * right
  const delta = minutes(difference) / Number(left * right)
  const prior = (100 * before.reopened) / before.cases
  const rate = (100 * after.reopened) / after.cases
  const breach = rate > plan.ceilingPercent
  const faster = difference < 0n && -difference >= threshold
  const slower = difference > 0n && difference >= threshold
  const better = faster || rate < prior
  const worse = slower || rate > prior || breach
  return {
    before,
    after,
    from,
    to,
    delta,
    relativePercent: from === 0 ? null : (100 * delta) / from,
    minutesAboveTarget: minutes(b - target * right) / after.cases,
    grossCapacityHours: (-delta * after.cases) / 60,
    prior,
    rate,
    percentagePoints: rate - prior,
    breach,
    status: better && worse ? 'Mixed' : better ? 'Improved' : worse ? 'Worse' : 'No meaningful change',
  }
}

function review(plan: Plan, row: Site, reference = false) {
  const gaps: string[] = []
  const { before, after, adopted } = row
  if (before.end >= after.start || duration(before) !== duration(after)) gaps.push('Check comparable windows')
  if (!row.comparable || row.overlappingChanges)
    gaps.push('Check case mix, seasonality and concurrent changes')
  if (reference) {
    if (adopted || before.revision !== after.revision) gaps.push('Reference must be unchanged')
  } else if (!adopted || adopted <= before.end || adopted > after.start || before.revision === after.revision)
    gaps.push('Check rollout dates and operating revisions')
  const a = read(before, plan.minimumCases, gaps)
  const b = read(after, plan.minimumCases, gaps)
  const volumeChanged = a && b ? a.cases !== b.cases : null
  return { row, gaps, volumeChanged, result: a && b && !gaps.length ? changes(plan, a, b) : null }
}

export function pool(rows: Totals[]) {
  const {units,minutes} = minuteUnits(rows.map(r => r.minutes))
  return {
    cases: rows.reduce((sum,r) => sum + r.cases, 0),
    minutes: minutes(units.reduce((sum,v) => sum + v, 0n)),
    reopened: rows.reduce((sum,r) => sum + r.reopened, 0),
  }
}

// Reweight follow-up readings by baseline case shares. Only call after
// coverage, distinct sites and comparable periods have been established.
export function siteMix(rows: {before: Totals; after: Totals}[]) {
  if (rows.length < 2) return null
  const before = pool(rows.map(r => r.before))
  const after = pool(rows.map(r => r.after))
  let shifted = 0, minutes = 0, reopened = 0
  for (const row of rows) {
    if (row.before.cases <= 0 || row.after.cases <= 0) return null
    const weight = row.before.cases / before.cases
    shifted += Math.abs(weight - row.after.cases / after.cases)
    minutes += weight * (row.after.minutes / row.after.cases)
    reopened += weight * (100 * row.after.reopened / row.after.cases)
  }
  if (!shifted) return null
  function reading(baseline: number, actual: number, fixed: number) {
    // Avoid calling floating-point noise a reversal.
    const direction = (n: number) => Math.sign(Math.round(n * 1e6) - Math.round(baseline * 1e6))
    return { baseline, actual, fixed, reversed: direction(actual) * direction(fixed) < 0 }
  }
  return {
    minutes: reading(before.minutes / before.cases, after.minutes / after.cases, minutes),
    reopened: reading(100 * before.reopened / before.cases, 100 * after.reopened / after.cases, reopened),
  }
}

function compare(plan: Plan) {
  const { process, population, definition, ceilingPercent, targetMinutes, minimumMinutes, minimumCases } =
    plan
  const sites = plan.sites.map((row) => review(plan, row))
  const reference = plan.reference ? review(plan, plan.reference, true) : null
  const seen = new Set<string>()
  const anchor = plan.sites[0]
  const aligned = (row: Site) =>
    (['before', 'after'] as const).every(
      (k) => row[k].start === anchor[k].start && row[k].end === anchor[k].end,
    )
  const id = (row: Site) => JSON.stringify([row.company, row.site])
  const gaps: string[] = []
  for (const { row, result } of sites) {
    if (seen.has(id(row))) gaps.push('Duplicate site')
    seen.add(id(row))
    if (!aligned(row)) gaps.push('Site windows differ')
    if (!result) gaps.push('Incomplete site comparison')
  }
  const valid = sites.flatMap((s) => (s.result ? [s.result] : []))
  const pooled = gaps.length
    ? null
    : changes(plan, pool(valid.map((r) => r.before)), pool(valid.map((r) => r.after)))
  // A shift in volume between sites can reverse the trend for a whole company
  // even when every site and the enterprise average improved.
  const grouped = new Map<string, NonNullable<typeof pooled>[]>()
  if (pooled) {
    for (const { row, result } of sites) {
      const members = grouped.get(row.company) ?? []
      members.push(result!)
      grouped.set(row.company, members)
    }
  }
  const companies = Array.from(grouped, ([company, members]) => ({
    company,
    siteCount: members.length,
    mix: siteMix(members),
    result: changes(plan, pool(members.map(m => m.before)), pool(members.map(m => m.after))),
  }))
  const companyRegressions = companies.filter(c =>
    c.siteCount > 1 && ['Mixed', 'Worse'].includes(c.result.status))
  const regressions = sites
    .filter((s) => s.result && ['Mixed', 'Worse'].includes(s.result.status))
    .map(({ row }) => ({ company: row.company, site: row.site }))
  if (reference && (!aligned(reference.row) || seen.has(id(reference.row))))
    reference.gaps.push('Use a separate reference site in the same periods')
  const additionalMinutesReduced =
    pooled && reference?.result && !reference.gaps.length ? reference.result.delta - pooled.delta : null
  const status = !pooled
    ? 'Insufficient evidence'
    : (regressions.length || companyRegressions.length) && pooled.status !== 'Worse'
      ? 'Mixed'
      : pooled.status
  return {
    cash: compareCash(sites.map(({row,volumeChanged})=>({
      before:row.before.versions.at(-1)?.cash,after:row.after.versions.at(-1)?.cash,volumeChanged
    })),!!pooled),
    basis: { process, population, definition, ceilingPercent, targetMinutes, minimumMinutes, minimumCases },
    status,
    gaps,
    sites,
    pooled,
    mix: pooled ? siteMix(valid) : null,
    regressions,
    companies,
    companyRegressions,
    reference,
    additionalMinutesReduced,
    caution:
      'Supplied aggregates only. A change in gross capacity does not establish cash savings or causation.',
  }
}

const reading = site.omit({ before:true, adopted:true })
const series = input.extend({
  followUps:z.array(z.strictObject({
    sites:z.array(reading).min(1).max(1000),
    reference:reading.optional(),
  })).max(24).optional(),
})
const scope=(s:Pick<Site,'company'|'site'|'environment'>)=>JSON.stringify([s.company,s.site,s.environment])

export function invoiceImpact(raw:unknown) {
  const {followUps=[],...plan}=series.parse(raw)
  let lastEnd=plan.sites.reduce((end,s)=>s.after.end>end?s.after.end:end,plan.reference?.after.end??'')
  const baseline=compare(plan)
  const later=followUps.map(period=>{
    const rows=new Map(period.sites.map(s=>[scope(s),s]))
    const window=period.sites[0].after
    if(window.start<=lastEnd || window.end<window.start || rows.size!==period.sites.length)
      throw Error('Check follow-up dates and duplicate sites.')
    function bind(original:Site, next?:z.infer<typeof reading>):Site {
      if(!next || scope(original)!==scope(next) || original.after.revision!==next.after.revision ||
          next.after.start!==window.start || next.after.end!==window.end)
        throw Error('Check the follow-up cohort, operating revisions and dates.')
      return {...original,...next}
    }
    const sites=plan.sites.map(original=>{
      const row=bind(original,rows.get(scope(original)))
      rows.delete(scope(original))
      return row
    })
    if(rows.size || (period.reference && !plan.reference)) throw Error('Unknown follow-up site.')
    const reference=period.reference && plan.reference ? bind(plan.reference,period.reference) : undefined
    lastEnd=window.end
    return compare({...plan,sites,reference})
  })
  return {...baseline,followUps:later}
}
