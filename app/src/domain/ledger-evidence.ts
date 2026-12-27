import { z } from 'zod'

export const ledgerFields = 'LegalEntityId,Name,AccountingCurrency,FiscalCalendar,ChartOfAccounts'
const host = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.operations\.dynamics\.com$/)
const code = z.string().regex(/^[a-zA-Z0-9_-]{1,24}$/)
const text = z.string().trim().min(1).max(160)
const currency = z.string().regex(/^[A-Z]{3}$/)
export const ledgerEvidence = z.strictObject({
  host, environmentId: z.guid(), importedAt: z.iso.datetime(),
  values: z.strictObject({
    entity: code, companyLedger: text, currency, calendar: text, ledger: text,
  }),
})
export type LedgerEvidence = z.infer<typeof ledgerEvidence>
const response = z.strictObject({
  '@odata.context': z.string(),
  value: z.array(z.strictObject({
    '@odata.etag': z.string().max(1024).optional(),
    LegalEntityId: code, Name: text, AccountingCurrency: currency,
    FiscalCalendar: text, ChartOfAccounts: text,
  })).length(1),
})

export function ledgerQuery(origin: string, entity: string) {
  const name = origin.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '')
  if (!host.safeParse(name).success || !code.safeParse(entity).success) return
  return {
    host: name,
    url: 'https://' + name + '/data/Ledgers?$filter=LegalEntityId%20eq%20%27' + entity +
      '%27&$select=' + ledgerFields + '&$top=2',
  }
}

export function ledgerRow(raw: string, origin: string, entity: string) {
  const query = ledgerQuery(origin, entity)
  if (!query || raw.length > 16384) return
  try {
    const body = response.parse(JSON.parse(raw))
    const row = body.value[0]
    if (body['@odata.context'] !== 'https://' + query.host + '/data/$metadata#Ledgers(' + ledgerFields + ')' ||
        row.LegalEntityId.toLowerCase() !== entity.toLowerCase()) return
    return row
  } catch {
    return
  }
}

export function readLedger(raw: string, origin: string, entity: string, environmentId: string) {
  const row = ledgerRow(raw, origin, entity)
  const query = ledgerQuery(origin, entity)
  if (!row || !query) return
  try {
    return ledgerEvidence.parse({
      host: query.host, environmentId, importedAt: new Date().toISOString(),
      values: {
        entity, companyLedger: row.Name, currency: row.AccountingCurrency,
        calendar: row.FiscalCalendar, ledger: row.ChartOfAccounts,
      },
    })
  } catch {
    return
  }
}
