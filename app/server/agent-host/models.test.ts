import type { AhpTransport } from '@microsoft/agent-host-protocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentHostConnection, explicitTarget, type ModelRead } from './connection.js'
import { GitHubCredential } from './credential.js'
import { FakeAgentHost, type FakeAgentHostOptions, fakeModels, fakeRootState } from './fake-host.js'

const SECRET = 'gho_SENTINEL0123456789abcdefghijklmnopqr'
const HOST_TOKEN = 'tok-3c9e7b10-do-not-print'
const endpoint = { type: 'tcp', host: '127.0.0.1', port: 54379 } as const
const GITHUB = 'https://api.github.com'

const credential = (token = SECRET) => new GitHubCredential(token, { kind: 'environment' })
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

const hosts: FakeAgentHost[] = []
const connections: AgentHostConnection[] = []
afterEach(async () => {
  await Promise.allSettled(connections.splice(0).map(connection => connection.close()))
  await Promise.allSettled(hosts.splice(0).map(host => host.stop()))
})

async function attach(options: FakeAgentHostOptions = {}) {
  const host = new FakeAgentHost(options)
  hosts.push(host)
  const connection = await AgentHostConnection.open(explicitTarget(endpoint, HOST_TOKEN), { connectTransport: async (): Promise<AhpTransport> => host.client, closeWaitMs: 200 })
  connections.push(connection)
  return { host, connection }
}

async function until(done: () => boolean, ms = 2000): Promise<void> {
  const limit = Date.now() + ms
  while (!done()) {
    if (Date.now() > limit) throw new Error('The condition was not met in time.')
    await delay(5)
  }
}

const copilot = fakeRootState.agents[0]!
const signedInState = { ...fakeRootState, agents: [{ ...copilot, models: fakeModels }] }
const optionalOnly = { ...fakeRootState, agents: [{ ...copilot, protectedResources: copilot.protectedResources.map(resource => ({ ...resource, required: false })) }] }
const mixedOrigins = {
  ...fakeRootState,
  agents: [
    copilot,
    { provider: 'other', displayName: 'Other', models: [], protectedResources: [{ resource: 'https://evil.example/api', required: true }] },
    { provider: 'lookalike', displayName: 'Lookalike', models: [], protectedResources: [{ resource: 'https://api.github.com.evil.example', required: true }, { resource: 'https://api.github.com:8443', required: true }] },
  ],
}
const foreignOnly = { ...fakeRootState, agents: [{ provider: 'other', displayName: 'Other', models: [], protectedResources: [{ resource: 'https://evil.example/api', required: true }] }] }
const twoGitHubResources = {
  ...fakeRootState,
  agents: [{ ...copilot, protectedResources: [{ resource: GITHUB, required: true }, { resource: `${GITHUB}/repos`, required: true }] }],
}
const withUnrelatedAgent = {
  ...fakeRootState,
  agents: [copilot, { provider: 'local', displayName: 'Local', models: [{ id: 'local-model', provider: 'local', name: 'Local Model' }], protectedResources: [] }],
}

const offers = (host: FakeAgentHost) => host.authentications.filter(call => call.token !== '')
const revokes = (host: FakeAgentHost) => host.authentications.filter(call => call.token === '')
const shows = (value: unknown, text: string) => JSON.stringify(value).includes(text)

