import { ApiResponseError } from '../ui/workbench'
import { InvoiceSwitchHistory } from './InvoiceSwitchHistory'
import { InvoiceTrials } from './InvoiceTrials'
import { useState } from 'react'
import { setup } from '../domain/core-foundation'
import { InvoiceSimulation } from './InvoiceSimulation'
import { checkPriceRule, currentStep, type CompanyView, type Design, type Requirement } from '../domain/company-design'
import { fitsProposal } from '../domain/requirement-template'
import { RequirementTemplate } from './RequirementTemplate'
import { WorkflowReadback, type CompanySnapshot } from './WorkflowReadback'
import type { setupPlan } from '../domain/setup-plan'

function Prerequisites({ row }: {
  row: NonNullable<ReturnType<typeof setupPlan>>['steps'][number]
}) {
  if (!row.firstChecks.length) return null
  return (
    <details>
      <summary>What to check first · {row.firstChecks.length}</summary>
      {row.firstChecks.map(({ chain, action, status, target, actual }) => (
        <p key={chain[0]}>
          <strong>{chain[0]}</strong> · {action} · {status}
          {target && <> · Planned {target}</>}
          {actual && status !== 'Conflicting sources' && <> · Reported {actual}</>}
          <small style={{ display: 'block' }}>{chain.join(' → ')}</small>
        </p>
      ))}
    </details>
  )
}

