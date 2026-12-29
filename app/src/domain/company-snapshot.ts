import { z } from 'zod'
import { financeValues, proposalQueries } from './proposal-comparison'
import { parseBoundedJson } from './process-packs'

export const settings = [
  ['country', 'Country'], ['currency', 'Accounting currency'],
  ['calendar', 'Fiscal calendar'], ['ledger', 'Chart of accounts'],
] as const

export type SettingKey = typeof settings[number][0]
const reference = z.string().trim().min(1).max(160).refine(value =>
  !/[\p{Cc}\p{Cf}]/u.test(value))
const reported = z.strictObject({
  day: z.union([z.literal(''), z.iso.date()]),
  scope: z.enum(['unknown', 'displayed']),
})
const coverage = z.strictObject({
  profile: z.literal('composer.finance.coverage.v1'),
  company: reported,
  ledger: reported,
})
const fields = z.strictObject({
  host: z.string().max(100),
  entity: z.string().regex(/^[A-Z0-9]{1,4}$/),
  importedAt: z.iso.datetime(),
  values: z.strictObject({
    country: z.string().regex(/^[A-Z]{2}$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    calendar: reference, ledger: reference,
  }),
})
const linkName = z.string().min(1).max(80).refine(value =>
  value === value.trim() && value === value.normalize('NFC') && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value))
const pair = z.strictObject({ structure: linkName, dimension: linkName })
export type DimensionLink = z.infer<typeof pair>
const linkKey = (link: DimensionLink) => JSON.stringify([link.structure, link.dimension])
export const maxLinks = 20
const links = z.strictObject({
  day: z.iso.date(),
  pairs: z.array(pair).min(1).max(maxLinks)
    .refine(rows => new Set(rows.map(row => linkKey(row).toUpperCase())).size === rows.length)
    .transform(rows => rows.slice().sort((a,b) => linkKey(a) < linkKey(b) ? -1 : 1)),
})

const schema = z.discriminatedUnion('schema', [
  fields.extend({ schema: z.literal('composer.private.finance.v1') }),
  fields.extend({ schema: z.literal('composer.private.finance.v2'), coverage }),
  fields.extend({ schema: z.literal('composer.private.finance.v3'), coverage, links }),
  fields.extend({ schema: z.literal('composer.private.finance.package.v1'),
    exportDay: z.iso.date(), profile: z.literal('composer.finance.dmf.csv.v1') }),
]).refine(row => proposalQueries(row.host, row.entity)?.host === row.host &&
  (row.schema !== 'composer.private.finance.v3' || row.links.day <= row.importedAt.slice(0, 10)) &&
  (row.schema === 'composer.private.finance.package.v1' ? row.exportDay <= row.importedAt.slice(0,10) :
    row.schema === 'composer.private.finance.v1' ||
    [row.coverage.company, row.coverage.ledger].every(part => part.day <= row.importedAt.slice(0, 10))))

export type Snapshot = z.infer<typeof schema>

export function capture(origin: string, entity: string, company: string, ledger: string) {
  const query = proposalQueries(origin, entity)
  if (!query) return
  const values = financeValues(origin, entity, company, ledger)
  if (!values) return
  return schema.safeParse({
    schema: 'composer.private.finance.v1', host: query.host, entity: entity.toUpperCase(),
    importedAt: new Date().toISOString(), values,
  }).data
}

export function packageSnapshot(host: string, entity: string, exportDay: string, values: Snapshot['values']) {
  return schema.safeParse({ schema: 'composer.private.finance.package.v1', profile: 'composer.finance.dmf.csv.v1',
    host, entity, exportDay, importedAt: new Date().toISOString(), values }).data
}

export function withCoverage(snapshot: Snapshot, report: unknown) {
  return schema.safeParse({ ...snapshot, schema: 'composer.private.finance.v2', coverage: report }).data
}

export function withLinks(file: Snapshot, report: { day: string; pairs: DimensionLink[] }) {
  if (file.schema === 'composer.private.finance.package.v1') return
  const unknown = { day: '', scope: 'unknown' }
  const coverage = file.schema === 'composer.private.finance.v1'
    ? { profile: 'composer.finance.coverage.v1', company: unknown, ledger: unknown }
    : file.coverage
  const result = schema.safeParse({ ...file, schema: 'composer.private.finance.v3', coverage, links: report }).data
  if (result && new TextEncoder().encode(JSON.stringify(result, null, 2)).length <= 16384) return result
}

export function compareLinks(left: Snapshot, right: Snapshot) {
  if (left.host !== right.host || left.entity !== right.entity || left.values.ledger !== right.values.ledger)
    return { warning: 'Compare references only for the same Finance host, company and chart of accounts.' }
  if (left.schema !== 'composer.private.finance.v3' || right.schema !== 'composer.private.finance.v3')
    return { warning: 'Dimension coverage unknown. Both files need explicit references.' }
  const a = new Map(left.links.pairs.map(link => [linkKey(link), link]))
  const b = new Map(right.links.pairs.map(link => [linkKey(link), link]))
  return {
    both: [...a].filter(([key]) => b.has(key)).map(([, link]) => link),
    first: [...a].filter(([key]) => !b.has(key)).map(([, link]) => link),
    second: [...b].filter(([key]) => !a.has(key)).map(([, link]) => link),
  }
}

export function reopen(raw: string) {
  if (raw.length > 16384) return
  try {
    return schema.safeParse(parseBoundedJson(raw)).data
  } catch {
    return
  }
}

export function compareFiles(left: Snapshot, right: Snapshot) {
  if (left.host !== right.host || left.entity !== right.entity) return
  return settings.filter(([key]) => left.values[key] !== right.values[key]).map(([, label]) => label)
}
