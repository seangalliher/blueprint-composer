import { ledgerTime } from '../domain/ledger-evidence'
import { settings } from '../domain/company-snapshot'
import { branchFromNote, type Variant } from '../domain/finance-variant'
import { downloadText } from '../ui/workbench'
import { setup } from '../domain/core-foundation'
import { ImplementationReview } from './ImplementationReview'
import { useState } from 'react'
import { processSetup, setupPlan } from '../domain/setup-plan'
import { currentStep, type CompanyView, type Design, type Requirement } from '../domain/company-design'

function ContinueFinance({note}: {note: NonNullable<Design['variantSource']>}) {
  const [file, preview] = useState<Variant>()
  const plan = note.reuse
  if (!plan) return <small>Open the original file to continue this revision history.</small>
  return <>
    {settings.map(([key,label]) => plan.exclusions[key] && (
      <p key={key}>{label} · Excluded · {plan.exclusions[key]}</p>
    ))}
    {note.generation >= 64 ? <p>Revision limit reached. Start again from a snapshot.</p> : <>
      <p>Reuse the decisions and history. The next company supplies its own values.</p>
      <button type="button" onClick={() => preview(branchFromNote(note))}>Preview next revision</button>
      {file && 'contract' in file && <>
        <p>{file.contract.profile} · v{file.lineage.length}</p>
        <ul>{settings.map(([key,label]) => <li key={key}>{label} · {
          file.exclusions[key] ?? (file.rules[key] === 'shared' ? 'Shared reference' : 'Local question')
        }</li>)}</ul>
        <details>
          <summary style={{paddingBlock:12}}>Inspect portable revision</summary>
          <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(file,null,2)}</pre>
        </details>
        <button type="button" onClick={() => downloadText('finance-rules-v'+file.lineage.length+'.json',
          JSON.stringify(file,null,2))}>Download next revision</button>
      </>}
    </>}
  </>
}

