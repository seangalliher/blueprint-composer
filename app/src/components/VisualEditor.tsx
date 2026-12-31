import { useContext, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Undo2,
  Redo2,
  X,
  Plus,
  Rows3,
  Network,
  PencilLine,
  SlidersHorizontal,
  ChevronRight,
} from 'lucide-react'
import type { Blueprint, ProcessNode } from '../domain/contracts'
import { StartPlan } from './StartPlan'
import { startSummary, workflowStart } from '../domain/workflow-start'
import { validateBlueprint } from '../domain/blueprint'
import { validateCollection } from '../domain/collections'
import { insertStep, updateStep } from '../ui/swimlanes'
import { ControlChanges } from './ControlChanges'
import { SopDiff } from './SopDiff'
import { StepMap } from './StepMap'
import { LaneBoard, type Context } from './LaneBoard'
import { BlueprintCanvas } from './BlueprintCanvas'
import { KindIcon, nodeKinds } from '../ui/Controls'
import './Studio.css'
import { LayerContext } from './MapLayers'

export type SaveDesign = (edited: Blueprint) => Promise<Blueprint>
export type StudioSpace = { backLabel?:string; company:string; processVersion:number; strategy?:React.ReactNode; title: React.ReactNode; back: () => void; details: () => void; processId: string }

function recover(key: string, original: Blueprint) {
  if (!key) return
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return
    const { nodes, edges } = JSON.parse(raw)
    const candidate: Blueprint = { ...original, nodes, edges, reviewStatus: 'draft' }
    if (validateBlueprint(candidate).valid) return candidate
  } catch {
    /* Only well-formed drafts in this window can be restored. */
  }
}

