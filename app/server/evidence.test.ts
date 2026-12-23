import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DecisionContext, EvidenceAccess, EvidenceProvenance } from '../src/domain/decision-lab.js'
import { outcomePlanSchema, SCORECARD_LIMITS, type OutcomePlan } from '../src/domain/outcomes.js'
import { previewOutcomeEvidence } from './outcomes.js'
import {
  EvidenceService, SqliteEvidenceRepository, evidenceCaseSchema, workspaceNativeEvidenceSchema,
  type EvidenceCase, type EvidenceEventInput, type EvidenceFixture, type EvidenceServiceOptions,
} from './evidence.js'

const at = '2026-09-11T12:00:00.000Z'
const context: DecisionContext = {
  workspaceId: 'workspace', processId: 'process-quality', processRevision: { version: 1, contentHash: 'a'.repeat(64) },
  blueprintRevision: { blueprintId: 'quality-recovery', revisionId: 'revision-1', version: 1, contentHash: 'b'.repeat(64) },
}
const reference = { id: 'policy-1', version: 1, contentHash: 'c'.repeat(64) }
const window = { start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' }
const provenance: EvidenceProvenance = { kind: 'captured', sourceId: 'fixture', sourceRevision: 'capture-1', contentHash: 'd'.repeat(64), recordedAt: at, ownerId: 'recorder' }
const access: EvidenceAccess = { scopeId: 'evidence', sourceIds: ['fixture', 'independent-read'], requiredRoles: ['reader'] }
const evidenceCase: EvidenceCase = {
  schemaVersion: 1, kind: 'case', id: 'case-1', context, correlationId: 'correlation-1',
  native: { environmentId: 'environment', workflowId: 'workflow', revision: { ...reference, id: 'native-revision' } },
  policy: reference, testRevision: { ...reference, id: 'test-revision' }, ownerId: 'process-owner', createdAt: at, window,
  metrics: [
    { id: 'duration', unit: { dimension: 'duration', unit: 'minutes' }, window, ownerId: 'process-owner', baseline: { value: null, provenance: null }, direction: 'decrease' },
    { id: 'cost', unit: { dimension: 'money', unit: 'currency', currency: 'USD' }, window, ownerId: 'process-owner', baseline: { value: 10, provenance }, direction: 'decrease' },
  ], provenance, access,
}

function event(kind: EvidenceEventInput['kind'], overrides: Partial<EvidenceEventInput> = {}): EvidenceEventInput {
  const common = {
    schemaVersion: 1 as const, id: `event-${kind}`, caseId: evidenceCase.id, context, correlationId: evidenceCase.correlationId,
    kind, outcome: 'not-measured' as const, observedAt: at, ownerId: 'observer',
    native: { artifact: evidenceCase.native!, runId: 'run-1', nodeId: null }, policy: evidenceCase.policy, testRevision: evidenceCase.testRevision,
    measurements: [{ metricId: 'duration', value: 3, unit: evidenceCase.metrics[0].unit, window, ownerId: 'process-owner' }],
    provenance, access, details: {},
  }
  const byKind: Record<EvidenceEventInput['kind'], Partial<EvidenceEventInput>> = {
    goal: { native: null },
    projection: {
      native: null, provenance: { ...provenance, kind: 'synthetic' },
      evaluation: { family: 'quality-recovery-v1', configuration: { ...reference, id: 'configuration' }, scenario: { id: 'scenario', version: 1, inputHash: 'e'.repeat(64) }, evaluator: { id: 'evaluateRecovery', version: '1' }, evaluationId: 'evaluation-1', evaluationInputHash: 'f'.repeat(64) },
    },
    attempt: { outcome: 'pending', observedAt: '2026-09-11T11:00:00.000Z', measurements: [] },
    'node-test': { outcome: 'passed', provenance: { ...provenance, kind: 'native-test' }, native: { artifact: evidenceCase.native!, runId: 'test-run-1', nodeId: 'node-1' } },
    observed: { outcome: 'succeeded', attemptEventId: 'event-attempt', receiptId: 'receipt-observed', provenance: { ...provenance, kind: 'observed' } },
    verified: {
      outcome: 'succeeded', observedAt: '2026-09-11T12:30:00.000Z', ownerId: 'independent-reviewer',
      provenance: { ...provenance, kind: 'observed', sourceId: 'independent-read' }, attemptEventId: 'event-attempt', observationEventId: 'event-observed', receiptId: 'receipt-readback',
      verification: { verifierId: 'independent-reviewer', verifierKind: 'human', method: 'independent-read', verifiedAt: '2026-09-11T12:30:00.000Z', source: { ...reference, id: 'independent-read' } },
    },
  }
  return { ...common, ...byKind[kind], ...overrides }
}

function fixture(events: EvidenceEventInput[] = [], cases: EvidenceCase[] = [structuredClone(evidenceCase)]): EvidenceFixture {
  return { schemaVersion: 1, kind: 'evidence-fixture', cases, events }
}

function review() {
  return {
    id: 'process-review', workspaceId: context.workspaceId, processId: context.processId, kind: 'decision', reviewId: 'review-task',
    revision: context.blueprintRevision, subjectHash: context.blueprintRevision.contentHash, scope: 'process-acceptance',
    reviewer: { id: 'human-reviewer', kind: 'human', authentication: 'isolated-local' }, outcome: 'approved', reason: 'Reviewed fixture protocol',
    decidedAt: '2026-09-10T12:00:00Z', expiresAt: '2026-09-20T12:00:00Z',
  }
}

describe('isolated outcome scorecard preview', () => {
  const plan: OutcomePlan = {
    schemaVersion: 1, kind: 'outcome-measurement-plan', status: 'draft', context,
    ownerId: evidenceCase.ownerId, populationId: 'quality-incidents', baselineReview: 'required',
    baselineWindow: { start: '2026-08-01T00:00:00Z', end: '2026-09-01T00:00:00Z' }, window,
    metrics: [
      { id: 'duration', label: 'Recovery plan cycle time', purpose: 'cycle-time', unit: evidenceCase.metrics[0].unit, direction: 'decrease', baseline: 10, baselineSourceId: 'manual-baseline', baselineSampleSize: 20, target: 5 },
      { id: 'cost', label: 'Total case cost', purpose: 'total-cost', unit: evidenceCase.metrics[1].unit, direction: 'decrease', baseline: 10, baselineSourceId: 'manual-baseline', baselineSampleSize: 20, target: 8 },
    ],
  }
  const now = new Date('2026-10-02T00:00:00Z')
  const content = (input: EvidenceFixture) => JSON.stringify({ schemaVersion: 1, kind: 'scorecard-evidence-import', context, populationId: plan.populationId, fixture: input })
  const measured = (cost: number | null = 4) => event('observed', {
    provenance: { ...provenance, kind: 'captured' },
    measurements: [event('observed').measurements[0], { metricId: 'cost', value: cost, unit: evidenceCase.metrics[1].unit, window, ownerId: plan.ownerId }],
  })

  it('uses the existing case ledger validation in a temporary store and never grants authority', () => {
    const batch = fixture([measured(), event('attempt'), event('goal')])
    const before = structuredClone(batch)
    const result = previewOutcomeEvidence(plan, content(batch), context, now)
    expect(result).toMatchObject({ persisted: false, status: 'imported-unverified', baselineReview: 'required', realizedRoi: null, actorAuthenticated: false, executionClaim: 'NOT_INFERRED' })
    expect(result.coverage).toMatchObject({ cases: 1, eligibleCases: 1, succeeded: 1, excludedEvents: 2 })
    expect(result.metrics[0]).toMatchObject({ importedMean: 3, measuredCases: 1, missingCases: 0, deltaFromProposedBaseline: -7, targetMetInImportedSample: true })
    expect(result.costs).toEqual({ currency: 'USD', total: 4, perSuccessfulCase: 4 })
    expect(batch).toEqual(before)
    expect(previewOutcomeEvidence(plan, content(batch), context, now)).toEqual(result)
  })

  it('deduplicates repeated IDs and counts each case once, including failed-case costs', () => {
    const other = { ...evidenceCase, id: 'case-2', correlationId: 'correlation-2' }
    const failure = { ...measured(2), id: 'second-observation', caseId: other.id, correlationId: other.correlationId, outcome: 'failed' as const, attemptEventId: undefined, receiptId: undefined, native: { ...measured().native!, runId: 'run-2' } }
    const result = previewOutcomeEvidence(plan, content(fixture([measured(), event('attempt'), measured(), failure], [evidenceCase, other, evidenceCase])), context, now)
    expect(result.coverage).toMatchObject({ cases: 2, succeeded: 1, failed: 1, duplicateCases: 1, duplicateEvents: 1 })
    expect(result.costs).toEqual({ currency: 'USD', total: 6, perSuccessfulCase: 6 })
  })

  it('does not turn missing measurements, ambiguous cases or synthetic tests into actuals', () => {
    const missing = previewOutcomeEvidence(plan, content(fixture([event('attempt'), measured(null)])), context, now)
    expect(missing.costs).toEqual({ currency: 'USD', total: null, perSuccessfulCase: null })
    expect(missing.metrics[1]).toMatchObject({ importedMean: null, targetMetInImportedSample: null, missingCases: 1 })
    const tied = previewOutcomeEvidence(plan, content(fixture([event('attempt'), measured(), { ...measured(), id: 'ambiguous-observation' }])), context, now)
    expect(tied.coverage).toMatchObject({ ambiguousCases: 1, eligibleCases: 0, unknown: 1 })
    expect(tied.metrics[0].importedMean).toBeNull()
    const synthetic = previewOutcomeEvidence(plan, content(fixture([event('goal'), event('projection'), event('node-test')])), context, now)
    expect(synthetic.coverage).toMatchObject({ eligibleCases: 0, excludedEvents: 3, unknown: 1 })
    expect(synthetic.costs.perSuccessfulCase).toBeNull()
  })

  it('requires the exact context, population, metric definitions and observation window', () => {
    const batch = content(fixture([event('attempt'), measured()]))
    expect(() => previewOutcomeEvidence({ ...plan, context: { ...context, processRevision: { ...context.processRevision, version: 2 } } }, batch, context, now)).toThrow('STALE_REVISION')
    expect(() => previewOutcomeEvidence(plan, batch.replace('quality-incidents', 'other-population'), context, now)).toThrow('POPULATION_MISMATCH')
    expect(() => previewOutcomeEvidence({ ...plan, ownerId: 'another-owner' }, batch, context, now)).toThrow('MEASUREMENT_SCOPE_MISMATCH')
    expect(() => previewOutcomeEvidence({ ...plan, metrics: [{ ...plan.metrics[0], unit: { dimension: 'duration', unit: 'hours' } }, plan.metrics[1]] }, batch, context, now)).toThrow('METRIC_DEFINITION_MISMATCH')
    expect(() => previewOutcomeEvidence({ ...plan, window: { ...window, end: '2026-11-01T00:00:00Z' } }, batch, context, now)).toThrow('MEASUREMENT_SCOPE_MISMATCH')
  })

  it.each(['receipt', 'native-run'] as const)('does not count shared %s identifiers as independent cases', collision => {
    const other = { ...evidenceCase, id: 'case-2', correlationId: 'correlation-2' }
    const native = { ...measured().native!, runId: collision === 'native-run' ? 'run-1' : 'run-2' }
    const secondAttempt = event('attempt', { id: 'second-attempt', caseId: other.id, correlationId: other.correlationId, native })
    const secondObservation = { ...measured(), id: 'second-observation', caseId: other.id, correlationId: other.correlationId, native,
      attemptEventId: secondAttempt.id, receiptId: collision === 'receipt' ? 'receipt-observed' : 'second-receipt' }
    const result = previewOutcomeEvidence(plan, content(fixture([event('attempt'), measured(), secondAttempt, secondObservation], [evidenceCase, other])), context, now)
    expect(result.coverage).toMatchObject({ cases: 2, eligibleCases: 0, succeeded: 0, ambiguousCases: 2,
      duplicateReceipts: collision === 'receipt' ? 1 : 0, sharedNativeRuns: collision === 'native-run' ? 1 : 0 })
    expect(result.costs).toEqual({ currency: 'USD', total: null, perSuccessfulCase: null })
    expect(result.metrics[0].importedMean).toBeNull()
  })

  it('rejects unsupported success, independent-verification assertions and over-limit input', () => {
    expect(() => previewOutcomeEvidence(plan, content(fixture([measured()])), context, now)).toThrow('MISSING_CORRELATION')
    expect(() => previewOutcomeEvidence(plan, content(fixture([event('attempt'), event('observed'), event('verified')])), context, now)).toThrow('INDEPENDENT_VERIFICATION_REQUIRED')
    expect(() => previewOutcomeEvidence(plan, ' '.repeat(SCORECARD_LIMITS.bytes + 1), context, now)).toThrow('FIXTURE_LIMIT_OR_INVALID_JSON')
    expect(() => previewOutcomeEvidence(plan, content(fixture(Array.from({ length: 201 }, (_, index) => event('goal', { id: `goal-${index}` })))), context, now)).toThrow()
  })

  it('requires source references, nonoverlapping periods, compatible currencies and valid target units', () => {
    expect(outcomePlanSchema.safeParse({ ...plan, metrics: [{ ...plan.metrics[0], baselineSourceId: null }] }).success).toBe(false)
    expect(outcomePlanSchema.safeParse({ ...plan, baselineWindow: window }).success).toBe(false)
    expect(outcomePlanSchema.safeParse({ ...plan, metrics: [{ ...plan.metrics[0], purpose: 'quality', unit: { dimension: 'ratio', unit: 'percent' }, target: 101 }] }).success).toBe(false)
    expect(outcomePlanSchema.safeParse({ ...plan, metrics: [plan.metrics[1], { ...plan.metrics[1], id: 'another-cost', purpose: 'outcome', unit: { dimension: 'money', unit: 'currency', currency: 'EUR' } }] }).success).toBe(false)
  })
})

describe('injected append-only case evidence', () => {
  let database: DatabaseSync
  let repository: SqliteEvidenceRepository
  let options: EvidenceServiceOptions
  let service: EvidenceService

  beforeEach(() => {
    database = new DatabaseSync(':memory:')
    database.exec("CREATE TABLE main_owned (value TEXT); INSERT INTO main_owned VALUES ('untouched')")
    repository = new SqliteEvidenceRepository(database)
    options = { repository, authorize: () => true, currentContext: requested => ({ ...context, processId: requested.processId, variantId: requested.variantId }), verifyIndependent: () => true, processReview: review, clock: () => new Date('2026-09-11T13:00:00Z') }
    service = new EvidenceService(options)
  })
  afterEach(() => database.close())

  it('retains optional targets as proposed values without changing baseline evidence or approval', () => {
    const planned = structuredClone(evidenceCase)
    planned.metrics[0].target = 5
    planned.metrics[1].target = 0
    service.ingestFixture(fixture([], [planned]))
    const worksheet = service.exportBaselineWorksheet(context, planned.id)
    expect(worksheet.rows[0]).toMatchObject({ target: 5, targetState: 'proposed', baseline: { value: null, provenance: null } })
    expect(worksheet.rows[1]).toMatchObject({ target: 0, targetState: 'proposed', baseline: evidenceCase.metrics[1].baseline })
    expect(worksheet).toMatchObject({ businessApproval: 'NOT_GRANTED', publicationStatus: 'NOT_APPROVED' })
    expect(evidenceCaseSchema.parse(evidenceCase).metrics[0]).not.toHaveProperty('target')
  })

  it('enforces target units and rejects invalid ratio or fractional count goals', () => {
    for (const metric of [
      { ...evidenceCase.metrics[0], unit: { dimension: 'ratio' as const, unit: 'percent' as const }, target: 101 },
      { ...evidenceCase.metrics[0], unit: { dimension: 'count' as const, unit: 'cases' as const }, target: 1.5 },
    ]) expect(() => service.ingestFixture(fixture([], [{ ...evidenceCase, metrics: [metric] }]))).toThrow('INVALID_TARGET_VALUE')
    expect(service.listProcessCases(context).cases).toEqual([])
  })

  it('uses only its injected connection/tables and participates in caller transactions without committing them', () => {
    database.exec('BEGIN')
    service.ingestFixture(fixture([event('goal')]))
    expect(service.listProcessCases(context).cases).toHaveLength(1)
    database.exec('ROLLBACK')
    expect(service.listProcessCases(context)).toMatchObject({ status: 'empty', executionClaim: 'NOT_INFERRED' })
    expect(database.prepare('SELECT value FROM main_owned').get()?.value).toBe('untouched')
    service.ingestFixture(fixture([event('goal')]))
    const reopened = new EvidenceService({ ...options, repository: new SqliteEvidenceRepository(database) })
    expect(reopened.listCaseEvents(context, evidenceCase.id).events).toHaveLength(1)
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(row => row.name)
    expect(tables).toEqual(['evidence_cases', 'evidence_events', 'main_owned'])
  })

  it('keeps all six observation kinds distinct without deriving business success from their count', () => {
    const events = [event('verified'), event('projection'), event('node-test'), event('observed'), event('goal'), event('attempt')]
    expect(service.ingestFixture(fixture(events))).toMatchObject({ insertedCases: 1, insertedEvents: 6, executionClaim: 'NOT_INFERRED' })
    const result = service.listCaseEvents(context, evidenceCase.id)
    expect(result.events.map(retained => retained.record.kind).sort()).toEqual(['attempt', 'goal', 'node-test', 'observed', 'projection', 'verified'])
    expect(result.events.find(retained => retained.record.kind === 'node-test')?.supportedClaim).toContain('not whole-workflow execution')
    expect(result.events.find(retained => retained.record.kind === 'projection')?.supportedClaim).toContain('not a business outcome')
    expect(result.events.find(retained => retained.record.kind === 'verified')?.supportedClaim).toContain('at the recorded time')
    expect(result.executionClaim).toBe('NOT_INFERRED')
  })

  it('deduplicates canonical replay without replacing observation or ingestion timestamps', () => {
    const original = fixture([event('goal')])
    const first = service.ingestFixture(original)
    const retained = service.listCaseEvents(context, evidenceCase.id).events[0]
    const later = new EvidenceService({ ...options, clock: () => new Date('2026-09-12T13:00:00Z') })
    expect(later.ingestFixture(original)).toMatchObject({ insertedCases: 0, insertedEvents: 0, duplicateCases: 1, duplicateEvents: 1 })
    expect(later.listCaseEvents(context, evidenceCase.id).events[0]).toEqual(retained)
    expect(first.insertedEvents).toBe(1)
    expect(service.ingestFixture(fixture([event('attempt'), event('attempt')], []))).toMatchObject({ insertedEvents: 1, duplicateEvents: 1 })
  })

  it('rejects conflicting IDs and rolls back the entire fixture, including conflicts within one batch', () => {
    service.ingestFixture(fixture([event('goal')]))
    expect(() => service.ingestFixture(fixture([event('attempt'), event('goal', { ownerId: 'different' })], []))).toThrow('EVENT_ID_CONFLICT')
    expect(service.listCaseEvents(context, evidenceCase.id).events).toHaveLength(1)
    expect(() => service.ingestFixture(fixture([], [{ ...evidenceCase, ownerId: 'different' }]))).toThrow('CASE_ID_CONFLICT')
    expect(() => service.ingestFixture(fixture([event('attempt'), event('attempt', { outcome: 'denied' })], []))).toThrow('EVENT_ID_CONFLICT')
    expect(() => service.ingestFixture(fixture([], [{ ...evidenceCase, id: 'case-2' }]))).toThrow('CORRELATION_MISMATCH')
  })

  it('retains late-arriving events and sorts timestamps by instant, not arrival order or offset text', () => {
    service.ingestFixture(fixture([event('goal', { id: 'later', observedAt: '2026-09-11T14:00:00+02:00' })]))
    service.ingestFixture(fixture([event('goal', { id: 'earlier', observedAt: '2026-09-11T11:30:00Z' })], []))
    const result = service.listCaseEvents(context, evidenceCase.id)
    expect(result.events.map(retained => retained.record.id)).toEqual(['earlier', 'later'])
    expect(result.events[1].record.observedAt).toBe('2026-09-11T14:00:00+02:00')
  })

  it('detects corrupted retained content or timestamps independently of the raw-input replay hash', () => {
    service.ingestFixture(fixture([event('goal')]))
    const row = database.prepare('SELECT record FROM evidence_events').get()!
    const original = row.record as string
    const modified = JSON.parse(original)
    modified.record.measurements[0].value = 0
    database.prepare('UPDATE evidence_events SET record = ?').run(JSON.stringify(modified))
    expect(() => service.listCaseEvents(context, evidenceCase.id)).toThrow('RECORD_HASH_MISMATCH')
    const changedTime = JSON.parse(original)
    changedTime.ingestedAt = '2026-09-12T13:00:00Z'
    database.prepare('UPDATE evidence_events SET record = ?').run(JSON.stringify(changedTime))
    expect(() => service.exportCase(context, evidenceCase.id)).toThrow('RECORD_HASH_MISMATCH')
  })

  it('redacts free text, secrets, raw payloads, nested fields and reasoning while retaining bounded numeric diagnostics', () => {
    const details = {
      httpStatus: 200, latencyMs: 12, retryCount: 0, summary: 'Bearer private-token',
      token: 'private-token', authorization: 'private-header', rawPayload: { email: 'person@example.com' },
      chainOfThought: 'private reasoning', nested: { cookie: 'private-cookie' }, latencySeconds: 'unsafe',
    }
    service.ingestFixture(fixture([event('goal', { details })]))
    const exported = service.exportCase(context, evidenceCase.id)
    expect(exported.events[0].record.details).toEqual({ httpStatus: 200, latencyMs: 12, retryCount: 0 })
    expect(exported.events[0].record.redactedFieldCount).toBe(7)
    expect(JSON.stringify(exported)).not.toMatch(/private-token|private-header|person@example|private reasoning|private-cookie/)
    expect(database.prepare('SELECT record FROM evidence_events').get()?.record).not.toContain('private-token')
    expect(() => service.ingestFixture(fixture([event('goal', { details: { ...details, token: 'different-secret' } })], []))).toThrow('EVENT_ID_CONFLICT')
  })

  it('enforces fixture, field, event-count and page bounds before writing anything', () => {
    expect(() => service.ingestFixture(fixture(Array.from({ length: 201 }, (_, index) => event('goal', { id: `goal-${index}` }))))).toThrow()
    expect(() => service.ingestFixture(fixture([event('goal', { details: { payload: 'x'.repeat(16_385) } })]))).toThrow('DETAIL_LIMIT')
    expect(() => service.ingestFixture(fixture([event('goal', { details: Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`key-${index}`, index])) })]))).toThrow('DETAIL_LIMIT')
    expect(() => service.ingestFixture(fixture([event('goal', { details: { payload: 'x'.repeat(512_001) } })]))).toThrow('FIXTURE_LIMIT_OR_INVALID_JSON')
    expect(() => service.listProcessCases(context, { limit: 101 })).toThrow()
    expect(() => service.listProcessCases(context, { offset: -1 })).toThrow()
    expect(service.listProcessCases(context).cases).toEqual([])
  })

  it.each(['goal', 'projection', 'attempt', 'node-test'] as const)('rejects false execution success from a %s', kind => {
    expect(() => service.ingestFixture(fixture([event(kind, { outcome: 'succeeded' })]))).toThrow('FALSE_SUCCESS_CLAIM')
    expect(service.listProcessCases(context).status).toBe('empty')
    expect(() => service.ingestFixture(fixture([{ ...event(kind), executed: true } as EvidenceEventInput]))).toThrow()
  })

  it('requires receipts, supporting attempts, actual measured data, and an independent trusted verifier', () => {
    expect(() => service.ingestFixture(fixture([event('observed', { receiptId: undefined })]))).toThrow('UNSUPPORTED_SUCCESS')
    expect(() => service.ingestFixture(fixture([event('observed', { measurements: [] })]))).toThrow('UNSUPPORTED_SUCCESS')
    expect(() => service.ingestFixture(fixture([event('observed')]))).toThrow('MISSING_CORRELATION')
    expect(() => service.ingestFixture(fixture([event('observed', { provenance: { ...provenance, kind: 'synthetic' } })]))).toThrow('UNSUPPORTED_OBSERVATION')
    const unverified = new EvidenceService({ ...options, verifyIndependent: undefined })
    expect(() => unverified.ingestFixture(fixture([event('verified'), event('observed'), event('attempt')]))).toThrow('INDEPENDENT_VERIFICATION_REQUIRED')
    expect(service.listProcessCases(context).status).toBe('empty')
    expect(() => service.ingestFixture(fixture([event('attempt', { outcome: 'denied' }), event('observed')]))).toThrow('UNSUPPORTED_SUCCESS')
    expect(() => service.ingestFixture(fixture([event('attempt', { outcome: 'failed' }), event('observed')]))).toThrow('UNSUPPORTED_SUCCESS')
  })

  it('does not promote recorded replay, native tests, or self-verification to independently verified outcomes', () => {
    const replay = event('observed', { provenance: { ...provenance, kind: 'recorded-replay' } })
    service.ingestFixture(fixture([event('attempt'), replay]))
    expect(service.listCaseEvents(context, evidenceCase.id).events.find(retained => retained.record.kind === 'observed')?.supportedClaim).toBe('Recorded replay; not a new execution')
    expect(() => service.ingestFixture(fixture([event('verified')], []))).toThrow('VERIFICATION_MISMATCH')
    const another = event('verified', { provenance: { ...provenance, kind: 'recorded-replay' } })
    expect(() => service.ingestFixture(fixture([another], []))).toThrow('UNSUPPORTED_VERIFICATION')
    const self = event('verified')
    self.ownerId = 'observer'; self.verification!.verifierId = 'observer'
    expect(() => service.ingestFixture(fixture([self], []))).toThrow('VERIFICATION_MISMATCH')
  })

  it('cannot turn a replayed, isolated, or synthetic attempt into an observed operational result', () => {
    for (const kind of ['recorded-replay', 'synthetic', 'simulated', 'isolated-test'] as const) {
      expect(() => service.ingestFixture(fixture([event('attempt', { provenance: { ...provenance, kind } }), event('observed')]))).toThrow('EVIDENCE_CLASS_MISMATCH')
    }
    expect(service.listProcessCases(context).status).toBe('empty')
  })

  it('rejects process, revision, case, policy, test and native artifact/run correlation mismatches', () => {
    const badEvents: EvidenceEventInput[] = [
      event('goal', { caseId: 'missing' }), event('goal', { correlationId: 'other-correlation' }),
      event('goal', { context: { ...context, processId: 'invoice' } }),
      event('goal', { context: { ...context, blueprintRevision: { ...context.blueprintRevision, contentHash: 'e'.repeat(64) } } }),
      event('goal', { policy: { ...reference, version: 2 } }), event('goal', { testRevision: { ...reference, id: 'other-test' } }),
      event('attempt', { native: { artifact: { ...evidenceCase.native!, workflowId: 'other-workflow' }, runId: 'run-1', nodeId: null } }),
      event('attempt', { native: null }),
    ]
    for (const badEvent of badEvents) expect(() => service.ingestFixture(fixture([badEvent]))).toThrow()
    expect(() => service.ingestFixture(fixture([event('attempt'), event('observed', { native: { artifact: evidenceCase.native!, runId: 'other-run', nodeId: null } })]))).toThrow('CORRELATION_MISMATCH')
    expect(() => service.ingestFixture(fixture([event('attempt', { observedAt: '2026-09-11T12:01:00Z' }), event('observed')]))).toThrow('CAUSAL_TIME_MISMATCH')
    expect(service.listProcessCases(context).cases).toEqual([])
  })

  it('rejects future observations and measurements outside the declared window', () => {
    expect(() => service.ingestFixture(fixture([event('observed', { outcome: 'unknown', attemptEventId: undefined, observedAt: '2026-09-12T12:00:00Z' })]))).toThrow('FUTURE_OBSERVATION')
    const historical = event('observed', { outcome: 'unknown', attemptEventId: undefined, observedAt: '2026-08-01T12:00:00Z' })
    expect(() => service.ingestFixture(fixture([historical]))).toThrow('MEASUREMENT_SCOPE_MISMATCH')
  })

  it('rejects mixed metric units/currencies, mismatched windows/owners, and invented metric IDs', () => {
    const cost = { metricId: 'cost', value: 5, unit: evidenceCase.metrics[1].unit, window, ownerId: 'process-owner' }
    const duration = event('goal').measurements[0]
    for (const measurement of [
      { ...cost, unit: { dimension: 'money' as const, unit: 'currency' as const, currency: 'EUR' } },
      { ...duration, unit: { dimension: 'duration' as const, unit: 'seconds' as const } },
      { ...duration, window: { ...window, end: '2026-09-30T00:00:00Z' } },
      { ...duration, ownerId: 'unrelated-owner' }, { ...duration, metricId: 'unknown' },
    ]) expect(() => service.ingestFixture(fixture([event('goal', { measurements: [measurement] })]))).toThrow()
    const mixed = { ...evidenceCase, metrics: [...evidenceCase.metrics, { ...evidenceCase.metrics[1], id: 'other-cost', unit: { dimension: 'money' as const, unit: 'currency' as const, currency: 'EUR' } }] }
    expect(evidenceCaseSchema.safeParse(mixed).success).toBe(false)
    expect(() => service.ingestFixture(fixture([], [mixed]))).toThrow('MIXED_CURRENCIES')
    expect(() => service.ingestFixture(fixture([event('goal', { measurements: [duration, duration] })]))).toThrow('DUPLICATE_METRIC')
  })

  it('preserves failed, denied, unknown and missing-data observations without a successful default', () => {
    service.ingestFixture(fixture([
      event('attempt', { outcome: 'failed' }),
      ...(['failed', 'denied', 'unknown', 'missing-data'] as const).map(outcome => event('observed', { id: `observed-${outcome}`, outcome, attemptEventId: undefined, receiptId: undefined, measurements: [{ ...event('goal').measurements[0], value: null }] })),
    ]))
    const listed = service.listCaseEvents(context, evidenceCase.id)
    expect(listed.events.filter(retained => retained.record.kind === 'observed').map(retained => retained.record.outcome).sort()).toEqual(['denied', 'failed', 'missing-data', 'unknown'])
    expect(listed.events.every(retained => retained.record.outcome !== 'succeeded')).toBe(true)
    const emptyCase = { ...evidenceCase, id: 'empty-case', correlationId: 'empty-correlation' }
    service.ingestFixture(fixture([], [emptyCase]))
    expect(service.listCaseEvents(context, emptyCase.id)).toMatchObject({ status: 'empty', events: [], executionClaim: 'NOT_INFERRED' })
  })

  it('isolates process/variant reads, retains dated stale records, and does not return denied reads as empty', () => {
    service.ingestFixture(fixture([event('goal')]))
    expect(service.listProcessCases({ ...context, processId: 'invoice' }).cases).toEqual([])
    expect(service.listProcessCases({ ...context, variantId: 'redesign' }).cases).toEqual([])
    expect(() => service.listCaseEvents({ ...context, processId: 'invoice' }, evidenceCase.id)).toThrow('CORRELATION_MISMATCH')
    const next = { ...context, blueprintRevision: { ...context.blueprintRevision, version: 2, revisionId: 'revision-2' } }
    const changed = new EvidenceService({ ...options, currentContext: () => next })
    expect(changed.listCaseEvents(next, evidenceCase.id)).toMatchObject({ state: 'stale-revision' })
    expect(changed.listProcessCases(next).cases[0].state).toBe('stale-revision')
    expect(() => changed.listCaseEvents(context, evidenceCase.id)).toThrow('STALE_REVISION')
    expect(() => changed.exportBaselineWorksheet(next, evidenceCase.id)).toThrow('STALE_REVISION')
    const denied = new EvidenceService({ ...options, authorize: () => false })
    expect(() => denied.listProcessCases(context)).toThrow('ACCESS_DENIED')
    expect(() => denied.exportCase(context, evidenceCase.id)).toThrow('ACCESS_DENIED')
    expect(() => denied.ingestFixture(fixture([event('attempt')], []))).toThrow('ACCESS_DENIED')
    const sourceDenied = new EvidenceService({ ...options, authorize: (_operation, _context, requirement) => requirement === null })
    expect(() => sourceDenied.listCaseEvents(context, evidenceCase.id)).toThrow('ACCESS_DENIED')
    const missing = new EvidenceService({ ...options, currentContext: () => undefined })
    expect(() => missing.listProcessCases(context)).toThrow('MISSING_PROCESS')
  })

  it('bounds pages/exports and never silently labels a truncated export complete', () => {
    service.ingestFixture(fixture(Array.from({ length: 200 }, (_, index) => event('goal', { id: `goal-${index}` }))))
    const first = service.listCaseEvents(context, evidenceCase.id, { limit: 10 })
    expect(first.hasMore).toBe(true)
    expect(first.events).toHaveLength(10)
    expect(service.listCaseEvents(context, evidenceCase.id, { limit: 10, offset: 10 }).events[0].record.id).not.toBe(first.events[0].record.id)
    expect(service.exportCase(context, evidenceCase.id).coverage).toEqual({ complete: true, events: 200 })
    service.ingestFixture(fixture([event('goal', { id: 'extra' })], []))
    expect(() => service.exportCase(context, evidenceCase.id)).toThrow('EXPORT_LIMIT')
  })

  it('exports a review-pinned baseline worksheet/protocol with unknown values and separate evidence kinds', () => {
    service.ingestFixture(fixture([event('goal'), event('projection'), event('attempt'), event('observed'), event('verified')]))
    const worksheet = service.exportBaselineWorksheet(context, evidenceCase.id)
    expect(worksheet).toMatchObject({ context, processReview: { id: 'process-review' }, publicationStatus: 'NOT_APPROVED', businessApproval: 'NOT_GRANTED' })
    expect(worksheet.rows[0]).toMatchObject({ baseline: { value: null, provenance: null }, baselineState: 'not-recorded', manualBefore: null, manualAfter: null, sampleSize: null, independentlyVerifiedBy: null })
    expect(worksheet.rows[0].evidence.map(record => record.kind).sort()).toEqual(['goal', 'observed', 'projection', 'verified'])
    expect(worksheet.acceptanceProtocol.requiredCaseClasses).toEqual(['normal', 'exception', 'rejected', 'missing-data'])
    expect(worksheet.acceptanceProtocol.status).toBe('NOT_COMPLETED')
    for (const invalidReview of [undefined, { ...review(), scope: 'business-action' }, { ...review(), outcome: 'rejected' }, { ...review(), expiresAt: '2026-09-01T12:00:00Z' }, { ...review(), revision: { ...context.blueprintRevision, version: 2 } }, { ...review(), subjectHash: 'f'.repeat(64) }]) {
      const unavailable = new EvidenceService({ ...options, processReview: () => invalidReview })
      expect(() => unavailable.exportBaselineWorksheet(context, evidenceCase.id)).toThrow('PROCESS_REVIEW_REQUIRED')
    }
  })

  it('keeps uncorrelated workspace native evidence a separate read-only type with no case promotion', () => {
    const workspace = {
      schemaVersion: 1, kind: 'workspace-native-observation', id: 'workspace-test', workspaceId: context.workspaceId,
      observationKind: 'native-node-test', observedAt: at, native: event('node-test').native, provenance, access,
      correlation: 'uncorrelated', supportedClaim: 'workspace-observation-only',
    }
    expect(workspaceNativeEvidenceSchema.safeParse(workspace).success).toBe(true)
    expect(workspaceNativeEvidenceSchema.safeParse({ ...workspace, processId: context.processId, caseId: evidenceCase.id }).success).toBe(false)
    expect(() => service.ingestFixture({ ...fixture(), events: [workspace] })).toThrow()
    expect(service.listProcessCases(context).cases).toEqual([])
  })
})