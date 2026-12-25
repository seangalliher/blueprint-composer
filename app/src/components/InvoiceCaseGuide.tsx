import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Blueprint } from '../domain/contracts'
import { matchInvoice, type Collection } from '../domain/collections'
import { Modal } from '../ui/Controls'
import { LaneBoard } from './LaneBoard'
import { LayerContext } from './MapLayers'

type Props = {
  blueprint: Blueprint
  collection: Collection
  row: Collection['cases'][number]
  reviewer: string
  measure: string
}

export function InvoiceCaseGuide({ blueprint, collection, row, reviewer, measure }: Props) {
  const id = useId()
  const [selected, select] = useState<string>()
  const { businessSkill, skill, agent, workflow } = collection.assets
  const matches = matchInvoice(row) === 'match'
  const difference = row.invoiced - row.received
  const comparison = difference
    ? 'The invoice shows ' + Math.abs(difference) + (Math.abs(difference) === 1 ? ' unit ' : ' units ') +
      (difference > 0 ? 'more' : 'fewer') + ' than the receipt.'
    : 'The invoice and receipt agree, but the order quantity differs.'
  const stops = [
    { step: businessSkill.readStep, kind: 'read', title: 'Gather evidence',
      text: 'Find the order, receipt and invoice for the same line. Check that they use the same unit.' },
    { step: skill.ruleStep, kind: 'rule', title: 'Compare quantities',
      text: matches ? 'All three quantities match. Price and duplicate checks are still needed.'
        : comparison + ' Investigate the difference before proceeding.' },
    { step: agent.agentStep, kind: 'agent', title: 'Agent advice',
      text: matches ? 'If the other checks pass, there is no quantity exception to explain. The agent cannot authorize payment.'
        : 'The agent can summarize the discrepancy and suggest what to verify. Missing evidence still needs investigation.' },
    { step: workflow.reviewStep, kind: 'approval', title: 'Human review',
      text: reviewer + ' reviews a proposed resolution when the evidence is complete. This decision cannot post or pay the invoice.' },
  ]
  const active = stops.findIndex(stop => stop.step === selected)
  const node = blueprint.nodes.find(n => n.id === selected)
  const stop = stops[active]
  const close = () => select(undefined)
  return <>
    <button type="button" onClick={() => select(stops[0].step)}>Walk through this case</button>
    {selected && createPortal(
      <Modal className="compare-plan case-guide" title={row.name} titleId={id} onClose={close}>
        <div>
          <strong>{row.ordered} ordered · {row.received} received · {row.invoiced} invoiced</strong>
          <div>Design preview · No workflow runs.</div>
        </div>
        <div className="compare-picker" role="group" aria-label="Case checkpoints">
          {stops.map((item,i) => <button key={item.kind} aria-pressed={active === i}
            onClick={() => select(item.step)}>{i + 1}. {item.title}</button>)}
        </div>
        <div aria-live="polite" aria-atomic="true">
          {active !== 3 && <strong>{node?.label ?? 'Missing step'}</strong>}
          <div>{stop && node?.kind !== stop.kind ? 'Check the step link before relying on this design.' : stop?.text ?? node?.description}</div>
          {active === 3 && <div>Measure the result · {measure}</div>}
        </div>
        <div className="compare-picker">
          {active === 3 ? <button onClick={close}>Return to case</button>
            : <button onClick={() => select(stops[active + 1].step)}>{active < 0 ? 'Restart walkthrough' : 'Next checkpoint'} →</button>}
        </div>
        <LayerContext.Provider value={null}>
          <div className="wi-case">
            <LaneBoard blueprint={blueprint} collection={collection} selected={selected} select={select}/>
          </div>
        </LayerContext.Provider>
      </Modal>, document.body)}
  </>
}
