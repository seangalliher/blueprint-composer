import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Blueprint } from '../domain/contracts'
import { Modal } from '../ui/Controls'
import { LaneBoard } from './LaneBoard'
import { LayerContext } from './MapLayers'

export function ProcedurePreview({ blueprint, close, correct }: {
  blueprint: Blueprint
  close: () => void
  correct?: (index: number) => void
}) {
  const title = useId()
  const [history, visit] = useState([blueprint.nodes[0].id])
  const node = blueprint.nodes.find(n => n.id === history.at(-1))!
  const index = /^step-(\d+)$/.exec(node.id)
  const routes = blueprint.edges.filter(e => e.from === node.id)
  function select(id:string) {
    if (id !== node.id) visit([...history, id])
  }
  return createPortal(
    <Modal title="Preview blueprint" titleId={title} className="compare-plan case-guide" onClose={close}>
      <div><strong>{blueprint.name}</strong> · Unsaved design. No workflow runs or approval requests.</div>
      <div aria-live="polite" aria-atomic="true">
        <strong>{node.lane} · {node.label}</strong>
        {node.id === 'document-approval' && <div>Process owner review is the final design check, separate from any approval in your procedure.</div>}
      </div>
      <div className="compare-picker">
        {history.length > 1 && <button onClick={() => visit(history.slice(0,-1))}>Back one step</button>}
        {routes.map(edge => <button key={edge.id} onClick={() => select(edge.to)}>
          {edge.label || 'Next'} → {blueprint.nodes.find(n => n.id === edge.to)?.label}
        </button>)}
        {index && correct && <button onClick={() => correct(Number(index[1]) - 1)}>Edit step {index[1]}</button>}
        {!routes.length && <button onClick={close}>Return to procedure</button>}
      </div>
      <LayerContext.Provider value={null}>
        <div className="wi-case">
          <LaneBoard blueprint={blueprint} selected={node.id} select={id => visit([id])}/>
        </div>
      </LayerContext.Provider>
    </Modal>, document.body)
}
