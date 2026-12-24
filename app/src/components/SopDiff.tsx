import { useState } from 'react'
import { createPortal } from 'react-dom'
import { parseRequirementDocument } from '../domain/blueprint'
import type { Blueprint } from '../domain/contracts'
import { compareProcedure, storedProcedure, type Instruction } from '../domain/sop-diff'
import { downloadText } from '../ui/workbench'
import { Modal } from '../ui/Controls'
import './ChangePlans.css'

function Source({ step }: { step: Instruction }) {
  return (
    <div>
      {step.action} · {step.role}
      <details>
        <summary>{step.line || 'Source excerpt'}</summary>
        {step.quote}
      </details>
    </div>
  )
}
type Review = ReturnType<typeof compareProcedure> & { filename: string; text: string }
export function SopDiff({ model }: { model: Blueprint }) {
  const saved = storedProcedure(model)
  const [open, show] = useState(false)
  const [view, set] = useState<Review>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [decisions, record] = useState<
    Record<string, { match?: string; choice?: string; note?: string }>
  >({})
  const [changes, filter] = useState(true)
  const [dirty, mark] = useState(false)
  if (!saved) return null
  function leave() {
    return !dirty || confirm('Discard your review notes? Download a copy first to keep them.')
  }
  async function read(file: File) {
    wait(true)
    warn('')
    set(undefined)
    record({})
    mark(false)
    filter(true)
    try {
      if (file.size > 800000 && !/\.(docx|pdf)$/i.test(file.name))
        throw Error('Choose a smaller text document.')
      const binary = /\.(docx|pdf)$/i.test(file.name)
        ? await (await import('./SourcesDrawer')).extractBinaryRequirementFile(file)
        : undefined
      const text = binary?.text ?? (await file.text())
      const incoming = parseRequirementDocument(file.name, text, binary?.structure)
      set({ ...compareProcedure(model, incoming), filename: file.name, text })
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not read the procedure.')
    } finally {
      wait(false)
    }
  }
  const linked = new Set(Object.values(decisions).map((d) => d.match))
  const visible = view?.rows.filter(
    (r) => !changes || !r.match || r.moved || r.localChange || r.match.quote !== r.old.quote,
  )
  function download() {
    if (!view || !saved) return
    downloadText(
      'procedure-review.json',
      JSON.stringify(
        {
          status: 'Local review only',
          reviewedAt: new Date().toISOString(),
          blueprint: model.name,
          version: model.version,
          source: saved.title,
          incoming: view.filename,
          rows: view.rows.map(({ old, design, match, moved }) => ({
            old,
            design,
            incoming: match ?? view.next.find((x) => x.id === decisions[old.id]?.match),
            exactActionAndRole: !!match,
            moved,
            decision: decisions[old.id]?.choice || 'Undecided',
            note: decisions[old.id]?.note,
          })),
          unpaired: view.unlinked.filter((x) => !linked.has(x.id)),
        },
        null,
        2,
      ),
    )
  }
  return (
    <>
      <button type="button" onClick={() => show(true)}>
        Compare SOP
      </button>
      {open &&
        createPortal(
          <div onKeyDown={(e) => e.stopPropagation()}>
            <Modal
              title="Compare SOP"
              titleId="compare-sop"
              className="change-plans sop-review"
              onClose={() => {
                if (!busy && leave()) {
                  show(false)
                  set(undefined)
                  record({})
                  mark(false)
                  warn('')
                }
              }}
            >
              <div className="cp-body">
                <p>
                  Compare a new procedure with {saved.title} and your saved design (v{model.version}).
                  Your design stays unchanged. Review notes last until you close this window.
                </p>
                <label>
                  Revised procedure
                  <input
                    type="file"
                    disabled={busy}
                    accept=".docx,.pdf,.txt,.md"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file && leave()) void read(file)
                    }}
                  />
                </label>
                {busy && <p role="status">Reading locally…</p>}
                {error && <p role="alert">{error}</p>}
                {view && (
                  <>
                    <p role="status">
                      {view.filename} · {view.rows.filter((r) => r.match).length} of {view.rows.length}{' '}
                      original steps matched by unique action and role.
                    </p>
                    <p>
                      Check the full text for policies, approvals and other context outside extracted
                      steps. Matches cannot verify controls or routes.
                    </p>
                    <details>
                      <summary>Saved procedure</summary>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{saved.text}</div>
                    </details>
                    <details>
                      <summary>New procedure</summary>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{view.text}</div>
                    </details>
                    {view.unlinked.length > 0 && (
                      <details open>
                        <summary>New or unmatched instructions ({view.unlinked.length})</summary>
                        <ol>
                          {view.unlinked.map((x) => (
                            <li key={x.id}>
                              <Source step={x} />
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                    <label className="cp-check">
                      <input
                        type="checkbox"
                        checked={changes}
                        onChange={(e) => filter(e.target.checked)}
                      />
                      Only show differences
                    </label>
                    {!visible?.length && (
                      <p>No differences in the matched steps. Check any unmatched instructions above.</p>
                    )}
                    {visible?.map(({ old, design, localChange, match, moved }) => {
                      const d = decisions[old.id] ?? {}
                      function change(value: typeof d) {
                        mark(true)
                        record({ ...decisions, [old.id]: value })
                      }
                      const proposal = match ?? view.next.find((x) => x.id === d.match)
                      return (
                        <div key={old.id} className="cp-row" data-local={localChange}>
                          <div>
                            <strong>Original · {old.id}</strong>
                            <Source step={old} />
                            <h3>
                              {!design
                                ? 'No verified local link'
                                : localChange
                                  ? 'Local edit'
                                  : 'Saved design'}
                            </h3>
                            {design && (
                              <p>
                                {design.action} · {design.role}
                              </p>
                            )}
                          </div>
                          <fieldset>
                            <legend>
                              {match
                                ? moved
                                  ? 'Position changed'
                                  : 'Same action and role'
                                : 'Check for a change or removal'}
                            </legend>
                            {!match && (
                              <label>
                                Compare with
                                <select
                                  value={d.match ?? ''}
                                  onChange={(e) => {
                                    if (
                                      !(d.note || d.choice) ||
                                      confirm('Clear the decision and note for this step?')
                                    )
                                      change({ match: e.target.value })
                                  }}
                                >
                                  <option value="">No link selected</option>
                                  {view.unlinked.map((x) => (
                                    <option
                                      key={x.id}
                                      value={x.id}
                                      disabled={d.match !== x.id && linked.has(x.id)}
                                    >
                                      {x.id} · {x.action}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            {proposal && <Source step={proposal} />}
                            <label>
                              Recommendation
                              <select
                                value={d.choice ?? ''}
                                onChange={(e) => change({ ...d, choice: e.target.value })}
                              >
                                {[
                                  '',
                                  'Keep local exception',
                                  'Correct the procedure',
                                  'Redesign this step',
                                  'Ask the owner',
                                ].map((s) => (
                                  <option key={s} value={s}>
                                    {s || 'Undecided'}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Reason
                              <input
                                maxLength={500}
                                value={d.note ?? ''}
                                onChange={(e) => change({ ...d, note: e.target.value })}
                              />
                            </label>
                          </fieldset>
                        </div>
                      )
                    })}
                    <p>The local file includes source excerpts and review notes. Keep it private.</p>
                    <button className="button button-secondary" onClick={download}>
                      Download review
                    </button>
                  </>
                )}
              </div>
            </Modal>
          </div>,
          document.body,
        )}
    </>
  )
}