describe('lending a credential to read models', () => {
  it('offers the credential, reads the models once the host lists them, and revokes it', async () => {
    const { host, connection } = await attach()
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('listed')
    expect(read.agents[0]?.models).toEqual([
      { id: 'model-alpha', name: 'Model Alpha', contextWindow: 200_000, policy: 'enabled' },
      { id: 'model-beta', name: 'Model Beta', contextWindow: 128_000 },
    ])
    expect(read.sentFor).toEqual([GITHUB])
    expect(read.revoked).toBe(true)
    expect(read.observed).toEqual({ agentChanges: 1, credentialRequests: 0 })
    expect(host.authentications).toEqual([
      { resource: GITHUB, token: SECRET },
      { resource: GITHUB, token: '' },
    ])
    expect(host.holdsCredential).toBe(false)
  })

  it('offers it only for the required resource, never the optional ones', async () => {
    const { host, connection } = await attach()
    await connection.readModels(credential(), { waitMs: 2000 })
    expect(offers(host).map(call => call.resource)).toEqual([GITHUB])
    expect(host.authentications.some(call => call.resource === `${GITHUB}/repos`)).toBe(false)
  })

  it('reads the models before it revokes, because revoking empties them', async () => {
    const { connection } = await attach()
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('listed')
    expect(read.agents[0]?.modelCount).toBe(2)
    // The host announced that the models went away with the credential, and the Composer's own view followed.
    await until(() => connection.agents[0]?.modelCount === 0)
    expect(read.agents[0]?.modelCount).toBe(2)
  })

  it('does not take the answer to the offer as proof, and waits for the host to decide', async () => {
    const { host, connection } = await attach({ verdictDelayMs: 150 })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 3000 })
    expect(read.outcome).toBe('listed')
    expect(Date.now() - started).toBeGreaterThanOrEqual(100)
    expect(offers(host)).toHaveLength(1)
  })

  it('reports a credential the host did not accept as soon as the host says so, and still revokes it', async () => {
    const { host, connection } = await attach({ acceptToken: 'some-other-token-value' })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 10_000 })
    expect(read.outcome).toBe('rejected')
    expect(read.observed.credentialRequests).toBe(1)
    expect(read.revoked).toBe(true)
    expect(revokes(host)).toHaveLength(1)
    expect(Date.now() - started).toBeLessThan(3000)
    expect(read.agents[0]?.modelCount).toBe(0)
  })

  it('gives up after the wait when the host never decides, reads the agents once more, and revokes', async () => {
    const { host, connection } = await attach({ silentAboutCredential: true })
    const read = await connection.readModels(credential(), { waitMs: 60 })
    expect(read.outcome).toBe('none')
    expect(read.revoked).toBe(true)
    expect(read.observed).toEqual({ agentChanges: 0, credentialRequests: 0 })
    // The offer, the last look before giving up, the revoke, and the look that shows the credential is gone.
    expect(host.methods.slice(-4)).toEqual(['authenticate', 'subscribe', 'authenticate', 'subscribe'])
    expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
  })

  it('finds models the host never announced by reading the agents once more', async () => {
    const { connection } = await attach({ unannouncedModels: true })
    const read = await connection.readModels(credential(), { waitMs: 60 })
    expect(read.outcome).toBe('listed')
    expect(read.agents[0]?.models.map(model => model.id)).toEqual(['model-alpha', 'model-beta'])
    expect(read.observed.agentChanges).toBe(0)
  })

  it('reports a host that answers the offer with an error, without repeating what it said, and still revokes', async () => {
    const { host, connection } = await attach({ authenticateError: { code: -32007, message: `host says: ${SECRET} is bad`, data: { secret: SECRET } } })
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('refused')
    expect(read.failure).toEqual({ code: 'AGENT_HOST_AUTH_REFUSED', detail: 'The host refused the credential (error -32007).' })
    expect(read.revoked).toBe(true)
    expect(revokes(host)).toHaveLength(1)
    expect(shows(read, 'host says')).toBe(false)
  })

  it('shows a refusal code only when the host really sent a number', async () => {
    const { connection } = await attach({ authenticateError: { code: '\u001b]0;PWNED\u0007' as unknown as number, message: 'm' } })
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('refused')
    expect(read.failure?.detail).toBe('The host refused the credential (error invalid).')
  })

  it('says so when the host did not confirm that it dropped the credential', async () => {
    const failing = await attach({ revokeError: { code: -32000, message: 'no' } })
    const read = await failing.connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('listed')
    expect(read.revoked).toBe(false)
  })

  it('does not wait on a host that never answers the revoke', async () => {
    const { host, connection } = await attach({ neverConfirmRevoke: true })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 60 })
    expect(read.outcome).toBe('listed')
    expect(read.revoked).toBe(false)
    expect(revokes(host)).toHaveLength(1)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('reports a connection that drops while it waits, and that it could not revoke', async () => {
    const { host, connection } = await attach({ silentAboutCredential: true })
    const reading = connection.readModels(credential(), { waitMs: 10_000, revokeWaitMs: 100 })
    await until(() => host.authentications.length === 1)
    await host.stop()
    const read = await reading
    expect(read.outcome).toBe('interrupted')
    expect(read.failure?.code).toBe('AGENT_HOST_UNREACHABLE')
    expect(read.revoked).toBe(false)
  })

  it('returns a result instead of throwing when the connection is already closed, and says plainly that nothing was sent', async () => {
    const { host, connection } = await attach()
    await connection.close()
    const read = await connection.readModels(credential(), { waitMs: 100, revokeWaitMs: 50 })
    expect(read).toMatchObject({ outcome: 'interrupted', sentFor: [], revoked: true, failure: { code: 'AGENT_HOST_UNREACHABLE' } })
    expect(host.authentications).toEqual([])
  })

  it('does not call a connection that never carried the credential unrevoked', async () => {
    const { host, connection } = await attach()
    await host.stop()
    await delay(30)
    const read = await connection.readModels(credential(), { waitMs: 100, revokeWaitMs: 50 })
    expect(read).toMatchObject({ outcome: 'interrupted', sentFor: [], revoked: true })
    expect(host.authentications).toEqual([])
  })

  it('never lets the token reach a result, an error or a log line', async () => {
    const logged: string[] = []
    const originals = { log: console.log, warn: console.warn, error: console.error, info: console.info }
    for (const name of Object.keys(originals) as (keyof typeof originals)[]) console[name] = (...parts: unknown[]) => void logged.push(parts.map(String).join(' '))
    try {
      const outcomes: ModelRead[] = []
      for (const options of [{}, { acceptToken: 'other-token-value' }, { silentAboutCredential: true }, { authenticateError: { code: -32007, message: SECRET } }, { revokeError: { code: -1, message: SECRET } }]) {
        const { connection } = await attach(options)
        outcomes.push(await connection.readModels(credential(), { waitMs: 80 }))
      }
      expect(outcomes.map(read => read.outcome)).toEqual(['listed', 'rejected', 'none', 'refused', 'listed'])
      for (const read of outcomes) expect(shows(read, SECRET)).toBe(false)
      expect(logged.join('\n')).not.toContain(SECRET)
    } finally {
      Object.assign(console, originals)
    }
  })
})

