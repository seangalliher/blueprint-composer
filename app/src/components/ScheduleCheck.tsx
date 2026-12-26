import { useEffect, useRef, useState } from 'react'
import { fixedInterval } from '../domain/reconciliation'
import type { WorkflowStart } from '../domain/workflow-start'
import { selectedSandbox } from '../ui/selected-sandbox'
import { requestJson } from '../ui/workbench'

export function ScheduleCheck({plan}:{plan:WorkflowStart}) {
  const frequency = fixedInterval(plan)
  const [scope,select] = useState<Awaited<ReturnType<typeof selectedSandbox>>>()
  const [checked,setChecked] = useState('')
  const [busy,wait] = useState(false)
  const [failed,fail] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(()=>()=>active.current?.abort(),[])
  if (!frequency) return null

  function reset() {
    active.current?.abort()
    select(undefined)
    wait(false)
    fail(false)
    setChecked('')
  }

  async function check() {
    active.current?.abort()
    const {signal} = active.current = new AbortController()
    wait(true)
    setChecked('')
    fail(false)
    try {
      const before = await selectedSandbox(signal)
      if (signal.aborted) return
      if (!scope) return select(before)
      if (JSON.stringify(before)!==JSON.stringify(scope)) throw Error()
      const {environment,account,signInKey} = before
      const result = await requestJson<{validated:string;frequency:string;checkedAt:string}>('/api/guide/check-schedule',{
        method:'POST',signal,body:JSON.stringify({environment,account,signInKey,frequency}),
      },90000)
      if (result.validated!=='definition' || result.frequency!==frequency || !Number.isFinite(Date.parse(result.checkedAt)) ||
        JSON.stringify(await selectedSandbox(signal))!==JSON.stringify(before)) throw Error()
      if (!signal.aborted) setChecked(result.checkedAt)
    } catch {
      if (!signal.aborted) { select(undefined); fail(true) }
    } finally {
      if (!signal.aborted) wait(false)
    }
  }
  return <details className="start-advice finance-replay" onToggle={e=>{if(!e.currentTarget.open)reset()}}>
    <summary>Check interval in Studio</summary>
    <p>Validate {frequency.toLowerCase()} with one synthetic step. No draft text or Finance data is sent. Nothing is saved or activated in Studio.</p>
    {scope && <p>Sandbox · {scope.name}</p>}
    <button type="button" disabled={busy} onClick={check}>{scope?'Validate interval':'Check selected sandbox'}</button>
    {busy && <p role="status">Checking Studio…</p>}
    {failed && <p role="alert">Interval unverified. Check the guided sandbox connection and try again.</p>}
    {checked && <p role="status">Studio accepted the sample interval on {new Date(checked).toLocaleString()}. This checks the definition only. The actual workflow and its timing remain untested.</p>}
  </details>
}
