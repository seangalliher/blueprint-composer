/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Eye, FileText, MessageSquare, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { z } from 'zod'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { canonicalDecisionJson, hashDecisionValue } from '../domain/decision-lab'
import { decideReviewSchema, reviewDecisionSchema, reviewTaskSchema, sourceChangeProposalSchema, type ReviewDecision, type ReviewTask } from '../domain/governance'
import { Badge, IconButton, Modal } from '../ui/Controls'
import { errorMessage } from '../ui/workbench'
import './ReviewQueueView.css'

export type ReviewQueueViewProps = { process: ManagedProcess; blueprint: Blueprint }
export const reviewServiceStatusSchema = z.object({
  mode: z.literal('isolated-local'), status: z.enum(['available', 'unavailable']), authenticated: z.boolean(),
  writes: z.enum(['denied-by-default', 'test-fixture-only', 'authorized']),
})
export const reviewInspectionSchema = z.strictObject({
  task: reviewTaskSchema, decisions: z.array(reviewDecisionSchema).max(100), proposal: sourceChangeProposalSchema.optional(),
  permissions: z.strictObject({ canDecide: z.boolean(), reason: z.string().min(1).max(2000).optional() }).optional(),
})
export type ReviewInspection = z.infer<typeof reviewInspectionSchema>
export type ReviewServiceStatus = z.infer<typeof reviewServiceStatusSchema>
export type ReviewDecisionCommand = z.infer<typeof decideReviewSchema>

export async function parseMatchedReviewInspection(value: unknown, { process, blueprint }: ReviewQueueViewProps, reviewId: string): Promise<ReviewInspection> {
  const view = reviewInspectionSchema.parse(value)
  const { task, proposal } = view
  if (task.scope !== 'process-acceptance' || task.subjectType === 'action-intent') throw new Error('Separate scope required: this queue only supports process acceptance.')
  const revisionId = `revision-${await hashDecisionValue({ processId: process.id, processVersion: process.version, blueprintId: blueprint.id, version: blueprint.version })}`
  if (task.workspaceId !== 'local' || task.processId !== process.id || task.id !== reviewId || process.blueprintId !== blueprint.id ||
    task.revision.revisionId !== revisionId || task.revision.blueprintId !== blueprint.id || task.revision.version !== blueprint.version || task.revision.contentHash !== await hashDecisionValue(blueprint)) {
    throw new Error('Stale review: the exact selected process and blueprint revision must still match.')
  }
  if (task.subjectType === 'revision') {
    if (proposal || task.subjectId !== task.revision.revisionId || task.subjectHash !== task.revision.contentHash ||
      canonicalDecisionJson(task.snapshot) !== canonicalDecisionJson(blueprint)) throw new Error('Review snapshot or subject hash mismatch.')
  } else if (!proposal || proposal.id !== task.subjectId || proposal.reviewId !== task.id || proposal.workspaceId !== task.workspaceId ||
    proposal.processId !== task.processId || proposal.contentHash !== task.subjectHash ||
    canonicalDecisionJson(proposal.baseRevision) !== canonicalDecisionJson(task.revision) ||
    canonicalDecisionJson(proposal.baseline) !== canonicalDecisionJson(blueprint) ||
    canonicalDecisionJson(proposal.candidate) !== canonicalDecisionJson(task.snapshot) ||
    canonicalDecisionJson(proposal.semanticDiff) !== canonicalDecisionJson(task.semanticDiff) ||
    canonicalDecisionJson(proposal.evidence) !== canonicalDecisionJson(task.evidence) ||
    canonicalDecisionJson(proposal.unresolvedConflicts) !== canonicalDecisionJson(task.unresolvedConflicts)) {
    throw new Error('Source proposal does not match the exact review snapshot, evidence and changes.')
  }
  if (proposal && proposal.contentHash !== await hashDecisionValue({
    baseRevision: proposal.baseRevision, oldSource: proposal.oldSource, newSource: proposal.newSource,
    candidate: proposal.candidate, impact: proposal.impact, semanticDiff: proposal.semanticDiff,
    evidence: proposal.evidence, unresolvedConflicts: proposal.unresolvedConflicts,
  })) throw new Error('Source proposal content hash mismatch.')
  if (canonicalDecisionJson([...task.sourceIds].sort()) !== canonicalDecisionJson(task.snapshot.sources.map(source => source.id).sort())) {
    throw new Error('Review source scope does not match the snapshot.')
  }
  for (const decision of view.decisions) {
    if (decision.workspaceId !== task.workspaceId || decision.processId !== task.processId || decision.reviewId !== task.id ||
      decision.scope !== task.scope || decision.subjectHash !== task.subjectHash || canonicalDecisionJson(decision.revision) !== canonicalDecisionJson(task.revision)) {
      throw new Error('Decision history does not match this review.')
    }
  }
  return view
}

