/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Calculator, Download, FileJson, FlaskConical, GitBranch, Play, RefreshCw, ShieldCheck } from 'lucide-react'
import { z } from 'zod'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import {
  canonicalDecisionJson, decisionContextSchema, evidenceAccessSchema, evidenceProvenanceSchema,
  hashDecisionValue, qualityRecoveryInputSchema, versionedEvidenceReferenceSchema,
} from '../domain/decision-lab'
import {
  canonicalProcessDesignJson, createSyntheticProcessDesignFixture, evaluateProcessDesign,
  hashProcessDesignValue, pinProcessDesignBaseline, processDesignInputSchema,
  type ProcessDesignCandidate, type ProcessDesignInput, type ProcessDesignResult,
} from '../domain/process-design'
import { createSyntheticEconomicsInput, evaluateEconomics, money, MONEY_SCALE, type EconomicEstimate, type EconomicsEvaluation, type Money } from '../domain/economics'
import { createSyntheticModelOptimizationInput, rankModelAssignments, type ModelOptimizationEvaluation } from '../domain/model-optimization'
import { Badge, IconButton, KindIcon, Modal } from '../ui/Controls'
import { downloadText, errorMessage, filenameStem, money as displayMoney, requestJson } from '../ui/workbench'
import { CreditSimulationPanel } from './CreditSimulationPanel'
import type { CreditSimulationInputs } from '../domain/credit-simulation'
import { ReviewQueueView } from './ReviewQueueView'
import './DecisionLabView.css'

export type DecisionLabViewProps = {
  blueprint: Blueprint
  process: ManagedProcess | undefined
  creditInputs?: CreditSimulationInputs
  onCreditInputsChange?: (inputs: CreditSimulationInputs) => void
}
export const DESIGN_JSON_LIMIT = 512_000

const caseId = z.string().min(1).max(200)
const caseAmount = z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER / 100)
const caseCount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const caseHash = z.string().regex(/^[a-f0-9]{64}$/)
const planSchema = z.strictObject({
  planId: caseId, label: z.string().min(1).max(2000), eligible: z.boolean(), withinBudget: z.boolean(),
  reasons: z.array(z.string().max(2000)).max(64), allocatedQuantity: caseCount, onTimeQuantity: caseCount,
  coveredOrderIds: z.array(caseId).max(100), orderValueCovered: caseAmount, orderValueRemaining: caseAmount,
  incrementalCost: caseAmount, cashRequired: caseAmount, lateQuantity: caseCount,
  rank: z.number().int().min(1).max(32).nullable(),
})
const caseRecordSchema = z.strictObject({
  schemaVersion: z.literal(1), id: caseId, evaluatedAt: z.iso.datetime(), status: z.enum(['evaluated', 'failed']),
  kind: z.literal('synthetic-projection'), context: decisionContextSchema, configuration: versionedEvidenceReferenceSchema,
  scenario: z.strictObject({ id: caseId, version: z.number().int().positive(), inputHash: caseHash }),
  evaluator: z.strictObject({ id: z.literal('evaluateRecovery'), version: z.literal('1') }),
  evaluationInputHash: caseHash, inputSnapshot: qualityRecoveryInputSchema,
  budget: z.strictObject({ incrementalCostLimit: caseAmount, currency: z.literal('USD'), cashIsSeparate: z.literal(true) }),
  provenance: z.strictObject({ configuration: evidenceProvenanceSchema, inputs: evidenceProvenanceSchema }),
  access: z.strictObject({ configuration: evidenceAccessSchema, inputs: evidenceAccessSchema }),
  evaluations: z.array(planSchema).max(32), recommendedPlanId: caseId.nullable(), errorCode: z.literal('EVALUATOR_FAILED').optional(),
})
const caseResponseSchema = z.strictObject({
  context: decisionContextSchema,
  status: z.enum(['no-configuration', 'unsupported-evaluator', 'missing-input', 'access-denied', 'stale-revision', 'invalid', 'ready', 'evaluated', 'failed']),
  code: z.string().max(200).optional(), message: z.string().min(1).max(2000), budget: caseAmount.nullable(),
  selectedPlanId: caseId.nullable(), recommendedPlanId: caseId.nullable(), result: caseRecordSchema.nullable(),
  history: z.array(z.strictObject({ record: caseRecordSchema, state: z.enum(['current', 'historical']) })).max(50),
  persistence: z.literal('binding-only'), isolated: z.literal(true),
})
type CaseResponse = z.infer<typeof caseResponseSchema>
const workspaceStatusSchema = z.object({ mode: z.literal('isolated-local'), authenticated: z.boolean(), writes: z.string().max(200) })

export async function parseMatchedCaseResponse(value: unknown, { blueprint, process }: DecisionLabViewProps): Promise<CaseResponse> {
  if (!process) throw new Error('Unbound blueprint: no case context is available.')
  const parsed = caseResponseSchema.safeParse(value)
  if (!parsed.success) throw new Error('Invalid Case Evaluation response. No results have been accepted.')
  const data = parsed.data
  const context = data.context
  const supportedStatus = ['ready', 'evaluated', 'failed'].includes(data.status)
  if ((supportedStatus && data.budget === null) ||
    (!supportedStatus && data.status !== 'stale-revision' && (data.budget !== null || data.result !== null || data.selectedPlanId !== null || data.recommendedPlanId !== null)) ||
    (!data.result && data.recommendedPlanId !== null)) {
    throw new Error('Invalid case response: status and available binding data disagree.')
  }
  if (context.workspaceId !== 'local' || context.variantId !== undefined || context.processId !== process.id ||
    context.processRevision.version !== process.version || process.blueprintId !== blueprint.id ||
    context.blueprintRevision.blueprintId !== blueprint.id || context.blueprintRevision.version !== blueprint.version) {
    throw new Error('Stale case context: the response does not match the exact selected process and blueprint revisions.')
  }
  const [blueprintHash, processHash] = await Promise.all([hashDecisionValue(blueprint), hashDecisionValue(process)])
  if (context.blueprintRevision.contentHash !== blueprintHash || context.processRevision.contentHash !== processHash) {
    throw new Error('Stale case context: the selected snapshot content has changed.')
  }
  for (const record of [data.result, ...data.history.map(entry => entry.record)].filter(record => record !== null)) {
    if (canonicalDecisionJson(record.context) !== canonicalDecisionJson(context)) throw new Error('Stale case result: nested result context does not match.')
    const ids = record.evaluations.map(plan => plan.planId)
    const inputIds = record.inputSnapshot.candidates.map(plan => plan.id)
    const ranked = record.evaluations.filter(plan => plan.rank !== null)
    if (new Set(ids).size !== ids.length || ids.some(id => !inputIds.includes(id)) ||
      new Set(ranked.map(plan => plan.rank)).size !== ranked.length ||
      (record.status === 'evaluated' && (ids.length === 0 || ids.length !== inputIds.length)) ||
      (record.status === 'failed' && (ids.length > 0 || record.recommendedPlanId !== null)) ||
      record.provenance.configuration.kind !== 'synthetic' || record.provenance.inputs.kind !== 'synthetic' ||
      record.scenario.id !== record.inputSnapshot.id ||
      record.recommendedPlanId !== (record.evaluations.find(plan => plan.rank === 1)?.planId ?? null)) {
      throw new Error('Invalid case result identities or recommendation.')
    }
    if (record.scenario.inputHash !== await hashDecisionValue(record.inputSnapshot) ||
      record.evaluationInputHash !== await hashDecisionValue({ inputHash: record.scenario.inputHash, budget: record.budget })) {
      throw new Error('Stale case result: input or budget hash mismatch.')
    }
  }
  if (data.result && (data.status !== data.result.status || data.budget !== data.result.budget.incrementalCostLimit || data.recommendedPlanId !== data.result.recommendedPlanId)) {
    throw new Error('Invalid case response: current status, result or budget disagree.')
  }
  if ((data.status === 'evaluated' || data.status === 'failed') && !data.result) throw new Error('Invalid case response: current result is missing.')
  if (data.selectedPlanId !== null && !data.result?.evaluations.some(plan => plan.planId === data.selectedPlanId)) throw new Error('Invalid case selection: alternative is not in the current result.')
  if (data.status === 'access-denied' && (data.result !== null || data.history.length > 0)) throw new Error('Access-denied responses cannot expose case evidence.')
  return data
}

