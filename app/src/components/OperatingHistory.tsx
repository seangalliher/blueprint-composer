import { useState } from 'react'
import { SupportingVersions, VersionFields } from './SupportingVersions'
import { operatingInput } from '../domain/operating-history'
import { OperatingImpact } from './OperatingImpact'
import { ProcessComponents } from './ProcessComponents'
import { ReportDesign } from './ReportedDesign'
import { reportScale, reportTimeline } from '../domain/report-timeline'
import type { ChangeView, PlanCommand } from '../domain/company-change'
import { asOf, fieldValue, type Report, processComparison, type ProcessScope } from '../domain/operating-history'
import { requestJson } from '../ui/workbench'

function Observation({ report: r }: { report: Report }) {
  return (
    <div>
      <strong>
        {r.target} · Process v{r.version} · Blueprint v{r.revision}
      </strong>
      <p>
        {r.owner} · Reviewer {r.reviewer} · {r.control}
      </p>
      <small>
        {r.start} to {r.end} UTC · {r.reference} · Recorded {new Date(r.recorded).toLocaleString()}
      </small>
      {r.supportingVersions && <SupportingVersions entries={r.supportingVersions}/>}
    </div>
  )
}

function ReportScrubber({ history, date, when }: {
  history: Report[]
  date: string
  when: (day: string) => void
}) {
  const scale = reportScale(history)
  if (!scale || !scale.last || !date) return null
  const { first, last, bands, offset, dateAt } = scale
  const index = offset(date)
  const outside = index < 0 || index > last
  const covered = bands.some((b) => index >= b.start && index <= b.end)
  return (
    <div className="report-scrubber">
      {outside ? (
        <button type="button" className="button button-secondary" onClick={() => when(dateAt(index < 0 ? 0 : bands.at(-1)!.end))}>
          {index < 0 ? 'Go to first reported day' : 'Go to last reported day'}
        </button>
      ) : (
        <label>
          Browse operating days (UTC)
          <span aria-hidden="true" className="report-day">{date} · {covered ? 'Reported work' : 'No confirmed work'}</span>
          <input
            type="range"
            min={0}
            max={last}
            value={index}
            aria-valuetext={date + (covered ? ' · Reported work' : ' · No confirmed work')}
            onChange={(event) => when(dateAt(event.target.valueAsNumber))}
          />
        </label>
      )}
      <div className="report-track" aria-hidden="true">
        {bands.map((b) => (
          <span key={b.start} style={{ left: (100 * b.start) / (last + 1) + '%', width: (100 * (b.end + 1 - b.start)) / (last + 1) + '%' }} />
        ))}
        {!outside && <i style={{ left: (100 * (index + 0.5)) / (last + 1) + '%' }} />}
      </div>
      <div className="report-axis"><span>{first}</span><span>{dateAt(last)}</span></div>
      <small>Solid bars show days with at least one reported assignment. Gaps are unknown.</small>
    </div>
  )
}

type Propose = (command: Extract<PlanCommand,{action:'history'|'copy'}>) => void
type OpenPlan = (id:string)=>void

