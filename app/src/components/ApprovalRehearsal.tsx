import { useState } from 'react'
import { z } from 'zod'
import { managedProcessSchema, studioWorkflowIdentity, type ManagedProcess } from '../domain/process-catalog'
import type { StudioMcpValidation } from '../ui/studio-mcp-client'

const starting = 'Starting Teams test…'
const offer = z.discriminatedUnion('state', [
  z.object({ state: z.literal('ready'), key: z.uuid(), name: z.string() }),
  z.object({
    state: z.literal('linked'),
    name: z.string(),
    source: z.number(),
    live: z.enum(['Draft', 'Activated']),
    revision: z.string(),
    pending: z.boolean(),
    key: z.uuid().optional(),
    outcome: z.string().optional(),
    url: z.string().refine((url) => !!studioWorkflowIdentity(url)),
  }),
  z.object({ state: z.literal('uncertain') }),
  z.object({ state: z.literal('unavailable') }),
])
const preview = z.object({ verified: z.literal(true), draft: offer.optional() })

export function ApprovalRehearsal({
  process,
  manual,
  validation,
  role,
  identity,
  account,
  disabled,
  busy,
  saved,
}: {
  process: ManagedProcess
  manual: { id: string; label: string; lane: string }[]
  validation: StudioMcpValidation
  role: string
  identity: string
  account: string
  disabled: boolean
  busy: (value: boolean) => void
  saved: (value: ManagedProcess) => void
}) {
  const [checked, setChecked] = useState<z.infer<typeof preview>>()
  const [error, setError] = useState('')
  const [outcome, report] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [requestedAt, setRequestedAt] = useState('')
  const [send, allow] = useState(false)
  const [pending, setPending] = useState('')
  const [confirmed, confirm] = useState(false)
  const draft = checked?.draft
  const invoice = process.bpc?.bpcSequenceId === '75.50.020.000'
  const card = invoice ? 'Supplier invoice review' : 'Simulated manager review'
  const input = {
    processId: process.id,
    processVersion: process.version,
    blueprintVersion: validation.plan.blueprintVersion,
    signInKey: identity,
    environment: validation.environmentId,
    fingerprint: validation.ownedFieldsHash,
  }

  async function submit(create: boolean) {
    if (pending || disabled || (create && (!confirmed || draft?.state !== 'ready'))) return
    setError('')
    report('')
    allow(false)
    setPending(create ? 'Creating draft…' : 'Checking Teams…')
    busy(true)
    confirm(false)
    setChecked(undefined)
    try {
      const response = await fetch('/api/studio/mcp/' + (create ? 'approval-draft' : 'approval-preview'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          create && draft?.state === 'ready'
            ? { input, key: draft.key, name: draft.name, confirm: 'create-unpublished' }
            : input,
        ),
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (create) saved(managedProcessSchema.parse(data.process))
      else {
        const verified = preview.parse(data)
        setRecovering(false)
        if (verified.draft?.state !== 'linked' || !verified.draft.pending) setRequestedAt('')
        setChecked(verified)
      }
    } catch {
      setError(
        create
          ? 'Creation could not be confirmed. Check Studio and reload the process before proceeding.'
          : 'Unable to verify the routes. Check your sandbox and Teams connection, then validate the draft again.',
      )
    } finally {
      setPending('')
      busy(false)
    }
  }

  async function test() {
    if (
      disabled ||
      pending ||
      draft?.state !== 'linked' ||
      !draft.key ||
      (!draft.pending && (!send || !confirmed || draft.live !== 'Draft'))
    )
      return
    busy(true)
    if (!draft.pending) setRequestedAt(new Date().toLocaleTimeString())
    setPending(draft.pending ? 'Checking history…' : starting)
    setError('')
    report('')
    setChecked(undefined)
    confirm(false)
    allow(false)
    try {
      const r = await fetch('/api/studio/mcp/approval-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input,
          key: draft.key,
          revision: draft.revision,
          confirm: draft.pending
            ? 'inspect-and-disable'
            : { activateAndDisable: true, sendOneTestToSelf: true },
        }),
      })
      if (!r.ok) throw Error()
      const { result, matched } = z
        .object({
          disabled: z.literal(true),
          matched: z.boolean().optional(),
          result: z.enum(['owner', 'brief', 'revision', 'inconclusive', 'waiting', 'unresolved']),
        })
        .parse(await r.json())
      const explanation = {
        owner: 'Approval led to owner review.',
        brief:
          'The workflow flagged the price difference and recorded review of the brief. Nothing was posted.',
        revision: invoice
          ? 'The workflow flagged the price difference. The brief was returned for revision.'
          : 'The decision led to revision.',
        inconclusive: 'The actions did not prove a decision.',
        waiting: 'The existing run is still waiting. A late Teams response can still finish it.',
        unresolved: 'The start is unresolved. Check Studio history. Do not repeat the test.',
      }
      setRecovering(result === 'waiting' || result === 'unresolved')
      report(
        'Workflow off. ' +
          explanation[result] +
          (matched === false ? ' Based on the only new run in Studio history.' : ''),
      )
    } catch {
      setRecovering(true)
      setError(
        'Check the workflow in Studio now. Verify it is off, then check approval routes to recover the test. Do not repeat the run.',
      )
    } finally {
      setPending('')
      busy(false)
    }
  }

  return (
    <details>
      <summary>Check Teams approval for {role}</summary>
      <p>
        Check a separate sandbox workflow with your own Teams connection. The ordinary review draft below
        still omits approval.
      </p>
      {manual.length > 0 && (
        <details>
          <summary>Manual preparation · {manual.length} steps</summary>
          <p>
            Supply and check these inputs before review. This rehearsal uses synthetic evidence. It cannot
            perform these tasks in your systems.
          </p>
          <ol>
            {manual.map((n) => (
              <li key={n.id}>
                {n.lane === 'Unassigned' ? 'Operator' : n.lane} · {n.label}
              </li>
            ))}
          </ol>
        </details>
      )}
      {invoice && (
        <p>
          Test a one-unit invoice for $101.50 against a $100 purchase order. The workflow checks supplied
          quantities, receipt, duplicate flag and regional reference, then flags a difference above 1%. Review
          the brief only. No Finance lookup, journal entry, posting or payment.
        </p>
      )}
      <button
        type="button"
        className="button button-secondary"
        disabled={disabled || !!pending}
        onClick={() => void submit(false)}
      >
        {recovering ? 'Refresh existing test (read-only)' : 'Check approval routes (read-only)'}
      </button>
      {pending && <p role="status">{pending}</p>}
      {(pending === starting || recovering || (draft?.state === 'linked' && draft.pending)) && (
        <p>
          In Teams, open the newest <strong>Composer sandbox • {card}</strong> card for {account}.
          {requestedAt && <> Test requested at {requestedAt} local time.</>}{' '}
          If you already responded, wait for Studio to record your decision.
          {recovering && <> Refresh the existing test, then choose <strong>Check history and turn off</strong>. This sends no new card.</>}
        </p>
      )}
      {outcome && <p role="status">{outcome}</p>}
      {error && <p role="alert">{error}</p>}
      {checked && draft?.state !== 'linked' && (
        <p role="status">
          Studio accepted the test definition.{' '}
          {invoice
            ? 'Approval records the review of the discrepancy brief.'
            : 'Your approval leads to owner review.'}{' '}
          Rejection leads to revision. No card was sent.
        </p>
      )}
      {draft?.state === 'ready' && (
        <>
          <h4>{draft.name}</h4>
          <p>
            {validation.environmentName} · Process v{process.version} · Blueprint v{input.blueprintVersion}
          </p>
          <p>
            Creating this draft saves your agent instructions and source excerpts in Studio. When run, the
            agent reviews supplied details. A fixed test card goes to {account} only. No ERP actions are
            included.
          </p>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => confirm(e.target.checked)}
              disabled={disabled}
            />
            Create one unpublished Teams draft in {validation.environmentName} and link it to this process.
          </label>
          <button
            type="button"
            className="button button-primary"
            disabled={!confirmed || disabled}
            onClick={() => void submit(true)}
          >
            Create Teams draft
          </button>
        </>
      )}
      {draft?.state === 'linked' && (
        <>
          <p>
            <a href={draft.url} target="_blank" rel="noreferrer">
              {draft.name}
            </a>{' '}
            · Created from process v{draft.source} · Current process v{process.version} · {draft.live}
          </p>
          {draft.outcome && (
            <p>
              {draft.pending ? 'Previous completed test' : 'Last result'} ·{' '}
              {draft.outcome === 'brief'
                ? 'Discrepancy brief reviewed'
                : draft.outcome === 'owner'
                  ? 'Owner review'
                  : draft.outcome === 'revision'
                    ? 'Revision required'
                    : 'Inconclusive'}
            </p>
          )}
          {draft.key && (
            <>
              <p>
                {validation.environmentName} · Studio revision {draft.revision}
              </p>
              {draft.pending ? (
                <p>A test was started earlier. Check its outcome without sending another card.</p>
              ) : (
                <>
                  <p>
                    Keep Composer open. Look for <strong>Composer sandbox • {card}</strong> in Teams.
                    This test requires a saved sign-in and can consume Copilot credits.
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={confirmed}
                      onChange={(e) => confirm(e.target.checked)}
                    />
                    Activate this revision for one rehearsal and turn it off afterward.
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={send}
                      onChange={(e) => allow(e.target.checked)}
                    />
                    Send one synthetic test card to {account} in Teams. No ERP transactions.
                  </label>
                </>
              )}
              <button
                type="button"
                className="button button-primary"
                disabled={disabled || (!draft.pending && (!send || !confirmed))}
                onClick={() => void test()}
              >
                {draft.pending ? 'Check history and turn off' : 'Run one Teams test'}
              </button>
            </>
          )}
        </>
      )}
      {draft?.state === 'uncertain' && (
        <p role="alert">
          An earlier creation is on record. Check Studio and the saved process link before making another
          design.
        </p>
      )}
      {draft?.state === 'unavailable' && (
        <p>Draft creation is unavailable. Check the number of linked workflows.</p>
      )}
    </details>
  )
}
