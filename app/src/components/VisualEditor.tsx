import { useEffect, useState } from 'react'
import { Undo2, Redo2, X, Plus } from 'lucide-react'
import type { Blueprint, ProcessNode } from '../domain/contracts'
import { validateBlueprint } from '../domain/blueprint'
import { validateCollection } from '../domain/collections'
import { insertStep, updateStep } from '../ui/swimlanes'
import { LaneBoard, type Context } from './LaneBoard'
import { nodeKinds } from '../ui/Controls'

export type SaveDesign = (edited: Blueprint) => Promise<Blueprint>

export function VisualEditor({
  original,
  selected,
  select,
  save,
  close,
  context,
  scope,
}: {
  original: Blueprint
  selected: string
  select: (id: string) => void
  save: SaveDesign
  close: () => void
  context: Context
  scope: string
}) {
  const [past, back] = useState<Blueprint[]>([])
  const [future, forward] = useState<Blueprint[]>([])
  const [draft, set] = useState(original)
  const [error, say] = useState('')
  const [busy, lock] = useState(false)
  const [adding, add] = useState(false)
  const step = draft.nodes.find((n) => n.id === selected) ?? draft.nodes[0]
  const routes = draft.edges.filter((e) => e.from === step.id)
  const dirty = draft !== original
  useEffect(() => {
    if (!dirty && !adding) return
    const guard = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty, adding])
  function change(next: Blueprint) {
    if (busy) return
    back([...past.slice(-49), draft])
    forward([])
    set(next)
    say('')
  }
  function edit(values: Parameters<typeof updateStep>[2]) {
    change(updateStep(draft, step.id, values))
  }
  function leave() {
    if (!busy && ((!dirty && !adding) || confirm('Discard unsaved diagram edits?'))) close()
  }
  async function commit() {
    const validation = validateBlueprint(draft)
    if (!validation.valid) {
      say(validation.errors[0])
      return
    }
    if (context.collection) {
      try {
        validateCollection(context.collection, draft)
      } catch {
        say('Restore the required collection steps before saving.')
        return
      }
    }
    lock(true)
    try {
      await save(draft)
      close()
    } catch {
      say(
        'Could not confirm this revision. Check the saved version before retrying. Your draft is still open.',
      )
    } finally {
      lock(false)
    }
  }
  return (
    <dialog
      className="visual-editor"
      aria-label="Edit swimlanes"
      ref={(el) => {
        if (el && !el.open) el.showModal()
      }}
      onCancel={(e) => {
        e.preventDefault()
        leave()
      }}
    >
      <div className="pf-between">
        <div>
          <small>
            {scope} · v{original.version}
            {dirty ? ' · Unsaved changes' : ''}
          </small>
          <strong>{original.name}</strong>
        </div>
        <div className="pf-actions">
          <button
            disabled={!past.length || busy}
            aria-label="Undo edit"
            onClick={() => {
              forward([draft, ...future])
              set(past.at(-1)!)
              back(past.slice(0, -1))
              say('')
            }}
          >
            <Undo2 />
          </button>
          <button
            disabled={!future.length || busy}
            aria-label="Redo edit"
            onClick={() => {
              back([...past, draft])
              set(future[0])
              forward(future.slice(1))
              say('')
            }}
          >
            <Redo2 />
          </button>
          <button disabled={!dirty || busy || adding} className="pf-primary" onClick={() => void commit()}>
            Save revision
          </button>
          <button disabled={busy} onClick={leave}>
            <X />
            Close editor
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="draft-space">
        <LaneBoard
          {...context}
          blueprint={draft}
          selected={step.id}
          select={(id) => {
            select(id)
            add(false)
          }}
          move={(id, lane) => change(updateStep(draft, id, { lane }))}
        />
        <fieldset className="pf-form" disabled={busy}>
          <strong>
            {nodeKinds[step.kind].label} · Step {draft.nodes.indexOf(step) + 1}
          </strong>
          <label>
            Step name
            <textarea
              rows={2}
              maxLength={4000}
              value={step.label}
              onChange={(e) => edit({ label: e.target.value })}
            />
          </label>
          <label>
            Responsible role
            <input
              list="draft-roles"
              maxLength={200}
              value={step.lane}
              onChange={(e) => edit({ lane: e.target.value })}
            />
          </label>
          <datalist id="draft-roles">
            {[...new Set(original.nodes.concat(draft.nodes).map((n) => n.lane))].map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <label>
            Description
            <textarea
              rows={3}
              maxLength={20000}
              value={step.description}
              onChange={(e) => edit({ description: e.target.value })}
            />
          </label>
          {step.kind === 'agent' && (
            <label>
              Agent instructions
              <textarea
                rows={4}
                value={step.instructions}
                onChange={(e) => edit({ instructions: e.target.value })}
              />
            </label>
          )}
          {routes.map((e) => (
            <label key={e.id}>
              Route to {draft.nodes.find((n) => n.id === e.to)?.label}
              <input
                value={e.label ?? ''}
                placeholder="Route label"
                onChange={(event) =>
                  change({
                    ...draft,
                    reviewStatus: 'draft',
                    edges: draft.edges.map((r) =>
                      r.id === e.id ? { ...r, label: event.target.value || undefined } : r,
                    ),
                  })
                }
              />
            </label>
          ))}
          {!!routes.length && (
            <button onClick={() => add(!adding)}>
              <Plus />
              {adding ? 'Cancel insertion' : 'Insert step'}
            </button>
          )}
          {adding && routes.length > 0 && (
            <form
              className="pf-form"
              ref={(element) => {
                if (element && !element.contains(document.activeElement))
                  element.querySelector('input')?.focus()
              }}
              onSubmit={(event) => {
                event.preventDefault()
                const data = new FormData(event.currentTarget)
                const field = (key: string) => String(data.get(key)).trim()
                const kind = field('kind') as ProcessNode['kind']
                const id = 'step-' + crypto.randomUUID()
                const node = {
                  id,
                  kind,
                  label: field('label'),
                  lane: field('role'),
                  description: field('details'),
                  evidenceIds: [field('source')],
                  ...(kind === 'agent' ? { instructions: field('details') } : {}),
                }
                change(insertStep(draft, field('edge'), node))
                select(id)
                add(false)
              }}
            >
              <label>
                Before
                <select name="edge">
                  {routes.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.label} → {draft.nodes.find((n) => n.id === e.to)?.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Task type
                <select name="kind">
                  <option value="rule">Rule</option>
                  <option value="read">Read data</option>
                  <option value="agent">Agent</option>
                </select>
              </label>
              <label>
                New task
                <input name="label" required />
              </label>
              <label>
                Assign to
                <input name="role" list="draft-roles" required defaultValue={step.lane} />
              </label>
              <label>
                Task instructions
                <textarea name="details" required />
              </label>
              <label>
                Evidence source
                <select name="source" required defaultValue="">
                  <option value="" disabled>
                    Choose evidence
                  </option>
                  {draft.sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
              <button className="pf-primary">Add to diagram</button>
            </form>
          )}
          <small>Saving creates a draft. Existing workflow versions and permissions stay unchanged.</small>
        </fieldset>
      </div>
    </dialog>
  )
}
