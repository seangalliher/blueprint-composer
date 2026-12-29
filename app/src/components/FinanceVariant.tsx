import { useState } from 'react'
import { FinanceTarget } from './FinanceTarget'
import { matchesTarget, targetRequirement, type TargetRequirement } from '../domain/finance-contract'
import { dependencies, profile, missingSetup, type Profile } from '../domain/finance-contract'
import { financeImpact } from '../domain/setup-plan'
import { FinanceImpact } from './FinanceImpact'
import type { CompanyView, Design } from '../domain/company-design'
import { settings } from '../domain/company-snapshot'
import {
  requirementOf, forkVariant, sourceNote, reasons, type Exclusions,
  initialRules,
  variantPatch,
  type Values,
  type Rule,
  type Variant,
} from '../domain/finance-variant'
import { referencePreview, type ReferenceMatches } from '../domain/finance-template'
import { downloadText, requestJson } from '../ui/workbench'

function ReferenceReview({ body }: { body: string }) {
  const [busy, lock] = useState(false)
  const [result, show] = useState<ReferenceMatches>()
  const [failed, warn] = useState(false)
  async function compare() {
    lock(true)
    show(undefined)
    warn(false)
    try {
      show(await requestJson<ReferenceMatches>('/api/company-design/reference-preview', { method: 'POST', body }))
    } catch {
      warn(true)
    } finally {
      lock(false)
    }
  }
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void compare()}>
        Compare with saved companies
      </button>
      <div role="status">
        {busy && <p>Checking local designs…</p>}
        {failed && <p>Comparison unavailable. Reopen the company and check the target before relying on shared names.</p>}
        {result && (
          <>
            <p>Other saved designs in this environment · {result.checked} fully compared.
              {' '}Incomplete or uncertain company mappings · {result.unresolved}.</p>
            {result.matches.length ? (
              <ul>
                {result.matches.map((item, i) => (
                  <li key={i}>
                    <strong>{item.name} · v{item.revision}</strong>
                    {item.before.length > 0 && <div>Matches current draft · {item.before.join(', ')}</div>}
                    {item.after.length > 0 && <div>Matches proposed names · {item.after.join(', ')}</div>}
                  </li>
                ))}
              </ul>
            ) : <p>No matching names found in the available settings.</p>}
            <small>Names alone cannot confirm shared records in Finance. Compare again after editing other companies.</small>
          </>
        )}
      </div>
    </>
  )
}