export function reviewDecisionBlocker(status: ReviewServiceStatus | null, view: ReviewInspection, now = Date.now()): string | null {
  if (!status?.authenticated || status.status !== 'available' || status.writes === 'denied-by-default') return 'Governed review not available: the server authorizer is unavailable.'
  if (view.task.scope !== 'process-acceptance' || view.task.subjectType === 'action-intent') return 'Separate scope required: deployment and business-action decisions are not available here.'
  if (view.permissions?.canDecide !== true) return view.permissions?.reason ?? 'Server decision permission is not supplied. Read access is not approval authority.'
  if (Date.parse(view.task.expiresAt) <= now || view.task.status === 'expired') return 'Review deadline expired. A new review is required.'
  if (view.task.status === 'superseded') return 'Stale review: this revision was superseded.'
  if (view.task.status !== 'pending') return `Review closed: ${view.task.status}. No further decision is available.`
  return null
}

export async function parseReviewDecisionCommand(value: unknown, view: ReviewInspection, props: ReviewQueueViewProps, status: ReviewServiceStatus | null, now = Date.now()): Promise<ReviewDecisionCommand> {
  const command = decideReviewSchema.parse(value)
  const matched = await parseMatchedReviewInspection(view, props, command.reviewId)
  const blocker = reviewDecisionBlocker(status, matched, now)
  if (blocker) throw new Error(blocker)
  const { task } = matched
  if (command.workspaceId !== task.workspaceId || command.processId !== task.processId || command.scope !== task.scope ||
    command.subjectHash !== task.subjectHash || canonicalDecisionJson(command.expectedRevision) !== canonicalDecisionJson(task.revision)) {
    throw new Error('Decision scope, subject hash or expected revision does not match the inspected task.')
  }
  if (command.delegationId !== undefined) throw new Error('Delegated decisions require a separately verified permission flow.')
  if (Date.parse(command.expiresAt) <= now || Date.parse(command.expiresAt) > Date.parse(task.expiresAt)) throw new Error('Decision expiry must be in the future and no later than the review deadline.')
  if (command.outcome === 'approved' && (task.unresolvedConflicts.length > 0 || matched.proposal?.impact.complete === false)) throw new Error('Unresolved conflicts block approval. Reject or request changes instead.')
  return command
}

const outcomeLabels: Record<ReviewDecision['outcome'], string> = { approved: 'Approve', rejected: 'Reject', 'changes-requested': 'Request changes' }
const outcomeIcons = { approved: Check, rejected: X, 'changes-requested': MessageSquare }
const pageSize = 25

class ReviewApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(`${code} (HTTP ${status}): ${message}`)
    this.status = status
    this.code = code
  }
}

