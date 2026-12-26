import { useState } from 'react'
import { supplierCoverage } from '../domain/sample-suppliers'

export function SupplierSample() {
  const [limited,limit]=useState(false)
  const {components,unmatched}=supplierCoverage(limited)
  return <details className="supplier-example">
    <summary>How many agents handle supplier communications?</summary>
    <small>Northwind · Offline example · Synthetic records</small>
    <h2>Source to pay</h2>
    <p>A buyer needs to know when a supplier changes a delivery date. Two parts of Microsoft’s Procurement Agent can help.</p>
    <label><input type="checkbox" checked={limited} onChange={e=>limit(e.target.checked)}/> Hide outgoing requests in Studio</label>
    <div role="status">
      <strong>{components.filter(c=>c.agent).length} of 2 components matched</strong>
      <p>{limited ? 'The outgoing component is still listed in Agent 365. Its Studio status is unknown.' :
        'Studio and Agent 365 describe the same two components. Count each once.'}</p>
    </div>
    {components.map(({component,agent})=><div key={component.id}>
      <strong>{component.name}</strong>
      <small>{agent?'Studio + Agent 365 · Identity verified':'Studio only · Check identity'}</small>
    </div>)}
    <h3>Needs review · {unmatched.length}</h3>
    {unmatched.map(a=><div key={a.pin.reference.sourceId}>
      <strong>{a.name}</strong><small>{a.publisher} · Agent 365 only</small>
    </div>)}
    <p>The partner agent shares a name. Its identity is different, so the buyer needs to confirm its role.</p>
    <details>
      <summary>What should the buyer check?</summary>
      <p>Confirm the product version, feature settings, published agents and supplier scope. Check who reviews replies and whether messages can be sent automatically.</p>
      <p>Compare time to resolve a changed delivery date before and after adoption. Inventory alone cannot show time saved.</p>
    </details>
  </details>
}
