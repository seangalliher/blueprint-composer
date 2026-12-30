import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blueprintJsonSchema, validateBlueprint } from '../src/domain/blueprint.js'
import type { Blueprint, BootstrapData } from '../src/domain/contracts.js'
import { seedScenario } from '../src/domain/recovery.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { createApp, type AppRuntime } from './app.js'
import { writeFakeBridgePackage } from './studio-mcp/bridge-fixture.js'
import { StudioMcpObserver } from './studio-mcp/observe.js'
import type { ManagedProcess } from '../src/domain/process-catalog.js'
import { StudioConnection } from './studio-mcp/connection.js'
import { FakeBridge, readOnlyTool, type FakeBridgeOptions } from './studio-mcp/fake-bridge.js'
import { connectionGrants } from './studio-mcp/policy.js'
import { StudioMcpSession } from './studio-mcp/session.js'

const domain = { blueprintJsonSchema, getSeedBlueprints, seedScenario, validateBlueprint }
const developmentId = '11111111-1111-1111-1111-111111111111'
const environments = [
  { id: developmentId, displayName: 'Contoso Dev', type: 'Developer', location: 'unitedstates' },
  { id: '22222222-2222-2222-2222-222222222222', displayName: 'Contoso Prod', type: 'Production', location: 'unitedstates' },
]

interface Reply { status: number; data: Record<string, unknown> }

