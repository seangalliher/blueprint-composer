import { collectionCredits, collectionSkill } from '../domain/collection-skill'
import type { Origin } from '../domain/lineage'
import { SkillImpactPanel } from './SkillImpactPanel'
import { SkillTrials } from './SkillTrials'
import { KitDownloads } from './KitDownloads'
import type { RetestCase } from '../domain/skill-impact'
import { useState, useEffect, useRef } from 'react'
import { requestJson, downloadBytes } from '../ui/workbench'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import { safeMarkdownText } from '../domain/business-skill'
import {
  containsPassage,
  proposeSkill,
  formats,
  losses,
  renderSkill,
  exportSkill,
  skillForm,
  type SkillRecord,
  type SkillForm,
  type Format,
} from '../domain/skill-record'
const labels = {
  name: 'Portable name',
  title: 'Skill title',
  when: 'Use when',
  exclude: 'Do not use when',
  owner: 'Skill owner',
  inputs: 'Required inputs',
  objects: 'Business objects',
  instructions: 'Procedure in Markdown',
  guardrails: 'Guardrails',
  outputs: 'Expected outputs',
  example: 'Worked example and expected result',
}
export function SkillEditor({ p, b, origin }: { p: ManagedProcess; b: Blueprint; origin?: Origin }) {
  const proposal = collectionSkill(origin, b)
  const [history, show] = useState<SkillRecord[]>([])
  const [f, set] = useState(() => proposeSkill(b, p.ownerRole))
  const [who, review] = useState('')
  const [tested, check] = useState(false)
  const [busy, lock] = useState(true)
  const [message, tell] = useState('')
  const prepare=useRef<((item:RetestCase)=>void)|null>(null)
  const current = history[0]
  const source = b.sources.find((s) => s.id === f.source)
  const same =
    current &&
    current.processVersion === p.version &&
    current.blueprint === b.id &&
    current.blueprintVersion === b.version &&
    JSON.stringify(current.form) === JSON.stringify(f)
  useEffect(() => {
    let live = true
    requestJson<SkillRecord[]>('/api/business-skills/' + encodeURIComponent(p.id))
      .then((rows) => {
        if (!live) return
        show(rows)
        if (rows[0]) set(rows[0].form)
        lock(false)
      })
      .catch(() => {
        if (live) tell('Cannot load skill history. Reopen this process to retry.')
      })
    return () => {
      live = false
    }
  }, [p.id])
  function edit(patch: Partial<SkillForm>) {
    set({ ...f, ...patch })
    check(false)
    review('')
    tell('')
  }
  async function act(kind: 'draft' | 'approve' | 'export', format?: Format) {
    lock(true)
    try {
      const data = {
        process: p.id,
        processVersion: p.version,
        blueprint: b.id,
        blueprintVersion: b.version,
        previous: current?.revision ?? 0,
      }
      const action =
        kind === 'draft'
          ? { kind, form: f }
          : kind === 'approve'
            ? { kind, hash: current.hash, reviewer: who, tested }
            : { kind, hash: current.hash, format }
      const saved = await requestJson<SkillRecord>('/api/business-skills', {
        method: 'POST',
        body: JSON.stringify({ ...data, ...action }),
      })
      show([saved, ...history.filter((r) => r.revision !== saved.revision)])
      set(saved.form)
      review('')
      check(false)
      if (format) {
        const file = await exportSkill(saved, format)
        downloadBytes(file.name, file.bytes, file.mime)
      }
      tell(
        format
          ? 'Export prepared locally. No upload.'
          : kind === 'draft'
            ? 'Draft saved. Test the example before review.'
            : 'Local review recorded.',
      )
    } catch {
      tell(
        'Check the source, fields and current revision. Reopen this process if another window saved changes.',
      )
    } finally {
      lock(false)
    }
  }
  const result = skillForm.safeParse(f)
  const valid =
    result.success &&
    !!containsPassage(source?.text, f.quote) &&
    !!f.quote.trim() &&
    (f.when + ' ' + f.exclude).length <= 1000
  return (
    <details className="pf-step skill-editor">
      <summary>
        Business skill ·{' '}
        {current
          ? current.form.title +
            ' v' +
            current.version +
            (same && current.reviewer ? ' · Reviewed' : ' · Review needed')
          : 'Draft from a document'}
      </summary>
      {current && <SkillImpactPanel id={p.id} prepare={same && current.reviewer && proposal && !busy && (current.trials?.length??0)<200
        ? item=>prepare.current?.(item) : undefined} key={current.hash + (current.trials?.length ?? 0)} />}
      <div className="pf-form">
        {proposal && origin?.collection && (
          <details>
            <summary>Use collection skill · {proposal.title}</summary>
            <p>
              {origin.collection.name} v{origin.collection.revision} · Review these instructions before
              copying.
            </p>
            <p style={{ whiteSpace: 'pre-wrap' }}>{proposal.instructions}</p>
            <p>{proposal.example}</p>
            <p>Replaces draft fields except the name, owner and evidence. Saved versions stay in history.</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                edit(proposal)
                tell(
                  'Collection draft applied. Check the source passage, instructions and worked example before saving.',
                )
              }}
            >
              Use in this draft
            </button>
          </details>
        )}
        <p>Choose a source and highlight a passage. Verify the policy before using it as instructions.</p>
        <label>
          Evidence document
          <select value={f.source} onChange={(e) => edit({ source: e.target.value, quote: '' })}>
            {b.sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Source text
          <textarea
            rows={6}
            readOnly
            value={source?.text ?? ''}
            onSelect={(e) => {
              const t = e.currentTarget
              if (t.selectionEnd > t.selectionStart)
                edit({ quote: t.value.slice(t.selectionStart, t.selectionEnd) })
            }}
          />
        </label>
        <label>
          Exact passage
          <textarea value={f.quote} rows={3} onChange={(e) => edit({ quote: e.target.value })} />
        </label>
        <button
          type="button"
          disabled={!containsPassage(source?.text, f.quote) || !f.quote.trim() || busy}
          onClick={() =>
            edit({
              instructions:
                '1. Confirm the supplied records and scope.\n2. Check the following policy against the records.\n\n' +
                safeMarkdownText(f.quote) +
                '\n\n3. Report exceptions with source references for human review.',
            })
          }
        >
          Draft instructions from passage
        </button>
        <div className="skill-fields">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
            <label key={k}>
              {labels[k]}
              {k === 'instructions' || k === 'example' ? (
                <textarea
                  rows={k === 'instructions' ? 6 : 3}
                  value={f[k]}
                  onChange={(e) => edit({ [k]: e.target.value })}
                />
              ) : (
                <input value={f[k]} onChange={(e) => edit({ [k]: e.target.value })} />
              )}
            </label>
          ))}
        </div>
        <label>
          Workflow agent
          <select value={f.agent} onChange={(e) => edit({ agent: e.target.value })}>
            <option value="">No agent selected</option>
            {b.nodes
              .filter((n) => n.kind === 'agent')
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
          </select>
        </label>
        {!same && (
          <>
            <button type="button" disabled={!valid || busy} onClick={() => act('draft')}>
              Save skill draft
            </button>
            {!valid && (
              <small>
                {!result.success
                  ? 'Check ' + result.error.issues.map((x) => x.path.join('.')).join(', ')
                  : 'Use an exact passage and a combined description under 1,000 characters.'}
              </small>
            )}
          </>
        )}
        {same && (
          <>
            <small>
              v{current.version} · {current.hash.slice(0, 16)} · Process v{p.version} · Blueprint v{b.version}
            </small>
            <details>
              <summary>Preview SKILL.md</summary>
              <textarea readOnly rows={9} value={renderSkill(f, current.version).markdown} />
            </details>
            {!current.reviewer ? (
              <>
                <label>
                  Reviewer name
                  <input value={who} onChange={(e) => review(e.target.value)} />
                </label>
                <label style={{ display: 'block' }}>
                  <input type="checkbox" checked={tested} onChange={(e) => check(e.target.checked)} /> I
                  tested the example and reviewed this exact skill against the evidence.
                </label>
                <button
                  type="button"
                  disabled={busy || !who.trim() || !tested}
                  onClick={() => act('approve')}
                >
                  Approve skill locally
                </button>
                <small>Local attestation only. No identity verification or service activation.</small>
              </>
            ) : (
              <>
                <p>
                  Reviewed by {current.reviewer} · {current.exports.length} exports prepared
                </p>
                {f.agent && (
                  <label>
                    Agent instruction reference
                    <textarea
                      readOnly
                      value={
                        'Consult ' +
                        f.name +
                        ' v' +
                        current.version +
                        ' (' +
                        current.hash +
                        ') for ' +
                        f.when +
                        '. If unavailable, stop and ask ' +
                        f.owner +
                        '.'
                      }
                    />
                    <small>
                      Copy to the agent instructions after configuring access. This does not bind a service.
                    </small>
                  </label>
                )}
                <details>
                  <summary>Use in Copilot Studio</summary>
                  <p>
                    Download SKILL.md below. In an agent built with the Microsoft Copilot harness, open Build,
                    choose Add skill and upload the file. Check for a duplicate name and try the worked
                    example in Preview. Usage may consume Copilot Credits.
                  </p>
                  <p>
                    Manual upload only. The file grants no Finance access and does not install an ERP business
                    skill.
                  </p>
                  <a
                    href="https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/skills-add-existing"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Microsoft Learn · Upload a skill
                  </a>
                  {origin?.collection && !origin.restricted && (
                    <p>
                      If you adapted the collection, keep the source credits with your skill when sharing.{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          downloadBytes(
                            'collection-credits.txt',
                            new TextEncoder().encode(collectionCredits(origin)),
                            'text/plain',
                          )
                        }
                      >
                        Download source credits
                      </button>
                    </p>
                  )}
                </details>
                <p>{losses}</p>
                {proposal && <SkillTrials prepare={prepare} key={current.hash} record={current} busy={busy} lock={lock}
                  saved={(r) => show([r, ...history.slice(1)])} />}
                <KitDownloads
                  key={current.hash}
                  p={p}
                  b={b}
                  record={current}
                  busy={busy}
                  lock={lock}
                  complete={(saved) => {
                    show([saved, ...history.slice(1)])
                    tell('')
                  }}
                />
                <div className="pf-tools">
                  {formats.map((t) => (
                    <button key={t} type="button" disabled={busy} onClick={() => act('export', t)}>
                      {t}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {history.length > 1 && (
          <details>
            <summary>Version history</summary>
            {history.slice(1).map((r) => (
              <div key={r.revision}>
                v{r.version} · {r.reviewer ?? 'Draft'} · {r.exports.length} exports · {r.trials?.length ?? 0} trial {r.trials?.length === 1 ? 'pair' : 'pairs'}{' '}
                <button type="button" onClick={() => edit(r.form)}>
                  Copy into draft
                </button>
                {!!r.trials?.length && <SkillTrials record={r} busy={busy} lock={lock} />}
              </div>
            ))}
          </details>
        )}
        <p role="status">{message}</p>
      </div>
    </details>
  )
}
