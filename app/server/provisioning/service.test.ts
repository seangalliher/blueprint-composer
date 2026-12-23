import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../errors.js'
import type { EnvironmentSummary } from '../studio-mcp/connection.js'
import { FAKE_IDENTITY, FakeProvisioner, type FakeProvisionerOptions } from './fake-provisioner.js'
import { nameSearch, ProvisioningService, type ProvisioningStore } from './service.js'
import type { ProvisionerReadiness } from './provisioner.js'
import type { ProvisioningOperation } from './schemas.js'

class MemoryStore implements ProvisioningStore {
  readonly operations = new Map<string, ProvisioningOperation>()
  readonly consumed = new Set<string>()
  consumeProvisioningApproval(input: { approvalHash: string }): void {
    if (this.consumed.has(input.approvalHash)) throw new Error('Approval has already been consumed.')
    this.consumed.add(input.approvalHash)
  }
  saveProvisioningOperation(operation: ProvisioningOperation): void { this.operations.set(operation.id, operation) }
  getProvisioningOperation(id: string): ProvisioningOperation | undefined { return this.operations.get(id) }
  listProvisioningOperations(limit: number): ProvisioningOperation[] {
    return [...this.operations.values()].sort((left, right) => right.startedAt.localeCompare(left.startedAt)).slice(0, limit)
  }
}

const request = { name: 'Composer Sandbox', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' } as const
const otherTenant = '00000000-0000-4000-8000-0000000000ff'
const newEnvironmentId = '44444444-4444-4444-8444-444444444444'

/** What the bridge does with a query: a complete environment identifier (with `Default-` in front or not) is looked up by identifier, and anything else is part of a name. */
function bridgeMatches(environment: EnvironmentSummary, query: string): boolean {
  const wanted = query.trim().toLowerCase()
  const id = wanted.replace(/^default-/, '')
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return environment.id.toLowerCase() === id
  return environment.name.toLowerCase().includes(wanted)
}

function setup(options: { provider?: FakeProvisionerOptions; allowedTypes?: readonly string[] } = {}) {
  const clock = { time: Date.parse('2026-12-20T12:00:00.000Z') }
  const environments: EnvironmentSummary[] = [{ id: '11111111-1111-4111-8111-111111111111', name: 'Contoso Dev', type: 'Developer' }]
  const state = {
    // The account and the tenant are given in another letter case than the tool gives them, as a service may.
    composer: { account: 'Maker@Example.test', tenantId: FAKE_IDENTITY.tenantId.toUpperCase() } as { account?: string; tenantId?: string },
    composerFails: false,
    /** What another read of who is signed in says, which is used for the overview only. */
    overviewIdentity: undefined as undefined | { account?: string; tenantId?: string; signInKey?: string },
    complete: true,
    reads: 0,
    queries: [] as string[],
    log: [] as string[],
    onList: undefined as undefined | (() => void | Promise<void>),
    afterToolRead: undefined as undefined | (() => void),
  }
  const store = new MemoryStore()
  const provider = new FakeProvisioner({ ...options.provider })
  const readiness = provider.readiness.bind(provider)
  provider.readiness = async () => {
    state.log.push('tool')
    const answer = await readiness()
    state.afterToolRead?.()
    return answer
  }
  const service = new ProvisioningService({
    provider, store, allowedTypes: options.allowedTypes ?? ['sandbox', 'developer'],
    composerIdentity: async () => {
      state.log.push('composer')
      if (state.composerFails) throw new Error('The bridge is not installed.')
      return state.overviewIdentity ?? state.composer
    },
    listEnvironments: async query => {
      state.log.push('list')
      state.reads += 1
      state.queries.push(query)
      // Who is signed in is read with the list, as the connection does, so the identity that comes back is the one that the list was read as.
      const identity = { ...state.composer }
      if (!identity.account) throw new ApiError('STUDIO_SIGNIN_REQUIRED')
      await state.onList?.()
      return { environments: environments.filter(environment => bridgeMatches(environment, query)), complete: state.complete, identity }
    },
    now: () => new Date(clock.time),
  })
  return { service, provider, store, clock, environments, state }
}

type Context = ReturnType<typeof setup>

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try { await promise } catch (error) { if (error instanceof ApiError) return error; throw error }
  throw new Error('Expected the call to fail.')
}

const confirmation = (issued: { planId: string; planHash: string; plan: { request: { name: string } } }) => ({ planId: issued.planId, planHash: issued.planHash, confirmName: issued.plan.request.name })
const withIdentity = (context: Context, change: Partial<NonNullable<ProvisionerReadiness['identity']>>) => {
  context.provider.state = { ...context.provider.state, identity: { ...FAKE_IDENTITY, ...change } }
}

