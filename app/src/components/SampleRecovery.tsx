import { useState } from 'react'
import type { Examples } from '../domain/invoice-examples'
import { interruptedDemo, type Finding } from '../domain/sample-recovery'

export function SampleRecovery({pack}:{pack:Examples}) {
  const [finding,choose] = useState<Finding>('unknown')
  const [resumed,resume] = useState(false)
  const {receipt,first,current} = interruptedDemo(pack,finding,resumed)
  return <details>
    <summary>Practice recovering an interrupted setup</summary>
    <p>Offline simulation only. The vendor already existed. The first invoice loaded, then the connection dropped while saving receipt {receipt}. Would retrying create a duplicate?</p>
    <label>Simulated receipt lookup
      <select value={finding} onChange={e=>{choose(e.target.value as Finding); resume(false)}}>
        <option value="unknown">No response yet</option>
        <option value="found">Found an exact match</option>
        <option value="absent">Confirmed missing</option>
        <option value="conflict">Same ID, different quantity</option>
      </select>
    </label>
    <div role="status">
      {current.issues.map(issue=><p key={issue}>{issue}</p>)}
      {current.blocked.map(reason=><p key={reason}>{reason}</p>)}
      {resumed && <p>Simulated retry added {first.pending.length} records. A second pass would add none.</p>}
      <p>{current.unchanged.length} matched · {current.pending.length} missing with known prerequisites · {current.blocked.length} blocked</p>
      {finding==='found' && <p>Skip the receipt. A match tells us what exists, but cannot prove who created it.</p>}
      {finding==='conflict' && <p>Stop the entire pack. Have Receiving check the quantity and owner before continuing.</p>}
    </div>
    {current.canResume && <>
      <details>
        <summary>Review retry order</summary>
        <ol>{current.pending.map(id=><li key={id}>{id}</li>)}</ol>
      </details>
      <button type="button" className="button button-secondary" onClick={()=>resume(true)}>Simulate retry of missing records</button>
    </>}
    {resumed && <details>
      <summary>Review cleanup dependencies</summary>
      <p>Keep records with uncertain ownership and their prerequisites · {current.retain.join(', ')}</p>
      <p>Review {current.cleanup.length} records in reverse dependency order. In a real company check external references and posting status first. Posted documents may require reversal. Nothing is deleted here.</p>
      <ol>{current.cleanup.map(id=><li key={id}>{id}</li>)}</ol>
    </details>}
    {finding!=='unknown' && <button type="button" className="button button-secondary" onClick={()=>{choose('unknown'); resume(false)}}>Reset recovery exercise</button>}
  </details>
}
