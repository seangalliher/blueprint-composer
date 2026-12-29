import { AdoptionChecks } from './AdoptionChecks'
import { useEffect, useState } from 'react'
import { ChartNoAxesColumn } from 'lucide-react'
import {
  componentView,
  coverageFor,
  phases,
  reported,
  rollout,
  type Coverage,
} from '../domain/group-coverage'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'

export function ComponentComparison({
  row,
  id,
  mode,
  embedded = false,
  inTree = false,
  related = true,
}: {
  inTree?: boolean
  related?: boolean
  embedded?: boolean
  row: Coverage['rows'][number]
  id: string
  mode: string
}) {
  const view = componentView(row, id)
  if (!view) return null
  const { selected, people, reports, plans, build } = view
  return (
    <section className="cp-table" aria-label="Component comparison">
      {inTree ? <h3>{selected.name}</h3> : !embedded && <h4>{selected.name}</h4>}
      {selected.stepName && (!embedded || !selected.name.endsWith(' · '+selected.stepName)) && <p>Linked step · {selected.stepName}</p>}
      {selected.role && <p>Designed responsibility · {selected.role}</p>}
      {selected.task && <p>Designed task · {selected.task}</p>}
      {!inTree && (selected.workflow || selected.kind.startsWith('Existing ')) && <p>{selected.detail}</p>}
      {mode !== 'To-be' && build && <p>
        Last saved Studio check · {build.lifecycle} · Service revision {build.service} · Blueprint v{build.revision}
        <br />{build.conflict?.discrepancy ?? (build.current ? 'Matches this design' : 'Different design revision')}. Check live state separately.
      </p>}
      <div className={mode === 'Compare' ? 'cp-row' : ''}>
        {mode !== 'To-be' && (
          <section>
            <strong>As-is · Component evidence</strong>
            {!people.length && !reports.length && <p>No matching component report for this date.</p>}
            {people.map((o) => (
              <p key={o.site}>
                {o.site} · {o.owner}
                <br />
                Owner confirmation · {o.control}
              </p>
            ))}
            {reports.map((s, i) => (
              <p key={i}>
                {s.workflow ? 'Reported workflow activity' : 'Related step only'} · {s.count}{' '}
                {s.count === 1 ? 'case' : 'cases'}
                <br />
                Service revision {s.service}
                <br />
                Environment {s.environment} · Workflow {s.workflowId}
              </p>
            ))}
            {selected.step && (
              <p>A step visit cannot confirm who performed the work or which tool ran.</p>
            )}
          </section>
        )}
        {mode !== 'As-is' && (
          <section>
            <strong>To-be · Planned responsibilities</strong>
            {!plans.length && <p>No plan for this process.</p>}
            {plans.map((p) => (
              <div key={p.id}>
                <p>
                  <b>
                    {p.name} v{p.version}
                  </b>
                </p>
                {!p.current ? (
                  <p>Baseline changed. Review this plan before comparing assignments.</p>
                ) : !p.changes.length ? (
                  <p>No assignment for this component in the plan.</p>
                ) : (
                  p.changes.map((c) => (
                    <p key={c.field}>
                      {c.label} ·{' '}
                      {c.from === c.to
                        ? 'Retained · ' + (c.from || 'Unassigned')
                        : (c.from || 'Unassigned') + ' → ' + (c.to || 'Unassigned')}
                    </p>
                  ))
                )}
              </div>
            ))}
          </section>
        )}
      </div>
      {!embedded && related && <h4>Related process evidence</h4>}
    </section>
  )
}

function useCoverageFilters() {
  const [root, focus] = useState('')
  const [children, include] = useState(true)
  const [source, pick] = useState('')
  const [cap, choose] = useState('')
  const [component, select] = useState('')
  const [mode, show] = useState('Compare')
  const [phase, filter] = useState<keyof typeof phases>()
  return {
    root,
    focus,
    children,
    include,
    source,
    pick,
    cap,
    choose,
    component,
    select,
    mode,
    show,
    phase,
    filter,
  }
}