describe('creating an environment from a reviewed plan (#109)', () => {
  describe('the plan', () => {
    it('names what will be made and the identities, and is bound to them by a hash that changes with anything in it', async () => {
      const context = setup()
      const { service, state } = context
      const issued = await service.plan(request)
      expect(issued.plan).toMatchObject({
        provider: 'fake', providerIdentity: FAKE_IDENTITY, composerIdentity: { account: 'maker@example.test', tenantId: FAKE_IDENTITY.tenantId }, request, blockers: [],
        issuedAt: '2026-12-20T12:00:00.000Z', expiresAt: '2026-12-20T12:10:00.000Z',
      })
      expect(issued.plan.cost).toContain('Not known')
      expect(issued.plan.notes.join(' ')).toContain('1 GB')
      // The list is asked for the name, so that a tenant with many environments is not read in full.
      expect(state.queries).toEqual(['Composer Sandbox'])

      const hashes = new Set([issued.planHash])
      for (const change of [{ name: 'Composer Sandbox 2' }, { type: 'Developer' }, { region: 'europe' }, { currency: 'EUR' }, { language: 'French' }, { domain: 'composer-sbx' }] as const) {
        hashes.add((await service.plan({ ...request, ...change })).planHash)
      }
      // The same request made again is the same plan, however it was spelled.
      expect((await service.plan({ ...request, region: ' UnitedStates ', currency: 'usd' })).planHash).toBe(issued.planHash)
      // Who it will be made as is part of the plan.
      withIdentity(context, { objectId: '00000000-0000-4000-8000-0000000000a9' })
      hashes.add((await service.plan(request)).planHash)
      expect(hashes.size).toBe(8)
    })

    it('refuses a request that is not valid, a type that is not offered, and a person who is not signed in', async () => {
      const { service, state } = setup({ allowedTypes: ['sandbox'] })
      for (const bad of [{ ...request, name: 'ab' }, { ...request, name: '-Bad' }, { ...request, type: 'Production' }, { ...request, region: 'us east' }, { ...request, currency: 'DOLLARS' }, { ...request, domain: 'a--b' }, { ...request, extra: 1 }, 'text', null]) {
        expect((await failure(service.plan(bad))).code, JSON.stringify(bad)).toBe('INVALID_PROVISIONING_REQUEST')
      }
      expect((await failure(service.plan({ ...request, type: 'Developer' }))).code).toBe('PROVISIONING_TYPE_REFUSED')
      state.composer = {}
      expect((await failure(service.plan(request))).code).toBe('STUDIO_SIGNIN_REQUIRED')
    })

    it('is shown with its blockers, and cannot be confirmed with one', async () => {
      const cases: [string, (context: Context) => void, string][] = [
        ['a name that is in use, in any letter case', context => { context.environments.push({ id: '22222222-2222-4222-8222-222222222222', name: 'COMPOSER SANDBOX', type: 'Sandbox' }) }, 'already exists'],
        ['another account', context => { withIdentity(context, { account: 'someone.else@example.test' }) }, 'acts as someone.else@example.test'],
        ['another tenant', context => { withIdentity(context, { tenantId: otherTenant }) }, `acts in tenant ${otherTenant}`],
        ['a Composer sign-in whose tenant is not known', context => { context.state.composer = { account: 'maker@example.test' } }, 'could not read the tenant'],
        ['a tool that is not installed', context => { context.provider.state = { provider: 'fake', installed: false, problems: ['Install the tool.'] } }, 'Install the tool.'],
        ['a tool that is not signed in', context => { context.provider.state = { provider: 'fake', installed: true, problems: ['Sign the tool in.'] } }, 'Sign the tool in.'],
        ['a tool that does not say who it acts as', context => { context.provider.state = { provider: 'fake', installed: true, problems: [] } }, 'did not say who it acts as'],
        ['a list that is not complete', context => { context.state.complete = false }, 'could not be read completely'],
      ]
      for (const [name, change, text] of cases) {
        const context = setup()
        change(context)
        const issued = await context.service.plan(request)
        expect(issued.plan.blockers.join(' '), name).toContain(text)
        expect((await failure(context.service.create(confirmation(issued)))).code, name).toBe('PROVISIONING_BLOCKED')
        expect(context.store.consumed.size, name).toBe(0)
        expect(context.provider.created, name).toEqual([])
      }
    })
  })

  describe('the confirmation', () => {
    it('is typed, bound to the plan, single-use, and sends one request as the identity that the plan names', async () => {
      const { service, provider, store } = setup()
      const issued = await service.plan(request)
      const confirm = confirmation(issued)

      // What does not match the plan that was shown changes nothing, and does not spend it.
      for (const [name, wrong] of [['the name in another case', { confirmName: 'composer sandbox' }], ['another hash', { planHash: 'a'.repeat(64) }]] as const) {
        expect((await failure(service.create({ ...confirm, ...wrong }))).code, name).toBe('PROVISIONING_CONFIRMATION_MISMATCH')
      }
      expect((await failure(service.create({ ...confirm, planId: crypto.randomUUID() }))).code).toBe('PROVISIONING_PLAN_EXPIRED')
      expect((await failure(service.create({ ...confirm, extra: true }))).code).toBe('INVALID_PROVISIONING_REQUEST')
      expect(provider.created).toEqual([])
      expect(store.consumed.size).toBe(0)

      const operation = await service.create(confirm)
      expect(operation).toMatchObject({
        state: 'submitted', provider: 'fake', providerIdentity: FAKE_IDENTITY, composerIdentity: { account: 'maker@example.test', tenantId: FAKE_IDENTITY.tenantId },
        request, planHash: issued.planHash, providerOutput: 'Accepted.', hintEnvironmentIds: [],
      })
      expect(provider.created).toEqual([request])
      expect(provider.expected).toEqual([FAKE_IDENTITY])
      expect([...store.consumed]).toEqual([issued.planHash])
      expect(store.operations.get(operation.id)).toEqual(operation)

      // The same confirmation again finds nothing to spend.
      expect((await failure(service.create(confirm))).code).toBe('PROVISIONING_PLAN_EXPIRED')
      expect(provider.created).toHaveLength(1)
    })

    it('reads who the Composer is with the list, and who the tool is after it, as late as it can before it spends the confirmation', async () => {
      const { service, state, store } = setup()
      const issued = await service.plan(request)
      state.log.length = 0
      await service.create(confirmation(issued))
      // The identity of the Composer comes with the list, so it is of the list that is compared and not of another read.
      expect(state.log).toEqual(['list', 'tool'])
      expect(store.consumed.size).toBe(1)
    })

    it('is decided by who the list was read as, and not by another read of who is signed in', async () => {
      const context = setup()
      // Another read says that somebody else is signed in. It is not what the list was read as, so it decides nothing.
      context.state.overviewIdentity = { account: 'other@example.test', tenantId: otherTenant }
      const issued = await context.service.plan(request)
      expect(issued.plan.blockers).toEqual([])
      expect(issued.plan.composerIdentity).toMatchObject({ account: 'maker@example.test', tenantId: FAKE_IDENTITY.tenantId })
      const operation = await context.service.create(confirmation(issued))
      context.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      context.clock.time += 10_000
      expect(await context.service.operation(operation.id)).toMatchObject({ state: 'available', environmentId: newEnvironmentId })
    })

    it('expires after ten minutes, and also when it expires while it is checked', async () => {
      const first = setup()
      const issued = await first.service.plan(request)
      first.clock.time += 10 * 60_000
      expect((await failure(first.service.create(confirmation(issued)))).code).toBe('PROVISIONING_PLAN_EXPIRED')
      expect(first.provider.created).toEqual([])

      const second = setup()
      const slow = await second.service.plan(request)
      // A read that takes long enough for the plan to run out is not one that the confirmation can be spent after.
      second.state.onList = () => { second.clock.time += 11 * 60_000 }
      expect((await failure(second.service.create(confirmation(slow)))).code).toBe('PROVISIONING_PLAN_EXPIRED')
      expect(second.store.consumed.size).toBe(0)
      expect(second.provider.created).toEqual([])
    })

    it('is sent once when two confirmations arrive together, and the second is refused at once and not queued', async () => {
      const { service, provider } = setup()
      const issued = await service.plan(request)
      const confirm = confirmation(issued)
      const results = await Promise.allSettled([service.create(confirm), service.create(confirm)])
      expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
      // The second is turned away while the first is handled, and it is not left to wait for the first and then be refused for a plan that was spent.
      expect(((results.find(result => result.status === 'rejected') as PromiseRejectedResult).reason as ApiError).code).toBe('PROVISIONING_BUSY')
      expect(provider.created).toHaveLength(1)
    })

    it('turns away a confirmation while another is handled, and does not run it later', async () => {
      const context = setup()
      const first = await context.service.plan(request)
      const second = await context.service.plan({ ...request, name: 'Another Sandbox' })
      let release: () => void = () => undefined
      context.state.onList = () => new Promise<void>(resolve => { release = resolve })
      const handling = context.service.create(confirmation(first))
      await vi.waitFor(() => expect(context.state.reads).toBeGreaterThan(2))
      // The first is held in its checks, and the second is refused at once. Nothing is queued behind it.
      expect((await failure(context.service.create(confirmation(second)))).code).toBe('PROVISIONING_BUSY')
      context.state.onList = undefined
      release()
      expect((await handling).state).toBe('submitted')
      await new Promise(resolveWait => setTimeout(resolveWait, 20))
      expect(context.provider.created).toEqual([request])
      expect(context.store.consumed.size).toBe(1)
    })

    it('does not spend a confirmation for a page that has gone, and sends what is spent whatever happens to the page', async () => {
      const gone = setup()
      const issued = await gone.service.plan(request)
      const controller = new AbortController()
      gone.state.onList = () => { controller.abort() }
      expect((await failure(gone.service.create(confirmation(issued), controller.signal))).code).toBe('STUDIO_CALL_TIMEOUT')
      expect(gone.store.consumed.size).toBe(0)
      expect(gone.provider.created).toEqual([])
      // Nothing was spent, so the same confirmation can still be given.
      gone.state.onList = undefined
      expect((await gone.service.create(confirmation(issued))).state).toBe('submitted')
      expect(gone.provider.created).toHaveLength(1)

      // Once it is spent the page no longer matters: the request is sent and its outcome is kept.
      const spent = setup({ provider: { onCreate: () => { late.abort() } } })
      const late = new AbortController()
      const operation = await spent.service.create(confirmation(await spent.service.plan(request)), late.signal)
      expect(operation.state).toBe('submitted')
      expect(spent.provider.created).toHaveLength(1)
      expect(spent.store.operations.get(operation.id)?.state).toBe('submitted')
    })

    it('does not start a second creation while one is waited for', async () => {
      const { service, provider } = setup()
      await service.create(confirmation(await service.plan(request)))
      const second = await service.plan({ ...request, name: 'Another Sandbox' })
      expect((await failure(service.create(confirmation(second)))).code).toBe('PROVISIONING_BUSY')
      expect(provider.created).toHaveLength(1)
    })

    it('is refused, and not spent, when what the plan was made for has changed', async () => {
      const changes: [string, (context: Context) => void, string][] = [
        ['the Composer signed in as someone else', context => { context.state.composer = { ...context.state.composer, account: 'other@example.test' } }, 'PROVISIONING_PLAN_STALE'],
        ['the Composer signed in to another tenant', context => { context.state.composer = { ...context.state.composer, tenantId: otherTenant } }, 'PROVISIONING_PLAN_STALE'],
        ['the tool signed in as someone else', context => { withIdentity(context, { account: 'other@example.test' }) }, 'PROVISIONING_PLAN_STALE'],
        ['the tool signed in to another tenant', context => { withIdentity(context, { tenantId: otherTenant }) }, 'PROVISIONING_PLAN_STALE'],
        ['the tool signed in as another directory identity', context => { withIdentity(context, { objectId: '00000000-0000-4000-8000-0000000000a9' }) }, 'PROVISIONING_PLAN_STALE'],
        ['the tool gone', context => { context.provider.state = { provider: 'fake', installed: false, problems: ['Install the tool.'] } }, 'PROVISIONING_PLAN_STALE'],
        ['an environment of that name that now exists', context => { context.environments.push({ id: '33333333-3333-4333-8333-333333333333', name: 'composer sandbox' }) }, 'PROVISIONING_PLAN_STALE'],
        ['a list that is no longer complete', context => { context.state.complete = false }, 'PROVISIONING_LIST_INCOMPLETE'],
        ['the Composer signed out', context => { context.state.composer = {} }, 'STUDIO_SIGNIN_REQUIRED'],
      ]
      for (const [name, change, code] of changes) {
        const context = setup()
        const issued = await context.service.plan(request)
        change(context)
        expect((await failure(context.service.create(confirmation(issued)))).code, name).toBe(code)
        expect(context.store.consumed.size, name).toBe(0)
        expect(context.provider.created, name).toEqual([])
        expect([...context.store.operations.values()], name).toEqual([])
      }
    })

    it('does not send a request when the tool turns out to act as someone else after the checks, and says so', async () => {
      const context = setup()
      const issued = await context.service.plan(request)
      // The tool is signed in as someone else in the moment between the last check and the request.
      context.state.afterToolRead = () => { withIdentity(context, { account: 'other@example.test' }) }
      const operation = await context.service.create(confirmation(issued))
      expect(operation).toMatchObject({ state: 'refused', providerOutput: expect.stringContaining('someone else') })
      expect(context.provider.created).toEqual([])
      expect(context.provider.expected).toEqual([FAKE_IDENTITY])
      expect(context.store.consumed.size).toBe(1)
    })

    it('reports what the provider answered, and never sends the request again', async () => {
      for (const [outcome, state] of [['accepted', 'submitted'], ['refused', 'refused'], ['uncertain', 'uncertain'], ['throws', 'uncertain']] as const) {
        const { service, provider, store } = setup({ provider: { outcome, output: `\u001b[31m${outcome}\u001b[0m\u0007 output` } })
        const operation = await service.create(confirmation(await service.plan(request)))
        expect(operation.state, outcome).toBe(state)
        expect(operation.providerOutput, outcome).toBe(outcome === 'throws' ? 'The fake provider stopped without an answer.' : `${outcome} output`)
        expect(operation.note, outcome).toBeTruthy()
        expect(provider.created, outcome).toHaveLength(1)
        expect(store.consumed.size, outcome).toBe(1)
      }
      // A tool that changed who it acts as while the request was being sent has not said who the request ran as.
      const changed = setup({ provider: { identityAfterCreate: { ...FAKE_IDENTITY, tenantId: otherTenant } } })
      expect(await changed.service.create(confirmation(await changed.service.plan(request)))).toMatchObject({ state: 'uncertain', providerOutput: expect.stringContaining('changed who it acts as') })
    })

    it('keeps an identifier that the provider names as an environment\'s only when the request was accepted', async () => {
      // Only an identifier that is labeled as an environment's is kept: a tenant, an operation or a directory identifier is not one.
      const named = `Operation Id: 99999999-9999-4999-8999-999999999999\nTenant Id: ${FAKE_IDENTITY.tenantId}\nEnvironment Id: ${newEnvironmentId.toUpperCase()}\nhttps://admin.example.test/environments/${newEnvironmentId}/hub`
      const accepted = setup({ provider: { output: named } })
      expect((await accepted.service.create(confirmation(await accepted.service.plan(request)))).hintEnvironmentIds).toEqual([newEnvironmentId])
      const refused = setup({ provider: { outcome: 'refused', output: named } })
      expect((await refused.service.create(confirmation(await refused.service.plan(request)))).hintEnvironmentIds).toEqual([])
    })

    it('reads a request that was being sent when the process ended as one with an unknown outcome', async () => {
      const { service, store } = setup()
      const operation = await service.create(confirmation(await service.plan(request)))
      store.saveProvisioningOperation({ ...operation, state: 'submitting' })
      expect((await service.operation(operation.id)).state).toBe('uncertain')
      expect(store.operations.get(operation.id)?.state).toBe('uncertain')
    })
  })

  describe('finding the new environment', () => {
    async function submitted(options: Parameters<typeof setup>[0] = {}) {
      const context = setup(options)
      const operation = await context.service.create(confirmation(await context.service.plan(request)))
      context.state.reads = 0
      return { ...context, operation }
    }

    it('waits until an environment of that name and type is in the list, and reads the list only when asked and at most every few seconds', async () => {
      const { service, operation, environments, state, clock } = await submitted()
      expect((await service.operation(operation.id)).state).toBe('submitted')
      expect((await service.operation(operation.id)).state).toBe('submitted')
      expect(state.reads).toBe(1)

      clock.time += 10_000
      environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'sandbox' })
      const found = await service.operation(operation.id)
      expect(found).toMatchObject({ state: 'available', environmentId: newEnvironmentId, correlation: 'name' })
      // Environment names are not unique, and the provider did not name this one, so it is not presented as certain.
      expect(found.note).toContain('cannot prove')
      // An answer that was found stays, and the list is not read again for it.
      await service.operation(operation.id)
      expect(state.reads).toBe(2)
    })

    it('recognizes the environment by an identifier that the provider named, even when other environments have its name', async () => {
      const { service, operation, environments } = await submitted({ provider: { output: `Request accepted.\nEnvironment Id: ${newEnvironmentId}` } })
      expect(operation.hintEnvironmentIds).toEqual([newEnvironmentId])
      environments.push({ id: '55555555-5555-4555-8555-555555555555', name: 'Composer Sandbox', type: 'Sandbox' }, { id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      const found = await service.operation(operation.id)
      expect(found).toMatchObject({ state: 'available', environmentId: newEnvironmentId, correlation: 'id' })
      expect(found.note).not.toContain('cannot prove')
    })

    it('keeps waiting for the environment that the provider named, and does not take another with the name for it', async () => {
      const { service, operation, environments, clock, store } = await submitted({ provider: { output: `Environment Id: ${newEnvironmentId}` } })
      // Somebody else made an environment of that name and type while the one that the provider named is not listed yet.
      environments.push({ id: '55555555-5555-4555-8555-555555555555', name: 'Composer Sandbox', type: 'Sandbox' })
      const waiting = await service.operation(operation.id)
      expect(waiting).toMatchObject({ state: 'submitted' })
      expect(waiting.environmentId).toBeUndefined()
      expect(waiting.note).toContain('not the one that the provider named')
      expect(store.operations.get(operation.id)?.state).toBe('submitted')
      // The one that was named appears, and it is the one that is found, and not the one that was listed first.
      clock.time += 10_000
      environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      expect(await service.operation(operation.id)).toMatchObject({ state: 'available', environmentId: newEnvironmentId, correlation: 'id' })
    })

    it('says that it cannot tell, and not that nothing appeared, when the named environment never appears but another with the name does', async () => {
      const { service, operation, environments, clock } = await submitted({ provider: { output: `Environment Id: ${newEnvironmentId}` } })
      environments.push({ id: '55555555-5555-4555-8555-555555555555', name: 'Composer Sandbox', type: 'Sandbox' })
      clock.time += 91 * 60_000
      expect(await service.operation(operation.id)).toMatchObject({ state: 'ambiguous' })
    })

    it('does not guess between environments that the provider named', async () => {
      const second = '66666666-6666-4666-8666-666666666666'
      const { service, operation, environments } = await submitted({ provider: { output: `Environment Id: ${newEnvironmentId}\nEnvironment Id: ${second}` } })
      environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' }, { id: second, name: 'Composer Sandbox', type: 'Sandbox' })
      const result = await service.operation(operation.id)
      expect(result.state).toBe('ambiguous')
      expect(result.environmentId).toBeUndefined()
    })

    it('does not guess when it cannot tell which environment is the new one', async () => {
      const cases: [string, EnvironmentSummary[]][] = [
        ['two with the name', [{ id: '55555555-5555-4555-8555-555555555555', name: 'Composer Sandbox', type: 'Sandbox' }, { id: '66666666-6666-4666-8666-666666666666', name: 'composer sandbox', type: 'Sandbox' }]],
        ['one of another type', [{ id: '55555555-5555-4555-8555-555555555555', name: 'Composer Sandbox', type: 'Production' }]],
        ['one whose type is not shown', [{ id: '55555555-5555-4555-8555-555555555555', name: 'Composer Sandbox' }]],
      ]
      for (const [name, listed] of cases) {
        const { service, operation, environments, store } = await submitted()
        environments.push(...listed)
        const result = await service.operation(operation.id)
        expect(result.state, name).toBe('ambiguous')
        expect(result.environmentId, name).toBeUndefined()
        expect(store.operations.get(operation.id)?.state, name).toBe('ambiguous')
      }
    })

    it('gives up after ninety minutes without creating anything again', async () => {
      const late = await submitted()
      late.clock.time += 91 * 60_000
      expect(await late.service.operation(late.operation.id)).toMatchObject({ state: 'timed-out' })
      expect(late.provider.created).toHaveLength(1)
    })

    it('does not look in the list of another account or tenant', async () => {
      const cases: [string, (context: Context) => void][] = [
        ['another account', context => { context.state.composer = { ...context.state.composer, account: 'other@example.test' } }],
        ['another tenant', context => { context.state.composer = { ...context.state.composer, tenantId: otherTenant } }],
        ['a tenant that is not known', context => { context.state.composer = { account: 'maker@example.test' } }],
      ]
      for (const [name, change] of cases) {
        const context = await submitted()
        // An environment of that name in the other list would otherwise be taken for this one.
        context.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
        change(context)
        expect((await failure(context.service.operation(context.operation.id))).code, name).toBe('PROVISIONING_ACCOUNT_CHANGED')
        expect(context.store.operations.get(context.operation.id)?.state, name).toBe('submitted')
        expect(context.store.operations.get(context.operation.id)?.environmentId, name).toBeUndefined()
        // A look that could not be made does not hold back the next one: signing in as the account again is enough to ask at once.
        context.state.composer = { account: 'Maker@Example.test', tenantId: FAKE_IDENTITY.tenantId.toUpperCase() }
        expect(await context.service.operation(context.operation.id), name).toMatchObject({ state: 'available', environmentId: newEnvironmentId })
      }
    })

    it('does not take a list that is not complete for an answer, even after ninety minutes', async () => {
      const context = await submitted()
      context.state.complete = false
      context.clock.time += 91 * 60_000
      expect((await failure(context.service.operation(context.operation.id))).code).toBe('PROVISIONING_LIST_INCOMPLETE')
      expect(context.store.operations.get(context.operation.id)?.state).toBe('submitted')
      context.state.complete = true
      context.clock.time += 10_000
      expect(await context.service.operation(context.operation.id)).toMatchObject({ state: 'timed-out' })
    })

    it('looks one at a time, so that the second look sees what the first found', async () => {
      const context = await submitted()
      context.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      let release: () => void = () => undefined
      context.state.onList = () => new Promise<void>(resolve => { release = resolve })
      const first = context.service.operation(context.operation.id)
      const second = context.service.operation(context.operation.id)
      await vi.waitFor(() => expect(context.state.reads).toBe(1))
      release()
      const [one, two] = await Promise.all([first, second])
      expect(one.state).toBe('available')
      expect(two).toEqual(one)
      expect(context.state.reads).toBe(1)
    })

    it('never writes over an answer that was settled while it looked', async () => {
      const context = await submitted()
      context.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      context.state.onList = () => { context.store.saveProvisioningOperation({ ...context.operation, state: 'timed-out', note: 'Settled elsewhere.' }) }
      const result = await context.service.operation(context.operation.id)
      expect(result).toMatchObject({ state: 'timed-out', note: 'Settled elsewhere.' })
      expect(context.store.operations.get(context.operation.id)).toMatchObject({ state: 'timed-out', note: 'Settled elsewhere.' })
    })

    it('asks for a name that has the shape of an identifier by all of it but its last character, because the bridge would look it up as an identifier', async () => {
      for (const named of ['4a1b2c3d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', 'Default-4A1B2C3D-5E6F-4A7B-8C9D-0E1F2A3B4C5D']) {
        // The bridge reads these as the identifier of an environment, and finds nothing that has them as a name.
        const context = setup()
        context.environments.push({ id: '77777777-7777-4777-8777-777777777777', name: named, type: 'Sandbox' })
        const plan = await context.service.plan({ ...request, name: named })
        expect(context.state.queries.at(-1), named).toBe(named.slice(0, -1))
        expect(plan.plan.blockers.join(' '), named).toContain('already exists')

        // With no such environment the plan can be confirmed, and the one that appears afterwards is found by the name.
        const free = setup()
        const issued = await free.service.plan({ ...request, name: named })
        expect(issued.plan.blockers, named).toEqual([])
        const operation = await free.service.create(confirmation(issued))
        free.environments.push({ id: newEnvironmentId, name: named, type: 'Sandbox' })
        expect(await free.service.operation(operation.id), named).toMatchObject({ state: 'available', environmentId: newEnvironmentId, correlation: 'name' })
      }
      // A name that does not have that shape is asked for as it is, and so is one that only has part of it.
      expect(nameSearch('Composer Sandbox')).toBe('Composer Sandbox')
      expect(nameSearch('  Composer Sandbox  ')).toBe('Composer Sandbox')
      expect(nameSearch('Lab 4a1b2c3d-5e6f-4a7b-8c9d-0e1f2a3b4c5d')).toBe('Lab 4a1b2c3d-5e6f-4a7b-8c9d-0e1f2a3b4c5d')
      expect(nameSearch('4a1b2c3d-5e6f-4a7b-8c9d-0e1f2a3b4c5')).toBe('4a1b2c3d-5e6f-4a7b-8c9d-0e1f2a3b4c5')
    })

    it('does not take one of several identifiers that the provider named for the one that was made, nor one whose type is known and is not the requested one', async () => {
      const second = '66666666-6666-4666-8666-666666666666'
      // The provider named two: which of them it made is not known, so neither is taken for it, and one that appears is shown as ambiguous.
      const two = await submitted({ provider: { output: `Environment Id: ${newEnvironmentId}\nEnvironment Id: ${second}` } })
      two.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      expect(await two.service.operation(two.operation.id)).toMatchObject({ state: 'ambiguous' })

      // The one that the provider named is listed with a type that is not the requested one.
      const wrong = await submitted({ provider: { output: `Environment Id: ${newEnvironmentId}` } })
      wrong.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Production' })
      const conflict = await wrong.service.operation(wrong.operation.id)
      expect(conflict.state).toBe('ambiguous')
      expect(conflict.environmentId).toBeUndefined()

      // A type that is not shown yet is not a conflict, and neither is the requested one in another letter case.
      for (const type of [undefined, 'Unknown', 'SANDBOX']) {
        const shown = await submitted({ provider: { output: `Environment Id: ${newEnvironmentId}` } })
        shown.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', ...(type ? { type } : {}) })
        expect(await shown.service.operation(shown.operation.id), String(type)).toMatchObject({ state: 'available', environmentId: newEnvironmentId, correlation: 'id' })
      }
    })

    it('holds the next look back from when the last one ended, so that a slow read does not let another follow at once', async () => {
      const { service, operation, state, clock } = await submitted()
      state.onList = () => { clock.time += 9_000 }
      expect((await service.operation(operation.id)).state).toBe('submitted')
      expect(state.reads).toBe(1)
      // The read took nine seconds, and this one comes right after it, so it is held back and reads nothing.
      state.onList = undefined
      expect((await service.operation(operation.id)).state).toBe('submitted')
      expect(state.reads).toBe(1)
      clock.time += 8_000
      await service.operation(operation.id)
      expect(state.reads).toBe(2)
    })

    it('makes one look for an operation for the requests that arrive while it is made, and ends only the wait of a page that has gone', async () => {
      const context = await submitted()
      context.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      let release: () => void = () => undefined
      context.state.onList = () => new Promise<void>(resolve => { release = resolve })
      const leaving = new AbortController()
      const first = failure(context.service.operation(context.operation.id, leaving.signal))
      const second = context.service.operation(context.operation.id)
      await vi.waitFor(() => expect(context.state.reads).toBe(1))
      leaving.abort()
      expect((await first).code).toBe('STUDIO_CALL_TIMEOUT')
      release()
      // The other request still gets the answer of the look, and nothing was read twice.
      expect(await second).toMatchObject({ state: 'available', environmentId: newEnvironmentId })
      expect(context.state.reads).toBe(1)
      // A page that has gone before it asks does not start a look.
      const before = new AbortController()
      before.abort()
      const other = await submitted()
      expect((await failure(other.service.operation(other.operation.id, before.signal))).code).toBe('STUDIO_CALL_TIMEOUT')
      expect(other.state.reads).toBe(0)
    })

    it('stops waiting when the person says so, which does not say that the environment is not being made, and which lets another request be made', async () => {
      const { service, operation, store, provider, environments, clock } = await submitted()
      // Another request cannot be made while one is waited for.
      const second = await service.plan({ ...request, name: 'Another Sandbox' })
      expect((await failure(service.create(confirmation(second)))).code).toBe('PROVISIONING_BUSY')

      const stopped = service.stopWaiting(operation.id)
      expect(stopped).toMatchObject({ state: 'uncertain', id: operation.id })
      expect(stopped.note).toContain('You stopped waiting')
      expect(stopped.environmentId).toBeUndefined()
      expect(store.operations.get(operation.id)?.state).toBe('uncertain')
      // It is not looked for again, and the request is not sent again.
      clock.time += 10_000
      environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      expect((await service.operation(operation.id)).state).toBe('uncertain')
      expect(provider.created).toHaveLength(1)
      // Another can be made now.
      const next = await service.plan({ ...request, name: 'Another Sandbox' })
      expect((await service.create(confirmation(next))).state).toBe('submitted')
      expect(provider.created).toHaveLength(2)
      // Stopping what is not waited for changes nothing, and what is not there is not found.
      expect(service.stopWaiting(operation.id).state).toBe('uncertain')
      expect(() => service.stopWaiting('missing')).toThrow(ApiError)
    })

    it('does not let a look that was being made write over a wait that was stopped meanwhile', async () => {
      const context = await submitted()
      context.environments.push({ id: newEnvironmentId, name: 'Composer Sandbox', type: 'Sandbox' })
      context.state.onList = () => { context.service.stopWaiting(context.operation.id) }
      const result = await context.service.operation(context.operation.id)
      expect(result.state).toBe('uncertain')
      expect(context.store.operations.get(context.operation.id)).toMatchObject({ state: 'uncertain' })
      expect(context.store.operations.get(context.operation.id)?.environmentId).toBeUndefined()
    })

    it('says that an operation that does not exist is not found', async () => {
      const { service } = setup()
      expect((await failure(service.operation('missing'))).code).toBe('NOT_FOUND')
    })
  })

  describe('when it is turned off, and what is offered', () => {
    it('answers nothing and creates nothing when no type may be created', async () => {
      const { service, provider, state } = setup({ allowedTypes: [] })
      expect(await service.overview()).toMatchObject({ enabled: false, types: [], operations: [] })
      expect((await failure(service.plan(request))).code).toBe('PROVISIONING_DISABLED')
      expect((await failure(service.create({ planId: crypto.randomUUID(), planHash: 'a'.repeat(64), confirmName: 'x' }))).code).toBe('PROVISIONING_DISABLED')
      expect(provider.created).toEqual([])
      expect(state.log).toEqual([])
    })

    it('offers only the types that may be created, with what the tool says about itself and who the Composer is signed in as', async () => {
      const { service } = setup({ allowedTypes: ['sandbox'] })
      const overview = await service.overview()
      expect(overview).toMatchObject({ enabled: true, provider: 'fake', types: ['Sandbox'], composerAccount: 'maker@example.test', composerTenantId: FAKE_IDENTITY.tenantId.toLowerCase(), readiness: { installed: true, identity: FAKE_IDENTITY, problems: [] } })
      expect(overview.regions).toContain('unitedstates')
      expect(overview.defaults).toEqual({ type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' })
    })

    it('passes on the key of the sign-in that the Composer read, and leaves it out when it could not read one', async () => {
      const { service, state } = setup()
      expect((await service.overview()).composerSignInKey).toBeUndefined()
      state.overviewIdentity = { account: 'maker@example.test', tenantId: FAKE_IDENTITY.tenantId, signInKey: 'a1'.repeat(16) }
      expect(await service.overview()).toMatchObject({ composerAccount: 'maker@example.test', composerSignInKey: 'a1'.repeat(16) })
      state.composerFails = true
      expect((await service.overview()).composerSignInKey).toBeUndefined()
    })

    it('still answers when the Composer cannot say who it is signed in as', async () => {
      const { service, state } = setup()
      state.composerFails = true
      const overview = await service.overview()
      expect(overview).toMatchObject({ enabled: true, readiness: { installed: true } })
      expect(overview.composerAccount).toBeUndefined()
      expect(overview.composerTenantId).toBeUndefined()
    })
  })
})