export async function parseMatchedDesignInput(content: string, { blueprint, process }: DecisionLabViewProps): Promise<ProcessDesignInput> {
  if (!process) throw new Error('Unbound blueprint: a process revision is required for a scoped design configuration.')
  if (new TextEncoder().encode(content).byteLength > DESIGN_JSON_LIMIT) throw new Error('Design configuration exceeds 512 KB.')
  const raw: unknown = JSON.parse(content)
  canonicalProcessDesignJson(raw)
  const parsed = processDesignInputSchema.safeParse(raw)
  if (!parsed.success) throw new Error(parsed.error.issues.slice(0, 6).map(issue => `${issue.path.join('.') || 'Configuration'}: ${issue.message}`).join('\n'))
  const scope = parsed.data.scope
  if (process.blueprintId !== blueprint.id ||
    scope.processId !== process.id || scope.processRevision !== process.version ||
    scope.blueprintId !== blueprint.id || scope.blueprintRevision !== blueprint.version) {
    throw new Error('Configuration must match the exact selected process and blueprint revisions.')
  }
  if (canonicalProcessDesignJson(parsed.data.blueprint) !== canonicalProcessDesignJson(blueprint)) {
    throw new Error('Blueprint snapshot mismatch: the complete selected blueprint, including sources, must match.')
  }
  const evaluation = parsed.data.evaluation
  const economics = evaluation?.economics
  const economicWork = economics ? economics.scenario.period.count * economics.scenario.variants.reduce((sum, variant) =>
    sum + variant.steps.reduce((total, step) => total + 1 + step.humanEffort.length + step.usage.length, 0) + variant.fixedCosts.length, 0) : 0
  const work = (parsed.data.search.maxAttempts + 4) * (evaluation ? economicWork * evaluation.workloads.length : parsed.data.steps.length)
  if (work > 100_000) throw new Error('Local analysis budget exceeded. Reduce the supplied search, workload or period bounds.')
  const baseline = await pinProcessDesignBaseline(parsed.data)
  if (baseline.blueprintHash !== await hashProcessDesignValue(blueprint)) throw new Error('Blueprint content hash mismatch.')
  return baseline.input
}

function SourceBaseline({ blueprint }: { blueprint: Blueprint }) {
  return <section className="dl-section" aria-label="Source baseline">
    <div className="dl-heading"><h3><GitBranch size={17} aria-hidden="true" />Source baseline</h3><Badge>Unchanged</Badge></div>
    <p>{blueprint.summary}</p>
    <dl className="dl-stats">
      <div><dt>Steps</dt><dd>{blueprint.nodes.length}</dd></div>
      <div><dt>Connections</dt><dd>{blueprint.edges.length}</dd></div>
      <div><dt>Sources</dt><dd>{blueprint.sources.length}</dd></div>
      <div><dt>Source-linked steps</dt><dd>{blueprint.nodes.filter(node => node.evidenceIds.length > 0).length}</dd></div>
    </dl>
    <details className="dl-disclosure"><summary>Source steps ({blueprint.nodes.length})</summary><ol className="dl-baseline-nodes">{blueprint.nodes.map(node => <li key={node.id}>
      <KindIcon kind={node.kind} /><div><strong>{node.label}</strong><span>{node.lane} / {node.kind}</span><p>{node.description}</p></div>
      <span className="dl-muted">{node.evidenceIds.length} source refs</span>
    </li>)}</ol></details>
    {blueprint.assumptions.length > 0 && <details className="dl-disclosure"><summary>Source assumptions ({blueprint.assumptions.length})</summary><TextList items={blueprint.assumptions} /></details>}
  </section>
}

function TextList({ items }: { items: string[] }) {
  return <ul className="dl-text-list">{items.map((item, index) => <li key={`${index}:${item}`}>{item}</li>)}</ul>
}

function amount(value: Money | null | undefined) { return value ? displayMoney(value.micros / MONEY_SCALE, value.currency) : 'Unknown' }
function number(value: number | null | undefined, suffix = '') { return value === null || value === undefined ? 'Unknown' : `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}${suffix}` }

function exportAnalysis(name: string, payload: Record<string, unknown>) {
  downloadText(`${filenameStem(name)}-proposed-analysis.json`, JSON.stringify({
    schemaVersion: 1, kind: 'proposed-analysis-bundle', status: 'PROPOSED', authority: 'analysis-only',
    exportedAt: new Date().toISOString(), nativeGenerationAllowed: false, businessApproval: 'NOT_GRANTED',
    organizationAuthentication: 'NOT_ESTABLISHED', executionStatus: 'NOT_EXECUTED', ...payload,
  }, null, 2))
}

const treatments: Record<ProcessDesignCandidate['treatment'], string> = {
  'no-change': 'No change', 'faithful-translation': 'Preserve', 'deterministic-only': 'Deterministic simplification',
  'same-structure-agent': 'Same-structure agent', 'structural-variant': 'Structural variant',
}

const operationLabels: Record<ProcessDesignCandidate['operations'][number]['operatorId'], string> = {
  'parallel-independent-reads': 'Parallel evidence reads', 'remove-redundant-handoff': 'Remove administrative handoff',
  'separate-deterministic-calculation': 'Separate fixed calculation', 'augment-with-agent': 'Add evidence assistant',
  'same-structure-agent': 'Same-structure assistance',
}

