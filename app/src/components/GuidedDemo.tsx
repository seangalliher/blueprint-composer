import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, CheckCircle2, CircleAlert, ClipboardList, Compass, Download, FileText, Flag, GitBranch, LoaderCircle, Play, Presentation, RotateCcw, ShieldCheck, Target, Workflow } from 'lucide-react'
import { buildDemoHandoff, createGuidedDemo, demoCatalog, demoRequestSchema, demoStages, simulateDemoRequest, type DemoCase, type DemoOrder, type DemoRun, type DemoStageId } from '../domain/guided-demo'
import { requireValidBlueprint } from '../domain/blueprint'
import { buildBlueprintReport } from '../domain/report'
import { createSampleOutcomeScorecard, formatOutcomeValue } from '../domain/outcome-visuals'
import type { EvidenceSource, ProcessNodeEdits } from '../domain/contracts'
import { buildStudioDraftPlan, type StudioDraftPlan } from '../domain/studio-draft'
import { Badge, IconButton, KindIcon, Modal } from '../ui/Controls'
import { downloadText, errorMessage, updateProcessNode } from '../ui/workbench'
import { DEFAULT_CREDIT_SIMULATION_INPUTS, type CreditSimulationInputs } from '../domain/credit-simulation'
import { BlueprintCanvas } from './BlueprintCanvas'
import { CreditSimulationPanel } from './CreditSimulationPanel'
import { NodeInspector } from './NodeInspector'
import './GuidedDemo.css'

const SampleOutcomeContent = lazy(() => import('./OutcomeCharts').then(module => ({ default: module.SampleOutcomeContent })).catch(() => ({ default: DemoOutcomeFallback })))
const stageIcons = { catalog: BookOpen, requirements: ClipboardList, blueprint: GitBranch, workflow: Workflow, simulation: Play, outcomes: Target }
const cases: { id: DemoCase; label: string }[] = [{ id: 'normal', label: 'Normal request' }, { id: 'missing', label: 'Missing information' }, { id: 'rejected', label: 'Rejected approval' }, { id: 'repeat', label: 'Repeat request' }]

function DemoOutcomeFallback() {
  const sample = createSampleOutcomeScorecard()
  return <section className="demo-outcome-fallback" aria-label="Illustrative outcome summary"><Badge tone="warning">Synthetic / not pilot results</Badge><p role="status">Charts could not be loaded. The same illustrative sample values are shown below.</p><dl>{sample.data.metrics.map(metric => <div key={metric.id}><dt>{metric.label}</dt><dd>{formatOutcomeValue(metric.result, metric.unit)}<small>Sample baseline: {formatOutcomeValue(metric.baseline, metric.unit)} / target: {formatOutcomeValue(metric.target, metric.unit)}</small></dd></div>)}</dl><p>Ten invented cases: 8 succeeded, 1 failed and 1 denied. Realized ROI is not measured. The sample is included in the demo pack.</p></section>
}

