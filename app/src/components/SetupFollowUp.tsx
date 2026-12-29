import { useState } from 'react'
import type { CompanyView, Proposal } from '../domain/company-design'
import { actions, followUpInput, type SetupFinding } from '../domain/setup-follow-up'
import type { Journal } from './useSetupJournal'
export function SetupFollowUp({
  journal,
  readOnly,
  row,
  view,
  base,
  dirty,
}: {
  readOnly: boolean
  journal: Journal
  row: SetupFinding
  view: CompanyView
  base: Proposal
  dirty: boolean
}) {
  const [action, choose] = useState<(typeof actions)[number]>('Assign review')
  const [owner, assign] = useState('')
  const [reason, explain] = useState('')
  const [until, expire] = useState('')
  const [confirmed, confirm] = useState(false)
  const [message, say] = useState('')
  const history = journal.records?.filter((r) => r.setting === row.key).slice(0, 30)
  if (!history || journal.error) return null
  const latest = view.history[0]
  const exception = action === 'Temporary exception'
  const allowed =
    row.finding === 'Possible drift' &&
    latest.fingerprint === view.fingerprint &&
    base.fingerprint === view.fingerprint
  const input = followUpInput.safeParse({
    company: view.current.company.id,
    baseline: base.version,
    approval:journal.approval,
    setting: row.key,
    version: latest.version,
    fingerprint: view.fingerprint,
    previous: history.length ? history[0].previous + 1 : 0,
    owner,
    action,
    reason,
    confirmed,
    ...(exception ? { until } : {}),
  })
  function reset() {
    confirm(false)
    say('')
  }
  return (
    <>
      {history.length > 0 && (
        <details>
          <summary>Decision history · latest {history.length}</summary>
          {history.map((entry, i) => (
            <p key={entry.previous}>
              v{entry.version} · {entry.recorded} · {entry.action} · <bdi>{entry.owner}</bdi>
              <br />
              {entry.finding} · <bdi>{entry.reason}</bdi>
              {entry.until && (
                <>
                  {' '}
                  · Through {entry.until} UTC{entry.until < journal.today && ' · Expired'}
                </>
              )}
              {entry.approval!==journal.approval ? ' · Earlier review' : i > 0 && ' · Superseded'}
            </p>
          ))}
        </details>
      )}
      {readOnly ? null : dirty ? (
        <p>Save the draft before recording follow-up.</p>
      ) : (
        row.finding !== 'Matches baseline' && (
          <details>
            <summary>Record follow-up</summary>
            <fieldset disabled={journal.pending} onChange={reset}>
              <legend>
                {row.label} · v{latest.version} against v{base.version}
              </legend>
              <label>
                Next action
                <select value={action} onChange={(e) => choose(e.target.value as typeof action)}>
                  {actions.map((name) => (
                    <option key={name} disabled={name === 'Temporary exception' && !allowed}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Responsible owner
                <input maxLength={160} value={owner} onChange={(e) => assign(e.target.value)} />
              </label>
              <label>
                Reason and next step
                <input maxLength={600} value={reason} onChange={(e) => explain(e.target.value)} />
              </label>
              {exception && (
                <label>
                  Valid through (UTC)
                  <input
                    type="date"
                    min={journal.today}
                    value={until}
                    onChange={(e) => expire(e.target.value)}
                  />
                </label>
              )}
            </fieldset>
            <p>
              Local record only. This leaves the difference visible, sends no message and changes no approvals
              or company settings.
            </p>
            <label>
              <input
                type="checkbox"
                disabled={journal.pending}
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />
              I reviewed this decision for {row.label.toLowerCase()}.
            </label>
            <button
              type="button"
              disabled={
                journal.pending || !input.success || (exception && (!allowed || until < journal.today))
              }
              onClick={async () => {
                if (!input.success || journal.pending) return
                if (await journal.record(input.data)) {
                  confirm(false)
                  assign('')
                  explain('')
                  expire('')
                  choose('Assign review')
                  say('Recorded locally.')
                }
              }}
            >
              Save follow-up
            </button>
            <p role="status">{message}</p>
          </details>
        )
      )}
    </>
  )
}
