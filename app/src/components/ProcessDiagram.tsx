import { useRef, useState } from 'react'
import { LaneBoard, type Context } from './LaneBoard'
import { VisualEditor, type StudioSpace, type SaveDesign } from './VisualEditor'
import { Maximize2, X, PencilLine, Rows3, Network } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import { BlueprintCanvas } from './BlueprintCanvas'
import { KindIcon, nodeKinds } from '../ui/Controls'

import { LayerContext, type Trail } from './MapLayers'

type Props = Context & {
  clashSteps?:ReadonlyMap<string,string>
  blueprint: Blueprint
  save?: SaveDesign
  scope?: string
  workspace?: StudioSpace
  trail?: Trail
}
export function ProcessDiagram(props: Props) {
  return (
    <LayerContext.Provider value={props.trail ? { trail: props.trail, context: props } : null}>
      <Diagram {...props} />
    </LayerContext.Provider>
  )
}
function Diagram({ trail, blueprint, clashSteps, save, scope = '', workspace, ...context }: Props) {
  const [lanes, toggle] = useState(!trail?.flow)
  function showLanes(value: boolean) {
    toggle(value)
    trail?.update({ flow: !value })
  }
  const [editing, edit] = useState(false)
  const [localId, localSelect] = useState(blueprint.nodes[0]?.id)
  const id = trail?.step ?? localId
  function select(step: string) {
    localSelect(step)
    trail?.update({ step })
  }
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
        <LaneBoard {...context} clashSteps={clashSteps} blueprint={blueprint} selected={step.id} select={select} />
      ) : (
        <div className="studio map-flow">
          <div className="studio-stage">
            <div>
              <BlueprintCanvas clashSteps={clashSteps} embedded studio blueprint={blueprint} selectedId={step.id} onSelect={select} />
            </div>
          </div>
        </div>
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
          {trail && <button onClick={() => trail.implementation(step.id)}>View implementation</button>}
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
