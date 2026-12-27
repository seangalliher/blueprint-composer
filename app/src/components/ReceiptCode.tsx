import { useState } from 'react'
import { checkReceiptResponse } from '../domain/receipt-response'
import invoiceSource from '../domain/invoice-lines.py?raw'
import invoice from '../domain/invoice-lines.json'
import lineSource from '../domain/split-receipts.py?raw'
import cases from '../domain/split-receipts.json'

function SampleCheck({expected}: {expected: Parameters<typeof checkReceiptResponse>[1]}) {
  const [raw, edit] = useState('')
  const [feedback, say] = useState('')
  return <details onToggle={event => {
    if (!event.currentTarget.open) { edit(''); say('') }
  }}>
    <summary>Check a sample response</summary>
    <p>Use only the invented example above. The comparison runs locally. It cannot verify where a result came from or enforce an approval.</p>
    <label>Code response JSON
      <textarea rows={4} value={raw} autoComplete="off" spellCheck={false}
        onChange={event => { edit(event.target.value); say('') }} />
    </label>
    <button type="button" onClick={() => {
      const problem = checkReceiptResponse(raw, expected)
      say(problem ?? 'Matches this sample. Human review is still required.')
    }}>Check result</button>
    <button type="button" disabled={!raw && !feedback} onClick={() => { edit(''); say('') }}>Clear result</button>
    <p role="status">{feedback}</p>
  </details>
}

export function ReceiptCode() {
  const [index, select] = useState(0)
  const [message, report] = useState('')
  const [policy, setPolicy] = useState(0)
  const multi = index === cases.length
  const selected = invoice.cases[policy]
  const item = cases[index] ?? cases[0]
  const source = multi ? invoiceSource : lineSource
  const input = JSON.stringify(multi ? invoice.evidence : item.evidence)
  const result = multi ? selected.expected : item.expected
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      report(label+' copied.')
    } catch {
      report('Select the text in the field and copy it manually.')
    }
  }
  return <details className="receipt-example">
    <summary>Compare split receipts with Python</summary>
    <p><strong>Manual Studio preview · v1.0.1</strong> Use a workflow expression for a simple threshold.
      When several deliveries cover one line, Python can total them and catch repeated receipt IDs
      before an agent explains the difference.</p>
    <p>This example uses invented data and sample policies. It does not change your workflow or run code in Composer.</p>
    <label>Example case
      <select value={index} onChange={event=>{select(Number(event.target.value));report('')}}>
        {cases.map((c,i)=><option value={i} key={c.name}>{c.name}</option>)}
        <option value={cases.length}>Two orders · Compare policies</option>
      </select>
    </label>
    {multi && <label>Price tolerance
      <select value={policy} onChange={event=>{setPolicy(Number(event.target.value));report('')}}>
        {invoice.cases.map((c,i)=><option value={i} key={c.policy}>{c.policy}</option>)}
      </select>
    </label>}
    <div aria-live="polite">
      {multi ? <>
        <p>PO1 received 6 + 4 units. The invoice adds $1.50 to the $100 unit price, or $15 across ten units. PO2 received all four units at the agreed price.</p>
        <strong>{selected.expected.lines[0].priceVariance
          ? 'Investigate PO1. The 1.5% increase exceeds the 1% limit.'
          : 'Both lines are within the 2% limit. Continue to AP review.'}</strong>
      </> : <>
      <p>{item.evidence.billed} billed · {item.evidence.receipts.map(row=>row.units).join(' + ')} on receipt rows</p>
      <strong>{[
        'Investigate the two missing units.',
        'The difference is exactly 2%. Continue to AP review.',
        'Ask the buyer to verify the price.',
        'Check the repeated receipt ID before using any totals.',
      ][index]}</strong></>}
      <p>Expected output · {result.reason.replaceAll('_',' ')}</p>
    </div>
    <details>
      <summary>Review the Code node setup and source</summary>
      <ol>
        <li>In a test workflow, add Code (preview) and select a Run Python code connection. Choose Write code yourself.</li>
        <li>Review the Python 3.12 source. Add a text input named <code>evidence</code>.
          {multi && <> Add a separate text input named <code>policy</code> set to <code>{selected.policy}</code> from reviewed configuration. Keep this value outside the invoice.</>} Choose Code response.
          Test with the sample below using Run node.</li>
        <li>Compare the JSON result with the expected values. Keep a human review on every route.
          Send missing results, errors, timeouts or unexpected fields to AP for investigation.</li>
      </ol>
      <p>Use {multi ? 'one USD invoice for one legal entity with up to 25 order lines and 100 unique receipt rows' : 'one USD order line'}, positive whole units and integer unit prices in cents.
        An earlier connector supplies the evidence. The example flags a difference above {multi ? selected.policy : '2%'} or $100 per line.
        A positive difference means the invoice costs more. {multi ? 'Invalid evidence returns no lines.' : 'Missing totals return null.'}
        This checks receipt IDs within one case. Keep the ERP duplicate invoice check.</p>
      <p>If several checks fail, the example reports one reason at a time. Fix invalid values first,
        then {multi ? 'duplicate order lines, unmatched receipts' : 'receipts from another line'} and repeated receipt IDs.
        Recheck the complete invoice before relying on any totals.</p>
      <label>Python source<textarea readOnly rows={8} value={source} spellCheck={false}/></label>
      <button type="button" onClick={()=>void copy(source,'Python source')}>Copy Python source</button>
      <label>Sample evidence<textarea readOnly rows={4} value={input}/></label>
      <button type="button" onClick={()=>void copy(input,'Sample evidence')}>Copy sample evidence</button>
      <p role="status">{message}</p>
      <label>Expected JSON response<textarea readOnly rows={6} value={JSON.stringify(result,null,2)}/></label>
      <SampleCheck key={index+'-'+policy} expected={result}/>
      <a href="https://learn.microsoft.com/en-us/microsoft-copilot-studio/workflows-experience/code-node-workflow" target="_blank" rel="noreferrer">Code node setup on Microsoft Learn ↗</a>
    </details>
  </details>
}
