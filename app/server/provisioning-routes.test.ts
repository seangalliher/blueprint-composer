import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Express } from 'express'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blueprintJsonSchema, validateBlueprint } from '../src/domain/blueprint.js'
import { seedScenario } from '../src/domain/recovery.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { createApp, type AppRuntime } from './app.js'
import { FAKE_IDENTITY, FakeProvisioner, type FakeProvisionerOptions } from './provisioning/fake-provisioner.js'
import { PROVISIONING_DEADLINES_MS } from './provisioning/budgets.js'
import type { ProvisioningService } from './provisioning/service.js'
import { registerProvisioningRoutes } from './provisioning-routes.js'
import { CONNECTION_CHANGE_DEADLINES_MS } from './studio-mcp/budgets.js'
import { StudioConnection } from './studio-mcp/connection.js'
import { FakeBridge, readOnlyTool, type FakeBridgeOptions } from './studio-mcp/fake-bridge.js'
import { connectionGrants } from './studio-mcp/policy.js'
import { StudioMcpSession } from './studio-mcp/session.js'

const domain = { blueprintJsonSchema, getSeedBlueprints, seedScenario, validateBlueprint }
const environments: Record<string, unknown>[] = []
const plan = { name: 'Composer Sandbox', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' }
const newEnvironmentId = '44444444-4444-4444-8444-444444444444'

interface Reply { status: number; data: Record<string, any> }

async function until(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200 && !condition(); attempt += 1) await new Promise(resolveWait => setTimeout(resolveWait, 10))
  if (!condition()) throw new Error('Condition not reached.')
}