function ComparisonTable({ rows }: { rows: { label: string; values: ReactNode[] }[] }) {
  return <table className="dl-comparison"><thead><tr><th scope="col">Measure</th><th scope="col">Baseline</th><th scope="col">Selected</th><th scope="col">Recommended</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th>{row.values.map((value, index) => <td key={index}>{value}</td>)}</tr>)}</tbody>
  </table>
}

function BlueprintDiff({ baseline, selected }: { baseline: Blueprint; selected: ProcessDesignCandidate }) {
  const changed = [...selected.changes.addedNodeIds, ...selected.changes.removedNodeIds, ...selected.changes.modifiedNodeIds]
  const changedEdges = [...selected.changes.removedEdges.map(edge => ({ edge, change: 'Removed' })), ...selected.changes.addedEdges.map(edge => ({ edge, change: 'Added' }))]
  return <section className="dl-section" aria-label="Selected design changes">
    <div className="dl-heading"><h3>Before and after</h3><Badge>{changed.length} changed steps / {changedEdges.length} edge changes</Badge></div>
    {changed.length === 0 ? <p>Source steps are unchanged.</p> : <table className="dl-diff"><thead><tr><th>Step</th><th>Baseline</th><th>Selected</th></tr></thead><tbody>{changed.map(nodeId => {
      const before = baseline.nodes.find(node => node.id === nodeId)
      const after = selected.blueprint.nodes.find(node => node.id === nodeId)
      return <tr key={nodeId}><th scope="row">{nodeId}</th>{[before, after].map((node, index) => <td key={index} data-label={index === 0 ? 'Baseline' : 'Selected'}>{node ? <><strong>{node.label}</strong><span>{node.kind} / {node.lane}</span><p>{node.description}</p>{node.instructions && <details><summary>Instructions</summary><pre>{node.instructions}</pre></details>}</> : 'Not present'}</td>)}</tr>
    })}</tbody></table>}
    {changedEdges.length > 0 && <details className="dl-disclosure" open><summary>Connection changes</summary><TextList items={changedEdges.map(({ edge, change }) => {
      const parsed = JSON.parse(edge) as { from: string; to: string; label: string | null }
      return `${change}: ${parsed.from} -> ${parsed.to}${parsed.label ? ` (${parsed.label})` : ''}`
    })} /></details>}
    {selected.changes.responsibilities.length > 0 && <TextList items={selected.changes.responsibilities.map(change => `${change.nodeId}: ${change.beforeActorId} -> ${change.afterActorId}; accountable: ${change.accountableActorId}`)} />}
    <details className="dl-disclosure"><summary>Source correspondence and retained controls</summary><TextList items={selected.sourceCorrespondence.map(entry => `${entry.sourceNodeId} -> ${entry.candidateNodeIds.join(', ')} / sources: ${entry.evidenceIds.join(', ') || 'None declared'}`)} /><p>Unchanged controls: {selected.changes.unchangedControlNodeIds.join(', ') || 'None reported'}</p></details>
  </section>
}

function EconomicsDetail({ estimate }: { estimate: EconomicEstimate | undefined }) {
  if (!estimate) return <p>Economics not configured for this selection.</p>
  return <>
    <dl className="dl-stats">
      <div><dt>Operating cost</dt><dd>{amount(estimate.operatingCost)}</dd></div>
      <div><dt>One-time cost</dt><dd>{amount(estimate.oneTimeCost)}</dd></div>
      <div><dt>Per attempted case</dt><dd>{amount(estimate.costPerAttemptedCase)}</dd></div>
      <div><dt>Per safe disposition</dt><dd>{amount(estimate.costPerSuccessfulCase)}</dd></div>
    </dl>
    {estimate.comparison && <dl className="dl-stats">
      <div><dt>Economic net benefit</dt><dd data-testid="economic-net-benefit">{amount(estimate.comparison.netBenefit)}</dd></div>
      <div><dt>ROI on investment</dt><dd data-testid="economic-roi">{number(estimate.comparison.roiOnInvestmentPercent, '%')}</dd></div>
      <div><dt>Capacity released</dt><dd data-testid="economic-capacity">{number(estimate.comparison.capacityReleasedMinutes, ' min')}</dd></div>
      <div><dt>Labor cash savings</dt><dd data-testid="economic-cash-savings">{amount(estimate.comparison.laborCashSavings)}</dd></div>
      <div><dt>Cash net benefit</dt><dd>{amount(estimate.comparison.cashNetBenefit)}</dd></div>
      <div><dt>Economic payback</dt><dd>{estimate.comparison.economicPayback.state}{estimate.comparison.economicPayback.period !== null ? ` / period ${estimate.comparison.economicPayback.period}` : ''}</dd></div>
    </dl>}
    <TextList items={estimate.issues.map(issue => issue.message)} />
    <p>{estimate.qualityTradeoff}</p><p>{estimate.latencyTradeoff}</p>
    <details><summary>Assumptions and required evaluations</summary><TextList items={[...estimate.assumptions, ...estimate.requiredEvaluations]} /></details>
  </>
}

