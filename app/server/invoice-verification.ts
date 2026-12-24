import { createPublicKey, verify } from 'node:crypto'
import { installedReviewerKey } from './reviewer-key.js'
import { z } from 'zod'
import { schema, type Trace } from '../src/domain/invoice-trace.js'
import type { Journal } from '../src/domain/improvements.js'
import { studioWorkflowIdentity } from '../src/domain/process-catalog.js'

const selection = z.strictObject({ reference: z.uuid(), cohort: z.enum(['baseline', 'later']) })
const receipt = z.strictObject({
  message: z.string().min(1).max(300000),
  signature: z.string().regex(/^[a-zA-Z0-9+/]{86}==$/),
})
export const inspectionRequest = selection.extend({
  receipt: receipt.optional(),
  review: z.strictObject({
    previous: z.number().int().nonnegative(),
    result: z.uuid(),
    revision: z.number().int().positive(),
  }).optional(),
})
const outcome = z.strictObject({
  case: z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/),
  correct: z.boolean().nullable(),
})
const statement = z.strictObject({
  purpose: z.literal('composer.invoice-quality.v1'),
  issuedAt: z.iso.datetime(),
  scope: z.unknown(),
  verdicts: z.array(outcome).min(1).max(200),
})

function scopeOf(t: Trace) {
  return {
    company: t.company,
    process: t.process,
    processVersion: t.processVersion,
    blueprint: t.blueprint,
    version: t.version,
    deployment: t.deployment,
    revision: t.revision,
    population: t.population,
    records: t.records.map((r) => ({
      case: r.case,
      scenario: r.scenario,
      events: r.events.map(({ step, at }) => ({ step, at })),
    })),
  }
}
export async function checkInvoiceOutcomes(
  journal: Journal,
  input: z.infer<typeof inspectionRequest>,
  readKey = installedReviewerKey,
) {
  const row = journal.history.find((r) => r.id === input.reference)
  const sample = row?.[input.cohort]
  if (!row || row.action.kind !== 'Optimize' || !sample) return
  const t = schema.parse(sample.trace)
  if (
    t.source !== 'observed' ||
    row.action.trace.source !== 'observed' ||
    (input.cohort === 'baseline' && t.processVersion !== row.revision) ||
    (input.cohort === 'later' && t.processVersion < row.revision) ||
    t.company !== row.company ||
    t.process !== row.process ||
    t.blueprint !== row.blueprint ||
    t.version !== (input.cohort === 'baseline' ? row.before : row.after) ||
    !studioWorkflowIdentity(t.deployment)
  )
    return
  const scope = scopeOf(t)
  if (!input.receipt) return { scope }
  const spki = await readKey(row.company)
  if (!spki) return { unconfigured: true }
  try {
    const key = createPublicKey({ key: Buffer.from(spki, 'base64'), type: 'spki', format: 'der' })
    const { message, signature } = input.receipt
    if (
      key.asymmetricKeyType !== 'ed25519' ||
      !verify(null, Buffer.from(message), key, Buffer.from(signature, 'base64'))
    )
      return
    const raw: unknown = JSON.parse(message)
    if (JSON.stringify(raw) !== message) return
    const signed = statement.parse(raw)
    if (
      JSON.stringify(signed.scope) !== JSON.stringify(scope) ||
      Date.parse(signed.issuedAt) > Date.now() ||
      t.records.some((r) => r.events.some((e) => Date.parse(e.at) > Date.parse(signed.issuedAt)))
    )
      return
    const answers = new Map(signed.verdicts.map((v) => [v.case, v.correct]))
    if (
      answers.size !== signed.verdicts.length ||
      answers.size !== t.records.length ||
      t.records.some((r) => !answers.has(r.case))
    )
      return
    const results = t.records.map((r) => {
      const verdict = answers.get(r.case)
      return {
        case: r.case,
        status:
          verdict == null
            ? 'missing'
            : r.correct === null
              ? 'unreported'
              : r.correct === verdict
                ? 'matched'
                : 'disputed',
        verdict,
      }
    })
    return { issuedAt: signed.issuedAt, results }
  } catch {
    return
  }
}
