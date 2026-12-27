import { InvoiceImpact } from './InvoiceImpact'
import { InvoiceOutcomeCheck } from './InvoiceOutcomeCheck'
import { useEffect, useState } from 'react'
import type { Feedback, Journal, Sample } from '../domain/improvements'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Collection } from '../domain/collections'
import { repeatedVisits, traceExample } from '../domain/invoice-trace'
import { requestJson } from '../ui/workbench'

function Results({ sample: s, label, url, reference }: { sample: Sample; label: 'Before'|'After'; url:string; reference:string }) {
  const r = s.summary
  // Older summaries missed consecutive visits with zero or missing readings.
  const visits = s.trace.records.map(record => repeatedVisits(record.events))
  const per = (n: number | null) => (n === null ? 'Missing' : (n / r.count).toFixed(2))
  return (
    <div>
      <strong>
        {label} · {r.source === 'synthetic' ? 'Synthetic' : 'Observed · operator report'}
      </strong>
      <p>
        {r.count} of {r.population} cases · {r.deviations} path deviations · {visits.reduce((total, n) => total + n, 0)} repeated visits
      </p>
      <p>
        {per(r.minutes)} minutes and {per(r.credits)} credits per case ·{' '}
        {r.correct === null ? 'Quality missing' : ((100 * r.correct) / r.count).toFixed(1) + '% correct'}
      </p>
      <p>
        Model · {per(r.model.hours * 60)} minutes and {per(r.model.credits)} credits per case
      </p>
      <details>
        <summary>Review case paths and deployment</summary>
        <p>
          Process v{s.trace.processVersion} · Blueprint v{s.trace.version} · {s.trace.deployment} ·{' '}
          {s.trace.revision}
        </p>
        {s.trace.records.map((r, i) => (
          <p key={r.case}>
            <b>
              {r.case} · {r.scenario}
            </b>{' '}
            {s.summary.paths[i].difference?.description ?? (s.summary.paths[i].deviation ? 'Path differs' : '')}
            {s.summary.paths[i].deviation && <br />}
            {visits[i] > 0 ? visits[i] + ' repeated · ' : ''}
            {r.events.map((e) => e.step).join(' → ')}
          </p>
        ))}
      </details>
      {s.trace.source==='observed' && <InvoiceOutcomeCheck url={url} reference={reference} cohort={label==='Before'?'baseline':'later'} />}
    </div>
  )
}
export function ImprovementJournal({
  p,
  b,
  base,
  c,
  company,
  stage,
}: {
  p: ManagedProcess
  b: Blueprint
  base: Blueprint
  c?: Collection
  company: string
  stage: (f: Feedback) => void
}) {
  const [expanded, expand] = useState(false)
  const url = '/api/invoice-journal/' + encodeURIComponent(p.id)
  const [data, set] = useState<Journal>()
  const [error, warn] = useState('')
  const [text, change] = useState('')
  const [consent, confirm] = useState(false)
  useEffect(() => {
    let active = true
    requestJson<Journal>(url)
      .then((j) => {
        if (active) set(j)
      })
      .catch(() => {
        if (active) warn('History unavailable. Reopen Compare to retry.')
      })
    return () => {
      active = false
    }
  }, [url])
  async function record(reference: string) {
    try {
      const next = await requestJson<Journal>(url, {
        method: 'POST',
        body: JSON.stringify({ reference, consent, trace: JSON.parse(text) }),
      })
      set(next)
      confirm(false)
      change('')
      warn('')
    } catch {
      warn(
        'Use later cases with distinct IDs and the same evidence type. Check deployment, revision and step IDs.',
      )
    }
  }
  return (
    <details className="journal" onToggle={e=>expand(e.currentTarget.open)}>
      <summary>Optimize & Reuse · Improvement history {data ? '(' + data.history.length + ')' : ''}</summary>
      {error && <p role="alert">{error}</p>}
      <p>
        Optimize this company in Monthly economics → Compare with case evidence. Reuse applies a reviewed
        receipt check to your local design. Each company keeps its own steps and rates.
      </p>
      {expanded && <InvoiceImpact key={JSON.stringify([company,p.id,b.id,b.version])}/>}
      {base.version === b.version &&
        data?.patterns.map((x) => (
          <p key={x.id}>
            Check receipts before invoicing · {x.source} · {x.id.slice(0, 8)}{' '}
            <button
              className="button button-secondary"
              onClick={() => stage({ kind: 'Reuse', reference: x.id })}
            >
              Review for reuse
            </button>
          </p>
        ))}
      {data?.history.map((row) => (
        <article key={row.id}>
          <strong>
            {row.action.kind} · v{row.before} → v{row.after} · {row.owner} · {row.recorded.slice(0, 10)}
          </strong>
          {row.action.kind === 'Reuse' ? (
            <p>Adopted receipt check · reference {row.action.reference.slice(0, 8)}</p>
          ) : (
            <p>
              Receipt check · {row.action.share ? 'Reusable' : 'Private'} · {row.id.slice(0, 8)}
            </p>
          )}
          {row.baseline && (
            <>
              <div className="journal-results">
                <Results url={url} reference={row.id} sample={row.baseline} label="Before" />
                {row.later ? (
                  <Results url={url} reference={row.id} sample={row.later} label="After" />
                ) : (
                  <strong>After · No evidence yet</strong>
                )}
              </div>
              <p>
                Case mix and missing records can bias comparisons. Uploaded observations alone do not establish independent verification. Review source
                records before attributing gains.
              </p>
              {!row.later && row.after === b.version && base.version === row.before && (
                <>
                  {row.baseline.trace.source === 'synthetic' && (
                    <button
                      className="button button-secondary"
                      onClick={() => change(JSON.stringify(traceExample(company, p, base, c, b), null, 2))}
                    >
                      Try later synthetic cases
                    </button>
                  )}
                  <p>
                    Use the new revision’s steps and published workflow for observed results. Only supply
                    distinct cases from a later period.
                  </p>
                  <textarea
                    aria-label="Later evidence JSON"
                    value={text}
                    maxLength={200000}
                    onChange={(e) => {
                      confirm(false)
                      change(e.target.value)
                    }}
                  />
                  <label>
                    <input type="checkbox" checked={consent} onChange={(e) => confirm(e.target.checked)} />{' '}
                    Save this de-identified follow-up permanently in this workspace.
                  </label>
                  <button
                    className="button button-secondary"
                    disabled={!consent || !text}
                    onClick={() => record(row.id)}
                  >
                    Record follow-up
                  </button>
                </>
              )}
            </>
          )}
        </article>
      ))}
    </details>
  )
}
