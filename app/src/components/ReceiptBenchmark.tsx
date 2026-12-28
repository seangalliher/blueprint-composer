import { useState } from 'react'
import type { Rates } from '../domain/invoice-cost'
import { measures, receiptBenchmark, type Batch } from '../domain/receipt-benchmark'

const empty: Batch = { cases: '', monthly: '', baselineSeconds: '', pythonSeconds: '', baselineCredits: '', pythonCredits: '' }

export function ReceiptBenchmark({ rates }: { rates: Rates }) {
  const [batch, update] = useState(empty)
  const [verified, confirm] = useState(false)
  const [alternative, choose] = useState('Workflow expressions')
  const volume = rates.volumes.reduce((sum, n) => sum + n, 0)
  const result = receiptBenchmark(batch, volume, rates.price)
  const delta = (n: number, unit: string) => {
    if (n === 0) return 'No change in ' + unit
    const value = Math.abs(n)
    const amount = value < 0.000001 ? 'Under 0.000001' : value.toLocaleString('en-US', { maximumFractionDigits: 6 })
    const label = value === 1 && (unit === 'credits' || unit === 'seconds') ? unit.slice(0,-1) : unit
    return amount + ' ' + label + (n > 0 ? ' more' : ' less')
  }
  return <details className="receipt-example">
    <summary>Compare Python with another receipt check</summary>
    <p>Run each workflow on the same synthetic invoices. Sum elapsed seconds and metered credits through the same review point, including retries. Leave both credit fields blank if usage is unknown.</p>
    <label>Alternative to Python
      <select value={alternative} onChange={e => { choose(e.target.value); update(empty); confirm(false) }}>
        <option>Workflow expressions</option>
        <option>Agent-assisted workflow</option>
      </select>
    </label>
    <div className="lab-input">
      {(Object.keys(measures) as (keyof Batch)[]).map(key => <label key={key}>
        {measures[key]}
        <input inputMode={key === 'cases' || key === 'monthly' ? 'numeric' : 'decimal'}
          autoComplete="off" maxLength={13} value={batch[key]}
          onChange={e => { update({ ...batch, [key]: e.target.value }); confirm(false) }}/>
      </label>)}
    </div>
    <label><span><input type="checkbox" checked={verified} onChange={e => confirm(e.target.checked)}/>{' '}
      Both batches met the expected outcomes and approval controls under the same conditions.</span></label>
    <div role="status">
      {result.problem ?? (!verified ? 'Confirm comparable results before interpreting the difference.' :
        result.seconds !== undefined && <>
          <strong>Python compared with {alternative}</strong>
          <p>{delta(result.seconds, 'seconds')} per invoice.</p>
          {result.credits === undefined || result.cost === undefined ? <p>Credit usage and cost unknown.</p> :
            <p>{delta(result.credits, 'credits')} per invoice. Projected monthly difference for {batch.monthly} invoices
              at {rates.price} {rates.currency} per credit ({rates.effective}) · {delta(result.cost, rates.currency)}.</p>}
        </>)}
    </div>
    <p>Use your own rate in Volume, quality and rates. Elapsed time includes waiting. These temporary figures do not change labor savings, ROI or pinned estimates.</p>
    <button type="button" className="button button-secondary" onClick={() => { update(empty); confirm(false) }}>Clear comparison</button>
  </details>
}
