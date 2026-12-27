import { afterEach, describe, expect, it, vi } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { StudioConnection, environmentList, signInKey, summarizeEnvironment } from './connection.js'
import { FakeBridge, readOnlyTool, writeTool, type FakeBridgeOptions } from './fake-bridge.js'
import { BRIDGE_TOOLS, connectionGrants, approvedPublishGrants, type Grant } from './policy.js'
import { StudioMcpSession } from './session.js'

// The shape bridge 1.0.2 returns: id, displayName, type ("Unknown" when the service gives none) and location.
const environments = [
  { id: '11111111-1111-1111-1111-111111111111', displayName: 'Contoso Dev', type: 'Developer', location: 'unitedstates' },
  { id: '22222222-2222-2222-2222-222222222222', displayName: 'Contoso Prod', type: 'Production', location: 'unitedstates' },
  { id: '33333333-3333-3333-3333-333333333333', displayName: 'Mystery', type: 'Unknown', location: 'Unknown' },
  { id: '44444444-4444-4444-4444-444444444444', displayName: 'Twin', type: 'Sandbox', location: 'unitedstates' },
  { id: '55555555-5555-5555-5555-555555555555', displayName: 'Twin', type: 'Sandbox', location: 'unitedstates' },
]
const developmentId = '11111111-1111-1111-1111-111111111111'
const productionId = '22222222-2222-2222-2222-222222222222'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

function connectionFor(options: FakeBridgeOptions = {}, allowedEnvironmentTypes?: string[], extra: { lockWaitMaxMs?: number; openDelayMs?: number; grants?:readonly Grant[] } = {}) {
  const bridge = new FakeBridge({ environments, onlineTools: [readOnlyTool('get_consumption')], ...options })
  const connection = new StudioConnection({
    allowedEnvironmentTypes,
    ...(extra.lockWaitMaxMs === undefined ? {} : { lockWaitMaxMs: extra.lockWaitMaxMs }),
    now: () => new Date('2026-11-04T12:00:00.000Z'),
    openSession: async () => {
      // A bridge that is not running yet is started by the first call that needs it, which takes time.
      if (extra.openDelayMs) await new Promise<void>(resolveWait => setTimeout(resolveWait, extra.openDelayMs))
      await bridge.start()
      return StudioMcpSession.open({ transport: bridge.clientTransport, grants: extra.grants ?? connectionGrants, negotiation: 'legacy', expectServer: { name: 'copilot-studio-mcp-bridge', versions: ['1.0.2'] } })
    },
  })
  cleanup.push(async () => { await connection.close(); await bridge.close() })
  return { bridge, connection }
}

async function failure(promise: Promise<unknown>): Promise<DetailedApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof DetailedApiError) return error
    throw error
  }
  throw new Error('Expected a DetailedApiError.')
}

async function until(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100 && !condition(); attempt += 1) await new Promise(resolveWait => setTimeout(resolveWait, 10))
  if (!condition()) throw new Error('Condition not reached.')
}

