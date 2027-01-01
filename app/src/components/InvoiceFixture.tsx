import { useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import { invoiceFixture } from '../domain/invoice-fixture'
import { ErpCheck } from './ErpCheck'

export function InvoiceFixture({view,ready,entering}:{view:CompanyView;ready:boolean;entering:boolean}){
  const [open,expand]=useState(false)
  const sample=invoiceFixture()
  const company=view.current.company
  const design=view.history[0]
  const core=design?.draft.core
  const money=(minor:number)=>'$'+(minor/100).toFixed(2)
  return <details onToggle={e=>{if(e.target===e.currentTarget)expand(e.currentTarget.open)}}>
    <summary>Plan a sandbox example</summary>
    <p>Missing receipt · v{sample.version} · {company.entity} · Company v{design?.version}. This plan creates no records.</p>
    <ol>
      <li>Vendor {sample.vendor} · Confirm a vendor group and USD terms.</li>
      <li>Order {sample.order} · One line for {sample.quantity} {sample.item.toLowerCase()} at {money(sample.unitMinor)} each.</li>
      <li>Invoice {sample.invoice} · {money(sample.totalMinor)} USD, same vendor and order. No receipt or test note.</li>
    </ol>
    <details>
      <summary>Check configuration and ownership</summary>
      <p>Review the shared chart {design?.draft.ledger} and calendar {design?.draft.calendar}. Confirm the ledger, dimensions and account structures for {company.entity}.</p>
      <p>Purchasing · {core?.procurement || 'To define'}</p>
      <p>Payables · {core?.payables || 'To define'}</p>
      <p>Invoice matching · {core?.matching || 'To define'}</p>
      <p>Confirm number sequences, posting profiles and the line category or released item. These are design values. Verify actual settings separately.</p>
      <p>Agree on an owner and cleanup plan before any approved setup. Use the assigned identifiers if Finance numbers records automatically. Keep existing records intact.</p>
    </details>
    {open && !entering && (ready ? <ErpCheck view={view} after keys="fixture"/> : <p>Complete the Finance checks before looking for existing records.</p>)}
    <p>Verify a saved USD draft with Pending and ContainErrors. A missing receipt or failed import alone does not establish this status.</p>
    <p>Independently confirm that the internal note “{sample.marker}” is absent before choosing “No matching test note”. If the invoice number changes, use that number in the note name.</p>
  </details>
}
