import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import {
  canonicalDecisionJson, decisionContextSchema, evidenceAccessSchema, evidenceProvenanceSchema, measurementUnitSchema,
  versionedEvidenceReferenceSchema, type DecisionContext, type EvidenceAccess,
} from '../src/domain/decision-lab.js'
import { governanceHashSchema, governanceIdSchema, governanceTimeSchema, reviewDecisionSchema } from '../src/domain/governance.js'

const id = governanceIdSchema
const time = governanceTimeSchema
const value = z.number().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const measurementWindowSchema = z.strictObject({ start: time, end: time }).refine(window => Date.parse(window.start) < Date.parse(window.end), 'A measurement window must have positive duration.')
export const nativeArtifactReferenceSchema = z.strictObject({ environmentId: id, workflowId: id, revision: versionedEvidenceReferenceSchema })
const nativeCorrelationSchema = z.strictObject({ artifact: nativeArtifactReferenceSchema, runId: id.nullable(), nodeId: id.nullable() })
const baselineSchema = z.strictObject({ value: value.nullable(), provenance: evidenceProvenanceSchema.nullable() })
  .refine(baseline => (baseline.value === null) === (baseline.provenance === null), 'A recorded baseline needs provenance; unknown is not zero.')
const definitionSchema = z.strictObject({
  id, unit: measurementUnitSchema, window: measurementWindowSchema, ownerId: id,
  baseline: baselineSchema, target: value.nullable().optional(), direction: z.enum(['increase', 'decrease', 'maintain']),
})
export const evidenceCaseSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('case'), id, context: decisionContextSchema, correlationId: id,
  native: nativeArtifactReferenceSchema.nullable(), policy: versionedEvidenceReferenceSchema.nullable(), testRevision: versionedEvidenceReferenceSchema.nullable(),
  ownerId: id, createdAt: time, window: measurementWindowSchema,
  metrics: z.array(definitionSchema).min(1).max(32), provenance: evidenceProvenanceSchema, access: evidenceAccessSchema,
}).superRefine((record, refinement) => {
  const currencies = new Set(record.metrics.flatMap(metric => metric.unit.dimension === 'money' ? [metric.unit.currency] : []))
  if (currencies.size > 1) refinement.addIssue({ code: 'custom', message: 'MIXED_CURRENCIES' })
  if (new Set(record.metrics.map(metric => metric.id)).size !== record.metrics.length) refinement.addIssue({ code: 'custom', message: 'DUPLICATE_METRIC' })
  for (const metric of record.metrics) {
    if (Date.parse(metric.window.start) < Date.parse(record.window.start) || Date.parse(metric.window.end) > Date.parse(record.window.end)) refinement.addIssue({ code: 'custom', message: 'WINDOW_MISMATCH' })
    if (metric.baseline.provenance && !record.access.sourceIds.includes(metric.baseline.provenance.sourceId)) refinement.addIssue({ code: 'custom', message: 'BASELINE_ACCESS_MISMATCH' })
    if (metric.baseline.value !== null && !validUnitValue(metric.baseline.value, metric.unit)) refinement.addIssue({ code: 'custom', message: 'INVALID_METRIC_VALUE' })
    if (metric.target !== undefined && metric.target !== null && !validUnitValue(metric.target, metric.unit)) refinement.addIssue({ code: 'custom', message: 'INVALID_TARGET_VALUE' })
  }
  if (!record.access.sourceIds.includes(record.provenance.sourceId)) refinement.addIssue({ code: 'custom', message: 'PROVENANCE_ACCESS_MISMATCH' })
})