describe('studio connection', () => {
  it('reports a signed-out bridge as not ready without starting sign-in', async () => {
    const { bridge, connection } = connectionFor()
    expect(await connection.status()).toEqual({ transport: 'mcp', bridgeVersion: '1.0.2', ring: 'prod', signedIn: false, signingIn: false, allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'], onlineToolCount: 0, ready: false, checkedAt: '2026-11-04T12:00:00.000Z' })
    expect(bridge.signInCount).toBe(0)
  })

  it('opens sign-in once and reuses a signed-in session instead of replacing it', async () => {
    const { bridge, connection } = connectionFor()
    expect((await connection.connect()).signedIn).toBe(true)
    expect((await connection.connect()).signedIn).toBe(true)
    expect(bridge.signInCount).toBe(1)
  })

  it('requires sign-in before listing or selecting environments', async () => {
    const { connection } = connectionFor()
    expect((await failure(connection.listEnvironments())).code).toBe('STUDIO_SIGNIN_REQUIRED')
    expect((await failure(connection.selectEnvironment('Contoso Dev'))).code).toBe('STUDIO_SIGNIN_REQUIRED')
    expect((await failure(connection.requireReady())).code).toBe('STUDIO_SIGNIN_REQUIRED')
  })

  it('selects an allowed environment by name or identifier and becomes ready', async () => {
    const { connection } = connectionFor({ signedIn: true })
    expect((await failure(connection.requireReady())).code).toBe('STUDIO_ENVIRONMENT_REQUIRED')
    const status = await connection.selectEnvironment('Contoso Dev')
    expect(status).toMatchObject({ signedIn: true, ready: true, onlineToolCount: 1, account: 'tester@example.test', environment: { id: developmentId, name: 'Contoso Dev', type: 'Developer' }, environmentAllowed: true })
    await expect(connection.requireReady()).resolves.toBeDefined()
    expect((await connection.onlineToolList()).map(tool => tool.name)).toEqual(['get_consumption'])
  })

  it('refuses a sandbox selection with a stale sign-in before contacting the selector', async () => {
    const account = { username: 'alex@contoso.test', tenantId: '00000000-0000-4000-8000-000000000001' }
    const otherTenant = { ...account, tenantId: '00000000-0000-4000-8000-000000000002' }
    for (const during of [false, true]) {
      const { connection, bridge } = connectionFor({
        signedIn: true, account,
        onCall: tool => { if (during && tool === BRIDGE_TOOLS.listEnvironments) bridge.setAccount(otherTenant) },
      })
      const key = (await connection.status()).signInKey!
      if (!during) bridge.setAccount(otherTenant)
      expect((await failure(connection.selectEnvironment('Contoso Dev', undefined, key))).code).toBe('STUDIO_SIGNIN_REQUIRED')
      expect(bridge.calls.some(call => call.name === BRIDGE_TOOLS.selectEnvironment)).toBe(false)
    }
  })

  it('refuses production, unknown and unlisted types and never sends a select call for them', async () => {
    const { bridge, connection } = connectionFor({ signedIn: true })
    expect((await failure(connection.selectEnvironment('Contoso Prod'))).code).toBe('STUDIO_ENVIRONMENT_REFUSED')
    expect((await failure(connection.selectEnvironment('Mystery'))).code).toBe('STUDIO_ENVIRONMENT_REFUSED')
    expect(bridge.calls.some(call => call.name === BRIDGE_TOOLS.selectEnvironment)).toBe(false)
  })

  it('does not guess between ambiguous or missing matches', async () => {
    const { connection } = connectionFor({ signedIn: true })
    expect((await failure(connection.selectEnvironment('Twin'))).code).toBe('STUDIO_ENVIRONMENT_NOT_FOUND')
    expect((await failure(connection.selectEnvironment('Nowhere'))).code).toBe('STUDIO_ENVIRONMENT_NOT_FOUND')
    expect((await failure(connection.selectEnvironment('   '))).code).toBe('STUDIO_ENVIRONMENT_NOT_FOUND')
  })

  it('lets the operator widen or disable the type check explicitly, and reports the types that it allows', async () => {
    const wider = connectionFor({ signedIn: true }, ['Production'])
    expect((await wider.connection.selectEnvironment('Contoso Prod')).ready).toBe(true)
    expect((await wider.connection.status()).allowedEnvironmentTypes).toEqual(['production'])
    const any = connectionFor({ signedIn: true }, ['any'])
    expect((await any.connection.selectEnvironment('Mystery')).ready).toBe(true)
    expect((await any.connection.status()).allowedEnvironmentTypes).toEqual(['any'])
    // The list that the status carries is a copy, so a caller cannot widen what the connection allows.
    const status = await wider.connection.status()
    status.allowedEnvironmentTypes.push('any')
    expect((await wider.connection.status()).allowedEnvironmentTypes).toEqual(['production'])
  })

  it('drops the online tools when disconnecting', async () => {
    const { connection } = connectionFor({ signedIn: true })
    await connection.selectEnvironment('Contoso Dev')
    await connection.disconnect()
    expect(await connection.status()).toMatchObject({ signedIn: false, onlineToolCount: 0, ready: false })
  })

  describe('disconnecting when the bridge remembers the sign-in (#103)', () => {
    it('starts the bridge when there is no session yet and tells it to forget, so that the next read cannot bring the sign-in back', async () => {
      // A restarted API has no session, and a bridge that remembers a sign-in restores it as it starts.
      const { bridge, connection } = connectionFor({ signedIn: true, rememberedSignIn: { cleared: true } })
      await connection.disconnect()
      expect(bridge.calls.map(call => call.name)).toContain(BRIDGE_TOOLS.disconnect)
      expect(await connection.status()).toMatchObject({ signedIn: false, ready: false })
    })

    it('says so when the bridge could not remove what it remembered, and is signed out all the same', async () => {
      const { bridge, connection } = connectionFor({ signedIn: true, rememberedSignIn: { cleared: false } })
      await connection.selectEnvironment('Contoso Dev')
      expect(await failure(connection.disconnect())).toMatchObject({ code: 'STUDIO_SIGNOUT_INCOMPLETE' })
      expect(bridge.calls.filter(call => call.name === BRIDGE_TOOLS.disconnect)).toHaveLength(1)
      expect(await connection.status()).toMatchObject({ signedIn: false, onlineToolCount: 0, ready: false })
    })

    it('treats a bridge that reports nothing about a remembered sign-in, or that cleared it, as disconnected', async () => {
      for (const options of [{ signedIn: true }, { signedIn: true, rememberedSignIn: { cleared: true } }]) {
        const { connection } = connectionFor(options)
        await expect(connection.disconnect()).resolves.toBeUndefined()
      }
    })

    it('keeps the failure to remove a remembered sign-in when the refresh of the tools after it fails too, and a retry after signing in again can end it', async () => {
      const remembered = { cleared: false }
      const { connection } = connectionFor({ signedIn: true, rememberedSignIn: remembered })
      await connection.selectEnvironment('Contoso Dev')
      const refresh = vi.spyOn(StudioMcpSession.prototype, 'refreshTools').mockRejectedValueOnce(new Error('The tool list could not be read.'))
      try {
        expect(await failure(connection.disconnect())).toMatchObject({ code: 'STUDIO_SIGNOUT_INCOMPLETE' })
      } finally {
        refresh.mockRestore()
      }
      expect(await connection.status()).toMatchObject({ signedIn: false })
      // The message says to sign in and disconnect again, and that works once the bridge can remove what it remembered.
      remembered.cleared = true
      expect((await connection.connect()).signedIn).toBe(true)
      await expect(connection.disconnect()).resolves.toBeUndefined()
      expect(await connection.status()).toMatchObject({ signedIn: false })
    })

    it('still reports a failed refresh of the tools when nothing remembered is left behind', async () => {
      const { connection } = connectionFor({ signedIn: true, rememberedSignIn: { cleared: true } })
      await connection.selectEnvironment('Contoso Dev')
      const refresh = vi.spyOn(StudioMcpSession.prototype, 'refreshTools').mockRejectedValueOnce(new Error('The tool list could not be read.'))
      try {
        await expect(connection.disconnect()).rejects.toThrow('The tool list could not be read.')
      } finally {
        refresh.mockRestore()
      }
    })

    it('has nothing to disconnect when no bridge is installed or the connection is closed, and says when a bridge cannot start', async () => {
      const missing = new StudioConnection({ openSession: async () => { throw new DetailedApiError('STUDIO_BRIDGE_NOT_INSTALLED', 'The bridge package is not installed.') } })
      await expect(missing.disconnect()).resolves.toBeUndefined()
      const broken = new StudioConnection({ openSession: async () => { throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'The bridge could not be started.') } })
      expect((await failure(broken.disconnect())).code).toBe('STUDIO_MCP_UNAVAILABLE')
      const { connection } = connectionFor({ signedIn: true })
      await connection.close()
      await expect(connection.disconnect()).resolves.toBeUndefined()
    })
  })

  it('maps environment entries of different shapes', () => {
    expect(summarizeEnvironment('abc')).toEqual({ id: 'abc', name: 'abc' })
    expect(summarizeEnvironment({ name: developmentId, properties: { displayName: 'Dev', environmentType: 'Sandbox', region: 'unitedstates' } })).toEqual({ id: developmentId, name: 'Dev', type: 'Sandbox', location: 'unitedstates' })
    expect(summarizeEnvironment({id:'x',isDefault:true,canAuthor:false})).toMatchObject({isDefault:true,canAuthor:false})
    expect(summarizeEnvironment({id:'x',isDefault:'true',canAuthor:'false'})).toEqual({id:'x',name:'x'})
    expect(summarizeEnvironment(42)).toBeUndefined()
    expect(summarizeEnvironment(null)).toBeUndefined()
    expect(summarizeEnvironment({})).toBeUndefined()
  })

  it('prefers the environment GUID over a resource path and ignores a resource type as the environment type', () => {
    const entry = {
      name: developmentId, id: `/providers/Microsoft.BusinessAppPlatform/scopes/admin/environments/${developmentId}`,
      type: 'Microsoft.BusinessAppPlatform/scopes/environments', location: 'unitedstates',
      properties: { displayName: 'Contoso Dev', environmentSku: 'Developer' },
    }
    expect(summarizeEnvironment(entry)).toEqual({ id: developmentId, name: 'Contoso Dev', type: 'Developer', location: 'unitedstates' })
    expect(summarizeEnvironment({ id: `/providers/Microsoft.BusinessAppPlatform/environments/${developmentId}?api-version=1`, displayName: 'Path only' })).toMatchObject({ id: developmentId })
    expect(summarizeEnvironment({ environmentId: developmentId, id: 'other', displayName: 'Explicit' })).toMatchObject({ id: developmentId })
    expect(summarizeEnvironment({ id: 'opaque-id', type: 'Microsoft.Something/environments' })).toEqual({ id: 'opaque-id', name: 'opaque-id' })
  })

  it('uses the display name when an entry carries no identifier, and the type from the highest-priority key', () => {
    expect(summarizeEnvironment({ displayName: 'Only a name' })).toEqual({ id: 'Only a name', name: 'Only a name' })
    expect(summarizeEnvironment({ id: 'x', sku: 'Trial', environmentSku: 'Sandbox', type: 'Production' })).toMatchObject({ type: 'Sandbox' })
    expect(summarizeEnvironment({ id: 'x', type: 'Production' })).toMatchObject({ type: 'Production' })
  })

  it('reads environment lists of several shapes and reports only the structure of one it cannot read', () => {
    const entry = { id: developmentId, displayName: 'Dev' }
    expect(environmentList([entry], 10)).toEqual([{ id: developmentId, name: 'Dev' }])
    expect(environmentList({ value: [entry] }, 10)).toHaveLength(1)
    expect(environmentList({ result: { environments: [entry] }, warnings: [] }, 10)).toHaveLength(1)
    expect(environmentList(entry, 10)).toEqual([{ id: developmentId, name: 'Dev' }])
    expect(environmentList({ environments: [] }, 10)).toEqual([])
    expect(environmentList(undefined, 0)).toEqual([])
    const thrown = (action: () => unknown) => { try { action() } catch (error) { return error as DetailedApiError } return undefined }
    const sameId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    expect(thrown(()=>environmentList([{...entry,id:sameId},{...entry,id:sameId.toUpperCase(),canAuthor:false}],10))?.detail).toContain('duplicate environment')
    const unreadable = thrown(() => environmentList({ result: { items: [{ secretValue: 'do-not-leak', count: 3 }] } }, 80))
    expect(unreadable).toMatchObject({ code: 'STUDIO_CALL_FAILED', detail: expect.stringContaining('unrecognized shape') })
    expect(unreadable?.detail).toContain('"secretValue":"string"')
    expect(unreadable?.detail).not.toContain('do-not-leak')
    expect(thrown(() => environmentList(undefined, 120))).toMatchObject({ detail: expect.stringContaining('not JSON (120 characters)') })
    expect(thrown(() => environmentList({ message: 'nothing here' }, 40))?.detail).toContain('unrecognized shape')
  })

  it.each([{canAuthor:false},{isDefault:true}])('keeps a directory restriction %j for writes while allowing reads and cleanup',async restriction=>{
    const listed={...environments[0], ...restriction}
    const {bridge,connection}=connectionFor({
      signedIn:true,environments:[listed],onlineTools:[writeTool('manage_workflows')],
      statusEnvironment:()=>({id:developmentId,canAuthor:true,isDefault:false}),
    },undefined,{grants:[...approvedPublishGrants,{tool:'manage_workflows',actions:['set_enabled'],sideEffect:'publish'}]})
    const selected=await connection.selectEnvironment(developmentId)
    expect(selected.environment).toMatchObject(restriction)
    const reserve=vi.fn()
    const call=(action:string)=>connection.callOnlineTool('manage_workflows',{action},{beforeSend:reserve})
    for (const action of ['create','publish'])
      expect((await failure(call(action))).code).toBe('STUDIO_ENVIRONMENT_REFUSED')
    expect(reserve).not.toHaveBeenCalled()
    expect(bridge.calls.some(c=>c.name==='manage_workflows')).toBe(false)
    await connection.callOnlineTool('manage_workflows',{action:'list'})
    await connection.callOnlineTool('manage_workflows',{action:'set_enabled',parameters:{enabled:false}})
    expect(bridge.calls.filter(c=>c.name==='manage_workflows')).toHaveLength(2)
    Object.assign(listed,{canAuthor:true,isDefault:false})
    await connection.selectEnvironment(developmentId)
    await call('create')
    expect(reserve).toHaveBeenCalledOnce()
  })

  it('remembers a later denial through partial status and drops directory metadata across tenants',async()=>{
    let denied=false
    const {bridge,connection}=connectionFor({signedIn:true,statusEnvironment:()=>({id:developmentId,...(denied?{canAuthor:false}:{})})})
    await connection.selectEnvironment(developmentId)
    denied=true
    expect((await connection.status()).environment?.canAuthor).toBe(false)
    denied=false
    expect((await connection.status()).environment?.canAuthor).toBe(false)
    bridge.setAccount({username:'tester@example.test',tenantId:'11111111-1111-1111-1111-111111111111'})
    const status=await connection.status()
    expect(status.environment?.canAuthor).toBeUndefined()
    expect(status.ready).toBe(false)
  })

  it('applies a refreshed listing to a selected target without relying on a later status field',async()=>{
    const entry={...environments[0],canAuthor:true}
    const {connection}=connectionFor({signedIn:true,environments:[entry],statusEnvironment:()=>({id:developmentId})})
    expect((await connection.selectEnvironment(developmentId)).environment?.canAuthor).toBeUndefined()
    entry.canAuthor=false
    await connection.listEnvironments()
    expect((await connection.status()).environment?.canAuthor).toBe(false)
    expect(summarizeEnvironment({...entry,canAuthor:true,isDefault:false,properties:{canAuthor:false,isDefault:true}}))
      .toMatchObject({canAuthor:false,isDefault:true})
  })

  it('stops a queued write when the account loses access during preparation',async()=>{
    let denied=false
    const {bridge,connection}=connectionFor({signedIn:true,onlineTools:[writeTool('manage_workflows')],
      statusEnvironment:()=>({id:developmentId,canAuthor:!denied})},undefined,{grants:approvedPublishGrants})
    await connection.selectEnvironment(developmentId)
    const beforeSend=vi.fn()
    const refused=await failure(connection.callOnlineTool('manage_workflows',{action:'create'},{
      prepare:async()=>{denied=true; await connection.status()},beforeSend,
    }))
    expect(refused.code).toBe('STUDIO_ENVIRONMENT_REFUSED')
    expect(beforeSend).not.toHaveBeenCalled()
    expect(bridge.calls.some(c=>c.name==='manage_workflows')).toBe(false)
    expect(connection.uncertainWrite).toBeUndefined()
  })

  it('blocks stale authoring when the directory changes type until an explicit consistent selection',async()=>{
    const listed={...environments[0]}
    const {bridge,connection}=connectionFor({
      signedIn:true,environments:[listed],onlineTools:[writeTool('manage_workflows')],
      statusEnvironment:()=>({id:developmentId,type:'Developer'}),
    },undefined,{grants:approvedPublishGrants})
    expect((await connection.selectEnvironment(developmentId)).ready).toBe(true)
    listed.type='Production'
    await connection.listEnvironments()
    const beforeSend=vi.fn()
    const create=()=>connection.callOnlineTool('manage_workflows',{action:'create'},{beforeSend})
    expect((await failure(create())).code).toBe('STUDIO_ENVIRONMENT_REFUSED')
    expect(beforeSend).not.toHaveBeenCalled()
    expect(bridge.calls.some(c=>c.name==='manage_workflows')).toBe(false)
    expect(await connection.status()).toMatchObject({ready:false,environmentAllowed:false,environment:{typeConflict:true}})
    listed.type='DEVELOPER'
    await connection.listEnvironments()
    expect((await connection.status()).ready).toBe(false)
    expect((await connection.selectEnvironment(developmentId)).ready).toBe(true)
    await create()
    expect(beforeSend).toHaveBeenCalledOnce()
  })

  it('retains a conflicting status through missing type metadata even with a permissive type policy',async()=>{
    let type:string|undefined='Production'
    const {connection}=connectionFor({signedIn:true,statusEnvironment:()=>({id:developmentId,type})},['any'])
    expect((await connection.selectEnvironment(developmentId)).ready).toBe(false)
    type=undefined
    expect((await failure(connection.requireReady())).code).toBe('STUDIO_ENVIRONMENT_REFUSED')
    type='Developer'
    expect((await connection.selectEnvironment(developmentId)).ready).toBe(true)
  })

  it('keeps the environment type from the list when the bridge status omits it', async () => {
    const { connection } = connectionFor({ signedIn: true, statusEnvironment: selected => ({ environmentId: (selected as { id: string }).id }) })
    const status = await connection.selectEnvironment('Contoso Dev')
    expect(status).toMatchObject({ ready: true, environmentAllowed: true, environment: { id: developmentId, name: 'Contoso Dev', type: 'Developer' } })
  })

  it('never lets a remembered type allow an environment the bridge reports differently', async () => {
    const { connection } = connectionFor({ signedIn: true, statusEnvironment: () => ({ id: '22222222-2222-2222-2222-222222222222', displayName: 'Contoso Prod', environmentType: 'Production' }) })
    const status = await connection.selectEnvironment('Contoso Dev')
    expect(status).toMatchObject({ ready: false, environmentAllowed: false, environment: { name: 'Contoso Prod', type: 'Production' } })
    expect((await failure(connection.requireReady())).code).toBe('STUDIO_ENVIRONMENT_REFUSED')
  })

  it('answers status locally while the person completes the sign-in prompt', async () => {
    const { bridge, connection } = connectionFor({ hang: ['copilot_studio_connect'] })
    connection.beginSignIn()
    await until(() => bridge.calls.some(call => call.name === 'copilot_studio_connect'))
    const statusCalls = () => bridge.calls.filter(call => call.name === 'copilot_studio_status').length
    const before = statusCalls()
    const during = await connection.status()
    expect(during).toMatchObject({ signedIn: false, signingIn: true, ready: false, ring: 'prod' })
    await connection.status()
    expect(statusCalls()).toBe(before)
    connection.cancelSignIn()
    for (let attempt = 0; attempt < 50 && (await connection.status()).signingIn; attempt += 1) await new Promise(resolveWait => setTimeout(resolveWait, 10))
    expect((await connection.status()).signingIn).toBe(false)
  })

  it('cancels a pending sign-in before disconnecting, so the sign-in cannot finish afterwards and undo it', async () => {
    const { bridge, connection } = connectionFor({ hang: ['copilot_studio_connect'] })
    connection.beginSignIn()
    await until(() => bridge.calls.some(call => call.name === 'copilot_studio_connect'))
    await connection.disconnect()
    expect(await connection.status()).toMatchObject({ signingIn: false, signedIn: false })
    const names = bridge.calls.map(call => call.name)
    expect(names.lastIndexOf('copilot_studio_disconnect')).toBeGreaterThan(names.indexOf('copilot_studio_connect'))
  })

  it('reports the account the way bridge 1.0.2 does and never surfaces the tenant', async () => {
    const { connection } = connectionFor({ signedIn: true, account: { username: 'alex@contoso.test', tenantId: 'tenant-identifier-1' } })
    const status = await connection.status()
    expect(status.account).toBe('alex@contoso.test')
    expect(JSON.stringify(status)).not.toContain('tenant-identifier-1')
  })

  it('tells the server who is signed in with the tenant, for the checks that need it, and forgets it when signed out', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000001'
    const { connection } = connectionFor({ signedIn: true, account: { username: 'alex@contoso.test', tenantId } })
    expect(await connection.identity()).toEqual({ account: 'alex@contoso.test', tenantId })
    expect(JSON.stringify(await connection.status())).not.toContain(tenantId)
    await connection.disconnect()
    expect(await connection.identity()).toEqual({})
    expect(await connectionFor({ account: { username: 'alex@contoso.test', tenantId } }).connection.identity()).toEqual({})
    expect(await connectionFor({ signedIn: true, account: { username: 'alex@contoso.test' } }).connection.identity()).toEqual({ account: 'alex@contoso.test' })
  })

  it('gives each sign-in a key that changes with the account and with its tenant, and is not made known by it', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000001'
    const keyOf = async (account: { username: string; tenantId?: string }) => (await connectionFor({ signedIn: true, account }).connection.status()).signInKey
    const key = await keyOf({ username: 'alex@contoso.test', tenantId })
    expect(key).toMatch(/^[0-9a-f]{32}$/)
    // The same sign-in has the same key from another connection and however it is written, and the key of a status is the one of the identity.
    expect(await keyOf({ username: 'Alex@Contoso.test', tenantId: tenantId.toUpperCase() })).toBe(key)
    const { connection } = connectionFor({ signedIn: true, account: { username: 'alex@contoso.test', tenantId } })
    expect(signInKey(await connection.identity())).toBe(key)
    expect((await connection.status()).signInKey).toBe(key)
    // The same account name in another tenant is another sign-in, as is another account in the same tenant, and so is one whose tenant is not known.
    expect(await keyOf({ username: 'alex@contoso.test', tenantId: '00000000-0000-4000-8000-0000000000ff' })).not.toBe(key)
    expect(await keyOf({ username: 'sam@contoso.test', tenantId })).not.toBe(key)
    expect(await keyOf({ username: 'alex@contoso.test' })).not.toBe(key)
    // Nobody who is signed out has one, even when the bridge still names an account.
    expect((await connectionFor({ account: { username: 'alex@contoso.test', tenantId } }).connection.status()).signInKey).toBeUndefined()
    expect(signInKey({})).toBeUndefined()
  })

  it('says whether a list of environments is all of what the account can reach', async () => {
    expect(await connectionFor({ signedIn: true }).connection.listEnvironmentsAs('Twin')).toMatchObject({ complete: true, environments: expect.arrayContaining([{ id: developmentId, name: 'Contoso Dev', type: 'Developer', location: 'unitedstates' }]) })
    // The bridge says when entries could not be read, and when a list is too large to list, and an environment that a person expects can be among what is missing.
    expect(await connectionFor({ signedIn: true, environmentListFlags: { unreadableEntries: 2 } }).connection.listEnvironmentsAs('Twin')).toMatchObject({ complete: false })
    expect(await connectionFor({ signedIn: true, environments: [], environmentListFlags: { tooManyEnvironments: true } }).connection.listEnvironmentsAs('Twin')).toMatchObject({ environments: [], complete: false })
    expect(await connectionFor({ signedIn: true, environmentListFlags: { unreadableEntries: 0 } }).connection.listEnvironmentsAs('Twin')).toMatchObject({ complete: true })
    // The list that a caller that does not ask for the detail gets is unchanged.
    expect(await connectionFor({ signedIn: true, environmentListFlags: { unreadableEntries: 2 } }).connection.listEnvironments()).toHaveLength(5)
  })

  it('stops waiting for the bridge when the caller has gone away', async () => {
    const gone = new AbortController()
    gone.abort()
    const early = connectionFor({ signedIn: true })
    expect((await failure(early.connection.listEnvironmentsAs('Twin', gone.signal))).code).toBe('STUDIO_CALL_TIMEOUT')
    expect((await failure(early.connection.identity(gone.signal))).code).toBe('STUDIO_CALL_TIMEOUT')

    const { bridge, connection } = connectionFor({ signedIn: true, hang: ['copilot_studio_list_environments'] })
    const leaving = new AbortController()
    const pending = failure(connection.listEnvironmentsAs('Twin', leaving.signal))
    await until(() => bridge.calls.some(call => call.name === 'copilot_studio_list_environments'))
    leaving.abort()
    expect((await pending).code).toBe('STUDIO_CALL_TIMEOUT')
  })

  it('says who was signed in when a list was read, and does not use a list that was read while the sign-in changed', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000001'
    const signedInAs = { username: 'alex@contoso.test', tenantId }
    const { connection } = connectionFor({ signedIn: true, account: signedInAs })
    expect(await connection.listEnvironmentsAs('Twin')).toMatchObject({ identity: { account: 'alex@contoso.test', tenantId } })
    expect(await connectionFor({ signedIn: true, account: { username: 'alex@contoso.test' } }).connection.listEnvironmentsAs('Twin')).toMatchObject({ identity: { account: 'alex@contoso.test' } })
    expect((await failure(connectionFor({}).connection.listEnvironmentsAs('Twin'))).code).toBe('STUDIO_SIGNIN_REQUIRED')

    // The bridge says that somebody else is signed in while the list is being read. The list is not of the account that it was asked for.
    for (const [name, another] of [['another account', { username: 'sam@contoso.test', tenantId }], ['another tenant', { username: 'alex@contoso.test', tenantId: '00000000-0000-4000-8000-0000000000ff' }]] as const) {
      const handle: { bridge?: FakeBridge } = {}
      const switching = connectionFor({ signedIn: true, account: signedInAs, onCall: tool => { if (tool === 'copilot_studio_list_environments') handle.bridge?.setAccount(another) } })
      handle.bridge = switching.bridge
      const refused = await failure(switching.connection.listEnvironmentsAs('Twin'))
      expect(refused.code, name).toBe('STUDIO_CALL_FAILED')
      expect(refused.detail, name).toContain('sign-in changed while the environments were being listed')
    }
  })

  it('holds the lock that sign-out and environment changes take while it lists, so the sign-in cannot change in the middle of a list', async () => {
    const handle: { connection?: StudioConnection; disconnecting?: Promise<void> } = {}
    const { bridge, connection } = connectionFor({
      signedIn: true,
      // A sign-out is asked for while the list is being read, as a click of a person could.
      onCall: tool => { if (tool === 'copilot_studio_list_environments') handle.disconnecting = handle.connection?.disconnect() },
    })
    handle.connection = connection
    expect(await connection.listEnvironmentsAs('Twin')).toMatchObject({ complete: true, identity: { account: 'tester@example.test' } })
    await handle.disconnecting
    const names = bridge.calls.map(call => call.name)
    const listed = names.indexOf('copilot_studio_list_environments')
    // The sign-out waited: the read of who was signed in after the list came first.
    expect(names[listed + 1]).toBe('copilot_studio_status')
    expect(names.indexOf('copilot_studio_disconnect')).toBeGreaterThan(listed + 1)
  })

  it('does not run a sign-out or an environment change later when its caller has given up while it waited for the lock', async () => {
    const changes = [
      ['a sign-out', (connection: StudioConnection, signal: AbortSignal) => connection.disconnect(signal), 'copilot_studio_disconnect'],
      ['an environment change', (connection: StudioConnection, signal: AbortSignal) => connection.selectEnvironment('Contoso Dev', signal), 'copilot_studio_select_environment'],
    ] as const
    for (const [name, change, tool] of changes) {
      const { bridge, connection } = connectionFor({ signedIn: true })
      let release: () => void = () => undefined
      let held = false
      const holding = connection.runExclusive(() => new Promise<void>(resolveHold => { held = true; release = resolveHold }))
      await until(() => held)
      const gone = new AbortController()
      const waiting = failure(change(connection, gone.signal))
      gone.abort()
      release()
      await holding
      expect((await waiting).code, name).toBe('STUDIO_CALL_TIMEOUT')
      await new Promise(resolveWait => setTimeout(resolveWait, 30))
      expect(bridge.calls.some(call => call.name === tool), name).toBe(false)
      expect(await connection.status(), name).toMatchObject({ signedIn: true })
    }

    // One that is still wanted runs when its turn comes.
    const { bridge, connection } = connectionFor({ signedIn: true })
    let release: () => void = () => undefined
    let held = false
    const holding = connection.runExclusive(() => new Promise<void>(resolveHold => { held = true; release = resolveHold }))
    await until(() => held)
    const wanted = connection.disconnect(new AbortController().signal)
    release()
    await holding
    await wanted
    expect(bridge.calls.some(call => call.name === 'copilot_studio_disconnect')).toBe(true)
  })

  it('refuses what does not get its turn in time as busy, never runs it later, and leaves the work that holds the connection alone', async () => {
    const { connection } = connectionFor({ signedIn: true })
    let release: () => void = () => undefined
    let held = false
    const holding = connection.runExclusive(() => new Promise<string>(resolveHold => { held = true; release = () => resolveHold('held') }))
    await until(() => held)
    const ran: string[] = []
    // Both are turned away while the holder still holds, and neither is left in the queue to run when its turn comes.
    const first = failure(connection.runExclusive(async () => { ran.push('first') }, undefined, 40))
    const second = failure(connection.runExclusive(async () => { ran.push('second') }, undefined, 40))
    expect((await first).code).toBe('STUDIO_CONNECTION_BUSY')
    expect((await second).code).toBe('STUDIO_CONNECTION_BUSY')
    release()
    expect(await holding).toBe('held')
    await connection.runExclusive(async () => { ran.push('third') }, undefined, 1_000)
    expect(ran).toEqual(['third'])

    // A request that has started is not stopped by the limit, which only bounds the wait for a turn.
    const slow = await connection.runExclusive(async () => { await new Promise(resolveWait => setTimeout(resolveWait, 120)); return 'finished' }, undefined, 30)
    expect(slow).toBe('finished')
    await expect(connection.runExclusive(async () => 'next', undefined, 1_000)).resolves.toBe('next')
  })

  it('refuses a read of the environments, a selection and a sign-out as busy when the connection is held for too long, and calls nothing for them', async () => {
    const attempts = [
      ['a read of the environments', (connection: StudioConnection) => connection.listEnvironmentsAs('Twin'), 'copilot_studio_list_environments'],
      ['an environment change', (connection: StudioConnection) => connection.selectEnvironment('Contoso Dev'), 'copilot_studio_select_environment'],
      ['a sign-out', (connection: StudioConnection) => connection.disconnect(), 'copilot_studio_disconnect'],
    ] as const
    for (const [name, attempt, tool] of attempts) {
      const { bridge, connection } = connectionFor({ signedIn: true }, undefined, { lockWaitMaxMs: 40 })
      let release: () => void = () => undefined
      let held = false
      const holding = connection.runExclusive(() => new Promise<void>(resolveHold => { held = true; release = resolveHold }))
      await until(() => held)
      expect((await failure(attempt(connection))).code, name).toBe('STUDIO_CONNECTION_BUSY')
      release()
      await holding
      await new Promise(resolveWait => setTimeout(resolveWait, 30))
      expect(bridge.calls.some(call => call.name === tool), name).toBe(false)
      expect(await connection.status(), name).toMatchObject({ signedIn: true })
    }
  })

  it('counts the start of a bridge that is not running in the time that a read of the environments holds the connection', async () => {
    const { bridge, connection } = connectionFor({ signedIn: true }, undefined, { lockWaitMaxMs: 40, openDelayMs: 200 })
    const listing = connection.listEnvironmentsAs('Twin')
    // The read has the connection and is starting the bridge, so a sign-out that asks for it meanwhile is turned away and not queued.
    expect((await failure(connection.disconnect())).code).toBe('STUDIO_CONNECTION_BUSY')
    expect(await listing).toMatchObject({ complete: true, identity: { account: 'tester@example.test' } })
    expect(bridge.calls.some(call => call.name === 'copilot_studio_disconnect')).toBe(false)
  })

  it('does not let a same-named environment with another identifier inherit the selected type', async () => {
    const { connection } = connectionFor({ signedIn: true, statusEnvironment: () => ({ id: productionId, displayName: 'Contoso Dev' }) })
    const status = await connection.selectEnvironment('Contoso Dev')
    expect(status).toMatchObject({ ready: false, environment: { id: productionId, name: 'Contoso Dev' } })
    expect(status.environment?.type).toBeUndefined()
    expect((await failure(connection.requireReady())).code).toBe('STUDIO_ENVIRONMENT_REFUSED')
  })

  it('keeps the guidance the service sent out of the status and clears it on disconnect', async () => {
    const { connection } = connectionFor({ signedIn: true, serverInstructions: 'Author workflows with the schema.' })
    expect(connection.serviceInstructions).toBeUndefined()
    const status = await connection.selectEnvironment('Contoso Dev')
    expect(connection.serviceInstructions).toBe('Author workflows with the schema.')
    expect(JSON.stringify(status)).not.toContain('Author workflows')
    await connection.disconnect()
    expect(connection.serviceInstructions).toBeUndefined()
  })

  it('puts the bridge error text, on one line, in the developer detail only', async () => {
    const signIn = connectionFor({ toolErrors: { copilot_studio_connect: 'AADSTS50058: session information is not sufficient.\nTrace ID: abc' } })
    const refused = await failure(signIn.connection.connect())
    expect(refused.code).toBe('STUDIO_SIGNIN_REQUIRED')
    expect(refused.detail).toContain('AADSTS50058: session information is not sufficient. Trace ID: abc')
    expect(refused.message).not.toContain('AADSTS')

    const disconnecting = connectionFor({ signedIn: true, toolErrors: { copilot_studio_disconnect: 'REQUEST_IN_PROGRESS: wait for active requests' } })
    await disconnecting.connection.selectEnvironment('Contoso Dev')
    expect(await failure(disconnecting.connection.disconnect())).toMatchObject({ code: 'STUDIO_CALL_FAILED', detail: expect.stringContaining('REQUEST_IN_PROGRESS') })
    // A declined disconnect changes nothing: the selection is still in force.
    expect(await disconnecting.connection.status()).toMatchObject({ signedIn: true, ready: true, environment: { id: developmentId } })
  })

  it('closes a session that is still opening and refuses new work afterwards', async () => {
    let releaseOpen = () => {}
    const gate = new Promise<void>(resolveGate => { releaseOpen = resolveGate })
    const bridge = new FakeBridge({ environments })
    let opened: StudioMcpSession | undefined
    const connection = new StudioConnection({
      openSession: async () => {
        await gate
        await bridge.start()
        opened = await StudioMcpSession.open({ transport: bridge.clientTransport, grants: connectionGrants, negotiation: 'legacy' })
        return opened
      },
    })
    cleanup.push(async () => { await connection.close(); await bridge.close() })
    const pending = connection.status().catch((error: unknown) => error)
    const closing = connection.close()
    releaseOpen()
    await closing
    await pending
    expect(opened?.isOpen).toBe(false)
    expect((await failure(connection.status())).code).toBe('STUDIO_MCP_UNAVAILABLE')
  })

  it('carries an unresolved uncertain write over to the session that replaces a lost one', async () => {
    const grants: Grant[] = [...connectionGrants, { tool: 'manage_agents', actions: ['create'], sideEffect: 'authoring-write' }]
    const bridges: FakeBridge[] = []
    const connection = new StudioConnection({
      openSession: async () => {
        const bridge = new FakeBridge({ signedIn: true, environments, onlineTools: [writeTool('manage_agents')], hang: ['manage_agents'] })
        bridges.push(bridge)
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants, negotiation: 'legacy' })
      },
    })
    cleanup.push(async () => { await connection.close(); for (const bridge of bridges) await bridge.close() })
    await connection.selectEnvironment('Contoso Dev')
    const first = await connection.requireReady()
    expect((await failure(first.call('manage_agents', { action: 'create' }, { timeoutMs: 50 }))).code).toBe('STUDIO_CALL_TIMEOUT')
    expect(first.uncertainWrite?.tool).toBe('manage_agents')

    await bridges[0]!.close()
    await until(() => !first.isOpen)
    await connection.selectEnvironment('Contoso Dev')
    const second = await connection.requireReady()
    expect(second).not.toBe(first)
    expect(second.uncertainWrite?.tool).toBe('manage_agents')
    expect((await failure(second.call('manage_agents', { action: 'create' }))).code).toBe('STUDIO_WRITE_UNCERTAIN')
    expect(bridges[1]!.calls.some(call => call.name === 'manage_agents')).toBe(false)
  })
})

it.each([true, false])('reports actual connector persistence (%s) only while signed in', async credentialsPersisted => {
  const { connection } = connectionFor({ signedIn: true, credentialsPersisted })
  expect((await connection.status()).credentialsPersisted).toBe(credentialsPersisted)
  await connection.disconnect()
  expect(await connection.status()).not.toHaveProperty('credentialsPersisted')
})
