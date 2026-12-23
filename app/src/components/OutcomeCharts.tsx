import { useId, useState } from 'react'
import { BarChart3, Clock3, Download, FlaskConical, Target } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { buildOutcomeChartData, createSampleOutcomeScorecard, formatOutcomeValue, outcomeComparisonSeries, type OutcomeChartData } from '../domain/outcome-visuals'
import type { OutcomePlan, OutcomePreview } from '../domain/outcomes'
import { Badge, Modal } from '../ui/Controls'
import { downloadText } from '../ui/workbench'
import './OutcomeScorecard.css'

const seriesColors: Record<string, string> = { baseline: 'var(--pbc-border-strong)', target: 'var(--pbc-link)', result: 'var(--pbc-accent)' }
const outcomeColors = { succeeded: 'var(--pbc-success)', failed: 'var(--pbc-danger)', denied: 'var(--pbc-warning)', unknown: 'var(--pbc-border-strong)' }
const tooltipStyle = { backgroundColor: 'var(--pbc-surface)', border: '1px solid var(--pbc-border)', color: 'var(--pbc-text)', borderRadius: 4, fontSize: 12, maxWidth: 260 }
const compactNumber = (value: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

export default function OutcomeCharts({ data }: { data: OutcomeChartData }) {
  const [selectedId, setSelectedId] = useState(data.metrics[0]?.id)
  const metric = data.metrics.find(entry => entry.id === selectedId) ?? data.metrics[0]
  const fieldId = useId()
  if (!metric) return null
  const synthetic = data.provenance === 'synthetic'
  const resultLabel = synthetic ? 'Sample mean' : data.provenance === 'plan-only' ? 'No results imported' : 'Imported mean'
  const provenanceLabel = synthetic ? 'Synthetic example' : data.provenance === 'plan-only' ? 'Proposed plan' : 'Unverified import'
  const series = outcomeComparisonSeries(metric, data.provenance)
  const bars = series.filter(entry => entry.value !== null).map(entry => ({ ...entry, fill: seriesColors[entry.id] }))
  const outcomes = data.coverage ? (['succeeded', 'failed', 'denied', 'unknown'] as const).map(outcome => ({ id: outcome, name: `${outcome[0].toUpperCase()}${outcome.slice(1)}`, value: data.coverage![outcome], fill: outcomeColors[outcome] })) : []
  const maxValue = Math.max(1, ...bars.map(entry => entry.value!))
  const upperBound = metric.unit.dimension === 'ratio' ? metric.unit.unit === 'percent' ? 100 : 1 : maxValue
  const unitLabel = metric.unit.dimension === 'money' ? metric.unit.currency : metric.unit.unit

  return <section className="outcome-visuals" aria-label={`${provenanceLabel} charts`}>
    <div className="outcome-section-heading"><h3><BarChart3 size={17} />Outcome overview</h3><Badge tone={synthetic || data.provenance === 'imported-unverified' ? 'warning' : 'neutral'}>{provenanceLabel}</Badge></div>
    <dl className="outcome-chart-kpis">{data.metrics.map(entry => <div key={entry.id}><dt>{entry.label}</dt><dd><span className="outcome-kpi-value">{formatOutcomeValue(entry.result, entry.unit)}</span><small>{resultLabel}{entry.cases !== null && ` / ${entry.measuredCases} of ${entry.cases} cases`}</small></dd></div>)}</dl>
    <div className="outcome-chart-grid">
      <figure className="outcome-comparison" aria-label={`${metric.label} ${data.provenance === 'plan-only' ? 'proposed baseline and target' : `baseline target and ${synthetic ? 'sample' : 'imported'}`} comparison`}>
        <div className="outcome-chart-toolbar"><div className="field"><label htmlFor={fieldId}>Compare metric</label><select id={fieldId} value={metric.id} onChange={event => setSelectedId(event.target.value)}>{data.metrics.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select></div><span>{metric.direction === 'decrease' ? 'Lower is better' : metric.direction === 'increase' ? 'Higher is better' : 'Maintain target'}</span></div>
        <p className="outcome-chart-unit">{unitLabel} per case</p>
        <div className="outcome-chart-frame" data-chart="metric-comparison">
          {bars.length ? <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart title={`${provenanceLabel} · ${metric.label} comparison (${unitLabel} per case)`} data={bars} layout="vertical" margin={{ top: 8, right: 12, bottom: 4, left: 0 }} accessibilityLayer>
              <CartesianGrid horizontal={false} stroke="var(--pbc-border)" strokeDasharray="3 3" />
              <XAxis type="number" domain={[0, upperBound]} tickFormatter={value => `${compactNumber(value)}${metric.unit.unit === 'percent' ? '%' : ''}`} tick={{ fill: 'var(--pbc-text-soft)', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="label" width={116} tick={{ fill: 'var(--pbc-text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: 'var(--pbc-surface-soft)' }} contentStyle={tooltipStyle} labelStyle={{ color: 'var(--pbc-text)' }} formatter={value => [formatOutcomeValue(typeof value === 'number' ? value : null, metric.unit), metric.label]} />
              <Bar dataKey="value" barSize={28} radius={[0, 4, 4, 0]} isAnimationActive={false}>{bars.map(entry => <Cell key={entry.id} fill={entry.fill} />)}</Bar>
            </BarChart>
          </ResponsiveContainer> : <p className="outcome-chart-empty" role="status">No baseline, target or result recorded.</p>}
        </div>
        <dl className="outcome-chart-legend">{series.map(entry => <div key={entry.id}><dt><span style={{ background: seriesColors[entry.id] }} aria-hidden="true" />{entry.label}</dt><dd>{formatOutcomeValue(entry.value, metric.unit)}</dd></div>)}</dl>
        <figcaption>{metric.targetMet === null ? 'Target comparison unavailable' : metric.targetMet ? 'Within target in this sample' : 'Outside target in this sample'}{metric.cases !== null && ` / coverage ${metric.measuredCases} of ${metric.cases}`}</figcaption>
      </figure>
      <figure className="outcome-distribution" aria-label={`${synthetic ? 'Synthetic' : data.provenance === 'plan-only' ? 'Unavailable' : 'Imported'} case outcomes`}>
        <h4>Case outcomes</h4>
        <div className="outcome-chart-frame outcome-donut" data-chart="case-outcomes">
          {data.coverage && data.coverage.cases > 0 ? <>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart title={`${provenanceLabel} · Case outcomes (${data.coverage.cases} cases)`} accessibilityLayer><Pie rootTabIndex={-1} data={outcomes.filter(entry => entry.value > 0)} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={2} stroke="var(--pbc-surface)" strokeWidth={2} isAnimationActive={false}>{outcomes.filter(entry => entry.value > 0).map(entry => <Cell key={entry.id} fill={entry.fill} />)}</Pie><Tooltip contentStyle={tooltipStyle} formatter={value => [`${value} ${value === 1 ? 'case' : 'cases'}`, synthetic ? 'Synthetic cases' : 'Imported cases']} /></PieChart>
            </ResponsiveContainer>
            <div className="outcome-donut-total" aria-hidden="true"><strong>{data.coverage.cases}</strong><span>{synthetic ? 'sample cases' : 'imported cases'}</span></div>
          </> : <p className="outcome-chart-empty" role="status">{data.coverage ? 'No cases in this preview.' : 'Case outcomes not available.'}</p>}
        </div>
        <dl className="outcome-distribution-key">{outcomes.map(entry => <div key={entry.id}><dt><span style={{ background: entry.fill }} aria-hidden="true" />{entry.name}</dt><dd>{entry.value}</dd></div>)}</dl>
      </figure>
    </div>
    <details className="outcome-chart-values"><summary>All metric values</summary><div className="outcome-chart-table"><table><caption>{synthetic ? 'Synthetic comparison values' : 'Proposed and unverified comparison values'}</caption><thead><tr><th>Metric</th><th>Baseline</th><th>Target</th><th>{resultLabel}</th><th>Coverage</th></tr></thead><tbody>{data.metrics.map(entry => <tr key={entry.id}><th scope="row">{entry.label}</th><td>{formatOutcomeValue(entry.baseline, entry.unit)}</td><td>{formatOutcomeValue(entry.target, entry.unit)}</td><td>{formatOutcomeValue(entry.result, entry.unit)}</td><td>{entry.cases === null ? 'Not imported' : `${entry.measuredCases}/${entry.cases}`}</td></tr>)}</tbody></table></div></details>
  </section>
}

export function OutcomePlanCharts({ plan, preview, revisionLabel }: { plan: OutcomePlan; preview?: OutcomePreview; revisionLabel: string }) {
  let data: OutcomeChartData
  try { data = buildOutcomeChartData(plan, preview) }
  catch { return <p className="outcome-error" role="alert">Charts unavailable: the results do not match this measurement plan. No chart values were substituted.</p> }
  return <><p className="outcome-boundary">{revisionLabel}</p><OutcomeCharts data={data} /></>
}

export function SampleOutcomeContent() {
  const [sample] = useState(createSampleOutcomeScorecard)
  return <div className="outcome-sample-content">
    <div className="outcome-context"><FlaskConical size={21} /><div><h3>{sample.title}</h3><p>{sample.population} / September 1-10, 2026</p></div><Badge tone="warning">Synthetic / not pilot results</Badge></div>
    <p className="outcome-boundary">Invented baseline, targets and case results. Not linked to any process or saved measurement plan.</p>
    <OutcomeCharts data={sample.data} />
    <figure className="outcome-sample-trend" aria-label="Synthetic cycle time by case"><div className="outcome-section-heading"><h3><Clock3 size={16} />Cycle time by sample case</h3><span>Minutes / all ten cases</span></div>
      <div className="outcome-chart-frame" data-chart="sample-cycle-time"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart title="Synthetic example · Cycle time by case (minutes)" data={sample.cases.map(entry => ({ ...entry, label: entry.id.slice(-2) }))} margin={{ top: 12, right: 12, bottom: 4, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="var(--pbc-border)" strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={{ fill: 'var(--pbc-text-soft)', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis domain={[0, 'auto']} width={32} tick={{ fill: 'var(--pbc-text-soft)', fontSize: 11 }} axisLine={false} tickLine={false} />
          <ReferenceLine y={sample.data.metrics[0].target!} stroke="var(--pbc-link)" strokeDasharray="5 4" />
          <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: 'var(--pbc-text)' }} labelFormatter={label => `Sample case ${label}`} formatter={value => [`${value} minutes`, 'Synthetic cycle time']} />
          <Line type="linear" dataKey="cycleMinutes" stroke="var(--pbc-accent)" strokeWidth={2} dot={{ r: 4, fill: 'var(--pbc-surface)', strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer></div><figcaption>Dashed line: sample target of 10 minutes. Case 09 failed; case 10 was denied. Both retain their time and cost.</figcaption>
    </figure>
    <div className="outcome-sample-bottom"><div><Target size={16} /><span>Illustrative cost across all 10 cases: <strong>{formatOutcomeValue(sample.totalCost, { dimension: 'money', unit: 'currency', currency: sample.currency })}</strong> / Realized ROI: <strong>Not measured</strong></span></div><button type="button" className="button button-secondary" onClick={() => downloadText('synthetic-purchase-outcome-scorecard.json', JSON.stringify(sample, null, 2))}><Download size={15} />Download sample JSON</button></div>
    <details className="outcome-chart-values"><summary>Sample assumptions</summary><ul>{sample.assumptions.map(assumption => <li key={assumption}>{assumption}</li>)}</ul></details>
  </div>
}

export function SampleOutcomeScorecard({ onClose }: { onClose: () => void }) {
  return <Modal title="Sample outcome scorecard" titleId="sample-outcome-title" className="outcome-scorecard" onClose={onClose}>
    <div className="modal-body outcome-body"><SampleOutcomeContent /></div>
    <footer className="modal-footer"><span>Synthetic example / no process data changed</span><button type="button" className="button button-secondary" onClick={onClose}>Close</button></footer>
  </Modal>
}