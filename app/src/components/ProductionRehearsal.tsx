import { useState } from 'react'
import type { Example } from '../domain/invoice-examples'
import { productionRehearsal, type Production } from '../domain/production-rehearsal'

export function ProductionRehearsal({row,industry}:{row:Example;industry:Production}) {
  const [decided,decide]=useState(false)
  const batch=industry==='Process manufacturing'
  const plan=productionRehearsal(row,industry,decided)
  return <details>
    <summary>{batch?'Can the batch start?':'Do we have enough for assembly?'}</summary>
    <p>The invoice matches. {batch?
      'Quality put a fifth of the delivery on hold. The batch planner needs '+plan.required+' units.' :
      'Production already used '+plan.used+' units. Repairs have a reservation for '+plan.reserved+'. The next assembly needs '+plan.required+'.'}</p>
    <div role="status" aria-atomic="true">
      <div className="example-documents">
        <div><strong>{plan.onHand} on hand</strong><span>{batch?plan.blocked+' on quality hold':plan.reserved+' reserved for repairs'}</span></div>
        <div><strong>{plan.available} available</strong><span>{plan.required} required</span></div>
        <div><strong>{plan.shortage} short</strong><span>{plan.requested?plan.requested+' requested, none received':plan.shortage?'Planner review needed':'Material requirement covered'}</span></div>
      </div>
      <p>{batch ? decided ? 'Quality released the stock. Check other batch requirements before production.' :
        'The batch planner must wait for a quality decision or find another released lot.' :
        decided ? 'The supply request leaves repair reservations intact. The assembly still needs the new stock.' :
        'The planner can request the missing units without taking stock from repairs.'}</p>
    </div>
    <button type="button" className="button button-primary" onClick={()=>decide(!decided)}>
      {decided?'Reset production trial':batch?'Simulate quality release':'Simulate a supply request'}
    </button>
    <p>What-if only. Nothing is sent or changed in the invoice replay or ERP.</p>
  </details>
}
