import { useEffect, useId, useState } from 'react'
import { CaseRun } from './CaseRun'
import { EffortCheck } from './EffortCheck'
import { OutcomeReview } from './OutcomeReview'
import type { GoalTrace } from '../domain/goal-trace'
import { caseDetail, decisionsForTarget, goalEvidence } from '../domain/goal-evidence'
import type { Journal } from '../domain/improvements'
import type { TreeEntry } from '../domain/object-tree'
import { requestJson } from '../ui/workbench'

type InspectStep = {inspect:(step:string)=>void}

function CaseSteps({row,blueprint,inspect}:InspectStep & {row:ReturnType<typeof goalEvidence>[number];blueprint:TreeEntry['b']}) {
  const [selected,select]=useState(0)
  const [open,toggle]=useState(false)
  const detail=open && caseDetail(row,selected,blueprint)
  return <details className="case-steps" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Trace individual cases</summary>
    {open && <>
      <label>Case in this sample
        <select value={selected} onChange={e=>select(Number(e.target.value))}>
          {row.sample.trace.records.map((record,i)=><option key={i} value={i}>{i+1} · {record.scenario}</option>)}
        </select>
      </label>
      {detail && <>
        <p role="status">{row.simulation?'Simulated':'Operator reported'} · {detail.correct===null?'No verdict':detail.correct?'Marked correct':'Marked incorrect'} · {detail.deviation===undefined?'Route comparison unavailable':detail.deviation?'Route differs from replay':'Route matches replay'}</p>
        {!row.simulation && row.revisionCurrent && row.identity && <CaseRun key={JSON.stringify([row.reference,row.stage,row.sample.trace,selected])} row={row} index={selected}/>}
        {detail.difference && <p>First difference · {detail.difference}</p>}
        <p>Times are in UTC. Effort and credits are recorded separately for each visit. A matching route alone cannot verify a result.</p>
        <ol>{detail.events.map((event,i)=><li key={i}>
          <strong>{event.label ?? 'Recorded step'}{event.repeat && ' · Repeat visit'}</strong>
          <small>Step ID · {event.step}</small>
          {row.revisionCurrent && event.label && <button type="button" onClick={()=>inspect(event.step)}
            aria-label={'Show on process map · '+event.label+' · Visit '+(i+1)}>Show on process map</button>}
          <small>{event.at} · {event.minutes===null?'Effort unknown':event.minutes+' min'} · {event.credits===null?'Credits unknown':event.credits+' credits'}</small>
        </li>)}</ol>
      </>}
    </>}
  </details>
}

