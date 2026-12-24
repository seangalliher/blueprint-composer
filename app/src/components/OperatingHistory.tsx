import { useState } from 'react'
import type { ChangeView } from '../domain/company-change'
import { asOf, fieldValue, type Report } from '../domain/operating-history'
import { requestJson } from '../ui/workbench'

function Observation({ report: r }: { report: Report }) {
  return (
    <div>
      <strong>
        {r.target} · Process v{r.version} · Blueprint v{r.revision}
      </strong>
      <p>
        {r.owner} · Reviewer {r.reviewer} · {r.control}
      </p>
      <small>
        {r.start} to {r.end} UTC · {r.reference} · Recorded {new Date(r.recorded).toLocaleString()}
      </small>
    </div>
  )
}

export function OperatingHistory({
  data,
  saved,
  mark,
  wait,
  busy,
  back,
}: {
  data: ChangeView
  saved: (v: ChangeView) => void
  mark: (v: boolean) => void
  wait: (v: boolean) => void
  busy: boolean
  back: () => void
}) {
  const { source, plans, reports } = data
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [date, when] = useState(today)
  const [mode, show] = useState('As-is')
  const [planId, select] = useState(plans[0]?.id)
  const [processId, pick] = useState(source.processes[0]?.source)
  const [status, say] = useState('')
  const [confirmed, confirm] = useState(false)
  const [adding, add] = useState(false)
  const plan = plans.find((p) => p.id === planId)
  const process = source.processes.find((p) => p.source === processId)
  const view = asOf(source, plans, reports, date)
  const ids = new Map(
    [...source.processes, ...(plan?.baseline.processes ?? [])].map((p) => [p.source, p.name]),
  )
  for (const r of view.active) if (!ids.has(r.process)) ids.set(r.process, r.name)
  return (
    <>
      <button type="button" className="button button-secondary" onClick={back}>
        Back to plans
      </button>
      <h3>What’s running?</h3>
      <p>
        Owner reports cover manual work at named sites or teams. Coverage elsewhere is unknown. Plans
        show saved proposals, including undated drafts.
      </p>
      <div className="cp-actions">
        {['As-is', 'To-be', 'Compare'].map((m) => (
          <button
            key={m}
            className={mode === m ? 'button button-primary' : 'button button-secondary'}
            aria-pressed={mode === m}
            onClick={() => show(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <label>
        Operating date (UTC)
        <input type="date" value={date} onChange={(e) => when(e.target.value)} />
      </label>
      {date && (
        <p role="status">
          {view.total} distinct {view.total === 1 ? 'process' : 'processes'} · {view.operating} with
          reports · {view.unknown} unknown · {view.proposed} across all plans
        </p>
      )}
      {mode !== 'As-is' &&
        (plan ? (
          <>
            <label>
              Compare with plan
              <select value={plan.id} onChange={(e) => select(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · v{p.version}
                  </option>
                ))}
              </select>
            </label>
            {plan.schedule ? (
              <p>
                {plan.schedule.owner} · Planned {plan.schedule.start} to {plan.schedule.end} ·{' '}
                {date && date >= plan.schedule.start && date <= plan.schedule.end
                  ? 'Within planned period'
                  : 'Outside planned period'}
              </p>
            ) : (
              <p>No planned dates</p>
            )}
            {plan.fingerprint !== data.fingerprint && (
              <p>Source changed. Showing the saved proposal before any update.</p>
            )}
            <p>
              Proposed invoice tolerance ·{' '}
              {plan.edits.find((e) => e.key === 'tolerance')?.value ||
                plan.baseline.fields.find((f) => f.key === 'tolerance')?.value ||
                'Unknown'}
            </p>
          </>
        ) : (
          <p>Create a change plan to compare proposed work.</p>
        ))}
      {date &&
        Array.from(ids, ([id, name]) => {
          const records = view.active.filter((r) => r.process === id)
          const p = plan?.baseline.processes.find((p) => p.source === id)
          const current = source.processes.find((p) => p.source === id)
          return (
            <article key={id} className="operating-process">
              <h4>{name}</h4>
              <div className={mode === 'Compare' ? 'cp-row' : ''}>
                {mode !== 'To-be' && (
                  <div>
                    <strong>As-is · Manual work</strong>
                    {!records.length && <p>Unknown for this date</p>}
                    {records.map((r) => (
                      <div key={r.previous}>
                        <Observation report={r} />
                        {(!current ||
                          current.version !== r.version ||
                          current.blueprint !== r.blueprint ||
                          current.revision !== r.revision) && <p>Earlier design · Check revision</p>}
                        {mode === 'Compare' && p && (
                          <p>
                            {r.owner === fieldValue(p, 'owner', plan)
                              ? 'Owner retained'
                              : 'Owner changed'}{' '}
                            ·{' '}
                            {r.reviewer === fieldValue(p, 'reviewer', plan)
                              ? 'Reviewer retained'
                              : 'Reviewer changed'}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {mode !== 'As-is' && (
                  <div>
                    <strong>To-be · {plan?.name}</strong>
                    {p ? (
                      <>
                        <p>
                          Based on process v{p.version} · Blueprint v{p.revision}
                        </p>
                        <p>
                          {fieldValue(p, 'owner', plan)} · Reviewer {fieldValue(p, 'reviewer', plan)}
                        </p>
                        <p>
                          Estimated per case · {fieldValue(p, 'minutes', plan)} human minutes ·{' '}
                          {fieldValue(p, 'credits', plan)} credits
                        </p>
                      </>
                    ) : (
                      <p>Outside this plan</p>
                    )}
                  </div>
                )}
              </div>
            </article>
          )
        })}
      <details>
        <summary>All owner reports · {reports.length}</summary>
        {reports
          .slice()
          .reverse()
          .map((r) => (
            <article key={r.previous}>
              <h4>{r.name}</h4>
              <Observation report={r} />
            </article>
          ))}
      </details>
      <p role="status">{status}</p>
      {process && !adding && (
        <button
          className="button button-primary"
          onClick={() => {
            add(true)
            say('')
          }}
        >
          Record manual work
        </button>
      )}
      {process && adding && (
        <form
          onChange={(e) => {
            mark(true)
            if (!(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) confirm(false)
          }}
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy || !confirmed) return
            const values = Object.fromEntries(new FormData(e.currentTarget))
            if (String(values.end) < String(values.start)) {
              say('The last confirmed day must be on or after the first day.')
              return
            }
            if (String(values.owner).trim() !== fieldValue(process,'owner').trim()) {
              say('Enter the process owner role exactly as shown.')
              return
            }
            wait(true)
            try {
              const view = await requestJson<ChangeView>(
                '/api/company-changes/' + source.source + '/manual',
                {
                  method: 'POST',
                  body: JSON.stringify({
                    ...values,
                    process: process.source,
                    confirmed: true,
                    fingerprint: data.fingerprint,
                    previous: reports.length,
                  }),
                },
              )
              saved(view)
              when(String(values.end))
              show('As-is')
              confirm(false)
              add(false)
              mark(false)
              say('Owner report saved locally.')
            } catch {
              say(
                'Could not confirm this report. Check dates and owner, then reopen to check for changes.',
              )
            } finally {
              wait(false)
            }
          }}
        >
          <label>
            Manual process
            <select value={process.source} onChange={(e) => {
              const draft = new FormData(e.currentTarget.form!)
              if (Array.from(draft.values()).some(Boolean) && !window.confirm('Discard this report and switch processes?')) return
              pick(e.target.value)
            }}>
              {source.processes.map((p) => (
                <option value={p.source} key={p.source}>
                  {p.name} · v{p.version}
                </option>
              ))}
            </select>
          </label>
          <div key={process.source}>
            <p>
              Blueprint v{process.revision} · Reviewer {fieldValue(process, 'reviewer')}
            </p>
            <label>
              Site or team
              <input name="target" required maxLength={160} />
            </label>
            <label>
              First confirmed day (UTC)
              <input type="date" name="start" required max={today} />
            </label>
            <label>
              Last confirmed day (UTC)
              <input type="date" name="end" required max={today} />
            </label>
            <label>
              Control in use
              <input name="control" required maxLength={600} />
            </label>
            <label>
              Source reference
              <input name="reference" required maxLength={160} />
            </label>
            <label>
              Confirm owner role · {fieldValue(process, 'owner')}
              <input name="owner" required maxLength={160} />
            </label>
            <p>
              Use a reference without personal data. A newer report for the same team takes precedence on
              overlapping dates.
            </p>
            <label className="cp-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
                required
              />
              The owner confirmed this revision, reviewer and control for these dates.
            </label>
            <button className="button button-primary">Save owner report</button>
          </div>
        </form>
      )}
    </>
  )
}