function Filters({
  data,
  go,
  selection,
}: {
  data: Coverage
  go: (company: string, process: string) => void
  selection: ReturnType<typeof useCoverageFilters>
}) {
  const {
    root,
    focus,
    children,
    include,
    source,
    pick,
    cap,
    choose,
    component,
    select,
    mode,
    show,
    phase,
    filter,
  } = selection
  const scope = coverageFor(data, root, children, '', '', '')
  const view = coverageFor(data, root, children, source, cap, component)
  const rows = view.rows.filter((r) => !phase || phases[phase](r))
  const names = new Map(scope.rows.map((r) => [r.source, r.shared]))
  const caps = new Map(
    scope.rows.flatMap((r) =>
      r.caps.filter((c) => c.current).map((c) => [c.id, r.label + ' · ' + c.name] as const),
    ),
  )
  const components = new Map(
    scope.rows.flatMap((r) =>
      r.components.filter((c) => !c.missing).map((c) => [c.assetId, r.label + ' · ' + c.name] as const),
    ),
  )
  function clear() {
    pick('')
    choose('')
    select('')
    filter(undefined)
  }
  return (
    <>
      <label>
        Organization scope
        <select
          value={root}
          onChange={(e) => {
            focus(e.target.value)
            clear()
          }}
        >
          <option value="">All companies</option>
          {root && !data.companies.some((c) => c.id === root) && (
            <option value={root}>Previous company unavailable</option>
          )}
          {data.companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {root && (
        <label className="cp-check">
          <input
            type="checkbox"
            checked={children}
            onChange={(e) => {
              include(e.target.checked)
              clear()
            }}
          />
          Include subsidiaries and joint ventures
        </label>
      )}
      <label>
        Shared process
        <select value={source} onChange={(e) => pick(e.target.value)}>
          <option value="">All shared processes</option>
          {source && !names.has(source) && (
            <option value={source}>Previous process outside scope</option>
          )}
          {Array.from(names, ([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {source && names.has(source) && <AdoptionChecks key={JSON.stringify([source,data.date])} source={source} go={go}/>}
      <details open={cap || component ? true : undefined}>
        <summary>Filter by capability or component</summary>
        <label>
          Company capability
          <select value={cap} onChange={(e) => choose(e.target.value)}>
            <option value="">All capabilities</option>
            {cap && !caps.has(cap) && <option value={cap}>Previous capability outside scope</option>}
            {Array.from(caps, ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Process component
          <select value={component} onChange={(e) => select(e.target.value)}>
            <option value="">All components</option>
            {component && !components.has(component) && (
              <option value={component}>Previous component outside scope</option>
            )}
            {Array.from(components, ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <small>
          Shows processes with current links. A process report cannot establish that an individual
          component is running.
        </small>
      </details>
      <p role="status">
        {view.total} shared {view.total === 1 ? 'process' : 'processes'} · {view.rows.length} local
        variants · {view.partial} with reports in only some variants
      </p>
      <div className="cp-actions" role="group" aria-label="Filter by phase">
        {view.counts.map(({ phase: name, value }) => (
          <button
            key={name}
            className={name === phase ? 'button button-primary' : 'button button-secondary'}
            aria-pressed={name === phase}
            onClick={() => filter(phase === name ? undefined : (name as keyof typeof phases))}
          >
            {name} · {value}
          </button>
        ))}
        <button className="button button-secondary" onClick={clear}>
          Clear filters
        </button>
      </div>
      <details>
        <summary>How counts work</summary>
        <p>
          Each shared process counts once per matching phase. Design means a saved plan. Simulate means a
          saved synthetic sample for the current revision. Build means a service-verified workflow link
          for this blueprint. Operate means manual reports or operator-reported cases matching a
          published service revision. These are local reports, not independent verification. Unknown
          means at least one variant lacks a report. Phases can overlap.
        </p>
      </details>
      {!!view.empty.length && <p>No matching adoption · {view.empty.map((c) => c.name).join(', ')}</p>}
      <div className="cp-actions" role="group" aria-label="Compare versions">
        {['As-is', 'To-be', 'Compare'].map((m) => (
          <button
            key={m}
            className={mode === m ? 'button button-primary' : 'button button-secondary'}
            aria-pressed={mode === m}
            onClick={() => show(m)}
          >
            {m}
          </button>
        ))}
      </div>
      {mode === 'Compare' && view.rows.length > 0 && (
        <details>
          <summary>Rollout by company · {view.rows.length} local variants</summary>
          <p>
            All matching variants before the phase filter. Reports cover only the named teams or
            workflows on {data.date}. A current report does not establish a complete rollout.
          </p>
          <ul>
            {rollout(view.rows).map((item) => (
              <li key={item.id}>
                <strong>
                  {item.company} · {item.name}
                </strong>
                <p>
                  {item.state} · Current teams or sites {item.matching} · Earlier {item.earlier} ·
                  Matching workflow revisions {item.workflows}
                </p>
                <p>
                  Plans aligned with current design {item.aligned} · Recheck {item.stale}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!rows.length && <p>No matching local processes. Check the filters above.</p>}
      {rows.map((r) => (
        <article key={r.id} className="operating-process">
          <h3>
            {r.label} · {r.name}
          </h3>
          <small>
            Current design · Process {r.version ? 'v' + r.version : 'missing'} · Blueprint{' '}
            {r.revision ? 'v' + r.revision : 'missing'}
          </small>
          {component && r.components.filter(c=>c.assetId===component && !c.missing).map(c=>
            <ComponentComparison key={c.id} row={r} id={c.id} mode={mode} related={false}/>)}
          {component && <h4>Related process evidence</h4>}
          {(r.caps.some((c) => !c.current) || r.components.some((c) => c.missing)) && (
            <p>Check outdated capability or component links.</p>
          )}
          <div className={mode === 'Compare' ? 'cp-row' : ''}>
            {mode !== 'To-be' && (
              <div>
                <strong>As-is · Dated reports</strong>
                {!reported(r) && <p>Unknown for this date</p>}
                {r.cases.map((c, i) => (
                  <details key={i}>
                    <summary>
                      Operator report · {c.count} {c.count===1?'case':'cases'} with activity · Blueprint v{c.revision}
                    </summary>
                    <p>
                      Process v{c.version} · Service revision {c.service}
                    </p>
                    <p>
                      Environment {c.environmentId} · Workflow {c.workflowId}
                    </p>
                    {c.conflict && <p>{c.conflict.discrepancy}{c.conflict.checkedAt && ' · '+new Date(c.conflict.checkedAt).toLocaleString()}</p>}
                    {c.current && !c.outcomes.length && <p>No review linked to a current business target for this sample.</p>}
                    {c.outcomes.map((o,j) => <div key={j}>
                      <strong>{o.objective} · {o.owner}</strong>
                      <p>Strategy v{o.goalRevision} · {o.strategy}<br/>Capability · {o.capabilities.join(', ')}</p>
                      <p>Target · {o.metric} · {o.target} ({o.period})<br/>
                        Full sample · {o.start} to {o.end} · {o.unit} · {o.reading===null?'Unavailable':o.reading.toLocaleString(undefined,{maximumFractionDigits:2})}
                      </p>
                      <p>{o.context} · {o.decision} · Reviewed {o.recorded.slice(0,10)}</p>
                    </div>)}
                    {!c.current && (
                      <p>Earlier design or unconfirmed service link · Excluded from coverage</p>
                    )}
                  </details>
                ))}
                {r.observations.map((o) => (
                  <p key={o.site}>
                    {o.site} · Process v{o.version} · Blueprint v{o.revision}
                    {!o.current && ' · Earlier design'}
                    <br />
                    {o.owner} · Reviewer {o.reviewer}
                    <br />
                    {o.control}
                    <br />
                    {o.start} to {o.end}
                  </p>
                ))}
              </div>
            )}
            {mode !== 'As-is' && (
              <div>
                <strong>To-be · Saved plans</strong>
                {!r.proposals.length && <p>No saved proposal</p>}
                {r.proposals.map((p) => (
                  <p key={p.id}>
                    {p.name} v{p.version} · Blueprint v{p.revision}
                    {!p.current && ' · Earlier design'}
                    <br />
                    {!p.current || !p.aligned ? (
                      <strong>Baseline changed. Review this proposal in Change plans.</strong>
                    ) : (
                      <>
                        Owner ·{' '}
                        {mode === 'Compare' && p.owner !== p.baselineOwner && p.baselineOwner + ' → '}
                        {p.owner}
                        <br />
                        Reviewer ·{' '}
                        {mode === 'Compare' &&
                          p.reviewer !== p.baselineReviewer &&
                          p.baselineReviewer + ' → '}
                        {p.reviewer}
                        {(p.tolerance || p.exception) && (
                          <>
                            <br />
                            Company invoice tolerance ·{' '}
                            {mode === 'Compare' &&
                              p.exception &&
                              p.exception !== p.tolerance &&
                              (p.tolerance || 'Unknown') + ' → '}
                            {p.exception || p.tolerance}
                          </>
                        )}
                      </>
                    )}
                    <br />
                    {p.schedule
                      ? p.schedule.start +
                        ' to ' +
                        p.schedule.end +
                        (data.date < p.schedule.start || data.date > p.schedule.end
                          ? ' · Outside planned period'
                          : ' · In planned period')
                      : 'Undated'}
                  </p>
                ))}
              </div>
            )}
          </div>
          {mode !== 'As-is' &&
            r.simulations.map((s, i) => (
              <p key={i}>
                Simulation · Blueprint v{s.revision}
                {!s.current && ' · Earlier design'}
              </p>
            ))}
          {r.builds.map((b, i) => (
            <p key={i}>
              Build · {b.name} · Service revision {b.service} · Blueprint v{b.revision}
              {b.conflict ? ' · '+b.conflict.discrepancy+(b.conflict.checkedAt ? ' · '+new Date(b.conflict.checkedAt).toLocaleString() : '')
                : !b.current && ' · Earlier design'}
            </p>
          ))}
          <button className="button button-secondary" onClick={() => go(r.company, r.id)}>
            Open local process
          </button>
        </article>
      ))}
    </>
  )
}

export function GroupCoverage({ go }: { go: (company: string, process: string) => void }) {
  const selection = useCoverageFilters()
  const [open, show] = useState(false)
  const [date, when] = useState(() => new Date().toISOString().slice(0, 10))
  const [data, set] = useState<Coverage | null>()
  useEffect(() => {
    if (!open || !date) return
    const controller = new AbortController()
    requestJson<Coverage>('/api/group-coverage?date=' + encodeURIComponent(date), {
      signal: controller.signal,
    })
      .then((v) => {
        if (!controller.signal.aborted) set(v)
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null)
      })
    return () => controller.abort()
  }, [date, open])
  const loading = data?.date !== date
  return (
    <>
      <button
        onClick={() => {
          set(undefined)
          show(true)
        }}
      >
        <ChartNoAxesColumn />
        Group coverage
      </button>
      {open && (
        <Modal
          title="Group coverage"
          titleId="coverage"
          className="change-plans"
          onClose={() => show(false)}
        >
          <div className="cp-body">
            <label>
              Coverage date (UTC)
              <input type="date" value={date} onChange={(e) => when(e.target.value)} />
            </label>
            <small>
              The date selects ownership and reported activity. Plans, simulations and workflow links
              reflect the current workspace.
            </small>
            {!date ? (
              <p>Choose a date.</p>
            ) : data === null ? (
              <p role="alert">Coverage unavailable. Reopen to retry.</p>
            ) : loading ? (
              <p role="status">Checking coverage…</p>
            ) : null}
            {data && (
              <div hidden={loading}>
                <Filters
                  data={data}
                  selection={selection}
                  go={(company, id) => {
                    show(false)
                    go(company, id)
                  }}
                />
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
