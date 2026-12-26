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
const schema = z.strictObject({
  schema: z.literal('composer.private.finance.v1'),
  host: z.string().max(100),
  entity: z.string().regex(/^[A-Z0-9]{1,4}$/),
  importedAt: z.iso.datetime(),
  values: z.strictObject({
    country: z.string().regex(/^[A-Z]{2}$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    calendar: reference, ledger: reference,
  }),
}).refine(row => proposalQueries(row.host, row.entity)?.host === row.host)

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
