import { useState } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import type { Rates } from '../domain/invoice-cost'
import { reconcile, traceExample } from '../domain/invoice-trace'

export function InvoiceEvidence({
  company,
  p,
  b,
  c,
  rates,
  sample,
}: {
  company: string
  p: ManagedProcess
  b: Blueprint
  c?: Collection
  rates: Rates
  sample: boolean
}) {
  const [text, set] = useState('')
  let report
  try {
    if (text) report = reconcile(JSON.parse(text), company, p, b, rates, c)
  } catch {
    report = null
  }
  const show = (n: number | null) => (n === null ? 'Missing' : Number(n.toFixed(2)))
  return (
    <details>
      <summary>Compare with case evidence</summary>
      <p>
        Check the assisted source v{b.version} against the same mix of invoices. Only paste consented,
        de-identified JSON. Data stays in this view. Clear before leaving.
      </p>
      <button
        className="button button-secondary"
        onClick={() => set(JSON.stringify(traceExample(company, p, b, c), null, 2))}
      >
        Try synthetic cases
      </button>
      <button className="button button-secondary" onClick={() => set('')}>
        Clear evidence
      </button>
      {!sample && (
        <>
          <p>
            For observed data, set source to observed and supply a linked published workflow URL as deployment
            and its exact service revision as revision. Use null for missing values. Each ordered event
            represents one step visit. Include retries in its credits.
          </p>
          <textarea
            aria-label="Case evidence JSON"
            rows={5}
            style={{ width: '100%' }}
            value={text}
            maxLength={200000}
            onChange={(e) => set(e.target.value)}
          />
        </>
      )}
      {report === null && (
        <p role="alert">
          Check the JSON, case IDs, company, process, workflow revision, steps and event order.
        </p>
      )}
      {report && (
        <div aria-live="polite">
          <p>
            <strong>
              {report.source === 'synthetic' ? 'Synthetic sample' : 'Reported observations'} · No independent
              verification
            </strong>{' '}
            · {report.count} of {report.population} invoices.{' '}
            {report.count < report.population
              ? 'Partial coverage can bias results.'
              : 'Check for omitted cases.'}
          </p>
          <p>
            {report.deviations} paths differ from replay · {report.repeats} repeated steps ·{' '}
            {show(report.correct)} correct vs {show(report.model.correct)} modeled
          </p>
          <p>
            {show(report.minutes)} work minutes vs {show(report.model.hours * 60)} modeled ·{' '}
            {show(report.credits)} credits vs {show(report.model.credits)} modeled{' '}
            {report.credits !== null && (
              <>
                · Difference {show((report.credits - report.model.credits) * rates.price)} {rates.currency} at
                selected rate
              </>
            )}
          </p>
        </div>
      )}
    </details>
  )
}
