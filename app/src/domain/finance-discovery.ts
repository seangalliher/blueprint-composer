import { z } from 'zod'

export const financeTables = [
  ['LegalEntities', 'Legal entities'],
  ['Ledgers', 'Company ledgers'],
  ['Currencies', 'Currencies'],
  ['ChartOfAccounts', 'Charts of accounts'],
  ['FiscalCalendars', 'Fiscal calendars'],
  ['DimensionAttributes', 'Financial dimensions'],
] as const

export const financeTarget = z.strictObject({
  environment: z.guid(),
  signInKey: z.string().min(1).max(256),
  account: z.string().min(1).max(320),
  host: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.operations\.dynamics\.com$/),
})
export type FinanceTarget = z.infer<typeof financeTarget>
export type FinanceResult = {
  host: string
  environment: string
  checkedAt: string
  listed: string[]
}
