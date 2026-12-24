import { procedureCategory } from '../domain/procedure-category'
import { useState } from 'react'
import type { Blueprint } from '../domain/contracts'
import {
  addReviewAgent,
  advisoryInsertionBlocker,
  ADVISORY_PURPOSES,
  advisoryPurposeLabels,
  type AdvisoryPurpose,
} from '../domain/review-agents'

export function ReviewAgentSetup({
  blueprint,
  scope,
  save,
  busy,
  lock,
}: {
  blueprint: Blueprint
  scope: string
  save: (draft: Blueprint) => Promise<Blueprint>
  busy: boolean
  lock: (busy: boolean) => void
}) {
  const sources = new Map(blueprint.sources.map((s) => [s.id, s]))
  const eligible = blueprint.nodes.filter(
    (n) =>
      !advisoryInsertionBlocker(blueprint, n.id) &&
      procedureCategory(n, sources) !== 'Approval',
  )
  const [step, select] = useState('')
  const [purpose, choose] = useState<AdvisoryPurpose>('summarize-evidence')
  const [error, report] = useState('')
  const before = eligible.find((n) => n.id === step)
  const next = blueprint.edges.find((e) => e.from === step)?.to
  const after = blueprint.nodes.find((n) => n.id === next)
  async function add() {
    if (busy || !before || !after || error) return
    lock(true)
    try {
      const draft = addReviewAgent(blueprint, {
        afterNodeId: step,
        purpose,
      }).blueprint
      await save(draft)
    } catch {
      report(
        'Could not confirm the saved revision. Reopen the process and check its latest version before trying again.',
      )
    } finally {
      lock(false)
    }
  }
  return (
    <section className="pf-form" aria-label="Review agent setup">
      <strong>Add a review agent</strong>
      <p>
        Studio needs a review step. The agent can prepare a brief from the case
        details you supply. It cannot retrieve records, approve a decision or
        change data.
      </p>
      {eligible.length ? (
        <>
          <label>
            Review after
            <select
              aria-label="Review after"
              value={step}
              disabled={busy}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">Choose a step</option>
              {eligible.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Agent task
            <select
              disabled={busy}
              aria-label="Agent task"
              value={purpose}
              onChange={(e) => choose(e.target.value as AdvisoryPurpose)}
            >
              {ADVISORY_PURPOSES.map((p) => (
                <option key={p} value={p}>
                  {advisoryPurposeLabels[p]}
                </option>
              ))}
            </select>
          </label>
          <p>
            {before && after && (
              <>
                {before.label} →{' '}
                <strong>{advisoryPurposeLabels[purpose]}</strong> →{' '}
                {after.label}
              </>
            )}
          </p>
          <small>
            {scope}. Saving creates a local draft revision. Existing Studio
            workflows stay unchanged.
          </small>
          <button
            type="button"
            className="pf-primary"
            disabled={!before || !after || busy || !!error}
            onClick={() => void add()}
          >
            Save revision with agent
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <p>
          Open the blueprint editor and check for a read or rule step with one
          unconditional next step.
        </p>
      )}
    </section>
  )
}