export function FinanceVariant({
  view,
  draft,
  apply,
  parent,
  retained,
}: {
  view: CompanyView
  draft: Design
  apply: (values: Values & Pick<Design, 'variantSource'>) => void
  parent?: Variant
  retained: Values
}) {
  const [rules, setRules] = useState(parent?.rules ?? initialRules)
  const imported = parent && 'contract' in parent ? parent : undefined
  const [scope, select] = useState<Profile>(imported?.contract.profile ?? 'Company ledger')
  const [why, explain] = useState<Exclusions>(imported?.exclusions ?? {})
  const [prepared, prepare] = useState<Variant>()
  const required = requirementOf(parent)
  const [observed, observe] = useState<Partial<TargetRequirement>>({})
  const [constraint, setConstraint] = useState(required ?? {country:'',release:''})
  const declared = targetRequirement.safeParse(constraint).data
  const invalid = !declared && !!(required || constraint.country || constraint.release)
  const incomplete = settings.some(([key]) => rules[key] === 'exclude' && !why[key])
  const [bindings, bind] = useState<Values>({})
  const [notice, say] = useState('')
  const { company, processes } = view.current
  const { missing, preview: proposed, patch: resolved } = variantPatch(rules, retained, bindings)
  const country = rules.country==='exclude' ? draft.country : proposed.country
  const compatible = matchesTarget(required,country,observed)
  const patch = incomplete ? undefined : resolved
  const gaps = missingSetup(imported?.contract.profile ?? 'Company ledger', {...draft,...proposed}, company.entity)
  const changes = settings.filter(([k]) => patch?.[k] !== undefined && draft[k] !== patch[k])
  const note = parent && patch ? sourceNote(parent,rules,why,patch,draft) : undefined
  const linkOnly = !changes.length && !!note && note.token !== draft.variantSource?.token
  const impact = changes.length
    ? financeImpact(changes.map(([key]) => key), company.entity, { ...draft, ...patch }, processes, view)
    : undefined
  const stale = !!impact?.stale.length
  const references = changes.filter(([key]) => key === 'ledger' || key === 'calendar')
  const preview = draft.environment === 'Dynamics 365' && draft.core?.entity === company.entity
    ? referencePreview.safeParse({
        company: company.id,
        version: company.version,
        entity: company.entity,
        environmentId: draft.core?.environmentId,
        ...Object.fromEntries(references.map(([key]) => [key, { before: draft[key], after: patch?.[key] }])),
      }).data
    : undefined
  const body = preview && JSON.stringify(preview)
  const generation = (parent?.lineage.length ?? 0) + 1
  function save(portable: boolean) {
    const file = portable ? prepared : forkVariant(parent, rules, retained, false, scope, why, declared)
    if (!file) return say('Check your choices and the revision limit.')
    downloadText(
      (portable ? 'finance-rules' : 'private-finance-variant') + '-v' + generation + '.json',
      JSON.stringify(file, null, 2),
    )
    say('Downloaded a new branch. Open that file to continue its history.')
  }
  return (
    <>
      <h3>Finance setup for {company.name}</h3>
      <p>
        Target · {company.entity || 'Legal entity not linked'} ·{' '}
        {draft.core?.environmentId || 'Environment not linked'}. Only this unsaved draft can change.
      </p>
      {parent && (
        <p>
          {!('kept' in parent) ? 'Portable rules' : 'Private variant'} · v
          {generation - 1} · {parent.lineage.map((x) => x.slice(0, 8)).join(' → ')}. File history is
          unverified.
        </p>
      )}
      {(!parent || imported) && <p>
        Required setup · {imported?.contract.profile ?? 'Company ledger'}. Still needed after proposed changes · {gaps.join(', ') || 'None'}.
        {' '}Exclusions leave local settings unchanged.
      </p>}
      {parent && !imported && <p>Legacy file without a setup checklist.</p>}
      {settings.map(([key, label]) => {
        const rule = rules[key]
        const value = proposed[key]
        const origin = !parent ? 'Imported snapshot' : retained[key] ? 'Private file' : 'Local decision'
        return (
          <div key={key}>
            <label>
              {label} decision
              <select
                value={rule}
                onChange={(e) => {
                  prepare(undefined)
                  explain({...why, [key]:undefined})
                  setRules({ ...rules, [key]: e.target.value as Rule })
                  bind({ ...bindings, [key]: '' })
                  say('')
                }}
              >
                <option value="owner">Leave for owner</option>
                {retained[key] && <option value="keep">Keep private value</option>}
                <option value="parameter">Ask for a local value</option>
                {(key === 'calendar' || key === 'ledger') && (
                  <option value="shared">Map a shared reference</option>
                )}
                <option value="exclude">Exclude from changes</option>
              </select>
            </label>
            <small>
              {key === 'country' ? 'Legal entity' : 'Ledger'} · {origin}
              {retained[key] && <> · <bdi>{retained[key]}</bdi></>}
              <br />
              Draft · <bdi>{draft[key] || 'Empty'}</bdi> · {rule === 'exclude' ? 'Stays local'
                : rule === 'owner' ? 'Awaiting owner'
                : !value ? 'Needs a valid value'
                : value === draft[key] ? 'Already matches'
                : <>Proposed · <bdi>{value}</bdi></>}
            </small>
            {rule === 'exclude' && <label>
              {label} exclusion reason
              <select value={why[key] ?? ''} onChange={e => {
                prepare(undefined)
                explain({...why, [key]:e.target.value})
                say('')
              }}>
                <option value="">Choose a reason</option>
                {reasons.map(reason => <option key={reason}>{reason}</option>)}
              </select>
            </label>}
            {(rule === 'parameter' || rule === 'shared') && (
              <label>
                {rule === 'shared' ? 'Shared' : 'Local'} {label.toLowerCase()}
                <input
                  maxLength={key === 'country' ? 2 : key === 'currency' ? 3 : 160}
                  placeholder={key === 'country' ? 'US' : key === 'currency' ? 'USD' : undefined}
                  value={bindings[key] ?? ''}
                  onChange={(e) => {
                    const value = e.target.value
                    bind({
                      ...bindings,
                      [key]: key === 'country' || key === 'currency' ? value.toUpperCase() : value,
                    })
                    say('')
                  }}
                />
              </label>
            )}
          </div>
        )
      })}
      {parent && <FinanceTarget required={required} country={country} observed={observed} change={observe} />}
      {incomplete && <p>Choose a reason for each excluded setting before copying.</p>}
      {missing.length ? (
        <p>Resolve before copying · {missing.join(', ')}</p>
      ) : incomplete ? null : !changes.length ? (
        <p>{linkOnly ? 'All selected settings already match. Link this checklist without changing their values.' : 'No draft changes.'}</p>
      ) : (
        <>
          <p>Changes · {changes.map(([, label]) => label).join(', ')}</p>
          {impact && <FinanceImpact report={impact} />}
          {references.length > 0 && (
            <>
              {references.map(([key, label]) => (
                <p key={key}>{label} · <bdi>{draft[key] || 'Empty'}</bdi> → <bdi>{patch?.[key]}</bdi></p>
              ))}
              {body ? <ReferenceReview key={body} body={body} /> :
                <p>Link the legal entity and environment in Core setup to compare saved companies.</p>}
              <p>Confirm shared references in the target. Other companies stay unchanged.</p>
            </>
          )}
        </>
      )}
      <button
        type="button"
        disabled={!compatible || (!changes.length && !linkOnly) || stale || (!!parent && !note)}
        onClick={() => {
          if (!compatible || !patch || (!changes.length && !linkOnly) || stale || (parent && !note)) return
          apply(note ? { ...patch, variantSource: note } : patch)
        }}
      >
        {linkOnly ? 'Link matching settings' : 'Copy variant to draft'}
      </button>
      <details>
        <summary>Save as a new variant</summary>
        {generation > 64 ? (
          <p>Revision limit reached. Start again from a snapshot.</p>
        ) : (
          <>
            <p>This setup checklist applies only to the new file.</p>
            <label>Required target setup
              <select value={scope} onChange={e => {
                select(e.target.value as Profile)
                prepare(undefined)
                say('')
              }}>
                {profile.options.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            <p>{dependencies(scope).map(row => row.label).join(' · ')}</p>
            {incomplete && <p>Choose a reason for every exclusion before saving.</p>}
            <p>
              Private files include values marked Keep. Local answers and shared mappings must be supplied
              again.
            </p>
            <details>
              <summary>Target country and Finance release{required ? ' · Inherited' : ' · Optional'}</summary>
              <p>Both requirements travel in the file. Only declare a combination you have tested. New requirements use file version 3.</p>
              <label>Required country code
                <input value={constraint.country} maxLength={2} onChange={e=>{
                  prepare(undefined)
                  setConstraint({...constraint,country:e.target.value.toUpperCase()})
                }}/>
              </label>
              <label>Required Finance release
                <input value={constraint.release} maxLength={14} placeholder="10.0.42" onChange={e=>{
                  prepare(undefined)
                  setConstraint({...constraint,release:e.target.value})
                }}/>
              </label>
            </details>
            {invalid && <p>Enter a two-letter country and a three-part release. Inherited requirements cannot be removed.</p>}
            <button type="button" disabled={incomplete || invalid} onClick={() => save(false)}>
              Download private variant
            </button>
            <p>
              Portable rules replace kept codes with local questions and kept names with shared reference
              requests. Review the rules, reasons, setup requirements and anonymous revision history before sharing.
            </p>
            <button type="button" disabled={incomplete || invalid} onClick={() => {
              prepare(forkVariant(parent, rules, retained, true, scope, why, declared))
              say('')
            }}>Preview portable rules</button>
            {prepared && <>
              {declared && <p>Included target · {declared.country} · Finance {declared.release}</p>}
              <p>Portable file · {scope} · {prepared.lineage.length} revisions</p>
              <ul>{settings.map(([key,label]) => <li key={key}>{label} · {{
                owner:'Owner decision', parameter:'Local question', shared:'Shared reference',
                exclude:'Excluded · ' + why[key], keep:'Private value',
              }[prepared.rules[key]]}</li>)}</ul>
              <details>
                <summary style={{paddingBlock:12}}>Inspect file contents</summary>
                <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(prepared,null,2)}</pre>
              </details>
              <button type="button" onClick={() => save(true)}>Download portable rules</button>
            </>}
          </>
        )}
        <p role="status">{notice}</p>
      </details>
    </>
  )
}
