import { useEffect, useState } from 'react'
import { companyLabel, type Company } from '../domain/companies'
import type { Blueprint } from '../domain/contracts'
import { decisionsForTarget, workflowEvidence } from '../domain/goal-evidence'
import { traceGoals } from '../domain/goal-trace'
import type { Journal } from '../domain/improvements'
import type { TreeEntry } from '../domain/object-tree'
import type { ManagedProcess, WorkflowLink } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'
import { useCompanyGoals } from './useCompanyGoals'

function useReports(process: string | undefined) {
  const [journal, set] = useState<Journal | null>()
  useEffect(() => {
    if (!process) return
    const controller = new AbortController()
    const {signal} = controller
    requestJson<Journal>('/api/invoice-journal/' + encodeURIComponent(process), {signal})
      .then(j => { if (!signal.aborted) set(j) })
      .catch(() => { if (!signal.aborted) set(null) })
    return () => controller.abort()
  }, [process])
  return journal
}

export function WorkflowGoals({ company, process, blueprint, link, model, outcomes }: {
  company?: Company
  process: ManagedProcess
  blueprint: Blueprint
  link: WorkflowLink
  model: () => void
  outcomes: () => void
}) {
  const current = blueprint.version === link.blueprintVersion
  const goals = useCompanyGoals(current ? company?.id : undefined)
  const journal = useReports(company && current ? process.id : undefined)
  const [opened] = useState(Date.now)
  const entry: TreeEntry = { p:process, b:blueprint, name:company ? companyLabel(company) : '',
    companyId:company?.id ?? 'shared', links:[], valid:false }
  const trace = traceGoals(company, goals.model, [entry]).get(process.id)
  const rows = journal ? workflowEvidence(entry, journal, opened, link.url) : []
  const status = !company ? 'Choose a company-specific process to connect this workflow to company targets.'
    : !current ? 'This workflow belongs to an earlier blueprint. Current company targets are unavailable.'
    : goals.failed ? 'Company targets could not be loaded.'
    : goals.model === undefined ? 'Loading company targets…'
    : trace?.outdated ? 'Review the company model. Some links refer to an earlier revision.'
    : !trace?.paths.length ? 'No company key result is linked through this process yet.' : ''
  return <section className="workflow-goals" aria-label="Business contribution">
    <h3>Business contribution</h3>
    {company && <strong>{entry.name} · {process.businessArea}</strong>}
    {status && <p>{status}</p>}
    {goals.failed && <button className="pf-link" onClick={goals.retry}>Retry company targets</button>}
    {trace && trace.paths.length > 0 && <>
      <p>Company strategy · {trace.strategy}</p>
      {trace.paths.map(({objective,result,capabilities}) => {
        const decisions = decisionsForTarget(rows,result.id,trace.revision)
        return <div className="workflow-path" key={result.id}>
          <small>{capabilities.map(c=>c.name).join(' · ')}</small>
          <strong>{objective.name}</strong>
          <span>Accountable · {objective.owner}</span>
          <span>{result.metric} · Baseline {result.baseline} → Target {result.target} · {result.period}</span>
          {decisions.map(({review,index,context}) => <details key={index}>
            <summary>{review.unit} · {review.reading ?? 'No reading'} · {context}</summary>
            <p>{review.population} · {review.start} – {review.end}</p>
            <p>{review.owner} · {review.decision} · {review.reason}</p>
          </details>)}
          {journal && rows.length > 0 && !decisions.length && <small>No reviewed reading for this key result.</small>}
        </div>
      })}
    </>}
    {company && current && <p>{journal === undefined ? 'Checking local case reports…'
      : journal === null ? 'Case history unavailable.'
      : !rows.length ? 'No observed cases linked to this workflow.'
      : 'Reported invoice samples · ' + rows.length + '. These describe the process and cannot establish the impact of this workflow alone.'}</p>}
    {rows.length > 0 && <details>
      <summary>Inspect reported cases</summary>
      {rows.map(({reference,stage,sample,last,gaps})=><div className="workflow-path" key={reference+stage}>
        <strong>{sample.summary.count} of {sample.summary.population} cases · {new Date(last).toLocaleDateString()}</strong>
        <span>Process v{sample.trace.processVersion} · Blueprint v{sample.trace.version} · {sample.summary.deviations} path deviations</span>
        <small>{gaps.length ? gaps.join(' · ') : 'Check the population and reporting period with the owner.'}</small>
      </div>)}
    </details>}
    <button className="pf-link" onClick={model}>View company model</button>
    <button className="pf-link" onClick={outcomes}>Review process outcomes</button>
  </section>
}