function DesignResults({ result, isolated = false }: { result: ProcessDesignResult; isolated?: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [workloadId, setWorkloadId] = useState(result.comparisons[0]?.workloadId ?? '')
  const baseline = result.baseline!
  const selected = result.candidates.find(candidate => candidate.id === selectedId)
  const original = result.candidates.find(candidate => candidate.treatment === 'no-change')
  const recommended = result.candidates.find(candidate => candidate.id === result.recommendation.candidateId)
  const comparison = result.comparisons.find(entry => entry.workloadId === workloadId)
  const assessment = (candidate: ProcessDesignCandidate | undefined) => result.evaluations.find(entry => entry.candidateId === candidate?.id)
  const estimate = (candidate: ProcessDesignCandidate | undefined) => comparison?.evaluation?.estimates.find(entry => entry.variant.id === candidate?.id)
  const choices = [original, selected, recommended]
  const selectedAssessment = assessment(selected)
  const selectedEstimate = estimate(selected)
  return <div className="dl-section">
    <div className="dl-heading"><h3>Candidate comparison</h3><Badge tone="warning">Design only / not adopted</Badge></div>
    <p className="dl-muted">{result.candidates.length} candidates / {result.search.attempts} attempts / {baseline.input.proofs.length} supplied proofs / search: {result.search.stoppedBy}</p>
    <div className="dl-candidates" aria-label="Design candidates">{result.candidates.map(candidate => <button type="button" className="dl-candidate" key={candidate.id} aria-pressed={selectedId === candidate.id} onClick={() => setSelectedId(candidate.id)}>
      <span className="dl-heading"><strong>{treatments[candidate.treatment]}</strong><Badge>{candidate.kind}</Badge></span>
      <span>{candidate.operations.map(operation => operationLabels[operation.operatorId]).join(' + ') || 'Exact retained source structure'}</span>
      <span>{candidate.operations.length} transformations / {candidate.blueprint.nodes.length} steps</span>
      <span>{assessment(candidate)?.status ?? 'Unknown'} / {candidate.invariants.valid ? 'Declared invariants pass' : 'Invariant failure'}</span>
      <span>{amount(estimate(candidate)?.totalCost)} total{candidate.id === recommended?.id ? ' / Recommended' : ''}{candidate.id === selectedId ? ' / Selected' : ''}</span>
    </button>)}</div>
    <p className="dl-recommendation"><strong>Recommendation: </strong>{result.recommendation.reason}</p>
    {result.comparisons.length > 0 && <div className="field"><label htmlFor={isolated ? 'sample-design-workload' : 'design-workload'}>Comparison workload</label><select id={isolated ? 'sample-design-workload' : 'design-workload'} value={workloadId} onChange={event => setWorkloadId(event.target.value)}>{result.comparisons.map(entry => <option key={entry.workloadId} value={entry.workloadId}>{entry.workloadId} / {entry.casesPerPeriod} cases per period</option>)}</select></div>}
    <ComparisonTable rows={[
      { label: 'Design', values: choices.map(candidate => candidate ? treatments[candidate.treatment] : 'Not selected') },
      { label: 'Steps', values: choices.map(candidate => candidate?.blueprint.nodes.length ?? 'Unknown') },
      { label: 'Declared invariants', values: choices.map(candidate => candidate ? candidate.invariants.valid ? 'Pass' : 'Fail' : 'Unknown') },
      { label: 'Human effort / case', values: choices.map(candidate => number(assessment(candidate)?.humanMinutesPerCase, ' min')) },
      { label: 'Review / case', values: choices.map(candidate => number(assessment(candidate)?.reviewMinutesPerCase, ' min')) },
      { label: 'Cycle estimate / case', values: choices.map(candidate => number(assessment(candidate)?.cycleMinutesPerCase, ' min')) },
      { label: 'Quality assumption (0-1)', values: choices.map(candidate => number(assessment(candidate)?.qualityAssumption)) },
      { label: 'Total cost', values: choices.map(candidate => amount(estimate(candidate)?.totalCost)) },
      { label: 'Economic net benefit', values: choices.map(candidate => amount(estimate(candidate)?.comparison?.netBenefit)) },
    ]} />
    <section className="dl-section" aria-label="Design risk and gates"><h3><ShieldCheck size={16} aria-hidden="true" /> Risk and gates</h3>
      <p>Measured quality: unknown. Owner IDs and proofs are supplied declarations, not authenticated approval.</p>
      {!baseline.input.evaluation && <p>No case evaluator or economics configured. Structural comparison only.</p>}
      {selected ? <><p>{selected.invariants.valid ? 'Declared invariant checks pass.' : 'Declared invariant checks failed.'} Native generation is unavailable from this analysis.</p><TextList items={[...selected.designOnlyReasons, ...(selectedAssessment?.unknowns ?? []), ...(selectedAssessment?.issues ?? [])]} /></> : <p>No candidate selected for review.</p>}
      {selectedAssessment && selectedAssessment.cases.length > 0 && <details><summary>Supplied synthetic case checks</summary><TextList items={selectedAssessment.cases.map(entry => `${entry.caseId}: ${entry.matched ? 'matches expected' : 'mismatch'} / ${entry.outcome}. ${entry.reason}`)} /></details>}
    </section>
    {selected && <BlueprintDiff baseline={baseline.input.blueprint} selected={selected} />}
    <details className="dl-disclosure"><summary>Economics / {baseline.input.evaluation ? 'supplied synthetic assumptions' : 'not configured'}</summary><EconomicsDetail estimate={selectedEstimate} />{comparison?.evaluation && <p>Horizon: {comparison.evaluation.period?.count} {comparison.evaluation.period?.unit} / rate card: {comparison.evaluation.rateCard?.id} v{comparison.evaluation.rateCard?.version} / price card: {comparison.evaluation.priceCard?.id} v{comparison.evaluation.priceCard?.version}</p>}</details>
    <details className="dl-disclosure"><summary>Search, proofs and pinned inputs</summary>
      <p>Estimated search allocation: {amount(result.search.cost)} / {number(result.search.estimatedTimeMs, ' ms')}. No paid model calls.</p>
      <TextList items={result.rejections.map(rejection => `Attempt ${rejection.attempt}: ${rejection.reason}`)} />
      <p className="dl-hash">Baseline: {baseline.blueprintHash}</p><p className="dl-hash">Input: {baseline.inputHash}</p>
      <details><summary>Exact supplied configuration</summary><pre>{JSON.stringify(baseline.input, null, 2)}</pre></details>
    </details>
    <div className="dl-actions"><button type="button" className="button button-secondary" onClick={() => exportAnalysis(baseline.input.blueprint.name, {
      mode: isolated ? 'isolated-sample' : 'process', scope: baseline.input.scope, input: baseline.input, result,
      selection: selected ? { purpose: 'inspection-only', candidateId: selected.id, candidateHash: selected.hash, candidateRevision: selected.revision } : null,
      proposedBlueprint: selected?.blueprint ?? null, declaredOwners: baseline.input.owners,
    })}><Download size={16} aria-hidden="true" />Export proposed analysis</button><span className="dl-muted">Review only. No source changes or Copilot Studio generation.</span></div>
  </div>
}

export function assertReadyDesignResult(result: ProcessDesignResult): void {
  if (result.status !== 'ready') throw new Error(result.issues.join('\n') || 'The supplied design could not be evaluated.')
  if (!result.baseline) throw new Error('The design result is missing its retained baseline. No comparison is available.')
}

function DesignActivity(props: DecisionLabViewProps) {
  const [content, setContent] = useState('')
  const [result, setResult] = useState<ProcessDesignResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const operation = useRef(0)
  const inFlight = useRef(false)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false; operation.current += 1 } }, [])
  function replaceContent(value: string) { operation.current += 1; setContent(value); setResult(null); setError(null) }
  async function loadFile(file: File | undefined) {
    if (!file || inFlight.current) return
    const current = ++operation.current
    inFlight.current = true
    setResult(null); setError(null); setBusy(true)
    try {
      if (!file.name.toLowerCase().endsWith('.json')) throw new Error('Only .json design configuration files are accepted.')
      if (file.size > DESIGN_JSON_LIMIT) throw new Error('Design configuration exceeds 512 KB.')
      const text = await file.text()
      if (current === operation.current) setContent(text)
    } catch (failure) { if (current === operation.current) { setContent(''); setError(errorMessage(failure)) } }
    finally { inFlight.current = false; if (active.current) setBusy(false) }
  }
  async function analyze(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    const current = ++operation.current
    inFlight.current = true
    setBusy(true); setResult(null); setError(null)
    try {
      const input = await parseMatchedDesignInput(content, props)
      if (current !== operation.current) return
      const next = await evaluateProcessDesign(input)
      assertReadyDesignResult(next)
      if (current === operation.current) setResult(next)
    } catch (failure) { if (current === operation.current) setError(errorMessage(failure)) }
    finally { inFlight.current = false; if (active.current) setBusy(false) }
  }
  return <div className="dl-section">
    <SourceBaseline blueprint={props.blueprint} />
    {!result && <div className="dl-state" role="status"><h3>Design assumptions not configured</h3><p>No transformations, economic estimates or model recommendations are assigned to this blueprint.</p></div>}
    {props.process ? <details className="dl-disclosure" open={!result}><summary><FileJson size={16} aria-hidden="true" />Supplied design configuration</summary><form onSubmit={event => void analyze(event)}>
      <p id="design-json-limits" className="dl-muted">Strict ProcessDesignInput / .json / 512 KB maximum / local analysis only</p>
      <div className="field"><label htmlFor="design-json-file">Upload design configuration</label><input id="design-json-file" type="file" accept=".json,application/json" aria-describedby="design-json-limits" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void loadFile(file) }} /></div>
      <div className="field"><label htmlFor="design-json">Process design JSON</label><textarea id="design-json" value={content} maxLength={DESIGN_JSON_LIMIT} rows={7} required spellCheck={false} aria-describedby="design-json-limits" onChange={event => replaceContent(event.target.value)} /></div>
      <div className="dl-actions"><button type="submit" className="button button-primary" disabled={busy || !content.trim()} aria-describedby="design-analysis-state"><Play size={16} aria-hidden="true" />Analyze locally</button>{content && <button type="button" className="button button-secondary" onClick={() => replaceContent('')}>Clear configuration</button>}<span id="design-analysis-state" className="dl-muted">{busy ? 'Validating and analyzing supplied inputs...' : !content.trim() ? 'A scoped JSON configuration is required.' : 'Exact snapshot, invariants and declared proof checks required.'}</span></div>
    </form></details> : <p className="dl-muted">A managed process revision is required for a scoped assumptions file. The source baseline remains available.</p>}
    {error && <p className="dl-error" role="alert">{error}</p>}
    {result && <DesignResults key={result.baseline!.inputHash} result={result} />}
    <details className="dl-disclosure"><summary>Models / not configured for this process</summary><p>No matched model benchmarks or target capability observations have been supplied. No model recommendation or binding is assigned.</p></details>
  </div>
}