export function VisualEditor({
  original,
  selected,
  select,
  save,
  close,
  context,
  scope,
  workspace,
  initialFlow = false,
}: {
  original: Blueprint
  selected: string
  select: (id: string) => void
  save: SaveDesign
  close: () => void
  context: Context
  scope: string
  workspace?: StudioSpace
  initialFlow?: boolean
}) {
  const trail = useContext(LayerContext)?.trail
  function displayFlow(value: boolean) {
    switchFlow(value)
    trail?.update({ flow: value })
  }
  const key = workspace
    ? JSON.stringify(['composer.studio', workspace.processId, original.id, original.version])
    : ''
  const [resume, offer] = useState(() => recover(key, original))
  const [past, back] = useState<Blueprint[]>([])
  const [future, forward] = useState<Blueprint[]>([])
  const [draft, set] = useState(original)
  const [error, say] = useState('')
  const [busy, lock] = useState(false)
  const [route, chooseRoute] = useState('')
  const [adding, add] = useState(false)
  const [editing, editMode] = useState(!workspace)
  const [panel, show] = useState(!workspace)
  const [details, more] = useState(false)
  const [flow, switchFlow] = useState(initialFlow)
  const [visited, visit] = useState(initialFlow)
  const [renameAt, position] = useState<{ left: number; top: number; width: number }>()
  const root = useRef<HTMLDivElement>(null)
  const [storageWarning, warn] = useState(false)
  const model = editing ? draft : original
  const step = model.nodes.find((n) => n.id === selected) ?? model.nodes[0]
  const routes = model.edges.filter((e) => e.from === step.id)
  const dirty = editing && draft !== original
  function clear() {
    offer(undefined)
    if (key)
      try {
        sessionStorage.removeItem(key)
      } catch {
        warn(true)
      }
  }
  useEffect(() => {
    if (!key || !editing || resume) return
    try {
      if (dirty) sessionStorage.setItem(key, JSON.stringify({ nodes: draft.nodes, edges: draft.edges }))
      else sessionStorage.removeItem(key)
    } catch {
      queueMicrotask(() => warn(true))
    }
  }, [key, draft, dirty, editing, resume])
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
  function undo(redo = false) {
    if (busy || adding) return
    const next = redo ? future[0] : past.at(-1)
    if (!next) return
    if (!next.nodes.some((n) => n.id === selected)) select(next.nodes[0].id)
    back(redo ? [...past, draft] : past.slice(0, -1))
    forward(redo ? future.slice(1) : [draft, ...future])
    set(next)
    say('')
  }
  function finish() {
    clear()
    back([])
    forward([])
    say('')
    more(false)
    show(false)
    add(false)
    editMode(false)
    if (!workspace) close()
  }
  function leave() {
    if (!busy && (!(dirty || adding) || confirm('Discard unsaved diagram edits?'))) finish()
  }
  function begin(rename = false) {
    window.clearTimeout(deferredInfo.current)
    if (busy || resume || adding) return
    if (!editing) set(original)
    editMode(true)
    show(true)
    if (rename)
      requestAnimationFrame(() => {
        const el = root.current?.querySelector<HTMLElement>(
          flow
            ? '.react-flow__node.selected, .step-list-button.is-selected'
            : '.lane-card[aria-pressed=true]',
        )
        const box = el?.getBoundingClientRect()
        const frame = root.current?.getBoundingClientRect()
        if (!box || !frame) return
        const width = Math.min(frame.width, Math.max(270, box.width))
        position({
          left: Math.max(0, Math.min(frame.width - width, box.left - frame.left)),
          top: Math.max(0, Math.min(frame.height - 80, box.top - frame.top)),
          width,
        })
      })
  }
  // A bottom card must keep receiving the second click while its inspector opens.
  const nearDock = useRef(false)
  const deferredInfo = useRef<number | undefined>(undefined)
  function pick(id: string) {
    if (busy || adding) return
    window.clearTimeout(deferredInfo.current)
    if (nearDock.current && !editing && !panel) {
      deferredInfo.current = window.setTimeout(() => show(true), 400)
    } else show(true)
    select(id)
  }
  useEffect(() => () => window.clearTimeout(deferredInfo.current), [])
  function hide() {
    if (adding) {
      add(false)
      return
    }
    more(false)
    show(false)
    focusSelectedStep()
  }
  function focusSelectedStep() {
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLElement>(
          flow
            ? '.react-flow__node.selected, .step-list-button.is-selected'
            : '.lane-card[aria-pressed=true]',
        )
        ?.focus({ preventScroll: true }),
    )
  }
  async function commit() {
    if (!dirty || busy || adding) return
    const incomplete = draft.nodes.find(n => n.startPlan && !workflowStart.safeParse(n.startPlan).success)
    if (incomplete) {
      pick(incomplete.id)
      show(true)
      more(true)
      say('Complete the workflow start fields before saving.')
      return
    }
    const validation = validateBlueprint(draft)
    if (!validation.valid) {
      say(validation.errors[0])
      show(true)
      more(true)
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
      finish()
    } catch {
      say(
        'Could not confirm this revision. Check the saved version before retrying. Your draft is still open.',
      )
    } finally {
      lock(false)
    }
  }
  return (
    <div
      ref={root}
      onClickCapture={(e) => {
        const bottom = e.currentTarget.getBoundingClientRect().bottom
        nearDock.current = e.detail > 0 && e.clientY > bottom - Math.min(280, innerHeight * 0.4)
        window.clearTimeout(deferredInfo.current)
      }}
      className="process-diagram studio"
      data-flow={flow}
      data-editing={editing}
      onKeyDown={(e) => {
        if (e.defaultPrevented || busy) return
        if (e.key === 'Escape') {
          window.clearTimeout(deferredInfo.current)
          e.preventDefault()
          if (panel) hide()
          else if (editing) leave()
        }
        if (e.key === 'F2') {
          e.preventDefault()
          begin(true)
        }
        if (!editing || !(e.ctrlKey || e.metaKey)) return
        if (e.key.toLowerCase() === 's') {
          e.preventDefault()
          void commit()
        }
        if (
          !(e.target as HTMLElement).closest('textarea,input,select') &&
          ['z', 'y'].includes(e.key.toLowerCase())
        ) {
          e.preventDefault()
          undo(e.shiftKey || e.key.toLowerCase() === 'y')
        }
      }}
    >
      <div className="sheet-head">
        {workspace && (
          <button disabled={editing} onClick={workspace.back}>
            <ArrowLeft />
            {workspace.backLabel ?? 'Process map'}
          </button>
        )}
        {editing ? (
          <div className="sheet-title">
            <small title={scope}>
              {scope} · v{original.version}
              {dirty ? ' · Unsaved' : ''}
            </small>
            <strong title={original.name}>{original.name}</strong>
          </div>
        ) : (
          workspace?.title
        )}
        <div className="pf-actions">
          <button aria-pressed={!flow} onClick={() => displayFlow(false)}>
            <Rows3 />
            Swimlanes
          </button>
          <button
            aria-pressed={flow}
            onClick={() => {
              visit(true)
              displayFlow(true)
            }}
          >
            <Network />
            Flow
          </button>
        </div>
        {editing ? (
          <div className="pf-actions">
            <button
              title="Undo"
              disabled={!past.length || busy || adding}
              aria-label="Undo edit"
              onClick={() => undo()}
            >
              <Undo2 />
            </button>
            <button
              title="Redo"
              disabled={!future.length || busy || adding}
              aria-label="Redo edit"
              onClick={() => undo(true)}
            >
              <Redo2 />
            </button>
            <button
              disabled={busy || adding}
              aria-pressed={panel}
              onClick={() => (panel ? hide() : show(true))}
            >
              <SlidersHorizontal />
              Inspector
            </button>
            <button disabled={!dirty || busy || adding} className="pf-primary" onClick={() => void commit()}>
              Save revision
            </button>
            <button disabled={busy} onClick={leave} aria-label="Close editor" title="Close editor">
              <X />
            </button>
          </div>
        ) : (
          <>
            {workspace?.strategy}
            <button onClick={workspace?.details}>Process details</button>
            {resume ? (
              <>
                <button
                  onClick={() => {
                    offer(undefined)
                    editMode(true)
                    set(resume)
                    show(true)
                  }}
                  className="pf-primary"
                >
                  Restore draft
                </button>
                <button
                  onClick={() => {
                    if (confirm('Discard recovered draft?')) clear()
                  }}
                >
                  Discard draft
                </button>
              </>
            ) : (
              <button className="pf-primary" onClick={() => begin()}>
                <PencilLine />
                Edit diagram
              </button>
            )}
          </>
        )}
      </div>
      <div
        className="studio-stage"
        inert={busy || adding}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('.lane-card,.react-flow__node,.step-list-button')) begin(true)
        }}
      >
        <LaneBoard
          studio
          {...context}
          blueprint={model}
          selected={step.id}
          select={pick}
          move={
            editing && !busy && !adding ? (id, lane) => change(updateStep(draft, id, { lane })) : undefined
          }
        />
        {visited && (
          <BlueprintCanvas embedded studio blueprint={model} selectedId={step.id} onSelect={pick} />
        )}
      </div>
      {renameAt && (
        <textarea
          aria-label="Rename selected step"
          className="studio-rename"
          style={renameAt}
          ref={(el) => {
            if (el && el !== document.activeElement) el.select()
          }}
          defaultValue={step.label}
          maxLength={4000}
          onBlur={(event) => {
            const label = event.currentTarget.value.trim()
            if (label && label !== step.label) edit({ label })
            position(undefined)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' || event.key === 'Enter') {
              event.preventDefault()
              if (event.key === 'Escape') event.currentTarget.value = step.label
              event.currentTarget.blur()
              focusSelectedStep()
            }
          }}
        />
      )}
      <div className="studio-bottom">
        {error && <div role="alert">{error}</div>}
        {storageWarning && <div role="status">Draft recovery unavailable. Save before leaving.</div>}
        {panel &&
          (!editing ? (
            <div className="studio-info">
              <div>
                <small>
                  <KindIcon kind={step.kind} size={16} /> {nodeKinds[step.kind].label} · {step.lane}
                </small>
                <strong>{step.label}</strong>
              </div>
              <span>{step.startPlan ? 'Design only · ' + startSummary(step.startPlan) : step.description}</span>
              <div>
                {workspace && <SopDiff key={JSON.stringify([workspace.company, workspace.processId, workspace.processVersion, original.id, original.version])} model={original} scope={{company:workspace.company,process:workspace.processId,processVersion:workspace.processVersion,blueprint:original.id,version:original.version}}/>}
                {workspace && original.version>1 && <StepMap process={workspace.processId} blueprint={original} selected={step.id}/>}
                {trail && <button onClick={() => trail.implementation(step.id)}>View implementation</button>}
                {routes.map((e) => (
                  <button
                    key={e.id}
                    title={model.nodes.find((n) => n.id === e.to)?.label}
                    onClick={() => pick(e.to)}
                  >
                    {e.label || 'Next'}
                    <ChevronRight />
                  </button>
                ))}
              </div>
              <button aria-label="Close step details" onClick={hide}>
                <X />
              </button>
            </div>
          ) : (
            <fieldset className="pf-form studio-dock" disabled={busy}>
              {!adding && (
                <>
                  <label>
                    Step name
                    <textarea
                      rows={2}
                      maxLength={4000}
                      value={step.label}
                      onChange={(e) => edit({ label: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          hide()
                        }
                      }}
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
                  <div className="studio-actions">
                    <button aria-expanded={details} onClick={() => more(!details)}>
                      <KindIcon kind={step.kind} size={16} />
                      {step.kind === 'trigger' ? 'Workflow start' : nodeKinds[step.kind].label + ' details'}
                    </button>
                    {!!routes.length && (
                      <button
                        onClick={() => {
                          chooseRoute('')
                          add(true)
                        }}
                      >
                        <Plus />
                        Insert step
                      </button>
                    )}
                    <button aria-label="Close inspector" onClick={hide}>
                      <X />
                    </button>
                  </div>
                </>
              )}
              {dirty && !adding && (
                <ControlChanges saved={original} draft={draft} open={id => {
                  pick(id)
                  requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>('.studio-dock textarea')?.focus())
                }} />
              )}
              <datalist id="draft-roles">
                {[...new Set(original.nodes.concat(draft.nodes).map((n) => n.lane))].map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
              {details && !adding && (
                <div className="studio-more">
                  <label>
                    Description
                    <textarea
                      rows={step.kind === 'trigger' ? 4 : 3}
                      maxLength={20000}
                      value={step.description}
                      onChange={(e) => edit({ description: e.target.value })}
                    />
                  </label>
                  {step.kind === 'trigger' && <StartPlan model={model} plan={step.startPlan} change={startPlan => edit({ startPlan })} />}
                  {step.kind === 'agent' && (
                    <label>
                      Agent instructions
                      <textarea
                        rows={3}
                        maxLength={20000}
                        value={step.instructions}
                        onChange={(e) => edit({ instructions: e.target.value })}
                      />
                    </label>
                  )}
                  {routes.map((e) => (
                    <div key={e.id}>
                      <label>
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
                      <button
                        onClick={() => {
                          chooseRoute(e.id)
                          add(true)
                        }}
                      >
                        <Plus />
                        Insert on this route
                      </button>
                    </div>
                  ))}
                  <small>
                    Saving creates a local draft. Existing workflow versions and permissions stay unchanged.
                  </small>
                </div>
              )}
              {adding && (
                <button className="studio-cancel" onClick={() => add(false)}>
                  Cancel insertion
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
                    <select name="edge" defaultValue={route || routes[0]?.id}>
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
            </fieldset>
          ))}
      </div>
    </div>
  )
}
