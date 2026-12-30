import { useEffect, useRef, useState } from 'react'
import { selectedSandbox as target } from '../ui/selected-sandbox'
import { requestJson } from '../ui/workbench'

import {compareCatalog,filterEvents,sameCatalogSelection,type FinanceStart,type PayablesCatalog as Report} from '../domain/payables-catalog'

export function PayablesEvents({plan}:{plan:FinanceStart}) {
  const [query,search]=useState('')
  const [scope,select] = useState<Awaited<ReturnType<typeof target>>>()
  const [report,show] = useState<Report>()
  const [choice,choose] = useState('')
  const [error,fail] = useState('')
  const [busy,wait] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  function reset() {
    active.current?.abort()
    search('')
    select(undefined)
    choose('')
    show(undefined)
    fail('')
    wait(false)
  }
  function changeChoice(value:string) {
    choose(value)
    if(report?.event)show({instance:report.instance,category:report.category,events:report.events})
  }
  async function check(event?:string) {
    const controller = new AbortController()
    active.current?.abort()
    active.current = controller
    const signal = controller.signal
    search('')
    wait(true)
    fail('')
    show(undefined)
    choose('')
    try {
      const before = await target(signal)
      if (signal.aborted) return
      if (!scope) return select(before)
      if (JSON.stringify(before)!==JSON.stringify(scope)) throw Error()
      const {environment,account,signInKey} = before
      const result = await requestJson<Report>('/api/finance/payables-events',{
        method:'POST',signal,body:JSON.stringify({environment,account,signInKey,event}),
      },90000)
      if (JSON.stringify(await target(signal))!==JSON.stringify(before)) throw Error()
      if (signal.aborted) return
      if (event && (!report || !sameCatalogSelection(report,result,event))) {
        select(undefined)
        fail('The Finance event selection changed. Check the sandbox and select the event again.')
        return
      }
      if (result.event!==event) throw Error()
      show(result)
      choose(event ?? '')
    } catch {
      if (!signal.aborted) {
        select(undefined)
        fail('Could not verify this catalog. Check your guided sandbox sign-in and Finance connection. You can still rehearse locally.')
      }
    } finally {
      if (!signal.aborted) wait(false)
    }
  }
  const comparison=report && compareCatalog(plan,report,choice)
  const events=report?filterEvents(report,query):[]
  return <details className="start-advice finance-replay" onToggle={e=>{if(!e.currentTarget.open)reset()}}>
    <summary>Check Accounts payable events in Finance</summary>
    <p>Read the event list using your guided sandbox connection. No invoice data, subscription or blueprint changes.</p>
    {scope && <p>Sandbox · {scope.name}</p>}
    <button type="button" disabled={busy} onClick={()=>check()}>{scope?'Read event list':'Check selected sandbox'}</button>
    {busy && <p role="status">Checking Studio…</p>}
    {error && <p role="alert">{error}</p>}
    {report && comparison && <>
      <p>{report.instance} · {report.category}</p>
      <label>Find an event by name or ID
        <input type="search" value={query} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>{
          search(e.target.value)
          changeChoice('')
        }}/>
      </label>
      <label>Available business events
        <select value={choice} onChange={e=>changeChoice(e.target.value)}>
          <option value="">Select an event ({events.length})</option>
          {events.map(e=><option key={e.value} value={e.value}>{e.displayName} · {e.value}</option>)}
        </select>
      </label>
      {!events.length && <p role="status">{query.trim()?'No matching events. Clear the search to see the full list.':'No events were returned.'}</p>}
      <button type="button" disabled={!choice} onClick={()=>check(choice)}>Check legal entities</button>
      {report.event===choice && report.companies && <p role="status">Returned company codes · {report.companies.join(', ') || 'None confirmed'}</p>}
      <section aria-label="Finance start comparison" className="event-comparison">
        <strong>Compare with your draft</strong>
        <p>Last catalog read · No changes to the blueprint</p>
        <dl>
          <div><dt>Instance</dt><dd>{comparison.instance}</dd></div>
          <div><dt>Category</dt><dd>{comparison.category}</dd></div>
          <div><dt>Event</dt><dd>{comparison.event}</dd></div>
          <div><dt>Company scope</dt><dd>{comparison.scope}</dd></div>
          <div><dt>Still to verify</dt><dd>{comparison.filter} {comparison.payload} Confirm permission to subscribe.</dd></div>
        </dl>
      </section>
      <p>Check when the event fires and what its payload contains. A posted invoice may be too late to investigate a hold. If no event fits, try a scheduled check or supervised lookup.</p>
    </>}
  </details>
}
