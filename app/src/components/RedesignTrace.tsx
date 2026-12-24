import { useRef, useState } from 'react'
import type { Blueprint, ProcessNode } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import type { Mode } from '../domain/invoice-redesign'
import type { Scenario } from '../domain/invoice-replay'
import { redesignTrace, priceReview } from '../domain/redesign-trace'

export function RedesignTrace({
  base,
  manual,
  target,
  mode,
  collection,
  scenario,
}: {
  base: Blueprint
  manual: Blueprint
  target: Blueprint
  mode: Mode
  collection?: Collection
  scenario: Scenario
}) {
  const picker = useRef<HTMLSelectElement>(null)
  const [reverse, switchSide] = useState(false)
  const [id, choose] = useState('manual-copy')
  const trace = redesignTrace(base, manual, target, mode, collection)
  const rows = reverse ? trace.reverse : trace.forward
  const row = rows.find((r) => r.step.id === id) ?? rows[0]
  const [left, right] = reverse ? [mode, 'Manual'] : ['Manual', mode]
  const context = base.bpc
  function details(n: ProcessNode) {
    return (
      <>
        <strong>{n.label}</strong>
        <p>
          {n.lane} · {n.kind}
        </p>
        <p>{n.description}</p>
        <small>
          Evidence ·{' '}
          {n.evidenceIds
            .map((key) => base.sources.find((s) => s.id === key)?.title ?? 'Missing source')
            .join(', ') || 'None'}
        </small>
      </>
    )
  }
  return (
    <div className="redesign-trace">
      <p>
        {context
          ? [
              context.bpcAreaTitle,
              context.bpcSequenceId,
              context.bpcProcess,
              'Catalog ' + context.bpcRelease,
            ]
              .filter(Boolean)
              .join(' · ')
          : 'No catalog link'}{' '}
        · Blueprint v{base.version}
      </p>
      <label>
        Trace a step
        <select ref={picker} value={row.step.id} onChange={(e) => choose(e.target.value)}>
          {rows.map(({ step }, i) => (
            <option key={step.id} value={step.id}>
              {i + 1}. {step.label}
            </option>
          ))}
        </select>
      </label>
      <div className="trace-sides">
        <section>
          <h3>{left} example</h3>
          {details(row.step)}
        </section>
        <section>
          <h3>
            {right} · {row.linked.length} linked {row.linked.length === 1 ? 'step' : 'steps'}
          </h3>
          {row.linked.map((n) => (
            <div key={n.id}>
              {details(n)}
              <button
                type="button"
                className="button button-secondary"
                aria-label={'Trace back from ' + n.label}
                onClick={() => {
                  choose(n.id)
                  switchSide(!reverse)
                  picker.current?.focus()
                }}
              >
                Trace back
              </button>
            </div>
          ))}
          {!row.linked.length && (
            <p>Unmapped. Review the purpose and evidence before proceeding.</p>
          )}
        </section>
      </div>
      <details>
        <summary>What changes if price tolerance drops from 2% to 1%?</summary>
        <p>
          Separate example · A $101.50 invoice against a $100 order has a 1.5% price variance. The
          selected case supplies any receipt or duplicate issue.
        </p>
        <p>
          2% · {priceReview(2, scenario)}
          <br />
          1% · {priceReview(1, scenario)}
        </p>
        <p>
          The reviewer still decides. This example leaves replay costs, company policy and ERP
          records unchanged. Posting and payment are outside this design.
        </p>
      </details>
    </div>
  )
}
