import { useEffect, useState } from 'react'
import { ChartNoAxesColumn } from 'lucide-react'
import { coverageFor, phases, reported, type Coverage } from '../domain/group-coverage'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'

function Filters({ data, go }: { data: Coverage; go: (company: string, process: string) => void }) {
  const [root, focus] = useState('')
  const [children, include] = useState(true)
  const [source, pick] = useState('')
  const [cap, choose] = useState('')
  const [component, select] = useState('')
  const [mode, show] = useState('Compare')
  const [phase, filter] = useState<keyof typeof phases>()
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
      r.components.filter((c) => !c.missing).map((c) => [c.id, r.label + ' · ' + c.name] as const),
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
          {Array.from(names, ([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <details open={cap || component ? true : undefined}>
        <summary>Filter by capability or component</summary>
        <label>
          Company capability
          <select value={cap} onChange={(e) => choose(e.target.value)}>
            <option value="">All capabilities</option>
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
                      Operator report · {c.count} cases with activity · Blueprint v{c.revision}
                    </summary>
                    <p>
                      Process v{c.version} · Service revision {c.service}
                    </p>
                    <p>
                      Environment {c.environmentId} · Workflow {c.workflowId}
                    </p>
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
                    {p.owner} · Reviewer {p.reviewer}
                    <br />
                    {p.schedule ? p.schedule.start + ' to ' + p.schedule.end : 'Undated'}
                  </p>
                ))}
              </div>
            )}
          </div>
          {r.simulations.map((s, i) => (
            <p key={i}>
              Simulation · Blueprint v{s.revision}
              {!s.current && ' · Earlier design'}
            </p>
          ))}
          {r.builds.map((b, i) => (
            <p key={i}>
              Build · {b.name} · Service revision {b.service} · Blueprint v{b.revision}
              {!b.current && ' · Earlier design'}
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