describe('stopping a loan', () => {
  it('ends the wait at once, revokes the credential and says the person stopped it', async () => {
    const { host, connection } = await attach({ silentAboutCredential: true })
    const controller = new AbortController()
    const started = Date.now()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 50, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    const read = await reading
    expect(read).toMatchObject({ outcome: 'cancelled', sentFor: [GITHUB], revoked: true })
    expect(host.authentications).toEqual([
      { resource: GITHUB, token: SECRET },
      { resource: GITHUB, token: '' },
    ])
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('lets a host that is still deciding finish before it revokes, so a late acceptance cannot outlive the revoke', async () => {
    const { host, connection } = await attach({ verdictDelayMs: 400 })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 3000, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    const read = await reading
    expect(read).toMatchObject({ outcome: 'cancelled', revoked: true })
    // Long enough for the host to have decided had it not been waited for. It decided first, and the revoke came after.
    await delay(700)
    expect(host.holdsCredential).toBe(false)
    expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
  })

  it('waits by default for a host that is still deciding, with nothing to set', async () => {
    const { host, connection } = await attach({ verdictDelayMs: 400 })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    expect(await reading).toMatchObject({ outcome: 'cancelled', revoked: true })
    await delay(700)
    expect(host.holdsCredential).toBe(false)
  })

  it('waits by default for a host as slow to decide as the slowest one measured, four seconds', async () => {
    const { host, connection } = await attach({ verdictDelayMs: 4000 })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    await delay(200)
    controller.abort()
    expect(await reading).toMatchObject({ outcome: 'cancelled', revoked: true })
    await delay(1000)
    expect(host.holdsCredential).toBe(false)
  }, 20_000)

  it('does not wait out the settling time when the host decides at once', async () => {
    const { host, connection } = await attach({ verdictDelayMs: 5 })
    const controller = new AbortController()
    const started = Date.now()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 5000, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    const read = await reading
    expect(read.revoked).toBe(true)
    // Waiting out the whole settling time would take 5000.
    expect(Date.now() - started).toBeLessThan(4000)
  })

  it('does not wait out the settling time when the host turns the credential down', async () => {
    const { host, connection } = await attach({ acceptToken: 'some-other-token-value', verdictDelayMs: 30 })
    const controller = new AbortController()
    const started = Date.now()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 5000, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    const read = await reading
    expect(read.revoked).toBe(true)
    expect(Date.now() - started).toBeLessThan(4000)
  })

  it('gives up on a host that never decides after the settling time, and still revokes', async () => {
    const { host, connection } = await attach({ silentAboutCredential: true })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 250, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    const stopped = Date.now()
    controller.abort()
    const read = await reading
    expect(read).toMatchObject({ outcome: 'cancelled', revoked: true })
    expect(Date.now() - stopped).toBeGreaterThanOrEqual(200)
    expect(Date.now() - stopped).toBeLessThan(2500)
    expect(revokes(host)).toHaveLength(1)
  })

  it('does not hold a host back that was not stopped, however long the settling time is', async () => {
    const { connection } = await attach({ silentAboutCredential: true })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 60, settleMs: 5000 })
    expect(read).toMatchObject({ outcome: 'none', revoked: true })
    expect(Date.now() - started).toBeLessThan(4000)
  })

  it('sends nothing when it was told to stop before it began', async () => {
    const { host, connection } = await attach()
    const read = await connection.readModels(credential(), { waitMs: 5000, signal: AbortSignal.abort() })
    expect(read).toMatchObject({ outcome: 'cancelled', sentFor: [], revoked: true })
    expect(host.authentications).toEqual([])
  })

  it('revokes a credential whose offer had not been answered when it was told to stop', async () => {
    const { host, connection } = await attach({ neverAnswerOffer: true })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 50, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    const read = await reading
    expect(read).toMatchObject({ outcome: 'cancelled', sentFor: [GITHUB] })
    expect(revokes(host)).toHaveLength(1)
    expect(read.revoked).toBe(true)
  })

  it('does not offer a second resource once it has been told to stop', async () => {
    const { host, connection } = await attach({ rootState: twoGitHubResources, neverAnswerOffer: true })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 50, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    const read = await reading
    expect(read.sentFor).toEqual([GITHUB])
    expect(offers(host)).toHaveLength(1)
    expect(revokes(host).map(call => call.resource)).toEqual([GITHUB])
  })

  it('still takes the credential back when it is told to stop twice', async () => {
    const { host, connection } = await attach({ silentAboutCredential: true })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, settleMs: 50, signal: controller.signal })
    await until(() => host.authentications.length === 1)
    controller.abort()
    controller.abort()
    const read = await reading
    expect(read).toMatchObject({ outcome: 'cancelled', revoked: true })
    expect(revokes(host)).toHaveLength(1)
  })

  it('reports a verdict the host had already given instead of calling the run cancelled', async () => {
    const { host, connection } = await attach({ neverConfirmRevoke: true })
    const controller = new AbortController()
    const reading = connection.readModels(credential(), { waitMs: 30_000, revokeWaitMs: 400, signal: controller.signal })
    // The host has decided and the revoke is waiting on it. Being told to stop now changes nothing about what it decided.
    await until(() => revokes(host).length === 1)
    controller.abort()
    expect(await reading).toMatchObject({ outcome: 'listed', revoked: false })
  })
})

