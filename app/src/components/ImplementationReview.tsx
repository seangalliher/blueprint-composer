import type { CompanyView, Design } from '../domain/company-design'
import type { setupPlan } from '../domain/setup-plan'

export function ImplementationReview({
  process,
  plan,
  draft,
  open,
}: {
  process: CompanyView['current']['processes'][number]
  plan: ReturnType<typeof setupPlan>
  draft: Design
  open: () => void
}) {
  const p = process
  return (
    <details className="pf-step" style={{ overflowWrap: 'anywhere' }}>
      <summary>
        {p.area} · {p.name} · {p.owner}
      </summary>
      <p>
        Shared process v{p.sourceVersion} · Shared blueprint v{p.baseVersion} · Company blueprint v
        {p.revision}
      </p>
      {p.drift && (
        <strong>The shared design changed. Review the differences before rollout.</strong>
      )}
      {p.credits.map((credit, i) => (
        <p key={i}>
          {credit.title} · {credit.author} · {credit.version}
        </p>
      ))}
      <p>Local changes · {p.changes}</p>
      {p.foundation.length ? (
        <>
          <h4>Suggested invoice dependencies</h4>
          <p>
            Confirm these responsibilities with {p.owner}. Reviewer · {p.reviewer || 'Unassigned'}
          </p>
          <ol>
            {p.foundation.map(({ step, requires, purpose }, i) => (
              <li key={i}>
                <b>{step}</b> · {purpose}
                {plan &&
                  plan.steps
                    .filter((s) => requires.some((k) => s.id === 'foundation.' + k))
                    .map((s) => (
                      <p key={s.id}>
                        {s.label} · {s.action}
                      </p>
                    ))}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p>Review the steps manually to identify required controls.</p>
      )}
      <h4>Implementation status</h4>
      {plan ? (
        <p>
          Dynamics 365 · Dependent operations blocked pending ERP verification. Setup is manual.
        </p>
      ) : (
        <p>Independent design · Identify the system of record before connecting operations.</p>
      )}
      <p>
        Copilot Studio ·{' '}
        {p.workflows.length
          ? 'Saved links only. Check the deployed revision in Studio.'
          : 'No linked workflow.'}
      </p>
      {p.workflows.map((w, i) => (
        <p key={i}>
          {w.name} · {w.stage} · Linked blueprint v{w.version} ·{' '}
          {w.current ? 'Matches design version' : 'Version differs'} · Service revision{' '}
          {w.serviceRevision ?? 'unknown'} · {w.verification}
          <br />
          Environment {w.environment ?? 'unknown'}
          {plan &&
            draft.core?.environmentId &&
            w.environment &&
            draft.core.environmentId.toLowerCase() !== w.environment &&
            ' · Different from the planned ERP environment. Confirm the connection.'}
        </p>
      ))}
      <p>Copilot Cowork · Manual task handoff. Agent 365 · Governance review outside Composer.</p>
      <button type="button" onClick={open}>
        Open process
      </button>
    </details>
  )
}
