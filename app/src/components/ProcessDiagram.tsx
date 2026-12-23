import { useRef, useState } from 'react'
import { LaneBoard, type Context } from './LaneBoard'
import { VisualEditor, type StudioSpace, type SaveDesign } from './VisualEditor'
import { Maximize2, X, PencilLine, Rows3, Network } from 'lucide-react'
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
  workspace?: StudioSpace
}) {
  const [lanes, showLanes] = useState(true)
  const [editing, edit] = useState(false)
  const [id, select] = useState(blueprint.nodes[0]?.id)
  const dialog = useRef<HTMLDialogElement>(null)
  const [expanded, expand] = useState(false)
  const step = blueprint.nodes.find((n) => n.id === id) ?? blueprint.nodes[0]
  if (!step) return <p>No steps yet.</p>
  const editor = save && (
    <VisualEditor
      original={blueprint}
      selected={id}
      select={select}
      save={save}
      context={context}
      scope={scope}
      workspace={workspace}
      initialFlow={!lanes}
      close={() => edit(false)}
    />
  )
  if (workspace && editor) return editor
  const canvas = (
    <>
      {lanes ? (
        <LaneBoard {...context} blueprint={blueprint} selected={step.id} select={select} />
      ) : (
        <BlueprintCanvas embedded blueprint={blueprint} selectedId={step.id} onSelect={select} />
      )}
      <div className="diagram-detail" aria-live="polite">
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
      {editing && (
        <dialog
          aria-label="Edit blueprint"
          className="embedded-studio"
          ref={(el) => {
            if (el && !el.open) el.showModal()
          }}
          onCancel={(e) => e.preventDefault()}
        >
          {editor}
        </dialog>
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