function Cases({ entry, trace, inspect }: InspectStep & { entry: TreeEntry; trace: GoalTrace }) {
  const prefix = useId()
  function showReview(id: string) {
    const article = document.getElementById(id)
    if (!article) return
    for (let node = article.parentElement; node; node = node.parentElement)
      if (node instanceof HTMLDetailsElement) node.open = true
    article.focus({ preventScroll: true })
    article.scrollIntoView({ block: 'center' })
  }
  const [openedAt] = useState(Date.now)
  const [journal, set] = useState<Journal | null>()
  useEffect(() => {
    let live = true
    requestJson<Journal>('/api/invoice-journal/' + encodeURIComponent(entry.p.id))
      .then((j) => {
        if (live) set(j)
      })
      .catch(() => {
        if (live) set(null)
      })
    return () => {
      live = false
    }
  }, [entry.p.id])
  if (!journal)
    return (
      <p role="status">
        {journal === null
          ? 'Case history unavailable. Close and reopen to retry.'
          : 'Loading case history…'}
      </p>
    )
  const rows = goalEvidence(entry, journal, openedAt)
  if (!rows.length)
    return <p>No invoice case samples saved for this process. See View outcomes for other measures.</p>
  return (
    <>
      <section className="target-decisions" aria-label="Decisions by company target">
        <strong>Decisions by target</strong>
        <p>Latest decision for each sample against company goals v{trace.revision}. Open a decision for its evidence.</p>
        {trace.paths.map(({ objective, result }) => {
          const decisions = decisionsForTarget(rows, result.id, trace.revision)
          return <div key={result.id}>
            <strong>{objective.name} · {result.metric} · {result.period}</strong>
            {!decisions.length && <p>No review for this target revision.</p>}
            {decisions.map(({ index, review, source, context }) => {
              const row = rows[index]
              const id = prefix + '-' + index + '-' + review.previous
              return <button key={id} type="button" onClick={() => showReview(id)}>
                <strong>{review.decision} · {row.stage === 'later' ? 'Follow-up' : 'Baseline'} · Blueprint v{row.sample.trace.version}</strong>
                <span>{source} · {context} · {review.start} to {review.end}</span>
                <span>{review.unit} · {review.reading?.toFixed(2) ?? 'unknown'} · {row.sample.summary.count} {row.sample.summary.count === 1 ? 'case' : 'cases'}</span>
              </button>
            })}
          </div>
        })}
      </section>
      {rows.map(
        ({ simulation, identity, studio, gaps, first, last, days, cost, rates, sample, suggestion }, i) => {
          const { trace: t, summary: s } = sample
          const average = (v: number | null) => (v === null ? 'unknown' : (v / s.count).toFixed(2))
          return (
            <details key={rows[i].reference + rows[i].stage}>
              <summary>
                {simulation ? 'Simulation' : 'Observed · operator report'} · Blueprint v{t.version} ·{' '}
                {new Date(last).toLocaleDateString()} · {gaps.length ? 'Check gaps' : 'Review sample'}
              </summary>
              <p>
                {entry.name} · Process v{t.processVersion} · {s.count} of {s.population} cases ·{' '}
                {s.deviations} path deviations
              </p>
              {identity && (
                <p>
                  Environment {identity.environmentId} · Workflow {identity.workflowId} · Service revision{' '}
                  {t.revision}
                </p>
              )}
              {studio?.check && <p>Studio check · {new Date(studio.check.checkedAt).toLocaleString()} · {studio.discrepancy
                ? 'Review the linked workflow in Business Core before using this sample for current targets.'
                : 'Matches saved link. Case results still require independent review.'}</p>}
              <p>
                Events from {new Date(first).toLocaleString()} to {new Date(last).toLocaleString()}
                {days >= 0 && ' · Latest event ' + days + ' days ago'}
              </p>
              <p>
                Per case · Effort {average(s.minutes)} min · Credits {average(s.credits)} · Correct{' '}
                {s.correct === null ? 'unknown' : s.correct + ' of ' + s.count}
              </p>
              <p>
                Estimated labor and credits per case ·{' '}
                {cost === null
                  ? 'unknown'
                  : rates.currency + ' ' + cost.toFixed(2) + ' at rates dated ' + rates.effective}
                . Excludes fixed costs.
              </p>
              {!!gaps.length && <p>{gaps.join(' · ')}</p>}
              <strong>{suggestion}</strong>
              <CaseSteps inspect={inspect} row={rows[i]} blueprint={entry.b}/>
              <EffortCheck row={rows[i]} now={openedAt}/>
              <OutcomeReview prefix={prefix + '-' + i} row={rows[i]} trace={trace} saved={set} />
            </details>
          )
        },
      )}
      <p>
        Open Compare to inspect paths and check reported verdicts. Review any changes before updating
        strategy or offering a design for reuse.
      </p>
    </>
  )
}

export function GoalEvidence({ entry, trace, inspect }: InspectStep & { entry: TreeEntry; trace?: GoalTrace }) {
  const [open, set] = useState(false)
  return (
    <details className="goal-evidence" onToggle={(e) => set(e.currentTarget.open)}>
      <summary>Review evidence for these targets</summary>
      <p>
        {entry.p.outcome.description} · {entry.p.outcome.metric}
      </p>
      <p>
        A successful run alone cannot show time saved. For a complete observed sample, save a
        Correct cases (%) review and compare signed case verdicts with the quality target.
      </p>
      {open && trace?.paths.length && <Cases inspect={inspect} key={entry.companyId + entry.p.id + ':' + trace.revision} entry={entry} trace={trace} />}
    </details>
  )
}
