import type { Collection } from '../domain/collections'
import { DesignAdvice } from './DesignAdvice'
import { useEffect, useState } from 'react'
import {
  guidance,
  lookupContract,
  planRows,
  type Plan,
  type Decision,
} from '../domain/choices'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Cadence } from '../domain/execution-plan'
import { downloadText, requestJson } from '../ui/workbench'

type Row = ReturnType<typeof planRows>[number]
function Choice({
  row,
  stale,
  save,
  busy,
}: {
  row: Row
  stale: boolean
  save: (d: Decision | null) => void
  busy: boolean
}) {
  const { node: n, selected, choices, missing } = row
  const [draft, set] = useState<Decision>(
    selected
      ? { ...selected, checked: !stale && selected.checked }
      : {
          node: n.id,
          method: row.method,
          owner: n.evidenceIds.includes('local-parser-policy')
            ? n.lane
            : row.responsible,
          reason: '',
          reference: '',
          checked: false,
        },
  )
  const [prior, remember] = useState<Decision>()
  const update = (patch: Partial<Decision>) => {
    remember(undefined)
    set({ ...draft, ...patch, checked: false })
  }
  const option = choices.find((c) => c.method === draft.method)!
  const { connector, mapping } = guidance(n, draft.method, row.invoiceEvidence)
  const reusable = draft.method === 'Workflow + reusable agent'
  const incomplete =
    !!draft.lookup && !lookupContract.safeParse(draft.lookup).success
  const requiresRef = !['Person', 'Workflow', 'Rule'].includes(draft.method)
  return (
    <details className="pf-step">
      <summary>
        <span>{n.label}</span>
        <strong>
          {selected
            ? stale
              ? 'Recheck · '
              : selected.checked
                ? 'Reviewed · '
                : 'Draft · '
            : ''}
          {row.method}
          {selected?.lookup ? ' → ' + selected.lookup.workflow : ''}
        </strong>
      </summary>
      <div className="step-body">
        <small>
          {row.category ?? n.kind} · {n.lane}
        </small>
        <p>{n.description}</p>
        <b>Recommended · {choices[0].method}</b>
        <p>
          {missing
            ? 'Ask a person to supply evidence before using a tool.'
            : n.evidenceIds.includes('local-parser-policy')
              ? 'Confirm what this document step means and who owns it.'
              : row.reason}
        </p>
        {!n.evidenceIds.includes('local-parser-policy') && <p>{row.handoff}</p>}
        {n.id === 'unstructured-review' && (
          <p>
            Open the original procedure and turn each verified task into a
            numbered line. Reimport it as a new draft and compare the evidence
            before compilation.
          </p>
        )}
        {n.kind === 'approval' || n.kind === 'action' ? (
          <small>
            Human authorization required. Never delegate a final decision or
            write to an agent.
          </small>
        ) : null}
        <details>
          <summary>Evidence and alternatives</summary>
          {row.evidence.map((s) => (
            <blockquote key={s.id}>
              <b>{s.title}</b>
              <p>
                {s.text.slice(0, 1200)}
                {s.text.length > 1200 ? '…' : ''}
              </p>
            </blockquote>
          ))}
          {choices.map((c) => (
            <p key={c.method}>
              <b>{c.method}</b> · {c.blocked ? 'Unavailable' : c.cost}
              <br />
              {c.reason}
            </p>
          ))}
        </details>
        <DesignAdvice
          key={JSON.stringify([
            draft.method,
            draft.reason,
            draft.reference,
            choices[0].method,
          ])}
          row={row}
          busy={busy}
          draft={draft}
          apply={(next) => {
            remember(draft)
            set(next)
          }}
        />
        {prior && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              set(prior)
              remember(undefined)
            }}
          >
            Undo suggestion
          </button>
        )}
        <fieldset disabled={busy} className="pf-form">
          <label>
            Execution method
            <select
              value={draft.method}
              onChange={(e) =>
                update({
                  method: e.target.value as Decision['method'],
                  reference: '',
                  lookup: undefined,
                })
              }
            >
              {choices.map((c) => (
                <option disabled={c.blocked} key={c.method}>
                  {c.method}
                </option>
              ))}
            </select>
          </label>
          <small>
            {option.reason} {option.cost}.
          </small>
          <label>
            Accountable role
            <input
              maxLength={300}
              value={draft.owner}
              onChange={(e) => update({ owner: e.target.value })}
            />
          </label>
          <label>
            {requiresRef
              ? 'Recipe, skill, app or agent reference'
              : 'Control or procedure reference (optional)'}
            <input
              maxLength={300}
              value={draft.reference}
              onChange={(e) => update({ reference: e.target.value })}
            />
          </label>
          {reusable && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={!!draft.lookup}
                  onChange={(e) =>
                    update({
                      lookup: e.target.checked
                        ? {
                            workflow: '',
                            revision: '',
                            inputs: '',
                            returns: '',
                            access: 'read-only',
                            onFailure: 'human review',
                          }
                        : undefined,
                    })
                  }
                />
                Let the agent call a read-only workflow
              </label>
              {draft.lookup && (
                <>
                  {(
                    [
                      ['workflow', 'Lookup workflow'],
                      ['revision', 'Workflow revision'],
                      ['inputs', 'Inputs to the lookup'],
                      ['returns', 'Evidence returned to the agent'],
                    ] as const
                  ).map(([key, title]) => (
                    <label key={key}>
                      {title}
                      <input
                        maxLength={300}
                        value={draft.lookup?.[key]}
                        onChange={(e) =>
                          update({
                            lookup: { ...draft.lookup!, [key]: e.target.value },
                          })
                        }
                      />
                    </label>
                  ))}
                  <small>
                    If evidence is missing or the lookup fails, stop for human
                    review.
                  </small>
                </>
              )}
            </>
          )}
          {draft.method.startsWith('Workflow +') && (
            <div className="handoff-path" aria-label="Proposed handoffs">
              <b>Proposed handoffs</b>
              <ol>
                <li>
                  Workflow {reusable ? 'calls' : 'runs'}{' '}
                  {draft.reference.trim() ||
                    (reusable ? 'a reusable agent' : 'an inline agent')}
                </li>
                {draft.lookup && (
                  <li>
                    Agent calls{' '}
                    {draft.lookup.workflow.trim() || 'the lookup workflow'} for{' '}
                    {draft.lookup.returns.trim() || 'evidence'}
                  </li>
                )}
                <li>Agent returns its recommendation to the workflow</li>
              </ol>
              <small>Planning only. No tools or permissions are granted.</small>
            </div>
          )}
          <label>
            Decision and approval conditions
            <textarea
              maxLength={700}
              value={draft.reason}
              onChange={(e) => update({ reason: e.target.value })}
            />
          </label>
          <p>
            {missing
              ? 'Resolve missing source evidence before review.'
              : 'Review the role, evidence, exception route and approval boundary.'}
          </p>
          <label>
            <input
              type="checkbox"
              disabled={
                incomplete ||
                missing ||
                option.blocked ||
                !draft.owner.trim() ||
                /^unassigned$/i.test(draft.owner.trim()) ||
                (requiresRef && !draft.reference.trim())
              }
              checked={draft.checked}
              onChange={(e) => {
                remember(undefined)
                set({ ...draft, checked: e.target.checked })
              }}
            />{' '}
            I checked this allocation against the source.
          </label>
          <div className="pf-tools">
            <button
              type="button"
              disabled={
                incomplete ||
                option.blocked ||
                !draft.owner.trim() ||
                !draft.reason.trim()
              }
              onClick={() =>
                save({
                  node: n.id,
                  method: draft.method,
                  owner: draft.owner,
                  reference: draft.reference,
                  lookup: draft.lookup,
                  reason: draft.reason,
                  checked: draft.checked,
                })
              }
            >
              Save choice
            </button>
            {selected && (
              <button type="button" onClick={() => save(null)}>
                Use recommendation
              </button>
            )}
          </div>
        </fieldset>
        <small>
          {connector}. {mapping}
        </small>
      </div>
    </details>
  )
}

