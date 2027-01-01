import { CompanySnapshot } from './CompanySnapshot'
import { fitsProposal } from '../domain/requirement-template'
import { companyLabel } from '../domain/companies'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import type { Setting } from '../domain/core-foundation'
import {
  design,
  updateDesign,
  issues,
  currentStep,
  targetRelation,
  packs,
  financePaths,
  type Design,
  type CompanyView,
} from '../domain/company-design'
import { requestJson } from '../ui/workbench'
import { ImplementationProgress } from './ImplementationProgress'
import { CorePlan } from './CorePlan'
import { FinanceDefinitions } from './FinanceTemplate'
import { ErpCheck } from './ErpCheck'
import { LedgerCheck } from './LedgerCheck'
import { DiscoveryHandoff } from './NewEntity'
import { SetupBaseline } from './SetupBaseline'
import { SetupChanges } from './SetupChanges'
import { CoreSetup } from './CoreSetup'
import { Modal } from '../ui/Controls'
function start(pack: Design['pack']): Design {
  const { policy, application, technology, foundation } = packs[pack]
  return {
    pack,
    policy,
    application,
    technology,
    foundation,
    owner: '',
    environment: pack === 'Core Finance' ? 'Dynamics 365' : 'Independent',
    ...(pack === 'Core Finance' ? {financeAreas:[...financePaths]} : {}),
    country: '',
    currency: '',
    calendar: '',
    ledger: '',
  }
}
export function CompanyDesign({
  refresh,
  compare,
  financeStart,
  progress = false,
  foundation = false,
  id,
  close,
  open,
}: {
  refresh:()=>void
  compare?: ()=>void
  financeStart?: import('./FinanceModel').FinanceFocus
  progress?: boolean
  foundation?: boolean
  id: string
  close: () => void
  open: (id: string) => void
}) {
  const [view, set] = useState<CompanyView>()
  const [draft, edit] = useState(start('Acquisition'))
  const [notice, say] = useState('')
  const [busy, lock] = useState(true)
  const [dirty, mark] = useState(false)
  const [agree, check] = useState(false)
  const [tab, setTab] = useState(financeStart==='review' ? 'Review' : typeof financeStart==='object' || financeStart==='core' ? 'Core setup' : financeStart==='progress' ? 'Progress' : financeStart === 'ledger' || financeStart === 'configuration' ? 'Configuration' : progress ? 'Progress' : foundation ? 'Business Core' : 'Capabilities')
  const [review, setReview] = useState<{company:string; key:Setting}|undefined>(typeof financeStart==='object'?{company:id,key:financeStart.key}:undefined)
  const selected = review?.company === id ? review.key : undefined
  const form = useRef<HTMLFieldSetElement>(null)
  function show(page:string) {
    setReview(undefined)
    setTab(page)
  }
  useLayoutEffect(() => {
    if (!selected && financeStart === 'ledger' && tab === 'Configuration') {
      form.current?.querySelector<HTMLInputElement>('[data-ledger]')?.focus()
    }
    if (!selected) return
    const target = form.current?.querySelector<HTMLElement>('[data-review-target]')
    if (!target) return
    for (let parent = target.parentElement; parent && parent !== form.current; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true
    }
    target.focus({ preventScroll:true })
    target.scrollIntoView({block:'center'})
  }, [tab, selected, financeStart, view])
  useEffect(() => {
    let live = true
    requestJson<CompanyView>('/api/company-design/' + id)
      .then((data) => {
        if (!live) return
        set(data)
        edit(data.history[0]?.draft ?? (financeStart === 'blank' ? {...start('Core Finance'),financeAreas:[]} : start(financeStart ? 'Core Finance' : 'Acquisition')))
        lock(false)
      })
      .catch(() => {
        if (live) {
          say('Refresh the portfolio and try again.')
          lock(false)
        }
      })
    return () => {
      live = false
    }
  }, [id, financeStart])
  const latest = view?.history[0]
  const pack = packs[draft.pack]
  const gaps = view ? issues(view.current, draft, view.duplicate, view.peers) : []
  const stale = view && draft.requirements?.some(link => !currentStep(view.current.processes, link))
  const oversized = view && !fitsProposal(draft, { company: id, fingerprint: view.fingerprint, version: latest?.version ?? 0 })
  const valid = design.safeParse(draft).success && !stale && !oversized
  function update(d: Partial<Design>) {
    if (d.country !== undefined && d.country !== draft.country && draft.core?.profile && !('core' in d)) {
      if (!confirm('Clear the private proposal before changing country? Saved revisions remain unchanged.')) return
      d = { ...d, core: { ...draft.core, profile: undefined } }
    }
    edit(updateDesign(draft, d))
    mark(true)
    check(false)
    say('')
  }
  function leave() {
    return (
      !busy && (!dirty || confirm('Discard unsaved company design changes?'))
    )
  }
  function field(k: Exclude<keyof Design, 'financeAreas' | 'core' | 'requirements' | 'variantSource'>, label: string, max = 600) {
    return (
      <label>
        {label}
        {max === 600 ? (
          <textarea
            rows={2}
            maxLength={max}
            value={draft[k]}
            onChange={(e) => update({ [k]: e.target.value })}
          />
        ) : (
          <input
            data-ledger={k==='ledger' ? '' : undefined}
            data-review-target={selected === k ? '' : undefined}
            value={draft[k]}
            maxLength={max}
            onChange={(e) =>
              update({
                [k]: max <= 3 ? e.target.value.toUpperCase() : e.target.value,
              })
            }
          />
        )}
      </label>
    )
  }
  async function align(process:string,percent:number) {
    if(!view || busy || dirty || !latest) throw Error('Save or refresh the current design.')
    lock(true)
    try {
      const saved = await requestJson<CompanyView>('/api/guide/company-invoice-rule',{
        method:'POST',body:JSON.stringify({company:id,version:latest.version,fingerprint:view.fingerprint,process,percent}),
      })
      set(saved)
      edit(saved.history[0].draft)
      check(false)
      say('Saved a new company design and invoice blueprint. Review both before deployment.')
      refresh()
    } finally {
      lock(false)
    }
  }
  async function save() {
    if (!view) return
    lock(true)
    try {
      const saved = await requestJson<CompanyView>('/api/company-design', {
        method: 'POST',
        body: JSON.stringify({
          company: id,
          previous: latest?.version ?? 0,
          fingerprint: view.fingerprint,
          draft,
          reviewed: agree,
        }),
      })
      set(saved)
      edit(saved.history[0].draft)
      mark(false)
      check(false)
      say('Saved locally. No services or company settings changed.')
    } catch {
      say('Cannot save. Check your entries and reopen to check for changes.')
    } finally {
      lock(false)
    }
  }
  return (
    <Modal
      title={
        'Company design' +
        (view ? ' · ' + companyLabel(view.current.company) : '')
      }
      className="company-design"
      titleId="company-plan"
      onClose={() => {
        if (leave()) close()
      }}
    >
      {view && (
        <fieldset ref={form} disabled={busy} className="pf-form">
          <div className="pf-between">
            <small>
              {latest
                ? 'v' +
                  latest.version +
                  ' · ' +
                  (latest.fingerprint !== view.fingerprint
                    ? 'Dependencies changed'
                    : latest.reviewed
                      ? 'Owner review recorded'
                      : 'Draft')
                : 'Local preview'}
              {dirty ? ' · Unsaved' : ''}
            </small>
            {compare && tab==='Progress' && <button type="button" onClick={()=>{ if(leave()) compare() }}>Compare companies</button>}
            <small>{gaps.length} open checks</small>
          </div>
          <div className="pf-tools company-pages">
            {[
              'Progress',
              'Capabilities',
              'Configuration',
              'Business Core',
              ...(draft.environment === 'Dynamics 365' ? ['Core setup'] : []),
              'Review',
            ].map((t) => (
              <button
                type="button"
                key={t}
                aria-pressed={tab === t}
                onClick={() => show(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === 'Progress' && <ImplementationProgress view={view} draft={draft} dirty={dirty} go={show}
            selectedSetting={selected} reviewSetting={key=>{
              setReview({company:id,key})
              setTab('Core setup')
            }}
            inspect={process=>{ if(leave()) open(process) }} />}
          {tab === 'Capabilities' && (
            <>
              <label>
                Starting point
                <select
                  value={draft.pack}
                  onChange={(e) => {
                    if (
                      !dirty ||
                      confirm(
                        'Replace the proposed policy, data, app and technology with pack defaults?',
                      )
                    ) {
                      const next = start(e.target.value as Design['pack'])
                      update({
                        pack: next.pack,
                        financeAreas: next.financeAreas,
                        ...(next.financeAreas ? {environment:next.environment} : {}),
                        policy: next.policy,
                        application: next.application,
                        technology: next.technology,
                        foundation: next.foundation,
                      })
                    }
                  }}
                >
                  {Object.keys(packs).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <h3>{pack.capability}</h3>
              {draft.financeAreas ? <fieldset>
                <legend>Business Process Catalog</legend>
                <p>Choose at least one path to plan. Add processes to each path as you design the company.</p>
                <div className="finance-paths">{financePaths.map(area=><label key={area}>
                  <input type="checkbox" checked={draft.financeAreas?.includes(area) ?? false}
                    onChange={e=>update({financeAreas:financePaths.filter(a=>a===area ? e.target.checked : draft.financeAreas?.includes(a))})}/>
                  {area}
                </label>)}</div>
                <button type="button" disabled={!draft.financeAreas.length} onClick={()=>show('Configuration')}>Configure Finance</button>
              </fieldset> : <p>Target capabilities · {pack.dependencies.join(' + ')}</p>}
              <b>Current operating model</b>
              {!view.current.processes.length && (
                <p>
                  Use a shared process in this company to map your first
                  capability.
                </p>
              )}
              {view.current.processes.map((p) => (
                <details key={p.id} className="pf-step">
                  <summary>
                    {p.area} · {p.name}
                  </summary>
                  <p>
                    {p.goal} · {p.metric}
                  </p>
                  <small>
                    {p.owner} · Reviewer {p.reviewer || 'missing'} · Design v
                    {p.revision}
                  </small>
                  {p.workflows.map((w, i) => (
                    <p key={i}>
                      {w.name} · {w.stage} · {w.verification} ·{' '}
                      {w.current ? 'current version' : 'older version'}
                    </p>
                  ))}
                  {!p.workflows.length && <p>No workflow linked</p>}
                  <p>
                    {view.observations[p.id] ?? 0} follow-up comparisons for
                    this version. A link alone does not establish performance.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (leave()) open(p.id)
                    }}
                  >
                    Open process
                  </button>
                </details>
              ))}
              <button
                type="button"
                className="pf-primary"
                onClick={() => show('Configuration')}
              >
                Design target company
              </button>
            </>
          )}
          {tab === 'Configuration' && (
            <>
              <label>
                Target system
                <select
                  value={draft.environment}
                  onChange={(e) => {
                    if (
                      draft.core &&
                      !confirm(
                        'Remove Dynamics setup from this draft when switching systems?',
                      )
                    )
                      return
                    update({
                      environment: e.target.value as Design['environment'],
                      core: undefined,
                    })
                  }}
                >
                  <option disabled={!!draft.financeAreas}>Independent</option>
                  <option>Dynamics 365</option>
                </select>
              </label>
              {draft.environment === 'Dynamics 365' && (
                <small>
                  Legal entity · {view.current.company.entity || 'Not linked'} ·
                  verify the target environment separately
                </small>
              )}
              {draft.environment === 'Dynamics 365' && <CompanySnapshot key={id} view={view} draft={draft} apply={update} />}
              {field('owner', 'Design owner', 160)}
              {field('country', 'Country code (2 letters)', 2)}
              {field('currency', 'Accounting currency (3 letters)', 3)}
              {field('calendar', 'Fiscal calendar', 160)}
              {field('ledger', 'Chart of accounts', 160)}
              {selected && <button type="button" onClick={()=>setTab('Core setup')}>Back to setting comparison</button>}
              {field('policy', 'Business policy')}
              {field('foundation', 'Data prerequisites')}
              {field('application', 'Application design')}
              {field('technology', 'Technology controls')}
              <button
                type="button"
                className="pf-primary"
                onClick={() => show('Review')}
              >
                Check dependencies
              </button>
            </>
          )}
          {tab === 'Business Core' && (
            <CorePlan
              onComparison={result=>set(current=>{
                if(current?.current.company.id!==id) return current
                const rest=(current.studioChecks??[]).filter(c=>c.process!==result.process ||
                  c.environment!==result.environment || c.workflow!==result.workflow)
                return {...current,studioChecks:[result,...rest]}
              })}
              onTrial={summary=>set(current=>{
                if(!current?.rehearsals || current.current.company.id!==id) return current
                const rest=current.rehearsals.trials.filter(t=>t.process!==summary.process)
                return {...current,rehearsals:{...current.rehearsals,trials:[summary,...rest]}}
              })}
              align={!dirty && latest?.fingerprint===view.fingerprint ? align : undefined}
              change={requirements => update({ requirements })}
              dirty={dirty}
              draft={draft}
              view={view}
              configure={show}
              inspect={(id) => {
                if (leave()) open(id)
              }}
            />
          )}
          {tab === 'Core setup' && draft.environment === 'Dynamics 365' && (
            <>
              {view.current.company.entity && (!draft.core || draft.core.entity === view.current.company.entity) && (
                <FinanceDefinitions linked={view.linkedFinance} draft={draft} entity={view.current.company.entity} apply={update} />
              )}
              {view.duplicate && (
                <section>
                  <h3>Other companies using {view.current.company.entity}</h3>
                  <p>Compared using the latest local designs. This does not verify ERP access.</p>
                  <ul>{view.peers?.map(peer => (
                    <li key={peer.name}>{peer.name} · {targetRelation(draft, peer)}</li>
                  ))}</ul>
                </section>
              )}
              <CoreSetup
                selected={selected}
                editTarget={()=>setTab('Configuration')}
                returnToUsage={()=>setTab('Progress')}
                baseline={latest?.draft.core}
                name={view.current.company.name}
                draft={draft}
                entity={view.current.company.entity}
                change={(core) => update({ core })}
              />
            </>
          )}
          {tab === 'Review' && (
            <>
              <h3>
                {draft.pack} · {draft.environment}
              </h3>
              {draft.environment === 'Dynamics 365' && (
                <p>
                  ERP setup unverified ·{' '}
                  {draft.core?.mode ?? 'No implementation path chosen'} ·{' '}
                  {draft.core?.environmentId || 'No environment specified'}
                </p>
              )}
              <SetupBaseline dirty={dirty} key={JSON.stringify([id,latest?.version,draft.core?.entity,draft.core?.environmentId])} view={view} draft={draft} go={show} />
              <SetupChanges view={view} draft={draft} dirty={dirty} go={show}/>
              {stale && <p>Review changed step links in Business Core before saving.</p>}
              {draft.requirements?.some(r => !r.reason.trim()) && (
                <p>Explain each linked setting in Business Core or remove the incomplete requirement.</p>
              )}
              {oversized && <p>This draft exceeds 512 KB. Shorten the reasons or remove requirements in Business Core.</p>}
              {!valid && !stale && !oversized && !draft.requirements?.some(r => !r.reason.trim()) && (
                <p>
                  Complete configuration first. Check the owner, two-letter
                  country, three-letter currency, calendar, accounts and design
                  fields.
                </p>
              )}
              <p>
                {[draft.country, draft.currency, draft.calendar, draft.ledger]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {gaps.map((gap, i) => (
                <p key={i}>{gap}</p>
              ))}
              {draft.core && !dirty && valid && latest && (
                <LedgerCheck key={id+':'+latest.version+':'+view.fingerprint} view={view} lock={lock} />
              )}
              {draft.core && !dirty && valid && latest && (
                <ErpCheck key={'erp:'+id+':'+latest.version+':'+view.fingerprint} view={view} />
              )}
              {draft.core?.profile && <DiscoveryHandoff view={view} dirty={dirty || !valid} />}
              <b>Rollback considerations</b>
              <p>{pack.rollback}</p>
              <p>
                Local design only. Codes and settings need validation in the
                target system. This does not provision an environment or
                configure a legal entity.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={agree}
                  disabled={!!gaps.length || !valid}
                  onChange={(e) => check(e.target.checked)}
                />{' '}
                I reviewed the design and dependencies as{' '}
                {draft.owner || 'the owner'}.
              </label>
              <button
                type="button"
                className="pf-primary"
                disabled={!valid}
                onClick={save}
              >
                {agree ? 'Record owner review' : 'Save local draft'}
              </button>
              {view.history.length > 1 && (
                <details>
                  <summary>Previous versions</summary>
                  {view.history.slice(1).map((r) => (
                    <p key={r.version}>
                      v{r.version} · {r.draft.pack}{' '}
                      <button
                        type="button"
                        onClick={() => {
                          if (leave()) {
                            update({
                              ...r.draft,
                              requirements: r.draft.requirements,
                              variantSource: r.draft.variantSource,
                              core: r.draft.core
                                ? { ...r.draft.core, observation: undefined, ledgerImport: undefined, profile: undefined }
                                : undefined,
                            })
                            show('Configuration')
                          }
                        }}
                      >
                        Copy to draft
                      </button>
                    </p>
                  ))}
                </details>
              )}
            </>
          )}
        </fieldset>
      )}
      <p role="status">{notice}</p>
    </Modal>
  )
}