const measurementSchema = z.strictObject({ metricId: id, value: value.nullable(), unit: measurementUnitSchema, window: measurementWindowSchema, ownerId: id })
export const caseEvaluationLineageSchema = z.strictObject({
  family: z.literal('quality-recovery-v1'), configuration: versionedEvidenceReferenceSchema,
  scenario: z.strictObject({ id, version: z.number().int().positive(), inputHash: governanceHashSchema }),
  evaluator: z.strictObject({ id: z.literal('evaluateRecovery'), version: z.literal('1') }),
  evaluationId: id, evaluationInputHash: governanceHashSchema,
})
const verificationSchema = z.strictObject({
  verifierId: id, verifierKind: z.enum(['human', 'read-adapter']), method: z.literal('independent-read'),
  verifiedAt: time, source: versionedEvidenceReferenceSchema,
})
const eventFields = {
  schemaVersion: z.literal(1), id, caseId: id, context: decisionContextSchema, correlationId: id,
  kind: z.enum(['goal', 'projection', 'attempt', 'node-test', 'observed', 'verified']),
  outcome: z.enum(['not-measured', 'pending', 'passed', 'succeeded', 'failed', 'denied', 'unknown', 'missing-data']),
  native: nativeCorrelationSchema.nullable(), policy: versionedEvidenceReferenceSchema.nullable(), testRevision: versionedEvidenceReferenceSchema.nullable(),
  observedAt: time, ownerId: id, provenance: evidenceProvenanceSchema, access: evidenceAccessSchema,
  measurements: z.array(measurementSchema).max(32),
  attemptEventId: id.optional(), observationEventId: id.optional(), receiptId: id.optional(),
  evaluation: caseEvaluationLineageSchema.optional(), verification: verificationSchema.optional(),
}
const eventCoreSchema = z.strictObject(eventFields)
type EventCore = z.infer<typeof eventCoreSchema>
const safeDetailsSchema = z.strictObject({
  httpStatus: z.number().int().min(100).max(599).optional(),
  latencyMs: z.number().nonnegative().max(86_400_000).optional(),
  retryCount: z.number().int().nonnegative().max(1000).optional(),
  itemCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
})

function validUnitValue(measured: number, unit: z.infer<typeof measurementUnitSchema>): boolean {
  if (unit.dimension === 'count') return Number.isSafeInteger(measured)
  if (unit.dimension === 'ratio') return measured <= (unit.unit === 'fraction' ? 1 : 100)
  return true
}

function validateObservation(event: EventCore, refinement: z.RefinementCtx): void {
  const reject = (message: string) => refinement.addIssue({ code: 'custom', message })
  const outcomes: Record<EventCore['kind'], EventCore['outcome'][]> = {
    goal: ['not-measured'], projection: ['not-measured'], attempt: ['pending', 'failed', 'denied', 'unknown'],
    'node-test': ['passed', 'failed', 'denied', 'unknown', 'missing-data'],
    observed: ['succeeded', 'failed', 'denied', 'unknown', 'missing-data'], verified: ['succeeded', 'failed'],
  }
  if (!outcomes[event.kind].includes(event.outcome)) reject('FALSE_SUCCESS_CLAIM')
  if (!event.access.sourceIds.includes(event.provenance.sourceId)) reject('PROVENANCE_ACCESS_MISMATCH')
  if (new Set(event.measurements.map(metric => metric.metricId)).size !== event.measurements.length) reject('DUPLICATE_METRIC')
  if (event.measurements.some(metric => metric.value !== null && !validUnitValue(metric.value, metric.unit))) reject('INVALID_METRIC_VALUE')
  if (event.kind === 'projection') {
    if (!event.evaluation || !['synthetic', 'simulated'].includes(event.provenance.kind)) reject('INVALID_PROJECTION')
  } else if (event.evaluation) reject('UNEXPECTED_EVALUATION')
  if (event.kind === 'node-test' && (!event.testRevision || !['native-test', 'isolated-test', 'recorded-replay', 'captured'].includes(event.provenance.kind))) reject('INVALID_NODE_TEST')
  if (event.kind === 'observed' && !['observed', 'captured', 'recorded-replay', 'isolated-test'].includes(event.provenance.kind)) reject('UNSUPPORTED_OBSERVATION')
  if (event.kind === 'observed' && event.outcome === 'succeeded' && (!event.receiptId || !event.attemptEventId || !event.measurements.some(metric => metric.value !== null))) reject('UNSUPPORTED_SUCCESS')
  if (event.kind === 'verified') {
    if (event.provenance.kind !== 'observed' || !event.verification || !event.observationEventId || !event.attemptEventId || !event.receiptId || !event.measurements.some(metric => metric.value !== null)) reject('UNSUPPORTED_VERIFICATION')
    if (event.verification && (event.ownerId !== event.verification.verifierId || !event.access.sourceIds.includes(event.verification.source.id))) reject('VERIFIER_MISMATCH')
  } else if (event.verification || event.observationEventId) reject('UNEXPECTED_VERIFICATION')
  if (['goal', 'projection', 'attempt'].includes(event.kind) && (event.attemptEventId || event.receiptId)) reject('UNEXPECTED_EFFECT_CLAIM')
}

const inputEventSchema = eventCoreSchema.extend({ details: z.record(z.string().max(128), z.unknown()).default({}) }).superRefine(validateObservation)
export const evidenceEventSchema = eventCoreSchema.extend({ details: safeDetailsSchema, redactedFieldCount: z.number().int().nonnegative().max(32) }).superRefine(validateObservation)
const fixtureSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('evidence-fixture'),
  cases: z.array(evidenceCaseSchema).max(20), events: z.array(inputEventSchema).max(200),
}).refine(fixture => fixture.cases.length + fixture.events.length > 0, 'An evidence fixture must contain a case or event.')
const pageSchema = z.strictObject({ limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).max(100_000).default(0) })