export function PlanReview({
  p,
  b,
  mode,
  collection,
}: {
  collection?: Collection
  p: ManagedProcess
  b: Blueprint
  mode: Cadence
}) {
  const [conserve, compare] = useState(false)
  const [filter, filterRows] = useState(false)
  const [plan, set] = useState<Plan>()
  const [busy, lock] = useState(true)
  const [notice, say] = useState('')
  const scope = {
    process: p.id,
    processVersion: p.version,
    blueprint: b.id,
    blueprintVersion: b.version,
    cadence: mode,
  }
  useEffect(() => {
    let live = true
    requestJson<Plan | null>(
      '/api/execution-choices/' +
        encodeURIComponent(p.id) +
        '?' +
        new URLSearchParams({ blueprint: b.id, cadence: mode }),
    )
      .then((result) => {
        if (live) {
          set(result ?? undefined)
          lock(false)
        }
      })
      .catch(() => {
        if (live) say('Could not load saved decisions. Reopen the process.')
      })
    return () => {
      live = false
    }
  }, [p.id, b.id, mode])
  async function save(node: string, choice: Decision | null) {
    lock(true)
    try {
      const saved = await requestJson<Plan>('/api/execution-choices', {
        method: 'POST',
        body: JSON.stringify({
          ...scope,
          previous: plan?.revision ?? 0,
          node,
          choice,
        }),
      })
      set(saved)
      say('Saved to this process. Studio and the diagram are unchanged.')
    } catch {
      say(
        'Could not save. Check fields and reopen to load the latest revision.',
      )
    } finally {
      lock(false)
    }
  }
  const rows = planRows(b, p.ownerRole, mode, plan, conserve, collection)
  const stale = ({ node, selected: c }: Row) =>
    !!c &&
    (c.kind !== node.kind ||
      c.processVersion !== p.version ||
      c.blueprintVersion !== b.version)
  const reviewed = rows.filter(
    (r) => !stale(r) && r.selected?.checked && !r.missing,
  ).length
  const pending = rows.filter(
    (r) => stale(r) || !r.selected?.checked || r.missing,
  )
  const removed =
    plan?.choices.filter((c) => !rows.some((r) => r.node.id === c.node)) ?? []
  function download() {
    const steps = rows.map((r) => ({
      id: r.node.id,
      label: r.node.label,
      kind: r.node.kind,
      classification: r.category,
      evidence: r.node.evidenceIds,
      missing: r.missing,
      proposed: r.choices[0].method,
      choice: r.selected,
      needsReview: stale(r) || !r.selected?.checked || r.missing,
      connector: r.connector,
      mapping: r.mapping,
    }))
    downloadText(
      'execution-plan.json',
      JSON.stringify(
        {
          schema: 'composer.execution-plan/v1',
          ...scope,
          revision: plan?.revision ?? 0,
          planningOnly: true,
          preferFewerModelCalls: conserve,
          steps,
          removed,
        },
        null,
        2,
      ),
      'application/json',
    )
  }
  return (
    <section>
      <h3>
        Review responsibilities · {reviewed}/{rows.length}
      </h3>
      <p>
        Choose who does each step. Costs are relative. The diagram and compiler
        still use the saved blueprint. Keep local notes private.
      </p>
      <label>
        <input
          type="checkbox"
          checked={conserve}
          onChange={(e) => compare(e.target.checked)}
        />{' '}
        Prefer fewer model calls in suggestions
      </label>
      <small>
        Compare staff time, licensing and model usage. This reorders suggestions
        only. Your choices and form entries stay in place.
      </small>
      <div className="pf-tools">
        <button
          type="button"
          aria-pressed={filter}
          onClick={() => filterRows(!filter)}
        >
          Needs review · {pending.length}
        </button>
        <button type="button" disabled={busy} onClick={download}>
          Export saved decisions
        </button>
      </div>
      <p role="status">{notice}</p>
      {removed.map((c) => (
        <p key={c.node}>
          Retired step · {c.node} · {c.method}
        </p>
      ))}
      {(filter ? pending : rows).map((row) => (
        <Choice
          row={row}
          key={JSON.stringify([row.node.id, row.selected])}
          stale={stale(row)}
          busy={busy}
          save={(d) => save(row.node.id, d)}
        />
      ))}
    </section>
  )
}