describe('the routes that create an environment (#109)', () => {
  let directory: string
  const runtimes: AppRuntime[] = []
  const servers: Server[] = []
  const bridges: FakeBridge[] = []

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pbc-provisioning-routes-'))
    environments.splice(0, environments.length, { id: '11111111-1111-4111-8111-111111111111', displayName: 'Contoso Dev', type: 'Developer', location: 'unitedstates' })
  })
  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections()
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    }
    for (const runtime of runtimes.splice(0)) await runtime.close()
    for (const bridge of bridges.splice(0)) await bridge.close()
    rmSync(directory, { recursive: true, force: true })
  })

  async function start(options: { provider?: FakeProvisionerOptions; env?: NodeJS.ProcessEnv; signedIn?: boolean; bridge?: Partial<FakeBridgeOptions>; serverTimeoutMs?: number } = {}) {
    const bridge = new FakeBridge({
      environments, onlineTools: [readOnlyTool('get_consumption')], signedIn: options.signedIn ?? true,
      account: { username: 'maker@example.test', tenantId: FAKE_IDENTITY.tenantId },
      ...options.bridge,
    })
    bridges.push(bridge)
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: connectionGrants, negotiation: 'legacy' })
      },
    })
    const provisioner = new FakeProvisioner({
      onCreate: request => { environments.push({ id: newEnvironmentId, displayName: request.name, type: request.type, location: request.region }) },
      ...options.provider,
    })
    const runtime = createApp(domain, { dataDirectory: directory, env: { COPILOT_STUDIO_TRANSPORT: 'mcp', ...options.env }, TEST_ONLY: { studioConnection: connection, provisioner } })
    runtimes.push(runtime)
    const server = createServer(runtime.app)
    // The default that the API server gives a request, shortened so that a test does not wait 15 seconds to show that a route outlasts it.
    if (options.serverTimeoutMs) server.setTimeout(options.serverTimeoutMs, socket => socket.destroy())
    // What each route made of that default, which is what the server would end it by.
    const idleTimeouts: Record<string, number | undefined> = {}
    server.on('request', (request, response) => {
      response.on('finish', () => { idleTimeouts[`${request.method} ${request.url?.split('?')[0]}`] = request.socket.timeout })
    })
    servers.push(server)
    await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
    const port = (server.address() as AddressInfo).port
    const begin = (path: string, method = 'GET', body?: unknown, extraHeaders: Record<string, string> = {}): { promise: Promise<Reply>; abandon: () => void } => {
      const payload = body === undefined ? undefined : JSON.stringify(body)
      let clientRequest: ReturnType<typeof httpRequest> | undefined
      const promise = new Promise<Reply>((resolveReply, rejectReply) => {
        clientRequest = httpRequest({
          hostname: '127.0.0.1', port, path, method,
          headers: { Host: `127.0.0.1:${runtime.configuration.port}`, Connection: 'close', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...extraHeaders },
        }, response => {
          const chunks: Buffer[] = []
          response.on('data', (chunk: Buffer) => chunks.push(chunk))
          response.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8')
            resolveReply({ status: response.statusCode!, data: text ? JSON.parse(text) as Record<string, any> : {} })
          })
        })
        clientRequest.setTimeout(15_000, () => clientRequest?.destroy(new Error('Test HTTP deadline exceeded.')))
        clientRequest.on('error', rejectReply)
        clientRequest.end(payload)
      })
      return { promise, abandon: () => clientRequest?.destroy(new Error('The page gave up.')) }
    }
    const send = (path: string, method = 'GET', body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Reply> => begin(path, method, body, extraHeaders).promise
    return { send, begin, provisioner, runtime, bridge, idleTimeouts }
  }

  it('reviews a plan, creates once on a typed confirmation, and finds the environment that appears', async () => {
    const { send, provisioner } = await start()
    const overview = await send('/api/studio/provisioning')
    expect(overview).toMatchObject({
      status: 200,
      data: { enabled: true, provider: 'fake', types: ['Sandbox', 'Developer'], composerAccount: 'maker@example.test', readiness: { installed: true, identity: FAKE_IDENTITY, problems: [] }, operations: [] },
    })
    // The page tells that the sign-in is not the one that the overview was read under by comparing this key with the one in its status, which carries no tenant.
    const connection = await send('/api/studio/connection')
    expect(overview.data.composerSignInKey).toMatch(/^[0-9a-f]{32}$/)
    expect(connection.data.signInKey).toBe(overview.data.composerSignInKey)
    expect(JSON.stringify(connection.data)).not.toContain(FAKE_IDENTITY.tenantId)

    const planned = await send('/api/studio/provisioning/plan', 'POST', plan)
    expect(planned.status).toBe(200)
    expect(planned.data.plan).toMatchObject({
      request: plan, blockers: [], providerIdentity: FAKE_IDENTITY, composerIdentity: { account: 'maker@example.test', tenantId: FAKE_IDENTITY.tenantId },
    })

    const wrong = await send('/api/studio/provisioning/create', 'POST', { planId: planned.data.planId, planHash: planned.data.planHash, confirmName: 'composer sandbox' })
    expect(wrong).toMatchObject({ status: 409, data: { code: 'PROVISIONING_CONFIRMATION_MISMATCH' } })
    expect(provisioner.created).toEqual([])

    const created = await send('/api/studio/provisioning/create', 'POST', { planId: planned.data.planId, planHash: planned.data.planHash, confirmName: 'Composer Sandbox' })
    expect(created.status).toBe(202)
    expect(created.data).toMatchObject({ state: 'submitted', provider: 'fake', request: plan })
    expect(provisioner.created).toHaveLength(1)

    const again = await send('/api/studio/provisioning/create', 'POST', { planId: planned.data.planId, planHash: planned.data.planHash, confirmName: 'Composer Sandbox' })
    expect(again).toMatchObject({ status: 409, data: { code: 'PROVISIONING_PLAN_EXPIRED' } })
    expect(provisioner.created).toHaveLength(1)

    const found = await send(`/api/studio/provisioning/operations/${created.data.id}`)
    expect(found).toMatchObject({ status: 200, data: { state: 'available', environmentId: newEnvironmentId, correlation: 'name' } })
    expect((await send('/api/studio/provisioning')).data.operations).toHaveLength(1)
    expect((await send('/api/studio/provisioning/operations/missing')).status).toBe(404)
  })

  it('shows a blocker and refuses to create when the tool acts as another account or in another tenant', async () => {
    const { send, provisioner } = await start()
    for (const [change, text] of [[{ account: 'someone.else@example.test' }, 'someone.else@example.test'], [{ tenantId: '00000000-0000-4000-8000-0000000000ff' }, 'tenant 00000000-0000-4000-8000-0000000000ff']] as const) {
      provisioner.state = { ...provisioner.state, identity: { ...FAKE_IDENTITY, ...change } }
      const planned = await send('/api/studio/provisioning/plan', 'POST', plan)
      expect(planned.data.plan.blockers[0]).toContain(text)
      const refused = await send('/api/studio/provisioning/create', 'POST', { planId: planned.data.planId, planHash: planned.data.planHash, confirmName: plan.name })
      expect(refused).toMatchObject({ status: 409, data: { code: 'PROVISIONING_BLOCKED' } })
    }
    expect(provisioner.created).toEqual([])
  })

  it('does not take a list that is not complete for an answer', async () => {
    const flags: Record<string, unknown> = { unreadableEntries: 1 }
    const { send, provisioner } = await start({ bridge: { environmentListFlags: flags } })
    // Entries that could not be read may include an environment with the name, so the plan cannot be confirmed.
    const blocked = await send('/api/studio/provisioning/plan', 'POST', plan)
    expect(blocked.data.plan.blockers.join(' ')).toContain('could not be read completely')
    expect(await send('/api/studio/provisioning/create', 'POST', { planId: blocked.data.planId, planHash: blocked.data.planHash, confirmName: plan.name })).toMatchObject({ status: 409, data: { code: 'PROVISIONING_BLOCKED' } })

    delete flags.unreadableEntries
    const planned = await send('/api/studio/provisioning/plan', 'POST', plan)
    const created = await send('/api/studio/provisioning/create', 'POST', { planId: planned.data.planId, planHash: planned.data.planHash, confirmName: plan.name })
    expect(created.status).toBe(202)
    // The new environment is in the list, and the list is not all of it, so it is not taken for the answer.
    flags.unreadableEntries = 1
    expect(await send(`/api/studio/provisioning/operations/${created.data.id}`)).toMatchObject({ status: 409, data: { code: 'PROVISIONING_LIST_INCOMPLETE' } })
    expect((await send('/api/studio/provisioning')).data.operations[0]).toMatchObject({ id: created.data.id, state: 'submitted' })
    expect(provisioner.created).toHaveLength(1)
  })

  it('refuses what is not valid', async () => {
    const { send } = await start()
    expect(await send('/api/studio/provisioning/plan', 'POST', { ...plan, type: 'Production' })).toMatchObject({ status: 422, data: { code: 'INVALID_PROVISIONING_REQUEST' } })
    expect(await send('/api/studio/provisioning/create', 'POST', { planId: 'nope' })).toMatchObject({ status: 422, data: { code: 'INVALID_PROVISIONING_REQUEST' } })
  })

  it('asks for a sign-in when there is none', async () => {
    const { send } = await start({ signedIn: false })
    expect(await send('/api/studio/provisioning/plan', 'POST', plan)).toMatchObject({ status: 409, data: { code: 'STUDIO_SIGNIN_REQUIRED' } })
  })

  it('is off when no type may be created, and then creates nothing', async () => {
    const { send, provisioner } = await start({ env: { PBC_PROVISIONING_TYPES: 'none' } })
    expect((await send('/api/studio/provisioning')).data).toMatchObject({ enabled: false, types: [] })
    expect(await send('/api/studio/provisioning/plan', 'POST', plan)).toMatchObject({ status: 403, data: { code: 'PROVISIONING_DISABLED' } })
    expect(provisioner.created).toEqual([])
  })

  it('stops waiting for a request when the person asks, which lets another be made and does not say that nothing is being made', async () => {
    const { send, provisioner } = await start()
    const first = await send('/api/studio/provisioning/plan', 'POST', plan)
    const created = await send('/api/studio/provisioning/create', 'POST', { planId: first.data.planId, planHash: first.data.planHash, confirmName: plan.name })
    expect(created.status).toBe(202)
    const stop = `/api/studio/provisioning/operations/${created.data.id}/stop`
    expect(await send(stop, 'POST', { anything: 1 })).toMatchObject({ status: 422, data: { code: 'INVALID_PROVISIONING_REQUEST' } })
    const stopped = await send(stop, 'POST', {})
    expect(stopped).toMatchObject({ status: 200, data: { state: 'uncertain', id: created.data.id } })
    expect(stopped.data.note).toContain('You stopped waiting')
    expect((await send('/api/studio/provisioning/operations/missing/stop', 'POST', {})).status).toBe(404)
    // Another request can be made now, and the first is not sent again.
    const other = { ...plan, name: 'Another Sandbox' }
    const second = await send('/api/studio/provisioning/plan', 'POST', other)
    expect((await send('/api/studio/provisioning/create', 'POST', { planId: second.data.planId, planHash: second.data.planHash, confirmName: other.name })).status).toBe(202)
    expect(provisioner.created.map(request => request.name)).toEqual(['Composer Sandbox', 'Another Sandbox'])
  })

  describe('a confirmation while the checks before it are being made', () => {
    async function withSlowChecks() {
      const delays: Record<string, number> = {}
      const context = await start({ bridge: { delayMs: delays } })
      const planned = await context.send('/api/studio/provisioning/plan', 'POST', plan)
      const confirmation = { planId: planned.data.planId, planHash: planned.data.planHash, confirmName: plan.name }
      // The checks before the request read the environments, which takes a while from here on.
      delays.copilot_studio_list_environments = 400
      return { ...context, confirmation, delays }
    }

    it('turns away another confirmation at once and does not run it later', async () => {
      const { begin, send, bridge, provisioner, confirmation, delays } = await withSlowChecks()
      const other = { ...plan, name: 'Another Sandbox' }
      delays.copilot_studio_list_environments = 0
      const second = await send('/api/studio/provisioning/plan', 'POST', other)
      delays.copilot_studio_list_environments = 400
      const handling = begin('/api/studio/provisioning/create', 'POST', confirmation)
      await until(() => bridge.calls.filter(call => call.name === 'copilot_studio_list_environments').length >= 3)
      const turned = await send('/api/studio/provisioning/create', 'POST', { planId: second.data.planId, planHash: second.data.planHash, confirmName: other.name })
      expect(turned).toMatchObject({ status: 409, data: { code: 'PROVISIONING_BUSY' } })
      expect((await handling.promise).status).toBe(202)
      await new Promise(resolveWait => setTimeout(resolveWait, 50))
      expect(provisioner.created.map(request => request.name)).toEqual(['Composer Sandbox'])
    })

    it('is not spent when the page has gone before the checks are done, and can be given again', async () => {
      const { begin, send, bridge, provisioner, confirmation, delays } = await withSlowChecks()
      const handling = begin('/api/studio/provisioning/create', 'POST', confirmation)
      await until(() => bridge.calls.filter(call => call.name === 'copilot_studio_list_environments').length >= 2)
      handling.abandon()
      await expect(handling.promise).rejects.toThrow()
      await new Promise(resolveWait => setTimeout(resolveWait, 600))
      // The checks ended, the page was gone, and nothing was sent or spent.
      expect(provisioner.created).toEqual([])
      delays.copilot_studio_list_environments = 0
      expect((await send('/api/studio/provisioning/create', 'POST', confirmation)).status).toBe(202)
      expect(provisioner.created).toHaveLength(1)
    })
  })

  it('is not there under the browser transport', async () => {
    const { send } = await start({ env: { COPILOT_STUDIO_TRANSPORT: 'browser' } })
    expect((await send('/api/studio/provisioning')).status).toBe(404)
  })

  it('is behind the same checks of the Host, the origin and the content type as the rest of the API, and a refusal does not spend the confirmation', async () => {
    const { send, provisioner } = await start()
    const planned = await send('/api/studio/provisioning/plan', 'POST', plan)
    const confirmation = { planId: planned.data.planId, planHash: planned.data.planHash, confirmName: plan.name }
    const refusals: [Record<string, string>, string][] = [
      [{ Origin: 'https://evil.example' }, 'ORIGIN_REJECTED'],
      [{ 'Sec-Fetch-Site': 'cross-site' }, 'ORIGIN_REJECTED'],
      [{ Host: 'evil.example' }, 'HOST_REJECTED'],
      [{ 'Content-Type': 'text/plain' }, 'CONTENT_TYPE_REQUIRED'],
    ]
    for (const [headers, code] of refusals) {
      const refused = await send('/api/studio/provisioning/create', 'POST', confirmation, headers)
      expect(refused.data, JSON.stringify(headers)).toMatchObject({ code })
      expect(refused.status, JSON.stringify(headers)).toBeGreaterThanOrEqual(400)
      expect((await send('/api/studio/provisioning/plan', 'POST', plan, headers)).data, JSON.stringify(headers)).toMatchObject({ code })
    }
    expect(provisioner.created).toEqual([])
    expect((await send('/api/studio/provisioning/create', 'POST', confirmation)).status).toBe(202)
    expect(provisioner.created).toHaveLength(1)
  })

  // The API server ends a request after 15 seconds unless its route says how long it needs. These use a default of 150 ms and a read of
  // the environments that takes 700 ms, which is the same thing as a read of 16 seconds.
  describe('a sign-out or an environment change that waits behind a read of the environments', () => {
    const changes = [
      ['a sign-out', '/api/studio/connection/disconnect', {}, 'copilot_studio_disconnect'],
      ['an environment change', '/api/studio/connection/environment', { environment: 'Contoso Dev' }, 'copilot_studio_select_environment'],
    ] as const

    async function holdingARead() {
      const context = await start({ serverTimeoutMs: 150, bridge: { delayMs: { copilot_studio_list_environments: 700 } } })
      const planning = context.begin('/api/studio/provisioning/plan', 'POST', plan)
      await until(() => context.bridge.calls.some(call => call.name === 'copilot_studio_list_environments'))
      return { ...context, planning }
    }

    for (const [name, path, body, tool] of changes) {
      it(`waits for its turn and is served, instead of being cut off at the default of the server: ${name}`, async () => {
        const { begin, bridge, planning, idleTimeouts } = await holdingARead()
        const waiting = begin(path, 'POST', body)
        const [planned, served] = await Promise.all([planning.promise, waiting.promise])
        expect(planned.status).toBe(200)
        expect(served.status).toBe(200)
        const names = bridge.calls.map(call => call.name)
        expect(names.indexOf(tool)).toBeGreaterThan(names.indexOf('copilot_studio_list_environments'))
        // The route asked the server for the time that it needs, worked out from the waits that it makes, and not for the default.
        expect(idleTimeouts[`POST ${path}`]).toBe(name === 'a sign-out' ? CONNECTION_CHANGE_DEADLINES_MS.disconnect : CONNECTION_CHANGE_DEADLINES_MS.environment)
      })

      it(`is not run later when the page gave up while it waited: ${name}`, async () => {
        const { begin, bridge, planning, send } = await holdingARead()
        const waiting = begin(path, 'POST', body)
        await new Promise(resolveWait => setTimeout(resolveWait, 60))
        waiting.abandon()
        await expect(waiting.promise).rejects.toThrow()
        expect((await planning.promise).status).toBe(200)
        await new Promise(resolveWait => setTimeout(resolveWait, 80))
        const names = bridge.calls.map(call => call.name)
        expect(names).not.toContain(tool)
        // An environment change would begin with a list of its own, and nothing began one after the plan's.
        expect(names.filter(called => called === 'copilot_studio_list_environments')).toHaveLength(1)
        expect((await send('/api/studio/connection')).data).toMatchObject({ signedIn: true })
      })
    }
  })
})

