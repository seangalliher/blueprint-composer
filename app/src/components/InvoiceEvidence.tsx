import { ObservedCases } from './ObservedCases'
import type { Feedback } from '../domain/improvements'
import { useState } from 'react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import type { Rates } from '../domain/invoice-cost'
import { reconcile, traceExample } from '../domain/invoice-trace'

export function InvoiceEvidence({
  stage,
  company,
  p,
  b,
  c,
  rates,
  sample,
}: {
  stage?: (f: Feedback) => void
  company: string
  p: ManagedProcess
  b: Blueprint
  c?: Collection
  rates: Rates
  sample: boolean
}) {
  const [open,expand]=useState(false)
  const [share, publish] = useState(false)
  const [text, set] = useState('')
  let report
  try {
    if (text) report = reconcile(JSON.parse(text), company, p, b, rates, c)
  } catch {
    report = null
  }
  const show = (n: number | null) => (n === null ? 'Missing' : Number(n.toFixed(2)))
  return (
    <details onToggle={e=>expand(e.currentTarget.open)}>
      <summary>Compare with case evidence</summary>
      {open && <ObservedCases key={JSON.stringify([company,p.id,p.version,b.id,b.version])} company={company} p={p} b={b} sample={sample}/>}
      <p>
        Check the assisted source v{b.version} against the same mix of invoices. Only paste consented,
        de-identified JSON. Only a reviewed Optimize draft saves this evidence locally.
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
            {report.deviations} {report.deviations === 1 ? 'path differs' : 'paths differ'} from replay ·{' '}
            {report.repeats} {report.repeats === 1 ? 'repeated step' : 'repeated steps'} ·{' '}
            {show(report.correct)} correct vs {show(report.model.correct)} modeled
          </p>
          {(report.deviations > 0 || report.repeats > 0) && (
            <details>
              <summary>Review cases with different paths or repeated steps</summary>
              <p>Each event counts as a visit. Consecutive visits to one step count as repeats on the same path.</p>
              <ul>
                {report.paths.filter(path => path.deviation || path.rework).map(path => (
                  <li key={path.caseId}>
                    <strong>{path.caseId}</strong>
                    {path.rework > 0 && ' · ' + path.rework + (path.rework === 1 ? ' repeat' : ' repeats')}
                    {path.difference && ' · ' + path.difference.description}
                  </li>
                ))}
              </ul>
            </details>
          )}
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
          {stage &&
            (report.volumes[1] + report.volumes[2] > 0 ? (
              <>
                <p>
                  Optimize · {report.volumes[1] + report.volumes[2]} cases involve shortages or missing
                  evidence. Move receipt checks upstream and keep AP approval.
                </p>
                <label>
                  <input type="checkbox" checked={share} onChange={(e) => publish(e.target.checked)} /> Offer
                  just this pattern for reuse by other companies in this workspace.
                </label>
                <button
                  className="button button-secondary"
                  onClick={() =>
                    stage({ kind: 'Optimize', trace: JSON.parse(text), rates, share, consent: true })
                  }
                >
                  Attach evidence for local storage on approval
                </button>
              </>
            ) : (
              <p>No shortage or missing evidence supports a receipt check here.</p>
            ))}
        </div>
      )}
    </details>
  )
}
