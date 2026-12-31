import { actionLocations, AUTOMATION_LIMITS } from '../automation-import.js'
import { portableSecretField, portableTextIssue } from '../../src/domain/process-packs.js'
import { currentState, type CurrentState } from '../../src/domain/current-state.js'
import { readStart } from './observed-start.js'
import { SHARED_AGENT_NODE_API_ID, SHARED_AGENT_NODE_OPERATION_ID } from './workflow-compiler.js'

type Step = CurrentState['steps'][number]
type Dict = Record<string,unknown>
const roles = new Map<string,Step['role']>([
  ['If','Decision'],['Switch','Choice'],['Foreach','For each'],['Until','Repeat until'],['Scope','Group'],
  ['Workflow','Child workflow'],['Wait','Wait'],['Terminate','End'],
  ...['Compose','Select','ParseJson','Query','InitializeVariable','SetVariable'].map(t=>[t,'Action'] as const),
])
function role(action:Dict):Step['role'] {
  if (action.type==='OpenApiConnection' || action.type==='OpenApiConnectionWebhook') {
    const host=(action.inputs as Dict | undefined)?.host as Dict | undefined
    if(host?.apiId==='/providers/Microsoft.PowerApps/apis/shared_microsoftcopilotstudio'){
      if(host.operationId==='ExecuteCopilot')return 'Agent call'
      if(host.operationId==='ExecuteCopilotAsyncV2')return 'Agent call and wait'
    }
  }
  if (action.type === 'OpenApiConnection') {
    const h = (action.inputs as Dict | undefined)?.host as Dict | undefined
    if (h?.apiId===SHARED_AGENT_NODE_API_ID && h.operationId===SHARED_AGENT_NODE_OPERATION_ID) return 'Inline agent'
    if (h?.apiId==='/providers/Microsoft.PowerApps/apis/shared_dynamicsax') {
      if (h.operationId==='GetItems') return 'Finance read'
      if (h.operationId==='InvokeMCP') return 'ERP MCP'
    }
  }
  if (['OpenApiConnection','OpenApiConnectionWebhook','ApiConnection','ApiConnectionWebhook'].includes(String(action.type))) return 'Connector'
  return roles.get(String(action.type)) ?? 'Other'
}

// The caller checks the Studio session before and after the read. Do not
// project inputs, expressions, case values, raw identifiers or bindings.
export function projectCurrentState(payload:unknown, environmentId:string, workflowId:string, checkedAt:string) {
  const definition = (payload as Dict).definition as Dict
  if (Buffer.byteLength(JSON.stringify(definition),'utf8')>AUTOMATION_LIMITS.entryBytes) throw Error()
  actionLocations(definition,'')
  if (Object.keys(definition.triggers as Dict).length !== 1) throw Error()
  const start = readStart(payload,environmentId,workflowId,checkedAt)
  const steps: Step[] = []
  let edges = 0
  function visit(actions:Record<string,Dict>, parent?:number, branch?:string) {
    const pending = new Map(Object.entries(actions))
    const ids = new Map<string,number>()
    while (pending.size) {
      const ready = [...pending].filter(([,a])=>Object.keys((a.runAfter ?? {}) as Dict).every(k=>ids.has(k)))
      if (!ready.length) throw Error()
      for (const [name,action] of ready) {
        const id = steps.length+1
        const after = Object.entries((action.runAfter ?? {}) as Dict).map(([key,value])=>({id:ids.get(key)!,states:value as Step['after'][number]['states']}))
        if ((edges+=after.length)>1000) throw Error()
        const label = portableSecretField(name,action) || portableTextIssue(name) || /[a-zA-Z0-9]{24,}/.test(name)
          ? 'Step '+id : name.replaceAll('_',' ').trim() || 'Step '+id
        steps.push({id,label,role:role(action),after,...(parent ? {parent,branch} : {})})
        ids.set(name,id)
        pending.delete(name)
      }
    }
    for (const [name,id] of ids) {
      const a = actions[name]
      if (a.type==='Switch') {
        Object.values(a.cases as Record<string,Dict>).forEach((v,i)=>visit(v.actions as Record<string,Dict>,id,'Case '+(i+1)))
        if (a.default) visit((a.default as Dict).actions as Record<string,Dict>,id,'Default')
      } else if (['If','Scope','Until','Foreach'].includes(String(a.type))) {
        visit(a.actions as Record<string,Dict>,id,a.type==='If'?'Yes':'Inside')
        if (a.type==='If' && a.else) visit((a.else as Dict).actions as Record<string,Dict>,id,'No')
      }
    }
  }
  visit(definition.actions as Record<string,Dict>)
  return currentState.parse({environmentId,workflowId,start,steps})
}