async function requestReviewJson(path: string, init: RequestInit = {}): Promise<unknown> {
  const timeout = AbortSignal.timeout(20_000)
  const response = await fetch(path, {
    ...init, credentials: 'same-origin', cache: 'no-store',
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  let value: unknown
  try { value = await response.json() } catch { throw new Error(`Unreadable server response (HTTP ${response.status}).`) }
  if (!response.ok) {
    const parsed = z.object({ code: z.string().max(128).optional(), error: z.string().max(4000).optional() }).safeParse(value)
    throw new ReviewApiError(response.status, parsed.success ? parsed.data.code ?? 'REQUEST_DENIED' : 'REQUEST_DENIED', parsed.success ? parsed.data.error ?? 'The server refused this request.' : 'The server refused this request.')
  }
  return value
}

function ReviewTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString('en-US', { timeZoneName: 'short' })} <span className="rq-muted">({value})</span></time>
}

function Hash({ value }: { value: string }) { return <code className="rq-hash">{value}</code> }

function ReviewSnapshot({ blueprint }: { blueprint: Blueprint }) {
  return <section className="rq-section" aria-label="Exact review snapshot">
    <h3><FileText size={17} aria-hidden="true" />Pinned snapshot</h3>
    <p><strong>{blueprint.name}</strong> / {blueprint.id} / version {blueprint.version}</p>
    <p>{blueprint.summary}</p>
    <ol className="rq-nodes">{blueprint.nodes.map(node => <li key={node.id}>
      <strong>{node.label}</strong><span>{node.id} / {node.kind} / {node.lane}</span><p>{node.description}</p>
      {node.instructions && <pre tabIndex={0} aria-label={`Instructions for ${node.id}`}>{node.instructions}</pre>}
      <span>Source references: {node.evidenceIds.join(', ') || 'None'}</span>
    </li>)}</ol>
    <details><summary>Connections and assumptions</summary>
      <ul>{blueprint.edges.map(edge => <li key={edge.id}>{edge.from} {'->'} {edge.to}{edge.label ? ` / ${edge.label}` : ''}</li>)}</ul>
      <ul>{blueprint.assumptions.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </details>
    <details><summary>Canonical snapshot JSON</summary><pre tabIndex={0} aria-label="Canonical snapshot JSON">{JSON.stringify(blueprint, null, 2)}</pre></details>
  </section>
}

function ReviewChanges({ view }: { view: ReviewInspection }) {
  const { task, proposal } = view
  const snapshotValue = (diff: ReviewTask['semanticDiff'][number], side: 'before' | 'after') => {
    const snapshot = side === 'before' ? proposal?.baseline : task.snapshot
    if (!snapshot) return diff.beforeHash === diff.afterHash ? 'No content change; this exact snapshot is shown below.' : 'Before snapshot not supplied. No previous content is inferred.'
    const value = diff.kind === 'source-update' ? snapshot.sources.find(source => source.id === diff.targetId)
      : diff.kind === 'node-impact' ? snapshot.nodes.find(node => node.id === diff.targetId)
        : { id: snapshot.id, version: snapshot.version, name: snapshot.name, summary: snapshot.summary }
    return value === undefined ? 'Not present in this snapshot.' : JSON.stringify(value, null, 2)
  }
  return <section className="rq-section" aria-label="Before and after semantic diff">
    <h3>Before and after</h3>
    {task.semanticDiff.map((diff, index) => <article className="rq-diff" key={`${index}:${diff.targetId}`}>
      <h4>{diff.kind} / {diff.targetId}</h4><p>{diff.summary}</p>
      <div className="rq-comparison">{(['before', 'after'] as const).map(side => <section key={side} aria-label={`${side === 'before' ? 'Before' : 'After'} ${diff.targetId}`}>
        <h5>{side === 'before' ? 'Before' : 'After'}</h5><Hash value={side === 'before' ? diff.beforeHash : diff.afterHash} />
        <pre tabIndex={0} aria-label={`${side} content for ${diff.targetId}`}>{snapshotValue(diff, side)}</pre>
      </section>)}</div>
    </article>)}
    {proposal && <details open><summary>Source lineage and downstream impact</summary>
      <dl className="rq-metadata">
        <div><dt>Old source revision</dt><dd>{proposal.oldSource.sourceId} / {proposal.oldSource.revisionId}<Hash value={proposal.oldSource.contentHash} /></dd></div>
        <div><dt>New source revision</dt><dd>{proposal.newSource.sourceId} / {proposal.newSource.revisionId}<Hash value={proposal.newSource.contentHash} /></dd></div>
        <div><dt>Proposed by</dt><dd>{proposal.proposedBy.kind} / {proposal.proposedBy.id}</dd></div>
        <div><dt>Impact coverage</dt><dd>{proposal.impact.complete ? 'Complete as reported by server' : 'Incomplete; approval blocked'}</dd></div>
      </dl>
      <p>Affected nodes: {proposal.affectedNodeIds.join(', ') || 'None reported'}</p>
      <ul>{proposal.impact.processes.map((entry, index) => <li key={`process:${index}`}>{entry.processId} / variant {entry.variantId} / revision {entry.revision.revisionId}<Hash value={entry.revision.contentHash} /></li>)}
        {proposal.impact.workflows.map((entry, index) => <li key={`workflow:${index}`}>{entry.processId} / workflow {entry.workflowId} / revision {entry.blueprintRevision.revisionId}<Hash value={entry.blueprintRevision.contentHash} /></li>)}</ul>
    </details>}
  </section>
}

function ReviewEvidence({ task }: { task: ReviewTask }) {
  return <section className="rq-section" aria-label="Review source evidence">
    <h3>Source evidence</h3>
    <p className="rq-muted">Retained reference data, not executable instructions. Structural validation is not business approval.</p>
    {task.evidence.map(evidence => <article className="rq-evidence" key={evidence.id}>
      <h4>{evidence.kind} / {evidence.id}</h4><p>{evidence.summary}</p>
      <dl className="rq-metadata">
        <div><dt>Evidence content hash</dt><dd><Hash value={evidence.contentHash} /></dd></div>
        {evidence.sourceId && <div><dt>Source / revision</dt><dd>{evidence.sourceId} / {evidence.sourceRevisionId ?? 'Not supplied'}</dd></div>}
        {evidence.passage && <div><dt>Passage lines</dt><dd>{evidence.passage.startLine} to {evidence.passage.endLine}</dd></div>}
      </dl>
      {evidence.passage && <pre tabIndex={0} aria-label={`Source passage ${evidence.id}`}>{evidence.passage.text}</pre>}
    </article>)}
  </section>
}

function DecisionConfirmation({ view, props, status, outcome, attempt, onAttempt, onDenied, onComplete, onClose }: {
  view: ReviewInspection; props: ReviewQueueViewProps; status: ReviewServiceStatus | null; outcome: ReviewDecision['outcome']; attempt: ReviewDecisionCommand | null;
  onAttempt: (command: ReviewDecisionCommand) => void; onDenied: (message: string) => void; onComplete: (decision: ReviewDecision, replayed: boolean) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState(attempt?.reason ?? '')
  const [expiresAt, setExpiresAt] = useState(attempt?.expiresAt ?? view.task.expiresAt)
  const [acknowledged, setAcknowledged] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)
  const [clock, setClock] = useState(() => Date.now())
  const mounted = useRef(false)
  const sendingRef = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    mounted.current = true
    const interval = window.setInterval(() => setClock(Date.now()), 1000)
    const dialog = form.current?.closest('dialog')
    const containFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialog) return
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]')).filter(control => control.checkVisibility())
      const first = controls[0]
      const last = controls.at(-1)
      if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
        const target = event.shiftKey ? last : first
        event.preventDefault()
        target.focus()
      }
    }
    dialog?.addEventListener('keydown', containFocus)
    return () => { mounted.current = false; controller.current?.abort(); window.clearInterval(interval); dialog?.removeEventListener('keydown', containFocus) }
  }, [])
  const blocked = reviewDecisionBlocker(status, view, clock)
  const expiryValid = Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) > clock && Date.parse(expiresAt) <= Date.parse(view.task.expiresAt)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sendingRef.current || !acknowledged || denied || blocked || !expiryValid || !reason.trim()) return
    sendingRef.current = true; setSending(true); setFailure(null)
    let dispatched = false
    try {
      const task = view.task
      const command = await parseReviewDecisionCommand(attempt ?? {
        workspaceId: task.workspaceId, processId: task.processId, expectedRevision: task.revision,
        correlationId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), reviewId: task.id,
        subjectHash: task.subjectHash, scope: task.scope, outcome, reason, expiresAt,
      }, view, props, status)
      if (!mounted.current) return
      controller.current = new AbortController()
      onAttempt(command); dispatched = true
      const value = await requestReviewJson('/api/governance/decisions', { method: 'POST', body: JSON.stringify(command), signal: controller.current.signal })
      const decision = reviewDecisionSchema.parse(value)
      if (decision.workspaceId !== command.workspaceId || decision.processId !== command.processId || decision.reviewId !== command.reviewId ||
        decision.scope !== command.scope || decision.subjectHash !== command.subjectHash || decision.outcome !== command.outcome ||
        decision.reason !== command.reason || decision.expiresAt !== command.expiresAt || decision.delegationId !== undefined ||
        canonicalDecisionJson(decision.revision) !== canonicalDecisionJson(command.expectedRevision)) throw new Error('Decision response does not match the submitted command.')
      if (mounted.current) onComplete(decision, attempt !== null)
    } catch (error) {
      if (!mounted.current) return
      const message = errorMessage(error)
      if (error instanceof ReviewApiError) { setDenied(true); onDenied(message); setFailure(message) }
      else setFailure(dispatched ? `Decision outcome unknown. ${message} No automatic retry was sent.` : message)
      setAcknowledged(false)
    } finally { sendingRef.current = false; if (mounted.current) setSending(false) }
  }
  const ActionIcon = outcomeIcons[outcome]
  return <Modal title={`${outcomeLabels[outcome]} process acceptance`} titleId="rq-confirm-title" className="rq-confirm" onClose={() => { if (!sendingRef.current) onClose() }}>
    <form ref={form} onSubmit={submit}>
      <div className="modal-body rq-confirm-body">
        <p className="rq-boundary">Process acceptance only. No deployment permission, workflow execution or business-action approval is granted.</p>
        <dl className="rq-metadata">
          <div><dt>Review</dt><dd>{view.task.id}</dd></div><div><dt>Scope</dt><dd>{view.task.scope}</dd></div>
          <div><dt>Expected revision</dt><dd>{view.task.revision.revisionId} / version {view.task.revision.version}<Hash value={view.task.revision.contentHash} /></dd></div>
          <div><dt>Subject hash</dt><dd><Hash value={view.task.subjectHash} /></dd></div>
          <div><dt>Review deadline</dt><dd><ReviewTime value={view.task.expiresAt} /></dd></div>
        </dl>
        <div className="field"><label htmlFor="rq-reason">Decision reason</label><textarea id="rq-reason" required maxLength={2000} rows={3} value={reason} readOnly={attempt !== null || sending || denied} onChange={event => setReason(event.target.value)} /></div>
        <div className="field"><label htmlFor="rq-expiry">Decision expiry (ISO 8601)</label><input id="rq-expiry" required value={expiresAt} readOnly={attempt !== null || sending || denied} aria-describedby="rq-expiry-note" onChange={event => setExpiresAt(event.target.value)} /><p id="rq-expiry-note">No later than the review deadline. {!expiryValid && 'The decision expiry is invalid or expired.'}</p></div>
        {attempt && <div className="rq-state"><strong>Existing decision attempt</strong><p>Only the identical command can be retried. The server may return its retained decision or refuse replay.</p><dl><dt>Idempotency key</dt><dd><Hash value={attempt.idempotencyKey} /></dd></dl></div>}
        <div className="rq-ack"><input id="rq-confirm-ack" type="checkbox" checked={acknowledged} disabled={sending || denied || !!blocked} onChange={event => setAcknowledged(event.target.checked)} /><label htmlFor="rq-confirm-ack">I confirm this {outcomeLabels[outcome].toLowerCase()} decision for the exact review, scope and hashes above.</label></div>
        {blocked && <p role="alert" className="rq-error">{blocked}</p>}
        {failure && <p role="alert" className="rq-error">{failure}{denied && ' No decision is confirmed here. Close and refresh the queue to re-inspect.'}</p>}
        {sending && <p role="status">Awaiting the server decision. No additional command will be sent.</p>}
      </div>
      <footer className="modal-footer rq-actions"><button type="button" className="button" disabled={sending} onClick={onClose}>Cancel</button>
        <button type="submit" className="button button-primary" disabled={sending || denied || !!blocked || !acknowledged || !reason.trim() || !expiryValid}><ActionIcon size={16} aria-hidden="true" />{attempt ? 'Retry same decision' : `Confirm ${outcomeLabels[outcome].toLowerCase()}`}</button></footer>
    </form>
  </Modal>
}

