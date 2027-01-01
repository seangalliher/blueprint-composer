import { SequenceReview } from './SequenceReview'
import { StructureReview } from './StructureReview'
import { InvoiceSimulation } from './InvoiceSimulation'
import { FinanceDiscovery } from './FinanceDiscovery'
import { NewEntity } from './NewEntity'
import { LedgerComparison } from './LedgerComparison'
import { useId, useState } from 'react'
import {
  validId,
  compareSetup,
  emptyFoundation,
  type CoreFoundation,
  type Setting,
} from '../domain/core-foundation'
import type { Design } from '../domain/company-design'
import {
  fetchStudioConnectionStatus,
  type StudioEnvironment,
} from '../ui/studio-mcp-client'
import './CoreSetup.css'

export function CoreSetup({
  selected,
  editTarget,
  returnToUsage,
  baseline,
  draft,
  entity,
  name,
  change,
}: {
  selected?: Setting
  editTarget: () => void
  returnToUsage: () => void
  baseline?: CoreFoundation
  draft: Design
  entity: string
  name: string
  change: (c: CoreFoundation) => void
}) {
  const prefix = useId()
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [looking, look] = useState(false)
  const [candidate, offer] = useState<StudioEnvironment | null>()
  async function preview() {
    look(true)
    try {
      const s = await fetchStudioConnectionStatus()
      const e = s.environment
      offer(
        s.signedIn &&
          !s.signingIn &&
          s.environmentAllowed !== false &&
          e &&
          validId(e.id)
          ? e
          : null,
      )
    } catch {
      offer(null)
    } finally {
      look(false)
    }
  }
  const c = draft.core ?? emptyFoundation(entity)
  const recorded = c.observation
  const field = (key: Setting) => key === 'structures' ? 'textarea' : 'input'
  const rows = compareSetup(entity, draft, c)
  function reset(patch: Partial<CoreFoundation>) {
    if (
      (recorded || c.ledgerImport || c.profile) &&
      !confirm(
        'Clear the private legal entity proposal and recorded values from this draft before changing the target?',
      )
    )
      return
    change({ ...c, ...patch, observation: undefined, ledgerImport: undefined, profile: undefined })
  }
  if (!entity)
    return (
      <p>Add a legal entity code in Manage companies before comparing setup.</p>
    )
  if (c.entity !== entity)
    return (
      <>
        <p>
          The design refers to a different legal entity. Previously recorded
          values are hidden.
        </p>
        <button
          type="button"
          onClick={() => reset({ entity, environmentId: '' })}
        >
          Use {entity} and reset target
        </button>
      </>
    )
  return (
    <div className="core-setup" data-recorded={!!recorded}>
      <h3>Dynamics 365 · {entity}</h3>
      <p>
        Compare the intended setup with manual observations or an imported ledger.
        Composer has not verified the environment.
      </p>
      <label>
        Implementation path
        <select
          value={c.mode}
          onChange={(e) =>
            reset({ mode: e.target.value as CoreFoundation['mode'] })
          }
        >
          <option>New company</option>
          <option>Existing company</option>
        </select>
      </label>
      <label>
        Power Platform environment ID
        <input
          value={c.environmentId}
          placeholder="Environment GUID"
          maxLength={36}
          onChange={(e) =>
            reset({ environmentId: e.target.value.trim().toLowerCase() })
          }
        />
      </label>
      <div>
        <button type="button" disabled={looking} onClick={preview}>
          {looking ? 'Checking…' : 'Check Studio selection'}
        </button>
        {candidate === null && (
          <p role="status">
            No eligible selection found. Choose a target in Connections or enter
            its ID here.
          </p>
        )}
        {candidate && !looking && (
          <div role="status">
            <p>
              {candidate.name} · {candidate.type ?? 'Type unknown'} ·{' '}
              {candidate.id}
            </p>
            {candidate.id.toLowerCase() === c.environmentId ? (
              <small>
                Same environment ID. Check the legal entity in Dynamics
                separately.
              </small>
            ) : (
              <button
                type="button"
                onClick={() =>
                  reset({ environmentId: candidate.id.toLowerCase() })
                }
              >
                Use this ID in the draft
              </button>
            )}
          </div>
        )}
      </div>
      {c.environmentId && !validId(c.environmentId) && (
        <small role="alert">Enter a valid environment GUID.</small>
      )}
      {validId(c.environmentId) && <FinanceDiscovery key={c.environmentId + c.mode + entity} environment={c.environmentId} />}
      {c.mode === 'New company' && (
        <NewEntity core={c} name={name} country={draft.country} change={change} />
      )}
      {c.mode === 'Existing company' && validId(c.environmentId) && (
        <LedgerComparison key={c.environmentId + ':' + entity} core={c} change={change} />
      )}
      {c.mode === 'Existing company' && !recorded && (
        <button
          type="button"
          disabled={!validId(c.environmentId)}
          onClick={() =>
            change({
              ...c,
              observation: {
                environmentId: c.environmentId,
                entity,
                date: '',
                source: '',
                values: {},
              },
            })
          }
        >
          Compare recorded settings
        </button>
      )}
      {recorded && (
        <>
          <label>
            Source of settings
            <input
              value={recorded.source}
              placeholder="For example, controller review"
              maxLength={160}
              onChange={(e) =>
                change({
                  ...c,
                  observation: { ...recorded, source: e.target.value },
                })
              }
            />
          </label>
          <label>
            Checked on
            <input
              type="date"
              max={today}
              value={recorded.date}
              onChange={(e) =>
                change({
                  ...c,
                  observation: { ...recorded, date: e.target.value },
                })
              }
            />
          </label>
          {(!recorded.source.trim() || !recorded.date) && (
            <small>Enter a source and date to save this comparison.</small>
          )}
          <button type="button" onClick={() => {
            if (confirm('Remove manual observations from this draft?')) change({ ...c, observation: undefined })
          }}>
            Remove comparison
          </button>
        </>
      )}
      {(
        ['Legal entity', 'Ledger', 'Procurement', 'Accounts payable'] as const
      ).map((group, i) => (
        <section key={group}>
          <h3>
            {i + 1}. {group}
          </h3>
          {rows
            .filter((row) => row.group === group)
            .map(({ key, label, target, status, supplied }) => {
              const Field = field(key)
              return (
              <div className="core-setting" key={key}
                {...(selected === key ? {role:'group', 'aria-label':label+' comparison', 'data-review-target':'', tabIndex:-1} : {})}>
                {key === 'companyLedger' ||
                key === 'organization' ||
                key === 'procurement' ||
                key === 'payables' ||
                key === 'structures' ||
                key === 'dimensions' ||
                key === 'matching' ||
                key === 'tolerance' ? (
                  <div>
                    <label htmlFor={prefix+key}>{label}</label>
                    <Field id={prefix+key}
                      maxLength={160}
                      value={c[key] ?? ''}
                      onChange={(e) => change({ ...c, [key]: e.target.value })}
                    />
                  </div>
                ) : (
                  <div>
                    <small>{label}</small>
                    <strong>{target || 'Set in Configuration'}</strong>
                  </div>
                )}
                {supplied && <div><small>Ledger import · Unverified</small><strong>{supplied}</strong></div>}
                {recorded && (
                  <div>
                    <div>
                      <label htmlFor={prefix+'recorded-'+key}>Recorded {label.toLowerCase()}</label>
                      <Field id={prefix+'recorded-'+key}
                        maxLength={160}
                        value={recorded.values[key] ?? ''}
                        disabled={recorded.values[key] === null}
                        onChange={(e) =>
                          change({
                            ...c,
                            observation: {
                              ...recorded,
                              values: {
                                ...recorded.values,
                                [key]: e.target.value,
                              },
                            },
                          })
                        }
                      />
                    </div>
                    {!recorded.values[key]?.trim() && (
                      <label className="core-absent">
                        <input
                          type="checkbox"
                          aria-label={
                            'Report ' + label.toLowerCase() + ' absent'
                          }
                          checked={recorded.values[key] === null}
                          onChange={(e) =>
                            change({
                              ...c,
                              observation: {
                                ...recorded,
                                values: {
                                  ...recorded.values,
                                  [key]: e.target.checked ? null : '',
                                },
                              },
                            })
                          }
                        />
                        Absent
                      </label>
                    )}
                  </div>
                )}
                <small
                  data-difference={
                    status === 'Different' || status === 'Reported absent' || status === 'Conflicting sources'
                  }
                >
                  {status}
                </small>
                {key==='structures' && <div className="core-return">
                  <small>Enter one shared account structure per line.</small>
                  <StructureReview plan={target} recorded={recorded?.values.structures}/>
                </div>}
                {selected === key && <div className="core-return">
                  {['country','currency','ledger','calendar'].includes(key) &&
                    <button type="button" onClick={editTarget}>Edit {label.toLowerCase()} in Configuration</button>}
                  <button type="button" onClick={returnToUsage}>Back to affected processes</button>
                </div>}
              </div>
              )
            })}
          {group==='Accounts payable' && baseline?.tolerance && c.tolerance!==baseline.tolerance &&
            <InvoiceSimulation source={baseline.tolerance} draft={c.tolerance}
              stale={baseline.entity!==c.entity || baseline.environmentId!==c.environmentId}/>}
        </section>
      ))}
      <SequenceReview core={c} entity={entity} change={change}/>
      <p>
        Review these settings before enabling dependent workflows. Saving a
        draft makes no changes in Dynamics 365.
      </p>
    </div>
  )
}
