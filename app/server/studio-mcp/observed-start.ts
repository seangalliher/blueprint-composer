import { z } from 'zod'
import { studioWorkflowIdentity } from '../../src/domain/process-catalog.js'
import { observedStart, type ObservedStart } from '../../src/domain/observed-start.js'
import { intervals, recurrence } from '../../src/domain/reconciliation.js'
import { SHARED_AGENT_NODE_API_ID, SHARED_AGENT_NODE_OPERATION_ID } from './workflow-compiler.js'

const finance = '/providers/Microsoft.PowerApps/apis/shared_dynamicsax'
const object = (value:unknown):Record<string,unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : undefined

function host(step:Record<string,unknown>) {
  return object(object(step.inputs)?.host)
}

function classify(triggers:unknown):Pick<ObservedStart,'kind'|'interval'|'scheduleLimits'> {
  const entries = Object.values(object(triggers) ?? {})
  const start = entries.length===1 && object(entries[0])
  if (!start) return {kind:'unknown'}
  if (start.type==='Request') {
    if (start.kind==='Button') return {kind:'manual'}
    if (start.kind==='Skills') return {kind:'agent'}
  }
  if (start.type==='Recurrence') {
    const cadence = object(start.recurrence)
    const interval = intervals.find(value=>{
      const target = recurrence(value)
      return cadence?.frequency===target.frequency && cadence.interval===target.interval
    })
    // Report the presence of extra constraints without disclosing expressions or values.
    const limits:NonNullable<ObservedStart['scheduleLimits']>=[]
    if (cadence?.timeZone!==undefined && cadence.timeZone!=='UTC') limits.push('Time zone')
    if (cadence?.schedule!==undefined) limits.push('Calendar')
    if (cadence?.startTime!==undefined) limits.push('Start time')
    if (start.conditions!==undefined) limits.push('Trigger conditions')
    if (Object.keys(cadence ?? {}).some(key=>!['frequency','interval','timeZone','schedule','startTime'].includes(key)) ||
      Object.keys(start).some(key=>!['type','recurrence','conditions','metadata'].includes(key))) limits.push('Other settings')
    return {kind:'schedule',interval,...(limits.length ? {scheduleLimits:limits} : {})}
  }
  if (start.type==='OpenApiConnectionWebhook' || start.type==='OpenApiConnection') {
    const source = host(start)
    if (start.type==='OpenApiConnectionWebhook' && source?.apiId===finance &&
      source.operationId==='SubscribeOnABusinessEvent') return {kind:'finance'}
    if (typeof source?.operationId==='string' && source.operationId && typeof source.apiId==='string' && source.apiId)
      return {kind:'event'}
  }
  return {kind:'unknown'}
}

export function readStart(payload:unknown, environmentId:string, workflowId:string, checkedAt:string):ObservedStart {
  const root = z.object({workflowId:z.string(),environmentId:z.string(),editUrl:z.string().optional(),
    definition:z.object({triggers:z.unknown(),actions:z.unknown()})}).parse(payload)
  const matches = (env:string,id:string)=>env.toLowerCase()===environmentId.toLowerCase() && id.toLowerCase()===workflowId.toLowerCase()
  const identity = root.editUrl === undefined ? undefined : studioWorkflowIdentity(root.editUrl)
  if (!matches(root.environmentId,root.workflowId) || (root.editUrl !== undefined &&
    (!identity || !matches(identity.environmentId,identity.workflowId)))) throw Error()
  let agents = 0
  let erpMcp = 0
  let financeReads = 0
  let remaining = 1000
  function scan(actions:unknown,depth:number) {
    const entries = object(actions)
    if (!entries || depth>32) throw Error()
    for (const value of Object.values(entries)) {
      const action = object(value)
      if (!action || --remaining<0) throw Error()
      if (action.type==='OpenApiConnection') {
        const source = host(action)
        if (source?.apiId===SHARED_AGENT_NODE_API_ID && source.operationId===SHARED_AGENT_NODE_OPERATION_ID) agents++
        if (source?.apiId===finance && source.operationId==='InvokeMCP') erpMcp++
        if (source?.apiId===finance && source.operationId==='GetItems') financeReads++
      }
      if (['If','Scope','Foreach','Until'].includes(String(action.type))) scan(action.actions,depth+1)
      if (action.type==='If' && action.else!==undefined) scan(object(action.else)?.actions,depth+1)
      if (action.type==='Switch') {
        for (const branch of Object.values(object(action.cases) ?? {})) scan(object(branch)?.actions,depth+1)
        if (action.default!==undefined) scan(object(action.default)?.actions,depth+1)
      }
    }
  }
  scan(root.definition.actions,0)
  return observedStart.parse({checkedAt,...classify(root.definition.triggers),agents,erpMcp,financeReads})
}