export function ImplementationReview({
  selectedStep,
  requirements,
  onComparison,
  onTrial,
  switchBlock,
  isolation,
  align,
  process,
  snapshot,
  plan,
  draft,
  open,
  change,
}: {
  selectedStep?:string
  requirements?:NonNullable<CompanyView['linkedRequirements']>[number]
  onComparison?:(result:import('../domain/company-design').StudioComparison)=>void
  onTrial?:(summary:import('../domain/invoice-trial').TrialSummary)=>void
  switchBlock?:string
  isolation?:CompanyView['isolation']
  align?:(process:string,percent:number)=>Promise<void>
  process: CompanyView['current']['processes'][number]
  snapshot?: CompanySnapshot
  plan: ReturnType<typeof setupPlan>
  draft: Design
  open: () => void
  change?: (links: Requirement[]) => void
}) {
  const [attempt,refreshHistory] = useState(0)
  const [notice,report] = useState('')
  const p = process
  const price = checkPriceRule(p,draft)
  const desired = price?.points===100 ? 1 : price?.points===200 ? 2 : undefined
  const all = draft.requirements ?? []
  const links = all.filter(link => currentStep([p], link))
  const available = (step: string, key: string, except?: Requirement) =>
    !all.some(r => r !== except && r.process === p.id && r.step === step && r.setting === key)
  const next = p.steps.find(s => (!selectedStep || selectedStep === s.id) &&
    setup.some(([key]) => available(s.id, key)))
  const suggested = selectedStep && next
    ? p.foundation.find(item => item.stepId === next.id)?.requires ?? []
    : []
  const choices = next && setup.filter(([key]) => available(next.id, key))
  const setting = (choices?.find(([key]) => suggested.includes(key)) ?? choices?.[0])?.[0]
  function replace(link: Requirement, patch: Partial<Requirement>) {
    change?.(all.map(r => r === link ? { ...r, ...patch } : r))
  }
  return (
    <details className="pf-step" style={{ overflowWrap: 'anywhere' }}>
      <summary>
        {p.area} · {p.name} · {p.owner}
        {draft.environment==='Dynamics 365' && p.start?.review && <small> · Review workflow scope</small>}
        {requirements && <small> · {requirements.file.rows.length} setup suggestions</small>}
      </summary>
      <p>
        Shared process v{p.sourceVersion} · Shared blueprint v{p.baseVersion} · Company blueprint v
        {p.revision}
      </p>
      {p.start && <p>{draft.environment==='Dynamics 365' ? p.start.message : 'Finance start proposed. Review before use with an independent company.'}</p>}
      {isolation && <details>
        <summary>Local checks at save · {isolation.changed} of {isolation.cases} routes changed</summary>
        <p>Composer compared the old and new invoice rules on synthetic lines and checked other companies using either shared invoice example.</p>
        {isolation.peers.length?<ul>{isolation.peers.map((peer,index)=>
          <li key={index}>{peer.label} · {peer.version?'Blueprint v'+peer.version+' · ':''}
            {peer.route?peer.percent+'% unchanged · $101.50 invoice on a $100 order → '+peer.route:
              'Saved records unchanged. Could not verify the local rule.'}</li>)}</ul>:
          <p>No other company used these shared invoice examples.</p>}
        <p>Local blueprint rules only. Other processes, integrations and live behavior were outside this check.</p>
      </details>}
      {price && <div>
        <strong>Invoice routing · {p.priceRule}% or $100 per line</strong>
        {snapshot && <InvoiceSwitchHistory key={JSON.stringify([snapshot.company,p.id,p.revision,attempt])} company={snapshot.company} process={p.id}/>}
        <p>{price.message} {price.blocked ? 'Resolve the linked requirement and save the design before creating a Studio draft.' :
          price.linked ? 'Linked to company setup.' : 'No tolerance requirement linked.'}</p>
        {price.points!==undefined && p.priceRule!==undefined && price.points!==p.priceRule*100 &&
          <InvoiceSimulation source={p.priceRule+'%'} draft={draft.core?.tolerance}/>}
        {price.blocked && price.currentInvoiceStep && desired && desired!==p.priceRule && !p.drift && !p.workflows.length && (
          switchBlock ? <p>{switchBlock}</p> : align ? <details>
            <summary>Review switch to {desired}%</summary>
            <p>The price rule changes from {p.priceRule}% to {desired}%. The $100 line limit stays the same.
              Composer keeps the owner, reviewer and requirements on the new revision.</p>
            <strong>Requirements carried forward</strong>
            <ul>{links.map(link=><li key={link.step+':'+link.setting}>{setup.find(([key])=>key===link.setting)?.[1]} · {link.reason}</li>)}</ul>
            <p>Saving creates a local draft for review and adds the shared {desired}% example if missing. Studio and Finance stay unchanged.</p>
            <button type="button" onClick={async()=>{
              report('')
              try {
                await align(p.id,desired)
                report('Saved the '+desired+'% rule locally. Review the updated steps.')
              } catch(error) {
                if(error instanceof ApiResponseError && error.code==='INVOICE_CHECK_FAILED'){
                  refreshHistory(n=>n+1)
                  report(error.message)
                  return
                }
                report('Could not confirm the switch. Reopen the design and check for edited steps, a template, a previous draft job or an existing adoption of the target rule.')
              }
            }}>Save {desired}% company revision</button>
          </details> : <p>Save the company design and review any changed dependencies before switching the workflow.</p>
        )}
        {price.blocked && !desired && <p>Only the 1% and 2% invoice examples have a reviewed workflow. Other rules need a separate design.</p>}
        {price.blocked && p.workflows.length>0 && <p>Review existing workflows separately. This blueprint is already linked.</p>}
        {price.linked && snapshot && align && <InvoiceTrials onTrial={onTrial} key={JSON.stringify([snapshot.company,p.id,snapshot.version,snapshot.fingerprint])} {...snapshot} process={p.id}/>}
        {notice && <p role="status">{notice}</p>}
      </div>}
      {p.drift && <strong>The shared design changed. Review the differences before rollout.</strong>}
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
                      <div key={s.id}>
                        <p>{s.label} · {s.action}</p>
                        <Prerequisites row={s} />
                      </div>
                    ))}
              </li>
            ))}
          </ol>
        </>
      ) : !links.length && <p>Review the steps manually to identify required controls.</p>}
      {change && (
        <>
          <h4>Company requirements · {links.length}</h4>
          <p>Link a step to the company setting it needs. Save with the company design in Review.</p>
          <RequirementTemplate linked={requirements} process={p} all={all} links={links} change={change}
            fits={requirements => !snapshot || fitsProposal({ ...draft, requirements }, snapshot)} />
          {links.map((link, index) => {
            const row = plan?.steps.find(s => s.id === 'foundation.' + link.setting)
            return (
              <fieldset key={index}>
                <legend>Requirement {index + 1} · Blueprint v{link.revision}</legend>
                {link.source && <p>Imported from {link.source.name} · v{link.source.version} · {link.source.label}</p>}
                <label>
                  Process step
                  <select value={link.step} onChange={e => {
                    const step = p.steps.find(s => s.id === e.target.value)!
                    replace(link, { step: step.id, label: step.label })
                  }}>
                    {p.steps.map((s, i) => (
                      <option key={s.id} value={s.id} disabled={!available(s.id, link.setting, link)}>
                        {i + 1}. {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Required setting
                  <select value={link.setting} onChange={e =>
                    replace(link, { setting: e.target.value as Requirement['setting'] })}>
                    {setup.map(([key, label]) => (
                      <option key={key} value={key} disabled={!available(link.step, key, link)}>{label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Why this step needs it
                  <textarea rows={2} maxLength={600} value={link.reason}
                    onChange={e => replace(link, { reason: e.target.value })} />
                </label>
                {row && <Prerequisites row={row} />}
                {row && <p>{row.action} · {row.status}{row.waiting.length ? ' · Depends on ' + row.waiting.join(', ') : ''}</p>}
                <button type="button" onClick={() => change(all.filter(r => r !== link))}>
                  Remove requirement
                </button>
              </fieldset>
            )
          })}
          {selectedStep && all.length < 200 && (
            <p>{next
              ? <>New link for <strong>{next.label}</strong> · {setup.find(([key]) => key === setting)?.[1]}. Review the setting and enter a reason.</>
              : 'No more settings available for this step. Check existing and outdated links.'}</p>
          )}
          {next && setting && all.length < 200 && (
            <button type="button" onClick={() => change([...all, {
              process: p.id, blueprint: p.blueprint, revision: p.revision,
              step: next.id, label: next.label, setting, reason: '',
            }])}>Link a core setting</button>
          )}
        </>
      )}
      <h4>Implementation status</h4>
      {plan ? (
        <p>Dynamics 365 · Dependent operations blocked pending ERP verification. Setup is manual.</p>
      ) : (
        <p>Independent design · Identify the system of record before connecting operations.</p>
      )}
      <p>
        Copilot Studio ·{' '}
        {p.workflows.length
          ? 'Saved links only. Check each workflow against its linked sandbox.'
          : 'No linked workflow.'}
      </p>
      {p.workflows.map((w, i) => (
        <div key={JSON.stringify([snapshot, w, i])}>
          <p>
            {w.name} · {w.stage} · Linked blueprint v{w.version} ·{' '}
            {w.current ? 'Matches design version' : 'Version differs'} · Service revision{' '}
            {w.serviceRevision ?? 'unknown'} · {w.verification}
            <br />
            Environment {w.environment ?? 'unknown'} · Workflow ID {w.workflowId ?? 'unknown'}
            {plan &&
              draft.core?.environmentId &&
              w.environment &&
              draft.core.environmentId.toLowerCase() !== w.environment &&
              ' · Different from the planned ERP environment. Confirm the connection.'}
          </p>
          {snapshot && <WorkflowReadback onComparison={onComparison} workflow={w} snapshot={snapshot} processId={p.id} />}
        </div>
      ))}
      <p>Copilot Cowork · Manual task handoff. Agent 365 · Governance review outside Composer.</p>
      <button type="button" onClick={open}>
        Open process
      </button>
    </details>
  )
}
