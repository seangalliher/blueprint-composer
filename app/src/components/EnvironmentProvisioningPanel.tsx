import { useEffect, useRef, useState, type FormEvent, type SyntheticEvent } from 'react'
import { CircleAlert, LoaderCircle, Plus, RefreshCw } from 'lucide-react'
import { Badge } from '../ui/Controls'
import {
  createProvisioning, fetchProvisioning, fetchProvisioningOperation, identityMatch, isWaitedFor, operationBadge, operationScope, operationToShow, planProvisioning, planStillConfirmable, requestProblems, sendOutcomeUnknown, signInDiffers, stopProvisioningOperation,
  type IssuedPlan, type OperationScope, type ProvisioningOperation, type ProvisioningOverview, type ProvisioningRequest,
} from '../ui/provisioning-client'
import { StudioMcpClientError } from '../ui/studio-mcp-client'

type Fields = Record<keyof ProvisioningRequest, string>
type Busy = 'overview' | 'plan' | 'create' | 'check' | 'stop'
const EMPTY_FIELDS: Fields = { name: '', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English', domain: '' }
const FIELD_LABELS: Record<keyof ProvisioningRequest, string> = { name: 'Name', type: 'Type', region: 'Region', currency: 'Currency', language: 'Language', domain: 'Domain (optional)' }
/** What these answers mean is that the plan that was reviewed can no longer be confirmed, so a person reviews a new one. */
const PLAN_GONE_CODES = new Set(['PROVISIONING_PLAN_EXPIRED', 'PROVISIONING_PLAN_STALE', 'PROVISIONING_CONFIRMATION_MISMATCH', 'PROVISIONING_BLOCKED'])
/** What the service answers to a plan or to a confirmation when creating has been turned off. */
const SWITCHED_OFF_CODE = 'PROVISIONING_DISABLED'
/** What the service answers to a confirmation while another request is waited for, which this page may not have been told of. */
const BUSY_CODE = 'PROVISIONING_BUSY'
const PLAN_DROPPED = 'The plan was dropped, because what it was made for has changed: whether creating is turned on, whether the Power Platform CLI is ready, or the accounts that it and Copilot Studio are signed in as. Review a new plan when that is settled.'
/** The request that confirms a plan can fail after the service has sent the request, so a failure that is not a refusal does not say that nothing was sent. */
const SEND_UNKNOWN = 'The answer to the request did not arrive, so it is not known whether the environment is being made. What the Composer has recorded is shown here. Look for the environment in the Power Platform admin center and in the list before you review another plan.'
const SEND_UNKNOWN_UNREAD = `${SEND_UNKNOWN} The Composer could not read what it has recorded either, so select Check again before you make another request.`
/** What is said when an action starts, to a person who cannot see that a button has become a spinner. */
const PROGRESS: Record<Busy, string> = {
  overview: '',
  plan: 'Reviewing the plan…',
  create: 'Sending the request to create the environment…',
  check: 'Looking for the environment…',
  stop: 'Stopping the wait…',
}

const isSwitchedOff = (failure: unknown): boolean => failure instanceof StudioMcpClientError && failure.code === SWITCHED_OFF_CODE
const isBusy = (failure: unknown): boolean => failure instanceof StudioMcpClientError && failure.code === BUSY_CODE
const turnedOff = (current: ProvisioningOverview | null): ProvisioningOverview | null => (current ? { ...current, enabled: false } : current)

/**
 * Where the focus is put when the control that had it has gone, which happens whenever an action replaces the form by the plan, the plan by
 * the request, or a button by another state. Each is a `data-focus` in the panel, and focus that the person moved elsewhere is left alone.
 */
type FocusTarget = 'summary' | 'check-again' | 'form' | 'review' | 'plan' | 'create' | 'alert' | 'result' | 'look' | 'stop'

/** What an action that has ended leaves to be done: where the focus goes, and what is said in words if it cannot go there. */
/**
 * A request that an action settled. What is said of it depends on the sign-in that the page shows, which can change while the action is
 * answered, so it is worked out when it is said, after what the page shows has been drawn, and not when the action ends.
 */
interface Settled {
  operation: ProvisioningOperation
  stillWaiting?: boolean
}

interface Pending {
  target: FocusTarget
  /** What is said in words, or the request that it is said of. */
  message: string | Settled
  /** Whether the message is what an alert on the page says, which the page says itself while the section is open. */
  alerted: boolean
}

/** What a read of the service came to. */
type Reading =
  | { ok: true; dropped: boolean; waiting: boolean }
  | { ok: false; message: string }

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })

