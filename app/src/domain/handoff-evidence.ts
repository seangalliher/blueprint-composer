import { z } from 'zod'
import type { AssetUse } from './existing-assets'
import { studioWorkflowIdentity, type WorkflowLink } from './process-catalog'
import { baseline, baselineTarget, mapKey, type BaselineTarget } from './workflow-baseline'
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
  const records=z.array(baseline).max(10).parse(history)
  if(records.some(record=>mapKey(record.target)!==mapKey(target)))throw Error('Different workflow scope')
  const latest=records[0]
  if(!latest)return 'No definition saved for this link. Check the workflow in Current-state blueprints.'
  const {target:t,map}=latest
  if(t.companyVersion!==target.companyVersion || t.processVersion!==target.processVersion ||
    t.blueprintVersion!==target.blueprintVersion)
    return 'The saved definition belongs to an earlier revision. Check the workflow again before comparing.'
  const kind=map.start.kind
  const result=direction==='agent-starts'
    ? kind==='agent'?'The trigger type matches. The calling agent’s identity is unknown.'
      :kind==='unknown'?'The saved trigger cannot confirm an agent start.'
      :'Check this handoff. The saved trigger differs from the agent start the owner described.'
    :direction==='calls-agent'?'Inline steps cannot establish a call to this external agent.'
      :'The saved map cannot verify which Cowork task the workflow starts.'
  return {checkedAt:map.start.checkedAt,trigger:labels[kind],result,
    inline:map.steps.filter(s=>s.role==='Inline agent').length,steps:map.steps.length}
}
