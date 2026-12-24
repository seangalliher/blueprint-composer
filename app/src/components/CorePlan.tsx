import { ImplementationReview } from './ImplementationReview'
import { setupPlan } from '../domain/setup-plan'
import type { CompanyView, Design } from '../domain/company-design'

export function CorePlan({
  view,
  draft,
  dirty,
  configure,
  inspect,
}: {
  view: CompanyView
  draft: Design
  dirty: boolean
  configure: (page: string) => void
  inspect: (id: string) => void
}) {
  const entity = view.current.company.entity
  const plan = setupPlan(entity, draft, view)
  return (
    <>
      <h3>Business Core · {draft.environment}</h3>
      {plan ? (
        <>
          <p>
            Dynamics 365 · {entity || 'Legal entity unassigned'} ·{' '}
            {draft.core?.mode ?? 'Implementation path unconfirmed'}
          </p>
          <p>
            {plan.blocked
              ? 'Confirm the legal entity, environment and any recorded evidence.'
              : 'Check the dependencies below in order. Matching entries are candidates for reuse.'}{' '}
            ERP setup is unverified. This checklist cannot deploy changes.
          </p>
          {plan.conflicts.map(message => <p key={message}>{message}</p>)}
          {draft.core?.observation && !plan.blocked && (
            <small>
              Manual source · {draft.core.observation.source} · {draft.core.observation.date}
            </small>
          )}
          <button type="button" onClick={() => configure('Core setup')}>
            Compare core settings
          </button>
          {!plan.blocked && !!view.sharedFinance?.length && (
            <details>
              <summary>Potentially shared finance settings · {view.sharedFinance.length}</summary>
              {dirty ? (
                <p>Save the draft to compare the new settings.</p>
              ) : (
                <>
                  <p>
                    These companies use the same names in local designs for this environment.
                    Check with their finance owners before changing shared setup. Names alone
                    cannot confirm that the ERP uses the same records.
                  </p>
                  <ul>{view.sharedFinance.map(({ name, revision, labels }) => (
                    <li key={name}>{name} · v{revision} · {labels.join(', ')}</li>
                  ))}</ul>
                </>
              )}
            </details>
          )}
          <ol className="core-plan">
            {plan.steps.map((row) => (
              <li key={row.id}>
                <strong>{row.label}</strong> · {row.action}
                <small>
                  {row.shared ? 'Potentially shared' : 'Company'} · {row.status}
                  {row.waiting.length ? ' · Depends on ' + row.waiting.join(', ') : ''}
                </small>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p>
          Model this company independently or select Dynamics 365 in Configuration. An ERP mapping is
          optional.
        </p>
      )}
      <button type="button" onClick={() => configure('Configuration')}>
        Edit foundation
      </button>
      <h3>Processes to review</h3>
      <p>
        These processes belong to the company. Check which records and policies each uses before
        implementing changes.
      </p>
      {!view.current.processes.length && <p>No processes assigned yet.</p>}
      {view.current.processes.map((p) => (
        <ImplementationReview
          key={p.id}
          snapshot={{
            company: view.current.company.id,
            fingerprint: view.fingerprint,
            version: view.history[0]?.version ?? 0,
          }}
          process={p}
          draft={draft}
          plan={plan}
          open={() => inspect(p.id)}
        />
      ))}
    </>
  )
}
