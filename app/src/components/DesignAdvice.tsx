import { useState } from 'react'
import { acceptAdvice, adviseStep, modelCost } from '../domain/design-advice'
import type { Decision, planRows } from '../domain/choices'

export function DesignAdvice({
  row,
  draft,
  apply,
  busy,
}: {
  row: ReturnType<typeof planRows>[number]
  draft: Decision
  apply: (d: Decision) => void
  busy: boolean
}) {
  const [assignment, assign] = useState(false)
  const [rationale, explain] = useState(false)
  const [cases, count] = useState('')
  const [price, rate] = useState('')
  const advice = adviseStep(row, draft)
  if (!advice) return <p>Supply source evidence before requesting a suggestion.</p>
  const cost = modelCost(advice.method, cases, price)
  const difference = advice.method !== draft.method || advice.reference !== draft.reference
  const compatible = assignment || draft.method === advice.method
  const next = acceptAdvice(row, draft, assignment, rationale)
  return (
    <details>
      <summary>Design assistant · Preview suggestion</summary>
      <fieldset className="pf-form" disabled={busy}>
        <legend>Local preview · No model calls</legend>
        <bdi>{row.node.label}</bdi>
        <p>
          {advice.control
            ? 'Human authorization required.'
            : 'Existing controls and approvals stay in place.'}{' '}
          {advice.connector}. {advice.mapping}
        </p>
        {row.evidence.map((s) => (
          <blockquote key={s.id}>
            <bdi>{s.title}</bdi>
            <br />
            <bdi>
              {s.text.slice(0, 450)}
              {s.text.length > 450 ? '…' : ''}
            </bdi>
          </blockquote>
        ))}
        {advice.recipe && (
          <a href={advice.recipe} target="_blank" rel="noreferrer">
            Suggested recipe · Three-way match ↗
          </a>
        )}
        <p>{advice.cost}</p>
        {modelCost(advice.method, '1', '1') !== undefined && (
          <>
            <label>
              Monthly cases
              <input type="number" min="1" value={cases} onChange={(e) => count(e.target.value)} />
            </label>
            <label>
              Estimated model cost per case (USD)
              <input type="number" min="0" step="any" value={price} onChange={(e) => rate(e.target.value)} />
            </label>
            <small>
              {cost === undefined
                ? 'Enter your assumptions to estimate monthly model spend.'
                : cost.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) +
                  ' per month for this step.'}{' '}
              Excludes labor, licenses and connector fees.
            </small>
          </>
        )}
        {difference && (
          <label>
            <input
              type="checkbox"
              checked={assignment}
              onChange={(e) => {
                assign(e.target.checked)
                explain(false)
              }}
            />
            Assignment · {draft.method} → {advice.method}
            <br />
            Reference · <bdi>{draft.reference || 'None'}</bdi> → <bdi>{advice.reference || 'None'}</bdi>
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={rationale}
            disabled={!compatible || draft.reason === advice.reason}
            onChange={(e) => explain(e.target.checked)}
          />
          Review conditions · <bdi>{draft.reason || 'None'}</bdi> → {advice.reason}
        </label>
        <small>
          {!compatible ? 'Select the assignment to include its conditions. ' : ''}Review any retained
          conditions and references. Applying clears the review check. Undo is available until the next edit
          or save.
        </small>
        <button type="button" disabled={next === draft} onClick={() => apply(next)}>
          Apply to form
        </button>
      </fieldset>
    </details>
  )
}
