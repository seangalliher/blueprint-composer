import { InvoiceSimulation } from './InvoiceSimulation'
import { BuyerLoad } from './BuyerLoad'
import { useId, useState } from 'react'
import { exampleLine, rehearseInvoice } from '../domain/invoice-rehearsal'

const labels = {
  order: 'Order price per unit ($)',
  invoice: 'Invoice price per unit ($)',
  ordered: 'Units ordered',
  received: 'Units received',
  billed: 'Units billed',
  posted: 'Units posted previously',
}
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export function InvoiceRehearsal({
  strict,
  select,
  busy,
  expanded = false,
}: {
  strict: boolean
  select: (value: boolean) => void
  busy: boolean
  expanded?: boolean
}) {
  const [line, edit] = useState(exampleLine)
  const id = useId()
  const result = rehearseInvoice(line)
  const fields = (keys: (keyof typeof labels)[]) =>
    keys.map((key) => (
      <div key={key}>
        <label>
          {labels[key]}
          <input
            type="text"
            inputMode={key === 'invoice' || key === 'order' ? 'decimal' : 'numeric'}
            autoComplete="off"
            disabled={busy}
            value={line[key]}
            aria-invalid={result.invalid[key]}
            aria-describedby={result.invalid[key] ? id + key : undefined}
            onChange={(e) => edit({ ...line, [key]: e.target.value })}
          />
        </label>
        {result.invalid[key] && (
          <span id={id + key}>
            {key === 'order' || key === 'invoice'
              ? 'Use $0.01 to $999999.99 without a currency symbol.'
              : key === 'posted' || key === 'received'
                ? 'Enter 0 to 999999 whole units.'
                : 'Enter 1 to 999999 whole units.'}
          </span>
        )}
      </div>
    ))
  return (
    <details open={expanded || undefined}>
      <summary>Compare price rules for step 4</summary>
      <p>Try a synthetic USD line. Only the selected rule is saved. The numbers stay in this preview.</p>
      <div className="guide-fields">
        {fields(['order', 'invoice', 'ordered', 'received', 'billed', 'posted'])}
      </div>
      <p>
        <button
          type="button"
          className="button button-secondary"
          disabled={busy}
          onClick={() => edit(exampleLine)}
        >
          Reset example
        </button>
      </p>
      <div className="guide-fields">
        <label>
          Review price differences above
          <select
            disabled={busy}
            value={strict ? '1' : '2'}
            onChange={(event) => select(event.target.value === '1')}
          >
            <option value="2">2% or $100 · Standard</option>
            <option value="1">1% or $100 · Stricter</option>
          </select>
        </label>
      </div>
      <div role="status" aria-atomic="true">
        {result.input ? (
          <>
            <p>
              Absolute difference of {dollars.format(result.difference / 100)} per unit and{' '}
              {dollars.format(result.total / 100)} for the billed line.
            </p>
            <div className="guide-fields">
              <div className="guide-callout">
                <small>2% standard{!strict ? ' · Selected' : ''}</small>
                <strong>{result.standard.route}</strong>
              </div>
              <div className="guide-callout">
                <small>1% stricter{strict ? ' · Selected' : ''}</small>
                <strong>{result.strict.route}</strong>
              </div>
            </div>
            <p>{(strict ? result.strict : result.standard).reason}</p>
          </>
        ) : (
          <p>Correct the highlighted values to compare the rules.</p>
        )}
      </div>
      <InvoiceSimulation source="2%" draft={strict?'1%':'2%'} />
      <BuyerLoad line={result.input ? line : undefined} busy={busy} />
      {result.input && (
        <details>
          <summary>Use this example in Studio</summary>
          <p>
            Copy this JSON into Case details for the supplied-data workflow only. This preview does not start
            a run or connect to Finance.
          </p>
          <textarea
            aria-label="Case details JSON"
            rows={5}
            style={{ width: '100%' }}
            readOnly
            onFocus={(e) => e.currentTarget.select()}
            value={JSON.stringify(result.input)}
          />
        </details>
      )}
    </details>
  )
}
