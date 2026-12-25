import type { Blueprint } from '../domain/contracts'

export function WorkflowResponsibilities({ blueprint }: { blueprint: Blueprint }) {
  const nodes = new Map(blueprint.nodes.map(n => [n.id, n]))
  const approvals = blueprint.nodes.filter(n => n.kind === 'approval')
  return <>
    {approvals.length > 0 && <section aria-label="Approval handoff" className="pf-approvals">
      <strong>{approvals.length === 1 ? '1 approval stays manual' : approvals.length + ' approvals stay manual'}</strong>
      <div>The standard Studio draft reviews the case without sending or waiting for approval. Check the intended routes below before connecting.</div>
      {approvals.map(n => {
        const routes = blueprint.edges.filter(e => e.from === n.id)
        return <details key={n.id}>
          <summary><strong>{n.lane}</strong> · {n.label}</summary>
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
