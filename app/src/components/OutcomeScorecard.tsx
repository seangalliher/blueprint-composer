/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { CircleAlert, Download, FileJson, FlaskConical, History, LoaderCircle, Plus, RefreshCw, Save, Target, Trash2, Upload, X } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import { canonicalDecisionJson, hashDecisionValue, type DecisionContext, type MeasurementUnit } from '../domain/decision-lab'
import { outcomeImportSchema, outcomePlanSaveResultSchema, outcomeReviewHandoffSchema, outcomePlanSchema, outcomePreviewSchema, SCORECARD_LIMITS, type OutcomeMetric, type OutcomePlan, type OutcomePlanHistory, type OutcomePlanRevision, type OutcomePlanSave } from '../domain/outcomes'
import { parseBoundedJson } from '../domain/process-packs'
import { formatOutcomeValue } from '../domain/outcome-visuals'
import type { ManagedProcess } from '../domain/process-catalog'
import { Badge, IconButton, Modal } from '../ui/Controls'
import { hasOutcomePlanChanges, loadOutcomePlanHistory, matchedOutcomeContext, validateOutcomeRevision, type OutcomeSession } from '../ui/outcome-scorecard-helpers'
import { ApiResponseError, dateTime, downloadText, errorMessage, filenameStem, requestJson } from '../ui/workbench'
import { retryableLazy } from '../ui/retryable-lazy'
import { LazyBoundary } from './LazyBoundary'
import './OutcomeScorecard.css'

export { formatOutcomeValue, hasOutcomePlanChanges, loadOutcomePlanHistory, validateOutcomeHistory, validateOutcomeRevision, type OutcomeSession } from '../ui/outcome-scorecard-helpers'

const OutcomePlanCharts = retryableLazy(() => import('./OutcomeCharts').then(module => ({ default: module.OutcomePlanCharts })))
const SampleOutcomeContent = retryableLazy(() => import('./OutcomeCharts').then(module => ({ default: module.SampleOutcomeContent })))

export type OutcomeScorecardProps = {
  process: ManagedProcess; blueprint: Blueprint; session?: OutcomeSession
  onChange: (session: OutcomeSession) => void; onClose: () => void
}

const purposes: { value: OutcomeMetric['purpose']; label: string; unit: MeasurementUnit }[] = [
  { value: 'outcome', label: 'Primary outcome', unit: { dimension: 'duration', unit: 'minutes' } },
  { value: 'cycle-time', label: 'Cycle time', unit: { dimension: 'duration', unit: 'minutes' } },
  { value: 'human-effort', label: 'Active human effort', unit: { dimension: 'duration', unit: 'minutes' } },
  { value: 'total-cost', label: 'Total case cost', unit: { dimension: 'money', unit: 'currency', currency: 'USD' } },
  { value: 'quality', label: 'Quality', unit: { dimension: 'ratio', unit: 'percent' } },
]
const units: { label: string; value: MeasurementUnit }[] = [
  ...(['milliseconds', 'seconds', 'minutes', 'hours', 'working-days'] as const).map(unit => ({ label: unit, value: { dimension: 'duration' as const, unit } })),
  ...(['cases', 'items', 'events'] as const).map(unit => ({ label: unit, value: { dimension: 'count' as const, unit } })),
  ...(['percent', 'fraction'] as const).map(unit => ({ label: unit, value: { dimension: 'ratio' as const, unit } })),
  { label: 'currency', value: { dimension: 'money', unit: 'currency', currency: 'USD' } },
]

