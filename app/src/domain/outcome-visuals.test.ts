import { describe, expect, it } from 'vitest'
import type { OutcomePlan, OutcomePreview } from './outcomes'
import { buildOutcomeChartData, createSampleOutcomeScorecard, outcomeComparisonSeries } from './outcome-visuals'

const context: OutcomePlan['context'] = { workspaceId: 'local', processId: 'fixture-process', processRevision: { version: 1, contentHash: 'a'.repeat(64) }, blueprintRevision: { blueprintId: 'fixture-blueprint', revisionId: 'fixture-revision', version: 1, contentHash: 'b'.repeat(64) } }
function fixture() {
  const plan: OutcomePlan = {
    schemaVersion: 1, kind: 'outcome-measurement-plan', status: 'draft', context,
    ownerId: 'fixture-owner', populationId: 'fixture-cases', baselineReview: 'required',
    baselineWindow: { start: '2026-08-01T00:00:00Z', end: '2026-09-01T00:00:00Z' }, window: { start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' },
    metrics: [{ id: 'cycle-time', label: 'Cycle time', purpose: 'cycle-time', unit: { dimension: 'duration', unit: 'minutes' }, direction: 'decrease', baseline: 20, baselineSourceId: 'baseline-reference', baselineSampleSize: 5, target: 10 }],
  }
  const preview: OutcomePreview = {
    schemaVersion: 1, kind: 'outcome-scorecard-preview', context, planHash: 'c'.repeat(64), inputHash: 'd'.repeat(64), inspectedAt: '2026-09-13T00:00:00Z',
    status: 'imported-unverified', persisted: false, actorAuthenticated: false, externalCalls: 0, executionClaim: 'NOT_INFERRED', baselineReview: 'required', realizedRoi: null,
    coverage: { cases: 3, eligibleCases: 3, succeeded: 1, failed: 1, denied: 1, unknown: 0, duplicateCases: 0, duplicateEvents: 0, duplicateReceipts: 0, sharedNativeRuns: 0, excludedEvents: 0, ambiguousCases: 0, redactedFields: 0 },
    metrics: [{ id: 'cycle-time', unit: plan.metrics[0].unit, importedMean: 8, measuredCases: 3, missingCases: 0, deltaFromProposedBaseline: -12, targetMetInImportedSample: true }],
    costs: { currency: null, total: null, perSuccessfulCase: null },
  }
  return { plan, preview }
}

describe('outcome chart projection', () => {
  it('keeps unknown values absent and zero values visible without inventing case outcomes', () => {
    const { plan } = fixture()
    plan.metrics[0].baseline = null
    plan.metrics[0].target = 0
    const data = buildOutcomeChartData(plan)
    expect(data).toMatchObject({ provenance: 'plan-only', coverage: null, metrics: [{ baseline: null, target: 0, result: null, measuredCases: null, cases: null, targetMet: null }] })
    expect(outcomeComparisonSeries(data.metrics[0], data.provenance).map(entry => entry.value)).toEqual([null, 0, null])
  })

  it('projects accepted unverified results in their own units without upgrading evidence', () => {
    const { plan, preview } = fixture()
    const before = structuredClone({ plan, preview })
    expect(buildOutcomeChartData(plan, preview)).toMatchObject({ provenance: 'imported-unverified', coverage: { cases: 3, succeeded: 1, failed: 1, denied: 1, unknown: 0 }, metrics: [{ result: 8, targetMet: true }] })
    expect({ plan, preview }).toEqual(before)
  })

  it('does not report a target met from incomplete or absent observations', () => {
    const { plan, preview } = fixture()
    preview.metrics[0].measuredCases = 2
    preview.metrics[0].missingCases = 1
    expect(buildOutcomeChartData(plan, preview).metrics[0].targetMet).toBeNull()
    preview.metrics[0].importedMean = null
    expect(buildOutcomeChartData(plan, preview).metrics[0].result).toBeNull()
  })

  it('preserves fractional per-case means of individually integral count observations', () => {
    const { plan, preview } = fixture()
    plan.metrics[0] = { ...plan.metrics[0], purpose: 'outcome', unit: { dimension: 'count', unit: 'items' }, direction: 'increase', baseline: 1, target: 1 }
    preview.metrics[0] = { ...preview.metrics[0], unit: plan.metrics[0].unit, importedMean: 1.5 }
    const data = buildOutcomeChartData(plan, preview)
    expect(data.metrics[0]).toMatchObject({ result: 1.5, targetMet: true })
    expect(outcomeComparisonSeries(data.metrics[0], data.provenance).map(entry => entry.value)).toEqual([1, 1, 1.5])
  })

  it('rejects different contexts, metric IDs, units and duplicate metrics', () => {
    const { plan, preview } = fixture()
    for (const changed of [
      { ...preview, context: { ...context, processId: 'other' } },
      { ...preview, metrics: [{ ...preview.metrics[0], id: 'other' }] },
      { ...preview, metrics: [{ ...preview.metrics[0], unit: { dimension: 'duration', unit: 'hours' } }] },
      { ...preview, metrics: [...preview.metrics, ...preview.metrics] },
    ]) expect(() => buildOutcomeChartData(plan, changed as OutcomePreview)).toThrow('do not match')
  })

  // The first import of the charts component pulls in the charting library, which takes several seconds to load cold.
  it('contains a mismatched chart preview without throwing away the scorecard', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { OutcomePlanCharts } = await import('../components/OutcomeCharts')
    const { plan, preview } = fixture()
    preview.context = { ...context, processId: 'different-process' }
    const output = renderToStaticMarkup(createElement(OutcomePlanCharts, { plan, preview, revisionLabel: 'Current draft' }))
    expect(output).toContain('role="alert"')
    expect(output).toContain('Charts unavailable')
    expect(output).not.toContain('outcome-chart-kpis')
  }, 30_000)

  it('does not plot negative, nonfinite, or out-of-unit results as zero', () => {
    const { plan, preview } = fixture()
    preview.metrics[0].importedMean = -1
    expect(buildOutcomeChartData(plan, preview).metrics[0].result).toBeNull()
    preview.metrics[0].importedMean = Infinity
    expect(() => buildOutcomeChartData(plan, preview)).toThrow()
    plan.metrics[0] = { ...plan.metrics[0], purpose: 'quality', unit: { dimension: 'ratio', unit: 'percent' }, baseline: 70, target: 90 }
    preview.metrics[0] = { ...preview.metrics[0], unit: plan.metrics[0].unit, importedMean: 101 }
    expect(buildOutcomeChartData(plan, preview).metrics[0].result).toBeNull()
  })
})