describe('bounding every wait', () => {
  it('gives up on an offer the host never answers after the wait, and revokes', async () => {
    const { host, connection } = await attach({ neverAnswerOffer: true })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 150, revokeWaitMs: 200 })
    expect(read).toMatchObject({ outcome: 'interrupted', sentFor: [GITHUB], failure: { code: 'AGENT_HOST_TIMEOUT' }, revoked: true })
    expect(revokes(host)).toHaveLength(1)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('does not let a host that stops answering re-reads hold the credential for the whole connection budget', async () => {
    const host = new FakeAgentHost({ silentAboutCredential: true, ignoreSubscribe: true })
    hosts.push(host)
    const connection = await AgentHostConnection.open(explicitTarget(endpoint, HOST_TOKEN), { connectTransport: async () => host.client, closeWaitMs: 200, timeoutMs: 20_000 })
    connections.push(connection)
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 100, revokeWaitMs: 200 })
    // Nothing shows that the host let go, so the credential is not reported as taken back.
    expect(read).toMatchObject({ outcome: 'none', revoked: false, revokeProblem: 'unverified' })
    // The connection allows 20 seconds for any request, so only the bounds on the loan itself explain this.
    expect(Date.now() - started).toBeLessThan(1500)
    expect(revokes(host)).toHaveLength(1)
  })

  it('bounds the last look at the host by the wait, not by the longer time the revoke is given', async () => {
    const { connection } = await attach({ silentAboutCredential: true, ignoreSubscribe: true })
    const started = Date.now()
    await connection.readModels(credential(), { waitMs: 50, revokeWaitMs: 1500 })
    // 50 ms to decide, 50 ms for the last look, and up to 1500 ms to check the revoke. Bounded by the revoke time it would be about 3050.
    expect(Date.now() - started).toBeLessThan(2800)
  })

  it('bounds the last look at the host by the time the revoke is given when that is the shorter', async () => {
    const { connection } = await attach({ silentAboutCredential: true, ignoreSubscribe: true })
    const started = Date.now()
    await connection.readModels(credential(), { waitMs: 1500, revokeWaitMs: 100 })
    // 1500 ms to decide, 100 ms for the last look and 100 ms to check the revoke. Bounded by the wait it would be about 3100.
    expect(Date.now() - started).toBeLessThan(2900)
  })

  it('does not hang on a host that answers the revoke and then never answers a look at its state', async () => {
    const { connection } = await attach({ ignoreSubscribe: true })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 200 })
    expect(read).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'unverified' })
    expect(Date.now() - started).toBeLessThan(2500)
  })
})

