import { useEffect, useRef, useState } from 'react'
import { fetchStudioConnectionStatus } from '../ui/studio-mcp-client'
import { requestJson } from '../ui/workbench'

type Report = {
  instance:string
  category:string
  events:{value:string; displayName:string}[]
  event?:string
  companies?:string[]
}

async function target(signal:AbortSignal) {
  const s = await fetchStudioConnectionStatus(fetch,signal)
  if (!s.ready || !s.signedIn || !s.contractVerified || !s.environment || !s.account || !s.signInKey ||
    s.environment.type?.toLowerCase() !== 'sandbox') throw Error()
  return { name:s.environment.name, environment:s.environment.id,account:s.account,signInKey:s.signInKey }
}

export function PayablesEvents() {
  const [scope,select] = useState<Awaited<ReturnType<typeof target>>>()
  const [report,show] = useState<Report>()
  const [choice,choose] = useState('')
  const [error,fail] = useState(false)
  const [busy,wait] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  function reset() {
    active.current?.abort()
    select(undefined)
    choose('')
    show(undefined)
    fail(false)
    wait(false)
  }
  async function check(event?:string) {
    const controller = new AbortController()
    active.current?.abort()
    active.current = controller
    const signal = controller.signal
    wait(true)
    fail(false)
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
      if (JSON.stringify(await target(signal))!==JSON.stringify(before) || result.event!==event) throw Error()
      if (!signal.aborted) {
        show(result)
        choose(event ?? '')
      }
    } catch {
      if (!signal.aborted) { select(undefined); fail(true) }
    } finally {
      if (!signal.aborted) wait(false)
    }
  }
  return <details className="start-advice finance-replay" onToggle={e=>{if(!e.currentTarget.open)reset()}}>
    <summary>Check Accounts payable events in Finance</summary>
    <p>Read the event list using your guided sandbox connection. No invoice data, subscription or blueprint changes.</p>
    {scope && <p>Sandbox · {scope.name}</p>}
    <button type="button" disabled={busy} onClick={()=>check()}>{scope?'Read event list':'Check selected sandbox'}</button>
    {busy && <p role="status">Checking Studio…</p>}
    {error && <p role="alert">Could not verify this catalog. Check your guided sandbox sign-in and Finance connection. You can still rehearse locally.</p>}
    {report && <>
      <p>{report.instance} · {report.category}</p>
      <label>Available business events
        <select value={choice} onChange={e=>choose(e.target.value)}>
          <option value="">Select an event ({report.events.length})</option>
          {report.events.map(e=><option key={e.value} value={e.value}>{e.displayName} · {e.value}</option>)}
        </select>
      </label>
      <button type="button" disabled={!choice} onClick={()=>check(choice)}>Check legal entities</button>
      {report.event===choice && report.companies && <p role="status">Returned company codes · {report.companies.join(', ') || 'None confirmed'}</p>}
      <p>Check when the event fires and what its payload contains. A posted invoice may be too late to investigate a hold. If no event fits, try a scheduled check or supervised lookup.</p>
    </>}
  </details>
}
