import { InvoiceOutcomeCheck } from './InvoiceOutcomeCheck'
import { ChangePlans } from './ChangePlans'
import { ReceiptPattern } from './ReceiptPattern'
import { useState } from 'react'
import { reviewHistory, type goalEvidence } from '../domain/goal-evidence'
import type { GoalTrace } from '../domain/goal-trace'
import type { Journal } from '../domain/improvements'
import { units, assess } from '../domain/outcome-review'
import { requestJson } from '../ui/workbench'

export function OutcomeReview({
  prefix,
  row,
  trace,
  saved,
}: {
  prefix: string
  row: ReturnType<typeof goalEvidence>[number]
  trace: GoalTrace
  saved: (journal: Journal) => void
}) {
  const [busy, setBusy] = useState(false)
  const [status, say] = useState('')
  const [unit, choose] = useState<(typeof units)[number]>(units[0])
  const [start, from] = useState('')
  const [end, until] = useState('')
  const [aligned, confirm] = useState(false)
  const [result, select] = useState(trace.paths[0].result.id)
  const scope = { unit, start, end, aligned }
  const { reading, reasons } = assess(row, scope)
  const complete = start && end && start <= end
  const latest = new Map(row.reviews.filter(r=>r.revision===trace.revision).map(r=>[r.result,r]))
  const current = new Set(row.revisionCurrent ? trace.paths.map(p=>latest.get(p.result.id)) : [])
  return (
    <details>
      <summary>Review against a target · {row.reviews.length} saved</summary>
      {row.reviews
        .slice()
        .reverse()
        .map((r) => {
          const { prior, changed, superseded } = reviewHistory(row.reviews, r)
          return <article key={r.previous} tabIndex={-1} id={prefix + '-' + r.previous} aria-label={r.decision + ' · ' + r.target.metric}>
            <strong>
              {superseded && 'Superseded · '}{r.decision} · {r.target.metric} · {r.target.period}
            </strong>
            {prior && <div>
              <p>Same invoice sample. {changed.length ? 'Changed fields · ' + changed.join(', ') : 'No review fields changed.'}</p>
              <button type="button" onClick={() => {
                const previous = document.getElementById(prefix + '-' + prior.previous)
                previous?.focus({preventScroll:true})
                previous?.scrollIntoView({block:'center'})
              }}>Previous review · {prior.decision}</button>
            </div>}
            <p>
              {r.target.baseline} → {r.target.target} · {r.owner} · Company goals v{r.revision}
              {trace.revision !== r.revision && ' · Earlier goals'} ·{' '}
              {new Date(r.recorded).toLocaleString()}
            </p>
            <p>
              {r.population} · {r.start} to {r.end} UTC · {r.unit} · {r.reading?.toFixed(2) ?? 'unknown'}
            </p>
            <p>
              {r.reasons.length
                ? 'Context only · ' + r.reasons.join(' · ')
                : 'Scope confirmed at review · Operator report'}
            </p>
            {r.unit === 'Correct cases (%)' && !row.simulation && row.revisionCurrent &&
              r.revision === trace.revision && r.aligned && !r.reasons.length && (
                <InvoiceOutcomeCheck
                  url={'/api/invoice-journal/' + encodeURIComponent(row.sample.trace.process)}
                  reference={row.reference}
                  cohort={row.stage}
                  review={{ previous: r.previous, result: r.result, revision: r.revision }}
                />
              )}
            {r.feedback && <p>Qualitative feedback · {r.feedback}</p>}
            <p>Reason · {r.reason}</p>
            {r.decision==='Explore a change' && current.has(r) &&
              <ChangePlans company={row.sample.trace.company} origin={{process:row.sample.trace.process,
                review:{reference:row.reference,stage:row.stage,previous:r.previous,result:r.result,revision:r.revision}}}/>}
            {row.stage === 'later' && current.has(r) &&
              r.decision === 'Keep current design' && <ReceiptPattern key={r.recorded} />}
          </article>
        })}
      <form
        className="pf-form outcome-review"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || !complete) return
          const form = e.currentTarget
          const fields = Object.fromEntries(new FormData(form))
          setBusy(true)
          say('')
          try {
            const journal = await requestJson<Journal>(
              '/api/invoice-journal/' + encodeURIComponent(row.sample.trace.process) + '/review',
              {
                method: 'POST',
                body: JSON.stringify({
                  ...fields,
                  ...scope,
                  result,
                  revision: trace.revision,
                  reference: row.reference,
                  stage: row.stage,
                  previous: row.previous,
                }),
              },
            )
            form.reset()
            confirm(false)
            from('')
            until('')
            saved(journal)
            say('Saved locally. Company targets are unchanged.')
          } catch {
            say(
              'Could not confirm the review. Reopen the company model and check the latest sample before retrying.',
            )
          } finally {
            setBusy(false)
          }
        }}
      >
        <fieldset disabled={busy}>
          <legend>Assess this sample</legend>
          <label>
            Company target
            <select
              value={result}
              onChange={(e) => {
                select(e.target.value)
                confirm(false)
              }}
            >
              {trace.paths.map(({ result: r, objective }) => (
                <option key={r.id} value={r.id}>
                  {objective.name} · {r.metric} · {r.target} · {r.period}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sample measure
            <select
              value={unit}
              onChange={(e) => {
                choose(units[e.target.selectedIndex])
                confirm(false)
              }}
            >
              {units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </label>
          <label>
            Cases covered
            <input
              required
              name="population"
              maxLength={500}
              onChange={() => confirm(false)}
              placeholder="All short deliveries for this company"
            />
          </label>
          <label>
            Period start (UTC)
            <input
              type="date"
              required
              value={start}
              onChange={(e) => {
                from(e.target.value)
                confirm(false)
              }}
            />
          </label>
          <label>
            Period end (UTC)
            <input
              type="date"
              required
              min={start}
              value={end}
              onChange={(e) => {
                until(e.target.value)
                confirm(false)
              }}
            />
          </label>
          <label>
            <input type="checkbox" checked={aligned} onChange={(e) => confirm(e.target.checked)} /> The
            measure, unit, population and period match this target.
          </label>
          <p aria-live="polite">
            Sample reading · {reading?.toFixed(2) ?? 'unknown'} ·{' '}
            {!complete
              ? 'Check reporting dates'
              : reasons.length
                ? 'Context only · ' + reasons.join(' · ')
                : 'Scope confirmed · Operator report'}
          </p>
          <label>
            Qualitative feedback (optional)
            <textarea name="feedback" maxLength={500} />
          </label>
          <label>
            Next step
            <select name="decision" required defaultValue="">
              <option value="">Choose a decision</option>
              <option>Collect more evidence</option>
              <option>Keep current design</option>
              <option>Explore a change</option>
            </select>
          </label>
          <label>
            Reason for decision
            <textarea required name="reason" maxLength={500} />
          </label>
          <small>Use role names and summaries. Saved with this sample in your local workspace.</small>
          <button disabled={!complete}>Save review</button>
        </fieldset>
        <p role="status">{status}</p>
      </form>
    </details>
  )
}
