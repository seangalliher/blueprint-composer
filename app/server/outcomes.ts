import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { canonicalDecisionJson, type DecisionContext } from '../src/domain/decision-lab.js'
import { addMoney, MONEY_SCALE, money, multiplyMoney } from '../src/domain/economics.js'
import { outcomeImportSchema, outcomePlanSchema, outcomePreviewSchema, SCORECARD_LIMITS, type OutcomePlan, type OutcomePreview } from '../src/domain/outcomes.js'
import { parseBoundedJson } from '../src/domain/process-packs.js'
import { EvidenceError, EvidenceService, SqliteEvidenceRepository, type EvidenceCase, type EvidenceEvent } from './evidence.js'

const hash = (input: unknown) => createHash('sha256').update(canonicalDecisionJson(input)).digest('hex')
const equal = (left: unknown, right: unknown) => canonicalDecisionJson(left) === canonicalDecisionJson(right)

export function previewOutcomeEvidence(planInput: OutcomePlan, content: string, current: DecisionContext, now = new Date(), registeredWorkflows?: { environmentId: string; workflowId: string }[]): OutcomePreview {
  const plan = outcomePlanSchema.parse(planInput)
  if (!equal(plan.context, current)) throw new EvidenceError('STALE_REVISION')
  if (Buffer.byteLength(content, 'utf8') > SCORECARD_LIMITS.bytes) throw new EvidenceError('FIXTURE_LIMIT_OR_INVALID_JSON')
  let parsed: unknown
  try { parsed = parseBoundedJson(content) } catch { throw new EvidenceError('FIXTURE_LIMIT_OR_INVALID_JSON') }
  const input = outcomeImportSchema.parse(parsed)
  if (!equal(input.context, current)) throw new EvidenceError('CORRELATION_MISMATCH')
  if (input.populationId !== plan.populationId) throw new EvidenceError('POPULATION_MISMATCH')
  const database = new DatabaseSync(':memory:')
  try {
    const repository = new SqliteEvidenceRepository(database)
    const service = new EvidenceService({
      repository, clock: () => now, currentContext: () => current,
      authorize: (_operation, context) => equal(context, current),
    })
    const imported = service.ingestFixture(input.fixture)
    const page = service.listProcessCases(current, { limit: SCORECARD_LIMITS.cases })
    if (page.hasMore) throw new EvidenceError('FIXTURE_LIMIT_OR_INVALID_JSON')
    const cases = page.cases
    const rows: { evidenceCase: EvidenceCase; observation?: EvidenceEvent; ambiguous: boolean }[] = []
    let excludedEvents = 0
    let redactedFields = 0
    for (const retained of cases) {
      const record = retained.record
      if (!equal(record.context, plan.context) || record.ownerId !== plan.ownerId || !equal(record.window, plan.window)) throw new EvidenceError('MEASUREMENT_SCOPE_MISMATCH')
      if (record.native && registeredWorkflows && !registeredWorkflows.some(workflow => workflow.environmentId === record.native!.environmentId.toLowerCase() && workflow.workflowId === record.native!.workflowId.toLowerCase())) throw new EvidenceError('NATIVE_CORRELATION_MISMATCH')
      if (record.metrics.length !== plan.metrics.length || record.metrics.some(metric => {
        const expected = plan.metrics.find(candidate => candidate.id === metric.id)
        return !expected || !equal(metric.unit, expected.unit) || metric.direction !== expected.direction || metric.ownerId !== plan.ownerId || !equal(metric.window, plan.window)
      })) throw new EvidenceError('METRIC_DEFINITION_MISMATCH')
      const events = service.exportCase(current, record.id).events.map(entry => entry.record)
      redactedFields += events.reduce((sum, event) => sum + event.redactedFieldCount, 0)
      const eligible = events.filter(event => event.kind === 'observed' && ['captured', 'observed'].includes(event.provenance.kind) && ['captured', 'observed'].includes(record.provenance.kind))
        .sort((left, right) => Date.parse(right.observedAt) - Date.parse(left.observedAt))
      excludedEvents += events.length - eligible.length
      const latest = eligible[0]
      const ambiguous = !!latest && eligible.filter(event => Date.parse(event.observedAt) === Date.parse(latest.observedAt)).length > 1
      rows.push({ evidenceCase: record, observation: ambiguous ? undefined : latest, ambiguous })
    }
    const receiptCases = new Map<string, number>()
    const nativeRunCases = new Map<string, number>()
    const nativeRunKey = (event: EvidenceEvent) => event.native?.runId
      ? JSON.stringify([event.native.artifact.environmentId.toLowerCase(), event.native.artifact.workflowId.toLowerCase(), event.native.runId]) : undefined
    for (const row of rows) {
      const observation = row.observation
      if (!observation) continue
      if (observation.receiptId) receiptCases.set(observation.receiptId, (receiptCases.get(observation.receiptId) ?? 0) + 1)
      const run = nativeRunKey(observation)
      if (run) nativeRunCases.set(run, (nativeRunCases.get(run) ?? 0) + 1)
    }
    const duplicateReceipts = [...receiptCases.values()].filter(count => count > 1).length
    const sharedNativeRuns = [...nativeRunCases.values()].filter(count => count > 1).length
    for (const row of rows) {
      const observation = row.observation
      if (!observation) continue
      const run = nativeRunKey(observation)
      if (observation.receiptId && (receiptCases.get(observation.receiptId) ?? 0) > 1 || run && (nativeRunCases.get(run) ?? 0) > 1) {
        row.observation = undefined
        row.ambiguous = true
      }
    }
    const observations = rows.flatMap(row => row.observation ? [row.observation] : [])
    const metrics = plan.metrics.map(metric => {
      const values = rows.flatMap(row => {
        const entry = row.observation?.measurements.find(measurement => measurement.metricId === metric.id)
        if (entry?.value === null || entry?.value === undefined) return []
        if (entry.value > 1_000_000_000 || metric.unit.dimension === 'money' && entry.value > Number.MAX_SAFE_INTEGER / MONEY_SCALE / SCORECARD_LIMITS.cases) throw new EvidenceError('MEASUREMENT_VALUE_LIMIT')
        return [entry.value]
      })
      const currency = metric.unit.dimension === 'money' ? metric.unit.currency : null
      const importedMean = !values.length ? null : currency
        ? multiplyMoney(addMoney(values.map(value => money(value, currency)), currency), [], [values.length]).micros / MONEY_SCALE
        : values.reduce((sum, value) => sum + value, 0) / values.length
      return {
        id: metric.id, unit: metric.unit, importedMean, measuredCases: values.length, missingCases: rows.length - values.length,
        deltaFromProposedBaseline: importedMean === null || metric.baseline === null ? null : importedMean - metric.baseline,
        targetMetInImportedSample: importedMean === null || metric.target === null || values.length !== rows.length ? null
          : metric.direction === 'decrease' ? importedMean <= metric.target : metric.direction === 'increase' ? importedMean >= metric.target : importedMean === metric.target,
      }
    })
    const succeeded = observations.filter(event => event.outcome === 'succeeded').length
    const failed = observations.filter(event => event.outcome === 'failed').length
    const denied = observations.filter(event => event.outcome === 'denied').length
    const costMetric = plan.metrics.find(metric => metric.purpose === 'total-cost')
    const currency = costMetric?.unit.dimension === 'money' ? costMetric.unit.currency : null
    const costValues = costMetric ? rows.map(row => row.observation?.measurements.find(metric => metric.metricId === costMetric.id)?.value ?? null) : []
    const total = currency && rows.length && costValues.every(value => value !== null) ? addMoney(costValues.map(value => money(value!, currency)), currency) : null
    return outcomePreviewSchema.parse({
      schemaVersion: 1, kind: 'outcome-scorecard-preview', context: current,
      planHash: hash(plan), inputHash: createHash('sha256').update(content).digest('hex'), inspectedAt: now.toISOString(),
      status: 'imported-unverified', persisted: false, actorAuthenticated: false, externalCalls: 0, executionClaim: 'NOT_INFERRED', baselineReview: 'required', realizedRoi: null,
      coverage: {
        cases: rows.length, eligibleCases: observations.length, succeeded, failed, denied, unknown: rows.length - succeeded - failed - denied,
        duplicateCases: imported.duplicateCases, duplicateEvents: imported.duplicateEvents, duplicateReceipts, sharedNativeRuns, excludedEvents,
        ambiguousCases: rows.filter(row => row.ambiguous).length, redactedFields,
      },
      metrics, costs: { currency, total: total ? total.micros / MONEY_SCALE : null, perSuccessfulCase: total && succeeded && succeeded + failed + denied === rows.length ? multiplyMoney(total, [], [succeeded]).micros / MONEY_SCALE : null },
    })
  } finally { database.close() }
}