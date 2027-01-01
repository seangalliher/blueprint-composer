import { z } from 'zod'
import { studioWorkflowIdentity } from './process-catalog.js'

export const expectation=z.enum(['present','absent'])
// Recovery evidence is separate from a completed run. A request timestamp
// cannot establish that Studio accepted, executed or disabled anything.
const routing=z.enum(['confirmDelivery','reviewReceipt','unknown'])
export const invoiceAttempt=z.strictObject({
  requested:z.iso.datetime(),expected:expectation,
  executionRequested:z.iso.datetime().optional(),
  observed:z.enum(['present','absent','unknown']).optional(),
  routing:routing.optional(),
  disabledAt:z.iso.datetime().optional(),
})
export type InvoiceAttempt=z.infer<typeof invoiceAttempt>
export const checkReceipt=z.strictObject({
  company:z.uuid(),process:z.string().min(1).max(160),version:z.int().positive(),fingerprint:z.string().length(64),
  blueprintVersion:z.int().positive(),entity:z.string().regex(/^[A-Z0-9]{2,4}$/),environment:z.guid(),
  url:z.string().max(1024),draftRevision:z.string().min(1).max(512),created:z.iso.datetime(),
  investigate:z.literal(true).optional(),
  run:z.strictObject({
    routing:routing.optional(),
    id:z.string().min(1).max(512),revision:z.string().min(1).max(512),checked:z.iso.datetime(),
    expected:expectation,observed:z.enum(['present','absent','unknown']),disabled:z.literal(true),
  }).optional(),
}).refine(r=>!r.run || (r.investigate ? !!r.run.routing && r.run.expected==='absent' : !r.run.routing))
  .refine(r=>studioWorkflowIdentity(r.url)?.environmentId===r.environment.toLowerCase())
export type CheckReceipt=z.infer<typeof checkReceipt>
