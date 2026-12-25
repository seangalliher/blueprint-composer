import { useState } from 'react'
import type { Example } from '../domain/invoice-examples'
import { warehouseRehearsal, type ReceivingStage } from '../domain/warehouse-rehearsal'

function SharedWarehouse({trial}:{trial:ReturnType<typeof warehouseRehearsal>}) {
  const [preview,compare]=useState(false)
  const other=trial.short*2
  const proposed=preview?trial.short:0
  return <details>
    <summary>What if another company has stock here?</summary>
    <p>Company A owns {trial.available} units. Company B owns {other} in the same warehouse. A still needs {trial.short} more.</p>
    <button type="button" className="button button-secondary" aria-pressed={preview} onClick={()=>compare(!preview)}>
      Preview a separate intercompany purchase
    </button>
    {preview && <div role="status">
      <p>Proposed only · Both companies must agree to terms, approve the sale and purchase, then confirm delivery and receipt.</p>
      <p>After that separate transaction, A would have {trial.available+proposed} and B would retain {other-proposed}. The original supplier would still owe {trial.outstanding}. Revisit that order before accepting more stock.</p>
      <p>The current delivery gap and invoice hold remain unchanged.</p>
    </div>}
  </details>
}

export function WarehouseRehearsal({row,money}:{row:Example;money:(minor:number)=>string}) {
  const [stage,setStage]=useState<ReceivingStage>('At the dock')
  const trial=warehouseRehearsal(row,stage)
  return <details>
    <summary>Can we fill the customer order?</summary>
    <p>Company A has promised all {trial.committed} units to a customer. It owns no other stock. Try receiving the missing units, then release them from inspection.</p>
    <div role="status" aria-atomic="true">
      <div className="example-documents">
        <div><strong>{trial.outstanding} outstanding</strong><span>{trial.received} received from the supplier</span></div>
        <div><strong>{trial.short} short for delivery</strong><span>{trial.available} available · {trial.held} in inspection</span></div>
        <div><strong>{trial.quantityMatch?'Invoice quantity matches':money(trial.varianceMinor)+' above receipt'}</strong>
          <span>{trial.quantityMatch?'Invoice review still required':'Hold for Receiving'}</span></div>
      </div>
      <p>{trial.held ? 'The receipt clears the quantity discrepancy. Inspection still blocks the last units from delivery.' :
        trial.short ? 'The customer order and the invoice both depend on the missing units.' :
        'Stock now covers the commitment. No shipment, approval or payment has been made.'}</p>
    </div>
    <button className="button button-primary" type="button" onClick={()=>setStage(stage==='At the dock'?'In inspection':stage==='In inspection'?'Released':'At the dock')}>
      {stage==='At the dock'?'Receive remaining '+trial.outstanding+' units':stage==='In inspection'?'Release inspected stock':'Reset warehouse trial'}
    </button>
    {trial.outstanding>0 && <SharedWarehouse trial={trial}/>}
    <p>What-if only. The sample pack and invoice replay keep the original receipt.</p>
  </details>
}
