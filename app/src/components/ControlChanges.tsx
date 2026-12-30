import type { Blueprint } from '../domain/contracts'
import { draftApprovalChecks } from '../domain/approval-regression'
import { controlChanges } from '../domain/control-changes'

export function ControlChanges({ saved, draft, open }: {
  saved: Blueprint
  draft: Blueprint
  open: (id: string) => void
}) {
  const rows = controlChanges(saved, draft)
  const paths = draftApprovalChecks(saved,draft)
  if (!rows.length && !paths) return null
  const attention = rows.some(r=>r.warning) || paths?.blocked || paths?.findings.some(c=>c.issues.length)
  return (
    <details className="studio-control-changes">
      <summary>
        {rows.length ? <>Review changes to {rows.length} {rows.length === 1 ? 'control' : 'controls'}</> : 'Review approval paths'}
        {attention ? ' · Needs attention' : paths?.findings.length ? ' · Check paths' : ''}
      </summary>
      {paths && <section>
        <strong>Approval paths · v{saved.version} to draft</strong>
        {paths.blocked ? <p>{paths.blocked}</p> : <>
          <small> Routes or roles changed. Checked {paths.count} saved {paths.count===1?'approval':'approvals'} offline.
            {paths.findings.length===0 && ' No approval gaps found in these checks.'}</small>
          {paths.findings.map(check=><article key={check.id}>
            <b>{check.label}</b>
            <ul>{[...check.issues,...check.review].map((message,i)=><li key={i}>{message}</li>)}</ul>
            {!rows.some(r=>r.id===check.id) && draft.nodes.some(n=>n.id===check.id) &&
              <button type="button" onClick={()=>open(check.id)}>Inspect {check.label}</button>}
          </article>)}
        </>}
      </section>}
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
      <small>Roles describe responsibilities. Confirm who can actually perform and approve the work before deployment.</small>
    </details>
  )
}
