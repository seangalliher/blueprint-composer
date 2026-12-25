import { ProcedureEvidence, EvidenceSummary } from './ProcedureEvidence'
import type { ProcedureScope, ProcedureSummary } from '../domain/procedure-events'
import { hashDecisionValue } from '../domain/decision-lab'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { parseRequirementDocument } from '../domain/blueprint'
import type { Blueprint } from '../domain/contracts'
import { compareProcedure, storedProcedure, type Instruction } from '../domain/sop-diff'
import { downloadText } from '../ui/workbench'
import { Modal, nodeKinds } from '../ui/Controls'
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
type Decision = { match?: string; choice?: string; note?: string }
function Recommendation({value:d,change}:{value:Decision;change:(value:Decision)=>void}) {
  return <>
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
  </>
}

type Review = ReturnType<typeof compareProcedure> & { filename?: string; text?: string }
export function SopDiff({ model, scope }: { model: Blueprint; scope: ProcedureScope }) {
  const [summary, report] = useState<ProcedureSummary>()
  const [provided, supply] = useState<{ source: Blueprint; digest: string }>()
  const saved = storedProcedure(provided?.source ?? model)
  const localScope = provided ? { ...scope, procedureDigest: provided.digest } : scope
  const [open, show] = useState(false)
  const [view, set] = useState<Review>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [decisions, record] = useState<
    Record<string, Decision>
  >({})
  const [changes, filter] = useState(true)
  const [dirty, mark] = useState(false)
  if (!saved && (scope.company === 'shared' || !model.nodes.some((n) => /^step-\d+$/.test(n.id))))
    return null
  function leave() {
    return !dirty || confirm('Discard your review notes? Download a copy first to keep them.')
  }
  async function read(file?: File) {
    wait(true)
    warn('')
    report(undefined)
    set(undefined)
    record({})
    mark(false)
    filter(true)
    try {
      if (!file) {
        set(compareProcedure(model, undefined, provided?.source))
        return
      }
      if (file.size > 800000 && !/\.(docx|pdf)$/i.test(file.name))
        throw Error('Choose a smaller text document.')
      const binary = /\.(docx|pdf)$/i.test(file.name)
        ? await (await import('./SourcesDrawer')).extractBinaryRequirementFile(file)
        : undefined
      const text = binary?.text ?? (await file.text())
      const incoming = parseRequirementDocument(file.name, text, binary?.structure)
      if (!saved) {
        const result = compareProcedure(model, undefined, incoming)
        const digest = await hashDecisionValue({
          text,
          steps: result.rows.map((r) => [r.old.id, r.old.action, r.old.role]),
        })
        supply({ source: incoming, digest })
        set(result)
        return
      }
      set({ ...compareProcedure(model, incoming, provided?.source), filename: file.name, text })
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not read the procedure.')
    } finally {
      wait(false)
    }
  }
  const linked = new Set(Object.values(decisions).map((d) => d.match))
  const visits = new Map(summary?.counts.map((c) => [c.step, c]))
  const visible = view?.rows.filter((r) => {
    const count = visits.get(r.old.id)
    return (
      !!(count && (count.missing || count.repeated || count.outOfOrder)) ||
      !changes ||
      !r.match ||
      r.moved ||
      r.localChange ||
      r.match.quote !== r.old.quote
    )
  })
  function download() {
    if (busy || !view || !saved) return
    downloadText(
      'procedure-review.json',
      JSON.stringify(
        {
          status: 'Local review only',
          scope: localScope,
          sourceBasis: provided ? 'Reviewer-supplied company procedure' : 'Saved evidence',
          caseSummary: summary,
          reviewedAt: new Date().toISOString(),
          blueprint: model.name,
          version: model.version,
          source: saved.title,
          incoming: view.filename,
          rows: view.rows.map(({ old, design, match, moved }) => ({
            old,
            design,
            incoming: !view.filename
              ? undefined
              : (match ?? view.next.find((x) => x.id === decisions[old.id]?.match)),
            exactActionAndRole: view.filename ? !!match : undefined,
            moved,
            decision: decisions[old.id]?.choice || 'Undecided',
            note: decisions[old.id]?.note,
          })),
          unmatchedDesignSteps: view.unmatched.map(step => ({
            ...step,
            decision: decisions['local:'+step.id]?.choice || 'Undecided',
            note: decisions['local:'+step.id]?.note,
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
                  supply(undefined)
                  report(undefined)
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
                  {saved
                    ? 'Compare ' + saved.title + ' with your saved design (v' + model.version + ').'
                    : 'Company copies omit the original document. Choose your company SOP for this review only.'}
                  {provided &&
                    ' Local steps are suggested by unique matching wording. Check roles and links yourself.'}
                  Your design stays unchanged. Review notes last until you close this window.
                </p>
                {saved && !view && (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => void read()}
                  >
                    Review saved SOP against cases
                  </button>
                )}
                <label>
                  {saved ? 'Revised procedure' : 'Company procedure'}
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
                {saved && view && (
                  <>
                    {view.filename ? (
                      <p role="status">
                        {view.filename} · {view.rows.filter((r) => r.match).length} of {view.rows.length}{' '}
                        original steps matched by unique action and role.
                      </p>
                    ) : (
                      <p role="status">Reviewing {view.rows.length} instructions</p>
                    )}
                    <p>
                      Check the full text for policies, approvals and other context outside extracted
                      steps. Matches cannot verify controls or routes.
                    </p>
                    <details>
                      <summary>{provided ? 'Company procedure' : 'Saved procedure'}</summary>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{saved.text}</div>
                    </details>
                    {view.filename && (
                      <details>
                        <summary>New procedure</summary>
                        <div style={{ whiteSpace: 'pre-wrap' }}>{view.text}</div>
                      </details>
                    )}
                    <ProcedureEvidence
                      busy={busy}
                      wait={wait}
                      scope={localScope}
                      steps={view.rows.map((r) => r.old)}
                      summary={summary}
                      change={report}
                      locked={dirty}
                    />
                    {summary && <EvidenceSummary data={summary} />}
                    {view.unmatched.length>0 && <details open>
                      <summary>Design steps without a matching SOP instruction ({view.unmatched.length})</summary>
                      <p>These steps may be local additions or have an unclear source. Check each one with its owner.</p>
                      {view.unmatched.map(step=>{
                        const key='local:'+step.id
                        return <div key={key} className="cp-row">
                          <div>
                            <strong>{step.action}</strong>
                            <p>{nodeKinds[step.kind].label} · {step.role}</p>
                            {step.follows.map((entry,i)=><p key={i}>After {entry.step}{entry.branch && ' · '+entry.branch}</p>)}
                            {step.precedes.map((label,i)=><p key={i}>Before {label}</p>)}
                          </div>
                          <fieldset disabled={busy}>
                            <legend>Review {step.action}</legend>
                            <Recommendation value={decisions[key]??{}} change={value=>{
                              mark(true)
                              record({...decisions,[key]:value})
                            }}/>
                          </fieldset>
                        </div>
                      })}
                    </details>}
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
                      <p>No differences in the matched steps. Check any unmatched steps above.</p>
                    )}
                    {visible?.map(({ old, design, localChange, match, moved }) => {
                      const visit = visits.get(old.id)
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
                            {visit && (
                              <p>
                                <strong>Case evidence</strong>
                                <br />
                                {visit.seen} recorded · {visit.missing} missing · {visit.repeated}{' '}
                                repeated · {visit.outOfOrder} first recorded after a later step
                              </p>
                            )}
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
                          <fieldset disabled={busy}>
                            <legend>
                              {!view.filename
                                ? 'Review this instruction'
                                : match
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
                            {view.filename && proposal && <Source step={proposal} />}
                            <Recommendation value={d} change={change}/>
                          </fieldset>
                        </div>
                      )
                    })}
                    <p>The local file includes source excerpts and review notes. Keep it private.</p>
                    <button className="button button-secondary" disabled={busy} onClick={download}>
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
