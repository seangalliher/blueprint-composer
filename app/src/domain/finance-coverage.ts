import { parseBoundedJson } from './process-packs'
import { companyFields, proposalQueries } from './proposal-comparison'
import { ledgerFields } from './ledger-evidence'
import { capture, type Snapshot } from './company-snapshot'

// The profile describes allowed evidence. It confers no trust in file origin.
export const financeCoverage = {
  version: 'composer.finance.coverage.v1',
  projections: [
    { name: 'Legal entity', set: 'LegalEntities', fields: companyFields, covers: ['Country'] },
    {
      name: 'Ledger',
      set: 'Ledgers',
      fields: ledgerFields,
      covers: ['Accounting currency', 'Fiscal calendar', 'Chart of accounts'],
    },
  ],
} as const

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// Diagnostics never supply values, echo input or override the strict paired reader.
function reason(
  raw: string,
  host: string,
  entity: string,
  source: (typeof financeCoverage.projections)[number],
) {
  if (!raw.trim()) return 'Choose a file.'
  if (raw.length > 16384 || new TextEncoder().encode(raw).length > 16384) return 'File exceeds 16 KiB.'
  let body: unknown
  try {
    body = parseBoundedJson(raw)
  } catch (error) {
    return error instanceof Error && error.message === 'Unsafe or duplicate JSON property.'
      ? 'Duplicate or unsafe JSON key. Export the file again.'
      : 'Invalid JSON. Save the original response.'
  }
  if (!record(body)) return 'Unsupported response format.'
  if ('error' in body) {
    if (
      record(body.error) &&
      ['Forbidden', 'AccessDenied', 'Authorization_RequestDenied'].includes(
        typeof body.error.code === 'string' ? body.error.code : '',
      )
    )
      return 'File reports permission denied. Check read access.'
    return 'File reports an error. Check the source query.'
  }
  const prefix = 'https://' + host + '/data/$metadata#'
  const context = body['@odata.context']
  if (typeof context !== 'string') return 'Missing source information.'
  if (!context.startsWith(prefix)) return 'Source address differs. Check the Finance host.'
  if (context !== prefix + source.set + '(' + source.fields + ')')
    return 'Unsupported fields or file type. Use the displayed query.'
  if ('@odata.nextLink' in body) return 'Partial response. Check for more pages.'
  const rows = body.value
  if (!Array.isArray(rows)) return 'Missing rows. Check the export.'
  if (!rows.length) return 'No visible row. Check filters and access.'
  if (rows.some((row) => !record(row) || typeof row.LegalEntityId !== 'string'))
    return 'Missing company code.'
  if (rows.some((row) => row.LegalEntityId.toUpperCase() !== entity.toUpperCase()))
    return 'Company code differs. Check the legal entity.'
  if (rows.length > 1) return 'Duplicate company rows. Check the source key.'
  const row = rows[0]
  const missing = source.fields.split(',').find((key) => typeof row[key] !== 'string' || !row[key].trim())
  if (missing) return 'Incomplete response. Check ' + missing + '.'
  if (
    Object.keys(body).some((k) => !['value', '@odata.context'].includes(k)) ||
    Object.keys(row).some((k) => k !== '@odata.etag' && !source.fields.split(',').includes(k))
  )
    return 'Unsupported fields. Use only the displayed query.'
}

export function reviewPair(origin: string, entity: string, company: string, ledger: string) {
  const query = proposalQueries(origin, entity)
  if (!query) return { message: 'Check the Finance host and company code.' }
  const reasons = financeCoverage.projections.flatMap((source, index) => {
    const why = reason(index === 0 ? company : ledger, query.host, entity, source)
    return why ? [source.name + ' · ' + why] : []
  })
  if (reasons.length) return { message: reasons.join(' ') }
  const snapshot = capture(origin, entity, company, ledger)
  if (!snapshot)
    return { message: 'Check the country and currency codes, reference names and field formats.' }
  return { snapshot }
}

export function importWarning(file: Snapshot, minimumDay: string, now = Date.now()) {
  if (Date.parse(file.importedAt) > now) return 'Import time is in the future. Check the file and clock.'
  if (minimumDay && file.importedAt.slice(0, 10) < minimumDay)
    return 'Stale import. Choose a more recent snapshot.'
}
