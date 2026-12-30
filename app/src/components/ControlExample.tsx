import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Blueprint, NodeKind } from '../domain/contracts'
import { changes, examples, controlExample, lookups, type Lookup, type Change, type Example } from '../domain/invoice-controls'
import { Modal } from '../ui/Controls'
import './ControlExample.css'

const checks:Record<NodeKind,string> = {
  trigger:'The clerk requests an investigation for one invoice in one company.',
  read:'The reader needs company-scoped access to invoices, orders and receipts.',
  rule:'The workflow flags any shortfall. Finance owns the actual matching tolerances.',
  decision:'Send missing evidence to Receiving. Only the owner can resolve an exception.',
  agent:'The investigator can suggest a question. It cannot approve a note or select its own reviewer.',
  approval:'An independent AP owner must review the exact wording and evidence.',
  action:'This design retains a draft. A separate supervised connector would need permission to create a note.',
  end:'The AP owner checks the record. A note receipt cannot establish invoice clearance.',
}

export function ControlExample({node}:{node:Blueprint['nodes'][number]}) {
  const [open,setOpen]=useState(false)
  const [example,setExample]=useState<Example>('held')
  const [change,setChange]=useState<Change>('none')
  const [lookup,check]=useState<Lookup>('pending')
  const r=controlExample(example,change,lookup)
  const b=r.reviewed
  return <>
    <button type="button" aria-haspopup="dialog" onClick={()=>setOpen(true)}>Test controls</button>
    {open && createPortal(
      <Modal title="Invoice controls" titleId="invoice-controls-title" className="control-example" onClose={()=>setOpen(false)}>
        <div className="control-case">
          <section>
            <small>Synthetic example · No connection or write</small>
            <h3>{node.label}</h3>
            <p>{node.lane || 'Unassigned'} · {checks[node.kind]}</p>
          </section>
          <div className="control-inputs">
            <label>Example case<select value={example} onChange={e=>{setExample(e.target.value as Example);setChange('none');check('pending')}}>
              {Object.entries(examples).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select></label>
            <label>After review<select value={change} onChange={e=>setChange(e.target.value as Change)}>
              {Object.entries(changes).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select></label>
            {example==='uncertain' && <label>Simulated ERP readback<select value={lookup} onChange={e=>check(e.target.value as Lookup)}>
              {Object.entries(lookups).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select></label>}
          </div>
          <section role="status" aria-atomic="true">
            <strong>{r.result}</strong>
            <p>{r.reason}</p>
            {r.confirmedOriginal && <p>Original request confirmed in the simulation. Do not send it again. Payment remains on hold.</p>}
            {r.records.map(record=><p key={record.ref}>{record.ref} · {record.run} · {record.scope.company} · {record.scope.invoice} · AP owner {record.scope.reviewerId} · Connector {record.scope.connectorId} · “{record.scope.note}”</p>)}
            {r.drift.map(d=><p key={d.field}>{d.field} · {d.before} → {d.after}</p>)}
          </section>
          <section>
            <h3>Original request · {r.run}</h3>
            <p>{b.company} · {b.environment} · {b.invoice} v{b.invoiceVersion} · {r.received} received of 10 billed</p>
            <p>{b.operation} · “{b.note}”</p>
            <p>{b.requester} · {b.requesterId}</p>
            <p>AP owner · {b.reviewerId || 'Identity unknown'} · {r.decision}{b.reviewerId===b.requesterId?' (invalid self-review)':''}</p>
            <p>Connector · {b.connectorId} · {b.delegate} · Access {r.access.toLowerCase()}</p>
            <p>{r.dispatch?'Simulated request sent':'No request sent'} · {r.receipt
              ? r.receipt.source+' '+r.receipt.ref+(r.receiptMatches?' · Match':' · Different scope')
              : 'No verified receipt'}</p>
          </section>
          <details>
            <summary>Who controls this action?</summary>
            <p>{b.policy} · {b.workflow} · {b.model}</p>
            <p>The AP owner approves policy changes. The workflow flags any shortage and checks reviewer independence. The agent can explain the gap only.</p>
            <p>The Finance administrator reviews and can suspend delegated note access. Finance must verify identity and scope. Posting and payment are outside this example.</p>
            <p>ERP preview, duplicate protection and reversal are unverified. Never retry automatically. Keep real approvals and receipts in the target environment.</p>
          </details>
        </div>
      </Modal>, document.body)}
  </>
}