function ReviewDetails({ reviewId, props, status, onRecorded }: { reviewId: string; props: ReviewQueueViewProps; status: ReviewServiceStatus | null; onRecorded: (decision: ReviewDecision) => void }) {
  const { process: record, blueprint } = props
  const [view, setView] = useState<ReviewInspection | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [inspected, setInspected] = useState(false)
  const [outcome, setOutcome] = useState<ReviewDecision['outcome'] | null>(null)
  const [attempt, setAttempt] = useState<ReviewDecisionCommand | null>(null)
  const [denial, setDenial] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<ReviewDecision | null>(null)
  const [replayed, setReplayed] = useState(false)
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    void requestReviewJson(`/api/processes/${encodeURIComponent(record.id)}/reviews/${encodeURIComponent(reviewId)}?workspaceId=local`, { signal: controller.signal })
      .then(value => parseMatchedReviewInspection(value, { process: record, blueprint }, reviewId))
      .then(value => { if (active) setView(value) })
      .catch(error => { if (active) setFailure(errorMessage(error)) })
    const interval = window.setInterval(() => setClock(Date.now()), 1000)
    return () => { active = false; controller.abort(); window.clearInterval(interval) }
  }, [reviewId, record, blueprint])
  if (failure) return <p role="alert" className="rq-error">{failure}</p>
  if (!view) return <p role="status">Loading exact review snapshot...</p>
  const { task } = view
  const blocker = reviewDecisionBlocker(status, view, clock)
  const mayDecide = status?.authenticated === true && status.status === 'available' && status.writes !== 'denied-by-default' && view.permissions?.canDecide === true
  const history = receipt ? [...view.decisions.filter(decision => decision.id !== receipt.id), receipt] : view.decisions
  const conflicts = task.unresolvedConflicts.length > 0 || view.proposal?.impact.complete === false
  return <section className="rq-inspection" aria-label="Inspected review">
    <div className="rq-heading"><h3><Eye size={17} aria-hidden="true" />Review {task.id}</h3><Badge tone={task.status === 'expired' || task.status === 'superseded' ? 'warning' : 'neutral'}>{receipt?.outcome ?? task.status}</Badge></div>
    <p className="rq-boundary">Process acceptance only. Deployment permission and business-action approval require separate reviews.</p>
    <dl className="rq-metadata">
      <div><dt>Scope</dt><dd>{task.scope}</dd></div><div><dt>Subject</dt><dd>{task.subjectType} / {task.subjectId}</dd></div>
      <div><dt>Expected revision</dt><dd>{task.revision.revisionId} / version {task.revision.version}<Hash value={task.revision.contentHash} /></dd></div>
      <div><dt>Subject hash</dt><dd><Hash value={task.subjectHash} /></dd></div>
      <div><dt>Requested by</dt><dd>{task.requestedBy.kind === 'human' ? 'Human' : 'Agent'} / {task.requestedBy.id} / {task.requestedBy.authentication}</dd></div>
      <div><dt>Requested</dt><dd><ReviewTime value={task.createdAt} /></dd></div>
      <div><dt>Deadline</dt><dd><ReviewTime value={task.expiresAt} /></dd></div>
      <div><dt>Server decision permission</dt><dd>{view.permissions?.canDecide === true ? 'Permitted for this review; server rechecks on submission' : view.permissions?.reason ?? 'Not supplied; decisions disabled'}</dd></div>
    </dl>
    <p><strong>Review reason:</strong> {task.reason}</p><p>Source scope: {task.sourceIds.join(', ') || 'No source IDs'}</p>
    <section className="rq-state" aria-label="Unresolved conflicts"><h3>Unresolved conflicts</h3>{task.unresolvedConflicts.length > 0 ? <ul>{task.unresolvedConflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}</ul> : <p>None reported.</p>}{conflicts && <p>Approval is blocked. Rejection and changes requests remain subject to server permission.</p>}</section>
    <ReviewChanges view={view} /><ReviewEvidence task={task} /><ReviewSnapshot blueprint={task.snapshot} />
    <section className="rq-section" aria-label="Review decision history"><h3>Decision history</h3>
      {history.length === 0 ? <p>No decision recorded in this response.</p> : history.map(decision => <article className="rq-evidence" key={decision.id}>
        <h4>{decision.outcome} / {decision.id}</h4><p>Human / {decision.reviewer.id} / {decision.reviewer.authentication}</p><p>{decision.reason}</p>
        <dl className="rq-metadata"><div><dt>Decided</dt><dd><ReviewTime value={decision.decidedAt} /></dd></div><div><dt>Decision expires</dt><dd><ReviewTime value={decision.expiresAt} /></dd></div><div><dt>Subject hash</dt><dd><Hash value={decision.subjectHash} /></dd></div></dl>
      </article>)}
    </section>
    {receipt && <p className="rq-state" role="status">Server decision recorded: {receipt.outcome}.{replayed && ' Received after an explicit same-key retry; no new decision identity was requested.'}</p>}
    {blocker && <p className="rq-state" role="status">{blocker}</p>}
    {denial && <p className="rq-error" role="alert">{denial} Refresh the queue before any new decision.</p>}
    {mayDecide && <section className="rq-section" aria-label="Process acceptance decision">
      <div className="rq-ack"><input id="rq-inspected" type="checkbox" checked={inspected} disabled={!!blocker || attempt !== null || receipt !== null} onChange={event => setInspected(event.target.checked)} /><label htmlFor="rq-inspected">I have inspected this exact snapshot, source evidence, changes and scope.</label></div>
      <div className="rq-actions">{(['approved', 'rejected', 'changes-requested'] as const).map(choice => {
        const ActionIcon = outcomeIcons[choice]
        return <button key={choice} type="button" className="button" disabled={!inspected || !!blocker || attempt !== null || receipt !== null || (choice === 'approved' && conflicts)} onClick={() => setOutcome(choice)}><ActionIcon size={16} aria-hidden="true" />{outcomeLabels[choice]}</button>
      })}</div>
      {attempt && !receipt && !denial && <div className="rq-state"><p>Decision outcome not confirmed. A new decision is blocked while this attempt is unresolved.</p><button type="button" className="button" onClick={() => setOutcome(attempt.outcome)}><RefreshCw size={16} aria-hidden="true" />Resume same decision attempt</button></div>}
    </section>}
    {outcome && <DecisionConfirmation view={view} props={props} status={status} outcome={outcome} attempt={attempt} onAttempt={setAttempt} onDenied={setDenial}
      onComplete={(decision, isReplay) => { setReceipt(decision); setReplayed(isReplay); setOutcome(null); setInspected(false); onRecorded(decision) }} onClose={() => setOutcome(null)} />}
  </section>
}

