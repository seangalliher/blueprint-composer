import { z } from 'zod'
import { decisionContextSchema, measurementUnitSchema, type MeasurementUnit } from './decision-lab.js'
import { governanceHashSchema, governanceIdSchema, governanceTimeSchema } from './governance.js'

export const SCORECARD_LIMITS = { bytes: 200_000, cases: 20, events: 200, metrics: 8 } as const
const value = z.number().nonnegative().max(1_000_000_000)
export const outcomeWindowSchema = z.strictObject({ start: governanceTimeSchema, end: governanceTimeSchema })
  .refine(window => Date.parse(window.start) < Date.parse(window.end), 'A measurement window must have positive duration.')

export function validOutcomeValue(measured: number, unit: MeasurementUnit): boolean {
  if (unit.dimension === 'count') return Number.isSafeInteger(measured)
  if (unit.dimension === 'ratio') return measured <= (unit.unit === 'fraction' ? 1 : 100)
  return true
}

export const outcomeMetricSchema = z.strictObject({
  id: governanceIdSchema,
  label: z.string().trim().min(1).max(160),
  purpose: z.enum(['outcome', 'cycle-time', 'human-effort', 'total-cost', 'quality']),
  unit: measurementUnitSchema,
  direction: z.enum(['increase', 'decrease', 'maintain']),
  baseline: value.nullable(),
  baselineSourceId: governanceIdSchema.nullable(),
  baselineSampleSize: z.number().int().positive().max(1_000_000).nullable(),
  target: value.nullable(),
}).superRefine((metric, context) => {
  if (metric.baseline !== null && !metric.baselineSourceId) context.addIssue({ code: 'custom', message: 'A proposed baseline needs a source reference.' })
  if (metric.baseline !== null && !validOutcomeValue(metric.baseline, metric.unit) || metric.target !== null && !validOutcomeValue(metric.target, metric.unit)) {
    context.addIssue({ code: 'custom', message: 'The baseline or target is outside its unit bounds.' })
  }
  if (metric.purpose === 'total-cost' && metric.unit.dimension !== 'money'
    || ['cycle-time', 'human-effort'].includes(metric.purpose) && metric.unit.dimension !== 'duration'
    || metric.purpose === 'quality' && metric.unit.dimension !== 'ratio') context.addIssue({ code: 'custom', message: 'The metric purpose and unit must agree.' })
})

export const outcomePlanSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('outcome-measurement-plan'), status: z.literal('draft'),
  context: decisionContextSchema,
  ownerId: governanceIdSchema, populationId: governanceIdSchema,
  baselineWindow: outcomeWindowSchema, window: outcomeWindowSchema,
  metrics: z.array(outcomeMetricSchema).min(1).max(SCORECARD_LIMITS.metrics),
  baselineReview: z.literal('required'),
}).superRefine((plan, context) => {
  if (Date.parse(plan.baselineWindow.end) > Date.parse(plan.window.start)) context.addIssue({ code: 'custom', message: 'Baseline and observation windows must not overlap.' })
  if (new Set(plan.metrics.map(metric => metric.id)).size !== plan.metrics.length) context.addIssue({ code: 'custom', message: 'Metric IDs must be unique.' })
  if (plan.metrics.filter(metric => metric.purpose === 'total-cost').length > 1) context.addIssue({ code: 'custom', message: 'Only one total-case-cost metric is allowed.' })
  const currencies = new Set(plan.metrics.flatMap(metric => metric.unit.dimension === 'money' ? [metric.unit.currency] : []))
  if (currencies.size > 1) context.addIssue({ code: 'custom', message: 'Mixed currencies require a reviewed conversion convention.' })
})
export type OutcomePlan = z.infer<typeof outcomePlanSchema>
export type OutcomeMetric = z.infer<typeof outcomeMetricSchema>

export const outcomePlanSaveSchema = z.strictObject({
  plan: outcomePlanSchema, expectedVersion: z.number().int().min(0).max(100_000),
  requestId: governanceIdSchema, changeReason: z.string().trim().min(1).max(500),
})
export const outcomePlanRevisionSchema = z.strictObject({
  version: z.number().int().min(1).max(100_000), parentVersion: z.number().int().positive().nullable(),
  recordedAt: governanceTimeSchema, changeReason: z.string().trim().min(1).max(500),
  authorIdentity: z.null(), authority: z.literal('local-draft'),
  plan: outcomePlanSchema, planHash: governanceHashSchema, recordHash: governanceHashSchema,
}).refine(record => record.parentVersion === (record.version === 1 ? null : record.version - 1), 'Plan revisions must be consecutive.')
export const outcomePlanHistorySchema = z.strictObject({
  context: decisionContextSchema, currentVersion: z.number().int().min(0).max(100_000),
  current: outcomePlanRevisionSchema.nullable(), revisions: z.array(outcomePlanRevisionSchema).max(50),
  page: z.strictObject({ limit: z.number().int().min(1).max(50), offset: z.number().int().min(0).max(100_000), total: z.number().int().min(0).max(100_000), hasMore: z.boolean() }),
})
export const outcomePlanSaveResultSchema = z.strictObject({ revision: outcomePlanRevisionSchema, replayed: z.boolean() })
export type OutcomePlanSave = z.infer<typeof outcomePlanSaveSchema>
export type OutcomePlanRevision = z.infer<typeof outcomePlanRevisionSchema>
export type OutcomePlanHistory = z.infer<typeof outcomePlanHistorySchema>

