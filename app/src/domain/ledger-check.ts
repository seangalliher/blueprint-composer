import { z } from 'zod'
import { entityConflicts, type CompanyView } from './company-design.js'

export const ledgerScope = z.strictObject({
  id: z.uuid(), version: z.int().positive(), fingerprint: z.string().length(64),
  environment: z.guid(), entity: z.string().regex(/^[A-Z0-9]{1,4}$/),
  country: z.string().regex(/^[A-Z]{2}$/), currency: z.string().regex(/^[A-Z]{3}$/),
  calendar: z.string().regex(/^[a-zA-Z0-9 _.-]{1,60}$/), ledger: z.string().regex(/^[a-zA-Z0-9 _.-]{1,60}$/),
})
export type LedgerScope = z.infer<typeof ledgerScope>
export function ledgerSelection(view: CompanyView) {
  const rev = view.history[0]
  const company = view.current.company
  if (!rev || rev.company !== company.id || rev.fingerprint !== view.fingerprint ||
      (view.duplicate && entityConflicts(rev.draft,view.peers).length)) return
  const { core, environment, country, currency, calendar, ledger } = rev.draft
  if (environment !== 'Dynamics 365' || core?.mode !== 'Existing company' ||
      core.entity !== company.entity || !/^[a-zA-Z0-9]{1,4}$/.test(core.entity)) return
  return ledgerScope.safeParse({ id: company.id, version: rev.version, fingerprint: view.fingerprint,
    environment: core.environmentId, entity: core.entity.toUpperCase(), country, currency, calendar, ledger }).data
}

export const comparisons = [
  ['Country', 'country', 'Country', 'Company', 'AddressCountryRegionISOCode'],
  ['Currency', 'currency', 'Accounting currency', 'Ledger', 'AccountingCurrency'],
  ['Calendar', 'calendar', 'Fiscal calendar', 'Ledger', 'FiscalCalendar'],
  ['Chart', 'ledger', 'Chart of accounts', 'Ledger', 'ChartOfAccounts'],
] as const
