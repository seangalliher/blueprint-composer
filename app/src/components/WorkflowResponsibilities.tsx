import { approvalCondition } from '../domain/procedure-approvals'
import { procedureCategory } from '../domain/procedure-category'
import { splitTableRow } from '../domain/table-text'
import type { Blueprint } from '../domain/contracts'

export function WorkflowResponsibilities({ blueprint }: { blueprint: Blueprint }) {
  const nodes = new Map(blueprint.nodes.map(n => [n.id, n]))
  const sources = new Map(blueprint.sources.map(s=>[s.id,s]))
  function excerpt(n: Blueprint['nodes'][number], kind: 'Approval' | 'Rule') {
    if (procedureCategory(n, sources) !== kind) return
    const evidence = n.evidenceIds.map(id => sources.get(id)?.text).find(text => text?.startsWith('| '))
    const cells = evidence ? splitTableRow(evidence, true) : undefined
    return cells?.length === 5 && cells[1] === kind ? cells[4] : undefined
  }
  const approvals = blueprint.nodes.filter(n => n.kind === 'approval' || procedureCategory(n, sources) === 'Approval')
  const outside = blueprint.nodes.filter(n =>
    n.kind === 'read' || n.kind === 'action' || (n.kind === 'rule' && procedureCategory(n, sources) !== 'Approval'))
  return <>
    {outside.length > 0 && <div className="pf-approvals">
      <strong>People supply the case details. The standard draft does not read or update business records.</strong>
      <details>
        <summary>Work outside the draft · {outside.length} {outside.length === 1 ? 'step' : 'steps'}</summary>
        {outside.map(n => {
          const quote = excerpt(n, 'Rule')
          return <div key={n.id}>
            <strong>{n.lane} · {n.label}</strong><br/>
            {n.kind === 'read' ? 'Supply this evidence with the case.'
              : n.kind === 'action' ? 'Complete this action separately.'
              : procedureCategory(n, sources) === 'Rule' ? 'Check this rule separately. The standard draft does not enforce it.'
              : 'Check this step separately.'}
            {quote && quote !== n.label && <div>Source excerpt · {quote}</div>}
          </div>
        })}
      </details>
    </div>}
    {approvals.length > 0 && <section aria-label="Approval handoff" className="pf-approvals">
      <strong>{approvals.length === 1 ? '1 approval stays manual' : approvals.length + ' approvals stay manual'}</strong>
      <div>The standard Studio draft reviews the case without sending or waiting for approval. Check the intended routes below before connecting.</div>
      {approvals.map(n => {
        const routes = blueprint.edges.filter(e => e.from === n.id)
        const quote = excerpt(n, 'Approval')
        const conditional=approvalCondition(n.label,quote??'') && n.id!=='document-approval'
        return <details key={n.id}>
          <summary><strong>{n.lane}</strong> · {n.label}{conditional?' · Check condition':''}</summary>
          {conditional && <div>Check which cases need approval. The standard draft does not evaluate this approval condition.</div>}
          {quote && quote!==n.label && <div>Source excerpt · {quote}</div>}
          {routes.length === 0 && <div>No next step defined.</div>}
          {routes.map(e => <div key={e.id}>
            {e.label?.trim() || 'Unlabeled route'} → {nodes.get(e.to)?.label || 'Missing destination'}
          </div>)}
        </details>
      })}
    </section>}
    {blueprint.nodes.filter(n => n.kind === 'agent' || n.kind === 'decision').map(n =>
      <span key={n.id}><strong>{n.lane}</strong> · {n.label}</span>)}
  </>
}
