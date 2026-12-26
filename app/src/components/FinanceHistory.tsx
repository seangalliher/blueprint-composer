import { useState } from 'react'
import { financeReceipt, financeChanges, sameFinanceTarget, type FinanceReceipt, type LedgerScope } from '../domain/ledger-check'
import { requestJson } from '../ui/workbench'

function SavedCheck({check,prior}:{check:FinanceReceipt,prior?:FinanceReceipt}) {
  const {rows,boundary,changes}=financeChanges(check,prior)
  const kind=check.selection.preflight?'Preflight':check.selection.afterSetup?'After setup':'Ledger'
  return <details>
    <summary>{kind} · Design v{check.selection.version} · {new Date(check.checkedAt).toLocaleString()} · {boundary ??
      (changes===1 ? '1 difference' : changes ? changes+' differences' : 'Same results')}</summary>
    <p>{check.host} · Workflow revision {check.revision} · Run {check.runId}</p>
    {!boundary && prior && <p>Compared with design v{prior.selection.version} checked {new Date(prior.checkedAt).toLocaleString()}.</p>}
    <ul>{rows.map(r=><li key={r.label}>
      <strong>{r.label}</strong> · {r.change && <>{r.change} · {r.previous} ({r.oldResult}) → </>}{r.planned} ({r.result})
    </li>)}</ul>
    <a href={check.workflow} target="_blank" rel="noreferrer">View this workflow in Studio</a>
  </details>
}

export function FinanceHistory({selection}:{selection:LedgerScope}) {
  const [checks,set]=useState<FinanceReceipt[]>()
  const [busy,wait]=useState(false)
  const [error,fail]=useState(false)
  async function load(){
    wait(true)
    fail(false)
    try {
      const data=await requestJson<unknown>('/api/finance/check-history',{method:'POST',body:JSON.stringify(selection)})
      const items=financeReceipt.array().parse(data)
      if(items.some(item=>!sameFinanceTarget(selection,item.selection) || item.selection.version>selection.version)) throw Error()
      set(items)
    } catch { fail(true) }
    finally { wait(false) }
  }
  return <div>
    <button type="button" disabled={busy} onClick={()=>checks?set(undefined):void load()}>
      {checks?'Hide Finance history':'Compare saved Finance checks'}
    </button>
    {error && <p role="alert">Could not verify the saved checks. Reopen the company design and try again.</p>}
    {checks && <section aria-label="Finance check history">
      {checks.length===0 ? <p>No completed checks saved for this company, environment and code.</p> : <>
        <p>Newest saved first · {selection.entity}. These are historical results. A change can reflect access or a different plan. Recheck in Finance before acting.</p>
        {checks.map((check,index)=><SavedCheck key={index} check={check} prior={checks[index+1]}/>)}
      </>}
    </section>}
  </div>
}