export type EvidenceCase = z.infer<typeof evidenceCaseSchema>
export type EvidenceEvent = z.infer<typeof evidenceEventSchema>
export type EvidenceEventInput = z.input<typeof inputEventSchema>
export type EvidenceFixture = z.input<typeof fixtureSchema>
export type EvidenceOperation = 'ingest' | 'read' | 'export'
export interface RetainedEvidence<RecordType> { record: RecordType; inputHash: string; recordHash: string; ingestedAt: string }
type RetainedCase = RetainedEvidence<EvidenceCase>
type RetainedEvent = RetainedEvidence<EvidenceEvent>
const retainedCaseSchema = z.strictObject({ record: evidenceCaseSchema, inputHash: governanceHashSchema, recordHash: governanceHashSchema, ingestedAt: time })
  .refine(retained => retained.recordHash === fingerprint({ record: retained.record, ingestedAt: retained.ingestedAt }), 'RECORD_HASH_MISMATCH')
const retainedEventSchema = z.strictObject({ record: evidenceEventSchema, inputHash: governanceHashSchema, recordHash: governanceHashSchema, ingestedAt: time })
  .refine(retained => retained.recordHash === fingerprint({ record: retained.record, ingestedAt: retained.ingestedAt }), 'RECORD_HASH_MISMATCH')

export class EvidenceError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string) {
    super(`Evidence operation unavailable: ${code}.`)
    this.name = 'EvidenceError'
    this.code = code
    this.status = code === 'ACCESS_DENIED' ? 403 : code.includes('CONFLICT') || code === 'STALE_REVISION' ? 409 : 422
  }
}

function parse<Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> {
  const result = schema.safeParse(input)
  if (!result.success) throw new EvidenceError(result.error.issues.find(issue => issue.code === 'custom')?.message ?? 'INVALID_EVIDENCE')
  return result.data
}

function fingerprint(input: unknown): string { return createHash('sha256').update(canonicalDecisionJson(input)).digest('hex') }
function equal(left: unknown, right: unknown): boolean { return canonicalDecisionJson(left) === canonicalDecisionJson(right) }
function sameProcess(left: DecisionContext, right: DecisionContext): boolean {
  return left.workspaceId === right.workspaceId && left.processId === right.processId && left.variantId === right.variantId
}

export interface EvidenceRepository {
  transaction<Result>(operation: () => Result): Result
  getCase(workspaceId: string, caseId: string): RetainedCase | undefined
  getCaseByCorrelation(workspaceId: string, correlationId: string): RetainedCase | undefined
  getEvent(workspaceId: string, eventId: string): RetainedEvent | undefined
  listCases(context: DecisionContext, limit: number, offset: number): RetainedCase[]
  listEvents(context: DecisionContext, caseId: string, limit: number, offset: number): RetainedEvent[]
  insertCase(record: RetainedCase): void
  insertEvent(record: RetainedEvent): void
}

export class SqliteEvidenceRepository implements EvidenceRepository {
  private transactionId = 0
  private readonly database: DatabaseSync
  constructor(database: DatabaseSync) {
    this.database = database
    database.exec(`
      CREATE TABLE IF NOT EXISTS evidence_cases (
        workspace_id TEXT NOT NULL, process_id TEXT NOT NULL, variant_id TEXT,
        id TEXT NOT NULL, correlation_id TEXT NOT NULL, created_at_ms INTEGER NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record)),
        PRIMARY KEY (workspace_id, id), UNIQUE (workspace_id, correlation_id)
      );
      CREATE TABLE IF NOT EXISTS evidence_events (
        workspace_id TEXT NOT NULL, process_id TEXT NOT NULL, variant_id TEXT,
        case_id TEXT NOT NULL, id TEXT NOT NULL, observed_at_ms INTEGER NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record)), PRIMARY KEY (workspace_id, id)
      );
      CREATE INDEX IF NOT EXISTS evidence_case_process ON evidence_cases (workspace_id, process_id, variant_id, created_at_ms, id);
      CREATE INDEX IF NOT EXISTS evidence_event_case ON evidence_events (workspace_id, process_id, variant_id, case_id, observed_at_ms, id);
    `)
  }

