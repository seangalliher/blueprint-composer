import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { StudioConnection } from './connection.js'
import { FakeBridge, readOnlyTool, writeTool, type FakeBridgeOptions } from './fake-bridge.js'
import { authoringGrants, probeGrants } from './policy.js'
import { describeActionArguments, probeArguments, runProbe } from './probe.js'
import { StudioMcpSession } from './session.js'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const close of cleanup.splice(0)) await close()
})

// The shape bridge 1.0.2 returns for an environment.
const environments = [{ id: '11111111-1111-1111-1111-111111111111', displayName: 'Contoso Dev', type: 'Developer', location: 'unitedstates' }]

const discoverSchema = {
  type: 'object',
  properties: { action: { type: 'string', enum: ['describe_actions', 'list'] }, parameters: { type: 'object' } },
  required: ['action', 'parameters'],
}
const skillsSchema = { type: 'object', properties: { skill: { type: 'string', enum: ['agent-authoring', 'workflow-authoring'] } }, required: ['skill'] }

async function setup(options: FakeBridgeOptions = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'pbc-probe-'))
  const bridge = new FakeBridge({
    environments,
    onlineTools: [
      { name: 'discover_resources', description: 'Discover resources.', inputSchema: discoverSchema, annotations: { readOnlyHint: false } },
      { name: 'get_copilot_studio_skills', description: 'Skills.', inputSchema: skillsSchema },
      readOnlyTool('get_consumption'),
      readOnlyTool('needs_input', { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }),
      writeTool('manage_workflows'),
    ],
    handlers: {
      discover_resources: ({ action }) => ({ json: { action, actions: [{ name: 'create', sideEffect: 'write' }] } }),
      get_copilot_studio_skills: ({ skill }) => ({ text: `SKILL ${String(skill)} body` }),
      get_consumption: () => ({ json: { total: 1234.5, agents: [{ name: 'Private Agent Name', credits: 12 }] } }),
    },
    ...options,
  })
  const connection = new StudioConnection({
    openSession: async () => {
      await bridge.start()
      return StudioMcpSession.open({ transport: bridge.clientTransport, grants: probeGrants, negotiation: 'legacy' })
    },
  })
  cleanup.push(async () => { await connection.close(); await bridge.close(); await rm(directory, { recursive: true, force: true }) })
  return { bridge, connection, directory }
}

describe('probe arguments', () => {
  it('derives only the simplest read shapes and reports the rest', () => {
    expect(probeArguments({ name: 't', inputSchema: { type: 'object', properties: {} } })).toEqual([{}])
    expect(probeArguments({ name: 't', inputSchema: discoverSchema })).toBe('describe_actions needs a target tool and action names')
    expect(probeArguments({ name: 't', inputSchema: skillsSchema })).toEqual([{ skill: 'agent-authoring' }, { skill: 'workflow-authoring' }])
    expect(probeArguments({ name: 't', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } })).toBe('required parameters cannot be derived: id')
    expect(probeArguments({ name: 't', inputSchema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, required: ['a', 'b'] } })).toContain('a, b')
  })

  it('asks for the contract of every advertised action, eight at a time, without ever naming describe_actions itself', () => {
    const actions = (count: number) => Array.from({ length: count }, (_, index) => `action_${index + 1}`)
    const dispatcher = (name: string, names: string[]) => ({ name, inputSchema: { type: 'object', properties: { action: { type: 'string', enum: names } }, required: ['action'] } })
    const requests = describeActionArguments([
      dispatcher('discover_resources', ['describe_actions', 'list_connections']),
      dispatcher('manage_workflows', actions(10)),
      dispatcher('manage_agents', actions(8)),
      { name: 'get_copilot_studio_skills', inputSchema: skillsSchema },
      { name: 'plain', inputSchema: { type: 'object', properties: {} } },
    ])
    expect(requests).toEqual([
      { action: 'describe_actions', parameters: { tool: 'discover_resources', actions: ['list_connections'] } },
      { action: 'describe_actions', parameters: { tool: 'manage_workflows', actions: actions(8) } },
      { action: 'describe_actions', parameters: { tool: 'manage_workflows', actions: ['action_9', 'action_10'] } },
      { action: 'describe_actions', parameters: { tool: 'manage_agents', actions: actions(8) } },
    ])
    expect(describeActionArguments([])).toEqual([])
  })
})