describe('the time that the routes allow', () => {
  it('asks the server for the time that each route needs, worked out from the waits that it makes, and not for the 15 seconds that it gives a request', async () => {
    const handlers = new Map<string, (request: unknown, response: unknown) => unknown>()
    const app = {
      get: (path: string, handler: (request: unknown, response: unknown) => unknown) => handlers.set(`GET ${path}`, handler),
      post: (path: string, handler: (request: unknown, response: unknown) => unknown) => handlers.set(`POST ${path}`, handler),
    }
    const service = { overview: async () => ({}), plan: async () => ({}), create: async () => ({}), operation: async () => ({}), stopWaiting: () => ({}) }
    registerProvisioningRoutes(app as unknown as Express, service as unknown as ProvisioningService)

    const allowed: Record<string, number[]> = {}
    for (const [route, handler] of handlers) {
      const timeouts: number[] = []
      const request = { body: {}, params: { id: 'x' }, socket: { setTimeout: (milliseconds: number) => timeouts.push(milliseconds) }, on: () => undefined, off: () => undefined }
      const response = { writableEnded: false, on: () => undefined, off: () => undefined, status() { return this }, json: () => undefined }
      await handler(request, response)
      allowed[route] = timeouts
    }
    expect(Object.keys(allowed).sort()).toEqual([
      'GET /api/studio/provisioning', 'GET /api/studio/provisioning/operations/:id', 'POST /api/studio/provisioning/create', 'POST /api/studio/provisioning/operations/:id/stop', 'POST /api/studio/provisioning/plan',
    ])
    expect(allowed).toEqual({
      'GET /api/studio/provisioning': [PROVISIONING_DEADLINES_MS.overview],
      'POST /api/studio/provisioning/plan': [PROVISIONING_DEADLINES_MS.plan],
      'POST /api/studio/provisioning/create': [PROVISIONING_DEADLINES_MS.create],
      'GET /api/studio/provisioning/operations/:id': [PROVISIONING_DEADLINES_MS.operation],
      // It reads nothing, so it keeps the default of the server.
      'POST /api/studio/provisioning/operations/:id/stop': [],
    })
  })
})
