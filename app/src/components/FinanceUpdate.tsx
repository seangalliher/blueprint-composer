import { useState } from 'react'
import type { CompanyView, Design } from '../domain/company-design'
import { FinanceTarget } from './FinanceTarget'
import { matchesTarget, type TargetRequirement } from '../domain/finance-contract'
import { requirementOf } from '../domain/finance-variant'
import { dependencies, missingSetup } from '../domain/finance-contract'
import { reviewUpdate, type UpdateChoices, type Variant } from '../domain/finance-variant'
import { financeImpact } from '../domain/setup-plan'
import { FinanceImpact } from './FinanceImpact'

export function FinanceUpdate({draft,view,file,apply}: {
  draft: Design
  view: CompanyView
  file: Variant
  apply: (change: Pick<Design,'variantSource'>) => void
}) {
  const [choices,choose] = useState<UpdateChoices>({})
  const [observed,observe] = useState<Partial<TargetRequirement>>({})
  const note = draft.variantSource
  const review = note && reviewUpdate(note,file,draft,choices)
  if (!review || !note?.profile || !('contract' in file) || 'kept' in file)
    return <p role="alert">Choose a newer portable rules file that continues the full history of this company’s linked revision.</p>
  const required = requirementOf(file) ?? note.requiredTarget
  const compatible = matchesTarget(required,draft.country,observed)
  const {company,processes} = view.current
  const changed = review.rows.filter(row => row.required)
  const expanded = review.profile !== note.profile
  const affected = expanded ? dependencies(review.profile).map(row => row.key) : changed.map(row => row.key)
  const impact = financeImpact(affected,company.entity,draft,processes,view)
  const gaps = missingSetup(review.profile,draft,company.entity)
  const pending = changed.filter(row => !row.resolved)
  return <section aria-label="Parent rule comparison">
    <h3>{company.name} · v{note.generation} → v{file.lineage.length}</h3>
    <p>Check the file source. Its history is unverified. This review updates only the rules in this draft.
      All company values stay in place.</p>
    <p>Current setup · {note.profile}. Incoming · {file.contract.profile}.
      {' '}Required after review · {review.profile}.</p>
    {file.contract.profile !== review.profile && <p>Invoice review stays required for this company.</p>}
    {note.requiredTarget && <p>Previous target · {note.requiredTarget.country} · Finance {note.requiredTarget.release}.
      {!requirementOf(file) && ' The incoming file has no declaration. Keep the previous requirements.'}</p>}
    <FinanceTarget required={required} country={draft.country} observed={observed} change={observe} />
    {!note.reuse?.parent && <p>The earlier file rules are unknown. Review all four decisions.</p>}
    {!changed.length && <p>All four parent rules are unchanged. Keep the company’s decisions.</p>}
    {changed.map(row => <div key={row.key}>
      <h4>{row.label}{row.overlap && ' · Local changes'}</h4>
      <p>Earlier rule · {row.before ?? 'Unknown'}. Local · {row.local}. Incoming · {row.proposed}.</p>
      <p>Current value · <bdi>{draft[row.key] || 'Empty'}</bdi>{row.edited && ' · Edited locally'}</p>
      {row.proposed === 'Owner decision' && <p>The owner must resolve this question. Keep the local decision or cancel.</p>}
      <label>{row.label} update
        <select value={choices[row.key] ?? ''} onChange={e => choose({...choices,[row.key]:e.target.value})}>
          <option value="">Choose a decision</option>
          <option value="local">Keep local · {row.local}</option>
          {row.proposed !== 'Owner decision' && <option value="incoming">Use incoming · {row.proposed}</option>}
        </select>
      </label>
    </div>)}
    {affected.length > 0 && <FinanceImpact report={impact} />}
    {gaps.length > 0 && <p>Complete before owner review · {gaps.join(', ')}</p>}
    <p role="status">{impact.stale.length ? 'Resolve outdated links in Business Core before applying.' :
      pending.length ? 'Choose how to handle ' + pending.map(row=>row.label).join(', ') :
      review.missing.length ? 'Check current values in Configuration · ' + review.missing.join(', ') :
      !review.result ? 'Keep at least one linked setting.' : !compatible ? 'Check the target before applying.' : 'Ready to update the draft.'}</p>
    <button type="button" disabled={!compatible || !review.result || !!impact.stale.length}
      onClick={() => { if (compatible && review.result && !impact.stale.length) apply({variantSource:review.result}) }}>
      Apply reviewed rules to draft
    </button>
  </section>
}
