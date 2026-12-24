import type { Blueprint } from '../domain/contracts'
import { controlChanges } from '../domain/control-changes'

export function ControlChanges({ saved, draft, open }: {
  saved: Blueprint
  draft: Blueprint
  open: (id: string) => void
}) {
  const rows = controlChanges(saved, draft)
  if (!rows.length) return null
  return (
    <details className="studio-control-changes">
      <summary>
        Review changes to {rows.length} {rows.length === 1 ? 'control' : 'controls'}
        {rows.some(r => r.warning) && ' · Needs attention'}
      </summary>
      {rows.map(row => (
        <section key={row.id}>
          <strong>{row.label}</strong>
          {row.warning && <p>{row.warning}</p>}
          {row.changes.map(({ field, saved: value, proposed }, i) => (
            <div key={i}>
              <b>{field}</b>
              <span>v{saved.version} · {value}</span>
              <span>Draft · {proposed}</span>
            </div>
          ))}
          {row.present && (
            <button type="button" onClick={() => open(row.id)}>Edit {row.label}</button>
          )}
        </section>
      ))}
      <small>Local design only. Check approvals and permissions separately before deployment.</small>
    </details>
  )
}
