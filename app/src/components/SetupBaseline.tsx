import { SetupFollowUp } from './SetupFollowUp'
import { followUpLabel, useSetupJournal } from './useSetupJournal'
import { useState } from 'react'
import type { CompanyView, Design } from '../domain/company-design'
import { eligibleBaseline, baselineReport } from '../domain/setup-baseline'
import { settingUsage } from '../domain/setup-plan'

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
  const journal = useSetupJournal(company.id, Number(version))
  if (draft.environment !== 'Dynamics 365' || draft.core?.mode !== 'Existing company') return null
  const choices = view.history.filter((record) => eligibleBaseline(company, draft, record))
  const base = choices.find((r) => String(r.version) === version)
  const rows = base && baselineReport(company, draft, base)
  const coverage = rows?.filter((r) => r.comparable).length
  const differences = rows?.filter(
    (r) => r.comparable && r.finding !== 'Matches baseline' && r.finding !== 'Design change only',
  ).length
  const usage = base && settingUsage(processes, draft.requirements, view.linkedRequirements)
  return (
    <details className="setup-changes">
      <summary>Compare with a reviewed design</summary>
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
              value={version}
              disabled={journal.pending}
              onChange={(event) => {
                journal.clear()
                select(event.target.value)
                expand(false)
              }}
            >
              <option value="">Choose an owner review</option>
              {choices.map((r) => (
                <option key={r.version} value={r.version}>
                  v{r.version} · {r.draft.owner} · {r.date.slice(0, 10)}
                </option>
              ))}
            </select>
          </label>
          {rows && base && usage && (
            <>
              <p>
                {company.entity} · Reviewed {base.date} · {coverage} of {rows.length} settings comparable ·{' '}
                {differences} differ from the baseline.
              </p>
              <p>
                Local comparison only. A review cannot prove deployment. Entries have day precision. A reported ledger read must be on or after review. Import time alone cannot establish drift.
              </p>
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
                      <SetupFollowUp journal={journal} row={row} view={view} base={base} dirty={dirty} />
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