function untilText(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(date)
}

function requestedText(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function describe(failure: unknown, fallback: string): string {
  return failure instanceof Error && failure.message ? failure.message : fallback
}

/** What a request is, in words, for a person who is not looking at it. */
function requestWords(operation: ProvisioningOperation, scope: OperationScope): string {
  return `${operation.request.name}: ${operationBadge(operation, scope).label}.`
}

interface ProvisioningPanelProps {
  /** Whether another action of the panel is running, so that two requests never go to the service together. */
  disabled: boolean
  /** The key of the Copilot Studio sign-in that the page shows. What this panel read about the sign-in is not claimed once it is not the one that it was read under. */
  signInKey?: string | undefined
  /** Asks the panel to read the list of environments again, which is where a new environment has to appear before it can be selected. */
  onAvailable: () => void
  /** Says whether this panel is running an action, so that the actions of the rest of the panel wait for it as it waits for them. It must be the same function on every render. */
  onBusyChange: (busy: boolean) => void
}

/**
 * Creates a Sandbox or Developer environment. A person fills in a request, reviews the plan that comes back (what is made, the account
 * that makes it, what could stop it), and confirms it by typing the name of the environment. It looks for the new environment only
 * when asked, so nothing runs in the background, and what it says about a request that has not been answered is that it is not known.
 */
export function EnvironmentProvisioningPanel({ disabled, signInKey, onAvailable, onBusyChange }: ProvisioningPanelProps) {
  const [overview, setOverview] = useState<ProvisioningOverview | null>(null)
  const [fields, setFields] = useState<Fields>(EMPTY_FIELDS)
  const [tried, setTried] = useState(false)
  const [plan, setPlan] = useState<IssuedPlan | null>(null)
  const [typedName, setTypedName] = useState('')
  const [operation, setOperation] = useState<ProvisioningOperation | null>(null)
  const [lookedAt, setLookedAt] = useState<{ id: string; at: Date } | null>(null)
  const [busy, setBusy] = useState<Busy | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Whether what the service has recorded has to be read before another request is taken, because an answer to one was lost.
  const [unsettled, setUnsettled] = useState(false)
  const root = useRef<HTMLDetailsElement>(null)
  // The live region that says what happens. It is written to directly, as an external system is, so that it is the same element for the whole
  // life of the panel and a message is said once, however often the panel is drawn.
  const announcer = useRef<HTMLParagraphElement>(null)
  const pending = useRef<Pending | null>(null)
  const notifiedFor = useRef<string | null>(null)
  const gone = useRef(false)
  const requests = useRef(new Set<AbortController>())

  const problems = requestProblems(fields)
  const active = isWaitedFor(operation)
  // Whether the sign-in that the page shows is not the one that what the service offers was read under, as when it was changed in another tab, or
  // when the same account was signed in to another tenant, and this page has been told since. What was read says nothing of the sign-in that is
  // shown now, so none of it is claimed.
  const signInChanged = signInDiffers(overview, signInKey)
  // Whether a request was made under the sign-in that Copilot Studio has now. Its environment is not offered otherwise.
  const scopeOf = (candidate: ProvisioningOperation): OperationScope => (overview ? (signInChanged ? 'unknown' : operationScope(candidate, overview)) : 'same')
  const scope: OperationScope = operation ? scopeOf(operation) : 'same'
  /** What is said of a request that an action settled, for the sign-in that this draw of the page shows, which is the one that the card shows. */
  const wordsFor = ({ operation: settled, stillWaiting }: Settled): string => (
    stillWaiting ? `${settled.request.name}: still ${operationBadge(settled, scopeOf(settled)).label.toLowerCase()}.` : requestWords(settled, scopeOf(settled))
  )
  // The service takes no request while another is waited for, none when creating is turned off, and none from a page that has to read what it
  // has recorded first or whose reading of the sign-in is out of date.
  const mayCreate = overview?.enabled === true && !active && !unsettled && !signInChanged

  // A request that is still being asked for when the panel goes is ended, so that the service does not act on it for a page that has gone
  // when it has not spent the confirmation yet. What it has spent, it sends, and keeps what became of it for the next time that the panel is opened.
  useEffect(() => {
    gone.current = false
    const open = requests.current
    return () => {
      gone.current = true
      for (const controller of open) controller.abort()
    }
  }, [])

  // The rest of the panel waits while this one runs an action, as this one waits while the rest does.
  useEffect(() => { onBusyChange(busy !== null) }, [busy, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])

  // The list of environments is read again when a request has been found under the sign-in that Copilot Studio has now, whichever answer of
  // the service said so, and once more each time that is so anew: it is not read while the request is under another sign-in or the sign-in
  // cannot be read, and the environment may be in the list when that has passed.
  useEffect(() => {
    if (operation?.state !== 'available' || scope !== 'same') {
      notifiedFor.current = null
      return
    }
    if (notifiedFor.current === operation.id) return
    notifiedFor.current = operation.id
    onAvailable()
  }, [operation, scope, onAvailable])

  /** Says something to a person who cannot see the page. */
  function announce(text: string) {
    if (announcer.current) announcer.current.textContent = text
  }

  /** Starts an action: what the last one said is no longer so, and nothing else starts until it has ended. */
  function begin(kind: Busy) {
    setBusy(kind)
    setError(null)
    announce(PROGRESS[kind])
  }

  /** Says where the focus goes once the action has ended and what it made is on the page, and what is said in words if it cannot go there. */
  function settle(target: FocusTarget, message: string | Settled = '', alerted = false) {
    pending.current = { target, message, alerted }
  }

  /** Shows what went wrong, where the focus goes, and what it was in words when the alert is not on the page, as when the section has been closed. */
  function fail(text: string, target: FocusTarget) {
    setError(text)
    settle(target, text, true)
  }

  /** Runs a request that is ended if the panel goes before it is answered. */
  async function whileOpen<Result>(work: (signal: AbortSignal) => Promise<Result>): Promise<Result> {
    const controller = new AbortController()
    requests.current.add(controller)
    try {
      return await work(controller.signal)
    } finally {
      requests.current.delete(controller)
    }
  }

  /**
   * Reads what the service offers and has recorded, and brings the page up to date with it. A plan that is under review is dropped when it can
   * no longer be confirmed, as far as the reading can tell. Nothing changes the plan while this runs, because every control of the panel waits.
   */
  async function refresh(reviewing: IssuedPlan | null): Promise<Reading> {
    try {
      const next = await whileOpen(signal => fetchProvisioning(fetch, signal))
      if (gone.current) return { ok: false, message: '' }
      setOverview(next)
      // What has been read says what became of every request, so a request whose answer was lost is on the page, and nothing is waiting for it.
      setUnsettled(false)
      // What a person has not changed yet follows what the service offers.
      setFields(current => ({
        ...current,
        type: next.types.includes(current.type as (typeof next.types)[number]) ? current.type : next.types[0] ?? current.type,
      }))
      // The service knows what became of a request, so the one that is shown is brought up to date, and one that was sent from another page,
      // or that was still being sent when this page opened, is not hidden behind an older answer.
      setOperation(current => operationToShow(current, next.operations))
      const waiting = next.operations.some(entry => isWaitedFor(entry))
      if (reviewing && !planStillConfirmable(reviewing, next)) {
        setPlan(null)
        setTypedName('')
        setError(PLAN_DROPPED)
        return { ok: true, dropped: true, waiting }
      }
      return { ok: true, dropped: false, waiting }
    } catch (failure) {
      return { ok: false, message: describe(failure, 'Could not read what the Power Platform CLI offers.') }
    }
  }

  async function load() {
    begin('overview')
    const reading = await refresh(plan)
    if (!reading.ok) fail(reading.message, 'check-again')
    else if (reading.dropped) settle('alert', PLAN_DROPPED, true)
    else settle('check-again')
    setBusy(null)
  }

  function toggled(event: SyntheticEvent<HTMLDetailsElement>) {
    if (event.currentTarget.open && !overview && !disabled && busy === null) void load()
  }

  async function review(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (Object.keys(problems).length > 0 || busy || disabled || unsettled || signInChanged) return
    begin('plan')
    try {
      const request = { ...fields, ...(fields.domain.trim() ? {} : { domain: undefined }) }
      const issued = await whileOpen(signal => planProvisioning(request as ProvisioningRequest, fetch, signal))
      if (gone.current) return
      setPlan(issued)
      setTypedName('')
      settle('plan', 'The plan is ready to review.')
    } catch (failure) {
      if (gone.current) return
      const text = describe(failure, 'The plan could not be made.')
      if (isSwitchedOff(failure)) {
        setOverview(turnedOff)
        fail(text, 'alert')
      } else {
        fail(text, 'review')
      }
    } finally {
      setBusy(null)
    }
  }

  function discardPlan() {
    setPlan(null)
    setTypedName('')
    settle('form')
  }

  async function create() {
    if (!plan || !mayCreate || plan.plan.blockers.length > 0 || typedName !== plan.plan.request.name || busy || disabled) return
    begin('create')
    const confirmed = plan
    try {
      const started = await whileOpen(signal => createProvisioning({ planId: confirmed.planId, planHash: confirmed.planHash, confirmName: typedName }, fetch, signal))
      if (gone.current) return
      setOperation(started)
      setLookedAt(null)
      setPlan(null)
      setTypedName('')
      // The request is announced by its own region when the focus is put on it, and said in words when the focus stays where the person put it.
      settle('result', { operation: started })
    } catch (failure) {
      if (gone.current) return
      if (sendOutcomeUnknown(failure)) {
        // The service may have spent the confirmation and sent the request, and the answer did not arrive. The plan cannot be used again, and
        // nothing else is taken until what the service recorded has been read, so that a request is not made twice by a person who was not told.
        setPlan(null)
        setTypedName('')
        setUnsettled(true)
        const reading = await refresh(null)
        if (gone.current) return
        fail(reading.ok ? SEND_UNKNOWN : SEND_UNKNOWN_UNREAD, 'alert')
      } else if (isBusy(failure)) {
        // Another request is waited for that this page was not told of: the plan was not spent, and what is waited for is read and shown.
        const text = describe(failure, 'An environment is already being created.')
        setError(text)
        const reading = await refresh(plan)
        if (gone.current) return
        if (!reading.ok) settle('create', text, true)
        else if (reading.dropped) settle('alert', PLAN_DROPPED, true)
        else settle(reading.waiting ? 'result' : 'create', text, true)
      } else {
        const text = describe(failure, 'The environment was not created.')
        if (isSwitchedOff(failure)) setOverview(turnedOff)
        if (isSwitchedOff(failure) || (failure instanceof StudioMcpClientError && PLAN_GONE_CODES.has(failure.code))) {
          setPlan(null)
          setTypedName('')
          fail(text, 'alert')
        } else {
          fail(text, 'create')
        }
      }
    } finally {
      setBusy(null)
    }
  }

  async function check() {
    if (!operation || !isWaitedFor(operation) || busy || disabled) return
    begin('check')
    try {
      const next = await whileOpen(signal => fetchProvisioningOperation(operation.id, fetch, signal))
      if (gone.current) return
      setOperation(next)
      setLookedAt({ id: next.id, at: new Date() })
      settle(isWaitedFor(next) ? 'look' : 'result', { operation: next, stillWaiting: isWaitedFor(next) })
    } catch (failure) {
      if (gone.current) return
      fail(describe(failure, 'Could not look for the environment.'), 'look')
    } finally {
      setBusy(null)
    }
  }

  async function stop() {
    if (!operation || operation.state !== 'submitted' || busy || disabled) return
    begin('stop')
    try {
      const stopped = await stopProvisioningOperation(operation.id)
      if (gone.current) return
      setOperation(stopped)
      settle('result', { operation: stopped })
    } catch (failure) {
      if (gone.current) return
      fail(describe(failure, 'Could not stop waiting.'), 'stop')
    } finally {
      setBusy(null)
    }
  }

  // An action that ends with the control that had the focus gone leaves the focus on the page, and a person who cannot see it has no way to
  // know that anything happened. It is put where their attention should go once the action has ended and what it made is on the page. When
  // it cannot be, because the person moved it elsewhere or the section is closed, what happened is said in words: the focus is then left at the
  // heading of the section, which does not say it, and an alert that is on the page is not said twice.
  useEffect(() => {
    const next = pending.current
    if (!next || busy !== null) return
    pending.current = null
    const focused = document.activeElement
    let placed = false
    if (!focused || focused === document.body) {
      const found = root.current?.querySelector<HTMLElement>(`[data-focus="${next.target}"]`)
      found?.focus()
      placed = Boolean(found) && document.activeElement === found
      if (!placed) root.current?.querySelector<HTMLElement>('[data-focus="summary"]')?.focus()
    }
    announce(placed || (next.alerted && root.current?.open === true) ? '' : typeof next.message === 'string' ? next.message : wordsFor(next.message))
  })

  const readiness = overview?.readiness
  const identity = readiness?.identity
  const composerAccount = overview?.composerAccount
  // Whether the CLI acts as the sign-in of Copilot Studio is only said when both say who they are. The service leaves out what it could not
  // read, and that is not the same as one that matches. What was read of the sign-in is not claimed once the page shows another one.
  const match = signInChanged ? 'changed' : overview ? identityMatch(identity, overview) : 'unknown-tool'
  const canRequest = Boolean(overview?.enabled && readiness?.installed && readiness.problems.length === 0 && !active && !unsettled && !signInChanged)
  const badge = operation ? operationBadge(operation, scope) : undefined
  const foundHere = operation?.state === 'available'

  return (
    <>
      {/* It is outside the section, so that what happens is still said when the section is closed. */}
      <p className="sr-only" role="status" ref={announcer} />
      <details className="studio-provisioning" ref={root} onToggle={toggled}>
        <summary data-focus="summary">Admin · Create a new Sandbox or Developer environment (optional)</summary>
        <div className="studio-provisioning-body">
          <p className="studio-mcp-hint">
            Already have an environment? Select it above. Only creating a new environment here requires a separate Power Platform CLI sign-in, a license, database capacity and permission from your organization.
          </p>
          {busy === 'overview' && <p className="studio-mcp-meta" role="status"><LoaderCircle size={14} className="spin" /> Reading what the Power Platform CLI offers…</p>}
          {error && <div className="inline-alert" role="alert" tabIndex={-1} data-focus="alert"><CircleAlert size={16} /><span>{error}</span></div>}

          {!overview && busy === null && (
            <div className="tool-group">
              <button type="button" className="text-button" data-focus="check-again" disabled={disabled} onClick={() => void load()}>
                <RefreshCw size={14} />Check again
              </button>
            </div>
          )}

          {overview && !overview.enabled && (
            <p className="studio-mcp-hint">Creating environments from the Composer is turned off. An administrator can turn it on with <code className="mono">PBC_PROVISIONING_TYPES</code>.</p>
          )}

          {overview?.enabled && readiness && (
            <div className="studio-provisioning-tool">
              {readiness.problems.length > 0 ? (
                <div className="inline-alert" role="alert">
                  <CircleAlert size={16} />
                  <div>
                    <ul>{readiness.problems.map(problem => <li key={problem}>{problem}</li>)}</ul>
                    <p className="studio-mcp-meta">When that is done, select <strong>Check again</strong>.</p>
                  </div>
                </div>
              ) : (
                <p className="studio-mcp-meta">
                  {identity
                    ? <>The Power Platform CLI{readiness.version ? ` ${readiness.version}` : ''} acts as <strong>{identity.account}</strong> in tenant <span className="mono">{identity.tenantId}</span>.</>
                    : <>The Power Platform CLI did not say who it acts as.</>}
                  {match === 'same' && ' That is the account that you signed in to Copilot Studio with.'}
                  {match === 'different-account' && ` You are signed in to Copilot Studio as ${composerAccount}. An environment made as one account may not be visible to the other, so sign the CLI in as ${composerAccount} (pac auth create).`}
                  {match === 'different-tenant' && ` You are signed in to Copilot Studio in tenant ${overview.composerTenantId}. An environment made in one tenant is not visible in the other, so sign the CLI in to that tenant (pac auth create).`}
                  {match === 'unknown-studio' && ' The Composer could not read which account you are signed in to Copilot Studio with, so it cannot tell whether that is the same account. Sign in to Copilot Studio again, then select Check again.'}
                  {match === 'unknown-tenant' && ' That is the account that you signed in to Copilot Studio with, but the Composer could not read the tenant of that sign-in, so it cannot tell whether the CLI acts in the same tenant. Sign in to Copilot Studio again, then select Check again.'}
                  {match === 'changed' && ' The sign-in to Copilot Studio that this page shows is not the one that this was read under, so it is not known whether the CLI acts as that account. Select Refresh above if the sign-in changed, then select Check again.'}
                </p>
              )}
              <div className="tool-group">
                <button type="button" className="text-button" data-focus="check-again" disabled={busy !== null || disabled} onClick={() => void load()}>
                  <RefreshCw size={14} className={busy === 'overview' ? 'spin' : ''} />Check again
                </button>
              </div>
            </div>
          )}

          {operation && badge && (
            <div className="studio-mcp-result studio-provisioning-result" role="group" aria-labelledby="provisioning-result-title">
              <div className="studio-provisioning-state" role="status" aria-atomic="false">
                <div className="studio-mcp-validation-head">
                  <h5 id="provisioning-result-title" className="studio-provisioning-heading" tabIndex={-1} data-focus="result">{operation.request.name}</h5>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </div>
                <p className="studio-mcp-meta">
                  {foundHere && scope === 'different'
                    ? 'The environment was found while Copilot Studio was signed in as another account or in another tenant.'
                    : foundHere && scope === 'unknown'
                      ? 'The environment was found when the request was made, and the Composer cannot confirm that it is in the list of the sign-in that Copilot Studio has now.'
                      : operation.note}
                </p>
                {scope === 'different' && overview ? (
                  <p className="studio-mcp-meta">
                    Copilot Studio is signed in as {overview.composerAccount}{overview.composerTenantId ? ` in tenant ${overview.composerTenantId}` : ''} now, which is not the sign-in that this request was made under, so its environment is probably not in your list, and the Composer does not look for it there. Sign in again as the account that made the request, or look for the environment in the Power Platform admin center.
                  </p>
                ) : null}
                {foundHere && scope === 'unknown' ? (
                  <p className="studio-mcp-meta">
                    {signInChanged ? 'The sign-in to Copilot Studio that this page shows is not the one that this was read under.' : 'The Composer could not read the sign-in that Copilot Studio has now, or its tenant.'} Sign in to Copilot Studio again if you need to, and select <strong>Check again</strong> before you rely on this environment.
                  </p>
                ) : null}
                {lookedAt?.id === operation.id ? <p className="studio-mcp-meta">You last asked at {clock.format(lookedAt.at)}.</p> : null}
              </div>
              <p className="studio-mcp-meta">
                Requested {requestedText(operation.startedAt)}, while Copilot Studio was signed in as {operation.composerIdentity.account}
                {operation.composerIdentity.tenantId ? <> in tenant <span className="mono">{operation.composerIdentity.tenantId}</span></> : null}.
              </p>
              {operation.providerOutput ? <pre className="studio-provisioning-output" tabIndex={0} aria-label="What the Power Platform CLI said">{operation.providerOutput}</pre> : null}
              <div className="tool-group">
                {active && (
                  <button type="button" className="button button-secondary" data-focus="look" disabled={busy !== null || disabled} onClick={() => void check()}>
                    {busy === 'check' ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}{operation.state === 'submitting' ? 'Refresh the state' : 'Check now'}
                  </button>
                )}
                {operation.state === 'submitted' && (
                  <button type="button" className="text-button" data-focus="stop" disabled={busy !== null || disabled} onClick={() => void stop()}>
                    {busy === 'stop' ? <LoaderCircle size={14} className="spin" /> : null}Stop waiting
                  </button>
                )}
                {foundHere && scope === 'same' && (
                  <button type="button" className="button button-secondary" disabled={busy !== null || disabled} onClick={onAvailable}>
                    <RefreshCw size={15} />Refresh the environment list
                  </button>
                )}
              </div>
            </div>
          )}

          {canRequest && !plan && overview && (
            <form className="studio-provisioning-form" onSubmit={event => void review(event)} noValidate>
              {(['name', 'type', 'region', 'currency', 'language', 'domain'] as const).map(field => {
                const message = tried ? problems[field] : undefined
                const id = `provisioning-${field}`
                const common = {
                  id, 'aria-invalid': message ? true : undefined, 'aria-describedby': message ? `${id}-problem` : undefined, disabled: busy !== null || disabled,
                  'data-focus': field === 'name' ? 'form' : undefined,
                }
                return (
                  <div className="field" key={field}>
                    <label htmlFor={id}>{FIELD_LABELS[field]}</label>
                    {field === 'type' ? (
                      <select {...common} value={fields.type} onChange={event => setFields({ ...fields, type: event.target.value })}>
                        {overview.types.map(type => <option key={type} value={type}>{type}</option>)}
                      </select>
                    ) : field === 'region' ? (
                      <select {...common} value={fields.region} onChange={event => setFields({ ...fields, region: event.target.value })}>
                        {[...new Set([fields.region, ...overview.regions])].map(region => <option key={region} value={region}>{region}</option>)}
                      </select>
                    ) : (
                      <input {...common} value={fields[field]} maxLength={field === 'name' ? 100 : 40} autoComplete="off" spellCheck={false} onChange={event => setFields({ ...fields, [field]: event.target.value })} />
                    )}
                    {message && <span id={`${id}-problem`} className="field-hint" role="alert">{message}</span>}
                  </div>
                )
              })}
              <div className="tool-group">
                <button type="submit" className="button button-secondary" data-focus="review" disabled={busy !== null || disabled}>
                  {busy === 'plan' ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}Review the plan
                </button>
              </div>
            </form>
          )}
          {overview?.enabled && active && <p id="provisioning-active-hint" className="studio-mcp-hint">A request to create an environment is open, so another cannot be made yet. It is settled when the environment has been found or the request has failed, or you can stop waiting for it once the provider has taken it.</p>}
          {overview?.enabled && unsettled && <p className="studio-mcp-hint">The Composer has to read what it recorded before it takes another request. Select <strong>Check again</strong>.</p>}
          {overview?.enabled && signInChanged && !unsettled && <p className="studio-mcp-hint">The sign-in to Copilot Studio that this page shows is not the one that the Composer read what it offers under, so it takes no request until the two agree. Select <strong>Refresh</strong> above if the sign-in changed, then select <strong>Check again</strong>.</p>}

          {plan && (
            <section className="studio-provisioning-plan" aria-labelledby="provisioning-plan-title">
              <h5 id="provisioning-plan-title" className="studio-provisioning-heading" tabIndex={-1} data-focus="plan">Review this plan</h5>
              <dl className="studio-provisioning-facts">
                <div><dt>Environment</dt><dd>{plan.plan.request.name}</dd></div>
                <div><dt>Type</dt><dd>{plan.plan.request.type}</dd></div>
                <div><dt>Region</dt><dd>{plan.plan.request.region}</dd></div>
                <div><dt>Currency</dt><dd>{plan.plan.request.currency}</dd></div>
                <div><dt>Language</dt><dd>{plan.plan.request.language}</dd></div>
                {plan.plan.request.domain ? <div><dt>Domain</dt><dd>{plan.plan.request.domain}</dd></div> : null}
                <div><dt>Made as</dt><dd>{plan.plan.providerIdentity?.account ?? 'Not known'}</dd></div>
                <div><dt>Made in tenant</dt><dd className="mono">{plan.plan.providerIdentity?.tenantId ?? 'Not known'}</dd></div>
                <div><dt>Copilot Studio sign-in</dt><dd>{plan.plan.composerIdentity.account}</dd></div>
                <div><dt>Copilot Studio tenant</dt><dd className="mono">{plan.plan.composerIdentity.tenantId ?? 'Not known'}</dd></div>
                <div><dt>Cost</dt><dd>{plan.plan.cost}</dd></div>
              </dl>
              {plan.plan.blockers.length > 0 && (
                <div className="inline-alert" role="alert">
                  <CircleAlert size={16} />
                  <div>
                    <strong>This plan cannot be confirmed yet.</strong>
                    <ul>{plan.plan.blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>
                  </div>
                </div>
              )}
              <ul className="studio-provisioning-notes">{plan.plan.notes.map(note => <li key={note}>{note}</li>)}</ul>
              <p className="studio-mcp-meta">This plan can be confirmed until {untilText(plan.plan.expiresAt)}.</p>
              {plan.plan.blockers.length === 0 && (
                <div className="studio-mcp-confirm">
                  <div className="field">
                    <label htmlFor="provisioning-confirm">Type <strong>{plan.plan.request.name}</strong> to confirm</label>
                    <input id="provisioning-confirm" value={typedName} autoComplete="off" spellCheck={false} disabled={busy !== null || disabled} onChange={event => setTypedName(event.target.value)} />
                  </div>
                  <div className="tool-group">
                    <button type="button" className="button button-primary" data-focus="create" aria-describedby={active ? 'provisioning-active-hint' : undefined} disabled={typedName !== plan.plan.request.name || !mayCreate || busy !== null || disabled} onClick={() => void create()}>
                      {busy === 'create' ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}Create the environment
                    </button>
                    <button type="button" className="text-button" disabled={busy !== null || disabled} onClick={discardPlan}>Change the request</button>
                  </div>
                </div>
              )}
              {plan.plan.blockers.length > 0 && (
                <div className="tool-group">
                  <button type="button" className="text-button" disabled={busy !== null || disabled} onClick={discardPlan}>Change the request</button>
                </div>
              )}
            </section>
          )}
        </div>
      </details>
    </>
  )
}
