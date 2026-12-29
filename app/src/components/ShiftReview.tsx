import type {Directory} from '../domain/companies'
import { PlantReview } from './PlantReview'
import { useState } from 'react'
import {
  compareCalendar,
  exportShift,
  hours,
  initialShift,
  profiles,
  readShift,
  sites,
  trials,
  type ShiftDesign,
  type Trial,
} from '../domain/production-calendar'
import { downloadText } from '../ui/workbench'

export function ShiftReview({companies}:{companies:Directory['companies']}) {
  const [design, set] = useState(initialShift)
  const [minutes, enter] = useState(String(initialShift.required))
  const valid = minutes === String(design.required)
  const [site, bind] = useState(0)
  const [trial, run] = useState<Trial>('short')
  const [incoming, stage] = useState<ShiftDesign>()
  const [notice, say] = useState('')
  const report = compareCalendar(design, trial, site)
  function reset(next: ShiftDesign, index = site) {
    set(next)
    enter(String(next.required))
    bind(index)
    run('repeat')
    stage(undefined)
    say('')
  }
  async function load(file: File) {
    stage(undefined)
    say('Reading shift…')
    try {
      if (file.size > 1024) throw Error()
      stage(readShift(await file.text()))
      say('')
    } catch {
      say('Invalid shift file. The current design is unchanged.')
    }
  }
  return (
    <details className="template-layers">
      <summary>Can both plants finish on time?</summary>
      <section>
        <strong>Manufacturing · Working time v1</strong>
        <p>
          Two fictional plants share a calendar. Each has one assembly station. Compare a day of work before
          committing to a delivery date.
        </p>
        <label>
          Site for exception testing
          <select value={site} onChange={(e) => reset(design, Number(e.target.value))}>
            {sites.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Planned shift
          <select
            value={design.pattern}
            onChange={(e) => reset({ ...design, pattern: e.target.value as ShiftDesign['pattern'] })}
          >
            {Object.entries(profiles).map(([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Assembly minutes per plant
          <input
            type="number"
            min={1}
            max={1440}
            value={minutes}
            aria-invalid={!valid}
            onChange={(e) => {
              const n = e.target.valueAsNumber
              if (Number.isInteger(n) && n > 0 && n <= 1440) reset({ ...design, required: n })
              else enter(e.target.value)
            }}
          />
        </label>
        {!valid && <p role="alert">Enter 1 to 1,440 whole minutes to compare or save.</p>}
        <p>
          {hours(design.pattern)} · {report.planned} minutes available per station before changes.
        </p>
        <label>
          Simulated check
          <select value={trial} onChange={(e) => run(e.target.value as Trial)}>
            {Object.entries(trials).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <div role="status" hidden={!valid} aria-atomic="true">
          <p>
            Simulation · {report.observed} · Working time available for {report.covered} of 2 sites
          </p>
          {report.rows.map((row) => (
            <section key={row.site}>
              <strong>
                {row.site} · {row.finding}
              </strong>
              <p>
                {row.source}
                {row.expiry && ' through ' + row.expiry}
              </p>
              {row.pattern ? (
                <p>
                  {hours(row.pattern)} · {row.capacity} minutes ·{' '}
                  {row.shortage ? row.shortage + ' minutes short' : 'Enough scheduled minutes'}
                </p>
              ) : (
                <p>
                  Capacity unknown.{' '}
                  {trial === 'missing'
                    ? 'Set up the shared calendar before assigning resources.'
                    : 'Restore read access and repeat the check.'}
                </p>
              )}
            </section>
          ))}
        </div>
        <p>
          Plan to produce · The production planner checks start times and resource availability. Confirm
          material delivery with the buyer before promising a date.
        </p>
        {valid && <PlantReview key={exportShift(design)} design={design} companies={companies}/>}
        <details>
          <summary>Coverage and reuse</summary>
          <p>
            Simulated working times only. Check Finance, inventory posting, sites, warehouses, resources,
            production policies and costing separately. Scheduling, overtime and ERP changes are outside this
            example.
          </p>
          <p>
            Only the planned shift and required minutes travel with the file. Site selection, local exceptions
            and simulated results stay here. Adding the industry template does not apply this shift.
          </p>
          <button
            type="button"
            disabled={!valid}
            onClick={() => downloadText('assembly-shift.json', exportShift(design))}
          >
            Save shift design
          </button>
          <label>
            Preview shift file
            <input
              type="file"
              accept=".json"
              disabled={notice === 'Reading shift…'}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void load(file)
              }}
            />
          </label>
          {notice && <p role="status">{notice}</p>}
          {incoming && (
            <>
              <p>
                Proposed · {hours(incoming.pattern)} · {incoming.required} minutes per plant. Replace the
                simulated plan and reset both sample results?
              </p>
              <button type="button" onClick={() => reset(incoming)}>
                Use shift in simulation
              </button>
              <button type="button" onClick={() => stage(undefined)}>
                Discard shift preview
              </button>
            </>
          )}
        </details>
      </section>
    </details>
  )
}
