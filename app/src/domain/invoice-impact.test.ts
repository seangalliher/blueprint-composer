import { expect, it } from 'vitest'
import { invoiceImpact, pool, changes } from './invoice-impact'
import trend from '../../../samples/invoice-trend.json'
import sample from '../../../samples/invoice-impact.json'

it('applies an inclusive minute threshold without promoting a smaller change', () => {
  const rules = {...sample, minimumMinutes:0.1, targetMinutes:10}
  const baseline = {minutes:1010,cases:100,reopened:0}
  const next = {minutes:1000,cases:100,reopened:0}
  expect(changes(rules,baseline,next)).toMatchObject({status:'Improved', delta:-0.1})
  expect(changes(rules,next,baseline)).toMatchObject({status:'Worse', delta:0.1})
  expect(changes(rules,{...baseline,minutes:1009.9999999999999},next).status).toBe('No meaningful change')
  expect(changes({...rules,minimumMinutes:0},next,next).status).toBe('No meaningful change')
})

it('keeps pooled fractional minutes equal to the same per-case target across sites', () => {
  const site = (minutes:number) => ({minutes,cases:1,reopened:0})
  const total = pool([site(0.1),site(0.2)])
  expect(total.minutes).toBe(0.3)
  expect(changes({...sample,minimumMinutes:0,targetMinutes:0.15},site(0.15),total))
    .toMatchObject({status:'No meaningful change',minutesAboveTarget:0})
})

it('keeps a breached guardrail alongside gross capacity and a separate reference trend', () => {
  const report = invoiceImpact(sample)
  expect(report).toMatchObject({
    status: 'Mixed',
    additionalMinutesReduced: 3,
    pooled: {
      from: 20,
      to: 14,
      delta: -6,
      relativePercent: -30,
      grossCapacityHours: 100,
      prior: 2,
      rate: 5,
      percentagePoints: 3,
      breach: true,
      minutesAboveTarget: -1,
    },
  })
  expect(report.caution).toContain('does not establish')
})

it('withholds the pooled result for missing or incompatible observations', () => {
  for (const patch of [
    { eligible: null },
    { cases: 0 },
    { reopened: 1001 },
    { minutes: null },
    { cases: 900 },
    { eligible: 60, cases: 60 },
    { version: 2 },
    { recorded: '2026-02-03T00:00:00Z' },
  ]) {
    const example = structuredClone(sample)
    Object.assign(example.sites[0].after.versions[0], patch)
    expect(invoiceImpact(example)).toMatchObject({ status: 'Insufficient evidence', pooled: null })
  }
  for (const patch of [{ adopted: '2026-03-12' }, { comparable: false }, { overlappingChanges: true }]) {
    const example = structuredClone(sample)
    Object.assign(example.sites[0], patch)
    expect(invoiceImpact(example).pooled).toBeNull()
  }
})

it('keeps prior readings and only uses the latest correction', () => {
  const example = structuredClone(sample)
  const versions = example.sites[0].after.versions
  versions.push({
    ...versions[0],
    version: 2,
    recorded: '2026-05-01T00:00:00Z',
    reopened: 10,
    reason: 'Duplicate cases removed',
  })
  const report = invoiceImpact(example)
  expect(report.status).toBe('Improved')
  expect(report.sites[0].row.after.versions[0].reopened).toBe(50)
  expect(report.pooled?.rate).toBe(1)
  versions.reverse()
  expect(invoiceImpact(example).pooled).toBeNull()
})

it('weights by cases and reveals smaller company regressions', () => {
  const example = structuredClone(sample)
  const big = example.sites[0]
  big.after.versions[0].reopened = 10
  const small = structuredClone(big)
  small.company = 'South'
  Object.assign(small.before.versions[0], { eligible: 100, cases: 100, minutes: 2000, reopened: 2 })
  Object.assign(small.after.versions[0], { eligible: 100, cases: 100, minutes: 2300, reopened: 4 })
  example.sites.push(small)
  const report = invoiceImpact(example)
  expect(report.pooled?.rate).toBeCloseTo(1400 / 1100)
  expect(report.pooled?.status).toBe('Improved')
  expect(report.status).toBe('Mixed')
  expect(report.regressions).toEqual([{ company: 'South', site: small.site }])
  small.company = big.company
  expect(invoiceImpact(example).pooled).toBeNull()
})