function initialPlan(context: DecisionContext, process: ManagedProcess): OutcomePlan {
  const now = new Date()
  const month = (offset: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString()
  return {
    schemaVersion: 1, kind: 'outcome-measurement-plan', status: 'draft', context, ownerId: '', populationId: '', baselineReview: 'required',
    baselineWindow: { start: month(-1), end: month(0) }, window: { start: month(0), end: month(1) },
    metrics: [{ id: 'outcome', label: process.outcome.metric.slice(0, 160), purpose: 'outcome', unit: { dimension: 'duration', unit: 'minutes' },
      direction: process.outcome.direction === 'reduce' ? 'decrease' : process.outcome.direction, baseline: null, baselineSourceId: null, baselineSampleSize: null, target: null }],
  }
}

const matchedContext = matchedOutcomeContext

async function textHash(content: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export function OutcomeScorecard({ process, blueprint, session, onChange, onClose }: OutcomeScorecardProps) {
  const [showSample, setShowSample] = useState(false)
  const [loading, setLoading] = useState(true)
  const [contextError, setContextError] = useState<string>()
  const [error, setError] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [candidate, setCandidate] = useState<OutcomePlan>()
  const [history, setHistory] = useState<OutcomePlanHistory>()
  const [historyError, setHistoryError] = useState<string>()
  const [inspectedRevision, setInspectedRevision] = useState<OutcomePlanRevision>()
  const [changeReason, setChangeReason] = useState('')
  const [proposedReviewerId, setProposedReviewerId] = useState('')
  const [conflict, setConflict] = useState(false)
  const [notice, setNotice] = useState<string>()
  const planFile = useRef<HTMLInputElement>(null)
  const evidenceFile = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController | null>(null)
  const fileSequence = useRef(0)
  const plan = inspectedRevision?.plan ?? session?.plan
  const validation = outcomePlanSchema.safeParse(plan)
  const locked = loading || !!contextError || busy || !!inspectedRevision || !!session?.pendingSave
  const visiblePreview = !loading && !contextError && !busy && !inspectedRevision ? session?.preview : undefined
  const planDirty = hasOutcomePlanChanges(session)

  async function fetchHistory(context: DecisionContext, signal?: AbortSignal, offset = 0) {
    const history = await loadOutcomePlanHistory(process, blueprint, signal, offset)
    if (canonicalDecisionJson(history.context) !== canonicalDecisionJson(context)) throw new Error('The saved measurement plan context does not match this session.')
    return history
  }

  function adoptSavedPlan(current: OutcomeSession, saved: OutcomePlanHistory) {
    const next = saved.current?.plan ?? current.plan
    const samePlan = canonicalDecisionJson(next) === canonicalDecisionJson(current.plan)
    onChange({ ...current, plan: next, savedRevision: saved.current ?? undefined, baseVersion: saved.currentVersion, preview: samePlan ? current.preview : undefined, changed: !!current.file })
    if (!samePlan) setAcknowledged(false)
  }

  const receiveContext = useEffectEvent((context: DecisionContext, saved: OutcomePlanHistory) => {
    if (session && canonicalDecisionJson(session.plan.context) !== canonicalDecisionJson(context)) throw new Error('The retained plan is for a different revision. Its contents have not been replaced.')
    setHistory(saved)
    setHistoryError(undefined)
    setInspectedRevision(undefined)
    if (!session) onChange({ plan: saved.current?.plan ?? initialPlan(context, process), baseVersion: saved.currentVersion, savedRevision: saved.current ?? undefined, changed: false })
    else if (!hasOutcomePlanChanges(session) && !session.pendingSave) adoptSavedPlan(session, saved)
    setConflict(!!session && hasOutcomePlanChanges(session) && !session.pendingSave && (session.baseVersion ?? 0) !== saved.currentVersion)
    setContextError(undefined)
  })
  useEffect(() => {
    const request = new AbortController()
    // oxlint-disable-next-line react/set-state-in-effect -- marks the saved plans as loading before their abortable request starts
    setLoading(true)
    void loadOutcomePlanHistory(process, blueprint, request.signal).then(async saved => {
        if (request.signal.aborted) return
        receiveContext(saved.context, saved)
        const current = await requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/context`, { signal: request.signal, cache: 'no-store' })
        await matchedContext(current, process, blueprint)
      })
      .catch(failure => { if (!request.signal.aborted) setContextError(errorMessage(failure)) })
      .finally(() => { if (!request.signal.aborted) setLoading(false) })
    return () => request.abort()
  }, [process, blueprint, retry])
  useEffect(() => () => { controller.current?.abort(); fileSequence.current++ }, [])

  function changePlan(next: OutcomePlan) {
    if (!session || locked) return
    onChange({ ...session, plan: next, preview: undefined, changed: true })
    setError(undefined)
    setNotice(undefined)
  }
  function changeMetric(index: number, patch: Partial<OutcomeMetric>) {
    if (plan) changePlan({ ...plan, metrics: plan.metrics.map((metric, position) => position === index ? { ...metric, ...patch } : metric) })
  }
  function numberInput(value: string) {
    const parsed = value === '' ? NaN : Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>, kind: 'plan' | 'evidence') {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !session || locked) return
    const sequence = ++fileSequence.current
    setBusy(true)
    setError(undefined)
    try {
      if (file.size > SCORECARD_LIMITS.bytes) throw new Error('The JSON file exceeds the 200,000-byte limit.')
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      const input: unknown = parseBoundedJson(content)
      if (sequence !== fileSequence.current) return
      if (kind === 'plan') {
        const imported = outcomePlanSchema.parse(input)
        if (canonicalDecisionJson(imported.context) !== canonicalDecisionJson(session.plan.context)) throw new Error('The imported plan does not match these exact revisions.')
        setCandidate(imported)
      } else {
        const imported = outcomeImportSchema.parse(input)
        if (canonicalDecisionJson(imported.context) !== canonicalDecisionJson(session.plan.context)) throw new Error('The evidence file does not match these exact revisions.')
        if (imported.populationId !== session.plan.populationId) throw new Error('The evidence population does not match the measurement plan.')
        onChange({ ...session, file: { name: file.name, content }, preview: undefined, changed: true })
        setAcknowledged(false)
      }
    } catch (failure) { if (sequence === fileSequence.current) setError(errorMessage(failure)) }
    finally { if (sequence === fileSequence.current) setBusy(false) }
  }

  async function previewEvidence() {
    if (!session?.file || !validation.success || !acknowledged || locked) return
    const submitted = { ...session, plan: validation.data, preview: undefined }
    onChange(submitted)
    const request = new AbortController()
    controller.current?.abort()
    controller.current = request
    setBusy(true)
    setError(undefined)
    try {
      const result = outcomePreviewSchema.parse(await requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/outcomes/preview`, {
        method: 'POST', signal: request.signal, body: JSON.stringify({ plan: submitted.plan, content: session.file.content, suppliedSanitized: true }),
      }))
      const [planHash, inputHash] = await Promise.all([hashDecisionValue(submitted.plan), textHash(session.file.content)])
      const costMetric = submitted.plan.metrics.find(metric => metric.purpose === 'total-cost')
      const expectedCurrency = costMetric?.unit.dimension === 'money' ? costMetric.unit.currency : null
      if (result.planHash !== planHash || result.inputHash !== inputHash || canonicalDecisionJson(result.context) !== canonicalDecisionJson(submitted.plan.context)
        || result.metrics.length !== submitted.plan.metrics.length || new Set(result.metrics.map(metric => metric.id)).size !== result.metrics.length
        || result.costs.currency !== expectedCurrency || expectedCurrency === null && (result.costs.total !== null || result.costs.perSuccessfulCase !== null)
        || result.coverage.succeeded + result.coverage.failed + result.coverage.denied + result.coverage.unknown !== result.coverage.cases
        || result.coverage.eligibleCases > result.coverage.cases || result.coverage.succeeded + result.coverage.failed + result.coverage.denied > result.coverage.eligibleCases
        || result.coverage.ambiguousCases > result.coverage.unknown
        || (result.coverage.unknown > 0 || result.coverage.succeeded === 0 || result.costs.total === null) && result.costs.perSuccessfulCase !== null
        || result.metrics.some(metric => !submitted.plan.metrics.some(expected => expected.id === metric.id && canonicalDecisionJson(expected.unit) === canonicalDecisionJson(metric.unit))
          || metric.measuredCases + metric.missingCases !== result.coverage.cases || metric.measuredCases > result.coverage.eligibleCases
          || (metric.measuredCases === 0) !== (metric.importedMean === null)
          || metric.missingCases > 0 && metric.targetMetInImportedSample !== null)) throw new Error('The preview response does not match this plan and evidence file. No results were accepted.')
      if (!request.signal.aborted) onChange({ ...submitted, preview: result, changed: true })
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof ApiResponseError && failure.code === 'INDEPENDENT_VERIFICATION_REQUIRED'
        ? 'This file asserts independent verification, which the local preview cannot check. Verified records require the governed evidence workflow; no verification status was accepted.'
        : errorMessage(failure))
    }
    finally { if (!request.signal.aborted) setBusy(false) }
  }

  async function savePlan() {
    if (!session || loading || busy || inspectedRevision) return
    if (!session.pendingSave && (contextError || historyError || conflict || !history || !validation.success || !planDirty || !changeReason.trim())) return
    const request: OutcomePlanSave = session.pendingSave ?? { plan: validation.success ? validation.data : session.plan, expectedVersion: session.baseVersion ?? 0, requestId: `outcome-${crypto.randomUUID()}`, changeReason: changeReason.trim() }
    const pending = { ...session, pendingSave: request }
    onChange(pending)
    const abort = new AbortController()
    controller.current?.abort()
    controller.current = abort
    setBusy(true)
    setError(undefined)
    try {
      const response = outcomePlanSaveResultSchema.parse(await requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/outcome-plans`, { method: 'POST', signal: abort.signal, body: JSON.stringify(request) }))
      const revision = await validateOutcomeRevision(response.revision, request.plan.context)
      if (revision.version !== request.expectedVersion + 1 || revision.changeReason !== request.changeReason.trim() || canonicalDecisionJson(revision.plan) !== canonicalDecisionJson(request.plan)) throw new Error('The server did not confirm the requested plan save. Retrying will use the same request identity.')
      if (abort.signal.aborted) return
      onChange({ ...session, plan: revision.plan, baseVersion: revision.version, savedRevision: revision, pendingSave: undefined, changed: !!session.file })
      setChangeReason('')
      setNotice(`Measurement plan saved as revision ${revision.version}. Baseline review is still required.`)
      setConflict(false)
      try {
        const saved = await fetchHistory(request.plan.context, abort.signal)
        if (!abort.signal.aborted) setHistory(saved)
      } catch (failure) { if (!abort.signal.aborted) setHistoryError(`The save was confirmed but history could not be refreshed. ${errorMessage(failure)}`) }
    } catch (failure) {
      if (!abort.signal.aborted) {
        if (failure instanceof ApiResponseError && failure.status < 500 && ['PLAN_VERSION_CONFLICT', 'STALE_REVISION', 'CONTEXT_MISMATCH', 'PLAN_VERSION_LIMIT'].includes(failure.code ?? '')) {
          onChange({ ...session, pendingSave: undefined })
          setConflict(failure.code === 'PLAN_VERSION_CONFLICT')
          if (failure.code === 'STALE_REVISION' || failure.code === 'CONTEXT_MISMATCH') setContextError('The process or blueprint changed. This draft is retained for its original revisions; recheck the source context before continuing.')
        }
        setError(errorMessage(failure))
      }
    } finally { if (!abort.signal.aborted) setBusy(false) }
  }

  async function refreshHistory(offset = 0) {
    if (!session || busy || loading) return
    const abort = new AbortController()
    controller.current?.abort()
    controller.current = abort
    setBusy(true)
    try {
      const saved = await fetchHistory(session.plan.context, abort.signal, offset)
      if (abort.signal.aborted) return
      if (offset && saved.currentVersion !== history?.currentVersion) throw new Error('Plan history changed during paging. Refresh the first page before continuing.')
      setHistory(offset && history ? { ...saved, revisions: [...history.revisions, ...saved.revisions] } : saved)
      if (!offset) setInspectedRevision(undefined)
      setHistoryError(undefined)
      if (!hasOutcomePlanChanges(session) && !session.pendingSave) adoptSavedPlan(session, saved)
      setConflict(hasOutcomePlanChanges(session) && !session.pendingSave && saved.currentVersion !== (session.baseVersion ?? 0))
    } catch (failure) { if (!abort.signal.aborted) setHistoryError(errorMessage(failure)) }
    finally { if (!abort.signal.aborted) setBusy(false) }
  }

  async function exportHandoff() {
    const revision = inspectedRevision ?? session?.savedRevision
    if (!revision || loading || contextError || busy || session?.pendingSave || !inspectedRevision && planDirty) return
    const abort = new AbortController()
    controller.current?.abort()
    controller.current = abort
    setBusy(true)
    try {
      const handoff = outcomeReviewHandoffSchema.parse(await requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/outcome-plans/review-handoff`, {
        method: 'POST', signal: abort.signal, body: JSON.stringify({ context: revision.plan.context, version: revision.version, proposedReviewerId }),
      }))
      await validateOutcomeRevision(handoff.revision, revision.plan.context)
      if (canonicalDecisionJson(handoff.revision) !== canonicalDecisionJson(revision) || handoff.proposedReviewerId !== proposedReviewerId) throw new Error('The review handoff does not match the selected saved revision.')
      if (!abort.signal.aborted) downloadText(`${filenameStem(process.name)}-plan-v${revision.version}-review.json`, JSON.stringify(handoff, null, 2))
    } catch (failure) { if (!abort.signal.aborted) setError(errorMessage(failure)) }
    finally { if (!abort.signal.aborted) setBusy(false) }
  }

  function exportPlan() {
    if (!validation.success || !session) return
    downloadText(`${filenameStem(process.name)}-measurement-plan.json`, JSON.stringify(validation.data, null, 2))
  }
  function exportTemplate() {
    if (!validation.success) return
    downloadText(`${filenameStem(process.name)}-evidence-template.json`, JSON.stringify({
      schemaVersion: 1, kind: 'scorecard-evidence-import', context: validation.data.context, populationId: validation.data.populationId,
      fixture: { schemaVersion: 1, kind: 'evidence-fixture', cases: [], events: [] },
    }, null, 2))
  }

  function retainKeyboardFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], summary, [tabindex]')]
      .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0)
    const first = controls[0]
    const last = controls.at(-1)
    if (document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault()
      ;(event.shiftKey ? last : first)?.focus()
    }
  }

  return <Modal title="Outcome scorecard" titleId="outcome-scorecard-title" className="outcome-scorecard" onClose={onClose} onKeyDown={retainKeyboardFocus}>
    <div className="modal-body outcome-body">
      <div className="outcome-scorecard-views" role="group" aria-label="Scorecard content"><button type="button" aria-pressed={!showSample} onClick={() => setShowSample(false)}><Target size={15} />Process scorecard</button><button type="button" aria-pressed={showSample} onClick={() => setShowSample(true)}><FlaskConical size={15} />Sample scorecard</button></div>
      {showSample ? <LazyBoundary label="sample charts"><SampleOutcomeContent /></LazyBoundary> : <>
      <div className="outcome-context"><Target size={20} /><div><h3>{process.name}</h3><p>Process v{process.version} / blueprint v{blueprint.version}</p></div><Badge tone="warning">Draft / baseline review required</Badge></div>
      <p className="outcome-boundary">Saved plans remain local drafts. Evidence files and previews are session-only. No authenticated approval, evidence-ledger write, or realized ROI.</p>
      {loading && <p role="status"><LoaderCircle size={16} className="spin" />Checking exact saved context</p>}
      {contextError && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{contextError}</span><button type="button" className="text-button" onClick={() => setRetry(value => value + 1)} disabled={loading}><RefreshCw size={15} />Recheck</button></div>}
      {plan && <>
        {!loading && !contextError && validation.success && <LazyBoundary label="outcome charts"><OutcomePlanCharts plan={plan} preview={visiblePreview} revisionLabel={inspectedRevision ? `Saved plan v${inspectedRevision.version} / read only` : session?.savedRevision ? `Current draft / based on saved plan v${session.savedRevision.version}` : 'Current draft / not saved'} /></LazyBoundary>}
        <section className="outcome-section outcome-plan-revisions" aria-label="Saved measurement plans">
          <div className="outcome-section-heading"><h3><History size={16} />Plan revisions</h3><button type="button" className="text-button" disabled={busy || loading} onClick={() => void refreshHistory()}><RefreshCw size={15} />Refresh saved plans</button></div>
          <p className="outcome-boundary">{history ? history.currentVersion ? `Latest saved plan: v${history.currentVersion}.` : 'No saved plan for these source revisions.' : 'Saved plan status unknown.'}{session?.savedRevision ? ` Edit base: v${session.savedRevision.version}.` : ''}{planDirty ? ' Unsaved plan changes.' : ''}</p>
          {notice && <p role="status">{notice}</p>}
          {historyError && <p className="outcome-error" role="alert">{historyError}</p>}
          {session?.pendingSave && <div className="outcome-candidate" role="alert"><span>A previous save has not been reconciled. Retry the same save before editing.</span><button type="button" className="button button-secondary" disabled={busy || loading} onClick={() => void savePlan()}>Retry plan save</button><button type="button" className="text-button" disabled={busy || loading} onClick={() => downloadText(`${filenameStem(process.name)}-pending-plan-save.json`, JSON.stringify(session.pendingSave, null, 2))}><Download size={15} />Export pending save request</button></div>}
          {conflict && <div className="outcome-candidate" role="alert"><span>A newer plan revision exists. Your draft is retained. Inspect saved history, then explicitly replace the edit base or reload its contents.</span><button type="button" className="button button-secondary" disabled={busy || !!historyError || !history || !!session?.pendingSave} onClick={() => { if (session && history) { onChange({ ...session, baseVersion: history.currentVersion, savedRevision: history.current ?? undefined, pendingSave: undefined, preview: undefined, changed: true }); setConflict(false) } }}>Keep draft on latest base</button></div>}
          {history && history.revisions.length > 0 && <><div className="field"><label htmlFor="outcome-plan-history">Inspect saved revision</label><select id="outcome-plan-history" value={inspectedRevision?.version ?? 'editing'} disabled={busy || loading || !!session?.pendingSave} onChange={event => setInspectedRevision(history.revisions.find(revision => String(revision.version) === event.target.value))}><option value="editing">Current draft</option>{history.revisions.map(revision => <option key={revision.version} value={revision.version}>Plan v{revision.version} / {dateTime(revision.recordedAt)}</option>)}</select></div>{history.page.hasMore && <button type="button" className="text-button" disabled={busy || !!historyError} onClick={() => void refreshHistory(history.revisions.length)}>Load older plan revisions</button>}</>}
          {inspectedRevision && <div className="outcome-candidate"><span>Saved plan v{inspectedRevision.version} / read only. {inspectedRevision.changeReason}</span><button type="button" className="button button-secondary" disabled={busy || loading || !!contextError || !!historyError || !!session?.pendingSave} onClick={() => setCandidate(inspectedRevision.plan)}>Use revision as draft</button><button type="button" className="text-button" onClick={() => setInspectedRevision(undefined)}>Return to current draft</button></div>}
          <div className="outcome-field-pair"><div className="field"><label htmlFor="outcome-change-reason">Change reason</label><input id="outcome-change-reason" maxLength={500} value={changeReason} disabled={locked || !!historyError} onChange={event => setChangeReason(event.target.value)} /></div><div className="field"><label htmlFor="outcome-proposed-reviewer">Proposed reviewer ID</label><input id="outcome-proposed-reviewer" maxLength={128} value={proposedReviewerId} disabled={busy || loading} onChange={event => setProposedReviewerId(event.target.value)} /></div></div>
          <div className="outcome-import-actions"><button type="button" className="button button-primary" disabled={locked || !validation.success || !planDirty || !changeReason.trim() || !!historyError || conflict || !history} onClick={() => void savePlan()}><Save size={15} />Save plan revision</button><button type="button" className="text-button" title="Review the selected saved revision; save current edits before exporting their handoff." disabled={loading || !!contextError || busy || !!session?.pendingSave || !inspectedRevision && planDirty || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(proposedReviewerId) || !(inspectedRevision ?? session?.savedRevision)} onClick={() => void exportHandoff()}><Download size={15} />Export review handoff</button></div>
        </section>
        <section className="outcome-section" aria-labelledby="measurement-plan-title"><div className="outcome-section-heading"><h3 id="measurement-plan-title">Measurement plan</h3><div className="tool-group"><button type="button" className="text-button" disabled={locked} onClick={() => planFile.current?.click()}><Upload size={15} />Import plan</button><button type="button" className="text-button" disabled={busy || loading || !validation.success} onClick={exportPlan}><Download size={15} />Export plan</button></div></div>
          <input ref={planFile} type="file" accept=".json,application/json" aria-label="Import measurement plan JSON" className="sr-only" tabIndex={-1} onChange={event => void readFile(event, 'plan')} />
          {candidate && <div className="outcome-candidate" role="status"><span>Replacement plan ready. Replacing clears this session's evidence preview.</span><button type="button" className="button button-secondary" disabled={loading || busy || !!contextError || !!historyError || !!session?.pendingSave || !history} onClick={() => { onChange({ plan: candidate, baseVersion: history?.currentVersion ?? 0, savedRevision: history?.current ?? undefined, changed: true }); setCandidate(undefined); setInspectedRevision(undefined); setAcknowledged(false); setConflict(false) }}>Use imported plan</button><button type="button" className="text-button" onClick={() => setCandidate(undefined)}>Keep current plan</button></div>}
          <fieldset disabled={locked} className="outcome-fields"><div className="outcome-field-pair"><div className="field"><label htmlFor="outcome-owner">Proposed owner ID</label><input id="outcome-owner" value={plan.ownerId} onChange={event => changePlan({ ...plan, ownerId: event.target.value })} placeholder="quality-owner" maxLength={160} /></div><div className="field"><label htmlFor="outcome-population">Population ID</label><input id="outcome-population" value={plan.populationId} onChange={event => changePlan({ ...plan, populationId: event.target.value })} placeholder="quality-incidents" maxLength={160} /></div></div>
            <div className="outcome-windows">{(['baselineWindow', 'window'] as const).map(key => <fieldset key={key}><legend>{key === 'baselineWindow' ? 'Baseline period' : 'Observation period'} (UTC)</legend><div className="outcome-field-pair"><div className="field"><label htmlFor={`outcome-${key}-start`}>Start</label><input id={`outcome-${key}-start`} type="date" value={plan[key].start.slice(0, 10)} onChange={event => changePlan({ ...plan, [key]: { ...plan[key], start: event.target.value ? `${event.target.value}T00:00:00Z` : '' } })} /></div><div className="field"><label htmlFor={`outcome-${key}-end`}>End (exclusive)</label><input id={`outcome-${key}-end`} type="date" value={plan[key].end.slice(0, 10)} onChange={event => changePlan({ ...plan, [key]: { ...plan[key], end: event.target.value ? `${event.target.value}T00:00:00Z` : '' } })} /></div></div></fieldset>)}</div>
            {plan.metrics.map((metric, index) => <fieldset className="outcome-metric" key={index}><legend>Metric {index + 1}</legend><div className="outcome-section-heading"><strong>{metric.label || 'Untitled metric'}</strong><IconButton label={`Remove metric ${index + 1}`} disabled={plan.metrics.length === 1 || locked} onClick={() => changePlan({ ...plan, metrics: plan.metrics.filter((_, position) => position !== index) })}><Trash2 size={15} /></IconButton></div>
              <div className="outcome-field-pair"><div className="field"><label htmlFor={`metric-${index}-label`}>Metric label</label><input id={`metric-${index}-label`} value={metric.label} maxLength={160} onChange={event => changeMetric(index, { label: event.target.value })} /></div><div className="field"><label htmlFor={`metric-${index}-id`}>Metric ID</label><input id={`metric-${index}-id`} value={metric.id} maxLength={160} onChange={event => changeMetric(index, { id: event.target.value })} /></div></div>
              <div className="outcome-field-triple"><div className="field"><label htmlFor={`metric-${index}-purpose`}>Purpose</label><select id={`metric-${index}-purpose`} value={metric.purpose} onChange={event => { const purpose = purposes.find(item => item.value === event.target.value)!; changeMetric(index, { purpose: purpose.value, unit: purpose.unit }) }}>{purposes.map(purpose => <option key={purpose.value} value={purpose.value}>{purpose.label}</option>)}</select></div><div className="field"><label htmlFor={`metric-${index}-unit`}>Unit</label><select id={`metric-${index}-unit`} value={metric.unit.unit} onChange={event => changeMetric(index, { unit: units.find(unit => unit.value.unit === event.target.value)!.value })}>{units.map(unit => <option key={unit.label} value={unit.value.unit}>{unit.label}</option>)}</select></div><div className="field"><label htmlFor={`metric-${index}-direction`}>Direction</label><select id={`metric-${index}-direction`} value={metric.direction} onChange={event => changeMetric(index, { direction: event.target.value as OutcomeMetric['direction'] })}><option value="decrease">Decrease</option><option value="increase">Increase</option><option value="maintain">Maintain</option></select></div></div>
              {metric.unit.dimension === 'money' && <div className="field"><label htmlFor={`metric-${index}-currency`}>Currency</label><input id={`metric-${index}-currency`} value={metric.unit.currency} maxLength={3} onChange={event => changeMetric(index, { unit: { dimension: 'money', unit: 'currency', currency: event.target.value.toUpperCase() } })} /></div>}
              <div className="outcome-field-pair"><div className="field"><label htmlFor={`metric-${index}-baseline`}>Proposed baseline per case</label><input id={`metric-${index}-baseline`} type="number" min={0} max={1_000_000_000} step="any" placeholder="Unknown" value={metric.baseline ?? ''} onChange={event => changeMetric(index, { baseline: numberInput(event.target.value) })} /></div><div className="field"><label htmlFor={`metric-${index}-target`}>Proposed target per case</label><input id={`metric-${index}-target`} type="number" min={0} max={1_000_000_000} step="any" placeholder="Unknown" value={metric.target ?? ''} onChange={event => changeMetric(index, { target: numberInput(event.target.value) })} /></div></div>
              <div className="outcome-field-pair"><div className="field"><label htmlFor={`metric-${index}-source`}>Baseline source ID</label><input id={`metric-${index}-source`} value={metric.baselineSourceId ?? ''} maxLength={160} onChange={event => changeMetric(index, { baselineSourceId: event.target.value || null })} /></div><div className="field"><label htmlFor={`metric-${index}-samples`}>Baseline sample size</label><input id={`metric-${index}-samples`} type="number" min={1} max={1_000_000} step={1} placeholder="Unknown" value={metric.baselineSampleSize ?? ''} onChange={event => changeMetric(index, { baselineSampleSize: numberInput(event.target.value) })} /></div></div>
            </fieldset>)}
            <button type="button" className="button button-secondary" disabled={plan.metrics.length >= SCORECARD_LIMITS.metrics || locked} onClick={() => { let suffix = plan.metrics.length + 1; while (plan.metrics.some(metric => metric.id === `metric-${suffix}`)) suffix++; changePlan({ ...plan, metrics: [...plan.metrics, { id: `metric-${suffix}`, label: '', purpose: 'outcome', unit: { dimension: 'duration', unit: 'minutes' }, direction: 'decrease', baseline: null, baselineSourceId: null, baselineSampleSize: null, target: null }] }) }}><Plus size={15} />Add metric</button>
          </fieldset>
          <p className="outcome-boundary">Baseline period, source reference and sample size are declarations for the required owner review, not validated baseline evidence. Comparisons use the entered proposed baseline and do not establish causation or realized savings.</p>
          {!validation.success && <details className="outcome-validation"><summary>Plan incomplete</summary><ul>{validation.error.issues.slice(0, 8).map((issue, index) => <li key={index}>{issue.path.join('.')}: {issue.message}</li>)}</ul></details>}
        </section>
        <section className="outcome-section" aria-labelledby="scorecard-evidence-title"><div className="outcome-section-heading"><h3 id="scorecard-evidence-title">Evidence preview</h3><Badge>Unverified import</Badge></div><p className="outcome-boundary">Up to 20 cases and 200 events / 200,000 bytes. Population, units, owner and periods must match. Test and synthetic events are excluded from imported results.</p><div className="outcome-import-actions"><button type="button" className="button button-secondary" disabled={locked || !validation.success} onClick={() => evidenceFile.current?.click()}><Upload size={15} />Import evidence</button><button type="button" className="text-button" disabled={locked || !validation.success} onClick={exportTemplate}><FileJson size={15} />Download blank import template</button></div><input ref={evidenceFile} type="file" accept=".json,application/json" aria-label="Import scorecard evidence JSON" className="sr-only" tabIndex={-1} onChange={event => void readFile(event, 'evidence')} />
          {session?.file && <><div className="outcome-file"><span>{session.file.name}</span><IconButton label="Remove imported evidence" disabled={locked} onClick={() => { onChange({ ...session, file: undefined, preview: undefined }); setAcknowledged(false) }}><X size={14} /></IconButton></div><label className="outcome-acknowledgement"><input type="checkbox" checked={acknowledged} disabled={locked} onChange={event => setAcknowledged(event.target.checked)} /><span>I am permitted to use this sanitized file for local analysis. Its declarations are not independent verification.</span></label><button type="button" className="button button-primary" disabled={locked || !validation.success || !acknowledged} onClick={() => void previewEvidence()}>{busy ? <LoaderCircle size={16} className="spin" /> : <Target size={16} />}Preview evidence</button></>}
        </section>
        {session?.preview && contextError && <p className="outcome-boundary">The retained preview belongs to an unavailable or superseded revision. Its results are hidden until the exact context is verified.</p>}
        {visiblePreview && <section className="outcome-section" aria-labelledby="scorecard-result-title"><div className="outcome-section-heading"><h3 id="scorecard-result-title">Imported results</h3><Badge tone="warning">Not independently verified</Badge></div><p className="outcome-boundary">Inspected {dateTime(visiblePreview.inspectedAt)} / {visiblePreview.coverage.eligibleCases} of {visiblePreview.coverage.cases} cases have eligible observations. Baseline review remains required. Any target comparison applies only to this unverified imported sample.</p><div className="outcome-result-table"><table><caption>Per-case means from imported observations</caption><thead><tr><th>Metric</th><th>Proposed baseline</th><th>Proposed target</th><th>Imported mean</th><th>Coverage</th></tr></thead><tbody>{plan.metrics.map(metric => { const result = visiblePreview.metrics.find(item => item.id === metric.id)!; return <tr key={metric.id}><th scope="row">{metric.label}</th><td data-label="Proposed baseline">{formatOutcomeValue(metric.baseline, metric.unit)}</td><td data-label="Proposed target">{formatOutcomeValue(metric.target, metric.unit)}</td><td data-label="Imported mean">{formatOutcomeValue(result.importedMean, metric.unit)}{result.targetMetInImportedSample !== null && <small>{result.targetMetInImportedSample ? 'Within proposed target in sample' : 'Outside proposed target in sample'}</small>}</td><td data-label="Coverage">{result.measuredCases}/{visiblePreview.coverage.cases}</td></tr> })}</tbody></table></div><dl className="outcome-result-facts"><div><dt>Imported case outcomes</dt><dd>{visiblePreview.coverage.succeeded} succeeded / {visiblePreview.coverage.failed} failed / {visiblePreview.coverage.denied} denied / {visiblePreview.coverage.unknown} unknown</dd></div><div><dt>Input coverage</dt><dd>{visiblePreview.coverage.excludedEvents} excluded events / {visiblePreview.coverage.ambiguousCases} ambiguous cases / {visiblePreview.coverage.duplicateCases} duplicate cases / {visiblePreview.coverage.duplicateEvents} duplicate events / {visiblePreview.coverage.duplicateReceipts} shared receipts / {visiblePreview.coverage.sharedNativeRuns} shared native runs / {visiblePreview.coverage.redactedFields} fields redacted</dd></div><div><dt>Total imported case cost</dt><dd>{visiblePreview.costs.currency ? formatOutcomeValue(visiblePreview.costs.total, { dimension: 'money', unit: 'currency', currency: visiblePreview.costs.currency }) : 'Unknown'}</dd></div><div><dt>Cost per successful imported case</dt><dd>{visiblePreview.costs.currency ? formatOutcomeValue(visiblePreview.costs.perSuccessfulCase, { dimension: 'money', unit: 'currency', currency: visiblePreview.costs.currency }) : 'Unknown'}<small>All imported case costs, including failure and denial, divided by successful imported cases. Unknown when coverage is incomplete.</small></dd></div><div><dt>Realized ROI</dt><dd>Not measured</dd></div></dl><button type="button" className="text-button" onClick={() => downloadText(`${filenameStem(process.name)}-unverified-scorecard.json`, JSON.stringify({ plan, preview: visiblePreview }, null, 2))}><Download size={15} />Export unverified report</button></section>}
      </>}
      <div role="alert">{error && <p className="outcome-error"><CircleAlert size={16} />{error}</p>}</div>
      </>}
    </div>
    <footer className="modal-footer"><span>{showSample ? 'Synthetic example / no process data changed' : session?.savedRevision ? `Plan v${session.savedRevision.version} saved / baseline review required` : 'Unsaved plan / baseline review required'}</span><button type="button" className="button button-secondary" onClick={onClose}>Close</button></footer>
  </Modal>
}