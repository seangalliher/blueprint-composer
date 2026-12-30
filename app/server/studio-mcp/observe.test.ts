import { describe, expect, it, vi } from 'vitest'
import { validateBlueprint } from '../../src/domain/blueprint.js'
import { initialProcessCatalog } from '../../src/domain/process-catalog.js'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { buildStudioDraftPlan } from '../../src/domain/studio-draft.js'
import { studioWorkflowImportResultSchema } from '../../src/ui/studio-mcp-client.js'
import { StudioConnection } from './connection.js'
import { contractFingerprint, snapshotTool, type ContractSnapshot } from './contract.js'
import { FakeBridge } from './fake-bridge.js'
import { parseEnvironmentModelList, StudioMcpObserver, validateUtcDateRange } from './observe.js'
import { approvedPublishGrants, authoringGrants, StudioPolicy, type ToolDescriptor } from './policy.js'
import { StudioMcpSession } from './session.js'
import { compileStudioWorkflowDefinition, type AgentNodeConnectionBinding } from './workflow-compiler.js'

const SANDBOX_ENV_ID = '11111111-1111-4111-8111-111111111111'
const FLOW_A_ID = '22222222-2222-4222-8222-222222222222'
const FLOW_B_ID = '33333333-3333-4333-8333-333333333333'