function Timeline({
  data,
  propose,
  openPlan,
  company,
  reports,
  date,
  when,
  today,
}: {
  data: ChangeView
  propose: Propose
  openPlan: OpenPlan
  company: string
  reports: Report[]
  date: string
  when: (day: string) => void
  today: string
}) {
  const [cutoff, limit] = useState(today)
  const [compare, setCompare] = useState('')
  const timeline = reportTimeline(company, reports, date, cutoff > today ? '' : cutoff, compare)
  const { previous, next, entries, history } = timeline
  const invalid = compare && compare >= date
  return (
    <section className="owner-timeline" aria-label="Manual work timeline">
      <p>
        Follow changes in reported manual work. A gap means we lack confirmation for that day. The company
        heading shows its current name.
      </p>
      <ReportScrubber history={history} date={date} when={when} />
      <div className="cp-actions">
        <button
          type="button"
          className="button button-secondary"
          disabled={!previous}
          onClick={() => when(previous!)}
        >
          Previous change
        </button>
        <button
          type="button"
          className="button button-secondary"
          disabled={!next}
          onClick={() => when(next!)}
        >
          Next change
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => {
            when(today)
            limit(today)
            setCompare('')
          }}
        >
          Return to today
        </button>
        {date && next && (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setCompare(date)
              when(next)
            }}
          >
            Compare with next change
          </button>
        )}
      </div>
      <div className="timeline-dates">
        <label>
          Reports recorded through (UTC)
          <input type="date" max={today} value={cutoff} onChange={(e) => limit(e.target.value)} />
        </label>
        <label>
          Compare with earlier day (UTC)
          <input type="date" value={compare} onChange={(e) => setCompare(e.target.value)} />
        </label>
      </div>
      {!date || !cutoff || cutoff > today ? (
        <p role="status">Choose an operating day and a reporting cutoff through today.</p>
      ) : (
        <>
          <p role="status">
            {invalid
              ? 'Choose a comparison day before the operating date.'
              : entries.length
                ? date +
                  ' · ' +
                  entries.filter((e) => e.after).length +
                  ' confirmed assignments' +
                  (compare
                    ? ' · ' +
                      entries.filter((e) => e.change !== 'Same report').length +
                      ' changes since ' +
                      compare
                    : '')
                : 'No confirmed work on the selected dates.'}
          </p>
          {!invalid &&
            entries.map(({ key, before, after, change }) => {
              const r = (after ?? before)!
              const selection = {date,cutoff,compare,before:before?.previous,after:after?.previous}
              const body = JSON.stringify(selection)
              function offer(side:'before'|'after',report?:Report) {
                if(!report) return null
                const day=side==='before'?compare:date
                const existing=data.plans.find(p=>p.reported?.previous===report.previous)
                if(existing) return <p key={side}>Saved plan for this report · {existing.name}</p>
                if(data.plans.length>=30) return <p key={side}>Discard an unused plan to make room for another.</p>
                if(!data.source.processes.some(p=>p.source===report.process && p.blueprint===report.blueprint))
                  return <p key={side}>This blueprint is no longer assigned to this process.</p>
                return <button key={side} type="button" className="button button-secondary"
                  onClick={()=>propose({action:'history',side,selection,process:report.process,
                    fingerprint:data.fingerprint,reports:data.reports.length,
                    name:('Roles from '+day+' · '+report.target+' · '+report.name).slice(0,160)})}>
                  Draft roles from {day}
                </button>
              }
              return (
                <article key={key} className="operating-process">
                  <h4>
                    {r.name} · {r.target}
                  </h4>
                  <strong>{change}</strong>
                  <div className="timeline-dates">
                    {compare && (
                      <div>
                        <p>{compare}</p>
                        {before ? (
                          <>
                            <p>{before.name}</p>
                            <Observation report={before} />
                          </>
                        ) : (
                          <p>Unknown</p>
                        )}
                      </div>
                    )}
                    <div>
                      <p>{date}</p>
                      {after ? <Observation report={after} /> : <p>Unknown</p>}
                    </div>
                  </div>
                  <OperatingImpact key={'impact'+company+body} selection={selection} report={r} today={today} data={data} propose={propose} openPlan={openPlan}/>
                  <ReportDesign key={company+body} company={company} body={body} date={date} compare={compare}>
                    <details>
                      <summary>Use earlier responsibilities</summary>
                      <p>Save a local plan for {data.source.name}. Start with the reported owner, reviewer and matching step roles.
                        Current policies, agent assignments and workflows stay in place. Nothing is deployed.</p>
                      <div className="cp-actions">
                        {offer('before',before)}
                        {offer('after',after)}
                      </div>
                    </details>
                  </ReportDesign>
                </article>
              )
            })}
          <details>
            <summary>Reports by first confirmed day · {history.length}</summary>
            <p>
              Jump between first confirmed days and the day after each report ends. Later reports take
              precedence for overlapping days at the same site.
            </p>
            <ol>
              {history.map((r) => (
                <li key={r.previous}>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => {
                      when(r.start)
                      setCompare('')
                    }}
                  >
                    {r.start} · {r.name} · {r.target}
                  </button>
                  <Observation report={r} />
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
    </section>
  )
}

export function OperatingHistory({
  propose,
  openPlan,
  scope,
  edit,
  data,
  saved,
  mark,
  wait,
  busy,
  back,
}: {
  propose: Propose
  openPlan: OpenPlan
  scope?: ProcessScope
  edit?: (step?:string)=>void
  data: ChangeView
  saved: (v: ChangeView) => void
  mark: (v: boolean) => void
  wait: (v: boolean) => void
  busy: boolean
  back: () => void
}) {
  const comparison=scope ? processComparison(data,scope) : data
  const { source, plans, reports } = comparison ?? data
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [date, when] = useState(today)
  const [mode, show] = useState(scope?'Compare':'As-is')
  const [planId, select] = useState(plans[0]?.id)
  const [processId, pick] = useState(source.processes[0]?.source)
  const [status, say] = useState('')
  const [confirmed, confirm] = useState(false)
  const [adding, add] = useState(false)
  const plan = plans.find((p) => p.id === planId)
  const process = source.processes.find((p) => p.source === processId)
  const view = asOf(source, plans, reports, date)
  const ids = new Map(
    [...source.processes, ...(plan?.baseline.processes ?? [])].map((p) => [p.source, p.name]),
  )
  for (const r of view.active) if (!ids.has(r.process)) ids.set(r.process, r.name)
  if(!comparison) return <p role="alert">The selected revision changed. Refresh the company before comparing.</p>
  const header = (
    <>
      <div className={scope?'cp-scope':undefined}>
        <button type="button" className="button button-secondary" onClick={back}>
          Back to plans
        </button>
        <h3>{scope?process?.name:'What’s running?'}</h3>
        {scope && <small>Current design · Process v{scope.version} · Blueprint v{scope.revision}</small>}
      </div>
      {scope?<p>Owner reports cover manual work at the named sites only. Proposals show planned changes.</p>:<p>
        Owner reports cover manual work at named sites or teams. Coverage elsewhere is unknown. Plans show
        saved proposals, including undated drafts.
      </p>}
      <div className={scope?'cp-scope':undefined}>
      <div className="cp-actions">
        {['As-is', 'To-be', 'Compare', 'Timeline'].map((m) => (
          <button
            key={m}
            className={mode === m ? 'button button-primary' : 'button button-secondary'}
            disabled={m === 'Timeline' && adding}
            aria-pressed={mode === m}
            onClick={() => show(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <label>
        Operating date (UTC)
        <input type="date" value={date} onChange={(e) => when(e.target.value)} />
      </label>
      </div>
    </>
  )
  if (mode === 'Timeline')
    return <>
      {header}
      <Timeline data={data} propose={propose} openPlan={openPlan} company={source.source} reports={reports} date={date} when={when} today={today} />
    </>
  return (
    <>
      {header}
      {date && !scope && (
        <p role="status">
          {view.total} distinct {view.total === 1 ? 'process' : 'processes'} · {view.operating} with
          reports · {view.unknown} unknown · {view.proposed} across all plans
        </p>
      )}
      {mode !== 'As-is' &&
        (plan ? (
          <>
            <div className={scope?'cp-scope':undefined}>
            <label>
              Compare with plan
              <select value={plan.id} onChange={(e) => select(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · v{p.version}
                  </option>
                ))}
              </select>
            </label>
            {scope && <small>{plan.reviewedBy?'Review recorded by '+plan.reviewedBy:'Draft proposal'} · Deployment unverified</small>}
            </div>
            {plan.schedule ? (
              <p>
                {plan.schedule.owner} · Planned {plan.schedule.start} to {plan.schedule.end} ·{' '}
                {date && date >= plan.schedule.start && date <= plan.schedule.end
                  ? 'Within planned period'
                  : 'Outside planned period'}
              </p>
            ) : (
              !scope && <p>No planned dates</p>
            )}
            {plan.fingerprint !== data.fingerprint && (
              <p>Source changed. Showing the saved proposal before any update.</p>
            )}
            {!scope && <p>
              Proposed invoice tolerance ·{' '}
              {plan.edits.find((e) => e.key === 'tolerance')?.value ||
                plan.baseline.fields.find((f) => f.key === 'tolerance')?.value ||
                'Unknown'}
            </p>}
          </>
        ) : (
          <p>Create a change plan to compare proposed work.</p>
        ))}
      {date &&
        Array.from(ids, ([id, name]) => {
          const records = view.active.filter((r) => r.process === id)
          const p = plan?.baseline.processes.find((p) => p.source === id)
          const current = source.processes.find((p) => p.source === id)
          return (
            <article key={id} className="operating-process">
              {!scope && <h4>{name}</h4>}
              <div className={mode === 'Compare' ? 'cp-row' : ''}>
                {mode !== 'To-be' && (
                  <div>
                    <strong>As-is · Manual work</strong>
                    {!records.length && <p>Unknown for this date</p>}
                    {records.map((r) => (
                      <div key={r.previous}>
                        <Observation report={r} />
                        {scope && p && mode==='Compare' && <p>{r.version===p.version && r.blueprint===p.blueprint && r.revision===p.revision
                          ? 'Same revision as the proposal baseline.' : 'Different revision from the proposal baseline. Review the design before applying changes.'}</p>}
                        {(!current ||
                          current.version !== r.version ||
                          current.blueprint !== r.blueprint ||
                          current.revision !== r.revision) && <p>Earlier design · Check revision</p>}
                        {mode === 'Compare' && p && (
                          <p>
                            {r.owner === fieldValue(p, 'owner', plan)
                              ? 'Owner retained'
                              : 'Owner changed'}{' '}
                            ·{' '}
                            {r.reviewer === fieldValue(p, 'reviewer', plan)
                              ? 'Reviewer retained'
                              : 'Reviewer changed'}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {mode !== 'As-is' && (
                  <div>
                    <strong>To-be · {plan?.name}</strong>
                    {p ? (
                      <>
                        <p>
                          Based on process v{p.version} · Blueprint v{p.revision}
                        </p>
                        <p>
                          {fieldValue(p, 'owner', plan)} · Reviewer {fieldValue(p, 'reviewer', plan)}
                        </p>
                        {scope && plan && <details><summary>Proposed changes to this process</summary>
                          {p.fields.some(f=>plan.edits.some(e=>e.key===f.key && e.value!==f.value)) ?
                            <ul>{p.fields.map(f=>{
                              const change=plan.edits.find(e=>e.key===f.key)
                              return change && change.value!==f.value && <li key={f.key}>{f.label} · {f.value || 'Not set'} → {change.value}</li>
                            })}</ul> : <p>No process overrides.</p>}
                          <small>Compared with the saved design. These values are not operating measurements.</small>
                        </details>}
                        <p>
                          Estimated per case · {fieldValue(p, 'minutes', plan)} human minutes ·{' '}
                          {fieldValue(p, 'credits', plan)} credits
                        </p>
                      </>
                    ) : (
                      <p>Outside this plan</p>
                    )}
                  </div>
                )}
              </div>
            </article>
          )
        })}
      {scope && date && !adding && <ProcessComponents inspect={edit} scope={scope} date={date} mode={mode} plan={plan}
        key={JSON.stringify([scope.company,scope.source,scope.blueprint,scope.version,scope.revision,reports.length])}/>}
      {edit && !adding && <div className="cp-actions">
        <button type="button" className="button button-secondary" onClick={()=>edit()}>Open current blueprint</button>
        <small>Review and edit the current design. Plan changes stay separate.</small>
      </div>}
      <details>
        <summary>All owner reports · {reports.length}</summary>
        {reports
          .slice()
          .reverse()
          .map((r) => (
            <article key={r.previous}>
              <h4>{r.name}</h4>
              <Observation report={r} />
            </article>
          ))}
      </details>
      <p role="status">{status}</p>
      {process && !adding && (
        <button
          className="button button-primary"
          onClick={() => {
            add(true)
            say('')
          }}
        >
          Record manual work
        </button>
      )}
      {process && adding && (
        <form
          onChange={(e) => {
            mark(true)
            if (!(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) confirm(false)
          }}
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy || !confirmed) return
            const form = new FormData(e.currentTarget)
            const versions = form.getAll('automationType').map((kind,i)=>({
              kind,name:form.getAll('automationName')[i],version:form.getAll('automationVersion')[i],
            }))
            const supportingVersions = operatingInput.shape.supportingVersions.safeParse(versions.length?versions:undefined)
            if (!supportingVersions.success) {
              say('Enter a name and version for each component. List each agent or workflow only once.')
              return
            }
            for(const key of ['automationType','automationName','automationVersion'])form.delete(key)
            const values = Object.fromEntries(form)
            if (String(values.end) < String(values.start)) {
              say('The last confirmed day must be on or after the first day.')
              return
            }
            if (String(values.owner).trim() !== fieldValue(process,'owner').trim()) {
              say('Enter the process owner role exactly as shown.')
              return
            }
            wait(true)
            try {
              const view = await requestJson<ChangeView>(
                '/api/company-changes/' + source.source + '/manual',
                {
                  method: 'POST',
                  body: JSON.stringify({
                    ...values,
                    supportingVersions: supportingVersions.data,
                    process: process.source,
                    confirmed: true,
                    fingerprint: data.fingerprint,
                    previous: data.reports.length,
                  }),
                },
              )
              saved(view)
              when(String(values.end))
              show('As-is')
              confirm(false)
              add(false)
              mark(false)
              say('Owner report saved locally.')
            } catch {
              say(
                'Could not confirm this report. Check dates and owner, then reopen to check for changes.',
              )
            } finally {
              wait(false)
            }
          }}
        >
          <label>
            Manual process
            <select value={process.source} onChange={(e) => {
              const draft = new FormData(e.currentTarget.form!)
              if (Array.from(draft.values()).some(Boolean) && !window.confirm('Discard this report and switch processes?')) return
              pick(e.target.value)
            }}>
              {source.processes.map((p) => (
                <option value={p.source} key={p.source}>
                  {p.name} · v{p.version}
                </option>
              ))}
            </select>
          </label>
          <div key={process.source}>
            <p>
              Blueprint v{process.revision} · Reviewer {fieldValue(process, 'reviewer')}
            </p>
            <label>
              Site or team
              <input name="target" required maxLength={160} />
            </label>
            <label>
              First confirmed day (UTC)
              <input type="date" name="start" required max={today} />
            </label>
            <label>
              Last confirmed day (UTC)
              <input type="date" name="end" required max={today} />
            </label>
            <label>
              Control in use
              <input name="control" required maxLength={600} />
            </label>
            <label>
              Source reference
              <input name="reference" required maxLength={160} />
            </label>
            <VersionFields changed={()=>{mark(true);confirm(false)}}/>
            <label>
              Confirm owner role · {fieldValue(process, 'owner')}
              <input name="owner" required maxLength={160} />
            </label>
            <p>
              Use a reference without personal data. A newer report for the same team takes precedence on
              overlapping dates.
            </p>
            <label className="cp-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
                required
              />
              The owner confirmed this revision, reviewer and control for these dates.
            </label>
            <button className="button button-primary">Save owner report</button>
          </div>
        </form>
      )}
    </>
  )
}
