import { expect, it } from 'vitest'
import { baselineReport } from './setup-baseline'
import { emptyFoundation } from './core-foundation'
import type { Design, Proposal } from './company-design'

const company = { id: crypto.randomUUID(), entity: 'S1' }
const environmentId = crypto.randomUUID()
const core = { ...emptyFoundation('S1'), environmentId, mode: 'Existing company' as const }
const draft: Design = {
  environment: 'Dynamics 365',
  core,
  pack: 'Acquisition',
  country: 'US',
  currency: 'USD',
  calendar: 'Annual',
  ledger: 'Main',
  owner: 'Controller',
  foundation: 'Finance',
  application: 'AP',
  technology: 'Sandbox',
  policy: 'Review',
}
const base: Proposal = {
  company: company.id,
  draft,
  previous: 0,
  version: 1,
  reviewed: true,
  date: '2025-01-02T12:00:00Z',
  fingerprint: '0'.repeat(64),
}
function check(value?: string | null, calendar = 'Annual', date = '2025-01-03') {
  const current = {
    ...draft,
    calendar,
    core: {
      ...core,
      observation: {
        entity: 'S1',
        environmentId,
        date,
        source: 'Review',
        values: value === undefined ? {} : { calendar: value },
      },
    },
  }
  return baselineReport(company, current, base)?.find((row) => row.key === 'calendar')
}
it('separates local design edits from reported changes without updating the reviewed target', () => {
  expect(baselineReport(company,{...draft,core:{...core,observation:{environmentId,entity:'S1',
    date:'2025-01-03',source:'Audit',values:{calendar:'Retail'}}}},base,'2025-01-04')
    ?.find(r=>r.key==='calendar')).toMatchObject({finding:'Evidence predates effective date',comparable:false})
  expect(check('Annual')?.finding).toBe('Matches baseline')
  expect(check('Annual', 'Retail')?.finding).toBe('Design change only')
  expect(check('Retail')?.finding).toBe('Possible drift')
  expect(check('Retail', 'Retail')?.finding).toBe('Matches changed design')
  expect(check('Retail', 'Quarter')?.finding).toBe('Competing changes')
  expect(check('Annual')?.finding).toBe('Matches baseline')
  expect(base.draft.calendar).toBe('Annual')
})
it('does not infer alignment or deletion from stale, missing or conflicting evidence', () => {
  expect(check('Annual', 'Annual', '2025-01-01')).toMatchObject({
    finding: 'Evidence predates review',
    comparable: false,
  })
  expect(check(null)).toMatchObject({ finding: 'Reported absent · verify', comparable: false })
  expect(check(undefined, 'Other')).toMatchObject({ finding: 'Unknown', changed: true, comparable: false })
  const record = {
    ...core,
    observation: {
      environmentId,
      entity: 'S1',
      date: '2025-01-03',
      source: 'Review',
      values: { calendar: 'Retail' },
    },
    ledgerImport: {
      host: 'sample.operations.dynamics.com',
      environmentId,
      importedAt: '2025-01-03T12:00:00Z',
      readAt: '2025-01-03T11:00:00Z',
      values: { calendar: 'Annual', ledger: 'Main', currency: 'USD', entity: 'S1', companyLedger: 'Books' },
    },
  }
  const rows = baselineReport(company, { ...draft, core: record }, base)!
  expect(rows.find((row) => row.key === 'calendar')).toMatchObject({
    finding: 'Conflicting evidence',
    comparable: false,
  })
  expect(rows.find((row) => row.key === 'ledger')).toMatchObject({
    finding: 'Matches baseline',
    comparable: true,
  })
  expect(rows.filter((row) => row.comparable).map(row => row.key)).toEqual(['entity','currency','ledger'])
})
it('requires matching reviewed company and environment', () => {
  for (const change of [
    { reviewed: false },
    { company: crypto.randomUUID() },
    { draft: { ...draft, core: undefined } },
    { date: 'invalid' },
  ]) {
    expect(baselineReport(company, draft, { ...base, ...change })).toBeUndefined()
  }
  for (const next of [{ entity: 'S2' }, { environmentId: crypto.randomUUID() }, { environmentId: '' }]) {
    expect(baselineReport(company, { ...draft, core: { ...core, ...next } }, base)).toBeUndefined()
  }
})

it('uses the reported read instant even if a ledger was pasted after review',()=>{
  const inspect=(readAt?:string,manual?:string)=>{
    const ledgerImport={host:'example.operations.dynamics.com',environmentId,readAt,
      importedAt:'2025-01-04T12:00:00Z',
      values:{calendar:'Retail',ledger:'Main',currency:'USD',entity:'S1',companyLedger:'Books'}}
    const observation=manual?{entity:'S1',environmentId,date:'2025-01-03',source:'Owner',values:{calendar:manual}}:undefined
    return baselineReport(company,{...draft,core:{...core,ledgerImport,observation}},base)!
      .find(r=>r.key==='calendar')
  }
  expect(inspect()).toMatchObject({finding:'Ledger read time unknown',comparable:false})
  expect(inspect('2025-01-02T11:59:59Z')).toMatchObject({finding:'Evidence predates review',comparable:false})
  expect(inspect('2025-01-02T12:00:00Z')).toMatchObject({finding:'Possible drift',comparable:true})
  expect(inspect(undefined,'Retail')?.finding).toBe('Possible drift')
  expect(inspect(undefined,'Annual')?.finding).toBe('Conflicting evidence')
})
