import { useState } from 'react'
import source from '../domain/split-receipts.py?raw'
import cases from '../domain/split-receipts.json'

export function ReceiptCode() {
  const [index, select] = useState(0)
  const [message, report] = useState('')
  const item = cases[index]
  const input = JSON.stringify(item.evidence)
  const result = item.expected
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
    <p><strong>Manual Studio preview · v1.0.0</strong> Use a workflow expression for a simple threshold.
      When several deliveries cover one line, Python can total them and catch repeated receipt IDs
      before an agent explains the difference.</p>
    <p>This example uses invented data and a fixed policy. It does not change your workflow or run code in Composer.</p>
    <label>Example case
      <select value={index} onChange={event=>{select(Number(event.target.value));report('')}}>
        {cases.map((c,i)=><option value={i} key={c.name}>{c.name}</option>)}
      </select>
    </label>
    <div aria-live="polite">
      <p>{item.evidence.billed} billed · {item.evidence.receipts.map(row=>row.units).join(' + ')} on receipt rows</p>
      <strong>{[
        'Investigate the two missing units.',
        'The difference is exactly 2%. Continue to AP review.',
        'Ask the buyer to verify the price.',
        'Check the repeated receipt ID before using any totals.',
      ][index]}</strong>
      <p>Expected output · {result.reason.replaceAll('_',' ')}</p>
    </div>
    <details>
      <summary>Review the Code node setup and source</summary>
      <ol>
        <li>In a test workflow, add Code (preview) and select a Run Python code connection. Choose Write code yourself.</li>
        <li>Review the Python 3.12 source. Add a text input named <code>evidence</code> and choose Code response.
          Test with the sample below using Run node.</li>
        <li>Compare the JSON result with the expected values. Keep a human review on every route.
          Send missing results, errors, timeouts or unexpected fields to AP for investigation.</li>
      </ol>
      <p>Use one USD order line, positive whole units and integer unit prices in cents.
        An earlier connector supplies the evidence. The example flags a difference above 2% or $100 per line.
        A positive difference means the invoice costs more. Missing totals return null.
        This checks receipt IDs within one case. Keep the ERP duplicate invoice check.</p>
      <label>Python source<textarea readOnly rows={8} value={source} spellCheck={false}/></label>
      <button type="button" onClick={()=>void copy(source,'Python source')}>Copy Python source</button>
      <label>Sample evidence<textarea readOnly rows={4} value={input}/></label>
      <button type="button" onClick={()=>void copy(input,'Sample evidence')}>Copy sample evidence</button>
      <p role="status">{message}</p>
      <label>Expected JSON response<textarea readOnly rows={6} value={JSON.stringify(result,null,2)}/></label>
      <a href="https://learn.microsoft.com/en-us/microsoft-copilot-studio/workflows-experience/code-node-workflow" target="_blank" rel="noreferrer">Code node setup on Microsoft Learn ↗</a>
    </details>
  </details>
}
