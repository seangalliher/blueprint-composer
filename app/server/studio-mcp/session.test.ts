import { afterEach, describe, expect, it } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { FakeBridge, readOnlyTool, writeTool, type FakeBridgeOptions } from './fake-bridge.js'
import { BRIDGE_TOOLS, connectionGrants, type Grant } from './policy.js'
import { StudioMcpSession, type SessionEvent } from './session.js'

const open: { session?: StudioMcpSession; bridge?: FakeBridge }[] = []

async function start(options: FakeBridgeOptions = {}, grants: readonly Grant[] = connectionGrants, extra: { onEvent?: (event: SessionEvent) => void; defaultTimeoutMs?: number } = {}) {
  const bridge = new FakeBridge(options)
  await bridge.start()
  const session = await StudioMcpSession.open({
    transport: bridge.clientTransport, grants, negotiation: 'legacy',
    expectServer: { name: 'copilot-studio-mcp-bridge', versions: ['1.0.2'] }, ...extra,
  })
  open.push({ session, bridge })
  return { bridge, session }
}

afterEach(async () => {
  for (const entry of open.splice(0)) {
    await entry.session?.close()
    await entry.bridge?.close()
  }
})

async function rejection(promise: Promise<unknown>): Promise<DetailedApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof DetailedApiError) return error
    throw error
  }
  throw new Error('Expected a DetailedApiError.')
}