const sampleFields = [
  { key: 'baselineMinutes', label: 'Baseline review (minutes / case)', initial: '6', min: 0.1, max: 10000, step: '0.1' },
  { key: 'reviewMinutes', label: 'Residual review (minutes / case)', initial: '2', min: 0.1, max: 10000, step: '0.1' },
  { key: 'cases', label: 'Cases / month', initial: '100', min: 0, max: 1000000, step: '1' },
  { key: 'rate', label: 'Loaded rate (USD / hour)', initial: '60', min: 0, max: 100000, step: '0.01' },
  { key: 'usage', label: 'Usage (USD / execution)', initial: '0.50', min: 0, max: 100000, step: '0.01' },
  { key: 'investment', label: 'Implementation cost (USD)', initial: '1000', min: 0, max: 100000000, step: '0.01' },
  { key: 'inputTokens', label: 'Input tokens / case', initial: '100', min: 0, max: 1000000, step: '1' },
  { key: 'pages', label: 'Pages / case', initial: '1', min: 0, max: 1000000, step: '1' },
  { key: 'concurrency', label: 'Concurrent cases', initial: '1', min: 1, max: 1000000, step: '1' },
] as const
type SampleField = typeof sampleFields[number]['key']

function SyntheticDesign() {
  const [result, setResult] = useState<ProcessDesignResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  async function compare() {
    setBusy(true); setError(null); setResult(null)
    try {
      const next = await evaluateProcessDesign(createSyntheticProcessDesignFixture())
      assertReadyDesignResult(next)
      if (active.current) setResult(next)
    } catch (failure) { if (active.current) setError(errorMessage(failure)) }
    finally { if (active.current) setBusy(false) }
  }
  return <details className="dl-disclosure"><summary>Synthetic process designs / separate fixed fixture</summary><p>Invented quality-hold process, owners, invariants and evidence. No relationship to the selected process or the economics form.</p>
    <div className="dl-actions"><button className="button button-secondary" type="button" disabled={busy} onClick={() => void compare()}><GitBranch size={16} aria-hidden="true" />Compare synthetic designs</button>{busy && <span role="status">Analyzing fixed synthetic fixture...</span>}</div>
    {error && <p role="alert" className="dl-error">{error}</p>}{result && <DesignResults key={result.baseline!.inputHash} result={result} isolated />}
  </details>
}

function SyntheticModels() {
  const [result, setResult] = useState<ModelOptimizationEvaluation | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = result?.assignments.find(assignment => assignment.assignment.id === selectedId)
  return <details className="dl-disclosure"><summary>Models / separate fixed synthetic benchmark</summary><p>Invented offline evidence at 100 cases / month, dated September 11, 2026. Economics edits do not repin or extrapolate this benchmark.</p>
    <button type="button" className="button button-secondary" onClick={() => { setSelectedId(null); setResult(rankModelAssignments(createSyntheticModelOptimizationInput())) }}><Calculator size={16} aria-hidden="true" />Compare synthetic models</button>
    {result && <><p className="dl-recommendation">{result.recommendation.reason}</p><table className="dl-comparison"><thead><tr><th>Node / sample model</th><th>Full node cost / attempt</th><th>Evidence state</th></tr></thead><tbody>{result.candidates.map(candidate => <tr key={candidate.candidateId}><th scope="row">{candidate.nodeId} / {candidate.model.id}</th><td>{amount(candidate.expectedNodeCostPerAttemptedCase)}</td><td>{candidate.state} under sample assumptions</td></tr>)}</tbody></table>
      <div className="dl-candidates">{result.assignments.map(assignment => <button type="button" className="dl-candidate" key={assignment.assignment.id} aria-pressed={selectedId === assignment.assignment.id} onClick={() => setSelectedId(assignment.assignment.id)}><strong>{assignment.assignment.id}</strong><span>{amount(assignment.estimate?.costPerSuccessfulCase)} / successful case</span><span>{assignment.state} under sample assumptions{result.recommendation.assignmentId === assignment.assignment.id ? ' / Recommended' : ''}</span></button>)}</div>
      {selected && <><h4>Selected sample assignment gates</h4><TextList items={selected.gates.map(gate => `${gate.code}: ${gate.state}. ${gate.reason}`)} /></>}
      <TextList items={result.issues} /><p>Zero model calls. No real provider capability verified. No automatic binding.</p>
    </>}
  </details>
}