export const outcomeReviewHandoffSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('outcome-review-handoff'), status: z.literal('awaiting-human-review'),
  revision: outcomePlanRevisionSchema, proposedReviewerId: governanceIdSchema,
  actorAuthenticated: z.literal(false), businessApproval: z.literal('NOT_GRANTED'), executionClaim: z.literal('NOT_INFERRED'),
  checks: z.array(z.strictObject({ id: governanceIdSchema, requirement: z.string().min(1).max(600), status: z.literal('pending') })).length(6),
})
export function createOutcomeReviewHandoff(revision: OutcomePlanRevision, proposedReviewerId: string) {
  return outcomeReviewHandoffSchema.parse({
    schemaVersion: 1, kind: 'outcome-review-handoff', status: 'awaiting-human-review', revision, proposedReviewerId,
    actorAuthenticated: false, businessApproval: 'NOT_GRANTED', executionClaim: 'NOT_INFERRED',
    checks: [
      { id: 'reviewer-identity', requirement: 'Confirm the accountable human reviewer, their authority, and the exact retained plan and process revisions.' },
      { id: 'baseline-source', requirement: 'Review baseline source records, population, sample size, periods, units, exclusions and representativeness; blanks remain unknown.' },
      { id: 'pilot-access', requirement: 'Authorize collection and access for each case class and system separately before any live action. A plan is not execution permission.' },
      { id: 'pilot-protocol', requirement: 'Agree case counts and quality thresholds; include normal, exception, rejected and missing-data cases, human effort and failed-case costs.' },
      { id: 'independent-outcomes', requirement: 'Independently verify correlated case outcomes and receipts. Synthetic examples, model graders and imported declarations cannot provide sole evidence.' },
      { id: 'value-review', requirement: 'Review attribution, uncertainty and confounders before publishing improvements. Separate capacity, economic value and cash realization; avoid shared-cost duplication.' },
    ].map(check => ({ ...check, status: 'pending' })),
  })
}
export type OutcomeReviewHandoff = z.infer<typeof outcomeReviewHandoffSchema>

export const outcomeImportSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('scorecard-evidence-import'),
  context: decisionContextSchema, populationId: governanceIdSchema,
  fixture: z.unknown(),
})
export const outcomePreviewRequestSchema = z.strictObject({
  plan: outcomePlanSchema, content: z.string().min(1).max(SCORECARD_LIMITS.bytes),
  suppliedSanitized: z.literal(true),
})

const count = z.number().int().nonnegative().max(SCORECARD_LIMITS.events)
const optionalValue = z.number().finite().nullable()
export const outcomePreviewSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('outcome-scorecard-preview'),
  context: decisionContextSchema, planHash: governanceHashSchema, inputHash: governanceHashSchema,
  inspectedAt: governanceTimeSchema,
  status: z.literal('imported-unverified'), persisted: z.literal(false), actorAuthenticated: z.literal(false),
  externalCalls: z.literal(0), executionClaim: z.literal('NOT_INFERRED'), baselineReview: z.literal('required'), realizedRoi: z.null(),
  coverage: z.strictObject({
    cases: count, eligibleCases: count, succeeded: count, failed: count, denied: count, unknown: count,
    duplicateCases: count, duplicateEvents: count, duplicateReceipts: count, sharedNativeRuns: count,
    excludedEvents: count, ambiguousCases: count, redactedFields: z.number().int().nonnegative().max(6400),
  }),
  metrics: z.array(z.strictObject({
    id: governanceIdSchema, unit: measurementUnitSchema, importedMean: optionalValue,
    measuredCases: count, missingCases: count,
    deltaFromProposedBaseline: optionalValue, targetMetInImportedSample: z.boolean().nullable(),
  })).max(SCORECARD_LIMITS.metrics),
  costs: z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/).nullable(), total: optionalValue, perSuccessfulCase: optionalValue }),
})
export type OutcomePreview = z.infer<typeof outcomePreviewSchema>

export function outcomeScopeKey(processId: string, processVersion: number, blueprintId: string, blueprintVersion: number): string {
  return JSON.stringify([processId, processVersion, blueprintId, blueprintVersion])
}