  transaction<Result>(operation: () => Result): Result {
    const savepoint = `evidence_${++this.transactionId}`
    this.database.exec(`SAVEPOINT ${savepoint}`)
    try {
      const result = operation()
      if (result instanceof Promise) throw new EvidenceError('SYNCHRONOUS_TRANSACTION_REQUIRED')
      this.database.exec(`RELEASE SAVEPOINT ${savepoint}`)
      return result
    } catch (error) {
      this.database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`)
      this.database.exec(`RELEASE SAVEPOINT ${savepoint}`)
      throw error
    }
  }

  getCase(workspaceId: string, caseId: string): RetainedCase | undefined {
    const row = this.database.prepare('SELECT record FROM evidence_cases WHERE workspace_id = ? AND id = ?').get(parse(id, workspaceId), parse(id, caseId))
    if (!row) return undefined
    const retained = parse(retainedCaseSchema, JSON.parse(row.record as string))
    if (retained.record.context.workspaceId !== workspaceId || retained.record.id !== caseId) throw new EvidenceError('RECORD_IDENTITY_MISMATCH')
    return retained
  }

  getCaseByCorrelation(workspaceId: string, correlationId: string): RetainedCase | undefined {
    const row = this.database.prepare('SELECT id FROM evidence_cases WHERE workspace_id = ? AND correlation_id = ?').get(parse(id, workspaceId), parse(id, correlationId))
    const retained = row ? this.getCase(workspaceId, row.id as string) : undefined
    if (retained && retained.record.correlationId !== correlationId) throw new EvidenceError('RECORD_IDENTITY_MISMATCH')
    return retained
  }

  getEvent(workspaceId: string, eventId: string): RetainedEvent | undefined {
    const row = this.database.prepare('SELECT record FROM evidence_events WHERE workspace_id = ? AND id = ?').get(parse(id, workspaceId), parse(id, eventId))
    if (!row) return undefined
    const retained = parse(retainedEventSchema, JSON.parse(row.record as string))
    if (retained.record.context.workspaceId !== workspaceId || retained.record.id !== eventId) throw new EvidenceError('RECORD_IDENTITY_MISMATCH')
    return retained
  }

  listCases(contextInput: DecisionContext, limit: number, offset: number): RetainedCase[] {
    const context = parse(decisionContextSchema, contextInput)
    this.checkPage(limit, offset)
    const rows = this.database.prepare('SELECT id FROM evidence_cases WHERE workspace_id = ? AND process_id = ? AND variant_id IS ? ORDER BY created_at_ms, id LIMIT ? OFFSET ?')
      .all(context.workspaceId, context.processId, context.variantId ?? null, limit, offset)
    return rows.map(row => {
      const retained = this.getCase(context.workspaceId, row.id as string)!
      if (!sameProcess(context, retained.record.context)) throw new EvidenceError('RECORD_IDENTITY_MISMATCH')
      return retained
    })
  }

  listEvents(contextInput: DecisionContext, caseId: string, limit: number, offset: number): RetainedEvent[] {
    const context = parse(decisionContextSchema, contextInput)
    this.checkPage(limit, offset)
    const rows = this.database.prepare('SELECT id FROM evidence_events WHERE workspace_id = ? AND process_id = ? AND variant_id IS ? AND case_id = ? ORDER BY observed_at_ms, id LIMIT ? OFFSET ?')
      .all(context.workspaceId, context.processId, context.variantId ?? null, parse(id, caseId), limit, offset)
    return rows.map(row => {
      const retained = this.getEvent(context.workspaceId, row.id as string)!
      if (!sameProcess(context, retained.record.context) || retained.record.caseId !== caseId) throw new EvidenceError('RECORD_IDENTITY_MISMATCH')
      return retained
    })
  }

  insertCase(input: RetainedCase): void {
    const retained = parse(retainedCaseSchema, input)
    const record = retained.record
    this.database.prepare('INSERT INTO evidence_cases (workspace_id, process_id, variant_id, id, correlation_id, created_at_ms, record) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(record.context.workspaceId, record.context.processId, record.context.variantId ?? null, record.id, record.correlationId, Date.parse(record.createdAt), JSON.stringify(retained))
  }

  insertEvent(input: RetainedEvent): void {
    const retained = parse(retainedEventSchema, input)
    const record = retained.record
    this.database.prepare('INSERT INTO evidence_events (workspace_id, process_id, variant_id, case_id, id, observed_at_ms, record) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(record.context.workspaceId, record.context.processId, record.context.variantId ?? null, record.caseId, record.id, Date.parse(record.observedAt), JSON.stringify(retained))
  }

  private checkPage(limit: number, offset: number): void {
    if (!Number.isInteger(limit) || limit < 1 || limit > 201 || !Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new EvidenceError('INVALID_PAGE')
  }
}

export interface EvidenceServiceOptions {
  repository: EvidenceRepository
  authorize: (operation: EvidenceOperation, context: DecisionContext, access: EvidenceAccess | null) => boolean
  currentContext: (context: DecisionContext) => DecisionContext | undefined
  verifyIndependent?: (event: EvidenceEvent, observation: EvidenceEvent, evidenceCase: EvidenceCase) => boolean
  processReview?: (context: DecisionContext) => unknown
  clock?: () => Date
}

export function supportedEvidenceClaim(event: EvidenceEvent): string {
  if (event.kind === 'goal') return 'Intended goal; not measured'
  if (event.kind === 'projection') return 'Hypothetical projection; not a business outcome'
  if (event.provenance.kind === 'recorded-replay') return 'Recorded replay; not a new execution'
  if (event.provenance.kind === 'isolated-test') return 'Isolated test; not a business outcome'
  if (event.kind === 'attempt') return 'Attempt only; no successful effect inferred'
  if (event.kind === 'node-test') return 'Node test only; not whole-workflow execution'
  if (event.kind === 'verified') return 'Independently verified observation at the recorded time; not a live guarantee'
  return 'Recorded observation; not independently verified or live'
}

export class EvidenceService {
  private readonly options: EvidenceServiceOptions
  constructor(options: EvidenceServiceOptions) { this.options = options }

  private authorize(operation: EvidenceOperation, context: DecisionContext, access: EvidenceAccess | null = null): void {
    let allowed = false
    try { allowed = this.options.authorize(operation, structuredClone(context), structuredClone(access)) === true } catch { allowed = false }
    if (!allowed) throw new EvidenceError('ACCESS_DENIED')
  }

  private current(contextInput: DecisionContext, operation: EvidenceOperation): DecisionContext {
    const context = parse(decisionContextSchema, contextInput)
    this.authorize(operation, context)
    const resolved = this.options.currentContext(structuredClone(context))
    if (!resolved) throw new EvidenceError('MISSING_PROCESS')
    const current = parse(decisionContextSchema, resolved)
    if (!sameProcess(current, context)) throw new EvidenceError('CONTEXT_MISMATCH')
    if (!equal(current, context)) throw new EvidenceError('STALE_REVISION')
    return current
  }

  private caseFor(context: DecisionContext, caseId: string, operation: EvidenceOperation): RetainedCase {
    const retained = this.options.repository.getCase(context.workspaceId, parse(id, caseId))
    if (!retained) throw new EvidenceError('MISSING_CASE')
    if (!sameProcess(context, retained.record.context)) throw new EvidenceError('CORRELATION_MISMATCH')
    this.authorize(operation, context, retained.record.access)
    return retained
  }

  ingestFixture(input: unknown) {
    try { canonicalDecisionJson(input) } catch { throw new EvidenceError('FIXTURE_LIMIT_OR_INVALID_JSON') }
    const fixture = parse(fixtureSchema, input)
    const ingestedAt = (this.options.clock?.() ?? new Date()).toISOString()
    const cases = fixture.cases.map(record => ({ record, inputHash: fingerprint(record), recordHash: fingerprint({ record, ingestedAt }), ingestedAt }))
    const events = fixture.events.map(raw => {
      if (Object.keys(raw.details).length > 32 || new TextEncoder().encode(canonicalDecisionJson(raw.details)).byteLength > 16_384) throw new EvidenceError('DETAIL_LIMIT')
      const details: z.infer<typeof safeDetailsSchema> = {}
      let redactedFieldCount = 0
      for (const [key, entry] of Object.entries(raw.details)) {
        const candidate = safeDetailsSchema.safeParse({ [key]: entry })
        if (candidate.success) Object.assign(details, candidate.data)
        else redactedFieldCount++
      }
      const record = parse(evidenceEventSchema, { ...raw, details, redactedFieldCount })
      if (!['goal', 'projection'].includes(record.kind) && Date.parse(record.observedAt) > Date.parse(ingestedAt)) throw new EvidenceError('FUTURE_OBSERVATION')
      return { record, inputHash: fingerprint(raw), recordHash: fingerprint({ record, ingestedAt }), ingestedAt }
    })
    for (const retained of [...cases, ...events]) {
      this.authorize('ingest', retained.record.context)
      this.authorize('ingest', retained.record.context, retained.record.access)
    }
    return this.options.repository.transaction(() => {
      const pendingCases = new Map<string, RetainedCase>()
      const pendingEvents = new Map<string, RetainedEvent>()
      let duplicateCases = 0
      let duplicateEvents = 0
      const key = (workspaceId: string, recordId: string) => JSON.stringify([workspaceId, recordId])
      for (const retained of cases) {
        const { record } = retained
        const prior = pendingCases.get(key(record.context.workspaceId, record.id)) ?? this.options.repository.getCase(record.context.workspaceId, record.id)
        if (prior) {
          if (prior.inputHash !== retained.inputHash) throw new EvidenceError('CASE_ID_CONFLICT')
          duplicateCases++
        } else pendingCases.set(key(record.context.workspaceId, record.id), retained)
        const correlation = this.options.repository.getCaseByCorrelation(record.context.workspaceId, record.correlationId) ??
          [...pendingCases.values()].find(candidate => candidate.record.context.workspaceId === record.context.workspaceId && candidate.record.correlationId === record.correlationId && candidate.record.id !== record.id)
        if (correlation && correlation.record.id !== record.id) throw new EvidenceError('CORRELATION_MISMATCH')
      }
      for (const retained of events) {
        const { record } = retained
        const prior = pendingEvents.get(key(record.context.workspaceId, record.id)) ?? this.options.repository.getEvent(record.context.workspaceId, record.id)
        if (prior) {
          if (prior.inputHash !== retained.inputHash) throw new EvidenceError('EVENT_ID_CONFLICT')
          duplicateEvents++
        } else pendingEvents.set(key(record.context.workspaceId, record.id), retained)
      }
      const findEvent = (workspaceId: string, eventId: string) => pendingEvents.get(key(workspaceId, eventId))?.record ?? this.options.repository.getEvent(workspaceId, eventId)?.record
      for (const retained of pendingEvents.values()) {
        const { record } = retained
        const evidenceCase = pendingCases.get(key(record.context.workspaceId, record.caseId))?.record ?? this.options.repository.getCase(record.context.workspaceId, record.caseId)?.record
        if (!evidenceCase) throw new EvidenceError('MISSING_CASE')
        this.authorize('ingest', record.context, evidenceCase.access)
        this.validateCorrelation(record, evidenceCase, eventId => findEvent(record.context.workspaceId, eventId))
      }
      for (const retained of pendingCases.values()) this.options.repository.insertCase(retained)
      for (const retained of pendingEvents.values()) this.options.repository.insertEvent(retained)
      return { schemaVersion: 1 as const, status: 'recorded' as const, insertedCases: pendingCases.size, insertedEvents: pendingEvents.size, duplicateCases, duplicateEvents, executionClaim: 'NOT_INFERRED' as const }
    })
  }

  private validateCorrelation(event: EvidenceEvent, evidenceCase: EvidenceCase, findEvent: (eventId: string) => EvidenceEvent | undefined): void {
    if (event.caseId !== evidenceCase.id || event.correlationId !== evidenceCase.correlationId || !equal(event.context, evidenceCase.context)) throw new EvidenceError('CORRELATION_MISMATCH')
    if (!equal(event.policy, evidenceCase.policy) || !equal(event.testRevision, evidenceCase.testRevision)) throw new EvidenceError('POLICY_OR_TEST_MISMATCH')
    if (event.native && !equal(event.native.artifact, evidenceCase.native)) throw new EvidenceError('NATIVE_CORRELATION_MISMATCH')
    if (evidenceCase.native && !event.native && !['goal', 'projection'].includes(event.kind)) throw new EvidenceError('MISSING_NATIVE_CORRELATION')
    if (event.native && ['observed', 'verified', 'node-test'].includes(event.kind) && !event.native.runId) throw new EvidenceError('MISSING_NATIVE_RUN')
    if (event.kind === 'node-test' && event.native && !event.native.nodeId) throw new EvidenceError('MISSING_NATIVE_NODE')
    for (const measurement of event.measurements) {
      const definition = evidenceCase.metrics.find(metric => metric.id === measurement.metricId)
      if (!definition) throw new EvidenceError('UNKNOWN_METRIC')
      if (!equal(definition.unit, measurement.unit)) throw new EvidenceError('UNIT_MISMATCH')
      if (!equal(definition.window, measurement.window) || definition.ownerId !== measurement.ownerId) throw new EvidenceError('MEASUREMENT_SCOPE_MISMATCH')
      if (measurement.value !== null && ['observed', 'node-test'].includes(event.kind) &&
        (Date.parse(event.observedAt) < Date.parse(definition.window.start) || Date.parse(event.observedAt) >= Date.parse(definition.window.end))) throw new EvidenceError('MEASUREMENT_SCOPE_MISMATCH')
    }
    const reference = (eventId: string) => {
      const related = findEvent(eventId)
      if (!related) throw new EvidenceError('MISSING_CORRELATION')
      this.authorize('ingest', event.context, related.access)
      if (related.id === event.id || related.caseId !== event.caseId || related.correlationId !== event.correlationId || !equal(related.context, event.context) ||
        !equal(related.policy, event.policy) || !equal(related.testRevision, event.testRevision) || !equal(related.native, event.native)) throw new EvidenceError('CORRELATION_MISMATCH')
      if (Date.parse(related.observedAt) > Date.parse(event.observedAt)) throw new EvidenceError('CAUSAL_TIME_MISMATCH')
      return related
    }
    const attempt = event.attemptEventId ? reference(event.attemptEventId) : undefined
    if (attempt && (attempt.kind !== 'attempt' || (event.outcome === 'succeeded' && ['failed', 'denied'].includes(attempt.outcome)))) throw new EvidenceError('UNSUPPORTED_SUCCESS')
    if (attempt && event.provenance.kind === 'observed' && !['observed', 'captured'].includes(attempt.provenance.kind)) throw new EvidenceError('EVIDENCE_CLASS_MISMATCH')
    if (event.kind === 'verified') {
      const observation = reference(event.observationEventId!)
      const verification = event.verification!
      if (observation.kind !== 'observed' || observation.provenance.kind !== 'observed' || observation.outcome !== event.outcome ||
        observation.attemptEventId !== event.attemptEventId || !equal(observation.measurements, event.measurements) ||
        verification.verifierId === observation.ownerId || verification.verifierId === attempt?.ownerId ||
        verification.source.id === observation.provenance.sourceId || Date.parse(verification.verifiedAt) < Date.parse(observation.observedAt) ||
        Date.parse(verification.verifiedAt) !== Date.parse(event.observedAt)) throw new EvidenceError('VERIFICATION_MISMATCH')
      let verified = false
      try { verified = this.options.verifyIndependent?.(structuredClone(event), structuredClone(observation), structuredClone(evidenceCase)) === true } catch { verified = false }
      if (!verified) throw new EvidenceError('INDEPENDENT_VERIFICATION_REQUIRED')
    }
  }

  listProcessCases(contextInput: DecisionContext, pageInput: { limit?: number; offset?: number } = {}) {
    const context = this.current(contextInput, 'read')
    const page = parse(pageSchema, pageInput)
    const records = this.options.repository.listCases(context, page.limit + 1, page.offset)
    for (const retained of records) this.authorize('read', context, retained.record.access)
    return {
      status: records.length ? 'records' as const : 'empty' as const, context, hasMore: records.length > page.limit,
      cases: records.slice(0, page.limit).map(retained => ({ ...retained, state: equal(retained.record.context, context) ? 'current-revision' as const : 'stale-revision' as const })),
      executionClaim: 'NOT_INFERRED' as const,
    }
  }

  listCaseEvents(contextInput: DecisionContext, caseId: string, pageInput: { limit?: number; offset?: number } = {}) {
    const context = this.current(contextInput, 'read')
    const evidenceCase = this.caseFor(context, caseId, 'read')
    const page = parse(pageSchema, pageInput)
    const records = this.options.repository.listEvents(context, caseId, page.limit + 1, page.offset)
    for (const retained of records) this.authorize('read', context, retained.record.access)
    return {
      status: records.length ? 'records' as const : 'empty' as const, context, case: evidenceCase,
      state: equal(evidenceCase.record.context, context) ? 'current-revision' as const : 'stale-revision' as const,
      hasMore: records.length > page.limit,
      events: records.slice(0, page.limit).map(retained => ({ ...retained, supportedClaim: supportedEvidenceClaim(retained.record) })),
      executionClaim: 'NOT_INFERRED' as const,
    }
  }

  exportCase(contextInput: DecisionContext, caseId: string) {
    const context = this.current(contextInput, 'export')
    const evidenceCase = this.caseFor(context, caseId, 'export')
    const records = this.options.repository.listEvents(context, caseId, 201, 0)
    if (records.length > 200) throw new EvidenceError('EXPORT_LIMIT')
    for (const retained of records) this.authorize('export', context, retained.record.access)
    return {
      schemaVersion: 1 as const, kind: 'case-evidence-export' as const, exportedAt: (this.options.clock?.() ?? new Date()).toISOString(),
      context, case: evidenceCase, state: equal(evidenceCase.record.context, context) ? 'current-revision' as const : 'stale-revision' as const,
      events: records.map(retained => ({ ...retained, supportedClaim: supportedEvidenceClaim(retained.record) })),
      coverage: { complete: true as const, events: records.length }, executionClaim: 'NOT_INFERRED' as const, businessApproval: 'NOT_GRANTED' as const,
    }
  }

  exportBaselineWorksheet(contextInput: DecisionContext, caseId: string) {
    const exported = this.exportCase(contextInput, caseId)
    if (exported.state !== 'current-revision') throw new EvidenceError('STALE_REVISION')
    const review = reviewDecisionSchema.safeParse(this.options.processReview?.(structuredClone(exported.context)))
    const now = this.options.clock?.() ?? new Date()
    if (!review.success || review.data.scope !== 'process-acceptance' || review.data.outcome !== 'approved' ||
      review.data.workspaceId !== exported.context.workspaceId || review.data.processId !== exported.context.processId ||
      !equal(review.data.revision, exported.context.blueprintRevision) || review.data.subjectHash !== exported.context.blueprintRevision.contentHash || Date.parse(review.data.expiresAt) <= now.getTime() ||
      Date.parse(review.data.decidedAt) > now.getTime()) throw new EvidenceError('PROCESS_REVIEW_REQUIRED')
    const evidenceCase = exported.case.record
    return {
      schemaVersion: 1 as const, kind: 'baseline-worksheet' as const, exportedAt: now.toISOString(),
      context: exported.context, caseId, processReview: { id: review.data.id, reviewer: review.data.reviewer, decidedAt: review.data.decidedAt },
      ownerId: evidenceCase.ownerId, window: evidenceCase.window, provenance: evidenceCase.provenance, access: evidenceCase.access,
      rows: evidenceCase.metrics.map(metric => ({
        metricId: metric.id, unit: metric.unit, window: metric.window, ownerId: metric.ownerId, direction: metric.direction,
        baseline: metric.baseline, baselineState: metric.baseline.value === null ? 'not-recorded' as const : 'source-recorded-not-independent-verification' as const,
        target: metric.target ?? null, targetState: metric.target === undefined || metric.target === null ? 'not-recorded' as const : 'proposed' as const,
        evidence: exported.events.flatMap(retained => retained.record.measurements.filter(measurement => measurement.metricId === metric.id)
          .map(measurement => ({ eventId: retained.record.id, kind: retained.record.kind, outcome: retained.record.outcome, value: measurement.value, observedAt: retained.record.observedAt, supportedClaim: retained.supportedClaim }))),
        manualBefore: null, manualAfter: null, sampleSize: null, independentlyVerifiedBy: null,
      })),
      acceptanceProtocol: {
        status: 'NOT_COMPLETED' as const, minimumCases: null, requiredCaseClasses: ['normal', 'exception', 'rejected', 'missing-data'],
        steps: [
          { id: 'review-scope', requirement: 'Confirm the exact process revision, accountable owner, permissions, measurement window, exclusions, and sample size.' },
          { id: 'manual-baseline', requirement: 'Record a manual baseline with attributable active effort, waiting, rework, latency, failures, policy violations, duplicate effects, and cost where available. Leave unavailable values unknown.' },
          { id: 'authorized-cases', requirement: 'Collect repeated separately authorized cases with exact attempt, native artifact/run, policy, test revision, and receipt correlation.' },
          { id: 'independent-check', requirement: 'Independently check recorded outcomes; a model grader, node test, replay, or projection is not sole safety evidence.' },
          { id: 'reconcile', requirement: 'Retain failures, denied access, missing telemetry, duplicates, out-of-order observations, and excluded cases.' },
          { id: 'compare', requirement: 'Compare only compatible units, currency, population, and windows. Keep goals, forecasts, observations, and verified outcomes separate.' },
          { id: 'human-review', requirement: 'Review attribution, confounders, and small-sample limitations before publishing any improvement claim. Capacity is not cash savings.' },
        ],
      },
      executionClaim: 'NOT_INFERRED' as const, businessApproval: 'NOT_GRANTED' as const, publicationStatus: 'NOT_APPROVED' as const,
    }
  }
}

export const workspaceNativeEvidenceSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal('workspace-native-observation'), id, workspaceId: id,
  observationKind: z.enum(['native-node-test', 'captured-erp']), observedAt: time,
  native: nativeCorrelationSchema.nullable(), provenance: evidenceProvenanceSchema, access: evidenceAccessSchema,
  correlation: z.literal('uncorrelated'), supportedClaim: z.literal('workspace-observation-only'),
})
export type WorkspaceNativeEvidence = Readonly<z.infer<typeof workspaceNativeEvidenceSchema>>