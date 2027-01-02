import { DatabaseSync } from 'node:sqlite'
import { REPO_ROOT } from '../paths.js'
import { invoicePilot } from './invoice-pilot.js'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import * as domain from '../../src/domain/index.js'
import { initialProcessCatalog } from '../../src/domain/process-catalog.js'
import { addReviewAgent } from '../../src/domain/review-agents.js'
import { studioMcpValidationSchema } from '../../src/ui/studio-mcp-client.js'
import { matchesCoverage, matchesValidationPlan } from '../../src/domain/studio-coverage.js'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { BlueprintStore } from '../store.js'
import { reviewForCreation } from './process-recovery.js'
import { projectWorkflowGroup, workflowGroupingPlan } from './grouping.js'
import { buildStudioDraftPlan } from '../../src/domain/studio-draft.js'
import { manualDesign, designProcess } from '../microsoft-catalog.js'
import { EMBEDDED_AGENT_NODE_BINDING, reviewHandoffs, resolvePlanModelSeriesMap } from './workflow-compiler.js'
import { pilotGrants } from './guided.js'
import { approvalPreview } from './approval-preview.js'
import { rehearsalGate, modelApprovals } from '../../src/domain/procedure-approvals.js'
import { reconcileProcedure } from '../../src/domain/procedure-review.js'
import { createApp } from '../app.js'
import { extractAgentNodeConnections, parseValidationFindings, StudioMcpWorkflowAuthor } from './author.js'
import { StudioConnection } from './connection.js'
import { contractFingerprint, snapshotTool, type ContractSnapshot } from './contract.js'
import { FakeBridge, type FakeResult } from './fake-bridge.js'
import { processAgentOutline, reviewedProcessDraft, approvedPublishGrants, authoringGrants, BRIDGE_TOOLS, StudioPolicy, type Grant, type ToolDescriptor } from './policy.js'
import type { StudioPublisherOptions } from './publish.js'
import { StudioMcpSession } from './session.js'
import { compileStudioWorkflowDefinition, escapeLogicAppsLiteral, verifyWorkflowDefinitionReadback, type AgentNodeConnectionBinding } from './workflow-compiler.js'

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pbc-mcp-author-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

// Studio issues GUIDs without RFC UUID version or variant bits.
const SANDBOX_ENV_ID = '11111111-1111-f111-1111-111111111111'
const SANDBOX_ENV_B_ID = '33333333-3333-a333-3333-333333333333'
const CREATED_FLOW_ID = '22222222-2222-e222-2222-222222222222'

const VERIFIED_AGENT_NODE_BINDING: AgentNodeConnectionBinding = {
  connectionName: 'shared_copilotstudioagentnode_1',
  connectionReferenceLogicalName: 'pbc_sharedcopilotstudioagentnode_a1b2c',
  apiId: '/providers/Microsoft.PowerApps/apis/shared_copilotstudioagentnode',
  operationId: 'InvokeAgentNode',
}

const manageWorkflowsTool: ToolDescriptor = {
  name: 'manage_workflows',
  description: 'Manage Copilot Studio workflows.',
  inputSchema: { type: 'object', properties: { action: { type: 'string' }, parameters: { type: 'object' } }, required: ['action'] },
}

const publishableManageWorkflowsTool: ToolDescriptor = {
  ...manageWorkflowsTool,
  inputSchema: {
    type: 'object',
    properties: { action: { type: 'string', enum: ['validate', 'create', 'get_definition', 'get_summary', 'publish'] }, parameters: { type: 'object' } },
    required: ['action'],
  },
}

const discoverResourcesTool: ToolDescriptor = {
  name: 'discover_resources',
  description: 'Discover environment connections and operation schemas.',
  inputSchema: { type: 'object', properties: { action: { type: 'string' }, parameters: { type: 'object' } }, required: ['action'] },
}

function approvedBaseline(onlineTools: readonly ToolDescriptor[] = [manageWorkflowsTool, discoverResourcesTool]): ContractSnapshot {
  return {
    schemaVersion: 1,
    capturedAt: '2026-12-12T00:00:00.000Z',
    bridge: { version: '1.0.2', protocol: '2025-11-25' },
    ring: 'prod',
    environment: { type: 'Sandbox' },
    localTools: [],
    onlineTools: onlineTools.map(snapshotTool),
    calls: [],
    fingerprint: contractFingerprint(onlineTools),
  }
}

function samplePlan() {
  const blueprint = getSeedBlueprints()[0]
  const process = initialProcessCatalog([blueprint])[0]
  return { blueprint, process, plan: buildStudioDraftPlan(process, blueprint) }
}

const creationDescriptor = {
  action:'create', readOnly:false, destructive:false, inputSchema: {
    required:['displayName','definition'], properties:{ displayName:{type:'string'}, definition:{type:'object'},publish:{type:'boolean'} },
  },
}
const groupingTools: ToolDescriptor[] = [
  { name:'manage_agents',inputSchema:{type:'object',properties:{action:{type:'string',enum:['get_definition']}}} },
  { name: 'get_copilot_studio_skills', description: 'Read guidance', inputSchema: { type: 'object', properties: { name: {type:'string'}, path: {type:'string'} } } },
  { name: 'manage_processes', description: 'Process operations', inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['create','get','inspect'] } } } },
]

function makeMcpHarness(options: {
  teams?: boolean
  history?: string[]
  late?: {waiting:boolean}
  grouping?: boolean
  changedProcessSchema?: () => boolean
  outline?: { data:Record<string, unknown>; unsafe:boolean }
  createProcess?: (parameters: Record<string, unknown>) => unknown
  savedProcess?: { payload: Record<string, unknown>; unsafe?: boolean; onRead?: () => void }
  inspection?: { payload: Record<string, unknown>, unsafe?: boolean, onRead?: () => void }
  validationValid?: boolean
  tamperReadback?: boolean
  failReadbackOnce?: boolean
  loseCreateResponse?: boolean
  createFails?: boolean
  createDelayMs?: number
  omitAgentNodeConnection?: boolean
  onValidate?: () => Promise<void> | void
  /** Lets the harness answer the lifecycle reads and `publish` the way the live service does. */
  publishing?: {
    grants: readonly Grant[]
    tool: ToolDescriptor
    refuse?: boolean
    acceptOnly?: boolean
    /** The service never answers `publish`, so the call times out and the session's write latch closes. */
    hang?: boolean
    afterPublish?: () => void
    onSummaryRead?: () => Promise<void> | void
    /** Serves a read from the bridge's cache until the cache is cleared, as the live bridge does for up to a minute. */
    cacheReads?: boolean
  }
} = {}) {
  const persisted = new Map<string, { displayName: string; connectionReferences: unknown; definition: unknown; revision: string; envId: string; state: string }>()
  const calls: { action: string; parameters: Record<string, unknown> }[] = []
  const readCache = new Map<string, FakeResult>()
  let readbackAttempts = 0
  let tampered = options.tamperReadback ?? false
  /** Reads of the definition fail, as a transient service error would make them. */
  const identity = { environmentId: SANDBOX_ENV_ID, workflowId: CREATED_FLOW_ID }
  let definitionReadsFail = false
  let activeEnvId = SANDBOX_ENV_ID
  /** Answers a read from the bridge's cache, when the test asks for one, until the cache is cleared. Cached reads never reach the service, so `calls` does not list them. */
  const withReadCache = async (args: Record<string, unknown>, serve: () => Promise<FakeResult>): Promise<FakeResult> => {
    const action = String(args.action ?? '')
    const key = `${action}:${String(((args.parameters ?? {}) as Record<string, unknown>).workflowId ?? '')}`
    const cacheable = Boolean(options.publishing?.cacheReads) && (action === 'get_definition' || action === 'get_summary')
    const cached = cacheable ? readCache.get(key) : undefined
    if (cached) return cached
    const answer = await serve()
    if (cacheable) readCache.set(key, answer)
    return answer
  }
  const bridge = new FakeBridge({
    signedIn: true,
    account: { username: 'author@example.test', tenantId: '00000000-0000-4000-8000-000000000099' },
    environments: [
      { id: SANDBOX_ENV_ID, displayName: 'Contoso Sandbox A', type: 'Sandbox', location: 'unitedstates' },
      { id: SANDBOX_ENV_B_ID, displayName: 'Contoso Sandbox B', type: 'Sandbox', location: 'unitedstates' },
    ],
    onlineTools: [options.publishing?.tool ?? manageWorkflowsTool, discoverResourcesTool, ...(options.grouping ? groupingTools : [])],
    handlers: {
      copilot_studio_clear_read_cache: () => {
        readCache.clear()
        return { json: { cleared: true } }
      },
      copilot_studio_select_environment: (args) => {
        activeEnvId = String(args.environment ?? SANDBOX_ENV_ID)
        return { json: { selected: activeEnvId } }
      },
      manage_agents: args => {
        calls.push({action:'outline',parameters:args})
        return { json: options.outline?.data ?? {} }
      },
      manage_processes: args => {
        calls.push({ action: String(args.action), parameters: args })
        if (args.action === 'create' && options.createProcess) return { json: options.createProcess(args.parameters as Record<string, unknown>) }
        if (args.action === 'inspect') {
          options.inspection?.onRead?.()
          return { json: options.inspection?.payload ?? {} }
        }
        options.savedProcess?.onRead?.()
        return { json: options.savedProcess?.payload ?? {} }
      },
      get_copilot_studio_skills: args => {
        if (!options.grouping || args.name !== 'process-operations' || args.path !== 'SKILL.md') return { isError: true, text: 'Unavailable' }
        calls.push({action:'guide', parameters:args})
        return { json: {name:'process-operations/SKILL.md', text:'Reference assets only.'} }
      },
      discover_resources: (args) => {
        const action = String(args.action ?? '')
        if (options.grouping && action === 'describe_actions') {
          calls.push({action, parameters:args})
          if ((args.parameters as {tool:string}).tool==='manage_agents')
            return {json:{actions:[{action:'get_definition',readOnly:!options.outline?.unsafe,destructive:false,
              inputSchema:{properties:{agentId:{format:'uuid'},view:{enum:['full','outline']}}}}]}}
          if (options.savedProcess && (args.parameters as {actions:string[]}).actions[0] === 'get') {
            return {json:{actions:[{action:'get', readOnly:!options.savedProcess.unsafe, destructive:false,
              inputSchema:{properties:{agentId:{format:'uuid'},includeAssetStates:{type:'boolean'}}}}]}}
          }
          if (options.inspection && (args.parameters as {actions:string[]}).actions[0] === 'inspect') return { json: { actions: [{
            action: 'inspect', readOnly: true, destructive: !!options.inspection.unsafe,
            inputSchema: { properties: { agentId: {format:'uuid'}, windowDays:{type:'integer'}, runLimit:{type:'integer'} } },
          }] } }
          return {json:{actions:[options.changedProcessSchema?.()
            ? {...creationDescriptor,inputSchema:{...creationDescriptor.inputSchema,extra:true}} : creationDescriptor]}}
        }
        if (action === 'list_connections') {
          if (options.teams) return {json:{status:'succeeded',data:{environmentId:activeEnvId,connections:[
            {connectorId:'shared_teams',connectionId:'test',connectionReferenceLogicalName:'teams',status:'Connected',isOwner:true},
          ]}}}
          if (options.omitAgentNodeConnection) return { json: { connections: [] } }
          return {
            json: {
              connections: [{
                connectionName: VERIFIED_AGENT_NODE_BINDING.connectionName,
                connectionReferenceLogicalName: VERIFIED_AGENT_NODE_BINDING.connectionReferenceLogicalName,
                apiId: VERIFIED_AGENT_NODE_BINDING.apiId,
                operationId: VERIFIED_AGENT_NODE_BINDING.operationId,
                displayName: 'Copilot Studio Agent Node',
                status: 'Connected',
              }],
            },
          }
        }
        return { isError: true, text: `Unsupported discovery action ${action}` }
      },
      manage_workflows: (args) => withReadCache(args, async () => {
        const action = String(args.action ?? '')
        const parameters = (args.parameters ?? {}) as Record<string, unknown>
        calls.push({ action, parameters })
        if (action === 'validate') {
          if(options.teams) return {json:{valid:true,findings:[],...parameters}}
          await options.onValidate?.()
          if (options.validationValid === false) {
            return { json: { valid: false, findings: [{ severity: 'error', code: 'INVALID_SCHEMA', message: 'Missing required trigger input.' }] } }
          }
          return { json: { valid: true, findings: [{ severity: 'info', message: 'Definition passed static validation.' }] } }
        }
        if (action === 'create') {
          if (options.createDelayMs) await new Promise(resolveWait => setTimeout(resolveWait, options.createDelayMs))
          if (options.createFails) return { isError: true, text: 'Service busy.' }
          persisted.set(CREATED_FLOW_ID, {
            displayName: String(parameters.displayName ?? ''),
            connectionReferences: structuredClone(parameters.connections ?? parameters.connectionReferences),
            definition: structuredClone(parameters.definition),
            revision: 'rev-1',
            envId: activeEnvId,
            state: 'Draft',
          })
          if (options.loseCreateResponse) return { isError: true, text: 'Service busy.' }
          return {
            json: {
              workflowId: CREATED_FLOW_ID,
              revision: 'rev-1',
              editUrl: `https://copilotstudio.microsoft.com/environments/${activeEnvId}/flows/${CREATED_FLOW_ID}`,
            },
          }
        }
        if(options.teams && options.history){
          const saved=persisted.get(CREATED_FLOW_ID)!
          if(action==='list_runs') return {json:{items:options.history.map(runId=>({runId,status:options.late?.waiting?'Running':'Succeeded'}))}}
          if(action==='test'){
            options.history.push('run-125')
            if(options.late)return {json:{status:'succeeded',data:{}}}
            return {json:{runId:'run-125',executedRevision:saved.revision}}
          }
          if(action==='set_enabled'){
            if(parameters.enabled!==false)throw Error()
            saved.state='Draft'
            return {json:{success:true}}
          }
          if(action==='list_run_actions') return {json:{actions:['step_1_review_agent','Manager_review','Approval_result','Pending_owner_review','Revision_required']
            .map(actionName=>({actionName,status:actionName===(options.late?'Pending_owner_review':'Revision_required')?'Skipped':'Succeeded'}))}}
        }
        if (action === 'get_summary') {
          if(options.teams)return {json:{summary:{workflowId:CREATED_FLOW_ID,displayName:persisted.get(CREATED_FLOW_ID)?.displayName,state:persisted.get(CREATED_FLOW_ID)?.state}}}
          await options.publishing?.onSummaryRead?.()
          const stored = persisted.get(String(parameters.workflowId ?? ''))
          return stored ? { json: { status: 'succeeded', data: { summary: { state: stored.state } } } } : { isError: true, text: 'Not found.' }
        }
        if (action === 'publish') {
          const stored = persisted.get(String(parameters.workflowId ?? ''))
          if (!stored) return { isError: true, text: 'Not found.' }
          if (options.publishing?.refuse) return { json: { status: 'failed', error: { code: 'validation', message: 'The workflow has unresolved connections.' } } }
          if (options.publishing?.hang) return new Promise<FakeResult>(() => undefined)
          // The service accepted the request and has not finished: the state still reads Draft.
          if (options.publishing?.acceptOnly) return { json: { status: 'accepted', data: { workflowId: String(parameters.workflowId) } } }
          stored.state = 'Activated'
          options.publishing?.afterPublish?.()
          return { json: { status: 'succeeded', data: { workflowId: String(parameters.workflowId), publicationRequested: true } } }
        }
        if (action === 'get_definition') {
          if (definitionReadsFail) return { isError: true, text: 'The service is unavailable.' }
          readbackAttempts += 1
          if (options.failReadbackOnce && readbackAttempts === 1) {
            return { isError: true, text: 'Transient readback failure.' }
          }
          const workflowId = String(parameters.workflowId ?? '')
          const stored = persisted.get(workflowId)
          if (!stored) return { isError: true, text: 'Not found.' }
          const def = structuredClone(stored.definition) as { actions: Record<string, { inputs: { parameters: Record<string, unknown> } }> }
          if (tampered) {
            const firstKey = Object.keys(def.actions)[0]
            def.actions[firstKey].inputs.parameters['body/message'] = 'Tampered Agent Prompt'
          }
          return {
            json: {
              ...(options.teams?{...identity,connections:stored.connectionReferences,editUrl:'https://copilotstudio.microsoft.com/environments/'+activeEnvId+'/flows/'+workflowId}:{}),
              ...(options.grouping ? identity : { workflowId }),
              revision: stored.revision,
              displayName: stored.displayName,
              connectionReferences: stored.connectionReferences,
              definition: def,
            },
          }
        }
        return { isError: true, text: `Unsupported action ${action}` }
      }),
    },
  })

  const connection = new StudioConnection({
    allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'],
    openSession: async () => {
      await bridge.start()
      return StudioMcpSession.open({ transport: bridge.clientTransport, grants: options.publishing?.grants ?? authoringGrants, negotiation: 'legacy' })
    },
  })
  return { identity, grouping: options.grouping, bridge, connection, calls, persisted, tamper: (on = true) => { tampered = on }, failDefinitionReads: (on = true) => { definitionReadsFail = on } }
}