describe('Copilot Studio connection routes', () => {
  let directory: string
  const runtimes: AppRuntime[] = []
  const servers: Server[] = []
  const bridges: FakeBridge[] = []

  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'pbc-connection-test-')) })
  afterEach(async () => {
    vi.unstubAllEnvs()
    for (const server of servers.splice(0)) {
      server.closeAllConnections()
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    }
    for (const runtime of runtimes.splice(0)) await runtime.close()
    for (const bridge of bridges.splice(0)) await bridge.close()
    rmSync(directory, { recursive: true, force: true })
  })

  async function start(options: FakeBridgeOptions = {}, env: NodeJS.ProcessEnv = { COPILOT_STUDIO_TRANSPORT: 'mcp' }, realBridge = false) {
    const bridge = new FakeBridge({ environments, onlineTools: [readOnlyTool('get_consumption')], ...options })
    bridges.push(bridge)
    const connection = new StudioConnection({
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: connectionGrants, negotiation: 'legacy' })
      },
    })
    // The real wiring starts the bridge on the first request, so it is the only way to see what a missing bridge looks like.
    const runtime = createApp(domain, { dataDirectory: directory, env, ...(realBridge ? {} : { TEST_ONLY: { studioConnection: connection } }) })
    runtimes.push(runtime)
    const server = createServer(runtime.app)
    servers.push(server)
    await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
    const port = (server.address() as AddressInfo).port
    const send = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<Reply> => new Promise((resolveReply, rejectReply) => {
      const payload = body === undefined ? undefined : JSON.stringify(body)
      const clientRequest = httpRequest({
        hostname: '127.0.0.1', port, path, method,
        headers: { Host: `127.0.0.1:${runtime.configuration.port}`, Connection: 'close', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      }, (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolveReply({ status: response.statusCode!, data: text ? JSON.parse(text) as Record<string, unknown> : {} })
        })
      })
      clientRequest.setTimeout(15_000, () => clientRequest.destroy(new Error('Test HTTP deadline exceeded.')))
      clientRequest.on('error', rejectReply)
      clientRequest.end(payload)
    })
    return { bridge, connection, runtime, send, port }
  }

  async function until(check: () => Promise<boolean>): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (await check()) return
      await new Promise(resolveWait => setTimeout(resolveWait, 20))
    }
    throw new Error('Condition not reached.')
  }

  it('derives Finance settings from the linked design and refuses a revision change during inspection',async()=>{
    const {send}=await start({signedIn:true})
    const [source]=(await send('/api/process-catalog')).data as unknown as ManagedProcess[]
    const design=(await send('/api/blueprints/'+source.blueprintId)).data as unknown as Blueprint
    const plan={kind:'finance',category:'Accounts payable',event:'Invoice submitted',caseKey:'Invoice',
      scope:'One legal entity',company:'NORTH',instance:'Sample'}
    const saved=(await send('/api/blueprints','POST',{...design,nodes:design.nodes.map(n=>
      n.kind==='trigger'?{...n,startPlan:plan}:n)})).data as unknown as Blueprint
    expect(saved.version).toBe(design.version+1)
    const workflowId='11111111-1111-4111-8111-111111111111'
    const link={name:'Invoice review',url:'https://copilotstudio.microsoft.com/environments/'+developmentId+'/flows/'+workflowId,
      lifecycle:'draft',linkedAt:new Date().toISOString(),verification:'user-linked',blueprintVersion:saved.version}
    const p=(await send('/api/process-catalog','POST',{...source,workflows:[link]})).data as unknown as ManagedProcess
    const inspect=(extra:object={})=>send('/api/studio/mcp/linked-start','POST',{processId:p.id,processVersion:p.version,
      blueprintVersion:saved.version,workflowId,environmentId:developmentId,signInKey:'a'.repeat(32),...extra})
    const summary={kind:'finance' as const,checkedAt:new Date().toISOString(),agents:0,erpMcp:0,financeReads:0}
    const read=vi.spyOn(StudioMcpObserver.prototype,'inspectStart').mockResolvedValue(summary)
    try {
      expect((await inspect({plan})).status).toBe(400)
      expect(read).not.toHaveBeenCalled()
      expect((await inspect()).status).toBe(200)
      expect(read.mock.calls[0][4]).toEqual({plan,version:saved.version})
      read.mockImplementationOnce(async()=>{
        expect((await send('/api/blueprints','POST',{...saved,summary:'New policy'})).status).toBe(200)
        return summary
      })
      expect((await inspect()).status).toBe(409)
      expect((await inspect()).status).toBe(409)
      expect((await inspect({blueprintVersion:undefined})).status).toBe(400)
      expect(read).toHaveBeenCalledTimes(2)
      const fresh={blueprintVersion:saved.version+1}
      expect((await inspect(fresh)).status).toBe(200)
      expect(read.mock.calls[2][4]).toBeUndefined()
      // No Finance proposal on either side. A changed design still invalidates this read.
      read.mockImplementationOnce(async()=>{
        const next={...saved,version:fresh.blueprintVersion,summary:'Changed again'}
        expect((await send('/api/blueprints','POST',next)).status).toBe(200)
        return summary
      })
      expect((await inspect(fresh)).status).toBe(409)
    } finally { read.mockRestore() }
  })

  it('binds a reviewed map to one local process, session and previous baseline and refuses content from the client',async()=>{
    const {send,connection}=await start({signedIn:true})
    await send('/api/studio/connection/environment','POST',{environment:'Contoso Dev'})
    const status=await connection.status()
    if(!status.signedIn)throw Error()
    const company=(await send('/api/companies','POST',{name:'Example',version:1,entity:''})).data
    const [source]=(await send('/api/process-catalog')).data as unknown as ManagedProcess[]
    const adopted=(await send('/api/companies/adopt','POST',{companyId:company.id,companyVersion:1,processId:source.id,
      processVersion:source.version,blueprintVersion:1,owner:'Buyer',reviewer:'Lead',metric:'Hours',goal:'Fewer delays',today:'',changes:'',direction:'reduce'})).data
    const workflowId='11111111-1111-4111-8111-111111111111'
    const link={name:'Receipt review',url:'https://copilotstudio.microsoft.com/environments/'+developmentId+'/flows/'+workflowId,
      lifecycle:'draft',linkedAt:new Date().toISOString(),verification:'user-linked',blueprintVersion:1}
    const p=(await send('/api/process-catalog','POST',{...adopted,workflows:[link]})).data as unknown as ManagedProcess
    const target={company:company.id,companyVersion:1,process:p.id,processVersion:p.version,
      blueprint:p.blueprintId,blueprintVersion:1,environmentId:developmentId,workflowId,linkedAt:p.workflows[0].linkedAt}
    const read=vi.spyOn(StudioMcpObserver.prototype,'inspectCurrentState').mockResolvedValue({
      workflowId,environmentId:developmentId,start:{kind:'manual',agents:0,financeReads:0,erpMcp:0,checkedAt:new Date().toISOString()},
      steps:[{label:'Read receipt',role:'Action',id:1,after:[]}],
    })
    try {
      const preview=()=>send('/api/studio/mcp/baseline-preview','POST',{target,previous:null,signInKey:status.signInKey})
      const save=(ticket:unknown,patch:object={})=>send('/api/studio/mcp/baseline-save','POST',{ticket,target,confirmed:true,...patch})
      const prior=await preview()
      expect(prior.status).toBe(200)
      const ticket=prior.data.ticket
      const other=(await preview()).data.ticket
      expect((await save(ticket,{map:prior.data.map})).status).toBe(400)
      expect((await save(ticket,{confirmed:false})).status).toBe(400)
      const saved=await save(ticket)
      expect(saved.status).toBe(200)
      expect((await save(ticket)).status).toBe(409)
      expect((await save(other)).status).toBe(409)
      expect((await preview()).status).toBe(409)
      expect(read).toHaveBeenCalledTimes(2)
      const history=await send('/api/workflow-baselines/history','POST',target)
      expect(history.data).toEqual([saved.data])
      const index=await send('/api/workflow-baselines/company/'+company.id)
      expect(index.data).toEqual([{target,checkedAt:expect.any(String),steps:1}])
      expect(read).toHaveBeenCalledTimes(2)
      expect(JSON.stringify(history.data)).not.toContain(String(ticket))
      expect(JSON.stringify(history.data)).not.toContain(String(status.signInKey))
      const note={target,latest:saved.data.id,revision:0,step:1,value:{role:'Buyer',note:'Check the date',status:'question'}}
      const handoffPath='/api/workflow-baselines/handoff'
      expect((await send(handoffPath,'POST',note)).status).toBe(200)
      expect((await send(handoffPath,'POST',note)).status).toBe(409)
      expect((await send('/api/workflow-baselines/company/'+company.id)).data).toEqual(index.data)
      expect((await send('/api/workflow-baselines/forget','POST',{target,latest:note.latest})).status).toBe(409)
      expect((await send(handoffPath,'POST',{...note,revision:1,value:null})).status).toBe(200)
      expect(read).toHaveBeenCalledTimes(2)
      expect((await send('/api/workflow-baselines/forget','POST',{target,latest:saved.data.id,revision:2})).data).toEqual({removed:true})
      const stale=(await preview()).data.ticket
      await send('/api/studio/connection/disconnect','POST',{})
      expect((await save(stale)).status).toBe(409)
      expect((await send('/api/workflow-baselines/history','POST',target)).data).toEqual([])
    } finally {read.mockRestore()}
  })

  it('selects the MCP transport without any browser generator or draft author', async () => {
    const { send } = await start()
    const bootstrap = (await send('/api/bootstrap')).data as unknown as BootstrapData
    expect(bootstrap.capabilities).toMatchObject({ generatorReady: false, mode: 'native-mcp' })
    expect(JSON.stringify(bootstrap.capabilities)).not.toMatch(/9223|copilotstudio\.preview/)
    expect((await send('/api/health')).data).toEqual({ status: 'ok', generatorReady: false })
    expect((await send('/api/studio-drafts')).data).toEqual({ available: false, busy: false })
  })

  it('does not expose the connection routes under the browser transport', async () => {
    const { send } = await start({}, { COPILOT_STUDIO_TRANSPORT: 'browser' })
    expect((await send('/api/studio/connection')).status).toBe(404)
  })

  it('tells the operator to install the bridge when the real bridge is missing, without saying where it looked', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'pbc-no-bridge-'))
    try {
      vi.stubEnv('PBC_STUDIO_BRIDGE_DIR', empty)
      const { send } = await start({}, { COPILOT_STUDIO_TRANSPORT: 'mcp' }, true)
      const reply = await send('/api/studio/connection')
      expect(reply.status).toBe(503)
      expect(reply.data).toMatchObject({ code: 'STUDIO_BRIDGE_NOT_INSTALLED' })
      expect(String(reply.data.error)).toContain('npm run studio:install --prefix app')
      expect(JSON.stringify(reply.data)).not.toContain(empty)
      // Nothing is cached, so installing the bridge and asking again needs no restart. The stand-in exits at once, so what
      // changes is the error: the bridge is now found, and it cannot be started.
      writeFakeBridgePackage(empty)
      expect((await send('/api/studio/connection')).data).toMatchObject({ code: 'STUDIO_MCP_UNAVAILABLE' })
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  })

  it('reports a signed-out connection without starting sign-in', async () => {
    const { bridge, send } = await start()
    const reply = await send('/api/studio/connection')
    expect(reply).toMatchObject({ status: 200, data: { transport: 'mcp', signedIn: false, signingIn: false, ready: false, onlineToolCount: 0 } })
    expect(bridge.signInCount).toBe(0)
  })

  it('signs in in the background and polls to completion, then selects an allowed environment', async () => {
    const { send, bridge } = await start()
    const started = await send('/api/studio/connection/sign-in', 'POST', {})
    expect(started).toMatchObject({ status: 202, data: { signingIn: true } })
    await until(async () => (await send('/api/studio/connection')).data.signedIn === true)
    expect(bridge.signInCount).toBe(1)

    const listed = await send('/api/studio/connection/environments?query=Contoso')
    expect(listed.status).toBe(200)
    expect((listed.data.environments as { name: string }[]).map(environment => environment.name)).toEqual(['Contoso Dev', 'Contoso Prod'])

    const checked = await send('/api/studio/connection/environments?checked=true')
    const key = (await send('/api/studio/connection')).data.signInKey
    expect(key).toMatch(/^[a-f0-9]{32}$/)
    expect(checked.data).toEqual({ environments: expect.any(Array), complete: true, signInKey: key })
    const stale = await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev', signInKey: '0'.repeat(32) })
    expect(stale.data.code).toBe('STUDIO_SIGNIN_REQUIRED')
    const selected = await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev', signInKey: key })
    expect(selected).toMatchObject({ status: 200, data: { signedIn: true, ready: true, environment: { id: developmentId, type: 'Developer' } } })
    const after = await send('/api/studio/connection/disconnect', 'POST', {})
    expect(after).toMatchObject({ status: 200, data: { signedIn: false, ready: false } })
  })

  it('disconnects a restarted API whose bridge restored a remembered sign-in (#103)', async () => {
    // No status read came first, as after a restart: the bridge restores the sign-in when it starts, and a disconnect has to forget it.
    const { send, bridge } = await start({ signedIn: true, rememberedSignIn: { cleared: true } })
    const done = await send('/api/studio/connection/disconnect', 'POST', {})
    expect(done).toMatchObject({ status: 200, data: { signedIn: false, ready: false } })
    expect(bridge.calls.map(call => call.name)).toContain('copilot_studio_disconnect')
  })

  it('reports a remembered sign-in that the bridge could not remove, in its own words, after signing out (#103)', async () => {
    const { send } = await start({ signedIn: true, rememberedSignIn: { cleared: false } })
    const failed = await send('/api/studio/connection/disconnect', 'POST', {})
    expect(failed).toMatchObject({ status: 502, data: { code: 'STUDIO_SIGNOUT_INCOMPLETE' } })
    expect(String(failed.data.error)).toContain('.copilot-studio-mcp')
    expect(Object.keys(failed.data).sort()).toEqual(['code', 'error'])
    // The sign-out itself happened, so the state read afterwards is signed out.
    expect((await send('/api/studio/connection')).data).toMatchObject({ signedIn: false, ready: false })
  })

  it('cancels a pending sign-in and reports the failure without retrying', async () => {
    const { send, bridge } = await start({ hang: ['copilot_studio_connect'] })
    await send('/api/studio/connection/sign-in', 'POST', {})
    await until(async () => bridge.calls.some(call => call.name === 'copilot_studio_connect'))
    expect((await send('/api/studio/connection')).data.signingIn).toBe(true)
    await send('/api/studio/connection/sign-in/cancel', 'POST', {})
    await until(async () => (await send('/api/studio/connection')).data.signingIn === false)
    expect((await send('/api/studio/connection')).data).toMatchObject({ signedIn: false, lastError: { code: 'STUDIO_CALL_TIMEOUT' } })
    expect(bridge.calls.filter(call => call.name === 'copilot_studio_connect')).toHaveLength(1)
  })

  it('refuses a production environment and leaks no internal detail', async () => {
    const { send, bridge } = await start({ signedIn: true })
    const refused = await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Prod' })
    expect(refused).toMatchObject({ status: 403, data: { code: 'STUDIO_ENVIRONMENT_REFUSED' } })
    expect(Object.keys(refused.data).sort()).toEqual(['code', 'error'])
    expect(JSON.stringify(refused.data)).not.toContain('Production')
    expect(bridge.calls.some(call => call.name === 'copilot_studio_select_environment')).toBe(false)
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Nowhere' })).status).toBe(404)
  })

  it('validates request bodies and queries strictly', async () => {
    const { send } = await start({ signedIn: true })
    for (const body of [{}, { environment: '' }, { environment: 7 }, { environment: 'x', extra: true }, [], 'text']) {
      expect((await send('/api/studio/connection/environment', 'POST', body)).status, JSON.stringify(body)).toBe(400)
    }
    for (const path of ['/api/studio/connection/sign-in', '/api/studio/connection/sign-in/cancel', '/api/studio/connection/disconnect']) {
      expect((await send(path, 'POST', { unexpected: true })).data.code, path).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
    }
    expect((await send(`/api/studio/connection/environments?query=${'x'.repeat(513)}`)).status).toBe(400)
  })

  it('reads the workflows only of the environment that the page asked about, and refuses a question that is not one environment (#108)', async () => {
    const { send, bridge } = await start({ signedIn: true })
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).status).toBe(200)
    const selection={processId:'not-linked',processVersion:1,blueprintVersion:1,workflowId:'11111111-1111-4111-8111-111111111111',
      environmentId:developmentId,signInKey:'a'.repeat(32)}
    expect((await send('/api/studio/mcp/linked-start','POST',selection)).data.code).toBe('NOT_FOUND')
    expect((await send('/api/studio/mcp/linked-start','POST',{...selection,signInKey:''})).data.code).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
    const run={processId:selection.processId,processVersion:1,signInKey:selection.signInKey,companyId:'one',reference:'sample',stage:'baseline',caseId:'one',runId:'run1'}
    expect((await send('/api/studio/mcp/case-run','POST',run)).data.code).toBe('VERSION_CONFLICT')
    expect((await send('/api/studio/mcp/case-run','POST',{...run,workflowId:selection.workflowId})).data.code).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
    const path = '/api/studio/mcp/inventory?environmentId='+developmentId
    const scope = (key:string) => send(path, 'GET', undefined, {'X-Composer-Sign-In':key})
    expect((await scope('invalid')).status).toBe(400)
    const inspection = { workflowId:selection.workflowId, expectedEnvironmentId:developmentId, signInKey:selection.signInKey }
    for (const patch of [{expectedEnvironmentId:undefined},{signInKey:undefined},{signInKey:''},{expectedRevision:''},{expectedRevision:'x'.repeat(513)}]) {
      expect((await send('/api/studio/mcp/import','POST',{...inspection,...patch})).data.code).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
    }
    expect(await send('/api/studio/mcp/import','POST',inspection))
      .toMatchObject({status:409,data:{code:'STUDIO_ENVIRONMENT_MISMATCH'}})
    const stale = await scope('a'.repeat(32))
    expect(stale).toMatchObject({status:409,data:{code:'STUDIO_ENVIRONMENT_MISMATCH'}})
    expect(JSON.stringify(stale.data)).not.toContain('a'.repeat(32))
    // Another tab has selected another environment than the one that this page shows: nothing is read, and the answer says so.
    const other = await send('/api/studio/mcp/inventory?environmentId=33333333-3333-4333-8333-333333333333')
    expect(other).toMatchObject({ status: 409, data: { code: 'STUDIO_ENVIRONMENT_MISMATCH' } })
    expect(bridge.calls.some(call => call.name === 'manage_workflows')).toBe(false)
    for (const query of ['environmentId=', 'environmentId=a&environmentId=b', `environmentId=${'x'.repeat(161)}`]) {
      expect((await send(`/api/studio/mcp/inventory?${query}`)).data.code, query).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
    }
    expect(bridge.calls.some(call => call.name === 'manage_workflows')).toBe(false)
    // Signed out in another tab, the environment that this page shows is not the one in use, and the read says that, not that sign-in is needed.
    expect((await send('/api/studio/connection/disconnect', 'POST', {})).status).toBe(200)
    expect(await send(`/api/studio/mcp/inventory?environmentId=${developmentId}`)).toMatchObject({ status: 409, data: { code: 'STUDIO_ENVIRONMENT_MISMATCH' } })
    expect((await send('/api/studio/mcp/inventory')).data.code).toBe('STUDIO_SIGNIN_REQUIRED')
  })

  it('binds capacity and model guidance to the displayed environment and sign-in',async()=>{
    const {send,bridge}=await start({signedIn:true})
    const selected=await send('/api/studio/connection/environment','POST',{environment:'Contoso Dev'})
    expect(selected.status).toBe(200)
    const header={'X-Composer-Sign-In':selected.data.signInKey}
    const before=bridge.calls.length
    for (const endpoint of ['capacity','models']) {
      const path='/api/studio/mcp/'+endpoint
      for (const query of ['','?environmentId=','?environmentId=a&environmentId=b'])
        expect((await send(path+query,'GET',undefined,header)).data.code).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
      expect((await send(path+'?environmentId=other','GET',undefined,header)).data.code).toBe('STUDIO_ENVIRONMENT_MISMATCH')
      const stale={'X-Composer-Sign-In':'0'.repeat(32)}
      expect((await send(path+'?environmentId='+developmentId,'GET',undefined,stale)).data.code).toBe('STUDIO_ENVIRONMENT_MISMATCH')
    }
    expect(bridge.calls.slice(before).filter(c=>['get_consumption','get_copilot_studio_skills'].includes(c.name))).toEqual([])
  })

  it('rejects foreign origins and hosts on every connection route', async () => {
    const { send, bridge } = await start({ signedIn: true })
    expect((await send('/api/studio/connection/sign-in', 'POST', {}, { Origin: 'https://attacker.test' })).status).toBe(403)
    expect((await send('/api/studio/connection', 'GET', undefined, { Host: 'attacker.test' })).status).toBe(403)
    expect(bridge.calls).toEqual([])
  })

  it('cancels the checks that come before a capacity read when its caller goes away, so that a disconnect is not held up by them (#108)', async () => {
    const { bridge, port, runtime, send } = await start({ signedIn: true })
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).status).toBe(200)
    const statusCalls = () => bridge.calls.filter(call => call.name === 'copilot_studio_status').length
    const before = statusCalls()
    // The status that the read asks for first never answers, as when the bridge is slow, and its caller gives up.
    bridge.hangNext('copilot_studio_status')
    const read = httpRequest({ hostname: '127.0.0.1', port, path: '/api/studio/mcp/capacity', method: 'GET', headers: { Host: `127.0.0.1:${runtime.configuration.port}`, Connection: 'close' } })
    read.on('error', () => undefined)
    read.end()
    await until(async () => statusCalls() === before + 1)
    read.destroy()
    const started = Date.now()
    // The test's own deadline for a reply is five seconds, and the status call would hold the lock for fifteen.
    const reply = await send('/api/studio/connection/disconnect', 'POST', {})
    expect(reply).toMatchObject({ status: 200, data: { signedIn: false } })
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('answers a disconnect request promptly while a sign-in prompt is pending, and the sign-in does not finish afterwards', async () => {
    const { send, bridge } = await start({ hang: ['copilot_studio_connect'] })
    await send('/api/studio/connection/sign-in', 'POST', {})
    await until(async () => bridge.calls.some(call => call.name === 'copilot_studio_connect'))
    const reply = await send('/api/studio/connection/disconnect', 'POST', {})
    expect(reply).toMatchObject({ status: 200, data: { signedIn: false, signingIn: false } })
    expect(bridge.signInCount).toBe(0)
    expect((await send('/api/studio/connection')).data).toMatchObject({ signedIn: false, signingIn: false })
  })

  it('closes the bridge session when the API shuts down', async () => {
    const { connection, runtime, send } = await start({ signedIn: true })
    await send('/api/studio/connection')
    const close = vi.spyOn(connection, 'close')
    await runtime.close()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('captures a read-only contract baseline on the active signed-in session via POST /api/studio/connection/probe (#83)', async () => {
    const { send } = await start({ signedIn: true })
    expect((await send('/api/studio/connection')).data).toMatchObject({ contractVerified: false })
    expect((await send('/api/studio/connection/probe', 'POST', { unexpected: true })).data.code).toBe('INVALID_STUDIO_CONNECTION_REQUEST')
    expect((await send('/api/studio/connection/probe', 'POST', {})).status).toBe(409)
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).status).toBe(200)
    const probed = await send('/api/studio/connection/probe', 'POST', {})
    expect(probed.status).toBe(200)
    expect(probed.data).toMatchObject({
      bridgeVersion: '1.0.2',
      ring: 'prod',
      environmentType: 'Developer',
    })
    expect(Array.isArray(probed.data.onlineTools)).toBe(true)
    expect((probed.data.onlineTools as string[]).length).toBeGreaterThan(0)
    expect((await send('/api/studio/connection')).data).toMatchObject({ contractVerified: true })
  })

  it('tells the same about the contract in the answer to a selection as the status route does, so that a client that keeps the answer does not lose it (#108)', async () => {
    const liveTool = { name: 'get_consumption', description: 'Original live contract', inputSchema: { type: 'object' } }
    const { send } = await start({ signedIn: true, onlineTools: [liveTool] })
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).data).toMatchObject({ ready: true, contractVerified: false })
    expect((await send('/api/studio/connection/probe', 'POST', {})).status).toBe(200)
    const status = (await send('/api/studio/connection')).data
    expect(status).toMatchObject({ ready: true, contractVerified: true })
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).data).toMatchObject({ ready: true, contractVerified: true, contractCapturedAt: status.contractCapturedAt })
    liveTool.description = 'Mutated live contract'
    const drifted = (await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).data
    expect(drifted).toMatchObject({ ready: true, contractVerified: false })
    expect(drifted.contractCapturedAt).toBeUndefined()
    // The answers that cannot be ready say it too, and say what the status route says.
    const cancelled = await send('/api/studio/connection/sign-in/cancel', 'POST', {})
    expect(cancelled.data.contractVerified).toBe((await send('/api/studio/connection')).data.contractVerified)
    const disconnected = await send('/api/studio/connection/disconnect', 'POST', {})
    expect(disconnected.data).toMatchObject({ signedIn: false, ready: false, contractVerified: true })
    expect(disconnected.data.contractVerified).toBe((await send('/api/studio/connection')).data.contractVerified)
  })

  it('reports contractVerified: false when the saved baseline has drifted from live online tools (#83)', async () => {
    const staleBaseline = {
      schemaVersion: 1 as const,
      capturedAt: '2026-01-01T00:00:00.000Z',
      bridge: { version: '1.0.2' },
      ring: 'prod',
      localTools: [],
      onlineTools: [{ name: 'get_copilot_studio_skills', description: 'Old description', inputSchema: { type: 'object' }, fingerprint: '0'.repeat(64) }],
      calls: [],
      fingerprint: '0'.repeat(64),
    }
    const { send } = await start({ signedIn: true }, { studioContractBaseline: async () => staleBaseline })
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).status).toBe(200)
    const status = await send('/api/studio/connection')
    expect(status.status).toBe(200)
    expect(status.data).toMatchObject({ ready: true, contractVerified: false })
    expect(status.data.contractCapturedAt).toBeUndefined()
  })

  it('detects live server-side tool drift after a matching baseline was captured (#83)', async () => {
    const liveTool = { name: 'get_consumption', description: 'Original live contract', inputSchema: { type: 'object' } }
    const { send } = await start({ signedIn: true, onlineTools: [liveTool] })
    expect((await send('/api/studio/connection/environment', 'POST', { environment: 'Contoso Dev' })).status).toBe(200)
    expect((await send('/api/studio/connection/probe', 'POST', {})).status).toBe(200)
    expect((await send('/api/studio/connection')).data).toMatchObject({ ready: true, contractVerified: true })
    liveTool.description = 'Mutated live contract'
    const afterDrift = await send('/api/studio/connection')
    expect(afterDrift.status).toBe(200)
    expect(afterDrift.data).toMatchObject({ ready: true, contractVerified: false })
    expect(afterDrift.data.contractCapturedAt).toBeUndefined()
  })
})