function SyntheticComparison({ onClose }: { onClose: () => void }) {
  const [input, setInput] = useState(createSyntheticEconomicsInput)
  const [result, setResult] = useState<EconomicsEvaluation>(() => evaluateEconomics(input))
  const [values, setValues] = useState(() => Object.fromEntries(sampleFields.map(field => [field.key, field.initial])) as Record<SampleField, string>)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = result.estimates.find(estimate => estimate.variant.id === selectedId)
  const original = result.estimates.find(estimate => estimate.variant.id === input.scenario.baselineVariantId)
  const recommended = result.estimates.find(estimate => estimate.variant.id === result.recommendation.variantId)
  function calculate(event: FormEvent) {
    event.preventDefault(); setError(null); setSelectedId(null)
    try {
      for (const field of sampleFields) if (!values[field.key].trim() || !Number.isFinite(Number(values[field.key])) || Number(values[field.key]) < field.min || Number(values[field.key]) > field.max || (field.step === '1' && !Number.isInteger(Number(values[field.key])))) throw new Error(`A valid ${field.label.toLowerCase()} is required.`)
      const next = createSyntheticEconomicsInput()
      next.scenario.workload.executionFrequency = Number(values.cases)
      next.scenario.workload.dataVolume.inputTokens = Number(values.inputTokens)
      next.scenario.workload.dataVolume.pages = Number(values.pages)
      next.scenario.workload.concurrency = Number(values.concurrency)
      next.scenario.variants[0].steps[0].humanEffort[0].minutes = Number(values.baselineMinutes)
      next.scenario.variants[1].steps[0].humanEffort[0].minutes = Number(values.reviewMinutes)
      next.scenario.variants[0].latencyMs = Number(values.baselineMinutes) * 60000
      next.scenario.variants[1].latencyMs = Number(values.reviewMinutes) * 60000
      next.rateCards[0].rates[0].amount = { state: 'known', value: money(values.rate) }
      next.priceCards[0].prices[0].amount = { state: 'known', value: money(values.usage) }
      next.scenario.variants[1].fixedCosts[0].amount = { state: 'known', value: money(values.investment) }
      next.scenario.variants[1].changeDescription = `Supplied sample review assumption: ${values.baselineMinutes} to ${values.reviewMinutes} minutes; mandatory review retained.`
      const evaluated = evaluateEconomics(next)
      if (evaluated.status !== 'ready') throw new Error(evaluated.issues.map(issue => issue.message).join('\n') || 'Synthetic assumptions are invalid.')
      setInput(next); setResult(evaluated); setDirty(false)
    } catch (failure) { setError(errorMessage(failure)); setDirty(true) }
  }
  return <div onKeyDown={event => {
    if (event.key !== 'Tab') return
    const dialog = event.currentTarget.querySelector('dialog[open]')
    const controls = Array.from(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex="0"]') ?? []).filter(control => control.checkVisibility())
    const first = controls[0]
    const last = controls.at(-1)
    if (first && last && ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last))) {
      event.preventDefault(); (event.shiftKey ? last : first).focus()
    }
  }}><Modal title="Synthetic comparison, not this process" titleId="synthetic-comparison-title" className="dl-sample-modal" onClose={onClose}>
    <div className="modal-body dl-sample-content">
      <div className="dl-sample-context"><Badge tone="warning">Isolated sample</Badge><p>No process binding. All rates, effort, quality and workload are invented assumptions, not measured returns.</p></div>
      <form onSubmit={calculate}><fieldset className="dl-fieldset"><legend>Economics assumptions / USD / one month</legend><div className="dl-fields">{sampleFields.map(field => <div className="field" key={field.key}><label htmlFor={`sample-${field.key}`}>{field.label}</label><input id={`sample-${field.key}`} type="number" inputMode="decimal" required min={field.min} max={field.max} step={field.step} value={values[field.key]} onChange={event => { setValues({ ...values, [field.key]: event.target.value }); setDirty(true); setSelectedId(null) }} /></div>)}</div></fieldset>
        <p className="dl-muted">Usage is per execution, not per page or token. Capacity and context limits are declared bounds. Salary capacity has zero cash realization.</p>
        <div className="dl-actions"><button type="submit" className="button button-primary"><Calculator size={16} aria-hidden="true" />Recalculate comparison</button>{dirty && <span role="status">Assumptions changed / previous results hidden</span>}</div>
      </form>
      {error && <p role="alert" className="dl-error">{error}</p>}
      {!dirty && <section className="dl-section" aria-label="Synthetic economics results"><div className="dl-candidates">{result.estimates.map(estimate => <button type="button" className="dl-candidate" key={estimate.variant.id} aria-pressed={selectedId === estimate.variant.id} onClick={() => setSelectedId(estimate.variant.id)}><strong>{estimate.label}</strong><span>{amount(estimate.operatingCost)} operating / {amount(estimate.totalCost)} total</span><span>{estimate.status}{estimate.variant.id === recommended?.variant.id ? ' / Recommended' : ''}{estimate.variant.id === selectedId ? ' / Selected' : ''}</span></button>)}</div>
        <p className="dl-recommendation"><strong>Recommendation: </strong>{result.recommendation.reason}</p>
        <ComparisonTable rows={[
          { label: 'Alternative', values: [original, selected, recommended].map(estimate => estimate?.label ?? 'Not selected') },
          { label: 'Operating cost', values: [original, selected, recommended].map(estimate => amount(estimate?.operatingCost)) },
          { label: 'Investment', values: [original, selected, recommended].map(estimate => amount(estimate?.oneTimeCost)) },
          { label: 'Total cost', values: [original, selected, recommended].map(estimate => amount(estimate?.totalCost)) },
        ]} />
        <EconomicsDetail estimate={selected} />
        <button type="button" className="button button-secondary dl-export" onClick={() => exportAnalysis('synthetic-economics', { mode: 'isolated-sample', sampleId: input.scenario.id, input, result, selection: selected ? { purpose: 'inspection-only', variant: selected.variant, inputKey: result.inputKey } : null })}><Download size={16} aria-hidden="true" />Export synthetic analysis</button>
      </section>}
      <SyntheticDesign /><SyntheticModels />
    </div><footer className="modal-footer"><button type="button" className="button button-secondary" onClick={onClose}>Return to process</button></footer>
  </Modal></div>
}

