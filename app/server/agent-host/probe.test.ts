import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { explicitTarget } from './connection.js'
import { GitHubCredential } from './credential.js'
import { FakeAgentHost, type FakeAgentHostOptions, fakeModels, fakeRootState } from './fake-host.js'
import { formatHostProbeReport, formatLoanConsent, type HostProbeLend, type HostProbeReport, type LoanConsent, probeExitCode, runHostProbe } from './probe.js'
import { entryFileName, type HostKind } from './registry.js'
import { UnexpectedFailure } from './stop.js'
import { hasControlCharacters } from './text.js'

const TOKEN = 'tok-77d1c0aa-do-not-print'
const SECRET = 'gho_SENTINEL0123456789abcdefghijklmnopqr'
const writeMethods = ['authenticate', 'createSession', 'createChat', 'dispatchAction', 'disposeSession']

describe('host probe', () => {
  let root: string
  let directory: string
  const hosts: FakeAgentHost[] = []

  const entry = (overrides: Record<string, unknown> = {}) => ({
    schemaVersion: 2,
    type: 'standalone',
    pid: 100,
    instanceId: 'instance-100',
    protocolVersion: '0.1.0',
    connectionToken: TOKEN,
    endpoint: { type: 'tcp', host: '127.0.0.1', port: 54379 },
    ...overrides,
  })

  /** Publishes an entry under the file name a host would use for it. */
  const publish = (value: ReturnType<typeof entry>, ageMs = 0) => {
    const file = join(directory, 'entries', entryFileName(value.type as HostKind, value.pid as number, value.instanceId as string))
    writeFileSync(file, JSON.stringify(value))
    const when = (Date.now() - ageMs) / 1000
    utimesSync(file, when, when)
  }

  const attach = (options?: FakeAgentHostOptions) => {
    const host = new FakeAgentHost(options)
    hosts.push(host)
    const urls: string[] = []
    return { host, urls, connection: { connectTransport: async (url: string) => (urls.push(url), host.client) } }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'pbc-probe-'))
    directory = join(root, 'agent-host', 'local-endpoint')
    mkdirSync(join(directory, 'entries'), { recursive: true })
  })

  afterEach(async () => {
    await Promise.all(hosts.splice(0).map(host => host.stop()))
    rmSync(root, { recursive: true, force: true })
  })

  const registry = (isAlive: (pid: number) => boolean = () => true) => ({ directories: [directory], isAlive })

  it('says how to start a persistent host when none is running', async () => {
    const report = await runHostProbe({ registry: registry() })
    expect(report).toMatchObject({ status: 'no-host', hosts: [] })
    expect(formatHostProbeReport(report).join('\n')).toContain('code agent host')
  })

  it('lists an editor host but never uses it, because it stops with its window', async () => {
    publish(entry({ type: 'editor', pid: 200, instanceId: 'editor-200', endpoint: { type: 'socket', path: '\\\\.\\pipe\\vscode-agent-host-x' } }))
    const { urls, connection } = attach()
    const report = await runHostProbe({ registry: registry(), connection })
    expect(report.status).toBe('no-host')
    expect(report.hosts).toHaveLength(1)
    expect(report.hosts[0]).toMatchObject({ usable: false, selected: false, note: expect.stringContaining('VS Code window') })
    expect(urls).toEqual([])
    const text = formatHostProbeReport(report).join('\n')
    expect(text).toContain('editor host, pid 200')
    expect(text).toContain('code agent host')
  })

  it('attaches to a persistent host, reports what it offers and stays read-only', async () => {
    publish(entry())
    const { host, urls, connection } = attach()
    const report = await runHostProbe({ registry: registry(), connection })
    expect(report.status).toBe('connected')
    expect(report.hosts).toMatchObject([{ usable: true, selected: true, summary: { kind: 'standalone', pid: 100 } }])
    expect(report.connection).toMatchObject({ protocolVersion: '1.0.0', root: { activeSessions: 0, agents: [{ provider: 'copilotcli', displayName: 'Copilot' }] } })
    expect(urls).toEqual([`ws://127.0.0.1:54379/?tkn=${TOKEN}`])
    expect(host.methods).toEqual(['initialize'])
    for (const method of writeMethods) expect(host.methods).not.toContain(method)
    const text = formatHostProbeReport(report).join('\n')
    expect(text).toContain('Attached over the Agent Host Protocol 1.0.0')
    expect(text).toContain('Agent Copilot [copilotcli]: 0 models listed; credential for https://api.github.com (required), https://api.github.com/repos (optional)')
    expect(text).toContain('Nothing was signed in, created or run')
    expect(text).toContain('--authenticate-with')
    expect(text).toContain('no token is shown')
  })

  it('closes its connection to the host when it is done', async () => {
    publish(entry())
    const { host, connection } = attach()
    await runHostProbe({ registry: registry(), connection })
    expect(await Promise.race([host.clientLeft.then(() => 'left'), new Promise(resolve => setTimeout(() => resolve('connected'), 500))])).toBe('left')
  })

  it('never puts the token in the report, in text or in JSON, whatever happens', async () => {
    publish(entry())
    const { connection } = attach()
    const ok = await runHostProbe({ registry: registry(), connection })
    const failed = await runHostProbe({
      registry: registry(),
      connection: {
        connectTransport: async url => {
          throw new Error(`connect ECONNREFUSED ${url}`)
        },
      },
    })
    for (const report of [ok, failed]) {
      expect(JSON.stringify(report)).not.toContain(TOKEN)
      expect(formatHostProbeReport(report).join('\n')).not.toContain(TOKEN)
    }
  })

  it('reports a host that cannot be reached instead of throwing', async () => {
    publish(entry())
    const report = await runHostProbe({
      registry: registry(),
      connection: {
        connectTransport: async () => {
          throw new Error('refused')
        },
      },
    })
    expect(report.status).toBe('unreachable')
    expect(report.failure?.code).toBe('AGENT_HOST_UNREACHABLE')
    expect(formatHostProbeReport(report).join('\n')).toContain('Could not attach: AGENT_HOST_UNREACHABLE')
  })

  it('tells the operator what to change when proxy settings stop the attach', async () => {
    publish(entry())
    const report = await runHostProbe({
      registry: registry(),
      connection: {
        connectTransport: async () => {
          throw new DetailedApiError('AGENT_HOST_PROXY_BLOCKED', 'Node.js proxy settings would send this connection to a proxy. Add 127.0.0.1 and localhost to NO_PROXY.')
        },
      },
    })
    expect(report.status).toBe('unreachable')
    expect(report.failure?.code).toBe('AGENT_HOST_PROXY_BLOCKED')
    expect(formatHostProbeReport(report).join('\n')).toContain('NO_PROXY')
  })

  it('prefers the newest standalone host, or the one you name', async () => {
    publish(entry({ pid: 101, instanceId: 'older', endpoint: { type: 'tcp', host: '127.0.0.1', port: 41001 } }), 60_000)
    publish(entry({ pid: 102, instanceId: 'newer', endpoint: { type: 'tcp', host: '127.0.0.1', port: 41002 } }))
    const newest = attach()
    expect((await runHostProbe({ registry: registry(), connection: newest.connection })).hosts.find(host => host.selected)?.summary.pid).toBe(102)
    expect(newest.urls[0]).toContain(':41002/')
    const named = attach()
    expect((await runHostProbe({ registry: registry(), pid: 101, connection: named.connection })).hosts.find(host => host.selected)?.summary.pid).toBe(101)
    expect(named.urls[0]).toContain(':41001/')
    const missing = attach()
    const none = await runHostProbe({ registry: registry(), pid: 999, connection: missing.connection })
    expect(none.status).toBe('no-host')
    expect(none.unmatchedPid).toBe(999)
    expect(formatHostProbeReport(none).join('\n')).toContain('No usable host has process id 999')
    expect(formatHostProbeReport(none).join('\n')).not.toContain('code agent host')
    expect(missing.urls).toEqual([])
  })

  it('ignores a stale entry and says so', async () => {
    publish(entry({ pid: 300, instanceId: 'gone' }))
    const report = await runHostProbe({ registry: registry(pid => pid !== 300) })
    expect(report.status).toBe('no-host')
    expect(formatHostProbeReport(report).join('\n')).toContain('Ignored entries: 1 stale')
  })

  it('does not list a host whose address carries control characters, so nothing hostile is printed', async () => {
    publish(entry({ pid: 400, instanceId: 'hostile', endpoint: { type: 'tcp', host: '\u001b]0;PWNED\u0007\u001b[2J', port: 80 } }))
    const report = await runHostProbe({ registry: registry() })
    const text = formatHostProbeReport(report).join('\n')
    expect(report.hosts).toEqual([])
    expect(text).toContain('Ignored entries: 1 invalid-endpoint')
    expect(hasControlCharacters(text.replaceAll('\n', ''))).toBe(false)
  })

  it('lists a host with a non-loopback address as unusable and prints it safely', async () => {
    publish(entry({ pid: 500, instanceId: 'remote', endpoint: { type: 'tcp', host: '10.1.2.3', port: 8080 } }))
    const { urls, connection } = attach()
    const report = await runHostProbe({ registry: registry(), connection })
    expect(report.status).toBe('no-host')
    expect(report.hosts[0]).toMatchObject({ usable: false, note: expect.stringContaining('not a loopback address') })
    expect(formatHostProbeReport(report).join('\n')).toContain('tcp 10.1.2.3:8080')
    expect(urls).toEqual([])
  })

  it('lists a usable host without contacting it when asked', async () => {
    publish(entry())
    const { urls, connection } = attach()
    const report = await runHostProbe({ registry: registry(), connect: false, connection })
    expect(report.status).toBe('found')
    expect(urls).toEqual([])
    expect(formatHostProbeReport(report).join('\n')).toContain('was not contacted')
  })

  it('uses an explicit host without reading the registry', async () => {
    publish(entry())
    const { host, urls, connection } = attach()
    const report = await runHostProbe({ registry: registry(), target: explicitTarget({ type: 'tcp', host: '127.0.0.1', port: 5555 }, 'explicit-token'), connection })
    expect(report.status).toBe('connected')
    expect(report.hosts).toEqual([])
    expect(report.directories).toEqual([])
    expect(urls).toEqual(['ws://127.0.0.1:5555/?tkn=explicit-token'])
    expect(host.methods).toEqual(['initialize'])
    expect(JSON.stringify(report)).not.toContain('explicit-token')
  })

  describe('lending a credential', () => {
    const environment = { kind: 'environment' } as const
    const credential = () => new GitHubCredential(SECRET, environment)

    /** A lend whose consent and credential reads are recorded, so a test can see what was asked and what was read. */
    const lending = (answer: unknown = true, overrides: Partial<HostProbeLend> = {}) => {
      const asked: LoanConsent[] = []
      let reads = 0
      const lend: HostProbeLend = {
        source: environment,
        waitMs: 2000,
        consent: consent => (asked.push(consent), answer as boolean),
        read: async () => {
          reads += 1
          return credential()
        },
        ...overrides,
      }
      return { lend, asked, reads: () => reads }
    }
    const shows = (value: unknown, text: string) => JSON.stringify(value).includes(text)

    it('asks first, then offers the credential, lists the models and revokes it', async () => {
      publish(entry())
      const { host, connection } = attach()
      const { lend, asked, reads } = lending()
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(asked).toEqual([
        {
          source: 'the AGENT_HOST_GITHUB_TOKEN environment variable',
          kind: 'environment',
          host: 'standalone host, pid 100, tcp 127.0.0.1:54379',
          requests: [{ resource: 'https://api.github.com', agents: ['Copilot'] }],
          unmet: [],
        },
      ])
      expect(reads()).toBe(1)
      expect(report.credential).toMatchObject({ outcome: 'listed', sentFor: ['https://api.github.com'], revoked: true })
      expect(report.connection?.root.agents[0]?.models.map(model => model.id)).toEqual(['model-alpha', 'model-beta'])
      expect(host.authentications).toEqual([
        { resource: 'https://api.github.com', token: SECRET },
        { resource: 'https://api.github.com', token: '' },
      ])
      expect(probeExitCode(report)).toBe(0)
      const text = formatHostProbeReport(report).join('\n')
      expect(text).toContain('      model-alpha (Model Alpha, 200,000 tokens of context)')
      expect(text).toContain('Credential (the AGENT_HOST_GITHUB_TOKEN environment variable): The host accepted it and listed its models.')
      expect(text).toContain('The host acknowledged the revoke and no longer lists the models.')
      expect(text).toContain('No session was created and no model turn was run.')
      expect(shows(report, SECRET) || text.includes(SECRET)).toBe(false)
    })

    it('reads and sends nothing when the person does not agree, and treats anything but a plain yes as no', async () => {
      for (const answer of [false, undefined, 'yes', 1, null]) {
        publish(entry())
        const { host, connection } = attach()
        // Passed as an override, because a default parameter would turn `undefined` into a yes.
        const { lend, reads } = lending(true, { consent: () => answer as boolean })
        const report = await runHostProbe({ registry: registry(), connection, lend })
        expect(report.credential, String(answer)).toMatchObject({ outcome: 'declined', sentFor: [], revoked: true })
        expect(reads(), String(answer)).toBe(0)
        expect(host.authentications, String(answer)).toEqual([])
        expect(probeExitCode(report)).toBe(1)
        expect(formatHostProbeReport(report).join('\n')).toContain('You did not confirm, so nothing was read or sent.')
      }
    })

    it('reports a credential that cannot be read, without sending anything', async () => {
      publish(entry())
      const { host, connection } = attach()
      const { lend } = lending(true, {
        read: async () => {
          throw new DetailedApiError('AGENT_HOST_CREDENTIAL_UNAVAILABLE', 'AGENT_HOST_GITHUB_TOKEN is not set.')
        },
      })
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential).toMatchObject({ outcome: 'unavailable', sentFor: [], failure: { code: 'AGENT_HOST_CREDENTIAL_UNAVAILABLE' } })
      expect(host.authentications).toEqual([])
      expect(probeExitCode(report)).toBe(1)
      expect(formatHostProbeReport(report).join('\n')).toContain('AGENT_HOST_GITHUB_TOKEN is not set.')
    })

    it('does not ask when nothing would be sent', async () => {
      publish(entry())
      const signedIn = { ...fakeRootState, agents: [{ ...fakeRootState.agents[0]!, models: fakeModels }] }
      const optional = { ...fakeRootState, agents: [{ ...fakeRootState.agents[0]!, protectedResources: [{ resource: 'https://api.github.com', required: false }] }] }
      for (const [rootState, outcome] of [
        [signedIn, 'already-signed-in'],
        [optional, 'not-needed'],
      ] as const) {
        const { host, connection } = attach({ rootState })
        const { lend, asked, reads } = lending()
        const report = await runHostProbe({ registry: registry(), connection, lend })
        expect(report.credential, outcome).toMatchObject({ outcome, sentFor: [], revoked: true })
        expect(asked, outcome).toEqual([])
        expect(reads(), outcome).toBe(0)
        expect(host.authentications, outcome).toEqual([])
        expect(probeExitCode(report), outcome).toBe(0)
      }
    })

    it('says which credential a host needs that it does not offer, in the question and in the report', async () => {
      publish(entry())
      const mixed = { ...fakeRootState, agents: [fakeRootState.agents[0]!, { provider: 'other', displayName: 'Other', models: [], protectedResources: [{ resource: 'https://other.example/api', required: true }] }] }
      const { connection } = attach({ rootState: mixed })
      const { lend, asked } = lending()
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(asked[0]?.unmet).toEqual(['https://other.example/api'])
      expect(formatLoanConsent(asked[0]!).join('\n')).toContain('It will not be offered for https://other.example/api')
      expect(formatHostProbeReport(report).join('\n')).toContain('Needs a different kind of credential, which was not offered: https://other.example/api.')
    })

    it('reports a credential the host did not accept and exits with an error', async () => {
      publish(entry())
      const { host, connection } = attach({ acceptToken: 'some-other-token-value' })
      const { lend } = lending()
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential).toMatchObject({ outcome: 'rejected', revoked: true })
      expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
      expect(probeExitCode(report)).toBe(1)
      expect(formatHostProbeReport(report).join('\n')).toContain('The host did not accept it: it asked for a new credential.')
    })

    it('warns loudly when the host did not acknowledge the revoke', async () => {
      publish(entry())
      const { connection } = attach({ neverConfirmRevoke: true })
      const { lend } = lending(true, { revokeWaitMs: 50 })
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'not-acknowledged' })
      expect(probeExitCode(report)).toBe(1)
      const text = formatHostProbeReport(report).join('\n')
      expect(text).toContain('WARNING: the host did not acknowledge the revoke, so the credential may still be on it.')
      expect(text).toContain('code agent kill')
      expect(text).not.toContain('false alarm')
    })

    it('warns just as loudly when the host acknowledged the revoke and went on listing the models, and says another client could have caused that', async () => {
      publish(entry())
      const { connection } = attach({ keepModelsAfterRevoke: true })
      const { lend } = lending(true, { revokeWaitMs: 200 })
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'models-remain' })
      expect(probeExitCode(report)).toBe(1)
      const text = formatHostProbeReport(report).join('\n')
      expect(text).toContain('WARNING: the host acknowledged the revoke but still lists models for the credential, so the credential may still be on it.')
      expect(text).toContain('If another client signed the host in meanwhile, this is a false alarm.')
      expect(text).not.toContain('no longer lists the models')
    })

    it('warns when the host acknowledged the revoke but would not show its state, without suggesting another client did it', async () => {
      publish(entry())
      const { connection } = attach({ ignoreSubscribe: true })
      const { lend } = lending(true, { revokeWaitMs: 200 })
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential).toMatchObject({ outcome: 'listed', revoked: false, revokeProblem: 'unverified' })
      expect(probeExitCode(report)).toBe(1)
      const text = formatHostProbeReport(report).join('\n')
      expect(text).toContain('WARNING: the host acknowledged the revoke but would not say whether it still lists models for the credential, so the credential may still be on it.')
      expect(text).not.toContain('false alarm')
    })

    it('says a host that never decided only acknowledged the credential, not accepted it', async () => {
      publish(entry())
      const { connection } = attach({ silentAboutCredential: true })
      const { lend } = lending(true, { waitMs: 50 })
      const text = formatHostProbeReport(await runHostProbe({ registry: registry(), connection, lend })).join('\n')
      expect(text).toContain('The host acknowledged it but listed no models in time')
      expect(text).not.toContain('The host accepted it but')
    })

    it('runs the offer and the wait inside the guard it was given, with a signal that stops them', async () => {
      publish(entry())
      const { host, connection } = attach({ silentAboutCredential: true })
      const events: string[] = []
      const controller = new AbortController()
      const { lend } = lending(true, {
        waitMs: 30_000,
        settleMs: 50,
        guard: async work => {
          events.push('guard opened')
          try {
            return await work(controller.signal)
          } finally {
            events.push('guard closed')
          }
        },
        progress: event => events.push(`progress ${event.stage} ${event.waitMs}`),
      })
      const running = runHostProbe({ registry: registry(), connection, lend })
      await new Promise<void>(resolve => {
        const check = () => (host.authentications.length === 1 ? resolve() : setTimeout(check, 5))
        check()
      })
      expect(events).toEqual(['guard opened', 'progress offering 30000'])
      controller.abort()
      const report = await running
      expect(events).toEqual(['guard opened', 'progress offering 30000', 'guard closed'])
      expect(report.credential).toMatchObject({ outcome: 'cancelled', sentFor: ['https://api.github.com'], revoked: true })
      expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
      expect(probeExitCode(report)).toBe(1)
      expect(formatHostProbeReport(report).join('\n')).toContain('You stopped the probe before the host decided.')
    })

    it('reports a run that the probe itself cut short as a failure, not as something the person did', async () => {
      publish(entry())
      const { host, connection } = attach({ silentAboutCredential: true })
      const controller = new AbortController()
      const { lend } = lending(true, {
        waitMs: 30_000,
        settleMs: 50,
        guard: work => work(controller.signal),
      })
      const running = runHostProbe({ registry: registry(), connection, lend })
      await new Promise<void>(resolve => {
        const check = () => (host.authentications.length === 1 ? resolve() : setTimeout(check, 5))
        check()
      })
      controller.abort(new UnexpectedFailure())
      const report = await running
      expect(report.credential).toMatchObject({ outcome: 'failed', sentFor: ['https://api.github.com'], revoked: true })
      expect(probeExitCode(report)).toBe(1)
      const text = formatHostProbeReport(report).join('\n')
      expect(text).toContain('The probe stopped early because of an unexpected failure, so it did not wait for the host to decide.')
      expect(text).not.toContain('You stopped the probe')
      expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
    })

    it('does not open the guard when nothing would be lent', async () => {
      publish(entry())
      const { connection } = attach()
      const events: string[] = []
      const { lend } = lending(false, { guard: work => (events.push('guard opened'), work(new AbortController().signal)), progress: () => events.push('progress') })
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential?.outcome).toBe('declined')
      expect(events).toEqual([])
    })

    it('declines to lend to a host on the older protocol line, and says why', async () => {
      publish(entry())
      const { host, connection } = attach({ claimVersion: '0.9.0' })
      const { lend, asked, reads } = lending()
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential).toMatchObject({ outcome: 'unsupported-protocol', sentFor: [], revoked: true })
      expect(asked).toEqual([])
      expect(reads()).toBe(0)
      expect(host.authentications).toEqual([])
      expect(probeExitCode(report)).toBe(1)
      expect(formatHostProbeReport(report).join('\n')).toContain('speaks only the older protocol line')
    })

    it('explains a host that accepts the credential and lists nothing, with what it announced meanwhile', async () => {
      publish(entry())
      const { connection } = attach({ silentAboutCredential: true })
      const { lend } = lending(true, { waitMs: 50 })
      const report = await runHostProbe({ registry: registry(), connection, lend })
      expect(report.credential).toMatchObject({ outcome: 'none', observed: { agentChanges: 0, credentialRequests: 0 } })
      expect(probeExitCode(report)).toBe(1)
      expect(formatHostProbeReport(report).join('\n')).toContain('meanwhile it announced 0 agent changes and asked for a credential 0 times')
    })

    it('lists a host without lending anything when connecting is turned off', async () => {
      publish(entry())
      const { host, connection } = attach()
      const { lend, asked } = lending()
      const report = await runHostProbe({ registry: registry(), connect: false, connection, lend })
      expect(report.status).toBe('found')
      expect(report.credential).toBeUndefined()
      expect(asked).toEqual([])
      expect(host.authentications).toEqual([])
    })

    it('names an explicit host in the question', async () => {
      const { connection } = attach()
      const { lend, asked } = lending()
      await runHostProbe({ target: explicitTarget({ type: 'tcp', host: '127.0.0.1', port: 5555 }, 'explicit-token'), connection, lend })
      expect(asked[0]?.host).toBe('host at tcp 127.0.0.1:5555')
    })

    it('never puts the token in the report, whatever the outcome', async () => {
      publish(entry())
      const reports: HostProbeReport[] = []
      for (const options of [{}, { acceptToken: 'other-token-value' }, { silentAboutCredential: true }, { authenticateError: { code: -32007, message: SECRET } }, { revokeError: { code: -1, message: SECRET } }]) {
        const { connection } = attach(options)
        reports.push(await runHostProbe({ registry: registry(), connection, lend: lending(true, { waitMs: 60 }).lend }))
      }
      expect(reports.map(report => report.credential?.outcome)).toEqual(['listed', 'rejected', 'none', 'refused', 'listed'])
      for (const report of reports) {
        expect(JSON.stringify(report)).not.toContain(SECRET)
        expect(formatHostProbeReport(report).join('\n')).not.toContain(SECRET)
      }
    })
  })

  describe('the exit code', () => {
    const base: HostProbeReport = { status: 'connected', directories: [], hosts: [], ignored: [] }
    const credential = (outcome: NonNullable<HostProbeReport['credential']>['outcome'], revoked = true): HostProbeReport => ({
      ...base,
      credential: { source: 's', outcome, sentFor: [], unmet: [], revoked, observed: { agentChanges: 0, credentialRequests: 0 } },
    })

    it('is 0 for a host that was found, and 2 or 1 when there is none or it cannot be reached', () => {
      expect(probeExitCode(base)).toBe(0)
      expect(probeExitCode({ ...base, status: 'found' })).toBe(0)
      expect(probeExitCode({ ...base, status: 'no-host' })).toBe(2)
      expect(probeExitCode({ ...base, status: 'unreachable' })).toBe(1)
    })

    it('is 0 only when a credential that was asked for did its job and was confirmed revoked', () => {
      for (const outcome of ['listed', 'not-needed', 'already-signed-in'] as const) {
        expect(probeExitCode(credential(outcome)), outcome).toBe(0)
        expect(probeExitCode(credential(outcome, false)), `${outcome}, not revoked`).toBe(1)
      }
      for (const outcome of ['none', 'rejected', 'refused', 'interrupted', 'cancelled', 'unsupported-protocol', 'declined', 'unavailable'] as const) expect(probeExitCode(credential(outcome)), outcome).toBe(1)
    })
  })

  describe('the question', () => {
    const consent: LoanConsent = { source: 'the GitHub CLI login for octocat', kind: 'gh', host: 'standalone host, pid 7, tcp 127.0.0.1:5', requests: [{ resource: 'https://api.github.com', agents: ['Copilot'] }], unmet: [] }

    it('says what will be read, where it goes, and that it will be revoked', () => {
      const text = formatLoanConsent(consent).join('\n')
      expect(text).toContain('standalone host, pid 7, tcp 127.0.0.1:5')
      expect(text).toContain('https://api.github.com  (needed by Copilot)')
      expect(text).toContain('the GitHub CLI login for octocat')
      expect(text).toContain('revoke it from the host as soon as the models are read')
      expect(text).toContain('No session is created and no model turn is run.')
    })

    it('recommends a narrower token only for a GitHub CLI login', () => {
      expect(formatLoanConsent(consent).join('\n')).toContain('Copilot Requests')
      expect(formatLoanConsent({ ...consent, kind: 'environment', source: 'the AGENT_HOST_GITHUB_TOKEN environment variable' }).join('\n')).not.toContain('Copilot Requests')
    })
  })
})
