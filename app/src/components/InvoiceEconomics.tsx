import type { Feedback } from '../domain/improvements'
import { ReceiptBenchmark } from './ReceiptBenchmark'
import { InvoiceEvidence } from './InvoiceEvidence'
import type { ManagedProcess } from '../domain/process-catalog'
import { useState } from 'react'
import { z } from 'zod'
import type { Blueprint } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import { fork, type Mode } from '../domain/invoice-redesign'
import { cases } from '../domain/invoice-replay'
import { exampleRates, invoiceCosts, rateSchema, type Rates } from '../domain/invoice-cost'
import { LayerContext } from './MapLayers'
import { LaneBoard } from './LaneBoard'

const estimateTimestamp = () => new Date().toISOString()
const labels = {
  hourly: 'Hourly cost',
  price: 'Per credit',
  credits: 'Credits per AI call',
  retries: 'Extra calls per call',
  license: 'Shared licenses',
  share: 'Allocated %',
  support: 'Monthly support',
  setup: 'Implementation',
  precheck: 'Precheck min',
  cash: 'Hours cashed out %',
  rework: 'Min per error',
  manualQuality: 'Manual correct %',
  assistedQuality: 'Assisted correct %',
  preventionQuality: 'Prevention correct %',
}
const pins = z.array(z.object({ at: z.string(), rates: rateSchema, summary: z.string() }))
function read(key: string) {
  try {
    return pins.parse(JSON.parse(localStorage.getItem(key) ?? '[]'))
  } catch {
    return null
  }
}
export function InvoiceEconomics({
  stage,
  company,
  p,
  base,
  c,
  mode,
  choose,
  scope,
  sample,
}: {
  stage?: (f: Feedback) => void
  company: string
  p: ManagedProcess
  base: Blueprint
  c?: Collection
  mode: Mode
  choose: (mode: Mode) => void
  scope: string
  sample: boolean
}) {
  const key = 'composer.invoice.v1.' + scope
  const [history, save] = useState(() => (sample ? [] : read(key)))
  const [rates, set] = useState<Rates>(() => history?.at(-1)?.rates ?? exampleRates())
  const [step, select] = useState('')
  const [status, report] = useState(
    history === null ? 'Saved estimates unavailable. Showing illustrative rates.' : '',
  )
  const design = fork(base, mode, c)
  const money = (n: number | null) =>
    n === null
      ? '—'
      : n.toLocaleString('en-US', {
          style: 'currency',
          currency: rates.currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
  const results = invoiceCosts(base, rates, c)
  const x = results.find((v) => v.mode === mode)!
  const prices = new Map(
    x.steps.map((s) => [s.id, money(s.cost) + ' · ' + Number(s.credits.toFixed(2)) + ' cr']),
  )
  function pin(at: string) {
    const current = read(key)
    if (!current) return report('Cannot read earlier estimates. No changes saved.')
    const summary = results
      .map((v) => v.mode + ' ' + money(v.total) + ' / ' + v.credits.toFixed(2) + ' credits')
      .join(' · ')
    const next = [...current, { at, rates, summary }]
    try {
      localStorage.setItem(key, JSON.stringify(next))
      save(next)
      report('Estimate saved on this device.')
    } catch {
      report('Cannot save in this browser.')
    }
  }
  const active = design.nodes.find((n) => n.id === step) ?? design.nodes[0]
  const line = x.steps.find((s) => s.id === active.id)
  return (
    <>
      <div className="lab-head">
        <strong>
          Monthly model · {rates.currency} · Effective {rates.effective}
        </strong>
        <span>Illustrative until you enter your rates</span>
        {!sample && (
          <button className="button button-secondary" onClick={() => pin(estimateTimestamp())}>
            Pin estimate
          </button>
        )}
      </div>
      {status && <small role="status">{status}</small>}
      <div className="lab-variants">
        {results.map((v) => (
          <button key={v.mode} aria-pressed={v.mode === mode} onClick={() => choose(v.mode)}>
            <strong>
              {v.mode} · {money(v.total)}
            </strong>
            <span>
              {money(v.perCorrect)} / correct invoice · {money(v.perException)} / exception
            </span>
            <small>
              {v.quality === null ? 'No volume' : v.quality + '% correct'} · {v.credits.toFixed(1)} credits
            </small>
          </button>
        ))}
      </div>
      <div className="lab-controls">
        <strong>{x.hoursReleased.toFixed(1)} h released vs manual</strong>
        <span>{money(x.cash)} net cash / month</span>
        <span>{money(x.firstYear)} year one</span>
        <span>
          Payback{' '}
          {x.setup === 0 ? 'unneeded' : x.payback === null ? 'not reached' : x.payback.toFixed(1) + ' months'}
        </span>
      </div>
      <details>
        <summary>Volume, quality and rates</summary>
        <p>
          One case per invoice. Choose a single primary outcome. All except matched count as exceptions.
          Correctness includes correct handling of a hold. Set each design’s expected first-pass accuracy.
        </p>
        <div className="lab-input">
          {cases.map((name, i) => (
            <label key={name}>
              {name}
              <input
                type="number"
                min="0"
                max="1000000"
                value={rates.volumes[i]}
                onChange={(e) => {
                  if (e.target.validity.valid)
                    set({ ...rates, volumes: rates.volumes.map((n, j) => (i === j ? +e.target.value : n)) })
                }}
              />
            </label>
          ))}
        </div>
        <p>
          Enter all amounts in the selected currency. Changing currency does not convert rates. Shared
          licenses, setup and support apply once to each alternative. Enter incremental charges only.
        </p>
        <div className="lab-input">
          <label>
            Effective date
            <input
              style={{ width: 160 }}
              type="date"
              value={rates.effective}
              onChange={(e) => {
                if (rateSchema.shape.effective.safeParse(e.target.value).success)
                  set({ ...rates, effective: e.target.value })
              }}
            />
          </label>
          <label>
            Currency{' '}
            <select
              value={rates.currency}
              onChange={(e) => set({ ...rates, currency: e.target.value as Rates['currency'] })}
            >
              {rateSchema.shape.currency.options.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
            <label key={k}>
              {labels[k]}
              <input
                type="number"
                min="0"
                max={rateSchema.shape[k].maxValue ?? undefined}
                step="any"
                value={rates[k]}
                onChange={(e) => {
                  if (e.target.validity.valid) set({ ...rates, [k]: +e.target.value })
                }}
              />
            </label>
          ))}
        </div>
        <p>
          Only the cashable share of the labor difference affects cash flow. Payback uses recurring net cash.
          The replay has separate single-case assumptions. Check{' '}
          <a target="_blank" rel="noreferrer" href="https://nptnlopppecostweb.azurewebsites.net/">
            Copilot Credit Estimator
          </a>{' '}
          and{' '}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/billing-credit-overview"
          >
            billing guidance
          </a>
          .
        </p>
      </details>
      <ReceiptBenchmark key={scope} rates={rates}/>
      <LayerContext.Provider value={null}>
        <LaneBoard
          blueprint={design}
          prices={prices}
          collection={mode === 'Manual' ? undefined : c}
          selected={active.id}
          select={select}
        />
      </LayerContext.Provider>
      <div aria-live="polite">
        {active.label} ·{' '}
        {line ? line.minutes.toFixed(1) + ' min · ' + prices.get(active.id) : 'No modeled charge'}
      </div>
      <small>
        Includes {money(x.fixed)} overhead and {money(x.steps.find((s) => s.id === 'rework')?.cost ?? 0)}{' '}
        rework outside the map. A ±20% credit price change gives {money(x.low)} to {money(x.high)} per month.
        Exception cost includes equal overhead per case.
      </small>
      <InvoiceEvidence stage={stage} company={company} p={p} b={base} c={c} sample={sample} rates={rates} />
      {!!history?.length && (
        <details>
          <summary>Saved estimates ({history.length})</summary>
          {history.map((h, i) => (
            <p key={i}>
              <button
                className="button button-secondary"
                onClick={() => {
                  set(h.rates)
                  report('Editing a copy. Pin to save another version.')
                }}
              >
                Copy v{i + 1}
              </button>{' '}
              {h.at.slice(0, 10)} · Effective {h.rates.effective} · {h.rates.currency} · {h.summary}
            </p>
          ))}
        </details>
      )}
    </>
  )
}
