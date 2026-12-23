import { canonicalDecisionJson, type MeasurementUnit } from './decision-lab'
import { outcomeMetricSchema, outcomePlanSchema, outcomePreviewSchema, type OutcomeMetric, type OutcomePlan, type OutcomePreview } from './outcomes'

export type OutcomeChartMetric = OutcomeMetric & {
  result: number | null
  measuredCases: number | null
  cases: number | null
  targetMet: boolean | null
}
export type OutcomeChartData = {
  provenance: 'plan-only' | 'imported-unverified' | 'synthetic'
  metrics: OutcomeChartMetric[]
  coverage: Pick<OutcomePreview['coverage'], 'cases' | 'succeeded' | 'failed' | 'denied' | 'unknown'> | null
}

export function formatOutcomeValue(value: number | null | undefined, unit: MeasurementUnit): string {
  if (value === null || value === undefined) return 'Unknown'
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
  return unit.dimension === 'money' ? `${formatted} ${unit.currency}` : unit.unit === 'percent' ? `${formatted}%` : `${formatted} ${unit.unit}`
}

function chartValue(value: number | null | undefined, unit: MeasurementUnit): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return null
  return unit.dimension === 'ratio' && value > (unit.unit === 'fraction' ? 1 : 100) ? null : value
}

function chartMetric(metric: OutcomeMetric, result: number | null, measuredCases: number | null, cases: number | null): OutcomeChartMetric {
  const value = chartValue(result, metric.unit)
  const complete = cases !== null && cases > 0 && measuredCases === cases
  return {
    ...metric, result: value, measuredCases, cases,
    targetMet: value === null || metric.target === null || !complete ? null
      : metric.direction === 'decrease' ? value <= metric.target : metric.direction === 'increase' ? value >= metric.target : value === metric.target,
  }
}

export function buildOutcomeChartData(input: OutcomePlan, imported?: OutcomePreview): OutcomeChartData {
  const plan = outcomePlanSchema.parse(input)
  const preview = imported === undefined ? undefined : outcomePreviewSchema.parse(imported)
  if (preview && (canonicalDecisionJson(preview.context) !== canonicalDecisionJson(plan.context)
    || preview.metrics.length !== plan.metrics.length
    || new Set(preview.metrics.map(metric => metric.id)).size !== preview.metrics.length
    || preview.metrics.some(metric => !plan.metrics.some(expected => expected.id === metric.id && canonicalDecisionJson(expected.unit) === canonicalDecisionJson(metric.unit))))) {
    throw new Error('Chart results do not match the measurement plan.')
  }
  return {
    provenance: preview ? 'imported-unverified' : 'plan-only',
    metrics: plan.metrics.map(metric => {
      const result = preview?.metrics.find(entry => entry.id === metric.id)
      return chartMetric(metric, result?.importedMean ?? null, result?.measuredCases ?? null, preview?.coverage.cases ?? null)
    }),
    coverage: preview ? { cases: preview.coverage.cases, succeeded: preview.coverage.succeeded, failed: preview.coverage.failed, denied: preview.coverage.denied, unknown: preview.coverage.unknown } : null,
  }
}

export function outcomeComparisonSeries(metric: OutcomeChartMetric, provenance: OutcomeChartData['provenance']) {
  return [
    { id: 'baseline', label: provenance === 'synthetic' ? 'Sample baseline' : 'Proposed baseline', value: metric.baseline },
    { id: 'target', label: provenance === 'synthetic' ? 'Sample target' : 'Proposed target', value: metric.target },
    { id: 'result', label: provenance === 'synthetic' ? 'Sample mean' : provenance === 'plan-only' ? 'Result not imported' : 'Imported mean', value: metric.result },
  ].map(entry => ({ ...entry, value: chartValue(entry.value, metric.unit) }))
}

