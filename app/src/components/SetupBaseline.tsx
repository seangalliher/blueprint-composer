import { useBaselines } from './useBaselines'
import { EffectiveBaseline } from './EffectiveBaseline'
import { SetupFollowUp } from './SetupFollowUp'
import { followUpLabel, useSetupJournal } from './useSetupJournal'
import { useState } from 'react'
import type { CompanyView, Design, Proposal } from '../domain/company-design'
import { eligibleBaseline, baselineReport } from '../domain/setup-baseline'
import { recheckSetup, settingEvidence, settingHistory } from '../domain/setup-recheck'
import type { SetupFinding } from '../domain/setup-follow-up'
import { settingUsage } from '../domain/setup-plan'

function SavedReading({version,row}:{version:number;row:SetupFinding}){
  return <p>
    <strong>v{version} · {row.finding}</strong>
    {row.manual && <><br/>Entry · <bdi>{row.manual.value ?? 'Reported absent'}</bdi> · {row.manual.date} · <bdi>{row.manual.source}</bdi></>}
    {row.imported && <><br/>Ledger · <bdi>{row.imported.value}</bdi> · {row.imported.readAt ?? 'Read time unknown'} · {row.imported.host}</>}
    {!row.manual && !row.imported && ' · No observation'}
  </p>
}

function EvidenceSummary({entries,version}:{entries:ReturnType<typeof settingHistory>;version:number}) {
  const evidence=settingEvidence(entries,version)
  if(!evidence)return null
  return <div role="status">
    {evidence.kind==='missing'?<p>No observation in the latest save. {evidence.prior
      ? <>Earlier evidence only · v{evidence.prior.version} · {evidence.prior.date} · <bdi>{evidence.prior.value}</bdi>. </>
      : evidence.version ? <>Check the sources in v{evidence.version}. </> : null}
      Recheck this setting before drawing a conclusion.</p>
    : evidence.kind==='review'?<p>Review the latest evidence and its sources before comparing dates.</p>
    : evidence.kind==='match'?<p>Latest saved observation matches the review · {evidence.last.date}</p>
    : <p>Current difference first recorded in this sequence · v{evidence.first.version} · {evidence.first.date}<br/>
      Latest saved observation · <bdi>{evidence.last.value}</bdi> · {evidence.last.date}<br/>
      Distinct observation times · {evidence.observations}. Repeat saves do not count as new checks.</p>}
  </div>
}

function SettingHistory({view,base,effective,rows}:{view:CompanyView;base:Proposal;effective?:string;rows:SetupFinding[]}){
  const [open,show]=useState(false)
  const [key,choose]=useState('')
  const setting=rows.find(row=>row.key===key)??rows.find(row=>row.changed || row.manual || row.imported)??rows[0]
  if(!setting)return null
  const entries=open?settingHistory(view.history,view.current.company,base,setting.key,effective):[]
  return <details onToggle={event=>show(event.currentTarget.open)}>
    <summary>Setting history</summary>
    <p>Last 30 saves from v{base.version} onward, oldest first. Each save is compared with the selected review.
      The review may have taken effect later. Saving a design does not change Dynamics 365.</p>
    <label>Trace setting
      <select value={setting.key} onChange={event=>choose(event.target.value)}>
        {rows.map(row=><option key={row.key} value={row.key}>{row.label}</option>)}
      </select>
    </label>
    <p>Reviewed value · <bdi>{setting.expected || 'Unset'}</bdi></p>
    <EvidenceSummary entries={entries} version={view.history[0].version}/>
    <ol aria-label="Setting revisions">
      {entries.map(({version,date,owner,row,gap,changed,status})=><li key={version}>
        {gap && <p>History gap · Earlier saves unavailable or outside this target. Comparison restarts here.</p>}
        <SavedReading version={version} row={row}/>
        {status && <p>Since previous save · {status}</p>}
        <p>{changed?'Design changed to':'Design'} · <bdi>{row.target || 'Unset'}</bdi><br/>
          Saved {new Date(date).toLocaleString()} · Design owner · <bdi>{owner}</bdi></p>
      </li>)}
    </ol>
  </details>
}

