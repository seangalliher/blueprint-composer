import { useState } from 'react'
import { downloadText } from '../ui/workbench'
import type { Instruction } from '../domain/sop-diff'
import {
  exampleEvents,
  summarizeEvents,
  type ProcedureScope,
  type ProcedureSummary,
} from '../domain/procedure-events'

export function ProcedureEvidence({
  scope,
  steps,
  summary,
  change,
  busy,
  wait,
  locked,
}: {
  locked: boolean
  scope: ProcedureScope
  steps: Instruction[]
  summary?: ProcedureSummary
  change: (s?: ProcedureSummary) => void
  busy: boolean
  wait: (b: boolean) => void
}) {
  const [error, warn] = useState('')
  async function read(file: File) {
    wait(true)
    warn('')
    change()
    try {
      if (file.size > 2000000) throw Error('Use a log smaller than 2 MB.')
      change(summarizeEvents(JSON.parse(await file.text()), scope, steps))
    } catch (e) {
      warn(
        e instanceof SyntaxError
          ? 'Choose a JSON case log.'
          : e instanceof Error
            ? e.message
            : 'Could not read this log.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <details>
      <summary>Compare with actual practice</summary>
      {locked && (
        <p>
          Case selection is locked while you have review notes. Download your review and reopen to
          compare a different sample.
        </p>
      )}
      <fieldset disabled={locked}>
        <legend>Case selection</legend>
        <p>
          Map de-identified events to the original step IDs. The example contains this design’s
          identifiers and two synthetic cases. Use null for unmapped steps.
        </p>
        <p>
          {scope.company === 'shared'
            ? 'This shared design accepts synthetic cases only. Choose a company copy to review reported cases.'
            : 'For your own log, set source to reported, replace the origin label, population and cases, and keep the design identifiers.'}{' '}
          Keep names and business references out of the file.
        </p>
        <details>
          <summary>Step IDs for this log</summary>
          <ol>
            {steps.map((s) => (
              <li key={s.id}>
                <strong>{s.id}</strong> · {s.action} · {s.role}
              </li>
            ))}
          </ol>
        </details>
        <div className="cp-actions">
          <button
            className="button button-secondary"
            disabled={busy}
            onClick={() =>
              downloadText('procedure-cases.json', JSON.stringify(exampleEvents(scope, steps), null, 2))
            }
          >
            Download example log
          </button>
          <button
            className="button button-secondary"
            disabled={busy}
            onClick={() => {
              warn('')
              change(summarizeEvents(exampleEvents(scope, steps), scope, steps))
            }}
          >
            Try sample cases
          </button>
        </div>
        <label>
          Case log (JSON)
          <input
            type="file"
            disabled={busy}
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void read(file)
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        {summary && (
          <button className="button button-secondary" disabled={busy} onClick={() => change()}>
            Remove case evidence
          </button>
        )}
      </fieldset>
    </details>
  )
}
export function EvidenceSummary({ data: s }: { data: ProcedureSummary }) {
  return (
    <div role="status">
      <p>
        <strong>
          {s.source === 'synthetic' ? 'Synthetic cases' : 'Reported cases · unverified'} · {s.origin}
        </strong>
        <br />
        {s.firstDay} to {s.lastDay} UTC · {s.cases} of {s.population} cases · {s.unknown} unmapped events
        in {s.unknownCases} cases
      </p>
      <p>
        {s.cases < s.population ? 'Partial coverage may bias the comparison. ' : ''}Missing visits can
        reflect optional paths or gaps in logging. Check the source before recommending changes. Only
        totals, dates and the source label accompany your review.
      </p>
    </div>
  )
}
