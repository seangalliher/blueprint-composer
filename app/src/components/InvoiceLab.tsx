import { useState, useEffect, useMemo } from 'react'
import { receiptReference } from '../domain/receipt-pattern'
import { GitCompare, Pause, Play, RotateCcw } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Collection } from '../domain/collections'
import { modes, roles, replayRoles, delta, controlLoss, fork, type Mode } from '../domain/invoice-redesign'
import { replay, cases, defaults, type Scenario } from '../domain/invoice-replay'
import { requestJson } from '../ui/workbench'
import { Modal } from '../ui/Controls'
import { LayerContext } from './MapLayers'
import { LaneBoard } from './LaneBoard'
import './InvoiceLab.css'
import { ImprovementJournal } from './ImprovementJournal'
import type { Feedback } from '../domain/improvements'
import { RedesignTrace } from './RedesignTrace'
import { starterFor, starterSettings } from '../domain/industry-starters'
import { generateExamples, route } from '../domain/invoice-examples'
import { InvoiceExamples } from './InvoiceExamples'
import { InvoiceEconomics } from './InvoiceEconomics'

type Props = {
  company: string
  b: Blueprint
  p: ManagedProcess
  c?: Collection
  sample: boolean
  shared: boolean
  onSaved: (b: Blueprint) => void
}
export function InvoiceLab(props: Props) {
  const { b, c } = props
  const [open, show] = useState(false)
  const reference = useMemo(() => receiptReference(b, c), [b, c])
  if (!reference && !replayRoles(b, c) && !b.nodes.some((n) => n.id === 'early-gate')) {
    if (!roles(b, c)) return null
    return <small>Invoice simulation unavailable. This design uses different steps or routes. Review the process map before comparing outcomes.</small>
  }
  return (
    <>
      <button onClick={() => show(true)}>
        <GitCompare />
        Compare
      </button>
      {open && <Lab {...props} reference={reference?.seed} c={reference?.collection ?? c} close={() => show(false)} />}
    </>
  )
}
function Lab({ company, b, c, p, sample, shared, reference, onSaved, close }: Props & { reference?: Blueprint; close: () => void }) {
  const [feedback, attach] = useState<Feedback>()
  function stage(f?: Feedback) {
    attach(f)
    review(false)
    sign('')
    if (f) {
      choose('Prevention')
      reset()
    }
  }
  const [costing, costView] = useState(false)
  const [mode, choose] = useState<Mode>('Prevention')
  const [scenario, scenarioTo] = useState<Scenario>('Short receipt')
  const initial = starterSettings(starterFor(c?.id) ?? 'Manufacturing')
  const [examples, loadExamples] = useState(() => generateExamples(initial))
  const row = examples.rows.find(r => route(r) === scenario)!
  const [options, set] = useState(defaults)
  const [cursor, seek] = useState(0)
  const [playing, play] = useState(false)
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const [reviewed, review] = useState(false)
  const [owner, sign] = useState('')
  const [base, pin] = useState<Blueprint | undefined>(() => reference ?? (replayRoles(b, c) ? b : undefined))
  useEffect(() => {
    if (base) return
    let active = true
    requestJson<{ snapshot: Blueprint; changeReason: string }>(
      '/api/blueprints/' + encodeURIComponent(b.id) + '/revisions/' + b.version,
    )
      .then(async (rev) => {
        if (!rev.changeReason.startsWith('Owner review recorded · Prevention · ')) throw Error()
        const prior = await requestJson<{ snapshot: Blueprint }>(
          '/api/blueprints/' + encodeURIComponent(b.id) + '/revisions/' + (b.version - 1),
        )
        if (!replayRoles(prior.snapshot, c)) throw Error()
        if (active) pin(prior.snapshot)
      })
      .catch(() => {
        if (active)
          warn('This revision has changed. Open the revision history to inspect the original design.')
      })
    return () => {
      active = false
    }
  }, [b, c, base])
  const all = base
    ? modes.map((name) => ({
        name,
        design: fork(base, name, c),
        frames: replay(base, name, route(row), options, c, {
          ordered: row.order.quantity, received: row.receipt?.quantity ?? 0,
        }),
      }))
    : []
  const selected = all.find((x) => x.name === mode)
  const frames = selected?.frames ?? []
  const last = frames.length - 1
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (cursor >= last) play(false)
      else seek(cursor + 1)
    }, 1400)
    return () => clearTimeout(timer)
  }, [cursor, last, playing])
  function reset() {
    seek(0)
    play(false)
  }
  const frame = frames[cursor]
  const restore = base?.version !== b.version
  const losses = base && selected ? controlLoss(base, selected.design, c) : []
  const canReview =
    !reference &&
    !sample &&
    !shared &&
    ((restore && mode === 'Assisted') || (!restore && mode === 'Prevention')) &&
    !losses.length
  async function save() {
    if (!canReview || !reviewed || owner.trim() !== p.ownerRole || busy) return
    lock(true)
    try {
      const saved = await requestJson<Blueprint>('/api/invoice-design', {
        method: 'POST',
        body: JSON.stringify({
          processId: p.id,
          processVersion: p.version,
          blueprintId: b.id,
          version: b.version,
          owner,
          reviewed,
          feedback,
          choice: restore ? 'Restore' : 'Prevention',
        }),
      })
      onSaved(saved)
      close()
    } catch {
      warn('Could not confirm the revision. Refresh and check the design before retrying.')
    } finally {
      lock(false)
    }
  }
  return (
    <Modal
      title="Invoice design lab"
      className="invoice-lab"
      titleId="invoice-compare"
      onKeyDown={(e) => e.stopPropagation()}
      onClose={() => {
        if (!busy) close()
      }}
    >
      {error && <p role="alert">{error}</p>}
      {base && frame && selected && (
        <>
          {reference && <p><strong>Reusable receipt check · Local draft v{b.version}</strong><br/>
            Prevention shows the imported routing. Manual and Assisted use the public invoice example.
            These are simulations. The original company’s cases and history are private.</p>}
          <div className="lab-head">
            <div>
              <strong>
                {p.name}{!reference && ' · Source v' + base.version}
              </strong>
              <small>Offline simulation · Illustrative inputs · No ERP activity</small>
            </div>
            {!reference && <button
              className="button button-secondary"
              aria-pressed={costing}
              onClick={() => {
                reset()
                costView(!costing)
              }}
            >
              {costing ? 'Case replay' : 'Monthly economics'}
            </button>}
            {!costing && (
              <label>
                Case{' '}
                <select
                  value={scenario}
                  onChange={(e) => {
                    reset()
                    scenarioTo(e.target.value as Scenario)
                  }}
                >
                  {cases.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {costing ? (
            <InvoiceEconomics
              stage={company !== 'shared' && !shared && !sample && !restore ? stage : undefined}
              company={company}
              p={p}
              key={base.id}
              scope={JSON.stringify([
                sample,
                company,
                p.id,
                p.version,
                base.id,
                base.version,
                base.createdAt,
              ])}
              base={base}
              c={c}
              sample={sample}
              mode={mode}
              choose={(next) => {
                choose(next)
                sign('')
                review(false)
              }}
            />
          ) : (
            <>
              <InvoiceExamples target={!sample && !shared && !reference && company!=='shared' ?
                {company,process:p.id,processVersion:p.version,blueprint:b.id,revision:b.version} : undefined}
                initial={initial} examples={examples} row={row} load={next => {
                reset()
                loadExamples(next)
                sign('')
                review(false)
              }}/>
              <div className="lab-variants">
                {all.map((x) => {
                  const end = x.frames.at(-1)!
                  return (
                    <button
                      key={x.name}
                      aria-pressed={mode === x.name}
                      onClick={() => {
                        choose(x.name)
                        reset()
                        sign('')
                        review(false)
                      }}
                    >
                      <strong>{x.name}</strong>
                      <span>
                        {end.minutes} min work · {end.queue} min wait · ${end.cost.toFixed(2)}
                      </span>
                      <small>{end.title}</small>
                    </button>
                  )
                })}
              </div>
              <div className="lab-controls">
                <button
                  aria-label={playing ? 'Pause replay' : 'Play replay'}
                  onClick={() => {
                    if (cursor === last) seek(0)
                    play(!playing)
                  }}
                >
                  {playing ? <Pause /> : <Play />}
                </button>
                <button aria-label="Reset replay" onClick={reset}>
                  <RotateCcw />
                </button>
                <input
                  type="range"
                  aria-label="Replay position"
                  min={0}
                  max={last}
                  value={cursor}
                  onChange={(e) => {
                    play(false)
                    seek(+e.target.value)
                  }}
                />
                <span aria-live="polite">
                  {cursor + 1}/{last + 1} · {frame.failure ? 'Control stop · ' : ''}
                  {frame.title}
                </span>
                <strong>
                  {frame.waiting} ahead · {frame.minutes + frame.queue} min · ${frame.cost.toFixed(2)}
                </strong>
              </div>
              <LayerContext.Provider value={null}>
                <LaneBoard
                  key={mode}
                  blueprint={selected.design}
                  selected={frame.id}
                  collection={mode === 'Manual' ? undefined : c}
                  select={(id) => {
                    const i = frames.findIndex((f) => f.id === id)
                    if (i >= 0) {
                      play(false)
                      seek(i)
                    }
                  }}
                />
              </LayerContext.Provider>
              <details>
                <summary>Change assumptions</summary>
                <div className="lab-input">
                  {(Object.keys(defaults) as (keyof typeof defaults)[]).map((key) => (
                    <label key={key}>
                      {
                        {
                          staff: 'Reviewers',
                          ahead: 'Cases ahead',
                          hourly: 'Labor USD/hour',
                          agentCost: 'AI USD/case',
                          preventMinutes: 'Precheck minutes',
                        }[key]
                      }
                      <input
                        type="number"
                        min={key === 'staff' ? 1 : 0}
                        max={100000}
                        step={['staff', 'ahead'].includes(key) ? 1 : 'any'}
                        value={options[key]}
                        onChange={(e) => {
                          if (e.target.value !== '' && e.target.validity.valid) {
                            reset()
                            set({ ...options, [key]: +e.target.value })
                          }
                        }}
                      />
                    </label>
                  ))}
                </div>
                <p>
                  Review takes four minutes per case. A timeout adds 60 minutes. Prechecks add work to every
                  invoice. The shortage example assumes Receiving catches a 20% shortfall before billing.
                  Estimates exclude implementation, licenses and overhead.
                </p>
              </details>
            </>
          )}
          <details>
            <summary>Redesign steps and control review</summary>
            {mode !== 'Manual' && <RedesignTrace key={mode} base={base} manual={all[0].design}
              target={selected.design} mode={mode} collection={c} scenario={scenario} />}
            <p>
              Changes from the manual example to {mode}. The assisted model uses the pinned source. Parallel
              reads require both results before continuing.
            </p>
            {delta(all[0].design, selected.design).map((d) => (
              <p key={d.id}>
                <strong>{d.change}</strong> · {d.label} <code>{d.id}</code>
              </p>
            ))}
            <p>{losses.length ? losses.join(' · ') : 'Existing control roles, evidence references and outgoing routes retained. Confirm permissions separately.'}</p>
          </details>
          {!reference && !sample && company !== 'shared' && (
            <ImprovementJournal p={p} b={b} base={base} company={company} c={c} stage={stage} />
          )}
          {feedback && (
            <div className="lab-head" role="status">
              <strong>
                {feedback.kind} ·{' '}
                {feedback.kind === 'Optimize'
                  ? feedback.trace.source +
                    ' · ' +
                    feedback.trace.records.length +
                    ' cases · ' +
                    feedback.rates.effective +
                    (feedback.share ? ' · Share pattern' : ' · Private')
                  : 'Receipt check ' + feedback.reference.slice(0, 8)}
              </strong>
              <span>Review the pinned change in Prevention before saving.</span>
              <button className="button button-secondary" onClick={() => stage()}>
                Detach
              </button>
            </div>
          )}
          {canReview ? (
            <div className="lab-review">
              <label>
                <input type="checkbox" checked={reviewed} onChange={(e) => review(e.target.checked)} /> The
                owner reviewed the role changes, receipt hold and approval controls.
              </label>
              <label>
                Confirm owner role · {p.ownerRole}
                <input value={owner} onChange={(e) => sign(e.target.value)} />
              </label>
              <button disabled={!reviewed || owner.trim() !== p.ownerRole || busy} onClick={save}>
                {restore ? 'Restore baseline' : 'Promote to local draft'}
              </button>
              <small>
                Records a local attestation. Creates a new draft revision. No deployment or authenticated
                sign-off.
              </small>
            </div>
          ) : (
            <p>
              {reference
                ? company === 'shared'
                  ? 'To copy this design, close Compare, then choose Process details → Overview → Use in a company.'
                  : 'Review the imported steps and controls in the blueprint before using this design.'
                : sample
                ? 'Sample only.'
                : shared
                  ? 'Customize for one company before promotion.'
                  : restore
                    ? 'Choose Assisted to restore the original revision.'
                    : 'Manual is illustrative. Choose Prevention to review a new local draft.'}
            </p>
          )}
        </>
      )}
    </Modal>
  )
}
