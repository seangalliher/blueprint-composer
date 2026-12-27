import { z } from 'zod'
import { ledgerQuery, ledgerRow } from './ledger-evidence'
import { parseBoundedJson } from './process-packs'
import type { discoveryFile } from './entity-intent'

export type Proposal = NonNullable<ReturnType<typeof discoveryFile>>
export const companyFields = 'LegalEntityId,AddressCountryRegionISOCode'
const companyResponse = z.strictObject({
  '@odata.context': z.string(),
  value: z.array(z.strictObject({
    '@odata.etag': z.string().max(1024).optional(),
    LegalEntityId: z.string().regex(/^[a-zA-Z0-9]{1,4}$/),
    AddressCountryRegionISOCode: z.string().regex(/^[A-Z]{2}$/),
  })).length(1),
})

export function proposalQueries(origin: string, entity: string) {
  const ledger = ledgerQuery(origin, entity)
  if (!ledger || !/^[A-Za-z0-9]{1,4}$/.test(entity)) return
  const filter = '?$filter=LegalEntityId%20eq%20%27' + entity + '%27&$select='
  return {
    host: ledger.host,
    company: 'https://' + ledger.host + '/data/LegalEntities' + filter + companyFields + '&$top=2&cross-company=true',
    ledger: ledger.url + '&cross-company=true',
  }
}

export function financeValues(origin: string, entity: string, companyJson: string, ledgerJson: string) {
  const queries = proposalQueries(origin, entity)
  if (!queries || companyJson.length > 16384 || ledgerJson.length > 16384) return
  try {
    const company = companyResponse.parse(parseBoundedJson(companyJson))
    const record = company.value[0]
    if (company['@odata.context'] !== 'https://' + queries.host + '/data/$metadata#LegalEntities(' + companyFields + ')' ||
      record.LegalEntityId.toUpperCase() !== entity.toUpperCase()) return
    // Reject duplicate keys before the shared ledger reader decodes the response.
    parseBoundedJson(ledgerJson)
    const ledger = ledgerRow(ledgerJson, queries.host, entity)
    if (!ledger) return
    return {
      country: record.AddressCountryRegionISOCode,
      currency: ledger.AccountingCurrency,
      calendar: ledger.FiscalCalendar,
      ledger: ledger.ChartOfAccounts,
    }
  } catch {
    return
  }
}

export function compareProposal(proposal: Proposal, origin: string, companyJson: string, ledgerJson: string) {
  const { proposed, ledgerReferences } = proposal
  if (!z.guid().safeParse(proposal.environmentId).success) return
  const values = financeValues(origin, proposed.entity, companyJson, ledgerJson)
  if (!values) return
  const comparisons = [
    ['Country', proposed.country, values.country],
    ['Accounting currency', ledgerReferences.currency, values.currency],
    ['Fiscal calendar', ledgerReferences.calendar, values.calendar],
    ['Chart of accounts', ledgerReferences.chart, values.ledger],
  ] as const
  return comparisons.map(([label, target, observed]) => ({ label, target, observed, match: target === observed }))
}
