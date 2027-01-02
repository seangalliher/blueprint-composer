import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import { ChangePlans } from './ChangePlans'

// Keep the stored stage key compatible with earlier workspace links.
const stageName=(stage:Stage)=>stage==='Build'?'Deploy':stage
const stages=['Design','Simulate','Build','Operate','Improve'] as const
export type Stage=typeof stages[number]

export function ProcessStages({scope,stage,change}:{scope:'Company'|'Business area'|'Process';stage:Stage; change:(stage:Stage)=>void}) {
  return <div role="group" aria-label={scope+' lifecycle'} className="process-stages">
    {stages.map(s=><button key={s} aria-pressed={s===stage} onClick={()=>change(s)}>{stageName(s)}</button>)}
  </div>
}

export function ProcessLifecycle({stage,process:p,design,company,blocked,policyBlocked,open,simulate,build}:{
  stage:Stage
  process:ManagedProcess
  design:Blueprint
  company:string
  blocked:boolean
  policyBlocked?:boolean
  open:(p:ManagedProcess,tab:'Overview'|'Blueprint'|'Workflows'|'Agents'|'Outcomes',step?:string)=>void
  simulate:ReactNode
  build:()=>void
}) {
  const comparison=<ChangePlans company={company} scope={{
    company,source:p.id,version:p.version,blueprint:design.id,revision:design.version,
  }} edit={!blocked && design.nodes.length?step=>open(p,'Blueprint',step):undefined}/>
  const current=p.workflows.filter(w=>w.blueprintVersion===design.version)
  const earlier=p.workflows.filter(w=>w.blueprintVersion!==design.version)
  const published=current.filter(w=>w.lifecycle==='published')
  return <div className="studio-cycle">
    <strong>{stageName(stage)}</strong>
    {stage==='Design' && <div className="pf-actions">
      <button className={policyBlocked?undefined:'pf-primary'} disabled={blocked || !design.nodes.length} onClick={()=>open(p,'Blueprint')}>Open blueprint <ArrowRight/></button>
      <button onClick={()=>open(p,'Overview')}>Process details</button>
      <button onClick={()=>open(p,'Agents')}>Responsibilities</button>
    </div>}
    {stage==='Simulate' && <>
      <p>Estimate what a change could save. Adjust the assumptions and compare with today's process. Results are projections.</p>
      <div className="pf-actions">{simulate}</div>
    </>}
    {stage==='Build' && <>
      {!policyBlocked && <p>Prepare a workflow from blueprint v{design.version}. Check connections and approvals before deploying.</p>}
      {!design.nodes.length ? <p>Add steps to the blueprint first.</p> : blocked && <p>Resolve the pending workspace check before building.</p>}
      <div className="pf-actions">
        <button className="pf-primary" disabled={blocked || policyBlocked || !design.nodes.length} onClick={build}>Create workflow</button>
        <button onClick={()=>open(p,'Workflows')}>Workflows</button>
      </div>
    </>}
    {stage==='Operate' && <>
      <p>{published.length ? 'Marked published for this revision · '+published.length : 'No workflow marked published for this revision.'} These are saved links. Confirm live status and results separately.</p>
      {earlier.length>0 && <p>Review {earlier.length} links to other revisions before comparing results.</p>}
      {!!p.workflows.length && <ul>{[...current,...earlier].map(w=><li key={w.url}>{w.name} · v{w.blueprintVersion} · {w.lifecycle}</li>)}</ul>}
      <div className="pf-actions">
        <button onClick={()=>open(p,'Workflows')}>Workflows</button>
        <button onClick={()=>open(p,'Outcomes')}>Outcomes</button>
        {comparison}
      </div>
    </>}
    {stage==='Improve' && <>
      <p>Review {p.outcome.metric} against the business goal. Use a company change plan to compare a proposal with its baseline.</p>
      <div className="pf-actions">
        <button onClick={()=>open(p,'Outcomes')}>Review outcomes</button>
        {comparison}
      </div>
    </>}
  </div>
}