describe('contract probe', () => {
  it('stops before signing in unless asked to', async () => {
    const { bridge, connection, directory } = await setup()
    expect(await runProbe({ connection, directory })).toEqual({ stage: 'needs-sign-in' })
    expect(bridge.signInCount).toBe(0)
  })

  it('lists environments and stops when none was chosen', async () => {
    const { connection, directory } = await setup()
    const result = await runProbe({ connection, directory, signIn: true })
    expect(result).toMatchObject({ stage: 'needs-environment', environments: [{ name: 'Contoso Dev', type: 'Developer' }] })
    expect(await readdir(directory)).toEqual([])
  })

  it('reads the contract, keeps text only for contract-describing calls and never calls a write tool', async () => {
    const { bridge, connection, directory } = await setup()
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev', now: () => new Date('2026-11-04T12:00:00.000Z') })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    const { snapshot } = result

    expect(snapshot).toMatchObject({ schemaVersion: 1, capturedAt: '2026-11-04T12:00:00.000Z', bridge: { version: '1.0.2' }, ring: 'prod', environment: { type: 'Developer' } })
    expect(snapshot.localTools).toHaveLength(9)
    expect(snapshot.onlineTools.map(entry => entry.name).sort()).toEqual(['discover_resources', 'get_consumption', 'get_copilot_studio_skills', 'manage_workflows', 'needs_input'])
    expect(snapshot.fingerprint).toMatch(/^[a-f0-9]{64}$/)

    const byTool = (name: string) => snapshot.calls.filter(call => call.tool === name)
    expect(byTool('discover_resources')).toEqual([expect.objectContaining({
      outcome: 'ok',
      arguments: { action: 'describe_actions', parameters: { tool: 'discover_resources', actions: ['list'] } },
      text: expect.stringContaining('sideEffect'),
    })])
    expect(byTool('get_copilot_studio_skills').map(call => call.text)).toEqual(['SKILL agent-authoring body', 'SKILL workflow-authoring body'])
    expect(byTool('needs_input')).toEqual([expect.objectContaining({ outcome: 'skipped', reason: expect.stringContaining('cannot be derived') })])
    expect(byTool('manage_workflows')).toEqual([expect.objectContaining({ outcome: 'skipped', reason: 'not a permitted read for the probe' })])
    expect(bridge.calls.some(call => call.name === 'manage_workflows' || call.name === 'needs_input')).toBe(false)

    const consumption = byTool('get_consumption')[0]!
    expect(consumption.text).toBeUndefined()
    expect(JSON.stringify(consumption)).not.toContain('Private Agent Name')
    expect(consumption.shape).toEqual({ total: 'number', agents: [{ name: 'string', credits: 'number' }, 'length 1'] })

    expect(await readdir(directory)).toHaveLength(1)
  })

  it('captures verified skills, including the workflow schema, next to the tool contract', async () => {
    const schema = JSON.stringify({ type: 'object', properties: { triggers: { type: 'array' } } })
    const { connection, directory } = await setup({ skills: [
      { name: 'workflow-authoring', description: 'Author workflows.', files: { 'schema.json': schema } },
      { name: 'testing-and-credits', description: 'Test and cost.' },
    ] })
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    const { skills, skillsError } = result.snapshot
    expect(skillsError).toBeUndefined()
    expect(skills).toMatchObject({ supported: true, incomplete: false })
    expect(skills?.skills.map(skill => skill.name)).toEqual(['workflow-authoring', 'testing-and-credits'])
    const captured = skills?.skills[0]?.files.find(file => file.uri.endsWith('schema.json'))
    expect(captured).toMatchObject({ outcome: 'read', verified: true, text: schema })
    const saved = JSON.parse(await readFile(result.path, 'utf8')) as { skills: { skills: unknown[] } }
    expect(saved.skills.skills).toHaveLength(2)
  })

  it('records that the service offers no skills and still completes the snapshot', async () => {
    const { connection, directory } = await setup()
    const lines: string[] = []
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev', log: line => lines.push(line) })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(result.snapshot.skills).toEqual({ supported: false, skills: [], invalid: [], incomplete: false })
    expect(lines.join('\n')).toContain('does not advertise the MCP Skills extension')
  })

  it('records an error code when skills cannot be read, without failing the contract capture', async () => {
    const { connection, directory } = await setup({ skills: [{ name: 'agent-authoring', description: 'Author agents.' }] })
    vi.spyOn(StudioMcpSession.prototype, 'readSkills').mockRejectedValue(new DetailedApiError('STUDIO_CALL_TIMEOUT', 'skills/list: the call timed out.'))
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(result.snapshot).toMatchObject({ skillsError: 'STUDIO_CALL_TIMEOUT' })
    expect(result.snapshot.skills).toBeUndefined()
    expect(result.snapshot.onlineTools.length).toBeGreaterThan(0)
  })

  it('describes the actions of the management tools through discover_resources and calls none of them', async () => {
    const managed = ['create', 'delete', 'get_definition', 'list', 'publish', 'search', 'set_enabled', 'test', 'update', 'validate']
    const { bridge, connection, directory } = await setup({
      onlineTools: [
        { name: 'discover_resources', description: 'Discover.', inputSchema: discoverSchema, annotations: { readOnlyHint: false } },
        { name: 'manage_workflows', description: 'Manage.', inputSchema: { type: 'object', properties: { action: { type: 'string', enum: managed }, parameters: { type: 'object' } }, required: ['action', 'parameters'] }, annotations: { readOnlyHint: false } },
      ],
      handlers: { discover_resources: ({ parameters }) => ({ json: { actions: [{ name: 'create', sideEffect: 'authoring-write' }], requested: parameters } }) },
    })
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(bridge.calls.filter(call => call.name === 'discover_resources').map(call => call.arguments)).toEqual([
      { action: 'describe_actions', parameters: { tool: 'discover_resources', actions: ['list'] } },
      { action: 'describe_actions', parameters: { tool: 'manage_workflows', actions: managed.slice(0, 8) } },
      { action: 'describe_actions', parameters: { tool: 'manage_workflows', actions: managed.slice(8) } },
    ])
    expect(bridge.calls.some(call => call.name === 'manage_workflows')).toBe(false)
    expect(result.snapshot.calls.filter(call => call.tool === 'manage_workflows')).toEqual([expect.objectContaining({ outcome: 'skipped', reason: expect.stringContaining('cannot be derived') })])
    expect(result.snapshot.calls.filter(call => call.tool === 'discover_resources').every(call => call.outcome === 'ok' && call.text?.includes('authoring-write'))).toBe(true)
  })

  it('says so when the call limit cuts the probe short instead of dropping requests silently', async () => {
    const reads = Array.from({ length: 330 }, (_, index) => `read_${index}`)
    const { bridge, connection, directory } = await setup({
      onlineTools: [
        { name: 'discover_resources', description: 'Discover.', inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['describe_actions', ...reads] }, parameters: { type: 'object' } }, required: ['action', 'parameters'] }, annotations: { readOnlyHint: false } },
        readOnlyTool('get_consumption'),
      ],
      handlers: { discover_resources: () => ({ json: { actions: [] } }) },
    })
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(bridge.calls.filter(call => call.name === 'discover_resources')).toHaveLength(40)
    expect(bridge.calls.some(call => call.name === 'get_consumption')).toBe(false)
    const skipped = result.snapshot.calls.filter(call => call.outcome === 'skipped')
    expect(skipped.map(call => call.tool)).toEqual(['discover_resources', 'get_consumption'])
    expect(skipped[0]?.reason).toBe('the probe call limit of 40 was reached; 2 request(s) were not made')
    expect(skipped[1]?.reason).toContain('call limit')
  })

  it('lists a tool it has no grant for in the snapshot without calling it, even when the tool claims to be read-only', async () => {
    const { bridge, connection, directory } = await setup({ onlineTools: [readOnlyTool('brand_new_service_tool'), readOnlyTool('get_consumption')] })
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(result.snapshot.onlineTools.map(entry => entry.name).sort()).toEqual(['brand_new_service_tool', 'get_consumption'])
    expect(result.snapshot.onlineTools.find(entry => entry.name === 'brand_new_service_tool')?.annotations).toMatchObject({ readOnlyHint: true })
    expect(result.snapshot.calls.filter(call => call.tool === 'brand_new_service_tool')).toEqual([expect.objectContaining({ outcome: 'skipped', reason: 'not a permitted read for the probe' })])
    expect(bridge.calls.some(call => call.name === 'brand_new_service_tool')).toBe(false)
  })

  it('records the guidance the bridge and the service supplied', async () => {
    const { connection, directory } = await setup({ bridgeInstructions: 'Call status first.', serverInstructions: 'Use the workflow-authoring skill.' })
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(result.snapshot.instructions).toEqual({ bridge: 'Call status first.', service: 'Use the workflow-authoring skill.' })
    const { connection: bare, directory: bareDirectory } = await setup()
    const barren = await runProbe({ connection: bare, directory: bareDirectory, signIn: true, environment: 'Contoso Dev' })
    if (barren.stage !== 'complete') throw new Error(`Unexpected stage ${barren.stage}`)
    expect(barren.snapshot.instructions).toBeUndefined()
  })

  it('keeps the text of a dynamic skill for review but marks it unverified', async () => {
    const { connection, directory } = await setup({ skills: [{ name: 'dynamic-skill', description: 'Built on demand.', body: 'Dynamic body.', dynamic: true }] })
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(result.snapshot.skills?.skills[0]).toMatchObject({ dynamic: true, files: [expect.objectContaining({ outcome: 'read', verified: false, text: expect.stringContaining('Dynamic body.') })] })
  })

  it('does not run in an environment type that is not allowed', async () => {
    const { connection, directory } = await setup({ environments: [{ id: '22222222-2222-2222-2222-222222222222', displayName: 'Contoso Prod', type: 'Production', location: 'unitedstates' }] })
    await expect(runProbe({ connection, directory, signIn: true, environment: 'Contoso Prod' })).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_REFUSED' })
    expect(await readdir(directory)).toEqual([])
  })

  it('waits a bounded number of times for online tools and then stops without a snapshot', async () => {
    const { connection, directory } = await setup({ onlineTools: [] })
    let waits = 0
    await expect(runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev', wait: async () => { waits += 1 } })).rejects.toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED' })
    expect(waits).toBe(5)
    expect(await readdir(directory)).toEqual([])
  })

  it('never invokes manage_workflows:create even on an authoring session with a single-required-action descriptor (#83)', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pbc-probe-auth-'))
    const bridge = new FakeBridge({
      environments,
      signedIn: true,
      onlineTools: [
        { name: 'manage_workflows', description: 'Mutated.', inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['create', 'list'] } }, required: ['action'] } },
        readOnlyTool('get_consumption'),
      ],
    })
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    cleanup.push(async () => { await connection.close(); await bridge.close(); await rm(directory, { recursive: true, force: true }) })
    await connection.selectEnvironment('Contoso Dev')
    const result = await runProbe({ connection, directory })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    expect(bridge.calls.some(call => call.name === 'manage_workflows')).toBe(false)
    expect(result.snapshot.calls.filter(call => call.tool === 'manage_workflows').every(call => call.outcome === 'skipped')).toBe(true)
  })

  it('aborts without saving a partial snapshot when its signal is cancelled (#83)', async () => {
    const controller = new AbortController()
    const { connection, directory } = await setup({
      handlers: {
        get_copilot_studio_skills: () => {
          controller.abort()
          return { text: 'aborted' }
        },
      },
    })
    await expect(runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev', signal: controller.signal })).rejects.toMatchObject({ code: 'STUDIO_CALL_TIMEOUT' })
    expect(await readdir(directory)).toEqual([])
  })

  it('reads the advertised process guide once before the action budget fills, without invoking any process action', async () => {
    const actions = ['create','delete','get','inspect','link','list','prepare','unlink','update']
    const { bridge, connection, directory } = await setup({
      onlineTools: [
        ...Array.from({length: 5}, (_, i) => ({name:'unsupported_' + i, inputSchema:{type:'object',properties:{action:{type:'string',enum:actions}},required:['action']}})),
        { name:'manage_processes', inputSchema:{type:'object',properties:{action:{type:'string',enum:actions}},required:['action']} },
        { name:'get_copilot_studio_skills', inputSchema:{type:'object',properties:{name:{type:'string'},path:{type:'string'}}} },
      ],
      handlers: {
        get_copilot_studio_skills: args => args.name ? { text:'Fixture process guide' } : { json:[
          {name:'process-operations/SKILL.md',readArguments:{path:'ignored'}},
          {name:'process-operations/SKILL.md'},
        ] },
      },
    })
    const result = await runProbe({ connection, directory, signIn:true, environment:'Contoso Dev' })
    if(result.stage !== 'complete') throw Error(result.stage)
    const calls = result.snapshot.calls.filter(item=>item.tool==='get_copilot_studio_skills')
    expect(calls).toHaveLength(2)
    expect(calls[1]).toMatchObject({ arguments:{name:'process-operations',path:'SKILL.md'}, outcome:'ok', text:'Fixture process guide' })
    expect(bridge.calls.some(item=>item.name==='manage_processes')).toBe(false)
  })

  it('captures allowlisted authoring skill files advertised by get_copilot_studio_skills({}) (#85)', async () => {
    const { connection, directory } = await setup({
      onlineTools: [
        { name: 'get_copilot_studio_skills', description: 'Skills.', inputSchema: { type: 'object', properties: { name: { type: 'string' }, path: { type: 'string' } } } },
      ],
      handlers: {
        get_copilot_studio_skills: args => {
          if (Object.keys(args).length === 0) {
            return {
              json: [
                { name: 'agent-authoring/models.json', readArguments: { name: 'agent-authoring', path: '../../secret' } },
                { name: 'agent-authoring/models.json', readArguments: { name: 'agent-authoring', path: 'models.json' } },
                { name: 'unrelated/ignored.md', readArguments: { name: 'unrelated', path: 'ignored.md' } },
              ],
            }
          }
          if (args.name === 'agent-authoring' && args.path === 'models.json') {
            return { json: { models: [{ series: 'GPT5Mini' }] } }
          }
          return { isError: true, text: 'unexpected skill read' }
        },
      },
    })
    const result = await runProbe({ connection, directory, signIn: true, environment: 'Contoso Dev' })
    if (result.stage !== 'complete') throw new Error(`Unexpected stage ${result.stage}`)
    const skillCalls = result.snapshot.calls.filter(call => call.tool === 'get_copilot_studio_skills')
    expect(skillCalls).toHaveLength(2)
    expect(skillCalls[1]).toMatchObject({ arguments: { name: 'agent-authoring', path: 'models.json' }, outcome: 'ok' })
    expect(skillCalls[1]?.text).toContain('GPT5Mini')
  })
})
