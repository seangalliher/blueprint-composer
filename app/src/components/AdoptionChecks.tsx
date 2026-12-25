import { useState } from 'react'
import type { ImpactReport } from '../domain/approval-regression'
import { requestJson } from '../ui/workbench'
import { InvoiceSimulation } from './InvoiceSimulation'

export function AdoptionChecks({source,go}:{source:string;go:(company:string,id:string)=>void}) {
  const [report,show] = useState<ImpactReport>()
  const [busy,wait] = useState(false)
  const [error,warn] = useState(false)
  async function run() {
    wait(true)
    show(undefined)
    warn(false)
    try {
      const result = await requestJson<ImpactReport>('/api/adoption-checks?source='+encodeURIComponent(source))
      if (result.source!==source) throw Error('Source changed')
      show(result)
    } catch { warn(true) } finally { wait(false) }
  }
  return <details className="adoption-checks">
    <summary>Check approvals across companies</summary>
    <p>Check every company using this shared process, including those outside your filters. Compare each saved design with the version it adopted. No live workflows run.</p>
    <button className="button button-secondary" disabled={busy} onClick={run}>
      {busy?'Checking…':report?'Run checks again':'Check all adopters'}
    </button>
    {error && <p role="alert">Could not compare designs. Reopen Group coverage and select a shared process.</p>}
    {report && <>
      <p role="status">{report.name} · {report.rows.length} local designs · {report.excluded} companies without this process</p>
      <p>Latest shared blueprint · {report.latest ? 'v'+report.latest : 'Unavailable'}. Rerun after edits. These checks follow saved paths and step IDs. They cannot verify runtime conditions, access, agent behavior or external dependencies.</p>
      {report.rows.map(row=>{
        const failures = row.checks?.filter(s=>s.issues.length).length
        const state = failures ? 'Approval gap' : !row.checks ? 'Unable to check'
          : !row.checks.length ? 'No shared approvals' : row.review.length || row.checks.some(c=>c.review.length)
          ? 'Review changes' : 'Approval paths retained'
        return <details key={row.process}>
          <summary>{row.label} · {state}</summary>
          <p>Adopted v{row.adopted} → Local {row.local ? 'v'+row.local : 'unavailable'}</p>
          {row.review.map(item=><p key={item}>{item}</p>)}
          {row.checks?.map(check=><div key={check.id}>
            <strong>{check.label} · {check.role}</strong>
            <p>{[...check.issues,...check.review].join(' ') || 'No path or role change detected.'}</p>
          </div>)}
          {row.local && <button className="button button-secondary" onClick={()=>go(row.company,row.process)}>Open {row.label} design</button>}
        </details>
      })}
      {report.percent && <>
        <h4>What if the shared price limit changed?</h4>
        <p>Illustrative rule for all adopters above. Company overrides and deployed rules require separate checks.</p>
        <InvoiceSimulation source={report.percent+'%'} draft={report.percent===2?'1%':'2%'}/>
      </>}
    </>}
  </details>
}