export function CorePlan({
  onComparison,
  onTrial,
  align,
  view,
  draft,
  dirty,
  configure,
  inspect,
  change,
}: {
  onComparison?:(result:import('../domain/company-design').StudioComparison)=>void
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
  const [focus,select] = useState('')
  const [step,choose] = useState('')
  const links = draft.requirements ?? []
  const process = view.current.processes.find(item=>item.id===focus)
  const stepId = process?.steps.some(item=>item.id===step) ? step : ''
  const subset = process && plan && processSetup(plan,process,links,stepId,view.linkedRequirements?.find(r=>r.process===process.id))
  const outdated = links.filter(link => !currentStep(view.current.processes, link))
  const usage = new Map<string, string[]>()
  const downstream = new Map<string, string[]>()
  for (const link of links) {
    if (subset && (link.process!==focus || (stepId && link.step!==stepId))) continue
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
          {draft.variantSource && (
            <details>
              <summary>Last Finance file · {draft.variantSource.kind} · v{draft.variantSource.generation}</summary>
              <p>Target setup · {draft.variantSource.profile ?? 'Legacy file without a setup checklist'}</p>
              {draft.variantSource.requiredTarget && <p>Required target · {draft.variantSource.requiredTarget.country} · Finance {draft.variantSource.requiredTarget.release}. Recheck before deployment. Manual observations were not saved.</p>}
              <p>Reported revision · <bdi>{draft.variantSource.token}</bdi></p>
              <ul>
                {draft.variantSource.fields.map(key => (
                  <li key={key}>{setup.find(([id]) => id === key)?.[1]}
                    {draft.variantSource?.reuse?.matched.includes(key)
                      ? (draft.variantSource.edited.includes(key) ? ' · Edited after matching' : ' · Matched on import')
                      : draft.variantSource?.edited.includes(key) ? ' · Edited after copying' : ' · Copied'}
                  </li>
                ))}
              </ul>
              <small>File history is unverified. Check local values and approvals separately.</small>
              <ContinueFinance key={JSON.stringify(draft.variantSource)} note={draft.variantSource} />
            </details>
          )}
          <p>
            {plan.blocked
              ? 'Confirm the legal entity, environment and any recorded evidence.'
              : 'Check the dependencies below in order. Matching entries are candidates for reuse.'}{' '}
            ERP setup is unverified. This checklist cannot deploy changes.
          </p>
          {plan.conflicts.map(message => <p key={message}>{message}</p>)}
          {draft.core?.ledgerImport && !plan.blocked && (
            <small>Owner-supplied ledger · {draft.core.ledgerImport.host} · Imported {draft.core.ledgerImport.importedAt} · {ledgerTime(draft.core.ledgerImport)} · Unverified</small>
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
          {!!view.current.processes.length && <section className="core-focus" aria-label="Setup scope">
            <label>Setup for
              <select value={process?.id ?? ''} onChange={e=>{select(e.target.value);choose('')}}>
                <option value="">Whole company</option>
                {view.current.processes.map(p=><option key={p.id} value={p.id}>{p.area} · {p.name} · v{p.revision}</option>)}
              </select>
            </label>
            {process && subset && <>
              <label>Process step
                <select value={stepId} onChange={e=>choose(e.target.value)}>
                  <option value="">All steps</option>
                  {process.steps.map((s,i)=><option key={s.id} value={s.id}>{i+1}. {s.label}</option>)}
                </select>
              </label>
              <p role="status"><strong>{subset.steps.length} of {plan.steps.length} settings</strong> · Includes prerequisites and suggested dependencies.
                {subset.first.length>0 && <> Start with {subset.first.map(s=>s.label).join(', ')}.</>}
              </p>
              {!!subset.pending && <p>Unconfirmed template settings · {subset.pending}. Review template links in the process below.</p>}
              {!!subset.unresolved.length && <p>Unmatched template steps in this process · {subset.unresolved.join(', ')}. Review the local step names and types.</p>}
              {!!subset.stale && <p>{subset.stale} outdated links excluded. Review changed step links below.</p>}
              {!!subset.unmapped.length && <details>
                <summary>Steps without explicit links · {subset.unmapped.length}</summary>
                <p>Check which steps need ERP settings with {process.owner || 'the process owner'}. Suggestions are unconfirmed. Use Link a core setting in the process below.</p>
                <ul>{subset.unmapped.map((label,i)=><li key={i}>{label}</li>)}</ul>
              </details>}
              {!subset.steps.length && <p>No setup mapped here. Check the whole company before ruling out dependencies.</p>}
              <button type="button" onClick={()=>{select('');choose('')}}>Show whole company</button>
            </>}
          </section>}
          <ol className="core-plan">
            {(subset?.steps ?? plan.steps).map((row) => (
              <li key={row.id}>
                <strong>{row.label}</strong> · {row.action}
                <small>
                  {row.shared ? 'Potentially shared' : 'Company'} · {row.status}
                  {row.waiting.length ? ' · Depends on ' + row.waiting.join(', ') : ''}
                </small>
                {subset && (subset.reasons.has(row.key)
                  ? subset.reasons.get(row.key)?.map((reason,i)=><small key={i}>{reason}</small>)
                  : <small>Prerequisite for {subset.steps.filter(s=>s.ancestors.has(row.key) && subset.reasons.has(s.key)).map(s=>s.label).join(', ')}</small>)}
                {downstream.has(row.key) && (
                  <details>
                    <summary>Indirect requirements · {downstream.get(row.key)?.length}</summary>
                    {downstream.get(row.key)?.map((description, i) => <p key={i}>{description}</p>)}
                  </details>
                )}
                {!subset && usage.has(row.id) && (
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
      {((process && subset) ? [process] : view.current.processes).map((p) => (
        <ImplementationReview
          selectedStep={subset ? stepId : undefined}
          requirements={view.linkedRequirements?.find(r=>r.process===p.id)}
          onComparison={onComparison}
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
