import { useEffect, useState, type MouseEvent } from 'react'
import { ArrowRight, CircleAlert, Clock3, Compass, FilePenLine, FlaskConical, GitBranch, History, ListTree, Pin, PinOff, RefreshCw, ShieldCheck, Target, Workflow } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { canonicalDecisionJson } from '../domain/decision-lab'
import { outcomePlanSchema, outcomeScopeKey, type OutcomePlanHistory } from '../domain/outcomes'
import { buildHomeSummary, pinnedWorkLimit, processHomeContext, recentWorkForHome, workKey, type HomeAttention, type RecentWork } from '../ui/home'
import { navigationSearch, resolveRevision, type NavigationContext } from '../ui/navigation'
import { dateTime, errorMessage } from '../ui/workbench'
import { Badge, IconButton } from '../ui/Controls'
import { loadProcessHistory, resolveProcessWorkflow, type ProcessCatalogWorkspace, type ProcessHistory } from '../ui/process-catalog-helpers'
import { formatOutcomeValue, hasOutcomePlanChanges, loadOutcomePlanHistory, type OutcomeSession } from '../ui/outcome-scorecard-helpers'
import './HomeView.css'

export type HomeSessionTask = { id: string; title: string; detail: string; open: () => void }
export type HomeViewProps = {
  processes: ManagedProcess[]; blueprints: Blueprint[]; processRevisions: ManagedProcess[]; blueprintRevisions: Blueprint[]
  catalog: ProcessCatalogWorkspace; blueprintLoaded: boolean; blueprintLoading: boolean; blueprintError: string | null
  recent: RecentWork[]; recentError?: string; sessionTasks: HomeSessionTask[]
  outcomes?: Record<string, OutcomeSession>; onOpenOutcomeScorecard?: (blueprint: Blueprint, process: ManagedProcess) => void
  onOpenSampleScorecard?: () => void
  onOpenDemo?: () => void
  onNavigate: (context: NavigationContext) => void; onPin: (key: string) => void; onClearRecent: () => void; onRefresh: () => void
}
type HistoryResult = { process: ManagedProcess; data?: ProcessHistory; error?: string }
type PlanResult = { key: string; data?: OutcomePlanHistory; error?: string }

import { ProcessGuide } from './ProcessGuide'

