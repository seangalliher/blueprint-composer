import { z } from 'zod'
import { financeTarget } from './finance-discovery.js'
import { ledgerScope } from './ledger-check.js'

export const registration = z.strictObject({
  tenantId: z.guid(), clientId: z.guid(), environment: z.guid(),
  sandbox: z.literal(true), host: financeTarget.shape.host,
  companyId: ledgerScope.shape.entity,
})

export type Registration = z.infer<typeof registration>
export type ErpResult =
  | { state: 'review'; target: Registration; key: string }
  | { state: 'waiting'; id: string; code?: string }
  | { state: 'confirm'; id: string; username: string; confirmation: string }
  | { state: 'checked'; visible: boolean; checkedAt: string }
  | { state: 'stopped'; reason: string }
