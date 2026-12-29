import { startSummary } from '../domain/workflow-start'
import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Blueprint, ProcessNode } from '../domain/contracts'
import { initialLinks, inspectLinks, type Links, type MapView } from '../domain/step-map'
import { requestJson } from '../ui/workbench'
import { Modal, nodeKinds, KindIcon } from '../ui/Controls'
import './ChangePlans.css'

function describe(b: Blueprint, n: ProcessNode) {
  return (
    <>
      <strong>{n.label}</strong>
      <p>
        <KindIcon kind={n.kind} size={14}/> {nodeKinds[n.kind].label} · {n.lane}
      </p>
      <p>{n.description}</p>
      {n.kind === 'trigger' && <p>{n.startPlan ? 'Proposed start · ' + startSummary(n.startPlan) : 'Manual rehearsal'}</p>}
      {n.kind==='agent' && <details key={JSON.stringify([b.version,n.id])}>
        <summary>Agent instructions and model</summary>
        <p>Model · {!n.agentModel ? 'Not specified' :
          (n.agentModel.mode==='selected' ? n.agentModel.modelId : 'Recommended')+' · Complexity '+n.agentModel.complexity}</p>
        <p style={{whiteSpace:'pre-wrap'}}>{n.instructions || 'No instructions recorded'}</p>
      </details>}
      <small>
        Evidence ·{' '}
        {n.evidenceIds.map((id) => b.sources.find((s) => s.id === id)?.title ?? 'Missing').join(', ') ||
          'None'}
      </small>
    </>
  )
}
function catalog(b: Blueprint) {
  return b.bpc
    ? [b.bpc.bpcSequenceId, b.bpc.bpcProcess, b.bpc.bpcRelease].filter(Boolean).join(' · ')
    : 'No catalog link'
}
export function StepMap({
  process,
  blueprint,
  selected,
}: {
  process: string
  blueprint: Blueprint
  selected: string
}) {
  const [open, show] = useState(false)
  const [view, set] = useState<MapView>()
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [status, say] = useState('')
  const [reverse, flip] = useState(true)
  const [id, pick] = useState(selected)
  const [links, write] = useState<Links>([])
  const [past, back] = useState<Links[]>([])
  const [future, next] = useState<Links[]>([])
  const [reason, explain] = useState('')
  const url = '/api/step-maps/' + encodeURIComponent(process)
  const dirty = !!reason || !!past.length
  function leave() {
    return !busy && (!dirty || confirm('Discard unsaved step links and the change note?'))
  }
  async function load(from?: number, to?: number, save = false) {
    if (busy || (!save && !leave())) return
    show(true)
    wait(true)
    warn('')
    say('')
    try {
      const data = await requestJson<MapView>(
        url + (save ? '' : from ? '?from=' + from + '&to=' + to : to ? '?to=' + to : ''),
        save && view
          ? {
              method: 'POST',
              body: JSON.stringify({
                blueprint: blueprint.id,
                processVersion: view.processVersion,
                company: view.company,
                previous: view.history.length,
                from: view.before.version,
                to: view.after.version,
                links,
                reason,
              }),
            }
          : undefined,
      )
      if (data.after.id !== blueprint.id || data.versions[0] !== blueprint.version) throw Error()
      set(data)
      write(data.history[0]?.links ?? initialLinks(data.before, data.after))
      back([])
      next([])
      explain('')
      if (!save) {
        flip(true)
        pick(selected)
      } else say('Step links saved locally. The workflow is unchanged.')
    } catch {
      warn(
        'Could not confirm this comparison. Check that both revisions are available and reopen the process for the latest version.',
      )
    } finally {
      wait(false)
    }
  }
  const left = reverse ? view?.after : view?.before
  const right = reverse ? view?.before : view?.after
  const step = left?.nodes.find((n) => n.id === id) ?? left?.nodes[0]
  const picker = useRef<HTMLSelectElement>(null)
  function inspectStep(id: string, later = false) {
    flip(later)
    pick(id)
    requestAnimationFrame(() => picker.current?.focus())
  }
  const checks = useMemo(() => view && inspectLinks(view.before, view.after, links), [view, links])
  const gaps = checks?.forward.filter((x) => x.concerns.length) ?? []
  const historical = view && view.after.version !== blueprint.version
  function change(values: Links) {
    back([...past.slice(-49), links])
    next([])
    write(values)
    say('')
  }
  return (
    <>
      <button onClick={() => void load()}>Trace changes</button>
      {open &&
        createPortal(
          <div onKeyDown={(e) => e.stopPropagation()}>
            <Modal
              title="Trace changes"
              titleId="map-step"
              className="change-plans step-map"
              onClose={() => {
                if (leave()) {
                  show(false)
                  set(undefined)
                  back([])
                  next([])
                  explain('')
                }
              }}
            >
              <div className="cp-body">
                {busy && <p role="status">Checking revisions…</p>}
                {error && <p role="alert">{error}</p>}
                {view && left && right && step && checks && (
                  <fieldset disabled={busy}>
                    <legend>{blueprint.name} · Local comparison</legend>
                    <div className="cp-row">
                      <label>
                        Earlier design
                        <select
                          value={view.before.version}
                          onChange={(e) => void load(Number(e.target.value), view.after.version)}
                        >
                          {view.versions
                            .filter((v) => v < view.after.version)
                            .map((v) => (
                              <option key={v} value={v}>
                                v{v}
                              </option>
                            ))}
                        </select>
                        <small>{catalog(view.before)}</small>
                      </label>
                      <label>
                        Later design
                        <select
                          value={view.after.version}
                          onChange={(e) => void load(undefined, Number(e.target.value))}
                        >
                          {view.versions.slice(0, -1).map((v) => (
                            <option key={v} value={v}>
                              v{v}
                            </option>
                          ))}
                        </select>
                        <small>{catalog(view.after)}</small>
                      </label>
                    </div>
                    <p>
                      {historical
                        ? 'Historical comparison · Read only'
                        : view.history.length
                          ? 'Saved mapping v' + view.history.length
                          : 'Suggested links match step IDs. Review them before saving.'}
                    </p>
                    {checks.forward.some(row => row.bypass) && (
                      <section aria-label="Routes to review">
                        <strong>Routes without a mapped control</strong>
                        <p>Check the links first. An unlinked review may still be present on the path. This comparison follows diagram arrows without evaluating branch conditions or live runs.</p>
                        {checks.forward.map(({step: control, bypass}) => bypass && (
                          <details key={control.id}>
                            <summary>Without {control.label} · {bypass.count} affected {bypass.count === 1 ? 'step' : 'steps'}</summary>
                            <p>Shortest example in v{view.after.version}</p>
                            <ol>
                              {bypass.steps.map(n => (
                                <li key={n.id}>{n.branch && <strong>{n.branch} → </strong>}{n.label}</li>
                              ))}
                            </ol>
                            <button className="button button-secondary" onClick={() => inspectStep(control.id)}>
                              Review links for {control.label}
                            </button>
                          </details>
                        ))}
                      </section>
                    )}
                    <details>
                      <summary>
                        Earlier steps to check · {gaps.length} · Later steps without a source ·{' '}
                        {checks.added.length}
                      </summary>
                      {gaps.map(({ step: n, concerns }) => (
                        <button
                          className="button button-secondary"
                          key={n.id}
                          onClick={() => inspectStep(n.id)}
                        >
                          {n.label} · {concerns.join(' · ')}
                        </button>
                      ))}
                      {checks.added.map((n) => (
                        <button
                          key={n.id}
                          className="button button-secondary"
                          onClick={() => inspectStep(n.id, true)}
                        >
                          New or unlinked · {n.label}
                        </button>
                      ))}
                      <p>
                        Check each linked agent’s instructions, model and permissions. Review evidence for every successor control. Saving links does not
                        resolve control gaps or authorize deployment.
                      </p>
                    </details>
                    <div className="cp-actions">
                      <button
                        className="button button-secondary"
                        onClick={() => {
                          const related = links.find((l) => (reverse ? l.to : l.from) === step.id)
                          pick(related ? (reverse ? related.from : related.to) : right.nodes[0].id)
                          flip(!reverse)
                        }}
                      >
                        Trace from {reverse ? 'earlier' : 'later'} design
                      </button>
                      <button
                        className="button button-secondary"
                        disabled={!past.length}
                        onClick={() => {
                          next([links, ...future])
                          write(past.at(-1)!)
                          back(past.slice(0, -1))
                        }}
                      >
                        Undo link
                      </button>
                      <button
                        className="button button-secondary"
                        disabled={!future.length}
                        onClick={() => {
                          back([...past, links])
                          write(future[0])
                          next(future.slice(1))
                        }}
                      >
                        Redo link
                      </button>
                    </div>
                    <label>
                      Step in v{left.version}
                      <select ref={picker} value={step.id} onChange={(e) => pick(e.target.value)}>
                        {left.nodes.map((n, i) => (
                          <option key={n.id} value={n.id}>
                            {i + 1}. {n.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="cp-row step-map-review">
                      <div>
                        {describe(left, step)}
                        {gaps
                          .filter((g) =>
                            reverse ? g.targets.some((t) => t.id === step.id) : g.step.id === step.id,
                          )
                          .map((g) => (
                            <div key={g.step.id}>
                              <strong>Review · {g.step.label}</strong>
                              <ul>{g.concerns.map((concern,i) => <li key={i}>{concern}</li>)}</ul>
                            </div>
                          ))}
                      </div>
                      <div>
                        <strong>Related steps in v{right.version}</strong>
                        {right.nodes.map((n) => {
                          const from = reverse ? n.id : step.id,
                            to = reverse ? step.id : n.id
                          const match = (l: Links[number]) => l.from === from && l.to === to
                          return (
                            <div key={n.id}>
                              <label className="cp-check">
                                <input
                                  type="checkbox"
                                  disabled={historical}
                                  checked={links.some(match)}
                                  onChange={(e) =>
                                    change(
                                      e.target.checked
                                        ? [...links, { from, to }]
                                        : links.filter((l) => !match(l)),
                                    )
                                  }
                                />
                                {n.label}
                              </label>
                              {links.some(match) && (
                                <details>
                                  <summary>
                                    {nodeKinds[n.kind].label} · {n.lane}
                                  </summary>
                                  {describe(right, n)}
                                </details>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                    {!historical && (
                      <>
                        <label>
                          Why did the work change?
                          <input
                            maxLength={600}
                            value={reason}
                            onChange={(e) => {
                              explain(e.target.value)
                              say('')
                            }}
                          />
                        </label>
                        <button
                          className="button button-primary"
                          disabled={!reason.trim()}
                          onClick={() => void load(undefined, undefined, true)}
                        >
                          Save step links
                        </button>
                      </>
                    )}
                    <p role="status">{status}</p>
                    {!!view.history.length && (
                      <details>
                        <summary>Mapping history · {view.history.length}</summary>
                        {view.history.map((h) => (
                          <details key={h.previous}>
                            <summary>
                              v{h.previous + 1} · {h.reason}
                            </summary>
                            <p>
                              Process v{h.processVersion} · {new Date(h.recorded).toLocaleString()}
                            </p>
                            {inspectLinks(view.before, view.after, h.links, true).forward.map((x) => (
                              <p key={x.step.id}>
                                {x.step.label} → {x.targets.map((n) => n.label).join(', ') || 'Unmapped'}
                              </p>
                            ))}
                          </details>
                        ))}
                      </details>
                    )}
                  </fieldset>
                )}
              </div>
            </Modal>
          </div>,
          document.body,
        )}
    </>
  )
}