export function HomeView({ processes, blueprints, processRevisions, blueprintRevisions, catalog, blueprintLoaded, blueprintLoading, blueprintError, recent, recentError, sessionTasks, outcomes = {}, onOpenOutcomeScorecard, onOpenSampleScorecard, onOpenDemo, onNavigate, onPin, onClearRecent, onRefresh }: HomeViewProps) {
  const [workList, setWorkList] = useState<'recent' | 'pinned'>('recent')
  const [history, setHistory] = useState<{ key: string; loading: boolean; results: HistoryResult[] }>({ key: '', loading: true, results: [] })
  const [plans, setPlans] = useState<{ key: string; loading: boolean; results: PlanResult[] }>({ key: '', loading: true, results: [] })
  const historyKey = JSON.stringify(processes.slice(0, 20).map(process => [process.id, process.version]))
  const planKey = JSON.stringify(processes.slice(0, 20).map(process => [process.id, process.version, process.blueprintId, blueprints.find(blueprint => blueprint.id === process.blueprintId)?.version]))
  const summary = buildHomeSummary(processes, blueprints)
  const snapshotKnown = catalog.loaded && blueprintLoaded
  const refreshing = catalog.loading || blueprintLoading
  const stale = !!catalog.error || !!blueprintError
  const snapshotLabel = stale ? snapshotKnown ? 'Last successful workspace snapshot' : catalog.loaded || blueprintLoaded ? 'Partial workspace snapshot' : 'Workspace unavailable'
    : refreshing ? 'Refreshing workspace' : 'Workspace overview'
  const pinCount = recent.filter(entry => entry.pinned).length
  const shownWork = workList === 'recent' ? recentWorkForHome(recent)
    : recent.filter(entry => entry.pinned).sort((left, right) => Date.parse(right.visitedAt) - Date.parse(left.visitedAt))

  useEffect(() => {
    if (!catalog.loaded || catalog.loading || catalog.error) return
    const controller = new AbortController()
    // oxlint-disable-next-line react/set-state-in-effect -- marks this history as loading before its abortable request starts
    setHistory({ key: historyKey, loading: true, results: [] })
    void Promise.all(processes.slice(0, 20).map(async process => {
      try {
        const data = await loadProcessHistory(process.id, 1, controller.signal)
        for (const job of data.jobs) navigationSearch({ view: 'workflows', process: { id: job.processId, version: job.processVersion }, blueprint: { id: job.blueprintId, version: job.blueprintVersion } })
        return { process, data }
      }
      catch (error) { return { process, error: errorMessage(error) } }
    })).then(results => {
      if (!controller.signal.aborted) setHistory({ key: historyKey, loading: false, results })
    })
    return () => controller.abort()
  }, [processes, historyKey, catalog.loaded, catalog.loading, catalog.error])

  useEffect(() => {
    if (!snapshotKnown || refreshing || stale) return
    const controller = new AbortController()
    // oxlint-disable-next-line react/set-state-in-effect -- marks these plans as loading before their abortable requests start
    setPlans({ key: planKey, loading: true, results: [] })
    void Promise.all(processes.slice(0, 20).flatMap(process => {
      const blueprint = blueprints.find(blueprint => blueprint.id === process.blueprintId)
      if (!blueprint) return []
      const key = outcomeScopeKey(process.id, process.version, blueprint.id, blueprint.version)
      return [loadOutcomePlanHistory(process, blueprint, controller.signal).then(data => ({ key, data })).catch(error => ({ key, error: errorMessage(error) }))]
    })).then(results => { if (!controller.signal.aborted) setPlans({ key: planKey, loading: false, results }) })
    return () => controller.abort()
  }, [processes, blueprints, planKey, snapshotKnown, refreshing, stale])

  const plansCurrent = plans.key === planKey && !plans.loading && !refreshing && !stale
  const planResults = plansCurrent ? plans.results : []
  const planFailures = planResults.filter(result => result.error)
  const historyCurrent = history.key === historyKey && !history.loading && !catalog.loading && !catalog.error
  const historyResults = historyCurrent ? history.results : []
  const historyFailures = historyResults.filter(result => result.error)
  const historyPartial = historyResults.some(result => result.data?.page?.hasMore || result.data && !result.data.page)
  const jobAttention: HomeAttention[] = historyResults.flatMap(result => {
    const latest = [...(result.data?.jobs ?? [])].sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))[0]
    if (!latest || latest.status === 'succeeded') return []
    return [{
      id: `${result.process.id}-${latest.id}`, title: latest.status === 'failed' ? 'Recorded draft job failed' : 'Recorded draft job unfinished',
      detail: `${result.process.name} / ${dateTime(latest.updatedAt)} / ${latest.stage}`,
      context: { view: 'workflows', process: { id: latest.processId, version: latest.processVersion }, blueprint: { id: latest.blueprintId, version: latest.blueprintVersion } },
      action: 'Inspect history',
    }]
  })
  const attention = [...jobAttention, ...(snapshotKnown ? summary.attention : [])]

  function follow(event: MouseEvent<HTMLAnchorElement>, context: NavigationContext) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onNavigate(context)
  }

  function workLabel(entry: RecentWork) {
    const process = resolveRevision(processRevisions, entry.context.process) ?? resolveRevision(processes, entry.context.process)
    const blueprint = resolveRevision(blueprintRevisions, entry.context.blueprint) ?? resolveRevision(blueprints, entry.context.blueprint)
    const workflow = resolveProcessWorkflow(process, blueprint, entry.context.workflow)
    if (entry.context.process) return workflow?.name ?? process?.name ?? `Revision not loaded: ${entry.context.process.id}`
    return blueprint?.name ?? `Revision not loaded: ${entry.context.blueprint!.id}`
  }

  const search = typeof window === 'undefined' ? '' : window.location.search
  const link = (context: NavigationContext) => navigationSearch(context, search)

  return <section className="home-view scroll-view" aria-labelledby="home-title">
    <header className="home-heading"><div><p className="eyebrow">Process workspace</p><h2 id="home-title">Home</h2><p>{snapshotLabel}{catalog.observedAt && <> / <time dateTime={catalog.observedAt}>{dateTime(catalog.observedAt)}</time></>}</p></div><div className="tool-group"><IconButton label="Refresh Home" disabled={refreshing} onClick={onRefresh}><RefreshCw size={18} className={refreshing ? 'spin' : ''} /></IconButton><ProcessGuide onRefresh={onRefresh} demo={onOpenDemo}/>{onOpenDemo && <button type="button" className="button button-secondary" onClick={onOpenDemo}><Compass size={16} />Start guided demo</button>}{onOpenSampleScorecard && <button type="button" className="button button-secondary" onClick={onOpenSampleScorecard}><FlaskConical size={16} />Sample scorecard</button>}<a className="button button-secondary" href={link({ view: 'processes' })} onClick={event => follow(event, { view: 'processes' })}><ListTree size={16} />Open processes</a></div></header>
    {catalog.error && <div className="inline-alert" role="alert"><CircleAlert size={17} /><span>Process catalog unavailable. {catalog.loaded ? 'Last loaded records may be stale.' : 'No process inventory has been loaded.'} {catalog.error}</span></div>}

    <dl className="home-metrics" aria-label="Saved workspace inventory">
      <div><dt><ListTree size={16} />Saved processes</dt><dd>{catalog.loaded ? summary.processCount : 'Unknown'}</dd></div>
      <div><dt><Workflow size={16} />Registered workflows</dt><dd>{catalog.loaded ? summary.workflowCount : 'Unknown'}<small>Unique linked identities / not active runs</small></dd></div>
      <div><dt><ShieldCheck size={16} />Reviewed blueprints</dt><dd>{blueprintLoaded ? summary.reviewedBlueprintCount : 'Unknown'}<small>Saved revisions / not business approval</small></dd></div>
      <div className="home-measurement-status"><dt><Target size={16} />Outcome measurement</dt><dd>Not connected<small>No measured portfolio results</small></dd></div>
    </dl>

    {sessionTasks.length > 0 && <section className="home-section home-unfinished" aria-labelledby="unfinished-title"><div className="home-section-heading"><h3 id="unfinished-title"><FilePenLine size={18} />Unfinished work <span className="count">{sessionTasks.length}</span></h3><span>Current session</span></div><ul className="home-session-list">{sessionTasks.map(task => <li key={task.id}><div><strong>{task.title}</strong><p>{task.detail}</p></div><button type="button" className="text-button" aria-label={`Resume ${task.title}`} onClick={task.open}>Resume<ArrowRight size={15} /></button></li>)}</ul></section>}

    <div className="home-work-grid">
      <section className="home-section" aria-labelledby="continue-title"><div className="home-section-heading"><h3 id="continue-title"><Clock3 size={18} />Continue working</h3><button type="button" className="text-button" disabled={!recent.some(entry => !entry.pinned) && !recentError} onClick={onClearRecent}>Clear recent</button></div><div className="home-work-controls"><div role="group" aria-label="Work list"><button type="button" aria-pressed={workList === 'recent'} onClick={() => setWorkList('recent')}>Recent</button><button type="button" aria-pressed={workList === 'pinned'} onClick={() => setWorkList('pinned')}>Pinned ({pinCount})</button></div><span>This browser</span></div>
        {recentError && <p className="home-data-note" role="alert">{recentError}</p>}
        {shownWork.length ? <ul className="home-work-list">{shownWork.map(entry => {
          const label = workLabel(entry)
          const view = entry.context.view === 'blueprint' ? 'Design' : entry.context.view === 'decision-lab' ? 'Decision Lab' : entry.context.view === 'workflow' ? 'Workflow' : entry.context.view === 'workflows' ? 'Workflows' : 'Process'
          return <li key={workKey(entry.context)}><GitBranch size={17} aria-hidden="true" /><div><a href={link(entry.context)} onClick={event => follow(event, entry.context)}>{label}</a><p>{view}{entry.context.process && ` / process v${entry.context.process.version}`}{entry.context.blueprint && ` / blueprint v${entry.context.blueprint.version}`}</p><time dateTime={entry.visitedAt}>{dateTime(entry.visitedAt)}</time></div><IconButton label={`${entry.pinned ? 'Unpin' : 'Pin'} ${label} / ${view}`} aria-pressed={entry.pinned} disabled={!entry.pinned && pinCount >= pinnedWorkLimit} onClick={() => onPin(workKey(entry.context))}>{entry.pinned ? <PinOff size={16} /> : <Pin size={16} />}</IconButton></li>
        })}</ul> : <div className="home-empty"><History size={25} /><p>{workList === 'pinned' ? 'No pinned work on this browser.' : 'No recent work on this browser.'}</p></div>}
        {pinCount >= pinnedWorkLimit && <p className="home-data-note">Eight contexts pinned. Pin limit reached.</p>}
      </section>

      <section className="home-section" aria-labelledby="attention-title"><div className="home-section-heading"><h3 id="attention-title"><CircleAlert size={18} />Needs attention</h3><span>{stale ? 'Last loaded catalog' : 'Recorded state'}</span></div>
        <div role="status">{!snapshotKnown && <p className="home-data-note">{refreshing ? 'Loading catalog and blueprint checks.' : 'Catalog checks unavailable.'}</p>}</div>
        {attention.length > 0 && <ul className="home-attention-list">{attention.slice(0, 12).map(item => <li key={item.id}><div><strong>{item.title}</strong><p>{item.detail}</p></div><a className="text-button" href={link(item.context)} onClick={event => follow(event, item.context)}>{item.action}<ArrowRight size={14} /></a></li>)}</ul>}
        {snapshotKnown && !attention.length && <p className="home-data-note">No review or source-version issues in the loaded catalog.</p>}
        {attention.length > 12 && <p className="home-data-note">12 of {attention.length} recorded items shown.</p>}
        <div className="home-history-status" role="status"><History size={15} /><span>{historyCurrent ? `Generation history: ${historyResults.filter(result => result.data).length} of ${processes.length} processes checked.` : catalog.error ? 'Generation history is unknown while the catalog is unavailable.' : 'Generation history checks pending.'}{historyPartial || processes.length > 20 ? ' Limited coverage; older jobs or additional processes are not included.' : ''}</span></div>
        <div role="alert">{historyFailures.length > 0 && <p className="home-data-note">History unavailable for {historyFailures.length} of {processes.length} processes.</p>}</div>
        {historyFailures.length > 0 && <ul className="home-history-errors">{historyFailures.map(result => <li key={result.process.id}>{result.process.name}: {result.error}</li>)}</ul>}
        <p className="home-data-note">Outcome baseline and telemetry are not connected.</p>
      </section>
    </div>

    <section className="home-section home-outcomes" aria-labelledby="outcomes-title"><div className="home-section-heading"><h3 id="outcomes-title"><Target size={18} />Process outcomes</h3><Badge tone="warning">Goals / not measured results</Badge></div>
      <p className="home-data-note" role="status" aria-label="Saved measurement plan status">{plansCurrent ? `Saved measurement plans: ${planResults.filter(result => result.data).length} of ${processes.length} processes checked.` : stale ? 'Saved measurement plan status is unknown while the workspace is unavailable.' : 'Checking saved measurement plans.'}{processes.length > 20 ? ' Limited coverage; additional processes are not checked on Home.' : ''}</p>
      {planFailures.length > 0 && <p className="home-data-note" role="alert">Saved plans unavailable for {planFailures.length} of {processes.length} processes. No missing baseline was inferred.</p>}
      {catalog.loaded && processes.length ? <div className="home-outcome-list">{processes.map(process => {
        const blueprint = blueprints.find(candidate => candidate.id === process.blueprintId)
        const processContext = processHomeContext(process, blueprint)
        const designContext = processHomeContext(process, blueprint, 'decision-lab')
        const session = blueprint ? outcomes[outcomeScopeKey(process.id, process.version, blueprint.id, blueprint.version)] : undefined
        const loaded = blueprint ? planResults.find(result => result.key === outcomeScopeKey(process.id, process.version, blueprint.id, blueprint.version)) : undefined
        const saved = loaded?.data?.current
        const useSession = session && (hasOutcomePlanChanges(session) || session.pendingSave || session.savedRevision && session.savedRevision.version >= (saved?.version ?? 0))
        const plan = outcomePlanSchema.safeParse(useSession ? session.plan : saved?.plan)
        const primary = plan.success ? plan.data.metrics[0] : undefined
        const shownRevision = useSession ? session.savedRevision : saved
        const savedLabel = plan.success && shownRevision && canonicalDecisionJson(plan.data) === canonicalDecisionJson(shownRevision.plan) ? `Saved plan v${shownRevision.version} / local draft` : 'Unsaved plan'
        const baselineStatus = useSession ? 'Draft incomplete' : !blueprint ? 'Blueprint unavailable' : loaded?.error ? 'Unavailable' : loaded?.data ? 'Not recorded' : plansCurrent ? 'Not checked' : 'Unknown'
        const preview = !stale && !refreshing && primary && useSession ? session?.preview : undefined
        const imported = preview?.metrics.find(metric => metric.id === primary?.id)
        return <article className="home-outcome-row" key={process.id} aria-label={`${process.name} outcome`}><div className="home-outcome-goal"><h4><a href={link(processContext)} onClick={event => follow(event, processContext)}>{process.name}</a></h4><p>{primary?.label ?? process.outcome.metric}</p><span>{process.ownerRole} / {process.outcome.direction === 'reduce' ? 'Reduce' : process.outcome.direction === 'increase' ? 'Increase' : 'Maintain'} / process v{process.version}</span></div><dl><div><dt>{primary ? 'Proposed baseline' : 'Baseline'}</dt><dd>{primary ? formatOutcomeValue(primary.baseline, primary.unit) : baselineStatus}{primary && <><small>Target: {formatOutcomeValue(primary.target, primary.unit)} / review required</small><small>{savedLabel}</small></>}</dd></div><div><dt>{preview ? 'Imported mean' : 'Actual / trend'}</dt><dd>{preview && primary ? formatOutcomeValue(imported?.importedMean, primary.unit) : 'Not measured'}{preview && <small>Unverified / {imported?.measuredCases ?? 0} of {preview.coverage.cases} cases</small>}</dd></div><div><dt>Realized ROI</dt><dd>Not measured</dd></div></dl>{blueprint ? <div className="home-outcome-actions">{onOpenOutcomeScorecard && <button type="button" className="text-button" aria-label={`Outcome scorecard for ${process.name}`} disabled={refreshing || stale} onClick={() => onOpenOutcomeScorecard(blueprint, process)}><Target size={15} />Scorecard</button>}<a className="text-button" aria-label={`Decision Lab for ${process.name}`} href={link(designContext)} onClick={event => follow(event, designContext)}><FlaskConical size={15} />Decision Lab</a></div> : <span className="home-data-note">Blueprint unavailable</span>}</article>
      })}</div> : <p className="home-data-note">{catalog.loaded ? 'No saved processes.' : 'Process outcomes unavailable until the catalog loads.'}</p>}
    </section>

    <section className="home-section home-value" aria-labelledby="business-value-title"><div className="home-section-heading"><h3 id="business-value-title">Business value</h3><span>Portfolio</span></div><dl><div><dt>Projected value</dt><dd>No portfolio forecast<p>Scenario estimates remain separate from measured results.</p></dd></div><div><dt>Measured value</dt><dd>Not measured<p>Total cost, cost per successful outcome and savings require correlated case evidence and a reviewed baseline.</p></dd></div></dl></section>
  </section>
}