export default function GuidedDemo({ onExit }: { onExit: () => void }) {
  const [demo, setDemo] = useState(createGuidedDemo)
  const [quantity, setQuantity] = useState('1')
  const [stageId, setStageId] = useState<DemoStageId>('catalog')
  const [mode, setMode] = useState<'guided' | 'presenter'>('guided')
  const [generated, setGenerated] = useState(false)
  const [plan, setPlan] = useState<StudioDraftPlan>()
  const [nodeId, setNodeId] = useState('demo-interpret')
  const [source, setSource] = useState<EvidenceSource>()
  const [scenario, setScenario] = useState<DemoCase>('normal')
  const [creditInputs, setCreditInputs] = useState<CreditSimulationInputs>(DEFAULT_CREDIT_SIMULATION_INPUTS)
  const [order, setOrder] = useState<DemoOrder | null>(null)
  const [run, setRun] = useState<DemoRun | null>(null)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [resetOpen, setResetOpen] = useState(false)
  const [pendingEdits, setPendingEdits] = useState(false)
  const [finished, setFinished] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const journey = useRef<HTMLElement>(null)
  const stageIndex = demoStages.findIndex(stage => stage.id === stageId)
  const stage = demoStages[stageIndex]
  const StageIcon = stageIcons[stageId]
  const node = demo.blueprint.nodes.find(entry => entry.id === nodeId) ?? demo.blueprint.nodes[1]
  const enteredRequest = demoRequestSchema.safeParse({ ...demo.request, quantity: Number(quantity) })
  const requestChanged = !enteredRequest.success || enteredRequest.data.quantity !== demo.request.quantity

  useEffect(() => {
    const strip = journey.current
    const active = strip?.querySelector<HTMLButtonElement>('[aria-current="step"]')
    if (strip && active && strip.scrollWidth > strip.clientWidth) {
      const container = strip.getBoundingClientRect()
      const button = active.getBoundingClientRect()
      strip.scrollLeft += button.left - container.left - (strip.clientWidth - button.width) / 2
    }
  }, [stageId])

  function moveTo(next: DemoStageId) {
    if (stageId === 'blueprint' && pendingEdits && next !== 'blueprint') {
      setError('Apply or reset unapplied step edits before leaving the blueprint. Your edits are still in the inspector.')
      return
    }
    if (demoStages.findIndex(entry => entry.id === next) > 1 && (!generated || requestChanged)) {
      setStageId('requirements')
      setNotice('Build the demo blueprint from the current request before continuing.')
    } else {
      if (next === 'workflow' || next === 'simulation') {
        try { setPlan(buildStudioDraftPlan(demo.process, demo.blueprint)) }
        catch (failure) { setError(errorMessage(failure)); return }
      }
      setStageId(next)
      setNotice(undefined)
      setError(undefined)
    }
    window.requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
  }

  function next() {
    if (stageId === 'requirements') {
      if (!enteredRequest.success) { setError('The example quantity must be a whole number from 1 to 10.'); return }
      const rebuild = !generated || requestChanged
      if (rebuild) {
        setDemo(createGuidedDemo(enteredRequest.data))
        setGenerated(true)
        setPlan(undefined)
        setRun(null)
        setOrder(null)
        setScenario('normal')
        setNodeId('demo-interpret')
      }
      setStageId('blueprint')
      setError(undefined)
      setNotice(rebuild ? 'Prepared demo blueprint loaded locally. No AI call or workspace save was made.' : 'Returned to your current demo blueprint. No rebuild or workspace save was made.')
      window.requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
    } else if (stageId === 'outcomes') {
      setFinished(true)
      setNotice('Tour completed. All demo edits and simulation records remain local to this tour.')
    } else moveTo(demoStages[stageIndex + 1].id)
  }

  function applyEdit(changes: ProcessNodeEdits) {
    try {
      const updated = updateProcessNode(demo.blueprint, node.id, changes)
      if (updated === demo.blueprint) return false
      requireValidBlueprint(updated)
      setDemo({ ...demo, blueprint: { ...updated, version: updated.version + 1 } })
      setPlan(undefined)
      setRun(null)
      setOrder(null)
      setScenario('normal')
      setFinished(false)
      setNotice(plan || run || order ? 'Demo revision updated. The previous demo plan and simulated results were cleared.' : 'Demo revision updated in this tour only. No workspace save was made.')
      setError(undefined)
      return true
    } catch (failure) { setError(errorMessage(failure)); return false }
  }

  function simulate() {
    if (!plan || plan.blueprintVersion !== demo.blueprint.version) { setError('Prepare a review plan for the current demo blueprint first.'); return }
    try {
      const result = simulateDemoRequest(demo.request, scenario, order)
      setRun(result)
      setOrder(result.order)
      setError(undefined)
    } catch (failure) { setError(errorMessage(failure)) }
  }

  function restart() {
    setDemo(createGuidedDemo())
    setQuantity('1')
    setStageId('catalog')
    setGenerated(false)
    setPlan(undefined)
    setNodeId('demo-interpret')
    setScenario('normal')
    setCreditInputs(DEFAULT_CREDIT_SIMULATION_INPUTS)
    setOrder(null)
    setRun(null)
    setSource(undefined)
    setError(undefined)
    setNotice(undefined)
    setFinished(false)
    setPendingEdits(false)
    setResetOpen(false)
    window.requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
  }

  function exportDemo() {
    try { downloadText('purchase-preparation-guided-demo.json', JSON.stringify(buildDemoHandoff(demo.blueprint, demo.process, demo.request, run), null, 2)) }
    catch (failure) { setError(errorMessage(failure)) }
  }

  function exportDemoReport() {
    try { downloadText('purchase-preparation-report.html', buildBlueprintReport(demo.blueprint, { generatedAt: new Date().toISOString() }), 'text/html;charset=utf-8') }
    catch (failure) { setError(errorMessage(failure)) }
  }

  return <section className={`guided-demo scroll-view demo-${mode}`} aria-labelledby="guided-demo-title">
    <header className="demo-header"><div><p className="eyebrow">Process Blueprint Composer / Guided demo</p><h2 id="guided-demo-title">Purchase order preparation</h2><p>Dynamics 365 Business Process Catalog / six stops / about five minutes</p></div><div className="demo-header-tools"><div className="demo-mode" role="group" aria-label="Demo mode"><button type="button" aria-pressed={mode === 'guided'} onClick={() => setMode('guided')}><Compass size={16} />Guided</button><button type="button" aria-pressed={mode === 'presenter'} onClick={() => setMode('presenter')}><Presentation size={16} />Presenter</button></div><IconButton label="Restart demo" onClick={() => setResetOpen(true)}><RotateCcw size={17} /></IconButton><button type="button" className="text-button" onClick={onExit}>Exit demo<ArrowUpRight size={15} /></button></div></header>
    <div className="demo-boundary"><ShieldCheck size={17} /><span>Public process references. Synthetic request and outcomes. No AI calls, ERP writes, publication or external communications.</span><Badge>Demo only</Badge></div>
    <div className="demo-layout">
      <nav ref={journey} className="demo-journey" aria-label="Demo steps"><ol>{demoStages.map((entry, index) => {
        const Icon = stageIcons[entry.id]
        return <li key={entry.id}><button type="button" aria-current={entry.id === stageId ? 'step' : undefined} onClick={() => moveTo(entry.id)}><span className="demo-step-number">{String(index + 1).padStart(2, '0')}</span><Icon size={17} /><span>{entry.label}</span></button></li>
      })}</ol><div className="demo-process-reference"><span>Catalog scenario</span><strong>{demoCatalog.scenarioId}</strong><span>Source to pay</span></div></nav>
      <div className="demo-stage"><header className="demo-stage-heading"><div className="eyebrow"><StageIcon size={15} /><span role="status">Step {stageIndex + 1} of {demoStages.length}</span></div><h3 ref={heading} tabIndex={-1}>{stage.title}</h3>{mode === 'guided' ? <p>{stage.prompt}</p> : <details className="demo-presenter-notes"><summary><Presentation size={15} />Presenter notes</summary><ul>{stage.notes.map(note => <li key={note}>{note}</li>)}</ul></details>}</header>
        {notice && <p className="demo-notice" role="status"><Check size={15} />{notice}</p>}
        {error && <p className="inline-alert" role="alert"><CircleAlert size={16} />{error}</p>}
        {stageId === 'catalog' && <div className="demo-catalog">
          <p className="demo-plan-boundary">Process Blueprint Composer is process-agnostic: upload any SOP (.txt, .md, .pdf, or .docx), import a catalog workbook, or start from any of the 16 October 2026 Dynamics 365 BPC templates. This tour walks through one concrete purchase-order example.</p>
          <div className="demo-catalog-path">{demoCatalog.hierarchy.map((entry, index) => <span key={entry}>{index > 0 && <ArrowRight size={13} />}{entry}</span>)}</div>
          <div className="demo-catalog-entry"><BookOpen size={26} /><div><span className="mono">{demoCatalog.scenarioId}</span><h4>{demoCatalog.title}</h4><p>{demoCatalog.release}</p></div><Badge tone="success">Selected process</Badge></div>
          <table className="demo-reference-table"><caption>Documented system-process references</caption><thead><tr><th>Catalog ID</th><th>Documented title</th></tr></thead><tbody>{demoCatalog.systemProcesses.map(entry => <tr key={entry.id}><td className="mono">{entry.id}</td><td>{entry.label}</td></tr>)}</tbody></table>
          <div className="demo-source-links"><a href={demoCatalog.catalogUrl} target="_blank" rel="noopener noreferrer"><BookOpen size={16} />Business Process Catalog<ArrowUpRight size={14} /></a><a href={demoCatalog.procedureUrl} target="_blank" rel="noopener noreferrer"><FileText size={16} />Microsoft Learn procedure<ArrowUpRight size={14} /></a></div>
          <details className="demo-source-caveat"><summary>Source association and scope</summary><p>{demoCatalog.association}</p><p>Scope: prepare a header and line for review. Confirmation, vendor dispatch, receipt, invoicing and posting are outside this example.</p></details>
        </div>}
        {stageId === 'requirements' && <div className="demo-requirements">
          <section aria-labelledby="demo-procedure-title"><div className="demo-subheading"><FileText size={17} /><h4 id="demo-procedure-title">Documented procedure</h4><Badge>Public reference</Badge></div><ol className="demo-procedure"><li>Create the purchase-order header and choose a vendor.</li><li>Review vendor defaults and delivery details.</li><li>Add the item, quantity and required dimensions.</li><li>Review totals calculated by Dynamics 365.</li></ol><button type="button" className="text-button" onClick={() => setSource(demo.blueprint.sources.find(entry => entry.id === 'demo-procedure'))}>Inspect source summary<ArrowRight size={14} /></button>
            <div className="demo-subheading demo-control-heading"><ShieldCheck size={17} /><h4>Proposed controls</h4><Badge tone="warning">Synthetic policy</Badge></div><ul className="demo-policy"><li>Stop when required information is missing.</li><li>Require approval before creating anything.</li><li>Check the case reference before a retry.</li><li>Read the result back independently.</li></ul>
          </section>
          <section className="demo-request" aria-labelledby="demo-request-title"><div className="demo-subheading"><ClipboardList size={17} /><h4 id="demo-request-title">Example request</h4><Badge tone="warning">Synthetic</Badge></div><dl><div><dt>Reference</dt><dd className="mono">{demo.request.reference}</dd></div><div><dt>Company</dt><dd>{demo.request.company}</dd></div><div><dt>Vendor</dt><dd>{demo.request.vendor}</dd></div><div><dt>Item / color</dt><dd>{demo.request.item} / {demo.request.color}</dd></div><div><dt>Site / warehouse</dt><dd>{demo.request.site} / {demo.request.warehouse}</dd></div></dl><label className="field">Quantity (ea)<input type="number" min={1} max={10} step={1} value={quantity} aria-invalid={!enteredRequest.success} aria-describedby={!enteredRequest.success ? 'demo-quantity-error' : undefined} onChange={event => { setQuantity(event.target.value); setFinished(false) }} /></label>{!enteredRequest.success && <p id="demo-quantity-error" className="demo-input-error" role="alert">Enter a whole number from 1 to 10.</p>}<p>Example identifiers only. Live master data, prices and totals are not inferred.</p>{requestChanged && generated && <p className="demo-notice">Rebuilding replaces only this tour's blueprint and clears its simulated records.</p>}</section>
        </div>}
        {stageId === 'blueprint' && <><div className="demo-artifact-meta"><Badge>Prepared demo blueprint v{demo.blueprint.version}</Badge><span>{demo.blueprint.nodes.length} steps / 2 agents / 4 source references</span><span>Not saved to workspace</span><button type="button" className="text-button" onClick={exportDemoReport}><FileText size={14} />Download HTML report</button></div><div className="demo-blueprint"><BlueprintCanvas blueprint={demo.blueprint} selectedId={node.id} onSelect={setNodeId} /><NodeInspector blueprint={demo.blueprint} node={node} onApply={applyEdit} onSource={id => setSource(demo.blueprint.sources.find(entry => entry.id === id))} disabled={false} onPendingChange={setPendingEdits} editHint="Apply edits to update this tour's demo revision. Nothing is saved to the workspace; Restart restores the prepared example." /></div></>}
        {stageId === 'workflow' && plan && <div className="demo-workflow"><div className="demo-artifact-meta"><Badge>Compiled locally</Badge><span>Copilot Studio / GitHub Copilot harness</span><span>Not created or published</span></div><ol className="demo-native-plan"><li><Play size={20} /><div><strong>Manual start</strong><p>{plan.inputName}</p></div></li>{plan.agents.map(agent => <li key={agent.sourceNodeId}><ArrowRight className="demo-plan-arrow" size={18} /><Workflow size={20} /><div><strong>{agent.name}</strong><p>{agent.model?.label} / {agent.model?.selection}</p><span>Tool-free review / structured output</span></div></li>)}</ol><p className="demo-plan-boundary">This is the application's real review-plan compiler. In the live workspace, the Copilot Studio MCP panel can validate, create, and read back this review draft in a Sandbox or Developer environment; this tour stays offline.</p><section className="demo-omitted" aria-label="Business bindings required"><h4>Business bindings still required</h4><ul>{plan.unconfiguredNodeIds.map(id => { const step = demo.blueprint.nodes.find(entry => entry.id === id)!; return <li key={id}><KindIcon kind={step.kind} size={16} /><span>{step.label}</span><Badge>Unconfigured</Badge></li> })}</ul></section><p className="demo-plan-boundary">Model availability, connections, human approval, runtime schemas and action permissions must be verified in the target before real execution.</p><button type="button" className="button button-secondary" onClick={exportDemo}><Download size={16} />Download demo pack</button></div>}
        {stageId === 'simulation' && <div className="demo-simulation"><div className="demo-artifact-meta"><Badge tone="warning">Deterministic simulation</Badge><span>Proposed business process / not a native workflow run</span></div><div className="demo-case-controls" role="group" aria-label="Simulation case">{cases.map(entry => <button key={entry.id} type="button" aria-pressed={scenario === entry.id} disabled={entry.id === 'repeat' && !order} onClick={() => { setScenario(entry.id); setRun(null) }}>{entry.label}</button>)}</div><div className="demo-simulation-actions"><button type="button" className="button button-primary" onClick={simulate}><Play size={16} />Simulate request</button><button type="button" className="text-button" disabled={!order && !run} onClick={() => { setOrder(null); setRun(null); setScenario('normal'); setError(undefined); setNotice('Example records cleared. The current demo blueprint and model choices are unchanged.') }}><RotateCcw size={15} />Clear example records</button></div><p className="demo-plan-boundary">The normal case uses simulated approval. Repeat becomes available after an example order exists. No network or AI call is made.</p>{run && <>
          <div className="demo-run-summary" role="status"><Badge tone={run.state === 'prepared' || run.state === 'already-exists' ? 'success' : 'warning'}>Simulated: {run.state}</Badge><span>{run.createdRecords} example records created</span><span>ERP writes: 0</span></div>
          <ol className="demo-run-trace">{run.trace.map(entry => <li key={entry.nodeId}><span className={`demo-trace-mark trace-${entry.state}`}>{entry.state === 'passed' ? <CheckCircle2 size={18} /> : entry.state === 'stopped' ? <CircleAlert size={18} /> : <ArrowRight size={18} />}</span><div><strong>{demo.blueprint.nodes.find(step => step.id === entry.nodeId)?.label}</strong><p>{entry.detail}</p></div><span>{entry.state}</span></li>)}</ol>
          {run.order && <section className="demo-readback" aria-label="Simulated order read-back"><h4>Example order {run.order.id}</h4><dl><div><dt>Header / line count</dt><dd>1 / 1</dd></div><div><dt>Vendor / item / color</dt><dd>{run.order.request.vendor} / {run.order.request.item} / {run.order.request.color}</dd></div><div><dt>Quantity</dt><dd>{run.order.request.quantity} ea</dd></div><div><dt>Native totals</dt><dd>Unverified</dd></div></dl></section>}
        </>}
        <CreditSimulationPanel blueprint={demo.blueprint} selectedPath={scenario} inputs={creditInputs} onInputsChange={setCreditInputs} variant="full" />
        </div>}
        {stageId === 'outcomes' && <div className="demo-outcomes"><CreditSimulationPanel blueprint={demo.blueprint} inputs={creditInputs} onInputsChange={setCreditInputs} variant="summary" /><p className="demo-plan-boundary">Ten illustrative cases, separate from the single-request simulation. No measured pilot result or savings claim.</p><Suspense fallback={<p role="status"><LoaderCircle size={16} className="spin" />Loading illustrative scorecard</p>}><SampleOutcomeContent /></Suspense><div className="demo-finish"><Flag size={20} /><div><h4>{finished ? 'Tour completed' : 'From documented process to reviewable outcomes'}</h4><p>Source-linked blueprint, explicit model choices, a compiled review plan, and observable refusal paths. Real rollout still needs bindings, tests and business review.</p></div><button type="button" className="button button-secondary" onClick={exportDemo}><Download size={16} />Download demo pack</button></div></div>}
        <div className="demo-takeaway"><span>Key point</span><p>{stage.takeaway}</p></div>
      </div>
    </div>
    <footer className="demo-footer"><button type="button" className="button button-secondary" disabled={stageIndex === 0} onClick={() => moveTo(demoStages[stageIndex - 1].id)}><ArrowLeft size={16} />Back</button><div className="demo-progress" role="progressbar" aria-label={`Tour progress: step ${stageIndex + 1} of ${demoStages.length}`} aria-valuemin={1} aria-valuemax={demoStages.length} aria-valuenow={stageIndex + 1} aria-valuetext={`Step ${stageIndex + 1} of ${demoStages.length}`}><span style={{ width: `${(stageIndex + 1) / demoStages.length * 100}%` }} /></div>{finished && stageId === 'outcomes' ? <button type="button" className="button button-primary" onClick={onExit}><Check size={16} />Return to workspace</button> : <button type="button" className="button button-primary" disabled={stageId === 'requirements' && !enteredRequest.success} onClick={next}>{stageId === 'requirements' && generated && !requestChanged ? 'Return to demo blueprint' : stage.next}<ArrowRight size={16} /></button>}</footer>
    {source && <Modal title="Demo source reference" titleId="demo-source-title" onClose={() => setSource(undefined)}><div className="modal-body"><Badge tone={source.provenance === 'synthetic' ? 'warning' : 'neutral'}>{source.provenance}</Badge><h3>{source.title}</h3><p className="demo-source-text">{source.text}</p>{source.url && <a className="text-button" href={source.url} target="_blank" rel="noopener noreferrer">Open public reference<ArrowUpRight size={15} /></a>}</div></Modal>}
    {resetOpen && <Modal title="Restart guided demo?" titleId="demo-reset-title" onClose={() => setResetOpen(false)}><div className="modal-body"><p>Reset this tour's inputs, blueprint edits and simulated records. Saved processes, plans, history and native workflows will not change.</p></div><footer className="modal-footer"><button type="button" className="button button-secondary" onClick={() => setResetOpen(false)}>Keep exploring</button><button type="button" className="button button-primary" onClick={restart}><RotateCcw size={15} />Restart tour</button></footer></Modal>}
  </section>
}