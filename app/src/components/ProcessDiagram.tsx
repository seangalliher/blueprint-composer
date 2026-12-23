import { useLayoutEffect, useRef, useState } from 'react'
import { LaneBoard, type Context } from './LaneBoard'
import { VisualEditor, type SaveDesign } from './VisualEditor'
import { ArrowLeft, Maximize2, X, PencilLine, Rows3, Network } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import { BlueprintCanvas } from './BlueprintCanvas'
import { KindIcon, nodeKinds } from '../ui/Controls'

export function ProcessDiagram({
  blueprint,
  save,
  scope = '',
  workspace,
  ...context
}: Context & {
  blueprint: Blueprint
  save?: SaveDesign
  scope?: string
  workspace?: { title: React.ReactNode; back: () => void; details: () => void }
}) {
  const [lanes, showLanes] = useState(true)
  const [editing, edit] = useState(false)
  const [id, select] = useState(blueprint.nodes[0]?.id)
  const [inspecting, inspect] = useState(false)
  const detail = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = detail.current
    if (!workspace || !panel || !inspecting) return
    const selected = panel.parentElement?.querySelector(
      '.lane-card[aria-pressed=true], .react-flow__node.selected',
    )
    const bounds = selected?.getBoundingClientRect()
    panel.style.bottom = bounds && bounds.bottom > innerHeight / 2 ? 'auto' : '16px'
    panel.style.top = bounds && bounds.bottom > innerHeight / 2 ? '120px' : 'auto'
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape' && !editing) inspect(false)
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [workspace, id, inspecting, editing, lanes])
  function pick(next: string) {
    select(next)
    inspect(true)
  }
  const dialog = useRef<HTMLDialogElement>(null)
  const [expanded, expand] = useState(false)
  const step = blueprint.nodes.find((n) => n.id === id) ?? blueprint.nodes[0]
  if (!step) return <p>No steps yet.</p>
  const canvas = (
    <>
      {lanes ? (
        <LaneBoard {...context} blueprint={blueprint} selected={step.id} select={pick} />
      ) : (
        <BlueprintCanvas embedded blueprint={blueprint} selectedId={step.id} onSelect={pick} />
      )}
      {(!workspace || inspecting) && (
        <div ref={detail} className="diagram-detail" aria-live="polite">
          {workspace && (
            <button aria-label="Close step details" onClick={() => inspect(false)}>
              <X />
            </button>
          )}
          <small>
            <KindIcon kind={step.kind} size={16} /> {nodeKinds[step.kind].label} · {step.lane}
          </small>
          <strong>{step.label}</strong>
          <p>{step.description}</p>
          <div className="diagram-next">
            {blueprint.edges
              .filter((e) => e.from === step.id)
              .map((e) => (
                <button key={e.id} onClick={() => select(e.to)}>
                  {e.label || 'Next'} → {blueprint.nodes.find((n) => n.id === e.to)?.label}
                </button>
              ))}
          </div>
        </div>
      )}
    </>
  )
  const choices = (
    <div className="pf-actions">
      <button aria-pressed={lanes} onClick={() => showLanes(true)}>
        <Rows3 />
        Swimlanes
      </button>
      <button aria-pressed={!lanes} onClick={() => showLanes(false)}>
        <Network />
        Flow
      </button>
    </div>
  )
  return (
    <div className="process-diagram">
      {workspace ? (
        <div className="sheet-head">
          <button onClick={workspace.back}>
            <ArrowLeft />
            Portfolio
          </button>
          {workspace.title}
          {choices}
          <button onClick={workspace.details}>Process details</button>
          {save && (
            <button className="pf-primary" onClick={() => edit(true)}>
              <PencilLine />
              Edit diagram
            </button>
          )}
        </div>
      ) : (
        <div className="pf-between diagram-switch">
          {choices}
          <div className="pf-actions">
            {save && (
              <button onClick={() => edit(true)}>
                <PencilLine />
                Edit diagram
              </button>
            )}
            <button
              className="diagram-expand"
              onClick={() => {
                expand(true)
                dialog.current?.showModal()
              }}
            >
              <Maximize2 /> Expand
            </button>
          </div>
        </div>
      )}
      {editing && save && (
        <VisualEditor
          original={blueprint}
          selected={id}
          select={select}
          save={save}
          close={() => edit(false)}
          context={context}
          scope={scope}
        />
      )}
      {!expanded && canvas}
      <dialog ref={dialog} aria-label={blueprint.name} onClose={() => expand(false)}>
        <div className="pf-between">
          <strong>{blueprint.name}</strong>
          {choices}
          <button onClick={() => dialog.current?.close()}>
            <X /> Close diagram
          </button>
        </div>
        {expanded && canvas}
      </dialog>
    </div>
  )
}