export function SetupBaseline({
  view,
  draft,
  go,
  dirty,
}: {
  dirty: boolean
  view: CompanyView
  draft: Design
  go: (page: string) => void
}) {
  const [version, select] = useState('')
  const [all, expand] = useState(false)
  const { company, processes } = view.current
  const saved=view.history[0]?.draft.core
  const sameTarget=!!saved&&saved.mode==='Existing company'&&draft.core?.entity===saved.entity&&
    draft.core.environmentId.toLowerCase()===saved.environmentId.toLowerCase()
  const register=useBaselines(company.id)
  const active=register.data?.active
  const prior=register.data?.entries[0]
  const selected=version || String(active?.version??'')
  const approval=prior?prior.previous+1:undefined
  const journal = useSetupJournal(company.id,Number(selected),approval)
  if (draft.environment !== 'Dynamics 365' || draft.core?.mode !== 'Existing company') return null
  if(!sameTarget)return <p>Save this target before comparing against a reviewed baseline.</p>
  const choices = view.history.filter((record) => eligibleBaseline(company, draft, record))
  if(active && !choices.some(r=>r.version===active.version) && eligibleBaseline(company,draft,active))choices.push(active)
  const base = choices.find((r) => String(r.version) === selected)
  const historical=!!prior&&prior.baseline!==base?.version
  const rows = base && baselineReport(company, draft, base, historical?undefined:prior?.effective)
  const pair = base && !dirty && recheckSetup(view,base,historical?undefined:prior?.effective)
  const coverage = rows?.filter((r) => r.comparable).length
  const differences = rows?.filter(
    (r) => r.comparable && r.finding !== 'Matches baseline' && r.finding !== 'Design change only',
  ).length
  const usage = base && settingUsage(processes, draft.requirements, view.linkedRequirements)
  return (
    <details className="setup-changes">
      <summary>Compare with a reviewed design</summary>
      {register.error ? <p role="alert">Could not confirm the effective baseline. Reopen the company before trying again.</p> :
        !register.data ? <p>Checking local approvals…</p> : prior ? <>
          <p>Effective baseline · v{prior.baseline} · From {prior.effective} UTC · {prior.approver}</p>
          <details>
            <summary>Local approval history</summary>
            <p>Last 30 recorded decisions · {prior.entity} · {prior.environment}. External approvals are self-reported.</p>
            {register.data.entries.map((entry,index)=><p key={entry.previous}>
              v{entry.baseline} · {entry.approver} · {entry.reference} · Effective {entry.effective} UTC · Recorded {entry.recorded}
              {index>0 && ' · Superseded'}
            </p>)}
          </details>
        </> : <p>No effective baseline recorded. Choose a reviewed revision to compare or record its approval.</p>}
      {!choices.length ? (
        <p>
          No owner review for this company, legal entity and environment in the last 30 versions. Save a
          reviewed design before checking for drift.
        </p>
      ) : (
        <>
          <label>
            Comparison baseline
            <select
              value={selected}
              disabled={journal.pending || register.pending || !register.data || register.error}
              onChange={(event) => {
                journal.clear()
                select(event.target.value)
                expand(false)
              }}
            >
              {!prior && <option value="">Choose an owner review</option>}
              {choices.map((r) => (
                <option key={r.version} value={r.version}>
                  v{r.version} · {r.draft.owner} · {r.date.slice(0, 10)}
                </option>
              ))}
            </select>
          </label>
          {rows && base && usage && (
            <>
              {!prior && <p>Exploratory comparison · No approval recorded.</p>}
              {historical && <p>Exploratory comparison · v{prior.baseline} remains effective.</p>}
              <EffectiveBaseline key={base.version} view={view} base={base} register={register} blocked={dirty||journal.pending}/>
              <p>
                {company.entity} · Reviewed {base.date} · {coverage} of {rows.length} settings comparable ·{' '}
                {differences} differ from the baseline.
              </p>
              <p>
                Local comparison only. A review cannot prove deployment. Entries have day precision. A reported ledger read must be on or after review. Import time alone cannot establish drift.
              </p>
              {!dirty && <SettingHistory key={'history-'+base.version} view={view} rows={rows} base={base} effective={historical?undefined:prior?.effective}/>}
              {pair && <details className="setup-recheck">
                <summary>Compare saved evidence · v{pair.previous} → v{pair.current}</summary>
                <p>Both saves use the selected baseline v{base.version}. A new save alone cannot confirm a fresh check.
                  Missing evidence does not mean a setting was removed. Follow-ups stay open for review.</p>
                {pair.rows.map(({before,after,status})=><details key={after.key}>
                  <summary>{after.label} · {status}</summary>
                  Reviewed · <bdi>{after.expected || 'Unset'}</bdi>
                  <SavedReading version={pair.previous} row={before}/>
                  <SavedReading version={pair.current} row={after}/>
                </details>)}
              </details>}
              {journal.error && (
                <p role="alert">
                  Follow-up status is uncertain. Reopen the company design and check decision history before
                  trying again.
                </p>
              )}
              {!journal.error && !journal.records && <p role="status">Checking local decisions…</p>}
              {base.fingerprint !== view.fingerprint && (
                <p>Dependencies changed since this review. Check the current links.</p>
              )}
              {(usage.stale > 0 || usage.unresolved.length > 0) && (
                <p>Some process links need review. Impact may be incomplete.</p>
              )}
              <button type="button" onClick={() => expand(!all)}>
                {all ? 'Hide unchanged matches' : 'Show all settings'}
              </button>
              {rows.every((row) => row.finding === 'Matches baseline') && (
                <p>All recorded values match this review.</p>
              )}
              {rows
                .filter((row) => all || row.finding !== 'Matches baseline')
                .map((row) => {
                  const uses = usage.rows.find((item) => item.key === row.key)?.uses
                  const peers = view.sharedFinance?.filter((item) => item.labels.includes(row.label))
                  return (
                    <details key={base.version + row.key}>
                      <summary>
                        {row.label} · {row.finding}
                        {row.changed && !row.comparable && ' · Design changed'}
                        {followUpLabel(journal, row, view, dirty)}
                      </summary>
                      <p>
                        Reviewed · <bdi>{row.expected || 'Unset'}</bdi>
                        <br />
                        Current design · <bdi>{row.target || 'Unset'}</bdi>
                      </p>
                      {row.manual && (
                        <p>
                          Entry · <bdi>{row.manual.value ?? 'Reported absent'}</bdi> · {row.manual.date} ·{' '}
                          <bdi>{row.manual.source}</bdi>
                        </p>
                      )}
                      {row.imported && (
                        <p>
                          Import · <bdi>{row.imported.value}</bdi> · {row.imported.date} · {row.imported.host}
                          <br />Reported read · {row.imported.readAt ?? 'Unknown'}
                        </p>
                      )}
                      {!row.manual && !row.imported && <p>No observation for this field.</p>}
                      {peers?.map((peer) => (
                        <p key={peer.name}>
                          Also referenced in saved designs · {peer.name} · v{peer.revision}
                        </p>
                      ))}
                      {uses?.length ? (
                        uses.map((use) => (
                          <section key={use.id}>
                            <strong>
                              {use.name} · {use.owner}
                            </strong>
                            {use.reasons.map((reason, i) => (
                              <p key={i}>{reason}</p>
                            ))}
                            {use.paths.map(({ path, via }, i) => (
                              <p key={i}>
                                {path.join(' → ')} · {via.join(' · ')}
                              </p>
                            ))}
                          </section>
                        ))
                      ) : (
                        <small>No current step identified. Check for other dependencies.</small>
                      )}
                      <SetupFollowUp key={approval} journal={journal} row={row} view={view} base={base} dirty={dirty}
                        readOnly={historical||register.pending||register.error||!register.data} />
                    </details>
                  )
                })}
              <button type="button" onClick={() => go('Core setup')}>
                Check recorded evidence
              </button>
              <button type="button" onClick={() => go('Business Core')}>
                Inspect process impact
              </button>
            </>
          )}
        </>
      )}
    </details>
  )
}
