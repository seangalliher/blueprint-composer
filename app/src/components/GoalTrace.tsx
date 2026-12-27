import type { GoalTrace as Trace } from '../domain/goal-trace'

function focusResult(id: string) {
  const target = document.getElementById('company-result-' + id)
  if (!target) return
  let group = target.closest('details')
  while(group) {
    group.open = true
    group = group.parentElement?.closest('details') ?? null
  }
  target.focus()
  target.scrollIntoView({ block: 'center' })
}

export function GoalTrace({ trace, children }: { trace?: Trace; children?: React.ReactNode }) {
  if (!trace) return null
  return (
    <div className="goal-trace">
      {trace.outdated && <small>Some company goals need a new link to this revision.</small>}
      {trace.paths.length > 0 && (
        <details>
          <summary>Company targets · {trace.paths.length}</summary>
          <small>{trace.strategy} · Revision {trace.revision}</small>
          {trace.paths.map(({ objective, result, capabilities }) => (
            <button key={result.id} onClick={() => focusResult(result.id)}>
              <strong>{objective.name} · {objective.owner}</strong>
              <span>{result.metric} · {result.baseline} → {result.target} · {result.period}</span>
              <small>Through {capabilities.map(c => c.name).join(', ')}</small>
            </button>
          ))}
          {children}
        </details>
      )}
    </div>
  )
}
