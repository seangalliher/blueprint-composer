import { expect, it } from 'vitest'
import { processComparison, type Report } from './operating-history'
import type { Baseline, CompanyChange } from './company-change'

const current = { source: 'ap', version: 2, blueprint: 'bp', revision: 2, name: 'Invoice', strategy: undefined, fields: [] }
const other = { ...current, source: 'other' }
const scope = { ...current, company: 'north' }
const source: Baseline = {
  source: 'north', name: 'North', version: 1, effective: undefined, structureVersion: undefined,
  designVersion: undefined, fields: [], processes: [current, other],
}
const fingerprint = 'a'.repeat(64)
const plan: CompanyChange = {
  id: 'plan', version: 1, name: 'Review', fingerprint, copies: [], edits: [], updated: '',
  baseline: { ...source, processes: [{ ...current, revision: 1 }, other] },
}
const report: Report = {
  company: 'north', process: 'ap', name: 'Invoice', target: 'East', previous: 0,
  version: 1, blueprint: 'bp', revision: 1, start: '2024-02-01', end: '2024-03-31',
  recorded: '2024-04-05T15:00:00.000Z', owner: 'Finance', reviewer: 'Manager',
  reference: 'Register', control: 'Two signatures', confirmed: true, fingerprint,
}
const data = {
  source, fingerprint, plans: [plan, { ...plan, baseline: { ...source, source: 'south' } }],
  reports: [report, { ...report, company: 'south' }, { ...report, process: 'other' }],
}

it('retains earlier evidence and isolates same-name processes without altering the original plan or report sequence', () => {
  const before = structuredClone(data)
  const view = processComparison(data, scope)
  expect(view?.source.processes).toEqual([current])
  expect(view?.reports).toEqual([report])
  expect(view?.plans.map(p => p.baseline.processes)).toEqual([[{ ...current, revision: 1 }]])
  expect(data).toEqual(before)
})

it('requires a current company, process and design selection', () => {
  for (const mismatch of [{ company: 'south' }, { source: 'missing' }, { version: 1 }, { blueprint: 'old' }, { revision: 1 }]) {
    expect(processComparison(data, { ...scope, ...mismatch })).toBeUndefined()
  }
})