export function createSampleOutcomeScorecard() {
  const cases = [
    { id: 'sample-01', outcome: 'succeeded', cycleMinutes: 12, humanMinutes: 6, costCents: 380, qualityPercent: 100 },
    { id: 'sample-02', outcome: 'succeeded', cycleMinutes: 9, humanMinutes: 4, costCents: 320, qualityPercent: 100 },
    { id: 'sample-03', outcome: 'succeeded', cycleMinutes: 10, humanMinutes: 4, costCents: 350, qualityPercent: 100 },
    { id: 'sample-04', outcome: 'succeeded', cycleMinutes: 8, humanMinutes: 3, costCents: 290, qualityPercent: 100 },
    { id: 'sample-05', outcome: 'succeeded', cycleMinutes: 11, humanMinutes: 5, costCents: 380, qualityPercent: 100 },
    { id: 'sample-06', outcome: 'succeeded', cycleMinutes: 14, humanMinutes: 7, costCents: 450, qualityPercent: 100 },
    { id: 'sample-07', outcome: 'succeeded', cycleMinutes: 7, humanMinutes: 2, costCents: 260, qualityPercent: 100 },
    { id: 'sample-08', outcome: 'succeeded', cycleMinutes: 9, humanMinutes: 3, costCents: 310, qualityPercent: 100 },
    { id: 'sample-09', outcome: 'failed', cycleMinutes: 19, humanMinutes: 12, costCents: 680, qualityPercent: 0 },
    { id: 'sample-10', outcome: 'denied', cycleMinutes: 4, humanMinutes: 2, costCents: 110, qualityPercent: 0 },
  ] as const
  const definitions = [
    { id: 'cycle-time', label: 'Cycle time', purpose: 'cycle-time', unit: { dimension: 'duration', unit: 'minutes' }, direction: 'decrease', baseline: 24, target: 10 },
    { id: 'human-effort', label: 'Active human effort', purpose: 'human-effort', unit: { dimension: 'duration', unit: 'minutes' }, direction: 'decrease', baseline: 18, target: 6 },
    { id: 'total-cost', label: 'Total case cost', purpose: 'total-cost', unit: { dimension: 'money', unit: 'currency', currency: 'USD' }, direction: 'decrease', baseline: 12, target: 4 },
    { id: 'quality', label: 'First-pass completion', purpose: 'quality', unit: { dimension: 'ratio', unit: 'percent' }, direction: 'increase', baseline: 70, target: 90 },
  ] as const
  const means = [
    cases.reduce((total, entry) => total + entry.cycleMinutes, 0) / cases.length,
    cases.reduce((total, entry) => total + entry.humanMinutes, 0) / cases.length,
    cases.reduce((total, entry) => total + entry.costCents, 0) / cases.length / 100,
    cases.reduce((total, entry) => total + entry.qualityPercent, 0) / cases.length,
  ]
  const metrics = definitions.map((definition, index) => chartMetric(outcomeMetricSchema.parse({ ...definition, baselineSourceId: 'synthetic-manual-reference', baselineSampleSize: 10 }), means[index], cases.length, cases.length))
  const coverage = { cases: cases.length, succeeded: cases.filter(entry => entry.outcome === 'succeeded').length, failed: cases.filter(entry => entry.outcome === 'failed').length, denied: cases.filter(entry => entry.outcome === 'denied').length, unknown: 0 }
  return {
    schemaVersion: 1, kind: 'synthetic-outcome-scorecard' as const, status: 'illustrative-only' as const,
    title: 'Purchase preparation', population: 'Ten invented requests',
    baselineWindow: { start: '2026-08-01T00:00:00Z', end: '2026-09-01T00:00:00Z' },
    window: { start: '2026-09-01T00:00:00Z', end: '2026-09-11T00:00:00Z' },
    data: { provenance: 'synthetic', metrics, coverage } satisfies OutcomeChartData,
    cases, totalCost: cases.reduce((total, entry) => total + entry.costCents, 0) / 100,
    currency: 'USD', realizedRoi: null, businessApproval: 'NOT_GRANTED', executionClaim: 'NOT_INFERRED',
    assumptions: [
      'All baseline, target and case values are invented, not observations of the USMF pilot or another process.',
      'Means include all ten cases, including the failed and denied cases; their time and cost are not discarded.',
      'First-pass completion is 100 percent for a completed case and zero for a failed or denied case. Denial is not itself a control failure.',
      'Total case cost is illustrative combined automation and human cost, not an ERP order amount or a platform price quote.',
      'No measured improvement, causation, baseline approval, process evidence or realized ROI is established.',
    ],
  }
}