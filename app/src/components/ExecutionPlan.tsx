import type { ManagedProcess } from '../domain/process-catalog'
import { ReceiptCode } from './ReceiptCode'
import {PlanReview} from './PlanReview'
import { useState } from 'react'
import { Bot, ClipboardList, UserRound, Workflow } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import { executionPlan, invoiceMatchStep, invoiceRecipe, type Cadence } from '../domain/execution-plan'
import { draftBusinessSkill, renderAgentSkill } from '../domain/business-skill'
import { downloadText } from '../ui/workbench'

export function ExecutionPlan({ blueprint, owner, cadence, change, process, collection }: {
  collection?:Collection
  process?:ManagedProcess;
  blueprint:Blueprint; owner:string; cadence:Cadence; change:(value:Cadence)=>void
}) {
  const [review,showReview]=useState(false)
  const match = cadence==='Recurring' ? invoiceMatchStep(blueprint,collection) : undefined
  const rows = executionPlan(blueprint, owner, cadence, collection)
  const [status, say] = useState('')
  return <article className="allocation">
    <div className="pf-between"><h2>Who should do each step?</h2>
      <div className="pf-tools">{(['One case','Recurring'] as const).map(option=>
        <button type="button" key={option} aria-pressed={cadence===option} onClick={()=>{ change(option); say('') }}>{option}</button>)}</div></div>
    <p>{cadence==='Recurring' ? 'Compare reusable skills and workflow steps for your team.' : 'See what a person can do with Cowork for a single case.'} Expand a step to see why.</p>
    {process&&<button type="button" aria-pressed={review} onClick={()=>showReview(!review)}>{review?'Back to suggestions':'Review step assignments'}</button>}
    {review&&process?<PlanReview key={JSON.stringify([process.id,process.version,blueprint.id,blueprint.version,cadence])} p={process} b={blueprint} mode={cadence} collection={collection}/>:rows.map(({node:n,method,reason,handoff,responsible,invoiceEvidence},i)=>{
      const Icon = method==='Person'?UserRound:method==='Business skill'?ClipboardList:method==='Workflow'?Workflow:Bot
      return <details key={n.id} className="pf-step">
        <summary><span>{i+1}. {n.label}</span><strong><Icon/> {method}{n.id===match && ' · Python option'}</strong></summary>
        <div className="step-body">
          <small>{n.lane} · {n.kind}</small><p>{n.description}</p>
          <b>Why this fits</b><p>{reason}</p><b>Next action · {responsible}</b><p>{handoff}</p>
          {n.id===match && <ReceiptCode/>}
          <div className="pf-tools">
            {method==='Cowork' && <button type="button" onClick={()=>void navigator.clipboard.writeText(handoff).then(()=>say('Prompt copied for Cowork.'),()=>say('Select and copy the prompt above.'))}>Copy Cowork prompt</button>}
            {method==='Business skill' && <button type="button" onClick={()=>{
              try { downloadText('SKILL.md',renderAgentSkill(draftBusinessSkill(blueprint)),'text/markdown'); say('Review the full process skill and its sources before use.') }
              catch { say('Verify this blueprint in the editor before exporting.') }
            }}>Download process skill draft</button>}
            {n.kind==='read' && invoiceEvidence && <a href={invoiceRecipe} target="_blank" rel="noreferrer">Three-way match recipe ↗</a>}
          </div>
          {blueprint.edges.filter(e=>e.from===n.id).map(e=><small key={e.id}>{e.label || 'Next'} → {blueprint.nodes.find(x=>x.id===e.to)?.label}</small>)}
        </div>
      </details>
    })}
    <p role="status">{status}</p>
    <small>Planning suggestions only. Studio drafts use the agents in the blueprint. Configure connections, skills and approvals separately.</small>
  </article>
}
