import { expect, it } from 'vitest'
import { invoiceImpact } from './invoice-impact'
import sample from '../../../samples/invoice-impact.json'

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
  example.sites[1].comparable = false
  expect(invoiceImpact(example).companies).toEqual([])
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
