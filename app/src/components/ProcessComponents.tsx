import { useEffect, useState } from 'react'
import type { CompanyChange } from '../domain/company-change'
import type { Coverage } from '../domain/group-coverage'
import type { ProcessScope } from '../domain/operating-history'
import { requestJson } from '../ui/workbench'
import { ComponentComparison } from './GroupCoverage'

type Snapshot = { date: string; row: Coverage['rows'][number] }

export function ProcessComponents({ scope, date, mode, plan, inspect }: {
  scope: ProcessScope
  date: string
  mode: string
  plan?: CompanyChange
  inspect?: (step: string) => void
}) {
  const [open, show] = useState(false)
  const [selection, select] = useState('')
  const [result, set] = useState<Snapshot | null>()
  const [attempt, retry] = useState(0)
  const { company, source, version, blueprint, revision } = scope
  useEffect(() => {
    if (!open) return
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
    if (result === null) return <p role="alert">Couldn’t load saved evidence. <button type="button"
      className="button button-secondary" onClick={() => { set(undefined); retry(attempt + 1) }}>Retry</button></p>
    if (result?.date !== date) return <p role="status">Checking local records…</p>
    const { row } = result
    const proposal = plan && row.proposals.find(p => p.id === plan.id && p.version === plan.version)
    if (row.company !== company || row.id !== source || row.version !== version ||
      row.blueprint !== blueprint || row.revision !== revision || (plan && !proposal && mode !== 'As-is'))
      return <p role="alert">The selection changed. Reopen the comparison to review the current design.</p>
    const choices = row.components.filter(c => !c.missing)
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

  return <details className="cp-components" onToggle={e => {
    show(e.currentTarget.open)
    if (!e.currentTarget.open) set(undefined)
  }}>
    <summary>Compare roles and tools</summary>
    {open && body()}
  </details>
}