describe('studio MCP session', () => {
  it('connects, verifies the expected server and lists the local bridge tools', async () => {
    const { session } = await start()
    expect(session.server).toEqual({ name: 'copilot-studio-mcp-bridge', version: '1.0.2' })
    expect(session.toolList().map(tool => tool.name)).toContain(BRIDGE_TOOLS.status)
    expect(session.isOpen).toBe(true)
  })

  it('refuses an unexpected server name or version', async () => {
    for (const options of [{ serverName: 'something-else' }, { serverVersion: '9.9.9' }]) {
      const bridge = new FakeBridge(options)
      await bridge.start()
      const failure = await rejection(StudioMcpSession.open({ transport: bridge.clientTransport, grants: connectionGrants, negotiation: 'legacy', expectServer: { name: 'copilot-studio-mcp-bridge', versions: ['1.0.2'] } }))
      expect(failure.code).toBe('STUDIO_MCP_UNAVAILABLE')
      await bridge.close()
    }
  })

  it('parses JSON results and reports tool-level errors without throwing', async () => {
    const { session } = await start()
    const status = await session.call(BRIDGE_TOOLS.status)
    expect(status).toMatchObject({ isError: false, json: { signedIn: false, credentialsPersisted: false } })
  })

  it('refuses ungranted and unlisted tools before anything is sent', async () => {
    const { bridge, session } = await start()
    expect((await rejection(session.call(BRIDGE_TOOLS.setupConnection, { planId: 'x', confirm: true }))).code).toBe('STUDIO_CALL_REFUSED')
    expect((await rejection(session.call(BRIDGE_TOOLS.prepareConnection, { connector: 'shared_agentnode' }))).code).toBe('STUDIO_CALL_REFUSED')
    expect((await rejection(session.call('manage_workflows', { action: 'delete' }))).code).toBe('STUDIO_CALL_REFUSED')
    expect(bridge.calls).toEqual([])
  })

  it('emits events that carry no arguments or results', async () => {
    const events: SessionEvent[] = []
    const { session } = await start({}, connectionGrants, { onEvent: event => events.push(event) })
    await session.call(BRIDGE_TOOLS.status)
    await rejection(session.call('nothing_here', { secret: 'value' }))
    expect(events.map(event => event.outcome)).toEqual(['ok', 'refused'])
    for (const event of events) expect(Object.keys(event).sort()).toEqual(expect.arrayContaining(['durationMs', 'outcome', 'tool']))
    expect(JSON.stringify(events)).not.toContain('value')
    expect(JSON.stringify(events)).not.toContain('credentialsPersisted')
  })

  it('maps a timed-out environment listing without marking a write uncertain', async () => {
    const { session } = await start({ hang: [BRIDGE_TOOLS.listEnvironments] })
    const failure = await rejection(session.call(BRIDGE_TOOLS.listEnvironments, {}, { timeoutMs: 50 }))
    expect(failure.code).toBe('STUDIO_CALL_TIMEOUT')
    expect(session.uncertainWrite).toBeUndefined()
  })

  it('does not treat an interrupted sign-in as an uncertain cloud write', async () => {
    const { session } = await start({ hang: [BRIDGE_TOOLS.connect] })
    expect((await rejection(session.call(BRIDGE_TOOLS.connect, {}, { timeoutMs: 50 }))).code).toBe('STUDIO_CALL_TIMEOUT')
    expect(session.uncertainWrite).toBeUndefined()
  })

  it('blocks further writes after an uncertain write until it is acknowledged, but keeps reads open', async () => {
    const grants: Grant[] = [...connectionGrants, { tool: 'manage_workflows', actions: ['create'], sideEffect: 'authoring-write' }]
    const bridge = new FakeBridge({ environments: [{ id: 'env-1', name: 'Dev', type: 'Developer' }], onlineTools: [writeTool('manage_workflows')], hang: ['manage_workflows'] })
    await bridge.start()
    const session = await StudioMcpSession.open({ transport: bridge.clientTransport, grants, negotiation: 'legacy' })
    open.push({ session, bridge })
    await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
    await session.refreshTools()
    expect(session.toolList().map(tool => tool.name)).toContain('manage_workflows')

    expect((await rejection(session.call('manage_workflows', { action: 'create' }, { timeoutMs: 50 }))).code).toBe('STUDIO_CALL_TIMEOUT')
    expect(session.uncertainWrite?.tool).toBe('manage_workflows')
    expect((await rejection(session.call('manage_workflows', { action: 'create' }))).code).toBe('STUDIO_WRITE_UNCERTAIN')
    // The latch refuses before the caller's last-moment check runs, so that check never spends anything.
    let checked = false
    expect((await rejection(session.call('manage_workflows', { action: 'create' }, { beforeSend: () => { checked = true } }))).code).toBe('STUDIO_WRITE_UNCERTAIN')
    expect(checked).toBe(false)
    expect(bridge.calls.filter(call => call.name === 'manage_workflows')).toHaveLength(1)
    await expect(session.call(BRIDGE_TOOLS.status)).resolves.toMatchObject({ isError: false })

    session.acknowledgeUncertainWrite()
    expect(session.uncertainWrite).toBeUndefined()
  })

  it('serializes writes so two calls never overlap', async () => {
    const order: string[] = []
    const grants: Grant[] = [...connectionGrants, { tool: 'manage_agents', actions: ['create'], sideEffect: 'authoring-write' }]
    const bridge = new FakeBridge({
      environments: [{ id: 'env-1', name: 'Dev', type: 'Developer' }], onlineTools: [writeTool('manage_agents')],
      handlers: { manage_agents: async (args) => { order.push(`start ${String(args.n)}`); await new Promise(resolve => setTimeout(resolve, 20)); order.push(`end ${String(args.n)}`); return { json: {} } } },
    })
    await bridge.start()
    const session = await StudioMcpSession.open({ transport: bridge.clientTransport, grants, negotiation: 'legacy' })
    open.push({ session, bridge })
    await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
    await session.refreshTools()
    await Promise.all([session.call('manage_agents', { action: 'create', n: 1 }), session.call('manage_agents', { action: 'create', n: 2 })])
    expect(order).toEqual(['start 1', 'end 1', 'start 2', 'end 2'])
  })

  it('runs beforeSend at the call\'s turn, after the calls ahead of it, and sends nothing when it throws', async () => {
    const order: string[] = []
    const grants: Grant[] = [...connectionGrants, { tool: 'manage_agents', actions: ['create'], sideEffect: 'authoring-write' }]
    const bridge = new FakeBridge({
      environments: [{ id: 'env-1', name: 'Dev', type: 'Developer' }], onlineTools: [writeTool('manage_agents')],
      handlers: { manage_agents: async (args) => { order.push(`start ${String(args.n)}`); await new Promise(resolve => setTimeout(resolve, 20)); order.push(`end ${String(args.n)}`); return { json: {} } } },
    })
    await bridge.start()
    const session = await StudioMcpSession.open({ transport: bridge.clientTransport, grants, negotiation: 'legacy' })
    open.push({ session, bridge })
    await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
    await session.refreshTools()
    const first = session.call('manage_agents', { action: 'create', n: 1 })
    const second = session.call('manage_agents', { action: 'create', n: 2 }, { beforeSend: () => { order.push('check 2') } })
    const third = rejection(session.call('manage_agents', { action: 'create', n: 3 }, {
      beforeSend: () => {
        order.push('check 3')
        throw new DetailedApiError('STUDIO_CALL_REFUSED', 'No longer allowed.')
      },
    }))
    await Promise.all([first, second])
    expect((await third).code).toBe('STUDIO_CALL_REFUSED')
    expect(order).toEqual(['start 1', 'end 1', 'check 2', 'start 2', 'end 2', 'check 3'])
    expect(session.uncertainWrite).toBeUndefined()
  })

  it('lets a call read at its turn before it is sent, refuses anything but a read there, and sends nothing when that fails', async () => {
    const order: string[] = []
    const grants: Grant[] = [
      ...connectionGrants,
      { tool: 'manage_agents', actions: ['create'], sideEffect: 'authoring-write' },
      { tool: 'get_consumption', sideEffect: 'read' },
      { tool: BRIDGE_TOOLS.clearReadCache, sideEffect: 'session' },
    ]
    let cacheRefuses = false
    const bridge = new FakeBridge({
      environments: [{ id: 'env-1', name: 'Dev', type: 'Developer' }], onlineTools: [writeTool('manage_agents'), readOnlyTool('get_consumption')],
      handlers: {
        manage_agents: async (args) => { order.push(`start ${String(args.n)}`); await new Promise(resolve => setTimeout(resolve, 20)); order.push(`end ${String(args.n)}`); return { json: {} } },
        get_consumption: () => { order.push('read'); return { json: { used: 1 } } },
        copilot_studio_clear_read_cache: () => { order.push('clear'); return cacheRefuses ? { isError: true, text: 'The cache is unavailable.' } : { json: {} } },
      },
    })
    await bridge.start()
    const session = await StudioMcpSession.open({ transport: bridge.clientTransport, grants, negotiation: 'legacy' })
    open.push({ session, bridge })
    await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
    await session.refreshTools()

    const first = session.call('manage_agents', { action: 'create', n: 1 })
    const second = session.call('manage_agents', { action: 'create', n: 2 }, {
      prepare: async (reads) => {
        await reads.clearReadCache()
        const outcome = await reads.read('get_consumption', {})
        order.push(`prepared with ${JSON.stringify(outcome.json)}`)
      },
    })
    const third = rejection(session.call('manage_agents', { action: 'create', n: 3 }, { prepare: async (reads) => { await reads.read('manage_agents', { action: 'create', n: 99 }) } }))
    await Promise.all([first, second])
    expect((await third).code).toBe('STUDIO_CALL_REFUSED')
    // The read ran after the call ahead had finished and before its own call was sent. The write that was not a read never went out.
    expect(order).toEqual(['start 1', 'end 1', 'clear', 'read', 'prepared with {"used":1}', 'start 2', 'end 2'])

    // A bridge that cannot discard its cache stops the call before it is sent.
    cacheRefuses = true
    const fourth = rejection(session.call('manage_agents', { action: 'create', n: 4 }, { prepare: async (reads) => { await reads.clearReadCache() } }))
    expect((await fourth).code).toBe('STUDIO_CALL_FAILED')
    expect(order.filter(entry => entry.startsWith('start'))).toEqual(['start 1', 'start 2'])
    expect(session.uncertainWrite).toBeUndefined()

    // Reads never wait for a turn, so there is nothing for these options to run in.
    await expect(session.call('get_consumption', {}, { prepare: async () => undefined })).rejects.toThrow('wait')
    await expect(session.clearReadCache()).rejects.toMatchObject({ code: 'STUDIO_CALL_FAILED' })
  })

  it('keeps a timed-out publish out of the session latch, while a publish still waits for a latch that another write closed', async () => {
    const grants: Grant[] = [
      ...connectionGrants,
      { tool: 'manage_agents', actions: ['create'], sideEffect: 'authoring-write' },
      { tool: 'manage_agents', actions: ['publish'], sideEffect: 'publish' },
    ]
    const bridge = new FakeBridge({
      environments: [{ id: 'env-1', name: 'Dev', type: 'Developer' }], onlineTools: [writeTool('manage_agents')],
      handlers: { manage_agents: (args) => (args.hang === true ? new Promise<{ json: unknown }>(() => undefined) : { json: {} }) },
    })
    await bridge.start()
    const session = await StudioMcpSession.open({ transport: bridge.clientTransport, grants, negotiation: 'legacy' })
    open.push({ session, bridge })
    await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
    await session.refreshTools()

    // A publish that never answers concerns one workflow, which its caller tracks, so it leaves the session open.
    expect((await rejection(session.call('manage_agents', { action: 'publish', hang: true }, { timeoutMs: 50 }))).code).toBe('STUDIO_CALL_TIMEOUT')
    expect(session.uncertainWrite).toBeUndefined()
    await expect(session.call('manage_agents', { action: 'create' })).resolves.toMatchObject({ isError: false })
    await expect(session.call('manage_agents', { action: 'publish' })).resolves.toMatchObject({ isError: false })

    // A create that never answers closes the session to every durable write, a publish included.
    expect((await rejection(session.call('manage_agents', { action: 'create', hang: true }, { timeoutMs: 50 }))).code).toBe('STUDIO_CALL_TIMEOUT')
    expect(session.uncertainWrite?.tool).toBe('manage_agents')
    expect((await rejection(session.call('manage_agents', { action: 'publish' }))).code).toBe('STUDIO_WRITE_UNCERTAIN')
  })

  it('picks up a tool list change after environment selection', async () => {
    const { session } = await start({ environments: [{ id: 'env-1', name: 'Dev', type: 'Developer' }], onlineTools: [readOnlyTool('get_consumption')] })
    expect(session.toolList().map(tool => tool.name)).not.toContain('get_consumption')
    await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
    await session.refreshTools()
    expect(session.toolList().map(tool => tool.name)).toContain('get_consumption')
  })

  it('rejects calls once closed', async () => {
    const { session } = await start()
    await session.close()
    expect(session.isOpen).toBe(false)
    expect((await rejection(session.call(BRIDGE_TOOLS.status))).code).toBe('STUDIO_MCP_UNAVAILABLE')
  })

  describe('durable writes', () => {
    const writeGrants: Grant[] = [...connectionGrants, { tool: 'manage_agents', actions: ['create'], sideEffect: 'authoring-write' }]
    const startWithWriter = async (extra: FakeBridgeOptions = {}) => {
      const started = await start({ environments: [{ id: 'env-1', displayName: 'Dev', type: 'Developer' }], onlineTools: [writeTool('manage_agents')], ...extra }, writeGrants)
      await started.session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
      await started.session.refreshTools()
      return started
    }

    it('does not mark a write uncertain when it was aborted before anything was sent', async () => {
      const { bridge, session } = await startWithWriter()
      expect((await rejection(session.call('manage_agents', { action: 'create' }, { signal: AbortSignal.abort() }))).code).toBe('STUDIO_CALL_TIMEOUT')
      expect(session.uncertainWrite).toBeUndefined()
      expect(bridge.calls.some(call => call.name === 'manage_agents')).toBe(false)
    })

    it('marks a write uncertain when its answer is too large to use, because the service completed it', async () => {
      const { session } = await startWithWriter({ handlers: { manage_agents: () => ({ text: 'x'.repeat(1_000_001) }) } })
      expect((await rejection(session.call('manage_agents', { action: 'create' }))).code).toBe('STUDIO_CALL_FAILED')
      expect(session.uncertainWrite?.tool).toBe('manage_agents')
      expect((await rejection(session.call('manage_agents', { action: 'create' }))).code).toBe('STUDIO_WRITE_UNCERTAIN')
    })

    it('does not treat an unusable answer to a read as an uncertain write', async () => {
      const readGrants: Grant[] = [...connectionGrants, { tool: 'get_consumption', sideEffect: 'read' }]
      const { session } = await start({
        environments: [{ id: 'env-1', displayName: 'Dev', type: 'Developer' }], onlineTools: [readOnlyTool('get_consumption')],
        handlers: { get_consumption: () => ({ text: 'x'.repeat(1_000_001) }) },
      }, readGrants)
      await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
      await session.refreshTools()
      expect((await rejection(session.call('get_consumption'))).code).toBe('STUDIO_CALL_FAILED')
      expect(session.uncertainWrite).toBeUndefined()
    })

    it('seeds a marker carried over from a lost session and then blocks durable writes', async () => {
      const { bridge, session } = await startWithWriter()
      session.restoreUncertainWrite({ tool: 'manage_agents', at: '2026-11-04T12:00:00.000Z' })
      expect(session.uncertainWrite).toEqual({ tool: 'manage_agents', at: '2026-11-04T12:00:00.000Z' })
      session.restoreUncertainWrite({ tool: 'other', at: '2026-11-04T13:00:00.000Z' })
      expect(session.uncertainWrite?.tool).toBe('manage_agents')
      expect((await rejection(session.call('manage_agents', { action: 'create' }))).code).toBe('STUDIO_WRITE_UNCERTAIN')
      expect(bridge.calls.some(call => call.name === 'manage_agents')).toBe(false)
      await expect(session.call(BRIDGE_TOOLS.status)).resolves.toMatchObject({ isError: false })
    })
  })

  it('keeps the previous tool list, and stays alive, when a list-changed update cannot be applied', async () => {
    const many = Array.from({ length: 250 }, (_, index) => readOnlyTool(`tool_${index}`))
    const { session } = await start({ environments: [{ id: 'env-1', displayName: 'Dev', type: 'Developer' }], onlineTools: many })
    const before = session.toolList().map(tool => tool.name)
    await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: 'env-1' })
    await new Promise(resolveWait => setTimeout(resolveWait, 600))
    expect(session.toolList().map(tool => tool.name)).toEqual(before)
    expect((await rejection(session.refreshTools())).code).toBe('STUDIO_CONTRACT_CHANGED')
    expect(session.isOpen).toBe(true)
  })

  it('exposes the instructions the bridge sent', async () => {
    const { session } = await start({ bridgeInstructions: 'Call status first.' })
    expect(session.instructions).toBe('Call status first.')
  })
})

