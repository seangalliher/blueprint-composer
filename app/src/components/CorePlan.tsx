import { setup } from '../domain/core-foundation'
import { ImplementationReview } from './ImplementationReview'
import { setupPlan } from '../domain/setup-plan'
import { currentStep, type CompanyView, type Design, type Requirement } from '../domain/company-design'

export function CorePlan({
  onTrial,
  align,
  view,
  draft,
  dirty,
  configure,
  inspect,
  change,
}: {
  onTrial?:(summary:import('../domain/invoice-trial').TrialSummary)=>void
  align?:(process:string,percent:number)=>Promise<void>
  view: CompanyView
  draft: Design
  dirty: boolean
  configure: (page: string) => void
  inspect: (id: string) => void
  change: (links: Requirement[]) => void
}) {
  const entity = view.current.company.entity
  const plan = setupPlan(entity, draft, view)
  const links = draft.requirements ?? []
  const outdated = links.filter(link => !currentStep(view.current.processes, link))
  const usage = new Map<string, string[]>()
  const downstream = new Map<string, string[]>()
  for (const link of links) {
    const process = view.current.processes.find(p => currentStep([p], link))
    if (!process) continue
    const id = 'foundation.' + link.setting
    const description = process.name + ' · ' + link.label + ' · ' + link.reason
    usage.set(id, [...(usage.get(id) ?? []), description])
    const required = plan?.steps.find(row => row.id === id)
    if (required) for (const [key, path] of required.ancestors) {
      const affected = downstream.get(key) ?? []
      affected.push(description + ' · ' + path.join(' → '))
      downstream.set(key, affected)
    }
  }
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
          {draft.core?.ledgerImport && !plan.blocked && (
            <small>Owner-supplied ledger · {draft.core.ledgerImport.host} · Imported {draft.core.ledgerImport.importedAt} · Unverified</small>
          )}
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
                {downstream.has(row.key) && (
                  <details>
                    <summary>Indirect requirements · {downstream.get(row.key)?.length}</summary>
                    {downstream.get(row.key)?.map((description, i) => <p key={i}>{description}</p>)}
                  </details>
                )}
                {usage.has(row.id) && (
                  <details>
                    <summary>Linked steps · {usage.get(row.id)?.length}</summary>
                    {usage.get(row.id)?.map((description, i) => <p key={i}>{description}</p>)}
                  </details>
                )}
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
      {!!outdated.length && (
        <section>
          <h4>Changed step links</h4>
          <p>The process or blueprint changed. Remove these old links and map the current steps before saving.</p>
          {outdated.map((link, i) => (
            <p key={i}>
              {view.current.processes.find(p => p.id === link.process)?.name ?? 'Previous process'} · v{link.revision} · {link.label} · {setup.find(([key]) => key === link.setting)?.[1]} · {link.reason}{' '}
              <button type="button" onClick={() => change(links.filter(item => item !== link))}>
                Remove old link
              </button>
            </p>
          ))}
        </section>
      )}
      <p>
        These processes belong to the company. Check which records and policies each uses before
        implementing changes.
      </p>
      {!view.current.processes.length && <p>No processes assigned yet.</p>}
      {view.current.processes.map((p) => (
        <ImplementationReview
          onTrial={onTrial}
          align={align}
          switchBlock={view.priceSwitchBlocks?.[p.id]}
          isolation={align && view.isolation?.process===p.id?view.isolation:undefined}
          key={p.id}
          snapshot={{
            company: view.current.company.id,
            fingerprint: view.fingerprint,
            version: view.history[0]?.version ?? 0,
          }}
          process={p}
          change={change}
          draft={draft}
          plan={plan}
          open={() => inspect(p.id)}
        />
      ))}
    </>
  )
}
