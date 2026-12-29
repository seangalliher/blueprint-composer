import { parseBoundedJson } from './process-packs'
import { companyFields, proposalQueries } from './proposal-comparison'
import { ledgerFields } from './ledger-evidence'
import { capture, withCoverage, type Snapshot } from './company-snapshot'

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

export type SourceReading = { day: string; scope: 'unknown' | 'displayed' | 'filtered' }
export type Readings = Record<'company' | 'ledger', SourceReading>
const sources = [['company', 'Legal entity'], ['ledger', 'Ledger']] as const

export function sourceWarning(file: Snapshot, minimum: string) {
  if (!minimum) return
  if (file.schema === 'composer.private.finance.package.v1')
    return file.exportDay < minimum ? 'Package · Stale source. Use a newer export.' : undefined
  for (const [key, label] of sources) {
    const part = file.schema !== 'composer.private.finance.v1' ? file.coverage[key] : undefined
    if (!part?.day) return label + ' · Unknown source date. Report when Finance was read.'
    if (part.day < minimum) return label + ' · Stale source. Use a newer export.'
    if (part.scope !== 'displayed') return label + ' · Unknown filters. Confirm the displayed query was used.'
  }
  if (file.schema === 'composer.private.finance.v3' && file.links.day < minimum)
    return 'Financial dimensions · Stale source. Review the reported links again.'
}

export function reviewPair(origin: string, entity: string, company: string, ledger: string,
  readings?: Readings, minimum = '') {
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
  if (readings) {
    for (const [key, label] of sources) {
      const part = readings[key]
      if (part.scope === 'filtered') return { message: label + ' · Additional filters reported. Repeat the displayed query.' }
      if (part.day > snapshot.importedAt.slice(0, 10)) return { message: label + ' · Source date is in the future.' }
    }
    if (sources.some(([key]) => readings[key].day || readings[key].scope !== 'unknown')) {
      const dated = withCoverage(snapshot, { profile: financeCoverage.version, company: readings.company, ledger: readings.ledger })
      if (!dated) return { message: 'Check the reported source dates.' }
      const message = sourceWarning(dated, minimum)
      return message ? { message } : { snapshot: dated }
    }
  }
  const message = sourceWarning(snapshot, minimum)
  return message ? { message } : { snapshot }
}

export function importWarning(file: Snapshot, minimumDay: string, now = Date.now()) {
  if (Date.parse(file.importedAt) > now) return 'Import time is in the future. Check the file and clock.'
  if (minimumDay && file.importedAt.slice(0, 10) < minimumDay)
    return 'Stale import. Choose a more recent snapshot.'
}