function CaseActivity(props: DecisionLabViewProps) {
  const [view, setView] = useState<CaseResponse | null>(null)
  const [budget, setBudget] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(props.process))
  const [error, setError] = useState<string | null>(null)
  const [authorization, setAuthorization] = useState<'checking' | 'unknown' | 'unavailable' | 'isolated-ready'>('checking')
  const [refresh, setRefresh] = useState(0)
  const sequence = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const { blueprint, process } = props
  useEffect(() => {
    if (!process) return
    const current = ++sequence.current
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    // oxlint-disable-next-line react/set-state-in-effect -- clears the previous case and marks the new one as loading before its abortable requests start
    setLoading(true); setView(null); setError(null); setBudget(''); setSelectedId(null); setAuthorization('checking')
    void (async () => {
      const [response, access] = await Promise.allSettled([
        requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/decision-lab`, { signal: controller.signal, cache: 'no-store' }),
        requestJson<unknown>('/api/workspace/status', { signal: controller.signal, cache: 'no-store' }),
      ])
      if (controller.signal.aborted || current !== sequence.current) return
      const status = access.status === 'fulfilled' ? workspaceStatusSchema.safeParse(access.value) : null
      setAuthorization(status?.success ? status.data.authenticated && status.data.writes !== 'denied-by-default' ? 'isolated-ready' : 'unavailable' : 'unknown')
      try {
        if (response.status === 'rejected') throw response.reason
        const next = await parseMatchedCaseResponse(response.value, { blueprint, process })
        if (controller.signal.aborted || current !== sequence.current) return
        setView(next); setBudget(next.budget === null ? '' : String(next.budget)); setSelectedId(next.selectedPlanId)
      } catch (failure) { if (!controller.signal.aborted && current === sequence.current) setError(errorMessage(failure)) }
      finally { if (!controller.signal.aborted && current === sequence.current) setLoading(false) }
    })()
    return () => { sequence.current += 1; controller.abort(); controllerRef.current?.abort() }
  }, [blueprint, process, refresh])
  const supported = view !== null && ['ready', 'evaluated', 'failed'].includes(view.status) && view.budget !== null
  const budgetValid = budget.trim() !== '' && caseAmount.safeParse(Number(budget)).success
  const changedBudget = view !== null && (!budgetValid || Number(budget) !== view.budget)
  const result = !changedBudget && view?.status === 'evaluated' ? view.result : null
  const selected = result?.evaluations.find(plan => plan.planId === selectedId)
  const baselineId = result?.inputSnapshot.candidates.find(plan => plan.mode === 'wait')?.id
  const original = result?.evaluations.find(plan => plan.planId === baselineId)
  const recommended = result?.evaluations.find(plan => plan.planId === result.recommendedPlanId)
  const authorizationReason = authorization === 'isolated-ready' ? 'Isolated server authorization available; no organization approval.'
    : authorization === 'checking' ? 'Checking server authorization...'
      : authorization === 'unknown' ? 'Server authorization status is unknown. Evaluation is unavailable.'
        : 'Evaluation requires server authentication. This workspace authorizer is unavailable; evaluation writes are denied.'
  async function evaluate(event: FormEvent) {
    event.preventDefault()
    if (!process || !view || !supported || !budgetValid || authorization !== 'isolated-ready' || loading) return
    const context = view.context
    const current = ++sequence.current
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const payload = { context, budget: Number(budget), ...(selectedId ? { selectedPlanId: selectedId } : {}) }
    setLoading(true); setError(null); setView(null)
    try {
      const response = await requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/decision-lab/evaluate`, { method: 'POST', body: JSON.stringify(payload), signal: controller.signal })
      const next = await parseMatchedCaseResponse(response, props)
      if (canonicalDecisionJson(next.context) !== canonicalDecisionJson(context)) throw new Error('Stale evaluation response: the bound context changed.')
      if (next.status === 'evaluated' && (next.budget !== payload.budget || (payload.selectedPlanId !== undefined && next.selectedPlanId !== payload.selectedPlanId))) throw new Error('Stale evaluation response: requested budget or selection does not match.')
      if (controller.signal.aborted || current !== sequence.current) return
      setView(next); setBudget(next.budget === null ? '' : String(next.budget)); setSelectedId(next.selectedPlanId)
    } catch (failure) { if (!controller.signal.aborted && current === sequence.current) setError(errorMessage(failure)) }
    finally { if (!controller.signal.aborted && current === sequence.current) setLoading(false) }
  }
  if (!process) return <div className="dl-state" role="status"><h3>Unbound blueprint</h3><p>No process-bound scenario is available. No case API request or synthetic fallback was made.</p></div>
  return <section className="dl-section" aria-label="Case Evaluation">
    <div className="dl-heading"><h3>Case configuration</h3><IconButton label="Refresh case configuration" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={17} /></IconButton></div>
    {loading && <p role="status">Loading exact process case context...</p>}
    {error && <p role="alert" className="dl-error">{error}</p>}
    {view && <div className="dl-state" role="status"><h3>{view.status === 'no-configuration' ? 'No scenario configured' : view.status === 'access-denied' ? 'Scenario access denied' : view.status === 'stale-revision' ? 'Scenario revision is stale' : view.message}</h3>{view.code && <p>{view.code}</p>}</div>}
    <p id="case-authorization" className="dl-muted">{authorizationReason}</p>
    {view && <dl className="dl-stats"><div><dt>Configuration status</dt><dd>{view.status}</dd></div><div><dt>Process revision</dt><dd>{view.context.processRevision.version}</dd></div><div><dt>Blueprint revision</dt><dd>{view.context.blueprintRevision.version}</dd></div><div><dt>Result retention</dt><dd>Binding only</dd></div></dl>}
    {supported && <form className="dl-case-form" onSubmit={event => void evaluate(event)}><div className="field"><label htmlFor="case-budget">Incremental cost limit (USD)</label><input id="case-budget" type="number" inputMode="decimal" min="0" max={Number.MAX_SAFE_INTEGER / 100} step="0.01" required value={budget} onChange={event => setBudget(event.target.value)} aria-describedby="case-budget-boundary" /></div>
      <p id="case-budget-boundary" className="dl-muted">Supported binding only. Incremental cost is separate from cash required.</p>
      <div className="dl-actions"><button type="submit" className="button button-primary" disabled={authorization !== 'isolated-ready' || !budgetValid || loading} aria-describedby="case-authorization"><Calculator size={16} aria-hidden="true" />Evaluate case</button>{!budgetValid && <span role="status">A finite, nonnegative budget is required.</span>}</div>
    </form>}
    {changedBudget && supported && <p role="status">Budget changed / previous result is stale and hidden. Server evaluation is required.</p>}
    {supported && !view?.result && <p className="dl-muted">The read endpoint exposes binding status and budget only. Scenario inputs, evaluator details and metrics are not returned until evaluation.</p>}
    {result && <section className="dl-section" aria-label="Bound case results"><div className="dl-heading"><h3>{result.inputSnapshot.title}</h3><Badge tone="warning">Synthetic projection / not observed</Badge></div>
      <dl className="dl-stats"><div><dt>Configuration</dt><dd>{result.configuration.id} v{result.configuration.version}</dd></div><div><dt>Evaluator</dt><dd>{result.evaluator.id} v{result.evaluator.version}</dd></div><div><dt>Demand lines</dt><dd>{result.inputSnapshot.demand.length}</dd></div><div><dt>Alternatives</dt><dd>{result.evaluations.length}</dd></div></dl>
      <div className="dl-candidates" aria-label="Case alternatives">{result.evaluations.map(plan => <button type="button" className="dl-candidate" key={plan.planId} aria-pressed={selectedId === plan.planId} onClick={() => setSelectedId(plan.planId)}><strong>{plan.label}</strong><span>{displayMoney(plan.incrementalCost)} incremental / {number(plan.onTimeQuantity)} on time</span><span>{plan.eligible ? 'Eligible under configured rules' : 'Ineligible'} / {plan.withinBudget ? 'Within budget' : 'Over budget'}</span><span>{plan.planId === recommended?.planId ? 'Recommended' : 'Alternative'}{plan.planId === selectedId ? ' / Selected for inspection' : ''}</span></button>)}</div>
      <ComparisonTable rows={[
        { label: 'Alternative', values: [original, selected, recommended].map(plan => plan?.label ?? 'Not selected') },
        { label: 'On-time items', values: [original, selected, recommended].map(plan => number(plan?.onTimeQuantity)) },
        { label: 'Late items', values: [original, selected, recommended].map(plan => number(plan?.lateQuantity)) },
        { label: 'Incremental cost (USD)', values: [original, selected, recommended].map(plan => plan ? displayMoney(plan.incrementalCost) : 'Unknown') },
        { label: 'Cash required (USD)', values: [original, selected, recommended].map(plan => plan ? displayMoney(plan.cashRequired) : 'Unknown') },
        { label: 'Remaining order value (USD)', values: [original, selected, recommended].map(plan => plan ? displayMoney(plan.orderValueRemaining) : 'Unknown') },
      ]} />
      {selected && <section aria-label="Selected case risk"><h3>Selected alternative / risks</h3><TextList items={selected.reasons} /><p>{selected.eligible && selected.withinBudget ? 'Configured constraints pass; this is not approval or an action.' : 'This alternative is not eligible for action.'}</p></section>}
      <details className="dl-disclosure"><summary>Pinned inputs, provenance and assumptions</summary><p>Scenario: {result.scenario.id} v{result.scenario.version} / {result.evaluatedAt}</p><p className="dl-hash">Input: {result.scenario.inputHash}</p><TextList items={result.inputSnapshot.assumptions} /><pre>{JSON.stringify({ inputSnapshot: result.inputSnapshot, provenance: result.provenance }, null, 2)}</pre></details>
      <button type="button" className="button button-secondary dl-export" onClick={() => exportAnalysis(blueprint.name, { mode: 'process', activity: 'case-evaluation', context: result.context, result, selection: selected ? { purpose: 'inspection-only', planId: selected.planId } : null, persistence: 'binding-only' })}><Download size={16} aria-hidden="true" />Export proposed case analysis</button>
    </section>}
  </section>
}

function ScopedDecisionLab(props: DecisionLabViewProps) {
  const [sampleOpen, setSampleOpen] = useState(false)
  const [reviewsOpen, setReviewsOpen] = useState(false)
  const [activity, setActivity] = useState<'design' | 'case' | 'credits'>('design')
  const [caseVisited, setCaseVisited] = useState(false)
  const [creditsVisited, setCreditsVisited] = useState(false)
  const { blueprint, process } = props
  const tabKeys = ['design', 'case', 'credits'] as const
  return <section className="decision-lab" aria-label="Decision Lab">
    <header className="dl-heading"><div><h2>Decision Lab</h2><p>{blueprint.name} / blueprint v{blueprint.version}</p></div><Badge tone="accent">Analysis only</Badge></header>
    <p className="dl-context">{process ? `${process.name} / process v${process.version}` : 'Unbound blueprint / no process case configuration'}</p>
    <div className="dl-tabs" role="tablist" aria-label="Decision Lab activities">{tabKeys.map((key, index) => <button type="button" id={`dl-tab-${key}`} key={key} role="tab" aria-selected={activity === key} aria-controls={`dl-panel-${key}`} tabIndex={activity === key ? 0 : -1} onClick={() => { setActivity(key); if (key === 'case') setCaseVisited(true); if (key === 'credits') setCreditsVisited(true) }} onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabKeys.length - 1 : event.key === 'ArrowRight' ? (index + 1) % tabKeys.length : (index - 1 + tabKeys.length) % tabKeys.length
      const next = tabKeys[nextIndex]
      setActivity(next); if (next === 'case') setCaseVisited(true); if (next === 'credits') setCreditsVisited(true)
      event.currentTarget.parentElement?.querySelectorAll('button')[nextIndex]?.focus()
    }}>{key === 'design' ? <GitBranch size={16} aria-hidden="true" /> : key === 'case' ? <Calculator size={16} aria-hidden="true" /> : <FlaskConical size={16} aria-hidden="true" />}{key === 'design' ? 'Process Design' : key === 'case' ? 'Case Evaluation' : 'Credits & ROI'}</button>)}</div>
    <div id="dl-panel-design" role="tabpanel" aria-labelledby="dl-tab-design" hidden={activity !== 'design'}><DesignActivity {...props} /></div>
    <div id="dl-panel-case" role="tabpanel" aria-labelledby="dl-tab-case" hidden={activity !== 'case'}>{caseVisited && <CaseActivity {...props} />}</div>
    <div id="dl-panel-credits" role="tabpanel" aria-labelledby="dl-tab-credits" hidden={activity !== 'credits'}>{creditsVisited && <CreditSimulationPanel blueprint={blueprint} inputs={props.creditInputs} onInputsChange={props.onCreditInputsChange} />}</div>
    {process && <section className="dl-section" aria-label="Process review workspace">
      <button type="button" className="button button-secondary" aria-expanded={reviewsOpen} aria-controls="dl-process-reviews" onClick={() => setReviewsOpen(value => !value)}><ShieldCheck size={16} aria-hidden="true" />Process reviews</button>
      {reviewsOpen && <div id="dl-process-reviews"><ReviewQueueView process={process} blueprint={blueprint} /></div>}
    </section>}
    <div className="dl-actions dl-sample-entry"><button type="button" className="button button-secondary" onClick={() => setSampleOpen(true)}><FlaskConical size={16} aria-hidden="true" />Open synthetic comparison</button><span className="dl-muted">Separate sample / not attached to this process</span></div>
    {sampleOpen && <SyntheticComparison onClose={() => setSampleOpen(false)} />}
  </section>
}

export function DecisionLabView(props: DecisionLabViewProps) {
  return <ScopedDecisionLab key={JSON.stringify({ blueprint: props.blueprint, process: props.process ?? null })} {...props} />
}