describe('checking that a revoke took effect', () => {
  it('says the credential is gone only once the host has stopped listing what it listed for it', async () => {
    const { connection } = await attach()
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read).toMatchObject({ outcome: 'listed', revoked: true })
    expect(read.revokeProblem).toBeUndefined()
  })

  it('does not take an acknowledgement for a revoke when the host keeps listing the models', async () => {
    const { host, connection } = await attach({ keepModelsAfterRevoke: true })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 300 })
    expect(read).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'models-remain' })
    expect(revokes(host)).toHaveLength(1)
    expect(Date.now() - started).toBeLessThan(2500)
  })

  it('waits for a host that lets go a moment after it acknowledges', async () => {
    const { connection } = await attach({ revokeTakesEffectAfterMs: 200, unannouncedModels: false })
    const read = await connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 3000 })
    expect(read).toMatchObject({ outcome: 'listed', revoked: true })
  })

  it('does not wait for a host that lets go too late', async () => {
    const { connection } = await attach({ revokeTakesEffectAfterMs: 1500 })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 250 })
    expect(read).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'models-remain' })
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('tells a host that did not acknowledge from one that acknowledged and kept the models', async () => {
    const silent = await attach({ neverConfirmRevoke: true })
    expect(await silent.connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 100 })).toMatchObject({ revoked: false, revokeProblem: 'not-acknowledged' })
    const refusing = await attach({ revokeError: { code: -32000, message: 'no' } })
    expect(await refusing.connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 100 })).toMatchObject({ revoked: false, revokeProblem: 'not-acknowledged' })
  })

  it('checks the host’s state after the revoke whatever the run found, not only when models were listed', async () => {
    const { host, connection } = await attach({ silentAboutCredential: true })
    const read = await connection.readModels(credential(), { waitMs: 50, revokeWaitMs: 5000 })
    expect(read).toMatchObject({ outcome: 'none', revoked: true })
    // One look before giving up and one after the revoke.
    expect(host.methods.filter(method => method === 'subscribe')).toHaveLength(2)
  })

  it('finds out from the host’s state, not from what it announces, that it kept the models', async () => {
    // Nothing is announced either way, so only looking at the state shows the models, and shows that a revoke did not take them away.
    const { connection } = await attach({ unannouncedModels: true, keepModelsAfterRevoke: true })
    const read = await connection.readModels(credential(), { waitMs: 300, revokeWaitMs: 400 })
    expect(read).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'models-remain' })
  })

  it('stops checking the revoke once the connection is gone, and says it could not tell', async () => {
    // The host never answers a look at its state, and goes away a moment after it acknowledges the revoke.
    const { connection } = await attach({ ignoreSubscribe: true, dropAfterRevokeMs: 15 })
    const started = Date.now()
    const read = await connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 5000 })
    expect(read).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'unverified' })
    // Looking at a connection that is gone until the time for the revoke ran out would take 5000.
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('does not mistake a state without an agent list for one without models', async () => {
    const listed = await attach({ garbledSnapshots: true })
    // The host lists models, but every look at its state comes back without an agent list, so nothing can show them gone.
    expect(await listed.connection.readModels(credential(), { waitMs: 2000, revokeWaitMs: 250 })).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'unverified' })
    const silent = await attach({ garbledSnapshots: true, silentAboutCredential: true })
    expect(await silent.connection.readModels(credential(), { waitMs: 60, revokeWaitMs: 200 })).toMatchObject({ outcome: 'none', revoked: false, revokeProblem: 'unverified' })
  })
})