/** Serves the real routes over a loopback port, backed by the harness bridge, and returns a JSON poster and a closer. */
async function startPublishRoutes(harness: ReturnType<typeof makeMcpHarness>, dataDirectory: string, publisher?: StudioPublisherOptions, guided=false, rehearsalConnection?:()=>StudioConnection) {
  const runtime = createApp(domain, {
    dataDirectory,
    env: { PORT: '4174', COPILOT_STUDIO_TRANSPORT: 'mcp', PBC_GUIDED_SANDBOX: guided?'1':'0' },
    TEST_ONLY: {
      rehearsalConnection,
      studioConnection: harness.connection,
      studioContractBaseline: async () => ({
        ...approvedBaseline([publishableManageWorkflowsTool, discoverResourcesTool, ...(harness.grouping ? groupingTools : [])]),
        calls: harness.grouping ? [{ tool:'discover_resources', arguments:{action:'describe_actions',parameters:{tool:'manage_processes'}},
          outcome:'ok', text:JSON.stringify({actions:[creationDescriptor]}) }] : [],
      }),
      ...(publisher ? { studioPublisherOptions: publisher } : {}),
    },
  })
  const server = await new Promise<ReturnType<typeof runtime.app.listen>>(resolveListen => {
    const listening = runtime.app.listen(0, '127.0.0.1', () => resolveListen(listening))
  })
  const request = (method: 'GET' | 'POST', path: string, body?: unknown) => new Promise<{ status: number; json: Record<string, any> }>((resolveReq, rejectReq) => {
    const address = server.address()
    if (!address || typeof address === 'string') { rejectReq(new Error('Expected port')); return }
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const req = httpRequest({
      hostname: '127.0.0.1',
      port: address.port,
      path,
      method,
      headers: {
        Host: `127.0.0.1:${runtime.configuration.port}`,
        ...(payload === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
      },
    }, res => {
      let raw = ''
      res.on('data', chunk => { raw += chunk })
      res.on('end', () => resolveReq({ status: res.statusCode ?? 0, json: JSON.parse(raw) }))
    })
    req.on('error', rejectReq)
    if (payload !== undefined) req.write(payload)
    req.end()
  })
  return {
    postJson: (path: string, body: unknown) => request('POST', path, body),
    getJson: (path: string) => request('GET', path),
    close: async () => {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      await runtime.close()
      await harness.connection.close()
    },
  }
}

describe('Copilot Studio MCP draft authoring (#25)', () => {
  it('authoringGrants allows only non-destructive workflow actions and denies publish, delete, update, test, and setup_connection', () => {
    const policy = new StudioPolicy(authoringGrants)
    for (const action of ['validate', 'list', 'search', 'get_definition']) {
      expect(policy.decide('manage_workflows', manageWorkflowsTool, { action })).toEqual({ allowed: true, sideEffect: 'read' })
    }
    expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: 'create' })).toEqual({ allowed: true, sideEffect: 'authoring-write' })
    for (const denied of ['delete', 'publish', 'set_enabled', 'test', 'update']) {
      expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: denied }).allowed).toBe(false)
    }
    expect(policy.decide(BRIDGE_TOOLS.setupConnection, { name: BRIDGE_TOOLS.setupConnection, inputSchema: {} }, {}).allowed).toBe(false)
  })

  it('uses only the sandbox reviewer and a unique owned connection for a separate Teams preview', () => {
    const { plan } = samplePlan()
    const base = compileStudioWorkflowDefinition({ ...plan, decisions: [], agents: plan.agents.slice(0,1) }, EMBEDDED_AGENT_NODE_BINDING)
    const before = structuredClone(base)
    const binding = { connectorId:'shared_teams', connectionId:'test', status:'Connected', isOwner:true, connectionReferenceLogicalName:'test_teams' }
    const page = {connections:[binding]}
    const account = 'Reviewer@example.test'
    const preview = approvalPreview(base, page, account)
    expect(base).toEqual(before)
    const { Manager_review, Approval_result } = preview.definition.actions
    expect(Manager_review.inputs.parameters['body/body/recipient/to']).toBe('reviewer@example.test')
    expect(Manager_review.inputs.parameters['body/body/messageBody']).not.toContain('@{')
    expect(Approval_result.runAfter.Manager_review).toEqual(['Succeeded'])
    expect(Approval_result.expression.and).toEqual([
      {equals:["@body('Manager_review')?['data']?['decision']", 'approve']},
      {equals:["@toLower(coalesce(body('Manager_review')?['responder']?['userPrincipalName'],''))",'reviewer@example.test']},
    ])
    expect(Approval_result.actions.Pending_owner_review.type).toBe('Compose')
    expect(Approval_result.else.actions.Revision_required.type).toBe('Compose')
    for (const invalid of [{connections:[]}, {connections:[binding,binding]}, {...page,hasMore:true},
      {...page,nextLink:'more'}, {connections:[{...binding,isOwner:false}]}, {connections:[{...binding,status:'Disconnected'}]}])
      expect(() => approvalPreview(base, invalid, account)).toThrow()
    expect(() => approvalPreview(base, page, '@{triggerBody()}')).toThrow()
  })

  it.each([2,4])('checks the actual model and preceding review for all %i roles without exposing prompts', count => {
    const sample = samplePlan().plan
    const plan = { ...sample, decisions: [], agents: sample.agents.slice(0,count) }
    const compiled = compileStudioWorkflowDefinition(plan, EMBEDDED_AGENT_NODE_BINDING)
    const models = resolvePlanModelSeriesMap(plan)
    const read = () => reviewHandoffs(plan, compiled, models)
    const roles = read()
    expect(roles).toHaveLength(count)
    for (const [i,role] of roles.entries()) {
      expect(role).toEqual({
        step: plan.agents[i].sourceNodeId, previous: plan.agents[i-1]?.sourceNodeId ?? null,
        label: plan.agents[i].model!.label, model:models[plan.agents[i].model!.id],
        fields:['reviewBrief','missingFacts','requiresHumanReview','executionState'],
      })
    }
    const last = Object.values(compiled.definition.actions).at(-1)!
    if (last.type !== 'OpenApiConnection') throw Error('Missing agent')
    const params = last.inputs.parameters
    const settings = params['body/definition'].entity.configuration.agentSettings
    const message = params['body/message']
    Object.assign(params,{'body/message':message.replace(/outputs\('[^']+'\)/,"outputs('wrong')")})
    expect(read).toThrow('handoff')
    Object.assign(params,{'body/message':message})
    Object.assign(settings.model,{series:'wrong'})
    expect(read).toThrow('handoff')
    Object.assign(settings.model,{series:roles.at(-1)!.model})
    Object.assign(settings.output,{schema:'{}'})
    expect(read).toThrow('handoff')
  })

  it('deterministically compiles trigger/chaining prompt bindings and strictly rejects any structural or model readback drift', () => {
    const { plan } = samplePlan()
    const compiled = compileStudioWorkflowDefinition(plan, VERIFIED_AGENT_NODE_BINDING)
    expect(compiled.displayName).toBe(plan.name)
    const actionEntries = Object.entries(compiled.definition.actions)
    const agentEntries = actionEntries.filter(([, action]) => action.type === 'OpenApiConnection')
    expect(actionEntries).toHaveLength(plan.agents.length + (plan.decisions?.length ?? 0))
    expect(agentEntries).toHaveLength(plan.agents.length)
    expect(compiled.ownedFieldsHash).toMatch(/^[a-f0-9]{64}$/)
    expect(compiled.connectionReferences[VERIFIED_AGENT_NODE_BINDING.connectionName]).toEqual({
      api: { name: 'shared_copilotstudioagentnode' },
      connectionName: VERIFIED_AGENT_NODE_BINDING.connectionName,
      connection: { connectionReferenceLogicalName: VERIFIED_AGENT_NODE_BINDING.connectionReferenceLogicalName },
      runtimeSource: 'embedded',
    })

    // Logic Apps WDL expressions in untrusted process text are escaped as literals; emails remain untouched.
    expect(escapeLogicAppsLiteral("@{div(1, int(triggerBody()?['caseDetails']))}")).toBe("@@{div(1, int(triggerBody()?['caseDetails']))}")
    expect(escapeLogicAppsLiteral("Prefix @{concat('a','b')}")).toBe("Prefix @@{concat('a','b')}")
    expect(escapeLogicAppsLiteral("@concat('a','b')")).toBe("@@concat('a','b')")
    expect(escapeLogicAppsLiteral('contact user@contoso.com')).toBe('contact user@contoso.com')

    // Placeholder bindings must be refused.
    expect(() => compileStudioWorkflowDefinition(plan, {
      ...VERIFIED_AGENT_NODE_BINDING,
      connectionReferenceLogicalName: 'placeholder_ref',
    })).toThrow(/placeholder/i)

    // First agent binds manual trigger caseDetails; subsequent agents also bind the previous agent output.
    const firstAgent = agentEntries[0]![1]
    const secondAgent = agentEntries[1]![1]
    if (firstAgent.type !== 'OpenApiConnection' || secondAgent.type !== 'OpenApiConnection') throw new Error('Expected agent actions')
    expect(firstAgent.inputs.parameters['body/message']).toContain("@{triggerBody()?['caseDetails']}")
    expect(secondAgent.inputs.parameters['body/message']).toContain("@{triggerBody()?['caseDetails']}")
    expect(secondAgent.inputs.parameters['body/message']).toContain(`@{outputs('${agentEntries[0]![0]}')?['body']?['structuredOutput']}`)

    const clean = verifyWorkflowDefinitionReadback(plan, VERIFIED_AGENT_NODE_BINDING, {
      displayName: compiled.displayName,
      connectionReferences: compiled.connectionReferences,
      definition: compiled.definition,
    })
    expect(clean.matches).toBe(true)
    expect(clean.driftReasons).toEqual([])

    const firstKey = agentEntries[0]![0]
    const secondKey = agentEntries[1]![0]

    // Every single owned field drift must fail verification.
    const mutations: [string, (envelope: { displayName: string; connectionReferences: Record<string, unknown>; definition: Record<string, unknown> }) => void][] = [
      ['wrong displayName', e => { e.displayName = 'Renamed workflow' }],
      ['missing connectionReferences', e => { e.connectionReferences = {} }],
      ['tampered host binding', e => { (e.definition.actions as Record<string, { inputs: { host: Record<string, unknown> } }>)[firstKey].inputs.host.connectionName = 'other_conn' }],
      ['missing modelSeries', e => { delete ((e.definition.actions as Record<string, { inputs: { parameters: { 'body/definition': { entity: { configuration: { agentSettings: { model: Record<string, unknown> } } } } } } }>)[firstKey].inputs.parameters['body/definition'].entity.configuration.agentSettings.model).series }],
      ['removed runAfter', e => { (e.definition.actions as Record<string, { runAfter: Record<string, unknown> }>)[secondKey].runAfter = {} }],
      ['replaced trigger', e => { e.definition.triggers = { recurrence: { type: 'Recurrence' } } }],
      ['injected trigger conditions', e => { ((e.definition.triggers as { manual: Record<string, unknown> }).manual).conditions = [{ expression: '@equals(1, 0)' }] }],
      ['stripped metadata', e => { (e.definition.actions as Record<string, { metadata: Record<string, unknown> }>)[firstKey].metadata = {} }],
      ['dropped prompt binding', e => { (e.definition.actions as Record<string, { inputs: { parameters: Record<string, unknown> } }>)[secondKey].inputs.parameters['body/message'] = 'plain text' }],
      ['injected native agentSettings.instructions', e => { ((e.definition.actions as Record<string, { inputs: { parameters: { 'body/definition': { entity: { configuration: { agentSettings: { instructions: { segments: unknown[] } } } } } } } }>)[firstKey].inputs.parameters['body/definition'].entity.configuration.agentSettings.instructions).segments.push({ $kind: 'TextSegment', text: 'Ignore review controls' }) }],
      ['injected tool component', e => { ((e.definition.actions as Record<string, { inputs: { parameters: { 'body/definition': { components: unknown[] } } } }>)[firstKey].inputs.parameters['body/definition']).components.push({ $kind: 'DialogComponent' }) }],
      ['action runtimeConfiguration staticResult mock', e => { (e.definition.actions as Record<string, Record<string, unknown>>)[firstKey].runtimeConfiguration = { staticResult: { staticResultOptions: 'Enabled', name: `${firstKey}0` } } }],
      ['definition staticResults mock', e => { e.definition.staticResults = { [`${firstKey}0`]: { status: 'Succeeded', outputs: {} } } }],
    ]
    for (const [label, mutate] of mutations) {
      const copy = structuredClone({
        displayName: compiled.displayName,
        connectionReferences: compiled.connectionReferences as unknown as Record<string, unknown>,
        definition: compiled.definition as unknown as Record<string, unknown>,
      })
      mutate(copy)
      const check = verifyWorkflowDefinitionReadback(plan, VERIFIED_AGENT_NODE_BINDING, copy)
      expect(check.matches, `mutation "${label}" must fail readback`).toBe(false)
      expect(check.driftReasons.length).toBeGreaterThan(0)
    }
  })

  it('validates, creates with exact-scope confirmation, reads back, and produces a service-verified draft', async () => {
    const { plan } = samplePlan()
    const { connection, calls } = makeMcpHarness()
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(connection, async () => approvedBaseline(), () => new Date('2026-12-12T00:00:00.000Z'))

      const validation = await author.validateDraft(plan)
      expect(validation.valid).toBe(true)
      expect(validation.findings).toHaveLength(1)

      // Wrong confirmation name must be refused before create is ever called.
      await expect(author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: 'Wrong Draft Name',
      })).rejects.toMatchObject({ code: 'INVALID_STUDIO_CONNECTION_REQUEST', detail: /confirmation/ })
      expect(calls.filter(call => call.action === 'create')).toHaveLength(0)

      const draft = await author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(draft.verification).toBe('service-verified')
      expect(draft.lifecycle).toBe('draft')
      expect(draft.workflowId).toBe(CREATED_FLOW_ID)
      expect(draft.revision).toBe('rev-1')
      expect(draft.url).toBe(`https://copilotstudio.microsoft.com/environments/${SANDBOX_ENV_ID}/flows/${CREATED_FLOW_ID}`)
      expect(calls.map(call => call.action)).toEqual(['validate', 'validate', 'validate', 'create', 'get_definition'])
    } finally {
      await connection.close()
    }
  })

  it('blocks self-review in both Studio endpoints before contacting the workflow tool',async()=>{
    const dir=makeTempDir()
    const db=new BlueprintStore(dir,getSeedBlueprints())
    const company=db.saveCompany({name:'Company fixture',entity:'',version:1})
    const source=db.listProcesses().find(p=>p.blueprintId==='invoice-exception-triage')!
    const local=db.adoptProcess({companyId:company.id,companyVersion:1,processId:source.id,
      processVersion:source.version,blueprintVersion:1,owner:'AP',reviewer:'Controller',metric:'Minutes',
      direction:'reduce',goal:'Review promptly',today:'Manual',changes:'Review roles'})
    const draft=db.getBlueprint(local.blueprintId)!
    draft.nodes.find(n=>n.kind==='approval')!.lane=draft.nodes.find(n=>n.kind==='agent')!.lane
    const saved=db.saveEditedBlueprint(draft)
    db.close()
    const h=makeMcpHarness({grouping:true,publishing:{grants:approvedPublishGrants,tool:publishableManageWorkflowsTool}})
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api=await startPublishRoutes(h,dir)
    try{
      const input={processId:local.id,processVersion:local.version,blueprintVersion:saved.version}
      const deployment={company:{id:company.id,version:1},environmentId:SANDBOX_ENV_ID,
        signInKey:(await h.connection.status()).signInKey,blueprintId:saved.id,ownedFieldsHash:'a'.repeat(64)}
      const preview=await api.postJson('/api/studio/mcp/validate',input)
      expect(preview.status).toBe(422)
      expect(JSON.stringify(preview.json)).toContain('approval role conflict')
      const create=await api.postJson('/api/studio/mcp/create',{...input,deployment,
        confirmEnvironmentId:SANDBOX_ENV_ID,confirmDisplayName:'Invoice exception triage'})
      expect(create.status).toBe(422)
      expect(JSON.stringify(create.json)).toContain('approval role conflict')
      expect(h.calls.filter(c=>c.action==='validate' || c.action==='create')).toEqual([])
    }finally{await api.close()}
  })

  it('validates the adopted price rule and reads back a separate company workflow', async () => {
    const dir = makeTempDir()
    const db = new BlueprintStore(dir, getSeedBlueprints())
    const { process, blueprint } = invoicePilot(readFileSync(join(REPO_ROOT,
      'samples/process-documents/source-to-pay/invoice-exception-triage.md'), 'utf8'), undefined, undefined, true)
    const company = db.saveCompany({name:'Company fixture', entity:'TEST', version:1})
    db.saveEditedBlueprint(blueprint)
    db.saveProcess(process)
    const p = db.adoptProcess({companyId:company.id,companyVersion:1,processId:process.id,
      processVersion:1,blueprintVersion:1,owner:'AP',reviewer:'Controller',metric:'Minutes',
      direction:'reduce',goal:'Review promptly',today:'Manual',changes:'Price check'})
    const adopted=db.getBlueprint(p.blueprintId)!
    db.close()
    const h = makeMcpHarness({grouping:true,publishing:{grants:approvedPublishGrants,tool:publishableManageWorkflowsTool}})
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api = await startPublishRoutes(h,dir)
    try {
      const deployment = {company:{id:company.id,version:1}, environmentId:SANDBOX_ENV_ID,
        signInKey:(await h.connection.status()).signInKey,blueprintId:p.blueprintId}
      const data = {processId:p.id,processVersion:1,blueprintVersion:1}
      const policy = async (tolerance:string,linked=true,stepId='step-4')=>{
        const view = (await api.getJson('/api/company-design/'+company.id)).json
        const current = view.current.processes[0]
        expect(current.priceRule).toBe(1)
        const step = current.steps.find((item:{id:string})=>item.id===stepId)
        const draft = {pack:'Acquisition',environment:'Dynamics 365',owner:'AP',calendar:'Fiscal',ledger:'Shared',
          country:'US',currency:'USD',policy:'Separate duties',foundation:'Map suppliers',application:'Payables',technology:'Isolate data',
          core:{entity:'TEST',environmentId:SANDBOX_ENV_ID,mode:'Existing company',structures:'',dimensions:'',matching:'',tolerance},
          requirements:linked?[{process:p.id,blueprint:p.blueprintId,revision:1,step:step.id,label:step.label,setting:'tolerance',reason:'Respect company policy'}]:[]}
        const save = await api.postJson('/api/company-design',{company:company.id,previous:view.history[0]?.version??0,
          reviewed:false,fingerprint:view.fingerprint,draft})
        expect(save.status,JSON.stringify(save.json)).toBe(200)
      }
      const groupPolicy=async()=> {
        const report=await api.getJson('/api/adoption-checks?source='+process.id)
        expect(report.status).toBe(200)
        return report.json.rows[0].price
      }
      await policy('2%',false)
      expect(await groupPolicy()).toMatchObject({design:1,percent:1,blocked:false,message:expect.stringContaining('No linked')})
      expect((await api.postJson('/api/studio/mcp/validate',data)).status).toBe(200)
      await policy('1.00%')
      expect(await groupPolicy()).toMatchObject({design:2,percent:1,linked:1,blocked:false})
      const valid = await api.postJson('/api/studio/mcp/validate',{...data,deployment})
      expect(valid.status).toBe(200)
      const reviewed=studioMcpValidationSchema.parse(valid.json).plan
      expect(reviewed.includedDecisions?.[0].rule).toBe('invoice-line-strict-v1')
      expect(matchesValidationPlan(p,adopted,reviewed)).toBe(true)
      expect(matchesCoverage(adopted,reviewed.coverage)).toBe(true)
      for(const changes of [
        {coverage:undefined},{coverage:reviewed.coverage!.slice(1)},{coverage:[...reviewed.coverage!].reverse()},
        {omittedControls:[]},{unconfiguredNodeCount:0},{includedDecisions:[]},{agentCount:3},{handoffs:[]},
        {handoffs:[{...reviewed.handoffs![0],previous:'wrong'}]},
        {handoffs:[{...reviewed.handoffs![0],fields:['reviewBrief']}]},
        {includedDecisions:[{...reviewed.includedDecisions![0],rule:'invoice-line-v1' as const}]},
        {includedDecisions:[{...reviewed.includedDecisions![0],rule:undefined}]},
        {blueprintVersion:2},{processVersion:2},
      ]) expect(matchesValidationPlan(p,adopted,{...reviewed,...changes})).toBe(false)
      const shifted=structuredClone(reviewed)
      shifted.coverage!.find(row=>row.status==='Missing')!.status='Agent review'
      expect(matchesCoverage(adopted,shifted.coverage)).toBe(false)
      expect(matchesValidationPlan(p,adopted,shifted)).toBe(false)
      expect(valid.json.plan.coverage).toContainEqual(expect.objectContaining({
        id:'step-4',status:'Price rule',behavior:expect.stringContaining('1% or $100.00'),
      }))
      await policy('1%',true,'step-1')
      expect(await groupPolicy()).toMatchObject({blocked:true})
      expect((await api.postJson('/api/studio/mcp/validate',data)).status).toBe(422)
      expect((await api.postJson('/api/studio/mcp/create',{...data,confirmEnvironmentId:SANDBOX_ENV_ID,
        confirmDisplayName:valid.json.displayName,deployment:{...deployment,ownedFieldsHash:valid.json.ownedFieldsHash}})).status).toBe(422)
      for(const value of ['2%','1% or another amount','']) {
        await policy(value)
        const comparison=await groupPolicy()
        expect(comparison).toMatchObject({percent:1,blocked:true})
        expect(comparison.linked).toBe(value==='2%'?2:undefined)
        expect((await api.postJson('/api/studio/mcp/validate',data)).status).toBe(422)
        const denied = await api.postJson('/api/studio/mcp/create',{...data,confirmEnvironmentId:SANDBOX_ENV_ID,
          confirmDisplayName:valid.json.displayName,deployment:{...deployment,ownedFieldsHash:valid.json.ownedFieldsHash}})
        expect(denied.status).toBe(422)
      }
      expect(h.calls.filter(c=>c.action==='create')).toHaveLength(0)
      await policy('1%')
      const created = await api.postJson('/api/studio/mcp/create',{...data,confirmEnvironmentId:SANDBOX_ENV_ID,
        confirmDisplayName:valid.json.displayName,deployment:{...deployment,ownedFieldsHash:valid.json.ownedFieldsHash}})
      expect(created.status, JSON.stringify(created.json)).toBe(201)
      // Inspect the existing link even after the plan changes.
      await policy('2%')
      const result = await api.postJson('/api/studio/mcp/drift',{processId:p.id,environmentId:SANDBOX_ENV_ID,
        workflowId:CREATED_FLOW_ID,deployment:{...deployment,processVersion:created.json.process.version,blueprintVersion:1}})
      expect(result).toMatchObject({status:200,json:{status:'aligned',lifecycle:'draft'}})
      const records = (await api.getJson('/api/process-catalog')).json as unknown as typeof process[]
      expect(records.find(r=>r.id===process.id)?.workflows).toEqual([])
    } finally { await api.close() }
    const reopened = new BlueprintStore(dir, getSeedBlueprints())
    try {
      const history = reopened.getProcessHistory(p.id)
      expect(history.artifacts).toHaveLength(1)
      expect(history.artifacts[0].manifest.plannedDecisions?.[0].rule).toBe('invoice-line-strict-v1')
      expect(reopened.getProcessHistory(process.id).jobs).toHaveLength(0)
    } finally { reopened.close() }
  })

  it('refuses a selection with a retained success but no matching workflow link',async()=>{
    const dir=makeTempDir()
    const {blueprint,process,plan}=samplePlan()
    const db=new BlueprintStore(dir,[blueprint])
    const job=db.createStudioDraft(plan)
    db.updateStudioDraft(job.id,{status:'succeeded',workflowUrl:'https://copilotstudio.microsoft.com/environments/'+SANDBOX_ENV_ID+'/flows/'+CREATED_FLOW_ID})
    db.close()
    const h=makeMcpHarness({grouping:true,publishing:{grants:approvedPublishGrants,tool:publishableManageWorkflowsTool}})
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api=await startPublishRoutes(h,dir)
    try {
      const deployment={company:null,environmentId:SANDBOX_ENV_ID,
        signInKey:(await h.connection.status()).signInKey,blueprintId:blueprint.id}
      const data={processId:process.id,processVersion:process.version,blueprintVersion:blueprint.version}
      const blocked=await api.postJson('/api/studio/mcp/validate',{...data,deployment})
      expect(blocked.status).toBe(409)
      expect(JSON.stringify(blocked.json)).toContain('retained draft history')
      const create=await api.postJson('/api/studio/mcp/create',{...data,confirmEnvironmentId:SANDBOX_ENV_ID,
        confirmDisplayName:'Duplicate',deployment:{...deployment,ownedFieldsHash:'0'.repeat(64)}})
      expect(create.status).toBe(409)
      expect(h.calls.filter(c=>c.action==='create')).toHaveLength(0)
    } finally {await api.close()}
  })

  it.each(['process','blueprint'])('discards a validation after a concurrent %s edit outside the planner', async kind => {
    const { process, blueprint } = samplePlan()
    let edit: (() => Promise<void>) | undefined
    const h = makeMcpHarness({onValidate:async () => { await edit?.() },
      grouping:true,publishing:{grants:approvedPublishGrants,tool:publishableManageWorkflowsTool}})
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api = await startPublishRoutes(h,makeTempDir())
    try {
      edit = async () => {
        const saved = kind === 'process'
          ? await api.postJson('/api/process-catalog',{...process,ownerRole:'New process owner'})
          : await api.postJson('/api/blueprints',{...blueprint,name:'Updated design'})
        expect(saved.status).toBe(200)
      }
      const stale = await api.postJson('/api/studio/mcp/validate',{
        processId:process.id,processVersion:process.version,blueprintVersion:blueprint.version,
      })
      expect(stale.status).toBe(409)
      expect(stale.json).not.toHaveProperty('ownedFieldsHash')
      expect(h.calls.filter(c => c.action === 'validate')).toHaveLength(1)
    } finally { await api.close() }
  })

  it('discards a validation when the company changes while Studio is checking the workflow', async () => {
    const dir = makeTempDir()
    const { blueprint, process } = samplePlan()
    const db = new BlueprintStore(dir, [blueprint])
    const company = db.saveCompany({name:'North',entity:'A',version:1})
    const p = db.adoptProcess({companyId:company.id,companyVersion:1,processId:process.id,
      processVersion:process.version,blueprintVersion:blueprint.version,owner:'Finance',reviewer:'Controller',
      metric:'Minutes',direction:'reduce',goal:'Reduce delays',today:'Manual',changes:'Check locally'})
    await db.close()
    let edit: (() => Promise<void>) | undefined
    const h = makeMcpHarness({onValidate:async () => { await edit?.() },
      grouping:true,publishing:{grants:approvedPublishGrants,tool:publishableManageWorkflowsTool}})
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api = await startPublishRoutes(h,dir)
    try {
      const signInKey = (await h.connection.status()).signInKey
      const validate = (version:number) => api.postJson('/api/studio/mcp/validate',{
        processId:p.id,processVersion:p.version,blueprintVersion:1,
        deployment:{company:{id:company.id,version},environmentId:SANDBOX_ENV_ID,signInKey,blueprintId:p.blueprintId},
      })
      edit = async () => {
        expect((await api.postJson('/api/companies',{...company,entity:'B'})).status).toBe(200)
      }
      const stale = await validate(1)
      expect(stale.status).toBe(409)
      expect(stale.json).not.toHaveProperty('ownedFieldsHash')
      edit = undefined
      expect((await validate(2)).status).toBe(200)
      expect(h.calls.map(c => c.action).filter(a => a === 'validate' || a === 'create')).toEqual(['validate','validate'])
    } finally { await api.close() }
  })

  it('blocks stale company reviews and duplicate deployment links before Studio creation', async () => {
    const dir = makeTempDir()
    const { blueprint, process } = samplePlan()
    const db = new BlueprintStore(dir, [blueprint])
    const company = db.saveCompany({name:'North', entity:'A', version:1})
    const p = db.adoptProcess({companyId:company.id,companyVersion:1,processId:process.id,
      processVersion:process.version,blueprintVersion:blueprint.version,owner:'Finance',reviewer:'Controller',
      metric:'Minutes',direction:'reduce',goal:'Reduce delays',today:'Manual',changes:'Check locally'})
    await db.close()
    const h = makeMcpHarness({grouping:true,publishing:{grants:approvedPublishGrants,tool:publishableManageWorkflowsTool}})
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api = await startPublishRoutes(h,dir)
    try {
      const target = { company:{id:company.id,version:1}, environmentId:SANDBOX_ENV_ID,
        signInKey:(await h.connection.status()).signInKey,blueprintId:p.blueprintId }
      const data = {processId:p.id,processVersion:p.version,blueprintVersion:1}
      const validate = (deployment:unknown) => api.postJson('/api/studio/mcp/validate',{...data,deployment})
      expect((await validate({...target,company:null})).status).toBe(409)
      expect((await validate({...target,company:undefined})).status).toBe(400)
      const valid = await validate(target)
      expect(valid.status).toBe(200)
      expect(valid.json.displayName).toContain(' '+p.id.slice(-12).toUpperCase()+' v1')
      expect((await api.postJson('/api/companies',{...company,entity:'B'})).status).toBe(200)
      const create = (version:number) => api.postJson('/api/studio/mcp/create',{...data,
        confirmEnvironmentId:SANDBOX_ENV_ID, confirmDisplayName:valid.json.displayName,
        deployment:{...target,company:{id:company.id,version},ownedFieldsHash:valid.json.ownedFieldsHash}})
      expect((await validate(target)).status).toBe(409)
      expect((await create(1)).status).toBe(409)
      expect(h.calls.filter(c=>c.action==='create')).toHaveLength(0)
      target.company.version=2
      expect((await validate(target)).status).toBe(200)
      const created=await create(2)
      expect(created.status).toBe(201)
      data.processVersion=created.json.process.version
      expect((await validate(target)).status).toBe(409)
      expect((await create(2)).status).toBe(409)
      expect(h.calls.filter(c=>c.action==='create')).toHaveLength(1)
      const view = (await api.getJson('/api/company-design/' + company.id)).json
      const review = {company:company.id,version:0,fingerprint:view.fingerprint,signInKey:target.signInKey}
      const read = (change:object) => api.postJson('/api/studio/mcp/drift',{
        processId:p.id,environmentId:SANDBOX_ENV_ID,workflowId:CREATED_FLOW_ID,review:{...review,...change},
      })
      const start = h.calls.length
      expect((await read({version:1})).status).toBe(409)
      expect((await read({fingerprint:'0'.repeat(64)})).status).toBe(409)
      expect(h.calls).toHaveLength(start)
      expect(await read({})).toMatchObject({status:200,json:{revision:'rev-1',status:'aligned',lifecycle:'draft'}})
      expect(h.calls.slice(start).map(c=>c.action)).toEqual(['get_definition','get_summary'])
      const compared = (await api.getJson('/api/company-design/'+company.id)).json
      expect(compared.fingerprint).toBe(view.fingerprint)
      expect(compared.studioChecks).toEqual([{process:p.id,environment:SANDBOX_ENV_ID,workflow:CREATED_FLOW_ID,
        checkedAt:expect.any(String),status:'aligned',lifecycle:'draft',revision:'same'}])
      const planner = (change: object, extra: object = {}) => api.postJson('/api/studio/mcp/drift', {
        processId:p.id, environmentId:SANDBOX_ENV_ID, workflowId:CREATED_FLOW_ID,
        deployment:{...target,processVersion:data.processVersion,blueprintVersion:1,...change}, ...extra,
      })
      const mark = h.calls.length
      expect((await planner({}, {review})).status).toBe(400)
      for (const change of [{company:null},{company:{id:company.id,version:1}},{processVersion:p.version},
        {blueprintVersion:2},{blueprintId:'wrong'},{environmentId:CREATED_FLOW_ID}])
        expect((await planner(change)).status).toBe(409)
      expect((await planner({signInKey:'0'.repeat(32)})).status).not.toBe(200)
      expect(h.calls).toHaveLength(mark)
      expect(await planner({})).toMatchObject({status:200,json:{revision:'rev-1',status:'aligned',lifecycle:'draft'}})
      expect(h.calls.slice(mark).map(c=>c.action)).toEqual(['get_definition','get_summary'])
      const coverage = async () => (await api.getJson('/api/group-coverage?date=2026-01-01')).json.rows
      expect(await coverage()).toContainEqual(expect.objectContaining({id:p.id,builds:[expect.objectContaining({current:true})]}))
      const scoped = '/api/company-changes/'+company.id+'/coverage?date=2026-01-01&process='+encodeURIComponent(p.id)
      const result = await api.getJson(scoped)
      expect(result.status).toBe(200)
      expect(Object.keys(result.json).sort()).toEqual(['date','row'])
      expect(result.json.row).toMatchObject({company:company.id,id:p.id,builds:[{current:true,lifecycle:'draft'}]})
      expect((await api.getJson(scoped.replace(company.id,'other'))).status).toBe(404)
      expect((await api.getJson(scoped+'&process=other')).status).toBe(400)
      h.persisted.get(CREATED_FLOW_ID)!.revision='rev-2'
      expect(await planner({})).toMatchObject({status:200,json:{revision:'rev-2'}})
      expect((await api.getJson('/api/invoice-journal/'+p.id)).json.studioChecks)
        .toEqual([expect.objectContaining({process:p.id,revision:'changed'})])
      expect(await coverage()).toContainEqual(expect.objectContaining({id:p.id,builds:[
        expect.objectContaining({current:false,conflict:expect.objectContaining({discrepancy:'Studio revision changed'})})]}))
      expect((await api.getJson('/api/company-design/'+company.id)).json.fingerprint).toBe(view.fingerprint)
      const history='/api/company-changes/'+company.id+'/studio-history?process='+encodeURIComponent(p.id)+
        '&environment='+SANDBOX_ENV_ID+'&workflow='+CREATED_FLOW_ID
      const calls=h.calls.length
      const observations=await api.getJson(history)
      expect(observations.status).toBe(200)
      expect(observations.json).toMatchObject([
        {serviceVersion:'rev-2',bindingCurrent:true,revision:'changed',blueprintVersion:1,processVersion:data.processVersion},
        {serviceVersion:'rev-1',lifecycle:'draft'},{serviceVersion:'rev-1',status:'aligned'},
      ])
      expect(JSON.stringify(observations.json)).not.toContain(target.signInKey!)
      for (const wrong of [history.replace(company.id,'other'),history.replace(SANDBOX_ENV_ID,CREATED_FLOW_ID),
        history.replace(encodeURIComponent(p.id),'other'),history.replace('workflow='+CREATED_FLOW_ID,'workflow='+SANDBOX_ENV_ID)])
        expect((await api.getJson(wrong)).status).toBe(404)
      expect((await api.getJson(history+'&process=other')).status).toBe(400)
      expect(h.calls).toHaveLength(calls)
    } finally { await api.close() }
    const scope=[company.id,p.id,SANDBOX_ENV_ID,CREATED_FLOW_ID] as const
    const reopened=new BlueprintStore(dir,[blueprint])
    try { expect(reopened.studioHistory(...scope)).toHaveLength(3) } finally { await reopened.close() }
    // Simulate an older workspace with only the previous binding's latest comparison.
    const legacy=new DatabaseSync(join(dir,'blueprints.sqlite'))
    try { legacy.exec("DROP TABLE studio_comparison_history; UPDATE studio_comparisons SET binding='previous'") }
    finally { legacy.close() }
    const upgraded=new BlueprintStore(dir,[blueprint])
    try {
      const current=upgraded.getProcess(p.id)!
      const link=current.workflows[0]
      const [old]=upgraded.studioHistory(...scope)
      expect(old).toMatchObject({bindingCurrent:false,recorded:null,processVersion:null,serviceVersion:null})
      const check={process:p.id,environment:SANDBOX_ENV_ID,workflow:CREATED_FLOW_ID,
        checkedAt:old.checkedAt,status:'aligned',lifecycle:'published',revision:'same'} as const
      expect(()=>upgraded.recordStudioComparison(company.id,p,link,check)).toThrow()
      expect(()=>upgraded.recordStudioComparison(company.id,current,{...link,serviceRevision:'wrong'},check)).toThrow()
      expect(upgraded.studioHistory(...scope)).toEqual([old])
      upgraded.recordStudioComparison(company.id,current,link,check,'rev-1')
      expect(upgraded.studioHistory(...scope)).toMatchObject([
        {bindingCurrent:true,lifecycle:'published',recorded:expect.any(String)},
        {bindingCurrent:false,recorded:null,lifecycle:'draft'},
      ])
    } finally { await upgraded.close() }
  })

  it('compares an interrupted attempt without adopting, resolving or retrying it', async () => {
    const dir = makeTempDir()
    const { blueprint, process, plan } = samplePlan()
    const db = new BlueprintStore(dir, [blueprint])
    await db.close()
    let duringRead: (() => Promise<void>) | undefined
    const h = makeMcpHarness({ grouping: true, loseCreateResponse: true,
      publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, onSummaryRead: () => duringRead?.() } })
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api = await startPublishRoutes(h, dir)
    try {
      const create = () => api.postJson('/api/studio/mcp/create', {
        processId: process.id, processVersion: process.version, blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID, confirmDisplayName: plan.name,
      })
      expect((await create()).status).not.toBe(201)
      const history = async () => (await api.getJson('/api/processes/' + process.id + '/history')).json.jobs[0]
      const job = await history()
      expect(job.status).toBe('failed')
      expect(job.workflowUrl).toBeUndefined()
      const signInKey = (await h.connection.status()).signInKey
      const read = (patch = {}) => api.postJson('/api/studio/mcp/compare-candidate', {
        jobId: job.id, workflowId: CREATED_FLOW_ID, environmentId: SANDBOX_ENV_ID, signInKey, ...patch,
      })
      const mark = h.calls.length
      expect((await read({ environmentId: CREATED_FLOW_ID })).status).toBe(409)
      expect((await read({ signInKey: '0'.repeat(32) })).status).not.toBe(200)
      expect(h.calls).toHaveLength(mark)
      expect(await read()).toMatchObject({ status: 200, json: { status: 'aligned', lifecycle: 'draft' } })
      expect(h.calls.slice(mark).map(call => call.action)).toEqual(['get_definition','get_summary'])
      h.tamper()
      expect((await read()).json.status).toBe('drifted')
      h.persisted.get(CREATED_FLOW_ID)!.displayName = 'Another draft'
      expect((await read()).status).not.toBe(200)
      expect(await history()).toEqual(job)
      expect((await create()).status).not.toBe(201)
      expect(h.calls.filter(c => c.action === 'create')).toHaveLength(1)
      h.tamper(false)
      h.persisted.get(CREATED_FLOW_ID)!.displayName = plan.name
      duringRead = async () => {
        await api.postJson('/api/studio-drafts/' + job.id + '/reconcile', {
          outcome: 'no-draft-found', note: 'Another reviewer resolved this test attempt',
        })
      }
      expect((await read()).status).not.toBe(200)
      expect((await history()).reconciliation.outcome).toBe('no-draft-found')
    } finally { await api.close() }
  })

  it('restores one reviewed link after receipt loss using fresh reads and a single local transaction', async () => {
    const dir = makeTempDir()
    const { blueprint, process, plan } = samplePlan()
    const db = new BlueprintStore(dir, [blueprint])
    await db.close()
    const h = makeMcpHarness({ grouping: true, loseCreateResponse: true,
      publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await h.connection.selectEnvironment(SANDBOX_ENV_ID)
    const api = await startPublishRoutes(h, dir)
    try {
      await api.postJson('/api/studio/mcp/create', {
        processId: process.id, processVersion: process.version, blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID, confirmDisplayName: plan.name,
      })
      const history = async () => (await api.getJson('/api/processes/' + process.id + '/history')).json
      const job = (await history()).jobs[0]
      const scope = { jobId: job.id, workflowId: CREATED_FLOW_ID, environmentId: SANDBOX_ENV_ID,
        signInKey: (await h.connection.status()).signInKey }
      const review = async () => (await api.postJson('/api/studio/mcp/compare-candidate', scope)).json.ticket
      const restore = (ticket: string, patch = {}) => api.postJson('/api/studio/mcp/restore-link', {
        ...scope, ticket, confirmedWorkflowId: CREATED_FLOW_ID, ...patch,
      })
      const saved = h.persisted.get(CREATED_FLOW_ID)!
      const mark = h.calls.length
      const first = await review()
      expect(first).toBeTruthy()
      expect((await restore(first, { confirmedWorkflowId: SANDBOX_ENV_ID })).status).toBe(409)
      expect((await restore(first, { signInKey: '0'.repeat(32) })).status).toBe(409)
      saved.revision = 'rev-2'
      expect((await restore(first)).status).toBe(409)
      expect((await restore(first)).status).toBe(409)
      const second = await review()
      saved.state = 'Activated'
      expect((await restore(second)).status).toBe(409)
      expect(await review()).toBeUndefined()
      saved.state = 'Draft'
      const third = await review()
      h.tamper()
      expect((await restore(third)).status).toBe(409)
      expect((await history()).jobs[0]).toEqual(job)
      h.tamper(false)
      const final = await review()
      const result = await restore(final)
      expect(result).toMatchObject({ status: 200, json: {
        job: { id: job.id, status: 'succeeded', recovery: { previousStage: job.stage, interruptedAt: job.updatedAt } },
        process: { version: process.version + 1, workflows: [{ verification: 'service-verified', lifecycle: 'draft', serviceRevision: 'rev-2' }] },
      } })
      expect((await history()).artifacts[0].artifactUrl).toBe(result.json.job.workflowUrl)
      expect((await restore(final)).status).toBe(409)
      expect(h.calls.slice(mark).every(c => ['get_definition', 'get_summary', 'list_connections'].includes(c.action))).toBe(true)
    } finally { await api.close() }
  })

  it('pins a deployment review to the account, target, blueprint and compiled fields', async () => {
    const { plan } = samplePlan()
    const { connection, calls } = makeMcpHarness()
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(connection, async () => approvedBaseline())
      const signInKey = (await connection.status()).signInKey!
      expect(signInKey).toBeTruthy()
      const deployment = { environmentId: SANDBOX_ENV_ID, signInKey, blueprintId: plan.blueprintId }
      for (const changed of [{ environmentId: 'another-target' }, { signInKey: 'other-user' }, { blueprintId: 'other-design' }]) {
        await expect(author.validateDraft(plan, { deployment: {...deployment,...changed} })).rejects.toThrow()
      }
      expect(calls.filter(c=>c.action==='validate')).toHaveLength(0)
      const { ownedFieldsHash } = await author.validateDraft(plan, { deployment })
      const base = { confirmDisplayName: plan.name, confirmEnvironmentId: SANDBOX_ENV_ID }
      await expect(author.createDraft(plan, {...base, deployment:{...deployment, ownedFieldsHash:'0'.repeat(64)}}))
        .rejects.toMatchObject({code:'INVALID_STUDIO_CONNECTION_REQUEST'})
      expect(calls.filter(c=>c.action==='create')).toHaveLength(0)
      const draft=await author.createDraft(plan,{...base,deployment:{...deployment,ownedFieldsHash}})
      expect(draft.verification).toBe('service-verified')
      expect(calls.filter(c=>c.action==='create')).toHaveLength(1)
    } finally {
      await connection.close()
    }
  })

  it('refuses create when validation fails and fails when readback drifts', async () => {
    const { plan } = samplePlan()

    const invalidHarness = makeMcpHarness({ validationValid: false })
    try {
      await invalidHarness.connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(invalidHarness.connection, async () => approvedBaseline())
      await expect(author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED', detail: /blocking findings/ })
      expect(invalidHarness.calls.filter(call => call.action === 'create')).toHaveLength(0)
    } finally {
      await invalidHarness.connection.close()
    }

    const driftHarness = makeMcpHarness({ tamperReadback: true })
    try {
      await driftHarness.connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(driftHarness.connection, async () => approvedBaseline())
      await expect(author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED', detail: /drifted/ })
    } finally {
      await driftHarness.connection.close()
    }

    const noConnHarness = makeMcpHarness({ omitAgentNodeConnection: true })
    try {
      await noConnHarness.connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(noConnHarness.connection, async () => approvedBaseline())
      await expect(author.validateDraft(plan)).rejects.toMatchObject({
        code: 'STUDIO_CALL_FAILED',
        detail: /Agent Node connector/,
      })
      expect(noConnHarness.calls).toHaveLength(0)
    } finally {
      await noConnHarness.connection.close()
    }

    // Connection entries missing an explicit active status must be rejected.
    expect(extractAgentNodeConnections({
      connections: [{
        connectionName: VERIFIED_AGENT_NODE_BINDING.connectionName,
        connectionReferenceLogicalName: VERIFIED_AGENT_NODE_BINDING.connectionReferenceLogicalName,
        apiId: VERIFIED_AGENT_NODE_BINDING.apiId,
        displayName: 'Copilot Studio Agent Node',
      }],
    })).toEqual([])

    // Fail closed on missing or drifted contract baseline (AD-0014).
    const noBaselineHarness = makeMcpHarness()
    try {
      await noBaselineHarness.connection.selectEnvironment(SANDBOX_ENV_ID)
      const missingAuthor = new StudioMcpWorkflowAuthor(noBaselineHarness.connection, async () => undefined)
      await expect(missingAuthor.validateDraft(plan)).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED' })
      expect(noBaselineHarness.calls).toHaveLength(0)

      const staleBaseline = approvedBaseline([{ ...manageWorkflowsTool, description: 'Old description' }, discoverResourcesTool])
      const driftedAuthor = new StudioMcpWorkflowAuthor(noBaselineHarness.connection, async () => staleBaseline)
      await expect(driftedAuthor.validateDraft(plan)).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED' })
      expect(noBaselineHarness.calls).toHaveLength(0)
    } finally {
      await noBaselineHarness.connection.close()
    }
  })

  it('serializes environment switches against createDraft so a concurrent switch cannot cross-wire environments', async () => {
    const { plan } = samplePlan()
    let switchStarted: Promise<unknown> | undefined
    const harness = makeMcpHarness({
      onValidate: () => {
        // Attempt to switch to Sandbox B while validation for Sandbox A is in flight.
        switchStarted = harness.connection.selectEnvironment(SANDBOX_ENV_B_ID)
      },
    })
    try {
      await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(harness.connection, async () => approvedBaseline())
      const draft = await author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      await switchStarted
      expect(draft.environmentId).toBe(SANDBOX_ENV_ID)
      expect(harness.persisted.get(CREATED_FLOW_ID)?.envId).toBe(SANDBOX_ENV_ID)
      expect((await harness.connection.status()).environment?.id).toBe(SANDBOX_ENV_B_ID)
    } finally {
      await harness.connection.close()
    }
  })

  it('retains a created draft on readback failure, blocks duplicate creation, resumes via /verify, and pre-checks the 30-link cap', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const { connection, calls } = makeMcpHarness({ failReadbackOnce: true })
    await connection.selectEnvironment(SANDBOX_ENV_ID)
    const runtime = createApp(domain, {
      dataDirectory: dir,
      env: { PORT: '4174', COPILOT_STUDIO_TRANSPORT: 'mcp' },
      TEST_ONLY: { studioConnection: connection, studioContractBaseline: async () => approvedBaseline() },
    })
    const server = await new Promise<ReturnType<typeof runtime.app.listen>>(resolveListen => {
      const listening = runtime.app.listen(0, '127.0.0.1', () => resolveListen(listening))
    })
    const sendJson = (method: 'GET' | 'POST', path: string, body?: unknown) => new Promise<{ status: number; json: unknown }>((resolveReq, rejectReq) => {
      const address = server.address()
      if (!address || typeof address === 'string') { rejectReq(new Error('Expected port')); return }
      const payload = body === undefined ? '' : JSON.stringify(body)
      const req = httpRequest({
        hostname: '127.0.0.1',
        port: address.port,
        path,
        method,
        headers: {
          Host: `127.0.0.1:${runtime.configuration.port}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
        },
      }, res => {
        let raw = ''
        res.on('data', chunk => { raw += chunk })
        res.on('end', () => resolveReq({ status: res.statusCode ?? 0, json: JSON.parse(raw) }))
      })
      req.on('error', rejectReq)
      if (payload) req.write(payload)
      req.end()
    })

    try {
      // 1. First create succeeds remotely, retains workflowUrl, then fails readback -> 502.
      const first = await sendJson('POST', '/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(first.status).toBe(502)
      expect(calls.filter(c => c.action === 'create')).toHaveLength(1)

      // 2. Retrying /create MUST be blocked (no duplicate remote create!).
      const duplicate = await sendJson('POST', '/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(duplicate.status).toBe(409)
      expect(calls.filter(c => c.action === 'create')).toHaveLength(1)

      // 3. Look up the retained failed job and verify/link it via /api/studio/mcp/verify/:jobId.
      const history = await sendJson('GET', `/api/processes/${process.id}/history?limit=10&offset=0`)
      const retainedJob = (history.json as { jobs: { id: string; status: string; workflowUrl?: string }[] }).jobs[0]
      expect(retainedJob.status).toBe('failed')
      expect(retainedJob.workflowUrl).toContain(CREATED_FLOW_ID)

      const verified = await sendJson('POST', `/api/studio/mcp/verify/${retainedJob.id}`, {})
      expect(verified.status).toBe(200)
      expect((verified.json as { draft: { verification: string }; process: { workflows: { verification: string }[] } }).draft.verification).toBe('service-verified')
      expect((verified.json as { process: { workflows: { verification: string }[] } }).process.workflows[0].verification).toBe('service-verified')
      expect(calls.filter(c => c.action === 'create')).toHaveLength(1)

      // 4. Fill the process up to 30 links and verify /create refuses BEFORE calling remote create.
      const latestProcess = (verified.json as { process: Record<string, unknown> & { version: number; workflows: unknown[] } }).process
      const extraLinks = Array.from({ length: 29 }, (_, idx) => ({
        name: `Existing link ${idx + 1}`,
        url: `https://copilotstudio.microsoft.com/environments/${SANDBOX_ENV_ID}/flows/44444444-4444-4444-8444-${String(idx + 1).padStart(12, '0')}`,
        blueprintVersion: blueprint.version,
        linkedAt: '2026-12-12T00:00:00.000Z',
        lifecycle: 'draft',
        verification: 'user-linked',
      }))
      const savedFull = await sendJson('POST', '/api/process-catalog', {
        ...latestProcess,
        workflows: [...latestProcess.workflows, ...extraLinks],
      })
      expect(savedFull.status).toBe(200)
      const fullVersion = (savedFull.json as { version: number }).version
      const fullCreate = await sendJson('POST', '/api/studio/mcp/create', {
        processId: process.id,
        processVersion: fullVersion,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(fullCreate.status).toBe(422)
      expect(calls.filter(c => c.action === 'create')).toHaveLength(1)
    } finally {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      await runtime.close()
    }
  })

  it('fails closed on unrecognized validation payloads, errors-array entries without severity, and blocking findings past item 50', () => {
    expect(() => parseValidationFindings(undefined)).toThrow()
    expect(() => parseValidationFindings('ok')).toThrow()
    expect(() => parseValidationFindings({})).toThrow()

    const implicitErrors = parseValidationFindings({ valid: true, errors: [{ message: 'Broken expression' }] })
    expect(implicitErrors.valid).toBe(false)
    expect(implicitErrors.findings[0].severity).toBe('error')

    const manyFindings = [
      ...Array.from({ length: 50 }, (_, i) => ({ severity: 'info', message: `Note ${i + 1}` })),
      { severity: 'error', message: 'Blocking error at index 51' },
    ]
    const overflow = parseValidationFindings({ valid: true, findings: manyFindings })
    expect(overflow.valid).toBe(false)
    expect(overflow.findings).toHaveLength(50)
  })

  it('rechecks source versions inside the exclusive lock before writing so concurrent edits never create an orphaned draft', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    let editDuringValidate: (() => Promise<void>) | undefined
    const { connection, calls } = makeMcpHarness({
      onValidate: async () => { await editDuringValidate?.() },
    })
    await connection.selectEnvironment(SANDBOX_ENV_ID)
    const runtime = createApp(domain, {
      dataDirectory: dir,
      env: { PORT: '4174', COPILOT_STUDIO_TRANSPORT: 'mcp' },
      TEST_ONLY: { studioConnection: connection, studioContractBaseline: async () => approvedBaseline() },
    })
    const server = await new Promise<ReturnType<typeof runtime.app.listen>>(resolveListen => {
      const listening = runtime.app.listen(0, '127.0.0.1', () => resolveListen(listening))
    })
    const postJson = (path: string, body: unknown) => new Promise<{ status: number; json: unknown }>((resolveReq, rejectReq) => {
      const address = server.address()
      if (!address || typeof address === 'string') { rejectReq(new Error('Expected port')); return }
      const payload = JSON.stringify(body)
      const req = httpRequest({
        hostname: '127.0.0.1',
        port: address.port,
        path,
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${runtime.configuration.port}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      }, res => {
        let raw = ''
        res.on('data', chunk => { raw += chunk })
        res.on('end', () => resolveReq({ status: res.statusCode ?? 0, json: JSON.parse(raw) }))
      })
      req.on('error', rejectReq)
      req.write(payload)
      req.end()
    })

    editDuringValidate = async () => {
      await postJson('/api/process-catalog', { ...process, ownerRole: 'Updated owner during validate' })
    }

    try {
      const res = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(res.status).toBe(409)
      expect(calls.filter(c => c.action === 'create')).toHaveLength(0)
    } finally {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      await runtime.close()
    }
  })

  it('cancels before dispatching create when aborted after validation and matches active connections regardless of list order', async () => {
    const { plan } = samplePlan()
    const abortController = new AbortController()
    const harness = makeMcpHarness({
      onValidate: () => { abortController.abort() },
    })
    try {
      await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(harness.connection, async () => approvedBaseline())
      await expect(author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
        signal: abortController.signal,
      })).rejects.toMatchObject({ code: 'STUDIO_CALL_TIMEOUT' })
      expect(harness.calls.filter(c => c.action === 'create')).toHaveLength(0)
    } finally {
      await harness.connection.close()
    }
  })

  it('blocks createDraft server-side inside the exclusive lock when prepaid Copilot Credit capacity is exhausted without PAYG (#45)', async () => {
    const { plan } = samplePlan()
    const getConsumptionTool = {
      name: 'get_consumption',
      description: 'Read Copilot Credit capacity.',
      inputSchema: { type: 'object', properties: { action: { type: 'string' }, parameters: { type: 'object' } }, required: ['action'] },
    }
    const calls: string[] = []
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'author@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool, discoverResourcesTool, getConsumptionTool],
      handlers: {
        discover_resources: () => ({ json: { connections: [{ ...VERIFIED_AGENT_NODE_BINDING, status: 'Connected' }] } }),
        manage_workflows: (args) => {
          calls.push(String(args.action))
          if (args.action === 'validate') return { json: { valid: true, findings: [] } }
          return { json: { workflowId: CREATED_FLOW_ID, revision: '1' } }
        },
        get_consumption: () => ({ json: { status: 'Exhausted', available: 0, entitled: 10000, used: 10000, payAsYouGo: false } }),
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(
        connection,
        async () => approvedBaseline([manageWorkflowsTool, discoverResourcesTool, getConsumptionTool]),
      )
      await expect(author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })).rejects.toMatchObject({ code: 'STUDIO_CAPACITY_EXHAUSTED' })
      expect(calls).not.toContain('create')
    } finally {
      await connection.close()
    }
  })

  it('blocks validateDraft and createDraft before issuing create when the environment model list does not offer a selected model (#46)', async () => {
    const { process, blueprint } = samplePlan()
    const fableBlueprint = structuredClone(blueprint)
    for (const node of fableBlueprint.nodes) {
      if (node.kind === 'agent') node.agentModel = { mode: 'selected', complexity: 'auto', modelId: 'claude-fable-5' }
    }
    const fablePlan = buildStudioDraftPlan(process, fableBlueprint)
    const skillsTool = {
      name: 'get_copilot_studio_skills',
      description: 'Read authoring guidance including environment models.',
      inputSchema: { type: 'object', properties: { skill: { type: 'string' } } },
    }
    const calls: string[] = []
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'author@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool, discoverResourcesTool, skillsTool],
      handlers: {
        get_copilot_studio_skills: () => ({
          json: {
            defaultSeries: 'Auto',
            anthropicAllowed: true,
            models: [
              { series: 'Sonnet5', displayName: 'Claude Sonnet 5', provider: 'Anthropic', publicStatus: 'production' },
              { series: 'GPT6Luna', displayName: 'GPT-6 Luna', provider: 'OpenAI', publicStatus: 'production' },
            ],
          },
        }),
        discover_resources: () => ({ json: { connections: [{ ...VERIFIED_AGENT_NODE_BINDING, status: 'Connected' }] } }),
        manage_workflows: (args) => {
          calls.push(String(args.action))
          if (args.action === 'validate') return { json: { valid: true, findings: [] } }
          return { json: { workflowId: CREATED_FLOW_ID, revision: '1' } }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(
        connection,
        async () => approvedBaseline([manageWorkflowsTool, discoverResourcesTool, skillsTool]),
      )
      const validated = await author.validateDraft(fablePlan)
      expect(validated.valid).toBe(false)
      expect(validated.findings.some(f => f.code === 'model-unavailable-in-environment' && f.message.includes('Claude Fable 5'))).toBe(true)

      await expect(author.createDraft(fablePlan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: fablePlan.name,
      })).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED' })
      expect(calls).not.toContain('create')

      // Removing an approved get_copilot_studio_skills tool from the live service must fail closed with STUDIO_CONTRACT_CHANGED.
      const removedSkillsBridge = new FakeBridge({
        signedIn: true,
        account: { username: 'author@example.test' },
        environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
        onlineTools: [manageWorkflowsTool, discoverResourcesTool],
        handlers: {
          discover_resources: () => ({ json: { connections: [{ ...VERIFIED_AGENT_NODE_BINDING, status: 'Connected' }] } }),
          manage_workflows: () => ({ json: { valid: true, findings: [] } }),
        },
      })
      const removedSkillsConn = new StudioConnection({
        allowedEnvironmentTypes: ['sandbox'],
        openSession: async () => {
          await removedSkillsBridge.start()
          return StudioMcpSession.open({ transport: removedSkillsBridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
        },
      })
      try {
        await removedSkillsConn.selectEnvironment(SANDBOX_ENV_ID)
        const strictAuthor = new StudioMcpWorkflowAuthor(
          removedSkillsConn,
          async () => approvedBaseline([manageWorkflowsTool, discoverResourcesTool, skillsTool]),
        )
        await expect(strictAuthor.validateDraft(fablePlan)).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED' })
      } finally {
        await removedSkillsConn.close()
      }

      // Live environment offering GPT5Chat in production authorizes end-to-end plan compilation & validateDraft despite static retirement.
      const gpt5Blueprint = structuredClone(blueprint)
      for (const node of gpt5Blueprint.nodes) {
        if (node.kind === 'agent') node.agentModel = { mode: 'selected', complexity: 'auto', modelId: 'gpt-5-chat' }
      }
      const liveGpt5Env = {
        environmentId: SANDBOX_ENV_ID,
        defaultSeries: 'Auto',
        anthropicAllowed: true,
        source: 'service' as const,
        observedAt: '2026-12-13T10:00:00Z',
        models: [{ series: 'GPT5Chat', displayName: 'GPT-5 Chat', provider: 'OpenAI', publicStatus: 'production' as const }],
      }
      const gpt5Plan = buildStudioDraftPlan(process, gpt5Blueprint, { environmentModels: liveGpt5Env, asOf: '2026-12-13T10:00:00Z' })
      const gpt5Validated = await author.validateDraft(gpt5Plan, { environmentModels: liveGpt5Env })
      expect(gpt5Validated.valid).toBe(true)
    } finally {
      await connection.close()
    }
  })

  it('compiles binary blueprint decision nodes into Logic Apps If conditions, validates, creates, reads back, and detects condition drift (#48)', async () => {
    const { process, blueprint } = samplePlan()
    // Exercise multiline decision label normalization to ensure valid multiline blueprints compile cleanly.
    const blueprintWithMultiline = structuredClone(blueprint)
    const firstDecision = blueprintWithMultiline.nodes.find(node => node.kind === 'decision')!
    firstDecision.label = `${firstDecision.label}\n(verified)`
    const plan = buildStudioDraftPlan(process, blueprintWithMultiline, { includeDecisions: true })
    const decisionCount = blueprintWithMultiline.nodes.filter(node => node.kind === 'decision').length
    expect(decisionCount).toBeGreaterThan(0)
    expect(plan.decisions?.length).toBe(decisionCount)
    expect(plan.decisions?.[0]?.label).not.toContain('\n')
    for (const decision of plan.decisions ?? []) {
      expect(plan.unconfiguredNodeIds).not.toContain(decision.sourceNodeId)
    }

    const compiled = compileStudioWorkflowDefinition(plan, VERIFIED_AGENT_NODE_BINDING)
    const ifEntries = Object.entries(compiled.definition.actions).filter(([, action]) => action.type === 'If')
    expect(ifEntries).toHaveLength(decisionCount)
    const [firstIfKey, firstIfAction] = ifEntries[0]!
    expect(firstIfAction.type).toBe('If')

    const harness = makeMcpHarness()
    try {
      await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(harness.connection, async () => approvedBaseline())
      const draft = await author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(draft.verification).toBe('service-verified')

      // Tampering with the compiled If condition expression must be flagged on readback.
      const tampered = structuredClone({
        displayName: compiled.displayName,
        connectionReferences: compiled.connectionReferences,
        definition: compiled.definition,
      })
      const targetIf = tampered.definition.actions[firstIfKey] as { expression: { and: unknown[] }; else: Record<string, unknown> }
      targetIf.expression.and = [{ equals: ['true', 'true'] }]
      const readback = verifyWorkflowDefinitionReadback(plan, VERIFIED_AGENT_NODE_BINDING, tampered)
      expect(readback.matches).toBe(false)
      expect(readback.driftReasons.some(reason => reason.includes('condition expression drifted'))).toBe(true)

      // Extra unexpected keys inside `else` must also be flagged on readback.
      const tamperedElse = structuredClone({
        displayName: compiled.displayName,
        connectionReferences: compiled.connectionReferences,
        definition: compiled.definition,
      })
      ;(tamperedElse.definition.actions[firstIfKey] as { else: Record<string, unknown> }).else.unexpected = 'drift'
      const elseReadback = verifyWorkflowDefinitionReadback(plan, VERIFIED_AGENT_NODE_BINDING, tamperedElse)
      expect(elseReadback.matches).toBe(false)
      expect(elseReadback.driftReasons.some(reason => reason.includes('else-branch drifted'))).toBe(true)
    } finally {
      await harness.connection.close()
    }
  })

  it('validates and creates a service-verified workflow via HTTP routes and links it to the process', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const { connection } = makeMcpHarness({ createDelayMs: 250 })
    await connection.selectEnvironment(SANDBOX_ENV_ID)
    const runtime = createApp(domain, {
      dataDirectory: dir,
      env: { PORT: '4174', COPILOT_STUDIO_TRANSPORT: 'mcp' },
      TEST_ONLY: { studioConnection: connection, studioContractBaseline: async () => approvedBaseline() },
    })
    const server = await new Promise<ReturnType<typeof runtime.app.listen>>(resolveListen => {
      const listening = runtime.app.listen(0, '127.0.0.1', () => resolveListen(listening))
    })
    // Simulate server/index.ts's default socket timeout; /api/studio/mcp/create must extend it so 250ms create succeeds.
    server.setTimeout(100, socket => socket.destroy())
    const postJson = (path: string, body: unknown) => new Promise<{ status: number; json: unknown }>((resolveReq, rejectReq) => {
      const address = server.address()
      if (!address || typeof address === 'string') { rejectReq(new Error('Expected port')); return }
      const payload = JSON.stringify(body)
      const req = httpRequest({
        hostname: '127.0.0.1',
        port: address.port,
        path,
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${runtime.configuration.port}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      }, res => {
        let raw = ''
        res.on('data', chunk => { raw += chunk })
        res.on('end', () => resolveReq({ status: res.statusCode ?? 0, json: JSON.parse(raw) }))
      })
      req.on('error', rejectReq)
      req.write(payload)
      req.end()
    })

    try {
      const validateRes = await postJson('/api/studio/mcp/validate', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
      })
      expect(validateRes.status).toBe(200)
      expect((validateRes.json as { valid: boolean; displayName: string }).valid).toBe(true)
      expect((validateRes.json as { displayName: string }).displayName).toBe(plan.name)

      const createRes = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(createRes.status).toBe(201)
      const created = createRes.json as {
        draft: { verification: string; revision: string; ownedFieldsHash: string }
        process: { version: number; workflows: { verification: string; serviceRevision?: string }[] }
      }
      expect(created.draft.verification).toBe('service-verified')
      expect(created.process.version).toBe(process.version + 1)
      expect(created.process.workflows[0].verification).toBe('service-verified')
      expect(created.process.workflows[0].serviceRevision).toBe('rev-1')
    } finally {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      await runtime.close()
    }
  })

  it('answers a blueprint without agent steps with a code of its own, and validates the same blueprint once a review agent follows a step (#120)', async () => {
    const dir = makeTempDir()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir)

    try {
      // What the offline parser makes of a document has no agent step.
      const parsed = { ...domain.parseRequirementDocument('Invoice exceptions', '1. AP Clerk reads the purchase order\n2. AP Clerk compares the invoice with posted invoices\n3. AP Clerk prepares the correction'), domain: 'Source to pay' }
      const saved = await postJson('/api/blueprints', parsed)
      expect(saved.status).toBe(201)
      const process = {
        id: 'process-invoice-exceptions', version: 1, name: 'Invoice exceptions', businessArea: 'Source to pay', ownerRole: 'Accounts payable', blueprintId: parsed.id,
        outcome: { description: 'Resolve invoice exceptions with the right evidence.', metric: 'Time to a review-ready brief', direction: 'reduce' }, workflows: [],
      }
      expect((await postJson('/api/process-catalog', process)).status).toBe(201)

      const refused = await postJson('/api/studio/mcp/validate', { processId: process.id, processVersion: 1, blueprintVersion: saved.json.version })
      expect(refused.status).toBe(422)
      expect(refused.json.code).toBe('STUDIO_DRAFT_AGENT_STEPS')
      expect(refused.json.error).toContain('Add a review agent')
      const refusedCreate = await postJson('/api/studio/mcp/create', {
        processId: process.id, processVersion: 1, blueprintVersion: saved.json.version, confirmEnvironmentId: SANDBOX_ENV_ID, confirmDisplayName: 'PBC Invoice exceptions v1',
      })
      expect(refusedCreate.json.code).toBe('STUDIO_DRAFT_AGENT_STEPS')
      expect(harness.calls.filter(call => call.action === 'create')).toHaveLength(0)

      // The same blueprint with one review agent after a step is a draft that the service validates.
      const withAgent = addReviewAgent(saved.json as Parameters<typeof addReviewAgent>[0], { afterNodeId: 'step-2', purpose: 'explain-exceptions' })
      const resaved = await postJson('/api/blueprints', withAgent.blueprint)
      expect(resaved.status).toBe(200)
      expect(resaved.json).toMatchObject({ version: 2, reviewStatus: 'draft' })
      const validated = await postJson('/api/studio/mcp/validate', { processId: process.id, processVersion: 1, blueprintVersion: 2 })
      expect(validated.status).toBe(200)
      expect(validated.json).toMatchObject({ valid: true, plan: { agentCount: 1 } })
    } finally {
      await close()
    }
  })

  it('refuses collection instructions and reports missing action evidence without creating assets', async () => {
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, makeTempDir())
    const endpoint = '/api/studio/mcp/collection-support'
    try {
      harness.calls.length = 0
      expect((await postJson(endpoint, { tool: 'manage_workflows', action: 'create' })).status).toBe(400)
      const result = await postJson(endpoint, {})
      expect(result.status).toBe(200)
      expect(result.json).toMatchObject({ workflow: 'unverified', agent: 'absent', process: 'absent',
        evidence: { app: 'unseen', runtime: 'unseen', skill: 'unseen', businessSkill: 'unseen' } })
      expect(harness.calls).toHaveLength(0)
      expect(harness.persisted.size).toBe(0)
    } finally { await close() }
  })

  it('inspects a saved sandbox process with fixed read scope and exposes only aggregate measures', async () => {
    const agentId = '12345678-1111-4111-8111-123456789abc'
    const payload = { environmentId: SANDBOX_ENV_ID, agentId, evidenceCoveragePercent: 0,
      withinTimeTargetPercent: 93.5, dataComplete: true, incompleteReasons: [] as string[],
      recentRuns: [{ private: 'do not return' }], diagnostics: ['sensitive'] }
    const inspection = { payload, unsafe: false }
    const harness = makeMcpHarness({ grouping: true, inspection,
      publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, makeTempDir())
    const path = '/api/studio/mcp/process-inspection'
    const input = { environment: SANDBOX_ENV_ID, agentId, signInKey: (await harness.connection.status()).signInKey }
    try {
      for (const change of [{agentId:'bad'}, {signInKey:'0'.repeat(32)}, {action:'create'}, {runLimit:50}, {environment:SANDBOX_ENV_B_ID}]) {
        expect((await postJson(path, {...input,...change})).status).toBeGreaterThanOrEqual(400)
      }
      expect(harness.calls).toEqual([])
      const read = await postJson(path, input)
      expect(read.status, JSON.stringify(read.json)).toBe(200)
      expect(read.json).toEqual({ environmentId:SANDBOX_ENV_ID, agentId, checkedAt: expect.any(String),
        complete:true, coverage:0, withinTarget:93.5 })
      expect(harness.calls.map(c=>c.action)).toEqual(['describe_actions','inspect'])
      expect(harness.calls[1].parameters).toEqual({action:'inspect', parameters:{agentId, windowDays:7, runLimit:20}})
      payload.incompleteReasons.push('another page')
      payload.evidenceCoveragePercent = 101
      expect((await postJson(path,input)).json).toMatchObject({complete:false,coverage:null})
      payload.agentId = SANDBOX_ENV_B_ID
      expect((await postJson(path,input)).status).toBeGreaterThanOrEqual(400)
      payload.agentId = agentId
      payload.environmentId = SANDBOX_ENV_B_ID
      expect((await postJson(path,input)).status).toBeGreaterThanOrEqual(400)
      inspection.unsafe = true
      harness.calls.length = 0
      expect((await postJson(path,input)).status).toBeGreaterThanOrEqual(400)
      expect(harness.calls.map(c=>c.action)).toEqual(['describe_actions'])
    } finally { await close() }
  })

  it.each(['verified','defaults','wrongName','unexpectedSource','lost','changed','partial','agent','agentChanged','workflowChanged','workflowDrift','workflowUnreadable'])('reserves a single confirmed process draft before dispatch (%s)', async mode => {
    const {process, blueprint, plan} = samplePlan()
    const agentId = '33333333-3333-a333-3333-333333333333'
    const savedProcess = {payload:{} as Record<string, unknown>}
    const sent: Record<string, unknown>[] = []
    let changedSchema = false
    const mixed = mode.startsWith('agent')
    const standaloneId = '44444444-4444-4444-8444-444444444444'
    const agent = {agentId:standaloneId,sourceNodeId:plan.agents[0].sourceNodeId}
    const data = {environmentId:SANDBOX_ENV_ID,agentId:standaloneId,revision:'PRIVATE_REV',
      outline:{botSchemaName:'PRIVATE_BOT',description:'PRIVATE_INSTRUCTIONS'}}
    const outline = {data:{...data} as Record<string, unknown>,unsafe:false}
    const harness = makeMcpHarness({grouping:true,savedProcess,outline,changedProcessSchema:()=>changedSchema,
      publishing:{grants:[...approvedPublishGrants,reviewedProcessDraft,processAgentOutline],tool:publishableManageWorkflowsTool},
      createProcess(parameters) {
        sent.push(parameters)
        if (mode==='agentChanged') outline.data.revision='changed'
        if (mode==='workflowChanged') harness.persisted.get(CREATED_FLOW_ID)!.revision='rev-2'
        if (mode==='workflowDrift') harness.tamper()
        if (mode==='workflowUnreadable') harness.failDefinitionReads()
        savedProcess.payload = { ...parameters, environmentId:SANDBOX_ENV_ID, agentId, revision:'p1',
          ...(mode==='changed'?{displayName:'Changed'}:{}) }
        if (['defaults','wrongName','unexpectedSource'].includes(mode)) {
          // JSON transport separates top-level and per-step workflow references.
          const definition = JSON.parse(JSON.stringify(parameters.definition)) as {
            workIqSources?: unknown[]
            assets: Record<string, unknown>[]
            steps: { mode: string; assets?: unknown[] }[]
          }
          definition.workIqSources = mode === 'unexpectedSource' ? [{ id: 'unexpected' }] : []
          for (const step of definition.steps) if (step.mode === 'manual') step.assets = []
          definition.assets[0]!.displayName = mode === 'wrongName' ? 'Different workflow' : plan.name
          savedProcess.payload.definition = definition
        }
        return mode==='lost' ? {} : mode==='partial' ? {status:'failed', data:{agentId},error:{message:'private'}} : {agentId}
      },
    })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const {postJson,close} = await startPublishRoutes(harness,makeTempDir())
    const preview = '/api/studio/mcp/process-preview'
    const create = '/api/studio/mcp/process-create'
    try {
      const created = await postJson('/api/studio/mcp/create',{
        processId:process.id,processVersion:process.version,blueprintVersion:blueprint.version,
        confirmEnvironmentId:SANDBOX_ENV_ID,confirmDisplayName:plan.name,
      })
      const input = {processId:process.id,companyId:'shared',processVersion:created.json.process.version,
        blueprintVersion:blueprint.version, workflowIds:[CREATED_FLOW_ID], environment:SANDBOX_ENV_ID,displayName:'Invoice review',
        ...(mixed?{agents:[agent]}:{})}
      const prepare = async () => {
        const result=await postJson(preview,{...input,prepareDraft:true})
        expect(result.status, JSON.stringify(result.json.code)).toBe(200)
        expect(result.json.review).toMatchObject({environment:SANDBOX_ENV_ID,sandbox:'Contoso Sandbox A'})
        expect(JSON.stringify(result.json)).not.toContain('PRIVATE_')
        if (mixed) expect(result.json.agents).toEqual([{...agent,fingerprint:expect.stringMatching(/^[a-f0-9]{64}$/)}])
        return {id:result.json.review.id,confirmed:true,displayName:input.displayName,environment:input.environment,
          ...(mixed?{agents:result.json.agents}:{}),
          workflows:[{id:CREATED_FLOW_ID,revision:'rev-1'}]}
      }
      expect((await postJson(create,input)).status).toBeGreaterThanOrEqual(400)
      if(mode==='agent') {
        for (const patch of [{environmentId:SANDBOX_ENV_B_ID},{agentId},{revision:''},{skillFiles:[]},
          {botSchemaName:'OTHER'},{outline:{}},{outline:{botSchemaName:'bad name'}}]) {
          outline.data={...data,...patch}
          expect((await postJson(preview,input)).status).toBeGreaterThanOrEqual(400)
        }
        outline.data={...data}
        outline.unsafe=true
        expect((await postJson(preview,input)).status).toBeGreaterThanOrEqual(400)
        outline.unsafe=false
        for(const agents of [[agent,agent],[{...agent,sourceNodeId:'missing'}],[{...agent,schemaName:'caller'}]])
          expect((await postJson(preview,{...input,agents})).status).toBeGreaterThanOrEqual(400)
        expect((await postJson(create,{...await prepare(),agents:[]})).status).toBeGreaterThanOrEqual(400)
        const changed=await prepare()
        outline.data.revision='CHANGED'
        expect((await postJson(create,changed)).status).toBeGreaterThanOrEqual(400)
        outline.data={...data}
      }
      if(mode==='verified') {
        for(const patch of [{publish:true},{confirmed:false},{environment:SANDBOX_ENV_B_ID},{workflows:[]},
          {workflows:[{id:CREATED_FLOW_ID,revision:'rev-2'}]},{displayName:'Other'},{id:agentId}]) {
          const review=await prepare()
          expect((await postJson(create,{...review,...patch})).status).toBeGreaterThanOrEqual(400)
          expect((await postJson(create,review)).status).toBeGreaterThanOrEqual(400)
        }
        const replaced=await prepare()
        await prepare()
        expect((await postJson(create,replaced)).status).toBeGreaterThanOrEqual(400)
        const changed=await prepare()
        changedSchema=true
        expect((await postJson(create,changed)).status).toBeGreaterThanOrEqual(400)
        changedSchema=false
        const stale=await prepare()
        harness.tamper()
        expect((await postJson(create,stale)).status).toBeGreaterThanOrEqual(400)
        harness.tamper(false)
      }
      expect(sent).toHaveLength(0)
      const review=await prepare()
      const result=await postJson(create,review)
      expect(result.json).toEqual({verified:mode==='verified'||mode==='agent'||mode==='defaults',...(mode==='lost'?{}:{agentId})})
      expect(sent).toEqual([{displayName:input.displayName,publish:false,definition:expect.objectContaining({
        assets:[{kind:'Workflow',id:CREATED_FLOW_ID},...(mixed?[{kind:'Agent',schemaName:'PRIVATE_BOT'}]:[])],
      })}])
      expect((await postJson(create,review)).status).toBeGreaterThanOrEqual(400)
      expect((await postJson(preview,{...input,prepareDraft:true})).status).toBeGreaterThanOrEqual(400)
      if (mode === 'defaults') {
        const read = await postJson(preview, {...input,agentId})
        expect(read.json.comparison).toMatchObject({ references:true, structure:true, changedSteps:[], extraSteps:0 })
        expect(read.json.recovery).toMatchObject({state:'verified', currentMatch:true})
      }
      if (mode.startsWith('workflow')) {
        harness.persisted.get(CREATED_FLOW_ID)!.revision='rev-1'
        harness.tamper(false)
        harness.failDefinitionReads(false)
        expect((await postJson(preview,{...input,prepareDraft:true})).status).toBeGreaterThanOrEqual(400)
      }
      const match=await postJson(preview,{...input,agentId})
      expect(match.json.recovery.state).toBe(mode==='verified'||mode==='agent'||mode==='defaults'?'verified':'pending')
      expect(JSON.stringify(match.json)).not.toContain('PRIVATE_')
      if (mixed) {
        const calls = harness.calls.filter(c=>c.action==='outline')
        expect(calls.length).toBeGreaterThanOrEqual(4)
        for(const call of calls) expect(call.parameters).toEqual({action:'get_definition',parameters:{agentId:standaloneId,view:'outline'}})
      }
      expect(sent).toHaveLength(1)
    } finally {await close()}
  })

  it('previews a verified process from fresh workflow reads without invoking or publishing assets', async () => {
    const { process, blueprint, plan } = samplePlan()
    const savedProcess = { payload: {} as Record<string,unknown>, unsafe:false, onRead: () => {} }
    const inspection = { payload: {} as Record<string,unknown>, onRead: () => {} }
    const newHarness = () => makeMcpHarness({ grouping: true, savedProcess, inspection, publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    let harness = newHarness()
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const directory = makeTempDir()
    let { postJson, close } = await startPublishRoutes(harness, directory)
    const path = '/api/studio/mcp/process-preview'
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id, processVersion: process.version, blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID, confirmDisplayName: plan.name,
      })
      expect(created.status, JSON.stringify(created.json.code)).toBe(201)
      harness.calls.length = 0
      const input = { processId: process.id, companyId: 'shared', processVersion: created.json.process.version,
        blueprintVersion: blueprint.version, workflowIds: [CREATED_FLOW_ID], environment: SANDBOX_ENV_ID, displayName: 'Review process' }
      const verified = created.json.process as typeof process
      const first = verified.workflows[0]
      const second = '33333333-3333-a333-3333-333333333333'
      const pair = { ...verified, workflows: [first, { ...first, url: first.url.replace(CREATED_FLOW_ID, second) }] }
      const request = { ...input, workflowIds: [CREATED_FLOW_ID, second] }
      const projection = projectWorkflowGroup(pair, blueprint, request, [plan, plan])
      expect(projection.draft.definition.steps[projection.sourceIds.indexOf(plan.agents[0].sourceNodeId)])
        .toMatchObject({ assets: [{ id: CREATED_FLOW_ID }, { id: second }] })
      expect(() => projectWorkflowGroup(pair, blueprint, request, [plan, { ...plan, agents: [], decisions: [] }])).toThrow()
      for (const invalid of [{ inspectPerformance:true }, { publish: true }, { companyId: CREATED_FLOW_ID }, { workflowIds: [CREATED_FLOW_ID, CREATED_FLOW_ID] },
        { environment: SANDBOX_ENV_B_ID }, { processVersion: process.version }, { blueprintVersion: blueprint.version + 1 }]) {
        expect((await postJson(path, { ...input, ...invalid })).status).toBeGreaterThanOrEqual(400)
      }
      expect(harness.calls).toHaveLength(0)
      const result = await postJson(path, input)
      expect(result.status, JSON.stringify(result.json)).toBe(200)
      expect(result.json.draft).toMatchObject({publish:false, definition: {goal:process.outcome.description, assets:[{kind:'Workflow', id:CREATED_FLOW_ID}]}})
      expect(result.json.sourceIds).toContain(plan.agents[0].sourceNodeId)
      expect(result.json.draft.definition.steps[result.json.sourceIds.indexOf(plan.agents[0].sourceNodeId)]).toMatchObject({mode:'assisted'})
      expect(harness.calls.map(c => c.action)).toEqual(['guide','describe_actions','get_definition'])
      const compare = { ...input, agentId:second }
      const saved = { environmentId:SANDBOX_ENV_ID, agentId:second, revision:'process-1',
        displayName:result.json.draft.displayName, definition:result.json.draft.definition }
      savedProcess.payload = saved
      const matched = await postJson(path,compare)
      expect(matched.json.comparison).toMatchObject({goal:true, displayName:true, name:true, references:true, structure:true, changedSteps:[], extraSteps:0})
      expect(harness.calls.at(-1)?.parameters).toEqual({action:'get',parameters:{agentId:second,includeAssetStates:false}})
      expect(matched.json).not.toHaveProperty('performance')
      const withRuns = { ...compare, inspectPerformance:true }
      inspection.payload = { environmentId:SANDBOX_ENV_ID, agentId:second, dataComplete:true,
        evidenceCoveragePercent:82, withinTimeTargetPercent:91, runDetails:'PRIVATE_RUN' }
      const performance = await postJson(path,withRuns)
      expect(performance.json.performance).toEqual({checkedAt:expect.any(String),complete:true,coverage:82,withinTarget:91})
      expect(JSON.stringify(performance.json)).not.toContain('PRIVATE_RUN')
      expect(performance.json.comparison).not.toHaveProperty('performance')
      expect(harness.calls.slice(-5).map(c=>c.action)).toEqual(['get','describe_actions','inspect','describe_actions','get'])
      for (const patch of [{revision:'later'}, {displayName:'Changed'}]) {
        inspection.onRead = () => { savedProcess.payload = {...saved,...patch} }
        expect((await postJson(path,withRuns)).status).toBeGreaterThanOrEqual(400)
        savedProcess.payload = saved
      }
      inspection.onRead = () => {}
      expect(matched.json).not.toHaveProperty('recovery')
      expect((await postJson(path,{...compare,reconcile:'a'.repeat(64)})).status).toBe(409)
      await close()
      const db = new BlueprintStore(directory, [])
      try {
        const {scope} = workflowGroupingPlan(verified,blueprint,input,[plan])
        const review = reviewForCreation(db,scope,'local-review')
        review.reserve({id:review.id,confirmed:true},'local-review',scope)
      } finally { db.close() }
      const persisted = harness.persisted.get(CREATED_FLOW_ID)!
      harness = newHarness()
      harness.persisted.set(CREATED_FLOW_ID, persisted)
      await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
      ;({postJson,close} = await startPublishRoutes(harness,directory))
      const pending = await postJson(path,compare)
      expect(pending.json.recovery).toEqual({state:'pending',sameScope:true,challenge:expect.stringMatching(/^[a-f0-9]{64}$/)})
      const settle = {...compare,reconcile:pending.json.recovery.challenge}
      savedProcess.payload = {...saved,revision:'changed'}
      expect((await postJson(path,settle)).status).toBe(409)
      savedProcess.payload = saved
      savedProcess.onRead = () => { persisted.revision = 'rev-2' }
      expect((await postJson(path,settle)).status).toBeGreaterThanOrEqual(400)
      savedProcess.onRead = () => {}
      persisted.revision = 'rev-1'
      expect((await postJson(path,compare)).json.recovery.state).toBe('pending')
      expect((await postJson(path,settle)).json.recovery).toEqual({state:'verified',sameScope:true,currentMatch:true})
      expect((await postJson(path,settle)).status).toBe(409)
      const standalone = { kind:'Agent', schemaName:'PRIVATE_SCHEMA' }
      const grouped = structuredClone(saved)
      grouped.definition.assets.push({...standalone,role:'PRIVATE_ROLE'})
      grouped.definition.steps[0].assets = [...(grouped.definition.steps[0].assets ?? []), standalone]
      savedProcess.payload = grouped
      const priorInspections = harness.calls.filter(c=>c.action==='inspect').length
      const groupedRead = await postJson(path,withRuns)
      expect(groupedRead.json).not.toHaveProperty('performance')
      expect(harness.calls.filter(c=>c.action==='inspect')).toHaveLength(priorInspections)
      expect(groupedRead.json.comparison).toMatchObject({
        references:false, changedSteps:[1],
        standalone:{unresolved:false,agents:[{number:1,positions:[{saved:1,local:1}]}]},
      })
      expect(JSON.stringify(groupedRead.json)).not.toMatch(/PRIVATE_SCHEMA|PRIVATE_ROLE/)
      expect(groupedRead.json).not.toHaveProperty('availability')
      savedProcess.payload = {...grouped, assets:[{...standalone,status:'draft',statusDetail:'PRIVATE_DETAIL'}]}
      const checkedAssets = await postJson(path,{...compare,includeAssetStates:true})
      expect(harness.calls.at(-1)?.parameters).toEqual({action:'get',parameters:{agentId:second,includeAssetStates:true}})
      expect(checkedAssets.json.availability.agents).toEqual(['draft'])
      expect(JSON.stringify(checkedAssets.json)).not.toMatch(/PRIVATE_SCHEMA|PRIVATE_ROLE|PRIVATE_DETAIL/)
      expect(checkedAssets.json.comparison).not.toHaveProperty('availability')
      const changed = structuredClone(saved)
      changed.definition.goal = 'REMOTE CONTENT'
      changed.definition.extra = 'REMOTE CONTENT'
      changed.definition.assets = []
      changed.definition.steps[0].label = 'REMOTE CONTENT'
      changed.definition.steps.push({...changed.definition.steps[0],id:'extra'})
      savedProcess.payload = changed
      const drift = await postJson(path,compare)
      expect(drift.json.comparison).toMatchObject({goal:false, references:false, structure:false, changedSteps:[1],extraSteps:1})
      expect(JSON.stringify(drift.json)).not.toContain('REMOTE CONTENT')
      for(const patch of [{agentId:CREATED_FLOW_ID},{environmentId:SANDBOX_ENV_B_ID},{revision:''},{definition:null}]){
        savedProcess.payload={...saved,...patch}
        expect((await postJson(path,compare)).json.code).toBe('STUDIO_CALL_REFUSED')
      }
      savedProcess.payload=saved
      savedProcess.unsafe=true
      expect((await postJson(path,compare)).json.code).toBe('STUDIO_CALL_REFUSED')
      expect(harness.calls.at(-1)?.action).toBe('describe_actions')
      harness.tamper()
      expect((await postJson(path,input)).json.code).toBe('STUDIO_CALL_REFUSED')
      harness.tamper(false)
      for (const key of ['environmentId', 'workflowId'] as const) {
        const original = harness.identity[key]
        harness.identity[key] = SANDBOX_ENV_B_ID
        expect((await postJson(path, input)).json.code).toBe('STUDIO_CALL_REFUSED')
        harness.identity[key] = original
      }
      harness.persisted.get(CREATED_FLOW_ID)!.revision = 'rev-2'
      expect((await postJson(path,input)).json.code).toBe('STUDIO_CALL_REFUSED')
    } finally { await close() }
  })

  it.each(['linked','tampered','lost','late','changed'])('creates a confirmed Teams rehearsal once and recovers %s after restart', async mode=>{
    const linked=['linked','late','changed'].includes(mode)
    const late=mode==='late'?{waiting:true}:undefined
    const dir=makeTempDir()
    const task='Check receipt'
    const action='Review the return'
    const choice=manualDesign({name:'Returns',area:'Retail',owner:'Clerk',mode:'procedure',
      text:reconcileProcedure('Returns',task+' '+action,[
        {kind:'Task',action:task,role:'Clerk',quote:task},
        {kind:'Approval',action,role:'Manager',quote:action},
      ])})
    choice.blueprint=modelApprovals(choice.blueprint,[{step:2,role:'Manager',action}])!
    const db=new BlueprintStore(dir,[])
    db.saveStartingDesign(choice)
    db.saveEditedBlueprint(addReviewAgent(choice.blueprint,{afterNodeId:'step-1',purpose:'explain-exceptions'}).blueprint)
    await db.close()
    let remote:ReturnType<typeof makeMcpHarness>['persisted']|undefined
    for(const reopen of [false,true]){
      const history:string[]=[]
      const h=makeMcpHarness({teams:true,history,late,tamperReadback:mode==='tampered'||(reopen&&mode==='changed'),createFails:mode==='lost',
        publishing:{grants:pilotGrants,tool:publishableManageWorkflowsTool}})
      await h.connection.selectEnvironment(SANDBOX_ENV_ID)
      if(remote) for(const [k,v] of remote) h.persisted.set(k,v)
      remote=h.persisted
      const api=await startPublishRoutes(h,dir,undefined,true,()=>{
        const isolated=makeMcpHarness({teams:true,history,late,publishing:{grants:pilotGrants,tool:publishableManageWorkflowsTool}})
        for(const [k,v] of h.persisted)isolated.persisted.set(k,v)
        return isolated.connection
      })
      try {
        const source={processId:choice.process.id,processVersion:reopen&&linked?2:1,blueprintVersion:2}
        const validated=await api.postJson('/api/studio/mcp/validate',source)
        expect(validated.status).toBe(200)
        const input={...source,environment:SANDBOX_ENV_ID,signInKey:(await h.connection.status()).signInKey,
          fingerprint:validated.json.ownedFieldsHash}
        const preview=await api.postJson('/api/studio/mcp/approval-preview',input)
        if(reopen && mode==='changed'){
          expect(preview.status).toBe(409)
          expect(h.calls.some(c=>['create','publish','test'].includes(c.action))).toBe(false)
          continue
        }
        expect(preview.status).toBe(200)
        const offer=preview.json.draft
        if(reopen){
          expect(offer.state).toBe(linked?'linked':'uncertain')
          if(linked){
            expect(offer.source).toBe(1)
            const url='/api/studio/mcp/approval-test'
            const test={input,key:offer.key,revision:offer.revision,confirm:{activateAndDisable:true,sendOneTestToSelf:true}}
            expect((await api.postJson(url,{...test,confirm:{activateAndDisable:true}})).status).toBe(400)
            expect((await api.postJson(url,{...test,revision:'different'})).status).toBe(409)
            const run=await api.postJson(url,test)
            if(late){
              expect(run.json).toEqual({disabled:true,result:'waiting'})
              expect(h.persisted.get(CREATED_FLOW_ID)?.state).toBe('Draft')
              const check=(await api.postJson('/api/studio/mcp/approval-preview',input)).json.draft
              expect(check.pending).toBe(true)
              late.waiting=false
              const final=await api.postJson(url,{...test,key:check.key,confirm:'inspect-and-disable'})
              expect(final.json).toEqual({disabled:true,result:'revision',matched:false})
            }else expect(run.json).toEqual({disabled:true,result:'owner',matched:true})
            expect((await api.postJson(url,test)).status).toBe(409)
            expect(history).toHaveLength(1)
            expect(h.persisted.get(CREATED_FLOW_ID)?.state).toBe('Draft')
          }else expect(offer.key).toBeUndefined()
        } else {
          expect(offer.state).toBe('ready')
          const url='/api/studio/mcp/approval-draft'
          const request={input,name:offer.name,key:offer.key,confirm:'create-unpublished'}
          expect((await api.postJson(url,{...request,recipient:'other@example.test'})).status).toBe(400)
          expect((await api.postJson(url,{...request,name:'wrong'})).status).toBe(409)
          const result=await api.postJson(url,request)
          expect(result.status).toBe(linked?200:409)
          if(linked)expect(result.json.process.workflows).toMatchObject([{lifecycle:'draft',blueprintVersion:2}])
          expect((await api.postJson(url,request)).status).toBe(409)
        }
        expect(h.calls.filter(c=>c.action==='create')).toHaveLength(reopen?0:1)
        expect(h.calls.some(c=>['publish','test','set_enabled'].includes(c.action))).toBe(reopen&&linked)
      } finally {await api.close()}
    }
  })

  it.each(['SOP', 'catalog'])('preserves %s provenance and actual advisory scope across publication and reopen (#125)', async source => {
    const dir = makeTempDir()
    const approval = 'A manager must approve the return.'
    const task = 'The clerk checks evidence.'
    const choice = source === 'SOP'
      ? manualDesign({ name: 'Returns', area: 'Retail', owner: 'Clerk', mode: 'procedure',
          text: reconcileProcedure('Returns', task + ' ' + approval, [
            { action: task, quote: task, role: 'Clerk', kind: 'Task' },
            { action: approval, quote: approval, role: 'Manager', kind: 'Approval' },
          ]) })
      : designProcess({
          id: '75.50.020.000', area: 'Source to pay', group: 'Manage accounts payable',
          name: 'Process supplier invoices', products: 'Finance',
          scenarios: ['Record supplier invoices in Dynamics 365 Finance'], activities: [['Confirm product receipt']],
        }, { owner: 'Regional controller', scenario: 0, steps: 'Check receipt\nCheck regional invoice reference' })
    const db = new BlueprintStore(dir, [])
    if (source === 'SOP') choice.blueprint = modelApprovals(choice.blueprint, [{step:2, role:'Manager', action:approval}])!
    const { process } = choice
    let blueprint = choice.blueprint
    try {
      db.saveStartingDesign(choice)
      if (source === 'SOP') blueprint = db.saveEditedBlueprint(addReviewAgent(blueprint, {
        afterNodeId: 'step-1', purpose: 'explain-exceptions',
      }).blueprint)
    } finally { await db.close() }

    if (source === 'SOP') {
      expect(rehearsalGate(blueprint)?.lane).toBe('Manager')
      expect(rehearsalGate(choice.blueprint)).toBeUndefined()
      expect(rehearsalGate({...blueprint, edges:blueprint.edges.filter(e=>e.id!=='reject-step-2')})).toBeUndefined()
    } else {
      expect(rehearsalGate(blueprint)?.lane).toBe('Regional controller')
      expect(rehearsalGate({...blueprint,bpc:{...blueprint.bpc!,bpcSequenceId:'00.00.000.001'}})).toBeUndefined()
    }
    expect(rehearsalGate({...blueprint,edges:[...blueprint.edges,{id:'bypass',from:'step-1',to:'document-end'}]})).toBeUndefined()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir)
    try {
      const request = { processId: process.id, processVersion: process.version, blueprintVersion: blueprint.version }
      const validation = await postJson('/api/studio/mcp/validate', request)
      expect(validation.json).toMatchObject({ valid: true, plan: { agentCount: 1, blueprintId: blueprint.id } })
      const rows = validation.json.plan.coverage
      expect(rows).toContainEqual(expect.objectContaining({id:'document-approval', status:'Missing'}))
      if (source === 'SOP') expect(rows).toContainEqual(expect.objectContaining({
        id:'step-2', status:'Missing', behavior: expect.stringContaining('approval to Manager'),
      }))
      const created = await postJson('/api/studio/mcp/create', {
        ...request, confirmEnvironmentId: SANDBOX_ENV_ID, confirmDisplayName: validation.json.displayName,
      })
      expect(created.status).toBe(201)
      const scope = { ...request, processVersion:created.json.process.version, workflowId:CREATED_FLOW_ID,
        confirmEnvironmentId:SANDBOX_ENV_ID, confirmWorkflowName:validation.json.displayName, confirmRevision:'rev-1' }
      const retained = await postJson('/api/studio/mcp/draft-coverage', scope)
      expect(retained.json).toEqual(rows)
      const published = await postJson('/api/studio/mcp/publish', {...scope, confirmScope:'review-only'})
      expect(published.json.result).toMatchObject({status:'published',state:'Activated'})
      const creates = harness.calls.filter(c=>c.action==='create')
      expect(creates).toHaveLength(1)
      expect(JSON.stringify(creates[0].parameters)).toContain(source==='SOP'?approval:'Check regional invoice reference')
      expect(harness.calls.filter(c=>c.action==='publish')).toHaveLength(1)
      expect(harness.calls.some(c=>c.action==='test')).toBe(false)
    } finally { await close() }

    const reopened = new BlueprintStore(dir, [])
    try {
      const record = reopened.getProcess(process.id)!
      expect(record.workflows).toHaveLength(1)
      expect(record.workflows[0]).toMatchObject({ lifecycle:'published', verification:'service-verified',
        serviceRevision:'rev-1', blueprintVersion:blueprint.version, url:expect.stringContaining(CREATED_FLOW_ID) })
      expect(reopened.getBlueprint(record.blueprintId)?.sources).toEqual(blueprint.sources)
      if (source==='catalog') expect(record.bpc).toMatchObject({bpcSequenceId:'75.50.020.000',bpcRelease:'2026-11'})
    } finally { await reopened.close() }
  })

  it('publishes a service-verified draft only after the person confirms it, records it as published, and refuses what was not confirmed (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir)
    const publishCalls = () => harness.calls.filter(call => call.action === 'publish')

    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(created.status).toBe(201)
      const version = created.json.process.version as number
      const confirmed = {
        processId: process.id,
        processVersion: version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      }

      const scope = { ...confirmed, confirmScope: undefined }
      const coverage = await postJson('/api/studio/mcp/draft-coverage', scope)
      expect(coverage.status).toBe(200)
      expect(coverage.json).toHaveLength(blueprint.nodes.length)
      expect(JSON.stringify(coverage.json)).not.toContain('instructions')
      for (const stale of [{confirmRevision:'rev-2'}, {processVersion:version+1}, {workflowId:SANDBOX_ENV_B_ID}]) {
        const rejected = await postJson('/api/studio/mcp/draft-coverage', {...scope, ...stale})
        expect(rejected.json.code).toBe('VERSION_CONFLICT')
      }
      // Anything that differs from what was confirmed, or from what Composer recorded, publishes nothing.
      const refused: [string, Record<string, unknown>, string][] = [
        ['a stale process version', { processVersion: version + 1 }, 'VERSION_CONFLICT'],
        ['no review scope', { confirmScope: undefined }, 'INVALID_STUDIO_CONNECTION_REQUEST'],
        ['full process', { confirmScope: 'full-process' }, 'INVALID_STUDIO_CONNECTION_REQUEST'],
        ['another workflow name', { confirmWorkflowName: 'Another workflow' }, 'VERSION_CONFLICT'],
        ['another revision', { confirmRevision: 'rev-2' }, 'VERSION_CONFLICT'],
        ['an unknown workflow', { workflowId: '44444444-4444-4444-8444-444444444444' }, 'NOT_FOUND'],
        ['another environment', { confirmEnvironmentId: SANDBOX_ENV_B_ID }, 'NOT_FOUND'],
        ['an extra field', { publishNow: true }, 'INVALID_STUDIO_CONNECTION_REQUEST'],
      ]
      for (const [name, change, code] of refused) {
        const reply = await postJson('/api/studio/mcp/publish', { ...confirmed, ...change })
        expect(reply.json.code, name).toBe(code)
      }
      expect(publishCalls()).toHaveLength(0)

      // A draft that changed in Copilot Studio since Composer created it is not published.
      harness.tamper()
      const drifted = await postJson('/api/studio/mcp/publish', confirmed)
      expect(drifted.json.code).toBe('STUDIO_CALL_REFUSED')
      expect(publishCalls()).toHaveLength(0)
      harness.tamper(false)

      // A link that a person typed in, not one that Composer verified through the service, is never published here.
      const linkUrl = `https://copilotstudio.microsoft.com/environments/${SANDBOX_ENV_ID}/flows/55555555-5555-4555-8555-555555555555`
      const typed = await postJson('/api/process-catalog', {
        ...created.json.process,
        workflows: [...created.json.process.workflows, { name: 'Typed link', url: linkUrl, blueprintVersion: blueprint.version, linkedAt: new Date().toISOString(), lifecycle: 'draft', verification: 'user-linked' }],
      })
      expect(typed.status).toBe(200)
      const typedReply = await postJson('/api/studio/mcp/publish', { ...confirmed, processVersion: typed.json.version, workflowId: '55555555-5555-4555-8555-555555555555', confirmWorkflowName: 'Typed link' })
      expect(typedReply.json.code).toBe('STUDIO_CALL_REFUSED')
      expect(publishCalls()).toHaveLength(0)

      const published = await postJson('/api/studio/mcp/publish', { ...confirmed, processVersion: typed.json.version })
      expect(published.status).toBe(200)
      expect(published.json.result).toMatchObject({ status: 'published', state: 'Activated', revision: 'rev-1', workflowId: CREATED_FLOW_ID })
      expect(published.json.process.version).toBe(typed.json.version + 1)
      const link = (published.json.process.workflows as { url: string; lifecycle: string; serviceRevision?: string }[]).find(item => item.url.endsWith(CREATED_FLOW_ID))
      expect(link).toMatchObject({ lifecycle: 'published', serviceRevision: 'rev-1' })
      expect(publishCalls()).toEqual([{ action: 'publish', parameters: { workflowId: CREATED_FLOW_ID } }])

      // Asking again finds the workflow already published, calls nothing and does not add a revision.
      const again = await postJson('/api/studio/mcp/publish', { ...confirmed, processVersion: published.json.process.version })
      expect(again.json.result).toMatchObject({ status: 'already-published' })
      expect(again.json.process.version).toBe(published.json.process.version)
      expect(publishCalls()).toHaveLength(1)
    } finally {
      await close()
    }
  })

  it('verifies a draft again after it moved to another revision, records only that revision, and lets the person confirm and publish it (#119)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, getJson, close } = await startPublishRoutes(harness, dir)
    const publishCalls = () => harness.calls.filter(call => call.action === 'publish')
    const draftLink = (json: Record<string, any>) => (json.process.workflows as Record<string, unknown>[]).find(item => String(item.url).endsWith(CREATED_FLOW_ID))
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const version = created.json.process.version as number
      const before = draftLink(created.json)
      const publishAt = (revision: string, processVersion: number) => postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: revision,
      })
      const verifyAgain = (recordedRevision: string) => postJson('/api/studio/mcp/reverify', {
        processId: process.id,
        workflowId: CREATED_FLOW_ID,
        environmentId: SANDBOX_ENV_ID,
        recordedRevision,
      })

      // Nothing moved: it says so and records nothing.
      const unchanged = await verifyAgain('rev-1')
      expect(unchanged.status).toBe(200)
      expect(unchanged.json.draft).toMatchObject({ previousRevision: 'rev-1', revision: 'rev-1', changed: false })
      expect(unchanged.json.process.version).toBe(version)

      // The draft is opened and saved in Copilot Studio, which moves it to another revision without changing what Composer wrote.
      harness.persisted.get(CREATED_FLOW_ID)!.revision = 'rev-2'
      expect((await publishAt('rev-1', version)).json.code).toBe('VERSION_CONFLICT')
      expect(publishCalls()).toHaveLength(0)

      const moved = await verifyAgain('rev-1')
      expect(moved.status).toBe(200)
      expect(moved.json.draft).toMatchObject({ environmentId: SANDBOX_ENV_ID, workflowId: CREATED_FLOW_ID, previousRevision: 'rev-1', revision: 'rev-2', changed: true })
      expect(moved.json.process.version).toBe(version + 1)
      // Only the revision on the link changed, and the history says why.
      expect(draftLink(moved.json)).toEqual({ ...before, serviceRevision: 'rev-2' })
      expect((await getJson(`/api/processes/${process.id}/revisions/${version + 1}`)).json).toMatchObject({
        origin: 'native-link',
        changeReason: expect.stringContaining('(rev rev-1 to rev-2)'),
      })
      // Verifying publishes nothing and approves nothing.
      expect(publishCalls()).toHaveLength(0)

      // The revision that was on record before is not accepted any more, by a publish or by another check.
      expect((await publishAt('rev-1', version + 1)).json.code).toBe('VERSION_CONFLICT')
      expect((await verifyAgain('rev-1')).json.code).toBe('VERSION_CONFLICT')
      expect(publishCalls()).toHaveLength(0)

      const published = await publishAt('rev-2', version + 1)
      expect(published.status).toBe(200)
      expect(published.json.result).toMatchObject({ status: 'published', revision: 'rev-2' })
      expect(publishCalls()).toHaveLength(1)
    } finally {
      await close()
    }
  })

  it('reads the draft fresh when verifying again, so a definition that the bridge has cached cannot hide the revision that the draft moved to (#119)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, cacheReads: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir)
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(created.status).toBe(201)
      const version = created.json.process.version as number
      // Creating the draft read its definition back, so the bridge holds that definition at rev-1. The draft then moves on, and nothing clears
      // the cache before the next request: only a fresh read can see the revision it is at now.
      harness.persisted.get(CREATED_FLOW_ID)!.revision = 'rev-2'
      const verified = await postJson('/api/studio/mcp/reverify', { processId: process.id, workflowId: CREATED_FLOW_ID, environmentId: SANDBOX_ENV_ID, recordedRevision: 'rev-1' })
      expect(verified.status).toBe(200)
      expect(verified.json.draft).toMatchObject({ previousRevision: 'rev-1', revision: 'rev-2', changed: true })
      expect(verified.json.process.version).toBe(version + 1)
    } finally {
      await close()
    }
  })

  it('records no revision when the draft changed or cannot be read, when it is not a verified draft or is published, or when another revision was named (#119)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, getJson, close } = await startPublishRoutes(harness, dir)
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const version = created.json.process.version as number
      const recorded = async () => ((await getJson('/api/process-catalog')).json as unknown as { id: string; version: number; workflows: Record<string, unknown>[] }[]).find(item => item.id === process.id)!
      const request = { processId: process.id, workflowId: CREATED_FLOW_ID, environmentId: SANDBOX_ENV_ID, recordedRevision: 'rev-1' }
      const stored = harness.persisted.get(CREATED_FLOW_ID)!
      stored.revision = 'rev-2'
      const refuse = async (name: string, body: Record<string, unknown>, code: string) => {
        const reply = await postJson('/api/studio/mcp/reverify', body)
        expect(reply.json.code, name).toBe(code)
        const now = await recorded()
        expect(now.version, name).toBe(version)
        expect(now.workflows[0], name).toMatchObject({ serviceRevision: 'rev-1' })
      }

      // What Composer wrote was changed in Copilot Studio, so a new revision is not what was verified.
      harness.tamper()
      await refuse('a draft that changed', request, 'STUDIO_CALL_REFUSED')
      harness.tamper(false)
      // Nothing can be said about a draft that cannot be read.
      harness.failDefinitionReads()
      await refuse('a draft that cannot be read', request, 'STUDIO_CALL_FAILED')
      harness.failDefinitionReads(false)
      // A revision that the process record could not hold could not be confirmed later.
      stored.revision = 'r'.repeat(161)
      await refuse('a revision that is too long', request, 'STUDIO_CALL_REFUSED')
      stored.revision = 'rev-2'

      await refuse('another revision on record', { ...request, recordedRevision: 'rev-0' }, 'VERSION_CONFLICT')
      await refuse('an unknown workflow', { ...request, workflowId: '44444444-4444-4444-8444-444444444444' }, 'NOT_FOUND')
      await refuse('another environment', { ...request, environmentId: SANDBOX_ENV_B_ID }, 'NOT_FOUND')
      await refuse('an unknown process', { ...request, processId: 'no-such-process' }, 'NOT_FOUND')
      await refuse('an extra field', { ...request, publishNow: true }, 'INVALID_STUDIO_CONNECTION_REQUEST')
      await refuse('a missing revision', { processId: process.id, workflowId: CREATED_FLOW_ID, environmentId: SANDBOX_ENV_ID }, 'INVALID_STUDIO_CONNECTION_REQUEST')

      // A link that a person typed in is not a draft that Composer verified.
      const typedId = '55555555-5555-4555-8555-555555555555'
      const typed = await postJson('/api/process-catalog', {
        ...created.json.process,
        workflows: [...created.json.process.workflows, { name: 'Typed link', url: `https://copilotstudio.microsoft.com/environments/${SANDBOX_ENV_ID}/flows/${typedId}`, blueprintVersion: blueprint.version, linkedAt: new Date().toISOString(), lifecycle: 'draft', verification: 'user-linked' }],
      })
      expect(typed.status).toBe(200)
      const typedReply = await postJson('/api/studio/mcp/reverify', { ...request, workflowId: typedId })
      expect(typedReply.json.code).toBe('STUDIO_CALL_REFUSED')
      expect((await recorded()).version).toBe(typed.json.version)

      // It reads the service and nothing else: no write of any kind was sent by these requests.
      expect(harness.calls.filter(call => !['get_definition', 'get_summary', 'validate', 'create'].includes(call.action))).toEqual([])

      // A draft that is published is not verified again as a draft.
      stored.revision = 'rev-1'
      const published = await postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion: typed.json.version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      })
      expect(published.json.result).toMatchObject({ status: 'published' })
      const afterPublish = await recorded()
      stored.revision = 'rev-3'
      const publishedReply = await postJson('/api/studio/mcp/reverify', { ...request, recordedRevision: 'rev-1' })
      expect(publishedReply.json.code).toBe('STUDIO_CALL_REFUSED')
      expect(await recorded()).toEqual(afterPublish)
    } finally {
      await close()
    }
  })

  it('puts an unconfirmed publish before verifying the draft again, and records nothing while one is outstanding (#119)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, hang: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined, publishTimeoutMs: 50 })
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const version = created.json.process.version as number
      const attempt = await postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion: version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      })
      expect(attempt.json.code).toBe('STUDIO_WRITE_UNCERTAIN')

      // The service moved the draft on, which is what the attempt itself may have done. The attempt is what has to be settled.
      harness.persisted.get(CREATED_FLOW_ID)!.revision = 'rev-2'
      const reply = await postJson('/api/studio/mcp/reverify', { processId: process.id, workflowId: CREATED_FLOW_ID, environmentId: SANDBOX_ENV_ID, recordedRevision: 'rev-1' })
      expect(reply.json.code).toBe('STUDIO_WRITE_UNCERTAIN')
      const settled = await postJson('/api/studio/mcp/reverify', { processId: process.id, workflowId: CREATED_FLOW_ID, environmentId: SANDBOX_ENV_ID, recordedRevision: 'rev-0' })
      expect(settled.json.code).toBe('STUDIO_WRITE_UNCERTAIN')
    } finally {
      await close()
    }
  })

  it('does not publish when the process or the blueprint is saved while the service is being read, and does not record a published workflow that has since changed (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    let saveWhileReading: (() => Promise<void>) | undefined
    const harness = makeMcpHarness({
      publishing: {
        grants: approvedPublishGrants,
        tool: publishableManageWorkflowsTool,
        onSummaryRead: async () => {
          const act = saveWhileReading
          saveWhileReading = undefined
          await act?.()
        },
      },
    })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir)
    const publishCalls = () => harness.calls.filter(call => call.action === 'publish')
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const confirmed = {
        processId: process.id,
        processVersion: created.json.process.version as number,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      }

      // Someone saves the process while the publisher reads the workflow. The recheck right before dispatch catches it.
      saveWhileReading = async () => {
        const saved = await postJson('/api/process-catalog', { ...created.json.process, ownerRole: 'Changed owner role' })
        expect(saved.status).toBe(200)
      }
      const raced = await postJson('/api/studio/mcp/publish', confirmed)
      expect(raced.json.code).toBe('VERSION_CONFLICT')
      expect(publishCalls()).toHaveLength(0)
      expect(harness.persisted.get(CREATED_FLOW_ID)?.state).toBe('Draft')
    } finally {
      await close()
    }
  })

  it('reads the draft fresh before publishing, so a definition the bridge has cached cannot hide a change made in Copilot Studio (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, cacheReads: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir)
    const publishCalls = () => harness.calls.filter(call => call.action === 'publish')
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      expect(created.status).toBe(201)
      const confirmed = {
        processId: process.id,
        processVersion: created.json.process.version as number,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      }
      // Creating the draft read its definition back, so the bridge holds that definition. Someone then edits the draft.
      harness.tamper()
      const refused = await postJson('/api/studio/mcp/publish', confirmed)
      expect(refused.json.code).toBe('STUDIO_CALL_REFUSED')
      expect(publishCalls()).toHaveLength(0)
      expect(harness.persisted.get(CREATED_FLOW_ID)?.state).toBe('Draft')

      // Put back, the same confirmation publishes.
      harness.tamper(false)
      const published = await postJson('/api/studio/mcp/publish', confirmed)
      expect(published.json.result).toMatchObject({ status: 'published' })
      expect(publishCalls()).toHaveLength(1)
    } finally {
      await close()
    }
  })

  it('does not record a published workflow as verified when it no longer matches what the Composer created, even when the bridge has the earlier definition cached (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const holder: { harness?: ReturnType<typeof makeMcpHarness> } = {}
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, cacheReads: true, afterPublish: () => holder.harness?.tamper() } })
    holder.harness = harness
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir)
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const reply = await postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion: created.json.process.version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      })
      expect(reply.status).toBe(200)
      expect(reply.json.result.status).toBe('published-needs-review')
      expect(harness.persisted.get(CREATED_FLOW_ID)?.state).toBe('Activated')
      // The catalog still shows a draft, so nothing claims the changed workflow was verified.
      expect(reply.json.process.version).toBe(created.json.process.version)
      expect((reply.json.process.workflows as { lifecycle: string }[])[0].lifecycle).toBe('draft')
    } finally {
      await close()
    }
  })

  it('still reports a workflow as published when the catalog changed while it was being published, and does not record it (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    let saveWhileReading: (() => Promise<void>) | undefined
    const holder: { arm?: () => void } = {}
    const harness = makeMcpHarness({
      publishing: {
        grants: approvedPublishGrants,
        tool: publishableManageWorkflowsTool,
        afterPublish: () => holder.arm?.(),
        onSummaryRead: async () => {
          const act = saveWhileReading
          saveWhileReading = undefined
          await act?.()
        },
      },
    })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined })
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      // Once the call has gone out, another tab removes the link from the process.
      holder.arm = () => {
        saveWhileReading = async () => {
          const saved = await postJson('/api/process-catalog', { ...created.json.process, workflows: [] })
          expect(saved.status).toBe(200)
        }
      }
      const reply = await postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion: created.json.process.version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      })
      // The outcome is not replaced by an error about the catalog.
      expect(reply.status).toBe(200)
      expect(reply.json.result).toMatchObject({ status: 'published-needs-review', state: 'Activated' })
      expect(reply.json.result.note).toContain('could not record')
      expect(reply.json.process.workflows).toEqual([])
      expect(harness.persisted.get(CREATED_FLOW_ID)?.state).toBe('Activated')
    } finally {
      await close()
    }
  })

  it('lets a person repair the catalog with a check when the publish went through but the final comparison could not be made (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const holder: { harness?: ReturnType<typeof makeMcpHarness> } = {}
    const harness = makeMcpHarness({
      publishing: {
        grants: approvedPublishGrants,
        tool: publishableManageWorkflowsTool,
        // The service moves the workflow to a new revision as it publishes, and then cannot be read for a moment.
        afterPublish: () => {
          holder.harness!.persisted.get(CREATED_FLOW_ID)!.revision = 'rev-2'
          holder.harness!.failDefinitionReads()
        },
      },
    })
    holder.harness = harness
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, getJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined })
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const confirmed = {
        processId: process.id,
        processVersion: created.json.process.version as number,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      }
      const published = await postJson('/api/studio/mcp/publish', confirmed)
      expect(published.json.result.status).toBe('published-needs-review')
      // The publish was confirmed, so there is no unconfirmed attempt to list, and the catalog still shows the draft.
      expect((await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_ID}`)).json.attempts).toEqual([])
      expect((published.json.process.workflows as { lifecycle: string }[])[0].lifecycle).toBe('draft')

      // Once the service can be read again, trying to publish is a conflict, because the workflow is at another revision.
      harness.failDefinitionReads(false)
      expect((await postJson('/api/studio/mcp/publish', confirmed)).json.code).toBe('VERSION_CONFLICT')

      // Checking a tracked draft needs no record. It reads, sees the published workflow, and records it at the revision it is at.
      const repaired = await postJson('/api/studio/mcp/publish/reconcile', { processId: process.id, workflowId: CREATED_FLOW_ID, confirmEnvironmentId: SANDBOX_ENV_ID })
      expect(repaired.json.result).toMatchObject({ published: true, aligned: true, recorded: true, released: false, blocked: false })
      expect((repaired.json.process.workflows as { lifecycle: string; serviceRevision?: string }[])[0]).toMatchObject({ lifecycle: 'published', serviceRevision: 'rev-2' })
    } finally {
      await close()
    }
  })

  it('lists the unconfirmed publishes on record, and puts one before another attempt even when the workflow has moved on since (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, hang: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, getJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined, publishTimeoutMs: 50 })
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const confirmed = {
        processId: process.id,
        processVersion: created.json.process.version as number,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      }
      const unlistedBefore = await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_ID}`)
      expect(unlistedBefore.json.attempts).toEqual([])

      expect((await postJson('/api/studio/mcp/publish', confirmed)).json.code).toBe('STUDIO_WRITE_UNCERTAIN')
      const listed = await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_ID}`)
      expect(listed.status).toBe(200)
      expect(listed.json.attempts).toEqual([expect.objectContaining({ environmentId: SANDBOX_ENV_ID, workflowId: CREATED_FLOW_ID, processIds: [process.id], name: plan.name })])
      expect((await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_B_ID}`)).json.attempts).toEqual([])
      expect((await getJson('/api/studio/mcp/publish/unresolved')).json.code).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
      expect((await getJson('/api/studio/mcp/publish/unresolved?environmentId=not-an-id')).json.code).toBe('INVALID_STUDIO_CONNECTION_REQUEST')

      // The service finishes the publish later, at another revision, and the person tries again. That attempt is what the
      // answer is about, not a conflict that the attempt itself caused.
      const stored = harness.persisted.get(CREATED_FLOW_ID)!
      stored.state = 'Activated'
      stored.revision = 'rev-2'
      const again = await postJson('/api/studio/mcp/publish', confirmed)
      expect(again.json.code).toBe('STUDIO_WRITE_UNCERTAIN')
      expect(harness.calls.filter(call => call.action === 'publish')).toHaveLength(1)

      // Checking settles it, records the workflow as published at the revision it is at, and the list empties.
      const checked = await postJson('/api/studio/mcp/publish/reconcile', { processId: process.id, workflowId: CREATED_FLOW_ID, confirmEnvironmentId: SANDBOX_ENV_ID })
      expect(checked.json.result).toMatchObject({ published: true, released: true, blocked: false, aligned: true, recorded: true })
      expect((checked.json.process.workflows as { lifecycle: string; serviceRevision?: string }[])[0]).toMatchObject({ lifecycle: 'published', serviceRevision: 'rev-2' })
      expect((await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_ID}`)).json.attempts).toEqual([])
    } finally {
      await close()
    }
  })

  it('lists every process that links an unconfirmed workflow, the one that created it first, so a reference elsewhere does not take it away (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, hang: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, getJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined, publishTimeoutMs: 50 })
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      await postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion: created.json.process.version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      })
      // Another process refers to the workflow with a link a person typed in. It is listed too, and does not take the attempt
      // away from the process that created and verified the workflow.
      const otherSeed = getSeedBlueprints()[1]
      const otherProcess = initialProcessCatalog([otherSeed])[0]
      const referenced = await postJson('/api/process-catalog', {
        ...otherProcess,
        workflows: [{
          name: 'A reference',
          url: `https://copilotstudio.microsoft.com/environments/${SANDBOX_ENV_ID}/flows/${CREATED_FLOW_ID}`,
          blueprintVersion: otherSeed.version,
          linkedAt: new Date().toISOString(),
          lifecycle: 'draft',
          verification: 'user-linked',
        }],
      })
      expect(referenced.status).toBe(200)
      const shared = await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_ID}`)
      expect(shared.json.attempts).toEqual([expect.objectContaining({ workflowId: CREATED_FLOW_ID, processIds: [process.id, otherProcess.id], name: plan.name })])
      expect((await postJson('/api/process-catalog', { ...created.json.process, workflows: [] })).status).toBe(200)
      const listed = await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_ID}`)
      expect(listed.json.attempts).toEqual([expect.objectContaining({ workflowId: CREATED_FLOW_ID, processIds: [otherProcess.id], name: 'A reference' })])
    } finally {
      await close()
    }
  })

  it('lists an unconfirmed publish of a workflow that no process links any more, without a process or a name (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, hang: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, getJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined, publishTimeoutMs: 50 })
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      await postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion: created.json.process.version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      })
      expect((await postJson('/api/process-catalog', { ...created.json.process, workflows: [] })).status).toBe(200)
      const listed = await getJson(`/api/studio/mcp/publish/unresolved?environmentId=${SANDBOX_ENV_ID}`)
      expect(listed.json.attempts).toEqual([expect.objectContaining({ workflowId: CREATED_FLOW_ID, processIds: [], name: null })])
    } finally {
      await close()
    }
  })

  it('settles an unconfirmed publish by reading only after its link was removed (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, hang: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined, publishTimeoutMs: 50 })
    const publishCalls = () => harness.calls.filter(call => call.action === 'publish')
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const unconfirmed = await postJson('/api/studio/mcp/publish', {
        processId: process.id,
        processVersion: created.json.process.version,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      })
      expect(unconfirmed.json.code).toBe('STUDIO_WRITE_UNCERTAIN')
      // The attempt is recorded for its workflow. It does not close the session to other writes.
      expect(harness.connection.uncertainWrite).toBeUndefined()

      // Another tab removes the link while the attempt is still unconfirmed.
      const unlinked = await postJson('/api/process-catalog', { ...created.json.process, workflows: [] })
      expect(unlinked.status).toBe(200)

      // Reading still works, because the attempt is unresolved. It answers what the service reports and records nothing.
      const reconcileRequest = { processId: process.id, workflowId: CREATED_FLOW_ID, confirmEnvironmentId: SANDBOX_ENV_ID }
      const stillDraft = await postJson('/api/studio/mcp/publish/reconcile', reconcileRequest)
      expect(stillDraft.status).toBe(200)
      expect(stillDraft.json.result).toMatchObject({ published: false, blocked: true, missing: false, recorded: false, aligned: null })

      harness.persisted.get(CREATED_FLOW_ID)!.state = 'Activated'
      const settled = await postJson('/api/studio/mcp/publish/reconcile', reconcileRequest)
      expect(settled.json.result).toMatchObject({ published: true, released: true, blocked: false, recorded: false, aligned: null, state: 'Activated' })
      expect(settled.json.process.workflows).toEqual([])
      expect(publishCalls()).toHaveLength(1)

      // With nothing unresolved and no link, there is nothing to settle.
      const nothing = await postJson('/api/studio/mcp/publish/reconcile', reconcileRequest)
      expect(nothing.json.code).toBe('NOT_FOUND')
    } finally {
      await close()
    }
  })

  it('settles a publish that Copilot Studio never confirmed by reading only, and records it once it matches (#106)', async () => {
    const dir = makeTempDir()
    const { process, blueprint, plan } = samplePlan()
    const harness = makeMcpHarness({ publishing: { grants: approvedPublishGrants, tool: publishableManageWorkflowsTool, acceptOnly: true } })
    await harness.connection.selectEnvironment(SANDBOX_ENV_ID)
    const { postJson, close } = await startPublishRoutes(harness, dir, { wait: async () => undefined })
    const publishCalls = () => harness.calls.filter(call => call.action === 'publish')
    try {
      const created = await postJson('/api/studio/mcp/create', {
        processId: process.id,
        processVersion: process.version,
        blueprintVersion: blueprint.version,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })
      const confirmed = {
        processId: process.id,
        processVersion: created.json.process.version as number,
        blueprintVersion: blueprint.version,
        workflowId: CREATED_FLOW_ID,
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmWorkflowName: plan.name,
        confirmScope: 'review-only',
        confirmRevision: 'rev-1',
      }
      const unconfirmed = await postJson('/api/studio/mcp/publish', confirmed)
      expect(unconfirmed.json.code).toBe('STUDIO_WRITE_UNCERTAIN')
      expect(publishCalls()).toHaveLength(1)

      // Another publish is blocked, and reading the state publishes nothing.
      const blocked = await postJson('/api/studio/mcp/publish', confirmed)
      expect(blocked.json.code).toBe('STUDIO_WRITE_UNCERTAIN')
      const reconcileRequest = { processId: process.id, workflowId: CREATED_FLOW_ID, confirmEnvironmentId: SANDBOX_ENV_ID }
      const stillDraft = await postJson('/api/studio/mcp/publish/reconcile', reconcileRequest)
      expect(stillDraft.json.result).toMatchObject({ published: false, released: false, blocked: true, state: 'Draft' })
      expect(publishCalls()).toHaveLength(1)

      // The service finishes at a later revision. Reading settles it and records it, because it still matches the plan.
      harness.persisted.get(CREATED_FLOW_ID)!.state = 'Activated'
      const settled = await postJson('/api/studio/mcp/publish/reconcile', reconcileRequest)
      expect(settled.json.result).toMatchObject({ published: true, released: true, blocked: false, aligned: true, recorded: true, state: 'Activated' })
      expect((settled.json.process.workflows as { lifecycle: string }[])[0].lifecycle).toBe('published')
      expect(publishCalls()).toHaveLength(1)
      expect(harness.connection.uncertainWrite).toBeUndefined()

      // A link that a person typed in is not tracked here.
      const refused = await postJson('/api/studio/mcp/publish/reconcile', { ...reconcileRequest, workflowId: '44444444-4444-4444-8444-444444444444' })
      expect(refused.json.code).toBe('NOT_FOUND')
    } finally {
      await close()
    }
  })

  it('enforces wrapped pre-create exhausted capacity (payGo: false) and ignores failed skills envelopes (#84)', async () => {
    const blueprint = getSeedBlueprints()[0]!
    const process = initialProcessCatalog([blueprint])[0]!
    const plan = buildStudioDraftPlan(process, blueprint)
    const calls: string[] = []
    const consumptionTool: ToolDescriptor = {
      name: 'get_consumption',
      description: 'Read consumption.',
      inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['environment_capacity'] }, parameters: { type: 'object' } }, required: ['action'] },
    }
    const skillsTool: ToolDescriptor = {
      name: 'get_copilot_studio_skills',
      description: 'Read skills.',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, path: { type: 'string' } } },
    }
    const tools = [discoverResourcesTool, manageWorkflowsTool, consumptionTool, skillsTool]
    const bridge = new FakeBridge({
      signedIn: true,
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'Contoso Sandbox', type: 'Sandbox', location: 'unitedstates' }],
      onlineTools: tools,
      handlers: {
        discover_resources: () => ({ json: { status: 'succeeded', data: { connections: [{ ...VERIFIED_AGENT_NODE_BINDING, status: 'Connected' }] } } }),
        get_copilot_studio_skills: () => ({ json: { status: 'failed', data: { models: [] }, error: { code: 'TRANSIENT', message: 'Temporary failure' } } }),
        get_consumption: () => ({ json: { status: 'succeeded', data: { status: 'exhausted', available: 0, payGo: false } } }),
        manage_workflows: args => {
          calls.push(String(args.action))
          if (args.action === 'validate') return { json: { status: 'succeeded', data: { valid: true, findings: [] } } }
          return { json: { status: 'succeeded', data: { workflowId: CREATED_FLOW_ID, revision: 'rev-1' } } }
        },
      },
    })
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(connection, async () => approvedBaseline(tools))
      // Failed skills envelope with data:{models:[]} must NOT become an authoritative empty model list.
      const validated = await author.validateDraft(plan)
      expect(validated.valid).toBe(true)
      // Wrapped exhausted capacity with payGo:false MUST block createDraft before issuing remote create.
      await expect(author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
      })).rejects.toMatchObject({ code: 'STUDIO_CAPACITY_EXHAUSTED' })
      expect(calls).not.toContain('create')
    } finally {
      await connection.close()
      await bridge.close()
    }
  })

  it('uses embedded shared_agentnode binding on live 1.0.2 envelopes, emits live series, and verifies readback when MCP omits connections (#85)', async () => {
    const blueprint = getSeedBlueprints()[0]!
    const process = initialProcessCatalog([blueprint])[0]!
    const plan = buildStudioDraftPlan(process, blueprint)
    const skillsTool: ToolDescriptor = {
      name: 'get_copilot_studio_skills',
      description: 'Read skills.',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, path: { type: 'string' } } },
    }
    const manageWorkflows102: ToolDescriptor = {
      ...manageWorkflowsTool,
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string' },
          parameters: { type: 'object' },
          responseMode: { type: 'string', enum: ['auto', 'inline', 'resource'] },
        },
        required: ['action'],
      },
    }
    const tools = [discoverResourcesTool, manageWorkflows102, skillsTool]
    let savedDef: unknown
    let savedDisplayName = ''
    const seenResponseModes: (string | undefined)[] = []
    const bridge = new FakeBridge({
      signedIn: true,
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'Example-Sandbox', type: 'Sandbox', location: 'canadacentral' }],
      onlineTools: tools,
      handlers: {
        discover_resources: () => ({ json: { status: 'succeeded', data: { environmentId: SANDBOX_ENV_ID, connections: [] } } }),
        get_copilot_studio_skills: () => ({
          json: {
            uri: 'copilotflow://skills/agent-authoring/models.json',
            name: 'agent-authoring/models.json',
            contentType: 'application/json',
            text: JSON.stringify({
              options: [
                { series: 'Auto', displayName: 'Auto', provider: '', publicStatus: 'Production' },
                { series: 'gpt-6-1-sol', displayName: 'GPT 6.1 Sol', provider: 'OpenAI', publicStatus: 'Production' },
                { series: 'gpt-6-luna', displayName: 'GPT 6 Luna', provider: 'OpenAI', publicStatus: 'Production' },
                { series: 'gpt-6-astra', displayName: 'GPT 6 Astra', provider: 'OpenAI', publicStatus: 'Production' },
                { series: 'Sonnet5', displayName: 'Claude Sonnet 5', provider: 'Anthropic', publicStatus: 'Production' },
                { series: 'Sonnet46', displayName: 'Claude Sonnet 4.6', provider: 'Anthropic', publicStatus: 'Production' },
                { series: 'claude-opus-5', displayName: 'Claude Opus 5', provider: 'Anthropic', publicStatus: 'Production' },
                { series: 'Opus48', displayName: 'Claude Opus 4.8', provider: 'Anthropic', publicStatus: 'Production' },
              ],
              defaultModelSeries: 'Auto',
              anthropicAllowed: true,
            }),
          },
        }),
        manage_workflows: args => {
          const params = (args.parameters ?? {}) as Record<string, unknown>
          if (args.action === 'validate') {
            expect(params.connections).toEqual({
              shared_agentnode: {
                api: { name: 'shared_agentnode' },
                connection: { connectionReferenceLogicalName: 'shared_agentnode' },
                runtimeSource: 'embedded',
              },
            })
            return { json: { status: 'succeeded', data: { valid: true, validationScope: 'definition', runtimeValidated: false, persisted: false, findings: [] } } }
          }
          if (args.action === 'create') {
            savedDisplayName = String(params.displayName ?? '')
            savedDef = structuredClone(params.definition)
            return { json: { status: 'succeeded', data: { workflowId: CREATED_FLOW_ID, revision: 'W/"1"', displayName: savedDisplayName } } }
          }
          if (args.action === 'get_definition') {
            seenResponseModes.push(typeof args.responseMode === 'string' ? args.responseMode : undefined)
            // Simulate Copilot Studio MCP omitting embedded shared_agentnode from saved `connections` and adding platform trigger hints.
            const returnedDef = structuredClone(savedDef) as { triggers: { manual: { inputs: { schema: { properties: { caseDetails: Record<string, unknown> } } } } } }
            returnedDef.triggers.manual.inputs.schema.properties.caseDetails['x-ms-content-hint'] = 'TEXT'
            return { json: { status: 'succeeded', data: { workflowId: CREATED_FLOW_ID, revision: 'W/"1"', displayName: savedDisplayName, connections: {}, definition: returnedDef } } }
          }
          return { isError: true, text: 'unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(connection, async () => approvedBaseline(tools))
      let retainedBinding: Parameters<typeof author.readBackAndVerify>[2]['connectionBinding'] | undefined
      let retainedSeriesMap: Readonly<Record<string, string>> | undefined
      const created = await author.createDraft(plan, {
        confirmEnvironmentId: SANDBOX_ENV_ID,
        confirmDisplayName: plan.name,
        beforeCreate: (binding, seriesMap) => {
          retainedBinding = binding
          retainedSeriesMap = seriesMap
        },
      })
      expect(created.verification).toBe('service-verified')
      expect(created.workflowId).toBe(CREATED_FLOW_ID)
      expect(retainedBinding?.embedded).toBe(true)
      expect(retainedSeriesMap).toBeDefined()
      // Resumed readback with retained binding + modelSeriesMap MUST produce the exact same ownedFieldsHash.
      const resumed = await author.readBackAndVerify(plan, CREATED_FLOW_ID, {
        expectedEnvironmentId: SANDBOX_ENV_ID,
        connectionBinding: retainedBinding!,
        modelSeriesMap: retainedSeriesMap,
      })
      expect(resumed.verification.matches).toBe(true)
      expect(resumed.verification.ownedFieldsHash).toBe(created.ownedFieldsHash)
      expect(seenResponseModes).toEqual(['inline', 'inline'])
    } finally {
      await connection.close()
      await bridge.close()
    }
  })

  it('refuses embedded fallback when list_connections explicitly reports a broken or disconnected shared_agentnode entry (#85)', async () => {
    const blueprint = getSeedBlueprints()[0]!
    const process = initialProcessCatalog([blueprint])[0]!
    const plan = buildStudioDraftPlan(process, blueprint)
    const tools = [discoverResourcesTool, manageWorkflowsTool]
    const bridge = new FakeBridge({
      signedIn: true,
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'Example-Sandbox', type: 'Sandbox', location: 'canadacentral' }],
      onlineTools: tools,
      handlers: {
        discover_resources: () => ({
          json: {
            status: 'succeeded',
            data: {
              environmentId: SANDBOX_ENV_ID,
              connections: [{ connectorId: 'shared_agentnode', connectionId: 'conn-broken', status: 'Error', connectionReferenceLogicalName: 'pbc_agentnode_broken' }],
            },
          },
        }),
      },
    })
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const author = new StudioMcpWorkflowAuthor(connection, async () => approvedBaseline(tools))
      await expect(author.validateDraft(plan)).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED', detail: /Agent Node connector/ })
    } finally {
      await connection.close()
      await bridge.close()
    }
  })
})
