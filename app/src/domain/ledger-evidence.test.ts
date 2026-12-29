import { expect, it } from 'vitest'
import { compareSetup, coreFoundation, emptyFoundation } from './core-foundation'
import { dateLedger, ledgerEvidence, ledgerQuery, readLedger } from './ledger-evidence'
import { issues, packs, type Design } from './company-design'
import { setupPlan } from './setup-plan'

const env = crypto.randomUUID()
const host = 'sandbox.operations.dynamics.com'
const row = {
  LegalEntityId: 'ABC', Name: 'Domestic', AccountingCurrency: 'USD',
  FiscalCalendar: 'Jan-Dec', ChartOfAccounts: 'Standard', '@odata.etag': 'opaque',
}
const data = {
  '@odata.context': 'https://' + host + '/data/$metadata#Ledgers(LegalEntityId,Name,AccountingCurrency,FiscalCalendar,ChartOfAccounts)',
  value: [row],
}
const read = (payload: unknown) => readLedger(JSON.stringify(payload), host, 'ABC', env)
it('retains the selected company code when Finance returns lowercase', () => {
  expect(read({...data,value:[{...row,LegalEntityId:'abc'}]})?.values.entity).toBe('ABC')
})
const imported = read(data)!
const core = coreFoundation.parse({
  ...emptyFoundation('ABC'), environmentId: env, mode: 'Existing company', ledgerImport: imported,
})
const draft: Design = {
  ...packs.Acquisition, pack: 'Acquisition', environment: 'Dynamics 365', core,
  owner: 'Owner', country: 'US', currency: 'USD', calendar: 'Jan-Dec', ledger: 'Standard',
}
it('projects a single ledger without retaining the raw response or version token', () => {
  expect(ledgerQuery('https://' + host + '/', 'ABC')?.url).toBe(
    'https://' + host + '/data/Ledgers?$filter=LegalEntityId%20eq%20%27ABC%27&$select=LegalEntityId,Name,AccountingCurrency,FiscalCalendar,ChartOfAccounts&$top=2',
  )
  expect(imported.values).toEqual({ entity: 'ABC', companyLedger: 'Domestic', currency: 'USD', ledger: 'Standard', calendar: 'Jan-Dec' })
  expect(JSON.stringify(imported)).not.toContain('opaque')
  expect(compareSetup('ABC', draft, core).find(r => r.key === 'currency')?.status).toBe('Matches import')
  expect(setupPlan('ABC', draft)?.canDeploy).toBe(false)
  expect(setupPlan('ABC', draft)?.steps.find(r => r.id === 'foundation.ledger')?.action).toBe('Confirm in Finance')
})
it('refuses unrecognized hosts, ambiguous, foreign and unscoped results', () => {
  for (const origin of ['http://' + host, host + '.example.org', 'a@' + host, host + '/?a', host + ':443']) {
    expect(ledgerQuery(origin, 'ABC')).toBeUndefined()
  }
  expect(ledgerQuery(host, "A' or 'B")).toBeUndefined()
  for (const value of [[], [row, row], [{ ...row, extra: 'unexpected' }], [{ ...row, LegalEntityId: 'XYZ' }], [{ ...row, Name: null }]]) {
    expect(read({ ...data, value })).toBeUndefined()
  }
  expect(read({ ...data, '@odata.nextLink': 'other' })).toBeUndefined()
  expect(read({ ...data, '@odata.context': data['@odata.context'].replace('sandbox', 'other') })).toBeUndefined()
  for (const patch of [{ entity: 'XYZ' }, { environmentId: crypto.randomUUID() }, { mode: 'New company' }]) {
    expect(coreFoundation.safeParse({ ...core, ...patch }).success).toBe(false)
    expect(compareSetup('ABC', draft, { ...core, ...patch } as typeof core).some(r => r.supplied)).toBe(false)
  }
})
it('keeps contradictory evidence visible and blocks review even when the manual value matches', () => {
  const conflicting = { ...core, observation: {
    entity: 'ABC', environmentId: env, source: 'Manual', date: '2025-01-01',
    values: { currency: 'CAD', ledger: null },
  } }
  const design = { ...draft, currency: 'CAD', core: conflicting }
  expect(compareSetup('ABC', design, conflicting).filter(r => r.status === 'Conflicting sources').map(r => r.key)).toEqual(['currency', 'ledger'])
  const gaps = issues({ company: { name: 'Sample', entity: 'ABC', id: 'a', version: 1 }, processes: [], issues: [] }, design, false)
  expect(gaps.filter(s => s.includes('conflicting sources'))).toHaveLength(2)
  expect(setupPlan('ABC', design)?.steps.filter(r => r.action === 'Resolve conflicting sources')).toHaveLength(2)
})

it('keeps UTC read time optional, validates chronology and refuses duplicate ledger fields',()=>{
  const pending=read(data)!
  expect(dateLedger(pending,'')?.readAt).toBeUndefined()
  expect(dateLedger(pending,'2025-01-02T03:04')?.readAt).toBe('2025-01-02T03:04:00Z')
  expect(dateLedger(pending,'2025-01-02T03:04:05')?.readAt).toBe('2025-01-02T03:04:05Z')
  for(const time of ['2099-01-01T12:00','2025-02-30T17:00','2025-01-02T03:04+03:00'])
    expect(dateLedger(pending,time)).toBeUndefined()
  expect(ledgerEvidence.safeParse({...pending,importedAt:'2025-01-01T00:00:00Z',readAt:'2025-01-02T00:00:00Z'}).success).toBe(false)
  const duplicate=JSON.stringify(data).replace('"Name":','"Name":"Other","Name":')
  expect(readLedger(duplicate,host,'ABC',env)).toBeUndefined()
})
