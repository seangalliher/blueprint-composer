import { useEffect, useState } from 'react'
import { OutcomeReview } from './OutcomeReview'
import type { GoalTrace } from '../domain/goal-trace'
import { goalEvidence } from '../domain/goal-evidence'
import type { Journal } from '../domain/improvements'
import type { TreeEntry } from '../domain/object-tree'
import { requestJson } from '../ui/workbench'

function Cases({ entry, trace }: { entry: TreeEntry; trace: GoalTrace }) {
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
      {rows.map(
        ({ simulation, identity, gaps, first, last, days, cost, rates, sample, suggestion }, i) => {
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
              <OutcomeReview row={rows[i]} trace={trace} saved={set} />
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

export function GoalEvidence({ entry, trace }: { entry: TreeEntry; trace?: GoalTrace }) {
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
      {open && trace?.paths.length && <Cases key={entry.companyId + entry.p.id + ':' + trace.revision} entry={entry} trace={trace} />}
    </details>
  )
}