describe('isolated sample scorecard', () => {
  it('derives means from ten invented cases, retaining failed and denied time and cost', () => {
    const sample = createSampleOutcomeScorecard()
    expect(sample).toMatchObject({ kind: 'synthetic-outcome-scorecard', status: 'illustrative-only', data: { provenance: 'synthetic', coverage: { cases: 10, succeeded: 8, failed: 1, denied: 1, unknown: 0 } }, totalCost: 35.3, realizedRoi: null, executionClaim: 'NOT_INFERRED' })
    expect(sample.data.metrics.map(metric => metric.result)).toEqual([10.3, 4.8, 3.53, 80])
    expect(sample.data.metrics.map(metric => metric.targetMet)).toEqual([false, true, true, false])
    expect(sample).not.toHaveProperty('context')
    expect(sample).not.toHaveProperty('plan')
    expect(sample.assumptions.join(' ')).toContain('invented')
  })

  it('returns independent synthetic samples without assigning a real process or approval', () => {
    const first = createSampleOutcomeScorecard()
    first.data.metrics[0].baseline = 999
    const second = createSampleOutcomeScorecard()
    expect(second.data.metrics[0].baseline).toBe(24)
    expect(second.businessApproval).toBe('NOT_GRANTED')
    expect(outcomeComparisonSeries(second.data.metrics[0], second.data.provenance).map(entry => entry.label)).toEqual(['Sample baseline', 'Sample target', 'Sample mean'])
  })
})