describe('studio MCP skills', () => {
  const grants: Grant[] = [...connectionGrants, { skills: 'read' }]
  const schema = JSON.stringify({ type: 'object', properties: { nodes: { type: 'array' } } })

  it('reads every skill file and verifies it against the declared size and digest', async () => {
    const { session } = await start({ skills: [
      { name: 'workflow-authoring', description: 'How to author workflows.', body: 'Use the schema.', files: { 'schema.json': schema } },
      { name: 'agent-authoring', description: 'How to author agents.' },
    ] }, grants)
    const reading = await session.readSkills()
    expect(reading).toMatchObject({ supported: true, incomplete: false, invalid: [] })
    expect(reading.skills.map(skill => skill.name)).toEqual(['workflow-authoring', 'agent-authoring'])
    const workflow = reading.skills[0]!
    expect(workflow).toMatchObject({ description: 'How to author workflows.', dynamic: false, uri: 'skill://workflow-authoring/SKILL.md' })
    expect(workflow.files.map(file => file.uri)).toEqual(['skill://workflow-authoring/SKILL.md', 'skill://workflow-authoring/schema.json'])
    expect(workflow.files.every(file => file.outcome === 'read' && file.verified === true)).toBe(true)
    expect(workflow.files[1]).toMatchObject({ text: schema, size: Buffer.byteLength(schema), digest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/) })
    expect(workflow.files[0]!.text).toContain('Use the schema.')
  })

  it('never returns a file whose bytes do not match the declared size or digest', async () => {
    const { session } = await start({ skills: [{ name: 'workflow-authoring', description: 'Skill.', files: { 'schema.json': schema, 'longer.json': '{}', 'notes.md': 'notes' }, tamper: { 'schema.json': 'digest', 'longer.json': 'size' } }] }, grants)
    const files = (await session.readSkills()).skills[0]!.files
    const file = (suffix: string) => files.find(candidate => candidate.uri.endsWith(suffix))
    expect(file('schema.json')).toMatchObject({ outcome: 'failed', reason: 'verification: digest' })
    expect(file('longer.json')).toMatchObject({ outcome: 'failed', reason: 'verification: size' })
    expect(file('schema.json')?.text).toBeUndefined()
    expect(file('longer.json')?.text).toBeUndefined()
    expect(file('notes.md')).toMatchObject({ outcome: 'read', verified: true, text: 'notes' })
  })

  it('reads only SKILL.md for a dynamic skill, marks it unverified and keeps its text only when asked', async () => {
    const { bridge, session } = await start({ skills: [{ name: 'dynamic-skill', description: 'Built on demand.', body: 'Dynamic body.', dynamic: true }] }, grants)
    const [skill] = (await session.readSkills()).skills
    expect(skill).toMatchObject({ dynamic: true })
    expect(skill!.files).toEqual([expect.objectContaining({ uri: 'skill://dynamic-skill/SKILL.md', outcome: 'read', verified: false, reason: 'unverified content is not kept' })])
    expect(skill!.files[0]?.text).toBeUndefined()
    expect(bridge.methods.filter(method => method === 'resources/read')).toHaveLength(1)

    const kept = (await session.readSkills({ keepUnverifiedText: true })).skills[0]!.files[0]!
    expect(kept).toMatchObject({ outcome: 'read', verified: false, text: expect.stringContaining('Dynamic body.') })
    expect(kept.reason).toBeUndefined()
  })

  it('keeps the declared size and digest of a file that exceeds the capture limit without reading it', async () => {
    const { bridge, session } = await start({ skills: [{ name: 'big-skill', description: 'Has a large file.', files: { 'large.json': 'x'.repeat(5000) } }] }, grants)
    const reading = await session.readSkills({ maxFileBytes: 1000 })
    const large = reading.skills[0]!.files.find(file => file.uri.endsWith('large.json'))
    expect(large).toMatchObject({ outcome: 'skipped', reason: 'larger than the capture limit', size: 5000, digest: expect.stringMatching(/^sha256:/) })
    expect(large?.text).toBeUndefined()
    expect(reading.incomplete).toBe(true)
    expect(bridge.methods.filter(method => method === 'resources/read')).toHaveLength(1)
  })

  it('stops at the skill count limit and says the capture is incomplete', async () => {
    const skills = ['a-skill', 'b-skill', 'c-skill'].map(name => ({ name, description: `${name}.` }))
    const { session } = await start({ skills }, grants)
    const reading = await session.readSkills({ maxSkills: 2 })
    expect(reading.skills.map(skill => skill.name)).toEqual(['a-skill', 'b-skill'])
    expect(reading.incomplete).toBe(true)
  })

  it('reports an unsupported service instead of failing', async () => {
    const { bridge, session } = await start({}, grants)
    expect(await session.readSkills()).toEqual({ supported: false, skills: [], invalid: [], incomplete: false })
    expect(bridge.methods).not.toContain('skills/list')
  })

  it('refuses to read skills without an explicit grant and sends nothing', async () => {
    const { bridge, session } = await start({ skills: [{ name: 'agent-authoring', description: 'Skill.' }] })
    expect((await rejection(session.readSkills())).code).toBe('STUDIO_CALL_REFUSED')
    expect(bridge.methods).not.toContain('skills/list')
  })

  it('maps a closed session to an unavailable bridge', async () => {
    const { session } = await start({ skills: [] }, grants)
    await session.close()
    expect((await rejection(session.readSkills())).code).toBe('STUDIO_MCP_UNAVAILABLE')
  })
})