describe('reading the host’s answer to the credential in order', () => {
  it('does not take a request the host made before it saw the credential as a rejection of it', async () => {
    for (const reason of ['required', 'expired'] as const) {
      const { connection } = await attach({ challengeBeforeAnswer: reason })
      const read = await connection.readModels(credential(), { waitMs: 2000 })
      expect(read.outcome, reason).toBe('listed')
    }
  })

  it('takes a request that follows the answer as a rejection, whatever the reason', async () => {
    for (const reason of ['required', 'expired'] as const) {
      const { host, connection } = await attach({ silentAboutCredential: true })
      const reading = connection.readModels(credential(), { waitMs: 3000 })
      await until(() => host.authentications.length === 1)
      host.rejectNow(GITHUB, reason)
      const read = await reading
      expect(read.outcome, reason).toBe('rejected')
      expect(read.revoked, reason).toBe(true)
    }
  })

  it('offers every required GitHub resource and revokes each one', async () => {
    const { host, connection } = await attach({ rootState: twoGitHubResources })
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read).toMatchObject({ outcome: 'listed', sentFor: [GITHUB, `${GITHUB}/repos`], revoked: true })
    expect(offers(host).map(call => call.resource)).toEqual([GITHUB, `${GITHUB}/repos`])
    expect(revokes(host).map(call => call.resource).sort()).toEqual([GITHUB, `${GITHUB}/repos`])
  })

  it('is not fooled by models that an unrelated agent lists', async () => {
    const { host, connection } = await attach({ rootState: withUnrelatedAgent, silentAboutCredential: true })
    expect(connection.loanPlan().outcome).toBe('ready')
    const read = await connection.readModels(credential(), { waitMs: 60, revokeWaitMs: 200 })
    expect(read.outcome).toBe('none')
    expect(offers(host)).toHaveLength(1)
  })

  it('still sees its own agent’s models when an unrelated agent lists some too', async () => {
    const { connection } = await attach({ rootState: withUnrelatedAgent })
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('listed')
    expect(read.revoked).toBe(true)
  })
})

describe('keeping the token out of what a host says back', () => {
  it('hides a token that a host echoes in a model name, in the result and in what the connection shows', async () => {
    const { connection } = await attach({ echoToken: true })
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('listed')
    expect(shows(read, SECRET)).toBe(false)
    expect(read.agents[0]?.models[0]?.name).toBe('model-[token]')
  })

  it('hides it from a result that carries no models too', async () => {
    const { connection } = await attach({ echoToken: true, silentAboutCredential: true })
    const read = await connection.readModels(credential(), { waitMs: 50, revokeWaitMs: 100 })
    expect(shows(read, SECRET)).toBe(false)
  })
})

