import { externalAgentCall, possibleTaskStep, type AssetUse } from './existing-assets'
import { studioWorkflowIdentity, type WorkflowLink } from './process-catalog'
import { checkedHistory, baselineTarget, type BaselineTarget } from './workflow-baseline'
import { starts } from './workflow-start'

type Direction = NonNullable<AssetUse['handoff']>['direction']

// The parent checks the live local assignment before rendering the control.
export function handoffTarget(use:AssetUse, link:WorkflowLink) {
  const identity=studioWorkflowIdentity(link.url)
  if(!identity || link.linkedAt!==use.handoff?.linkedAt || link.blueprintVersion!==use.blueprintVersion)return
  return baselineTarget.parse({
    ...identity,linkedAt:link.linkedAt,company:use.company,companyVersion:use.companyVersion,
    process:use.process,processVersion:use.processVersion,blueprint:use.blueprint,blueprintVersion:use.blueprintVersion,
  })
}

const labels={...starts,manual:'Manual',unknown:'Unrecognized'}
export function handoffEvidence(target:BaselineTarget,direction:Direction,history:unknown) {
  const records=checkedHistory(history,target)
  const latest=records[0]
  if(!latest)return 'No definition saved for this link. Check the workflow in Current-state blueprints.'
  const {target:t,map}=latest
  if(t.companyVersion!==target.companyVersion || t.processVersion!==target.processVersion ||
    t.blueprintVersion!==target.blueprintVersion)
    return 'The saved definition belongs to an earlier revision. Check the workflow again before comparing.'
  const paths=new Map<number,string>()
  const calls=map.steps.flatMap(step=>{
    const path=(step.parent ? paths.get(step.parent)+' → '+step.branch+' → ' : '')+'Step '+step.id+' · '+step.label
    paths.set(step.id,path)
    return externalAgentCall(step.role)
      ? [{id:step.id,path,waits:step.role==='Agent call and wait'}] : []
  })
  const kind=map.start.kind
  const result=direction==='agent-starts'
    ? kind==='agent'?'The trigger type matches. The calling agent’s identity is unknown.'
      :kind==='unknown'?'The saved trigger cannot confirm an agent start.'
      :'Check this handoff. The saved trigger differs from the agent start the owner described.'
    :direction==='calls-agent' ? calls.length
      ? 'The design calls an external agent. The identity of the agent is unconfirmed.'
      : 'No recognized external agent call. Inline steps cannot establish a call to this external agent.'
      :'The saved map cannot verify which Cowork task the workflow starts.'
  const candidates=map.steps.filter(s=>direction==='starts-task'?possibleTaskStep(s.role)
    :direction==='calls-agent' && externalAgentCall(s.role))
    .map(s=>({step:s.id,path:paths.get(s.id)!,role:s.role}))
  return {snapshot:latest.id,candidates,checkedAt:map.start.checkedAt,trigger:labels[kind],result,calls,
    inline:map.steps.filter(s=>s.role==='Inline agent').length,steps:map.steps.length}
}