const BINDING: AgentNodeConnectionBinding = {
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

const getConsumptionTool: ToolDescriptor = {
  name: 'get_consumption',
  description: 'Read Copilot Credit capacity and usage reports.',
  inputSchema: { type: 'object', properties: { action: { type: 'string' }, parameters: { type: 'object' } }, required: ['action'] },
}

function baseline(tools: readonly ToolDescriptor[] = [manageWorkflowsTool, getConsumptionTool]): ContractSnapshot {
  return {
    schemaVersion: 1,
    capturedAt: '2026-12-12T00:00:00.000Z',
    bridge: { version: '1.0.2', protocol: '2025-11-25' },
    ring: 'prod',
    environment: { type: 'Sandbox' },
    localTools: [],
    onlineTools: tools.map(snapshotTool),
    calls: [],
    fingerprint: contractFingerprint(tools),
  }
}

describe('Copilot Studio MCP read-only observation (#44, #45, #78)', () => {
  it('checks collection creation contracts via discovery only and separates changed and missing support', async () => {
    const tool = (name: string, action: string): ToolDescriptor => ({
      name, inputSchema: { type: 'object', properties: { action: { type: 'string', enum: [action] } } },
    })
    const onlineTools = [tool('discover_resources', 'describe_actions'), tool('manage_agents', 'create'), tool('manage_workflows', 'create'), tool('manage_apps', 'create')]
    const payload = (changed: boolean) => ({ actions: [{ action: 'create', inputSchema: {
      properties: { definition: { type: 'object', description: changed ? 'changed' : 'reviewed' } }, required: ['definition'],
    } }] })
    const contract = baseline(onlineTools)
    contract.calls = ['manage_agents', 'manage_workflows'].map(tool => ({
      tool: 'discover_resources', outcome: 'ok', arguments: { action: 'describe_actions', parameters: { tool, actions: ['create'] } },
      text: JSON.stringify({ status: 'succeeded', data: payload(false) }),
    }))
    const calls: unknown[] = []
    const bridge = new FakeBridge({
      signedIn: true, account: { username: 'observer@example.test' }, onlineTools,
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'Finance', type: 'Sandbox' }],
      handlers: {
        copilot_studio_clear_read_cache: () => ({ json: { cleared: true } }),
        discover_resources: args => {
          calls.push(args)
          return { json: payload((args.parameters as {tool: string}).tool === 'manage_agents') }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedPublishGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const observer = new StudioMcpObserver(connection, async () => contract)
      const target = {environmentId:SANDBOX_ENV_ID,signInKey:(await connection.status()).signInKey!}
      for (const changed of [{...target,environmentId:'other'}, {...target,signInKey:'other'}]) {
        await expect(observer.collectionSupport(undefined,changed)).rejects.toMatchObject({code:'STUDIO_CALL_REFUSED'})
      }
      expect(calls).toHaveLength(0)
      expect(await observer.collectionSupport(undefined,target)).toMatchObject({
        workflow: 'matched', agent: 'unverified', process: 'absent', environment: 'Finance',
        inputs: {app:{action:'create',required:1,definition:true,reference:false}},
      })
      expect(calls).toEqual(['manage_workflows', 'manage_agents', 'manage_apps'].map(tool => ({
        action: 'describe_actions', parameters: { tool, actions: ['create'] },
      })))
      contract.onlineTools.push({...contract.onlineTools[1]})
      await expect(observer.collectionSupport()).rejects.toMatchObject({code:'STUDIO_CONTRACT_CHANGED'})
      expect(calls).toHaveLength(3)
      contract.onlineTools.pop()
      contract.calls = []
      expect(await observer.collectionSupport()).toMatchObject({ workflow: 'unverified', agent: 'unverified' })
      contract.onlineTools.pop()
      await expect(observer.collectionSupport()).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED' })
      expect(calls).toHaveLength(4)
    } finally {
      await connection.close()
    }
  })

  it('validates UTC date ranges up to 366 days and scopes observation grants strictly to used read-only actions', () => {
    expect(() => validateUtcDateRange('2026-01-01', '2026-12-31')).not.toThrow()
    expect(() => validateUtcDateRange('2025-01-01', '2026-01-02')).toThrow()
    expect(() => validateUtcDateRange('2026-05-10', '2026-05-01')).toThrow()
    expect(() => validateUtcDateRange('2026-02-30', '2026-03-01')).toThrow()

    const policy = new StudioPolicy(authoringGrants)
    expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: 'list_runs' }).allowed).toBe(true)
    expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: 'get_run' }).allowed).toBe(true)
    expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: 'list_run_actions' }).allowed).toBe(true)
    expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: 'get_run_action_content' }).allowed).toBe(false)
    expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: 'test' }).allowed).toBe(false)
    expect(policy.decide('manage_workflows', manageWorkflowsTool, { action: 'publish' }).allowed).toBe(false)
    expect(policy.decide('get_consumption', getConsumptionTool, { action: 'environment_capacity' }).allowed).toBe(true)
    expect(policy.decide('get_consumption', getConsumptionTool, { action: 'workflow_consumption' }).allowed).toBe(true)
    expect(policy.decide('get_consumption', getConsumptionTool, { action: 'arbitrary_action' }).allowed).toBe(false)
  })

  it('lists inventory separating registered vs unregistered workflows and detects drift vs missing workflows (#44)', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const plan = buildStudioDraftPlan(process, blueprint)
    const compiled = compileStudioWorkflowDefinition(plan, BINDING)
    let tampered = false
    let summaryId = FLOW_A_ID
    let inventoryCalls = 0

    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'observer@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool, getConsumptionTool],
      handlers: {
        manage_workflows: (args) => {
          const action = String(args.action)
          const params = (args.parameters ?? {}) as Record<string, unknown>
          if (action === 'list') {
            inventoryCalls++
            return {
              json: {
                workflows: [
                  { workflowId: FLOW_A_ID, displayName: plan.name, lifecycle: 'unpublished', revision: 'rev-1' },
                  { workflowId: FLOW_B_ID, displayName: 'Unregistered Flow', lifecycle: 'published', revision: 'rev-4' },
                ],
                truncated: true,
              },
            }
          }
          if (action === 'get_summary') return { json: { summary: { state: 'Activated', workflowId: summaryId } } }
          if (action === 'get_definition') {
            if (params.workflowId === FLOW_B_ID) return { isError: true, json: { code: 'workflow_not_found' }, text: 'Workflow not found' }
            if (params.workflowId === '88888888-8888-4888-8888-888888888888') return { isError: true, json: { code: 'environment_not_found' }, text: 'Selected environment not found' }
            if (params.workflowId === '99999999-9999-4999-8999-999999999999') return { isError: true, text: 'Missing permission to read workflow definition' }
            const def = structuredClone(compiled.definition)
            if (tampered) {
              const firstKey = Object.keys(def.actions)[0]
              const action = def.actions[firstKey]
              if (action.type === 'OpenApiConnection') {
                (action.inputs.parameters as Record<string, unknown>)['body/message'] = 'Edited in Studio'
              }
            }
            return { json: { environmentId: SANDBOX_ENV_ID, workflowId: FLOW_A_ID, revision: 'rev-2', displayName: compiled.displayName, connectionReferences: compiled.connectionReferences, definition: def } }
          }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedPublishGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const observer = new StudioMcpObserver(connection, async () => baseline())

      const inventory = await observer.listInventory(new Set([`${SANDBOX_ENV_ID}/${FLOW_A_ID}`, `99999999-9999-4999-8999-999999999999/${FLOW_B_ID}`]))
      expect(inventory.workflows).toHaveLength(2)
      expect(inventory.unregisteredCount).toBe(1)
      expect(inventory.skippedEntries).toBe(0)
      expect(inventory.truncated).toBe(true)
      expect(inventory.workflows.find(w => w.workflowId === FLOW_A_ID)?.registered).toBe(true)
      expect(inventory.workflows.find(w => w.workflowId === FLOW_A_ID)?.lifecycle).toBe('draft')
      expect(inventory.workflows.find(w => w.workflowId === FLOW_B_ID)?.registered).toBe(false)

      // A read is for the environment that is selected, and is refused, not taken for another's, when the page asked about another one.
      await expect(observer.listInventory(new Set(), { expectedEnvironmentId: '33333333-3333-4333-8333-333333333333' })).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
      expect((await observer.listInventory(new Set(), { expectedEnvironmentId: SANDBOX_ENV_ID.toUpperCase() })).workflows).toHaveLength(2)

      const aligned = await observer.checkWorkflowDrift(FLOW_A_ID, plan, BINDING)
      expect(aligned.status).toBe('aligned')

      const reviewAccount = (await connection.status()).signInKey
      expect(reviewAccount).toBeTruthy()
      const scoped = { expectedEnvironmentId: SANDBOX_ENV_ID, expectedSignIn: reviewAccount }
      await expect(observer.inspectCurrentState(FLOW_A_ID,SANDBOX_ENV_ID,reviewAccount!)).resolves.toMatchObject({start:{kind:'manual'}})
      await expect(observer.inspectCurrentState(FLOW_A_ID,SANDBOX_ENV_ID,'stale')).rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
      await expect(observer.inspectCurrentState(FLOW_B_ID,SANDBOX_ENV_ID,reviewAccount!)).rejects.toMatchObject({code:'STUDIO_CALL_FAILED'})
      await expect(observer.inspectStart(FLOW_A_ID,SANDBOX_ENV_ID,reviewAccount!)).resolves.toMatchObject({kind:'manual'})
      await expect(observer.inspectStart(FLOW_A_ID,SANDBOX_ENV_ID,'stale')).rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
      await expect(observer.inspectStart(FLOW_B_ID,SANDBOX_ENV_ID,reviewAccount!)).rejects.toMatchObject({code:'STUDIO_CALL_FAILED'})
      const initialCalls = inventoryCalls
      await expect(observer.listInventory(new Set(), {...scoped,expectedSignIn:'other'}))
        .rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
      expect(inventoryCalls).toBe(initialCalls)
      expect((await observer.listInventory(new Set(), scoped)).workflows).toHaveLength(2)
      const lastGood = inventoryCalls
      const status = connection.status.bind(connection)
      const change = vi.spyOn(connection,'status').mockImplementation(async signal => {
        const original = await status(signal)
        return inventoryCalls > lastGood ? {...original, signInKey:'changed'} : original
      })
      try {
        await expect(observer.listInventory(new Set(), scoped))
          .rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
        expect(inventoryCalls).toBe(lastGood + 1)
      } finally {
        change.mockRestore()
      }
      const options = { reviewAccount, expectedEnvironmentId: SANDBOX_ENV_ID, fresh: true, requireIdentity: true }
      const read = (account = reviewAccount) => observer.checkWorkflowDrift(FLOW_A_ID, plan, BINDING, { ...options, reviewAccount: account })
      await expect(read('other')).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      await expect(read()).resolves.toMatchObject({ lifecycle: 'published', revision: 'rev-2', status: 'aligned' })
      summaryId = FLOW_B_ID
      await expect(read()).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      summaryId = FLOW_A_ID
      tampered = true
      const drifted = await observer.checkWorkflowDrift(FLOW_A_ID, plan, BINDING)
      expect(drifted.status).toBe('drifted')
      expect(drifted.driftReasons.length).toBeGreaterThan(0)

      const missing = await observer.checkWorkflowDrift(FLOW_B_ID, plan, BINDING)
      expect(missing.status).toBe('missing')

      // Permission and non-workflow not-found errors must propagate as errors, not status='missing'.
      await expect(observer.checkWorkflowDrift('88888888-8888-4888-8888-888888888888', plan, BINDING))
        .rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED' })
      await expect(observer.checkWorkflowDrift('99999999-9999-4999-8999-999999999999', plan, BINDING))
        .rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED' })
    } finally {
      await connection.close()
    }
  })

  it('reports Copilot Credit capacity (known, exhausted, unknown) and workflow usage without turning missing figures into zero (#45)', async () => {
    let capacityPayload: Record<string, unknown> | undefined = { available: 12000, entitled: 25000, used: 13000, payAsYouGo: false, unit: 'Copilot Credits' }
    let usagePayload: Record<string, unknown> | undefined = { creditsUsed: 420.5, unit: 'Copilot Credits', reportingCutoff: '2026-12-11T00:00:00Z' }

    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'observer@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool, getConsumptionTool],
      handlers: {
        get_consumption: (args) => {
          if (args.action === 'environment_capacity') {
            return capacityPayload ? { json: capacityPayload } : { isError: true, text: 'Unavailable' }
          }
          if (args.action === 'workflow_consumption') {
            return usagePayload ? { json: usagePayload } : { json: {} }
          }
          return { isError: true, text: 'Unexpected' }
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
      const observer = new StudioMcpObserver(connection, async () => baseline())

      const known = await observer.readEnvironmentCapacity()
      expect(known.status).toBe('known')
      expect(known.available).toBe(12000)

      capacityPayload = { available: 0, entitled: 25000, used: 25000, payAsYouGo: false }
      expect((await observer.readEnvironmentCapacity()).status).toBe('exhausted')

      capacityPayload = undefined
      const unknown = await observer.readEnvironmentCapacity()
      expect(unknown.status).toBe('unknown')
      expect(unknown.available).toBeNull()

      const usage = await observer.readWorkflowConsumption(FLOW_A_ID, '2026-12-01', '2026-12-12')
      expect(usage.status).toBe('known')
      expect(usage.creditsUsed).toBe(420.5)
      expect(usage.reportingCutoff).toBe('2026-12-11T00:00:00Z')

      usagePayload = { creditsUsed: -5 }
      const negativeUsage = await observer.readWorkflowConsumption(FLOW_A_ID, '2026-12-01', '2026-12-12')
      expect(negativeUsage.status).toBe('unavailable')
      expect(negativeUsage.creditsUsed).toBeNull()

      usagePayload = undefined
      const missingUsage = await observer.readWorkflowConsumption(FLOW_A_ID, '2026-12-01', '2026-12-12')
      expect(missingUsage.status).toBe('unavailable')
      expect(missingUsage.creditsUsed).toBeNull()
    } finally {
      await connection.close()
    }
  })

  it('observes bounded workflow runs with counts and durations without returning raw payload contents (#78)', async () => {
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'observer@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool, getConsumptionTool],
      handlers: {
        copilot_studio_clear_read_cache: () => ({ json: { cleared: true } }),
        manage_workflows: (args) => {
          if (args.action === 'list_runs') {
            return {
              json: {
                runs: [
                  { runId: 'run-1', status: 'Succeeded', startedAt: '2026-12-12T10:00:00Z', completedAt: '2026-12-12T10:00:12.5Z', secretPayload: 'NEVER_EXPOSE' },
                  { runId: 'run-2', status: 'Failed', startedAt: '2026-12-12T10:05:00Z', completedAt: '2026-12-12T10:05:04Z' },
                  { runId: 'run-3', status: 'Cancelled', startedAt: '2026-12-12T10:10:00Z' },
                ],
                hasMore: false,
              },
            }
          }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: [...authoringGrants,{tool:'copilot_studio_clear_read_cache',sideEffect:'session'}], negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const observer = new StudioMcpObserver(connection, async () => baseline())
      const report = await observer.listWorkflowRuns(FLOW_A_ID, 10, { allowedWorkflowKeys: new Set([`${SANDBOX_ENV_ID}/${FLOW_A_ID}`]) })
      expect(report.counts).toEqual({ total: 3, succeeded: 1, failed: 1, cancelled: 1, running: 0, unknown: 0 })
      expect(report.skippedEntries).toBe(0)
      expect(report.runs[0].durationSeconds).toBe(12.5)
      expect(JSON.stringify(report)).not.toContain('NEVER_EXPOSE')

      const expectedSignIn=(await connection.status()).signInKey
      await expect(observer.listWorkflowRuns(FLOW_A_ID,10,{expectedSignIn,expectedEnvironmentId:SANDBOX_ENV_ID})).resolves.toMatchObject({counts:{total:3}})
      await expect(observer.listWorkflowRuns(FLOW_A_ID,10,{expectedSignIn:'different'})).rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
      // Unregistered workflow must be refused before issuing list_runs.
      await expect(observer.listWorkflowRuns(FLOW_B_ID, 10, { allowedWorkflowKeys: new Set([`${SANDBOX_ENV_ID}/${FLOW_A_ID}`]) }))
        .rejects.toMatchObject({ code: 'NOT_FOUND' })

      // Fail closed when contract baseline is missing.
      const unapproved = new StudioMcpObserver(connection, async () => undefined)
      await expect(unapproved.listWorkflowRuns(FLOW_A_ID, 10)).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED' })
    } finally {
      await connection.close()
    }
  })

  it('searches workflows by display name to settle reconciliation after an interrupted creation (#44)', async () => {
    let searchPayload: Record<string, unknown> = {
      workflows: [
        { id: FLOW_A_ID, displayName: 'Invoice Exception Review Draft', state: 'Draft', revision: 'rev-7' },
        { id: FLOW_B_ID, displayName: 'Unrelated Process', state: 'Published', revision: 'rev-1' },
      ],
      hasMore: false,
    }
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'observer@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool, getConsumptionTool],
      handlers: {
        manage_workflows: (args) => {
          if (args.action === 'search') return { json: searchPayload }
          return { isError: true, text: 'Unexpected' }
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
      const observer = new StudioMcpObserver(connection, async () => baseline())

      const found = await observer.searchWorkflowsByDisplayName('Invoice Exception')
      expect(found.matches).toHaveLength(1)
      expect(found.matches[0]).toMatchObject({ workflowId: FLOW_A_ID, revision: 'rev-7', registered: false })
      expect(found.settledNotFound).toBe(false)

      searchPayload = { workflows: [], hasMore: false }
      const notFound = await observer.searchWorkflowsByDisplayName('Missing Draft')
      expect(notFound.matches).toHaveLength(0)
      expect(notFound.settledNotFound).toBe(true)

      searchPayload = { workflows: [], hasMore: true }
      const truncated = await observer.searchWorkflowsByDisplayName('Missing Draft')
      expect(truncated.truncated).toBe(true)
      expect(truncated.settledNotFound).toBe(false)

      // Nameless entry must be counted as skipped/incomplete and never falsely settle settledNotFound.
      searchPayload = { workflows: [{ id: FLOW_A_ID }], hasMore: false }
      const nameless = await observer.searchWorkflowsByDisplayName('Missing Draft')
      expect(nameless.skippedEntries).toBe(1)
      expect(nameless.truncated).toBe(true)
      expect(nameless.settledNotFound).toBe(false)

      // Environment mismatch on drift or consumption must reject instead of querying the wrong environment.
      const otherEnvId = '33333333-3333-4333-8333-333333333333'
      await expect(observer.readWorkflowConsumption(FLOW_A_ID, '2026-12-01', '2026-12-12', { expectedEnvironmentId: otherEnvId }))
        .rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
    } finally {
      await connection.close()
    }
  })

  it('refuses a read that asked about another environment as that, whatever else is the matter with the connection now (#108)', async () => {
    const asked = SANDBOX_ENV_ID
    const other = { id: '33333333-3333-4333-8333-333333333333', name: 'Another environment', type: 'Sandbox' }
    // Only what a read of the inventory asks of the connection: its status, and the one turn at a time.
    const askWith = (status: Record<string, unknown>, expectedEnvironmentId?: string) => {
      const connection = { runExclusive: async <Result>(work: () => Promise<Result>) => work(), status: async () => status } as unknown as StudioConnection
      return new StudioMcpObserver(connection, async () => baseline()).listInventory(new Set(), expectedEnvironmentId ? { expectedEnvironmentId } : undefined)
    }
    // Another tab selected an environment whose tools are not online, signed out, or has not selected one: the read of the environment that
    // the page shows is not made, and the answer is not that the connection is not ready or that nobody is signed in.
    const notReadyElsewhere = { signedIn: true, ready: false, onlineToolCount: 0, environment: other, environmentAllowed: true }
    await expect(askWith(notReadyElsewhere, asked)).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
    await expect(askWith({ signedIn: false, ready: false, onlineToolCount: 0 }, asked)).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
    await expect(askWith({ signedIn: true, ready: false, onlineToolCount: 0 }, asked)).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
    // A sign-out that leaves an environment in the last status is still a sign-out.
    await expect(askWith({ ...notReadyElsewhere, signedIn: false, environment: { id: asked, name: 'FSCM Sandbox', type: 'Sandbox' } }, asked)).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
    // For the environment that was asked about, what is the matter with it is said as it is.
    await expect(askWith({ ...notReadyElsewhere, environment: { id: asked, name: 'FSCM Sandbox', type: 'Sandbox' } }, asked)).rejects.toMatchObject({ code: 'STUDIO_MCP_UNAVAILABLE' })
    // A read that asks about no environment is told what is the matter with the connection, as before.
    await expect(askWith({ signedIn: false, ready: false, onlineToolCount: 0 })).rejects.toMatchObject({ code: 'STUDIO_SIGNIN_REQUIRED' })
    await expect(askWith(notReadyElsewhere)).rejects.toMatchObject({ code: 'STUDIO_MCP_UNAVAILABLE' })
  })

  it('parses environment model lists fail-closed: nested anthropicAllowed, unknown/disabled statuses, and authoritative empty lists (#46)', () => {
    const nested = parseEnvironmentModelList(
      SANDBOX_ENV_ID,
      { modelList: { models: [{ series: 'Sonnet5', displayName: 'Claude Sonnet 5', provider: 'Anthropic', publicStatus: 'production' }], anthropicAllowed: false } },
      '2026-12-12T00:00:00Z',
    )
    expect(nested?.anthropicAllowed).toBe(false)

    const disabled = parseEnvironmentModelList(
      SANDBOX_ENV_ID,
      { models: [{ series: 'Sonnet5', publicStatus: 'disabled' }, { series: 'GPT6Luna' }] },
      '2026-12-12T00:00:00Z',
    )
    expect(disabled?.models[0]?.publicStatus).toBe('retired')
    expect(disabled?.models[1]?.publicStatus).toBe('unknown')

    const empty = parseEnvironmentModelList(
      SANDBOX_ENV_ID,
      { models: [], anthropicAllowed: false },
      '2026-12-12T00:00:00Z',
    )
    expect(empty?.models).toEqual([])
    expect(empty?.anthropicAllowed).toBe(false)
  })

  it('imports an existing Copilot Studio workflow read-only as an imported-unverified inspection blueprint with unrepresented constructs and zero writes (#49)', async () => {
    const calls: Array<{ tool: string; args: Record<string, unknown> }> = []
    const fixtureDefinition = {
      $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
      contentVersion: '1.0.0.0',
      parameters: {
        secretParam: { type: 'SecureString', defaultValue: 'synthetic-secret-token' },
        password: { type: 'String', defaultValue: '[redacted]' },
      },
      triggers: {
        manual: {
          type: 'Request',
          kind: 'Button',
          inputs: { schema: { type: 'object', properties: { caseDetails: { type: 'string' }, password: { type: 'string' } } } },
        },
      },
      actions: {
        Triage_Case: { type: 'Compose', inputs: '@concat(triggerBody()?[\'caseDetails\'], \' reviewed\')', runAfter: {} },
        Check_Loop: {
          type: 'Foreach',
          foreach: '@triggerBody()?[\'items\']',
          runAfter: { Triage_Case: ['Succeeded'] },
          actions: {
            Call_Api: {
              type: 'Http',
              inputs: {
                method: 'GET',
                uri: 'https://synthetic.invalid/api?sig=synthetic-sig',
                headers: { Authorization: 'Bearer synthetic-bearer-token' },
              },
              runAfter: {},
            },
          },
        },
      },
      outputs: {},
    }
    let identity: Record<string,unknown> = {workflowId:FLOW_A_ID,environmentId:SANDBOX_ENV_ID}
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'observer@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool, getConsumptionTool],
      handlers: {
        manage_workflows: (args) => {
          calls.push({ tool: 'manage_workflows', args })
          if (args.action === 'get_definition') {
            return {
              json: {
                ...identity,
                displayName: 'Legacy Order Exception Flow',
                revision: 'rev-19',
                definition: fixtureDefinition,
              },
            }
          }
          return { isError: true, text: 'Unexpected write or call' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: [...authoringGrants,{tool:'copilot_studio_clear_read_cache',sideEffect:'session'}], negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const observer = new StudioMcpObserver(connection, async () => baseline())
      const scope = {expectedEnvironmentId:SANDBOX_ENV_ID,expectedSignIn:(await connection.status()).signInKey!,expectedRevision:'rev-19'}
      const imported = await observer.importWorkflowBlueprint(FLOW_A_ID, scope)

      expect(imported.status).toBe('imported-unverified')
      expect(imported.persisted).toBe(false)
      expect(imported.executionClaim).toBe('NOT_INFERRED')
      expect(imported.sourceWrites).toBe(0)
      expect(imported.revision).toBe('rev-19')
      expect(imported.blueprint.reviewStatus).toBe('draft')
      expect(validateBlueprint(imported.blueprint).valid).toBe(true)
      expect(imported.blueprint.sources.length).toBeGreaterThan(0)
      expect(imported.blueprint.nodes.every(node => node.evidenceIds.length > 0)).toBe(true)

      // Client schema parsing must preserve complete blueprint sources and node evidenceIds without stripping fields.
      const parsedClient = studioWorkflowImportResultSchema.parse(imported)
      expect(validateBlueprint(parsedClient.blueprint).valid).toBe(true)
      expect(parsedClient.blueprint.sources.find(source => source.id === 'sanitized-workflow-definition')?.text).toContain('@concat')
      expect(parsedClient.blueprint.nodes.every(node => node.evidenceIds.includes('sanitized-workflow-definition'))).toBe(true)

      // Must explicitly list constructs that could not be losslessly represented and redact sensitive headers/params.
      expect(imported.unrepresentedConstructs.length).toBeGreaterThan(0)
      expect(imported.redactionCount).toBeGreaterThan(0)
      expect(JSON.stringify(imported.blueprint)).not.toContain('synthetic-bearer-token')
      expect(JSON.stringify(imported.blueprint)).not.toContain('synthetic-secret-token')

      // Proof of zero writes: ONLY read-only manage_workflows get_definition was called.
      expect(calls).toEqual([{ tool: 'manage_workflows', args: { action: 'get_definition', parameters: { workflowId: FLOW_A_ID } } }])

      // Untrusted workflow displayName containing a bearer token and control characters must be redacted before blueprint validation,
      // and emoji at the 160-char title cutoff or >40k evidence definitions with `[redacted]` values must truncate safely.
      let titlePayload: { displayName: string; definition: Record<string, unknown> } = {
        displayName: 'Bearer synthetic-sensitive-title-token\n\x00',
        definition: fixtureDefinition,
      }
      const secretTitleBridge = new FakeBridge({
        signedIn: true,
        account: { username: 'observer@example.test' },
        environments: [{ id: SANDBOX_ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
        onlineTools: [manageWorkflowsTool, getConsumptionTool],
        handlers: {
          manage_workflows: () => ({
            json: {
              workflowId: FLOW_B_ID, environmentId: SANDBOX_ENV_ID,
              displayName: titlePayload.displayName,
              revision: 'rev-1',
              definition: titlePayload.definition,
            },
          }),
        },
      })
      const secretTitleConn = new StudioConnection({
        allowedEnvironmentTypes: ['sandbox'],
        openSession: async () => {
          await secretTitleBridge.start()
          return StudioMcpSession.open({ transport: secretTitleBridge.clientTransport, grants: [...authoringGrants,{tool:'copilot_studio_clear_read_cache',sideEffect:'session'}], negotiation: 'legacy' })
        },
      })
      try {
        await secretTitleConn.selectEnvironment(SANDBOX_ENV_ID)
        const titleObserver = new StudioMcpObserver(secretTitleConn, async () => baseline())
        const titleScope = {expectedEnvironmentId:SANDBOX_ENV_ID,expectedSignIn:(await secretTitleConn.status()).signInKey!}
        const sanitizedTitleImport = await titleObserver.importWorkflowBlueprint(FLOW_B_ID,titleScope)
        expect(sanitizedTitleImport.displayName).not.toContain('synthetic-sensitive-title-token')
        expect(sanitizedTitleImport.blueprint.name).not.toContain('synthetic-sensitive-title-token')
        expect(sanitizedTitleImport.blueprint.name).not.toMatch(/\p{Cc}/u)
        expect(sanitizedTitleImport.redactionCount).toBeGreaterThan(imported.redactionCount)

        // Surrogate-pair emoji right across the 160-unit boundary + large definition (>40k chars) with redacted password field.
        titlePayload = {
          displayName: `${'a'.repeat(159)}😀`,
          definition: {
            ...fixtureDefinition,
            actions: {
              ...fixtureDefinition.actions,
              Large_Pad: { type: 'Compose', inputs: 'x'.repeat(39_800), runAfter: {} },
              Redacted_Check: { type: 'Compose', inputs: { password: '[redacted]' }, runAfter: { Large_Pad: ['Succeeded'] } },
            },
          },
        }
        const boundaryImport = await titleObserver.importWorkflowBlueprint(FLOW_B_ID,titleScope)
        expect(validateBlueprint(boundaryImport.blueprint).valid).toBe(true)
        expect(boundaryImport.blueprint.sources.find(s => s.id === 'sanitized-workflow-definition')?.text).toContain('truncated for evidence display')
      } finally {
        await secretTitleConn.close()
      }

      // Environment mismatch fails closed before any call.
      await expect(observer.importWorkflowBlueprint(FLOW_A_ID, { ...scope, expectedEnvironmentId: '99999999-9999-4999-8999-999999999999' }))
        .rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH' })
      await expect(observer.importWorkflowBlueprint(FLOW_A_ID, {...scope,expectedSignIn:'different'}))
        .rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
      expect(calls).toHaveLength(1)
      await expect(observer.importWorkflowBlueprint(FLOW_A_ID,{...scope,expectedRevision:'rev-18'}))
        .rejects.toMatchObject({code:'STUDIO_CALL_REFUSED'})
      const original = identity
      for (const patch of [{workflowId:FLOW_B_ID},{environmentId:'other'},{workflowId:undefined},{environmentId:undefined},{editUrl:'invalid'}]) {
        identity={...original,...patch}
        await expect(observer.importWorkflowBlueprint(FLOW_A_ID,scope)).rejects.toMatchObject({code:'STUDIO_CALL_REFUSED'})
      }
      identity=original
      const before = calls.length
      const status = connection.status.bind(connection)
      const spy = vi.spyOn(connection,'status').mockImplementation(async signal=>{
        const current=await status(signal)
        return calls.length>before ? {...current,signInKey:'changed'} : current
      })
      try {
        await expect(observer.importWorkflowBlueprint(FLOW_A_ID,scope)).rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
        expect(calls).toHaveLength(before+1)
      } finally { spy.mockRestore() }
    } finally {
      await connection.close()
    }
  })

  it('unwraps live 1.0.2 { status, data } envelopes for capacity (payGo), workflow_usage, inventory, and agent-authoring/models.json (#84)', async () => {
    const tools102 = [
      {
        name: 'manage_workflows',
        description: 'Manage workflows.',
        inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'search', 'list_runs'] }, parameters: { type: 'object' } }, required: ['action'] },
      },
      {
        name: 'get_consumption',
        description: 'Read consumption.',
        inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['environment_capacity', 'workflow_usage'] }, parameters: { type: 'object' } }, required: ['action'] },
      },
      {
        name: 'get_copilot_studio_skills',
        description: 'Skills.',
        inputSchema: { type: 'object', properties: { name: { type: 'string' }, path: { type: 'string' } } },
      },
    ]
    const seen: { tool: string; args: Record<string, unknown> }[] = []
    const bridge = new FakeBridge({
      signedIn: true,
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'Example-Sandbox', type: 'Sandbox', location: 'canadacentral' }],
      onlineTools: tools102,
      handlers: {
        manage_workflows: args => {
          seen.push({ tool: 'manage_workflows', args })
          if (args.action === 'list') {
            return { json: { status: 'succeeded', data: { workflows: [{ workflowId: FLOW_A_ID, displayName: 'Live Envelope Flow', state: 'Draft' }] } } }
          }
          if (args.action === 'list_runs') {
            return { json: { status: 'succeeded', data: { runs: [{ runId: 'run-1', status: 'Succeeded', startedAt: '2026-12-15T00:00:00Z' }] } } }
          }
          return { json: { status: 'succeeded', data: { workflows: [] } } }
        },
        get_consumption: args => {
          seen.push({ tool: 'get_consumption', args })
          if (args.action === 'environment_capacity') {
            return { json: { status: 'succeeded', data: { environmentId: SANDBOX_ENV_ID, entitlementId: 'ent-1', status: 'active', available: 5000, entitled: 10000, used: 5000, payGo: true, unit: 'CopilotCredits' } } }
          }
          if (args.action === 'workflow_usage') {
            return { json: { status: 'succeeded', data: { creditsUsed: 42, unit: 'CopilotCredits', reportingCutoff: '2026-12-14' } } }
          }
          return { isError: true, text: 'unexpected action' }
        },
        get_copilot_studio_skills: args => {
          seen.push({ tool: 'get_copilot_studio_skills', args })
          return { json: { models: [{ series: 'GPT5Mini', displayName: 'GPT-5 mini', status: 'available' }] } }
        },
      },
    })
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: [...authoringGrants,{tool:'copilot_studio_clear_read_cache',sideEffect:'session'}], negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const baseline: ContractSnapshot = {
        schemaVersion: 1,
        capturedAt: '2026-12-15T00:00:00.000Z',
        bridge: { version: '1.0.2' },
        ring: 'prod',
        localTools: [],
        onlineTools: tools102.map(snapshotTool),
        calls: [],
        fingerprint: contractFingerprint(tools102),
      }
      const observer = new StudioMcpObserver(connection, async () => baseline)
      const inv = await observer.listInventory(new Set())
      expect(inv.workflows).toHaveLength(1)
      expect(inv.workflows[0]).toMatchObject({ workflowId: FLOW_A_ID, name: 'Live Envelope Flow' })

      const cap = await observer.readEnvironmentCapacity()
      expect(cap).toMatchObject({ status: 'known', available: 5000, entitled: 10000, used: 5000, payAsYouGo: true, unit: 'CopilotCredits' })

      const usage = await observer.readWorkflowConsumption(FLOW_A_ID, '2026-12-01', '2026-12-15')
      expect(usage).toMatchObject({ status: 'known', creditsUsed: 42, unit: 'CopilotCredits' })
      expect(seen.some(c => c.tool === 'get_consumption' && c.args.action === 'workflow_usage')).toBe(true)

      const models = await observer.readEnvironmentModels()
      expect(models.status).toBe('live')
      expect(seen.some(c => c.tool === 'get_copilot_studio_skills' && c.args.name === 'agent-authoring' && c.args.path === 'models.json')).toBe(true)

      const account=(await connection.status()).signInKey!
      for (const read of [observer.readEnvironmentCapacity.bind(observer),observer.readEnvironmentModels.bind(observer)]) {
        const before=seen.length
        await read(undefined,SANDBOX_ENV_ID,account)
        expect(seen.length).toBe(before+1)
        const status=connection.status.bind(connection)
        const change=vi.spyOn(connection,'status').mockImplementation(async signal=>{
          const actual=await status(signal)
          return seen.length>before+1 ? {...actual,signInKey:'changed'} : actual
        })
        try {
          await expect(read(undefined,SANDBOX_ENV_ID,account)).rejects.toMatchObject({code:'STUDIO_ENVIRONMENT_MISMATCH'})
          expect(seen.length).toBe(before+2)
        } finally { change.mockRestore() }
      }
      const runs = await observer.listWorkflowRuns(FLOW_A_ID, 10)
      expect(runs.runs).toHaveLength(1)
      expect(seen.some(c => c.tool === 'manage_workflows' && c.args.action === 'list_runs' && (c.args.parameters as { limit?: number }).limit === 10)).toBe(true)

      // Non-succeeded envelopes (partial/unknown/notStarted/accepted) must never authorize validation or absent search.
      const { unwrapMcpEnvelope } = await import('./contract.js')
      for (const nonSuccess of ['partial', 'unknown', 'notStarted', 'accepted', 'running', 'failed']) {
        expect(unwrapMcpEnvelope({ status: nonSuccess, data: { valid: true } }).failed).toBe(true)
      }
      expect(unwrapMcpEnvelope({ status: 'succeeded', data: { valid: true } })).toEqual({ failed: false, payload: { valid: true } })
    } finally {
      await connection.close()
      await bridge.close()
    }
  })

  it('reads the shapes captured from the live service: Activated state, run items, and every workflow_usage availability (#90)', async () => {
    const tools102 = [
      {
        name: 'manage_workflows',
        description: 'Manage workflows.',
        inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'list_runs'] }, parameters: { type: 'object' } }, required: ['action'] },
      },
      {
        name: 'get_consumption',
        description: 'Read consumption.',
        inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['environment_capacity', 'workflow_usage'] }, parameters: { type: 'object' } }, required: ['action'] },
      },
    ]
    let usage: Record<string, unknown> = {}
    const bridge = new FakeBridge({
      signedIn: true,
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'Example-Sandbox', type: 'Sandbox', location: 'canadacentral' }],
      onlineTools: tools102,
      handlers: {
        manage_workflows: args => {
          if (args.action === 'list') {
            return {
              json: {
                status: 'succeeded',
                data: {
                  environmentId: SANDBOX_ENV_ID,
                  items: [
                    { displayName: 'Published review workflow', kind: 'workflow', state: 'Activated', operationCount: 4, workflowId: FLOW_A_ID },
                    { displayName: 'Draft review workflow', kind: 'workflow', state: 'Draft', operationCount: 5, workflowId: FLOW_B_ID },
                  ],
                  truncated: false,
                  bounded: true,
                },
              },
            }
          }
          if (args.action === 'list_runs') {
            return {
              json: {
                status: 'succeeded',
                data: {
                  environmentId: SANDBOX_ENV_ID,
                  workflowId: FLOW_A_ID,
                  items: [{ status: 'Succeeded', startTime: '2026-12-18T06:34:22.8489723Z', endTime: '2026-12-18T06:35:17.1517901Z', runId: '08584040312226393304652474958CU31' }],
                  bounded: true,
                  limit: 5,
                },
              },
            }
          }
          return { isError: true, text: 'unexpected action' }
        },
        get_consumption: args => (args.action === 'workflow_usage'
          ? { json: { status: 'succeeded', data: usage } }
          : { isError: true, text: 'unexpected action' }),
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
      const baseline: ContractSnapshot = {
        schemaVersion: 1,
        capturedAt: '2026-12-18T00:00:00.000Z',
        bridge: { version: '1.0.2' },
        ring: 'prod',
        localTools: [],
        onlineTools: tools102.map(snapshotTool),
        calls: [],
        fingerprint: contractFingerprint(tools102),
      }
      const observer = new StudioMcpObserver(connection, async () => baseline)

      const inventory = await observer.listInventory(new Set())
      expect(inventory.workflows.find(workflow => workflow.workflowId === FLOW_A_ID)?.lifecycle).toBe('published')
      expect(inventory.workflows.find(workflow => workflow.workflowId === FLOW_B_ID)?.lifecycle).toBe('draft')

      const runs = await observer.listWorkflowRuns(FLOW_A_ID, 5)
      expect(runs.runs).toHaveLength(1)
      expect(runs.runs[0]).toMatchObject({ runId: '08584040312226393304652474958CU31', status: 'succeeded', durationSeconds: 54.3 })

      const read = () => observer.readWorkflowConsumption(FLOW_A_ID, '2026-12-01', '2026-12-17')
      usage = { workflowId: FLOW_A_ID, unit: 'credits', dailyUsage: [], reportingCutoff: '2026-12-17', availability: 'noRecords', coverage: 'none' }
      expect(await read()).toMatchObject({ status: 'unavailable', creditsUsed: null, reportingCutoff: '2026-12-17' })

      usage = { unit: 'credits', reportingCutoff: '2026-12-17', availability: 'reported', coverage: 'dailySeries', dailyUsage: [{ date: '2026-12-16', credits: 1.5 }, { date: '2026-12-17', credits: 2.25 }] }
      expect(await read()).toMatchObject({ status: 'known', creditsUsed: 3.75, unit: 'credits' })

      usage = { availability: 'reported', coverage: 'aggregateOnly', totalCredits: 0, reportingCutoff: '2026-12-17' }
      expect(await read()).toMatchObject({ status: 'known', creditsUsed: 0 })

      usage = { availability: 'unreported', totalCredits: 7 }
      expect(await read()).toMatchObject({ status: 'unavailable', creditsUsed: null })

      usage = { availability: 'reported', dailyUsage: [{ date: '2026-12-16', credits: 1 }, { date: '2026-12-17' }] }
      expect(await read()).toMatchObject({ status: 'unavailable', creditsUsed: null })
    } finally {
      await connection.close()
      await bridge.close()
    }
  })

  it('preserves missing/404 semantics for wrapped { status: failed, error: { code: NOT_FOUND } } envelopes (#84)', async () => {
    const tools102 = [manageWorkflowsTool]
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'observer@example.test' },
      environments: [{ id: SANDBOX_ENV_ID, displayName: 'Example-Sandbox', type: 'Sandbox', location: 'canadacentral' }],
      onlineTools: tools102,
      handlers: {
        manage_workflows: () => ({
          json: { status: 'failed', error: { code: 'NOT_FOUND', message: `Workflow ${FLOW_B_ID} was not found.` } },
        }),
      },
    })
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: [...authoringGrants,{tool:'copilot_studio_clear_read_cache',sideEffect:'session'}], negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(SANDBOX_ENV_ID)
      const observer = new StudioMcpObserver(connection, async () => baseline(tools102))
      const plan = buildStudioDraftPlan(initialProcessCatalog(getSeedBlueprints())[0]!, getSeedBlueprints()[0]!)
      const drift = await observer.checkWorkflowDrift(FLOW_B_ID, plan, BINDING)
      expect(drift.status).toBe('missing')
      await expect(observer.importWorkflowBlueprint(FLOW_B_ID,{expectedEnvironmentId:SANDBOX_ENV_ID,expectedSignIn:(await connection.status()).signInKey!})).rejects.toMatchObject({ code: 'NOT_FOUND' })
    } finally {
      await connection.close()
      await bridge.close()
    }
  })

  it('parses live Copilot Studio agent-authoring/models.json text-wrapped options and maps hyphenated series (#85)', async () => {
    const rawSkillResource = {
      uri: 'copilotflow://skills/agent-authoring/models.json',
      name: 'agent-authoring/models.json',
      contentType: 'application/json',
      text: JSON.stringify({
        options: [
          { series: 'Auto', displayName: 'Auto', provider: '', publicStatus: 'Production', requiresDataRetention: null },
          { series: 'gpt-6-1-sol', displayName: 'GPT 6.1 Sol', provider: 'OpenAI', publicStatus: 'Production', modelType: 'Versatile', requiresDataRetention: false },
          { series: 'claude-sonnet-5-5', displayName: 'Claude Sonnet 5.5', provider: 'Anthropic', publicStatus: 'Production', modelType: 'Efficient', requiresDataRetention: false },
          { series: 'GPT56ReasoningTerra', displayName: 'GPT 5.6 Terra', provider: 'OpenAI', publicStatus: 'Production', modelType: 'Efficient', requiresDataRetention: false },
        ],
        defaultModelSeries: 'Auto',
        anthropicAllowed: true,
        isFallback: false,
      }),
    }
    const { parseEnvironmentModelList } = await import('./observe.js')
    const { evaluateEnvironmentModelAvailability } = await import('../../src/domain/environment-models.js')
    const parsed = parseEnvironmentModelList(SANDBOX_ENV_ID, rawSkillResource, '2026-12-16T00:00:00.000Z')
    expect(parsed).toBeDefined()
    expect(parsed!.models).toHaveLength(4)
    expect(parsed!.defaultSeries).toBe('Auto')
    expect(parsed!.anthropicAllowed).toBe(true)
    const sol = evaluateEnvironmentModelAvailability('gpt-6.1-sol', parsed)
    expect(sol.status).toBe('available')
    if (sol.status === 'available') expect(sol.series).toBe('gpt-6-1-sol')
    const sonnet = evaluateEnvironmentModelAvailability('claude-sonnet-5.5', parsed)
    expect(sonnet.status).toBe('available')
    if (sonnet.status === 'available') expect(sonnet.series).toBe('claude-sonnet-5-5')
    const terra = evaluateEnvironmentModelAvailability('gpt-5.6-terra', parsed)
    expect(terra.status).toBe('available')
    if (terra.status === 'available') expect(terra.series).toBe('GPT56ReasoningTerra')
  })
})