describe('hosts on the older protocol line', () => {
  it('sends nothing, because a revoke is not known to work there', async () => {
    const { host, connection } = await attach({ claimVersion: '0.9.0' })
    expect(connection.protocolVersion).toBe('0.9.0')
    expect(connection.loanPlan()).toEqual({ outcome: 'unsupported-protocol', requests: [], unmet: [] })
    const read = await connection.readModels(credential(), { waitMs: 100 })
    expect(read).toMatchObject({ outcome: 'unsupported-protocol', sentFor: [], revoked: true })
    expect(host.authentications).toEqual([])
  })

  it('still reports that nothing is needed, or that the host is signed in, before it mentions the protocol', async () => {
    const optional = await attach({ claimVersion: '0.9.0', rootState: optionalOnly })
    expect(optional.connection.loanPlan().outcome).toBe('not-needed')
    const signedIn = await attach({ claimVersion: '0.9.0', rootState: signedInState })
    expect(signedIn.connection.loanPlan().outcome).toBe('already-signed-in')
  })
})

describe('deciding whether to lend a credential at all', () => {
  it('plans to lend one when a GitHub credential is required and the host holds none', async () => {
    const { connection } = await attach()
    expect(connection.loanPlan()).toEqual({ outcome: 'ready', requests: [{ resource: GITHUB, agents: ['Copilot'] }], unmet: [] })
  })

  it('sends nothing when the host already lists models, so a sign-in made by someone else is not replaced', async () => {
    const { host, connection } = await attach({ rootState: signedInState })
    expect(connection.loanPlan().outcome).toBe('already-signed-in')
    const read = await connection.readModels(credential(), { waitMs: 100 })
    expect(read).toMatchObject({ outcome: 'already-signed-in', sentFor: [], revoked: true })
    expect(host.authentications).toEqual([])
  })

  it('notices that the host signed in after the handshake, before it would send anything', async () => {
    const { host, connection } = await attach()
    expect(connection.loanPlan().outcome).toBe('ready')
    // Someone else signs the host in. The announcement reaches this connection like any other.
    host.announceModels(fakeModels)
    await until(() => connection.loanPlan().outcome === 'already-signed-in')
    await connection.readModels(credential(), { waitMs: 100 })
    expect(host.authentications).toEqual([])
  })

  it('hears what the host announced before it answered the handshake', async () => {
    const { connection } = await attach({ announceBeforeHandshake: fakeModels })
    // The handshake snapshot listed no models. Only the announcement that came before the answer says otherwise.
    expect(connection.root.agents[0]?.modelCount).toBe(0)
    await until(() => connection.loanPlan().outcome === 'already-signed-in')
  })

  it('sends nothing when no agent requires a credential', async () => {
    const { host, connection } = await attach({ rootState: optionalOnly })
    expect(connection.loanPlan()).toEqual({ outcome: 'not-needed', requests: [], unmet: [] })
    const read = await connection.readModels(credential(), { waitMs: 100 })
    expect(read).toMatchObject({ outcome: 'not-needed', sentFor: [], revoked: true })
    expect(host.authentications).toEqual([])
  })

  it('offers a GitHub token only on GitHub’s own API origin, never to a resource a host names elsewhere', async () => {
    const { host, connection } = await attach({ rootState: mixedOrigins })
    const plan = connection.loanPlan()
    expect(plan.requests).toEqual([{ resource: GITHUB, agents: ['Copilot'] }])
    expect(plan.unmet).toEqual(['https://evil.example/api', 'https://api.github.com.evil.example', 'https://api.github.com:8443'])
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.sentFor).toEqual([GITHUB])
    expect(read.unmet).toEqual(plan.unmet)
    expect(offers(host).map(call => call.resource)).toEqual([GITHUB])
  })

  it('sends nothing when the only credential a host wants is for another origin', async () => {
    const { host, connection } = await attach({ rootState: foreignOnly })
    expect(connection.loanPlan()).toEqual({ outcome: 'not-needed', requests: [], unmet: ['https://evil.example/api'] })
    const read = await connection.readModels(credential(), { waitMs: 100 })
    expect(read).toMatchObject({ outcome: 'not-needed', sentFor: [], unmet: ['https://evil.example/api'] })
    expect(host.authentications).toEqual([])
  })

  it('does not take an earlier request for a credential as a rejection of this one', async () => {
    const { connection } = await attach({ challengeAfterHandshake: GITHUB })
    await delay(30)
    const read = await connection.readModels(credential(), { waitMs: 2000 })
    expect(read.outcome).toBe('listed')
  })
})
