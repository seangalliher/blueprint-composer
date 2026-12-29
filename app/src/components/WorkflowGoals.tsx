import { useEffect, useState } from 'react'
import { companyLabel, type Company } from '../domain/companies'
import type { Blueprint } from '../domain/contracts'
import { sampleMeasures, decisionsForTarget, goalEvidence, workflowEvidence } from '../domain/goal-evidence'
import { traceGoals } from '../domain/goal-trace'
import type { Journal, Sample } from '../domain/improvements'
import type { TreeEntry } from '../domain/object-tree'
import type { ManagedProcess, WorkflowLink } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'
import { useCompanyGoals } from './useCompanyGoals'

function CaseMeasures({sample}: {sample:Sample}) {
  const {span, effort, repeated, incorrect, unknown} = sampleMeasures(sample)
  const minutes = (value:number|null) => value === null ? 'unknown' : value.toFixed(2)+' min'
  return <>
    <span>Per case · Effort {minutes(effort)} · First to last event {minutes(span)}</span>
    <span>Cases with repeated steps · {repeated} of {sample.summary.count}</span>
    <span>Reported incorrect · {incorrect} · No verdict · {unknown}</span>
  </>
}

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

type ContributionProps = { process: ManagedProcess; blueprint: Blueprint } & (
  | { asset: true; company: Company; link?: WorkflowLink; model?: never; outcomes?: never }
  | { asset?: false; company?: Company; link: WorkflowLink; model: () => void; outcomes: () => void }
)

export function WorkflowGoals({ asset, company, process, blueprint, link, model, outcomes }: ContributionProps) {
  const current = process.blueprintId === blueprint.id && (!link || blueprint.version === link.blueprintVersion)
  const goals = useCompanyGoals(current ? company?.id : undefined)
  const journal = useReports(company && current ? process.id : undefined)
  const [opened] = useState(Date.now)
  const entry: TreeEntry = { p:process, b:blueprint, name:company ? companyLabel(company) : '',
    companyId:company?.id ?? 'shared', links:[], valid:false }
  const trace = traceGoals(company, goals.model, [entry]).get(process.id)
  const rows = !journal || !current ? [] : link
    ? workflowEvidence(entry, journal, opened, link.url)
    : goalEvidence(entry, journal, opened).filter(row => !row.simulation)
  const status = !company ? 'Choose a company-specific process to connect this workflow to company targets.'
    : !current ? 'This workflow belongs to an earlier blueprint. Current company targets are unavailable.'
    : goals.failed ? 'Company targets could not be loaded.'
    : goals.model === undefined ? 'Loading company targets…'
    : trace?.outdated ? 'Review the company model. Some links refer to an earlier revision.'
    : !trace?.paths.length ? 'No company key result is linked through this process yet.' : ''
  return <section className="workflow-goals" aria-label={!asset ? 'Business contribution' : 'Business contribution · '+entry.name+' · '+process.name}>
    {!asset && <h3>Business contribution</h3>}
    {asset && <p>{link ? 'Workflow · '+link.name : 'Whole process'} · These records cannot establish whether this asset ran or caused an outcome.</p>}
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
      : !rows.length ? (link ? 'No observed cases linked to this workflow.' : 'No reported cases for this process.')
      : 'Reported invoice samples · ' + rows.length + (!asset ? '. These describe the process and cannot establish the impact of this workflow alone.' : '.')}</p>}
    {rows.length > 0 && <details>
      <summary>Inspect reported cases</summary>
      <small>Operator reports can overlap. Event spans cover only recorded steps. A repeat may be intentional.</small>
      {rows.map(({reference,stage,sample,first,last,gaps,cost,rates})=><div className="workflow-path" key={reference+stage}>
        <strong>{stage === 'baseline' ? 'Baseline' : 'Follow-up'} · {sample.summary.count} of {sample.summary.population} cases</strong>
        <span>{new Date(first).toLocaleDateString()} – {new Date(last).toLocaleDateString()} · Service revision {sample.trace.revision}</span>
        <CaseMeasures sample={sample}/>
        <span>Estimated labor and credits per case · {cost === null ? 'unknown' : cost.toFixed(2)+' '+rates.currency+' at saved rates'}</span>
        <span>Process v{sample.trace.processVersion} · Blueprint v{sample.trace.version} · {sample.summary.deviations} path deviations</span>
        <small>{gaps.length ? gaps.join(' · ') : 'Check the population and reporting period with the owner.'}</small>
      </div>)}
    </details>}
    {model && <button className="pf-link" onClick={model}>View company model</button>}
    {outcomes && <button className="pf-link" onClick={outcomes}>Review process outcomes</button>}
  </section>
}
