import { useEffect, useState } from 'react'
import type { CompanyChange } from '../domain/company-change'
import type { Coverage } from '../domain/group-coverage'
import type { ProcessScope } from '../domain/operating-history'
import { requestJson } from '../ui/workbench'
import { ComponentComparison } from './GroupCoverage'

type Snapshot = { date: string; row: Coverage['rows'][number] }

export function AssignmentEvidence({scope,id,step,initial,remember}:{
  scope:ProcessScope;id:string;step?:string;initial?:string;remember:(date?:string)=>void
}) {
  const [date,when]=useState(()=>initial ?? new Date().toISOString().slice(0,10))
  return <ProcessComponents scope={scope} date={date} mode="Compare"
    pinned={{id,step,when:value=>{when(value);remember(value)},expanded:initial!==undefined,remember}}/>
}

export function ProcessComponents({ scope, date, mode, plan, inspect, pinned }: {
  scope: ProcessScope
  date: string
  mode: string
  plan?: CompanyChange
  pinned?: {id:string;step?:string;when:(date:string)=>void;expanded:boolean;remember:(date?:string)=>void}
  inspect?: (step: string) => void
}) {
  const [open, show] = useState(!!pinned?.expanded)
  const [selection, select] = useState('')
  const [result, set] = useState<Snapshot | null>()
  const [attempt, retry] = useState(0)
  const { company, source, version, blueprint, revision } = scope
  useEffect(() => {
    if (!open || !date) return
    const controller = new AbortController()
    const query = new URLSearchParams({ date, process: source })
    requestJson<Snapshot>('/api/company-changes/' + encodeURIComponent(company) + '/coverage?' + query,
      { signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted) set(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null)
      })
    return () => controller.abort()
  }, [company, date, source, open, attempt])

  function body() {
    if (!date) return <p>Choose a date to check saved reports.</p>
    if (result === null) return <p role="alert">Couldn’t load saved evidence. <button type="button"
      className="button button-secondary" onClick={() => { set(undefined); retry(attempt + 1) }}>Retry</button></p>
    if (result?.date !== date) return <p role="status">Checking local records…</p>
    const { row } = result
    const proposal = plan && row.proposals.find(p => p.id === plan.id && p.version === plan.version)
    if (row.company !== company || row.id !== source || row.version !== version ||
      row.blueprint !== blueprint || row.revision !== revision || (plan && !proposal && mode !== 'As-is'))
      return <p role="alert">The selection changed. Reopen the comparison to review the current design.</p>
    const choices = row.components.filter(c => !c.missing)
    if (pinned) {
      if (!choices.some(c=>c.id===pinned.id && c.step===pinned.step))
        return <p role="alert">This assignment changed. Refresh the company model before comparing.</p>
      return <ComponentComparison row={row} id={pinned.id} mode={mode} embedded inTree/>
    }
    if (!choices.length) return <p>No current roles or tools mapped to this process.</p>
    const id = selection || choices[0].id
    const selected = choices.find(c => c.id === id)
    return <>
      <label>Role or tool
        <select value={selected ? id : ''} onChange={e => select(e.target.value)}>
          {!selected && <option value="" disabled>Choose a current role or tool</option>}
          {choices.map(c => <option key={c.id} value={c.id}>{c.name}{c.stepName && !c.name.endsWith(' · ' + c.stepName) ? ' · ' + c.stepName : ''}</option>)}
        </select>
      </label>
      {selected && <ComponentComparison row={{ ...row, proposals: proposal ? [proposal] : [] }}
        id={id} mode={mode} embedded />}
      {inspect && selected?.step && <button type="button" className="button button-secondary"
        onClick={() => selected.step && inspect(selected.step)}>Show step on blueprint</button>}
    </>
  }

  return <details className="cp-components" open={open} onToggle={e => {
    show(e.currentTarget.open)
    pinned?.remember(e.currentTarget.open ? date : undefined)
    if (!e.currentTarget.open) set(undefined)
  }}>
    <summary>{pinned?'Review activity and plans':'Compare roles and tools'}</summary>
    {pinned && open && <label>Activity date (UTC)
      <input type="date" value={date} onChange={e=>pinned.when(e.target.value)}/>
    </label>}
    {open && body()}
  </details>
}
