import { expect, it } from 'vitest'
import { snapshot, comparePeers } from './peer-setup'
import { emptyFoundation } from './core-foundation'
import type { Design } from './company-design'

const env = crypto.randomUUID()
function sample(entity: string, environmentId: string = env, changes: Partial<Design> = {}) {
  const id = crypto.randomUUID()
  const draft: Design = {
    environment: 'Dynamics 365',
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
    core: {
      ...emptyFoundation(entity),
      entity,
      mode: 'Existing company',
      environmentId,
      observation: {
        environmentId,
        entity,
        date: '2025-01-01',
        source: 'Review',
        values: {
          ledger: 'Local',
          calendar: null,
          currency: entity === 'A' ? 'USD' : 'CAD',
          organization: entity,
        },
      },
    },
    ...changes,
  }
  return snapshot(
    { id, entity },
    {
      company: id,
      draft,
      date: '2025-02-01',
      version: 1,
      previous: 0,
      reviewed: false,
      fingerprint: '0'.repeat(64),
    },
  )
}
it('excludes unbound designs, same targets, and same company', () => {
  expect(sample('A', '')).toBeUndefined()
  expect(sample('A', env, { core: emptyFoundation('A') })).toBeUndefined()
  const first = sample('A')!
  expect(comparePeers(first, first)).toBeUndefined()
  expect(comparePeers(first, sample('a', env.toUpperCase())!)).toBeUndefined()
  expect(comparePeers(first, sample('A', crypto.randomUUID())!)?.same).toBe(false)
})
it('requires mapping even for identical names and never counts design-only evidence', () => {
  const result = comparePeers(sample('A')!, sample('B')!)!
  expect(result.coverage).toBe(3)
  const row = (key: string) => result.rows.find((r) => r.left.key === key)
  expect(row('currency')).toMatchObject({ result: 'Different codes', mapping: false })
  expect(row('ledger')).toMatchObject({ result: 'Same text', mapping: true })
  expect(row('organization')).toMatchObject({ result: 'Different text', mapping: true })
  expect(row('country')).toMatchObject({ available: false, left: { gap: 'Unknown' } })
  expect(row('calendar')).toMatchObject({ available: false, left: { gap: 'Reported absent' } })
})
it('keeps conflicting import dates visible and refuses to compare the value', () => {
  const core: NonNullable<Design['core']> = {
    ...emptyFoundation('A'),
    mode: 'Existing company',
    environmentId: env,
    observation: {
      environmentId: env,
      entity: 'A',
      date: '2025-02-01',
      source: 'Review',
      values: { ledger: 'Other' },
    },
    ledgerImport: {
      environmentId: env,
      host: 'example.operations.dynamics.com',
      importedAt: '2025-01-01T00:00:00Z',
      values: { entity: 'A', companyLedger: 'A', currency: 'USD', ledger: 'Local', calendar: 'Annual' },
    },
  }
  const a = sample('A', env, { core })!
  const field = comparePeers(a, sample('B')!)!.rows.find((r) => r.left.key === 'ledger')!
  expect(field.available).toBe(false)
  expect(field.left.gap).toBe('Conflicting sources')
  expect(field.left.sources).toHaveLength(2)
  const currency=a.fields.find(r=>r.key==='currency')!
  expect(currency).toMatchObject({gap:'Ledger read time unknown',value:''})
  const dated=sample('A',env,{core:{...core,ledgerImport:{...core.ledgerImport!,readAt:'2024-12-31T21:00:00Z'}}})!
  const checked=dated.fields.find(r=>r.key==='currency')!
  expect(checked.value).toBe('USD')
  expect(checked.sources.join(' ')).toContain('Reported read · 2024-12-31T21:00:00Z')
  expect(sample('B', env, { core })).toBeUndefined()
})