function ReviewQueueSession(props: ReviewQueueViewProps) {
  const [refresh, setRefresh] = useState(0)
  const [offset, setOffset] = useState(0)
  const [tasks, setTasks] = useState<ReviewTask[]>([])
  const [status, setStatus] = useState<ReviewServiceStatus | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    void Promise.allSettled([
      requestReviewJson('/api/governance/status', { signal: controller.signal }),
      requestReviewJson(`/api/processes/${encodeURIComponent(props.process.id)}/reviews?workspaceId=local&limit=${pageSize}&offset=${offset}`, { signal: controller.signal }),
    ]).then(([service, reviews]) => {
      if (!active) return
      const parsed = service.status === 'fulfilled' ? reviewServiceStatusSchema.safeParse(service.value) : null
      setStatus(parsed?.success ? parsed.data : null)
      try {
        if (reviews.status === 'rejected') throw reviews.reason
        const list = z.array(reviewTaskSchema).max(pageSize).parse(reviews.value)
        if (list.some(task => task.workspaceId !== 'local' || task.processId !== props.process.id) || new Set(list.map(task => task.id)).size !== list.length) throw new Error('Review queue scope or identities do not match the selected process.')
        setTasks(list)
      } catch (error) { setFailure(errorMessage(error)) }
      setLoading(false)
    })
    return () => { active = false; controller.abort() }
  }, [props.process.id, refresh, offset])
  const shown = tasks.filter(task => task.scope === 'process-acceptance' && task.subjectType !== 'action-intent')
  const refreshQueue = (nextOffset = offset) => {
    setSelected(null); setLoading(true); setFailure(null); setTasks([]); setStatus(null)
    setOffset(nextOffset); setRefresh(value => value + 1)
  }
  return <section className="review-queue" aria-label="Governed review queue" aria-busy={loading}>
    <header className="rq-heading"><div><h2><ShieldCheck size={20} aria-hidden="true" />Process reviews</h2><p>{props.process.name} / process v{props.process.version} / {props.blueprint.name} v{props.blueprint.version}</p></div><IconButton label="Refresh review queue" onClick={() => refreshQueue()} disabled={loading}><RefreshCw size={18} /></IconButton></header>
    {!loading && (!status?.authenticated || status.status !== 'available' || status.writes === 'denied-by-default') && <div className="rq-state" role="status"><h3>Governed review not available</h3><p>Server authentication or decision authorization is unavailable. Decisions are disabled; any permitted reads remain inspection only.</p></div>}
    {failure && <p className="rq-error" role="alert">{failure}</p>}
    {loading ? <p role="status">Loading review queue...</p> : <>
      {shown.length === 0 && !failure && <p>No process-acceptance reviews on this page.</p>}
      {tasks.length !== shown.length && <p className="rq-muted">{tasks.length - shown.length} review(s) require a separate deployment or business-action scope.</p>}
      <ul className="rq-list" aria-label="Process acceptance reviews">{shown.map(task => <li key={task.id}><button type="button" aria-pressed={selected === task.id} onClick={() => setSelected(task.id)}>
        <span><strong>{task.id}</strong><span>{task.subjectType} / v{task.revision.version} / {task.reason}</span></span><Badge>{task.status}</Badge>
      </button></li>)}</ul>
      <div className="rq-pagination"><IconButton label="Previous review page" disabled={offset === 0} onClick={() => refreshQueue(Math.max(0, offset - pageSize))}><ChevronLeft size={18} /></IconButton><span>Page {Math.floor(offset / pageSize) + 1}</span><IconButton label="Next review page" disabled={tasks.length < pageSize} onClick={() => refreshQueue(offset + pageSize)}><ChevronRight size={18} /></IconButton></div>
      {!selected && shown.length > 0 && <p className="rq-muted">No review selected.</p>}
      {selected && <ReviewDetails key={`${selected}:${refresh}:${offset}`} reviewId={selected} props={props} status={status} onRecorded={decision => setTasks(current => current.map(task => task.id === decision.reviewId ? { ...task, status: decision.outcome, decisionId: decision.id } : task))} />}
    </>}
  </section>
}

export function ReviewQueueView(props: ReviewQueueViewProps) {
  return <ReviewQueueSession key={canonicalDecisionJson(props)} {...props} />
}