it('flags a company reversal even when each site and the enterprise improve', () => {
  const example = structuredClone(sample)
  const big = example.sites[0]
  big.after.versions[0].reopened = 10
  for (const [site, before, after, minutes] of [['Fast', 400, 100, 5], ['Slow', 100, 400, 20]] as const) {
    const row = structuredClone(big)
    row.company = 'South'
    row.site = site
    Object.assign(row.before.versions[0], { eligible: before, cases: before, minutes: before * minutes, reopened: 0 })
    Object.assign(row.after.versions[0], { eligible: after, cases: after, minutes: after * (minutes - 2), reopened: 0 })
    example.sites.push(row)
  }
  const report = invoiceImpact(example)
  expect(report.regressions).toEqual([])
  expect(report.pooled?.status).toBe('Improved')
  expect(report.companyRegressions).toMatchObject([{company:'South',siteCount:2,result:{from:8,to:15,status:'Worse'}}])
  expect(report.status).toBe('Mixed')
  expect(report.companyRegressions[0].mix?.minutes).toMatchObject({baseline:8,actual:15,fixed:6,reversed:true})
  example.sites[1].comparable = false
  expect(invoiceImpact(example).companies).toEqual([])
  expect(invoiceImpact(example).mix).toBeNull()
})

it('suppresses zero-base changes and excludes an affected reference', () => {
  const example = structuredClone(sample)
  example.sites[0].before.versions[0].minutes = 0
  example.reference.after.revision = 'changed'
  const report = invoiceImpact(example)
  expect(report.pooled?.relativePercent).toBeNull()
  expect(report.additionalMinutesReduced).toBeNull()
  expect(report.reference?.gaps).toHaveLength(1)
})

it('retains the original baseline, quality breach and independent follow-up readings',()=>{
  const report=invoiceImpact(trend)
  expect(report.pooled).toMatchObject({breach:true,status:'Mixed'})
  expect(report.followUps.map(r=>[r.pooled?.from,r.pooled?.to,r.pooled?.rate,r.status])).toEqual([
    [20,13,2,'Improved'],[20,12,1,'Improved'],
  ])
  expect(report.followUps[0]).toMatchObject({reference:null,additionalMinutesReduced:null})
  expect(invoiceImpact(sample).followUps).toEqual([])
})

it('keeps an incomplete period visible without substituting another reading',()=>{
  const data=structuredClone(trend)
  Object.assign(data.followUps[0].sites[0].after.versions[0],{eligible:null})
  const last=data.followUps[1].sites[0].after.versions
  last.push({...last[0],version:2,recorded:'2026-09-01T00:00:00Z',reason:'Late correction',reopened:60})
  const [first,second]=invoiceImpact(data).followUps
  expect(first).toMatchObject({pooled:null,status:'Insufficient evidence'})
  expect(second.pooled).toMatchObject({rate:6,status:'Mixed'})
  expect(second.sites[0].row.after.versions).toHaveLength(2)
})

it('does not accept a changed rollout, overlapping window or missing site',()=>{
  for(const patch of [{environment:'other'},{site:'other'},{company:'other'},{after:{...trend.followUps[0].sites[0].after,revision:'v3'}},
    {after:{...trend.followUps[0].sites[0].after,start:'2026-03-31'}}]){
    const data=structuredClone(trend)
    Object.assign(data.followUps[0].sites[0],patch)
    expect(()=>invoiceImpact(data)).toThrow()
  }
  const data=structuredClone(trend)
  data.sites.push({...data.sites[0],site:'West'})
  expect(()=>invoiceImpact(data)).toThrow()
  for(const period of data.followUps) period.sites.unshift({...period.sites[0],site:'West'})
  expect(invoiceImpact(data).followUps[0].sites.map(s=>s.row.site)).toEqual(['Main','West'])
  data.followUps[0].sites.push(data.followUps[0].sites[0])
  expect(()=>invoiceImpact(data)).toThrow()
})
