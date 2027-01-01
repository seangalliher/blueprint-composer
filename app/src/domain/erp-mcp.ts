import { z } from 'zod'
import { financeTarget } from './finance-discovery.js'
import { ledgerScope } from './ledger-check.js'

export const registration = z.strictObject({
  tenantId: z.guid(), clientId: z.guid(), environment: z.guid(),
  sandbox: z.literal(true), host: financeTarget.shape.host,
  companyId: ledgerScope.shape.entity,
})

export type Registration = z.infer<typeof registration>
export type MappingState={state:'configured';target:Registration}|{state:'empty'|'blocked'|'invalid'|'desktop'}
export const directComparison=z.strictObject({
  country:z.boolean(),currency:z.boolean(),calendar:z.boolean(),ledger:z.boolean(),
})
export const directReceipt=z.strictObject({
  selection:ledgerScope.safeExtend({afterSetup:z.literal(true)}),
  target:registration, checkedAt:z.iso.datetime(), comparison:directComparison,
}).refine(r=>r.target.environment.toLowerCase()===r.selection.environment.toLowerCase())
export type DirectReceipt=z.infer<typeof directReceipt>
const recordKey=z.string().regex(/^[A-Za-z0-9_-]{1,30}$/)
export const invoiceKeys=z.strictObject({invoice:recordKey,order:recordKey})
export type InvoiceKeys=z.infer<typeof invoiceKeys>
export type RecordReview='header'|'status'|'order'|'matched'|'reference'|'account'|'identityMatched'|'markerVisible'|'markerUnseen'|'markerConflict'|'sampleMismatch'|'receiptVisible'|'receiptUnseen'|'receiptConflict'
export type FixtureKey='vendor'|'order'|'invoice'
export type ErpResult =
  | { state:'invoiceCollisions'; visible:Record<FixtureKey,boolean>; checkedAt:string }
  | { state:'invoiceRecords'; result:RecordReview; checkedAt:string }
  | { state:'planned'; plan:import('./finance-creation').EntityPreview; id?:string; username:string; approval?:string }
  | { state:'reconciled'; entity:string; ledger:boolean }
  | { state:'created'; entity:string; ledger?:boolean }
  | { state:'compared'; receipt:DirectReceipt }
  | { state:'none' }
  | { state: 'review'; target: Registration; key: string }
  | { state: 'waiting'; id: string; code?: string }
  | { state: 'confirm'; id: string; username: string; confirmation: string }
  | { state:'references'; observed:Record<typeof import('./ledger-check').prerequisites[number][1],boolean>; checkedAt:string }
  | { state: 'checked'; visible: boolean; checkedAt: string }
  | { state: 'stopped'; reason: string }
