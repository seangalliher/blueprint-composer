import { describe, expect, it } from 'vitest'
import { buildCreateArguments, nodeRunner, PAC_INSTALL_HINT, PAC_SIGN_IN_HINT, PacProvisioner, parseAuthWho, parseVersion, type CommandResult, type CommandRunner } from './pac-provisioner.js'
import { environmentIdsIn, excerptProviderOutput, provisioningRequestSchema, type ProviderIdentity } from './schemas.js'

const request = provisioningRequestSchema.parse({ name: 'Composer Sandbox', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' })

const tenant = '00000000-0000-4000-8000-000000000001'
const otherTenant = '00000000-0000-4000-8000-000000000002'
const directoryObject = '00000000-0000-4000-8000-0000000000a1'
const expected: ProviderIdentity = { account: 'maker@example.test', tenantId: tenant, objectId: directoryObject }

// What `pac auth who` printed on a real machine, with the account, the tenant and the names made up.
const authWho = (user = 'Maker@Example.test', tenantId = tenant) => [
  'Microsoft PowerPlatform CLI',
  'Version: 2.3.2+g3ca74c6 (.NET 10.0.15)',
  '',
  `Connected as ${user}`,
  'Type: User',
  'Cloud: Public',
  `Tenant Id: ${tenantId}`,
  `User: ${user}`,
  `Entra ID Object Id: ${directoryObject}`,
  'User Country/Region: US',
  'Token Expires: 12/20/2026 1:00:00 PM +00:00',
  'Environment Type: Sandbox',
  'Friendly name: Contoso Dev',
].join('\n')

const done = (overrides: Partial<CommandResult> = {}): CommandResult => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false, ...overrides })
const isWho = (args: readonly string[]) => args[0] === 'auth'

function provisioner(answer: CommandResult | ((args: readonly string[], call: number) => CommandResult)) {
  const calls: { command: string; args: readonly string[]; timeoutMs: number }[] = []
  const run: CommandRunner = async (command, args, options) => {
    calls.push({ command, args, timeoutMs: options.timeoutMs })
    return typeof answer === 'function' ? answer(args, calls.length) : answer
  }
  return { calls, pac: new PacProvisioner({ run, command: 'pac-test' }) }
}

/** A tool that is signed in as `user`, and answers a request to create with `created`. */
const signedIn = (created: CommandResult, user = 'Maker@Example.test') => provisioner(args => isWho(args) ? done({ stdout: authWho(user) }) : created)

describe('the Power Platform CLI as a provider (#109)', () => {
  describe('reading what it prints', () => {
    it('takes the account, the tenant and the directory identifier from the lines that are named exactly, in lower case', () => {
      expect(parseAuthWho(authWho())).toEqual({ type: 'User', identity: expected })
      expect(parseAuthWho(authWho().replace(/Entra ID Object Id: .*\n/, ''))).toEqual({ type: 'User', identity: { account: 'maker@example.test', tenantId: tenant } })
    })

    it('is not fooled by a name that holds an account, a tenant or a line that looks like a fact', () => {
      // A name that a person gave to a profile or an environment can hold anything, including an account.
      const spoofed = [
        'Connected as spoof@example.test',
        'Friendly name: User: spoof@example.test',
        'Profile Name: spoof@example.test Tenant Id: 00000000-0000-4000-8000-0000000000ff',
        'Environment Type: Production',
        'User Country/Region: spoof@example.test',
      ].join('\n')
      expect(parseAuthWho(spoofed)).toEqual({})
      expect(parseAuthWho(`${spoofed}\n${authWho()}`).identity).toEqual(expected)
      expect(parseAuthWho(`${authWho()}\nFriendly name: User: spoof@example.test`).identity).toEqual(expected)
    })

    it('reads no identity without a valid account or tenant, and says when the sign-in is not a person', () => {
      expect(parseAuthWho(authWho().replace(/Tenant Id: .*/, 'Tenant Id: not-a-tenant')).identity).toBeUndefined()
      expect(parseAuthWho(authWho().replace(/^User: .*/m, 'User: nameless')).identity).toBeUndefined()
      expect(parseAuthWho('No profiles were found on this computer.')).toEqual({})
      expect(parseAuthWho(authWho().replace('Type: User', 'Type: ServicePrincipal')).type).toBe('ServicePrincipal')
    })

    it('reads the version from the banner', () => {
      expect(parseVersion(authWho())).toBe('2.3.2+g3ca74c6')
      expect(parseVersion('nothing')).toBeUndefined()
    })
  })

  describe('readiness', () => {
    it('is ready as the active sign-in, and says which version, account and tenant', async () => {
      const { pac, calls } = provisioner(done({ stdout: authWho() }))
      expect(await pac.readiness()).toEqual({ provider: 'pac', installed: true, version: '2.3.2+g3ca74c6', identity: expected, problems: [] })
      expect(calls).toEqual([{ command: 'pac-test', args: ['auth', 'who'], timeoutMs: 15_000 }])
    })

    it('says what to do when it is not installed, not signed in, not a person, unreadable or slow', async () => {
      expect(await provisioner(done({ exitCode: null, spawnError: 'ENOENT' })).pac.readiness()).toEqual({ provider: 'pac', installed: false, problems: [PAC_INSTALL_HINT] })
      expect(await provisioner(done({ exitCode: 1, stderr: "Error: No profiles were found on this computer. Please run 'pac auth create' to create one." })).pac.readiness()).toMatchObject({ installed: true, problems: [PAC_SIGN_IN_HINT] })
      expect(await provisioner(done({ stdout: authWho().replace('Type: User', 'Type: ServicePrincipal') })).pac.readiness()).toMatchObject({ problems: [expect.stringContaining('not as a person')] })
      expect(await provisioner(done({ stdout: authWho().replace(/Tenant Id: .*/, 'Tenant Id: unknown') })).pac.readiness()).toMatchObject({ installed: true, problems: [expect.stringContaining('could not be read')] })
      expect(await provisioner(done({ exitCode: 1, stderr: 'Error: boom' })).pac.readiness()).toMatchObject({ problems: [expect.stringContaining('Error: boom')] })
      expect(await provisioner(done({ exitCode: null, timedOut: true })).pac.readiness()).toMatchObject({ problems: [expect.stringContaining('did not answer in time')] })
      const unreadable = await provisioner(done({ stdout: authWho().replace(/Tenant Id: .*/, 'Tenant Id: unknown') })).pac.readiness()
      expect(unreadable.identity).toBeUndefined()
    })
  })

  describe('creating', () => {
    it('reads who it acts as, sends each value as one argument, asks for a request that returns when it is accepted, and reads who again', async () => {
      const { pac, calls } = signedIn(done({ stdout: '{"ok":true}' }))
      expect(await pac.create({ ...request, name: 'Composer Sandbox; calc & "x"', domain: 'composer-sbx' }, expected)).toEqual({ kind: 'accepted', output: '{"ok":true}\n' })
      expect(calls).toEqual([
        { command: 'pac-test', args: ['auth', 'who'], timeoutMs: 15_000 },
        {
          command: 'pac-test', timeoutMs: 180_000,
          args: ['admin', 'create', '--name', 'Composer Sandbox; calc & "x"', '--type', 'Sandbox', '--region', 'unitedstates', '--currency', 'USD', '--language', 'English', '--domain', 'composer-sbx', '--async', '--json'],
        },
        { command: 'pac-test', args: ['auth', 'who'], timeoutMs: 15_000 },
      ])
      expect(buildCreateArguments(request)).not.toContain('--domain')
    })

    it('sends nothing when it acts as another account or tenant than the plan, or when it cannot tell who it acts as', async () => {
      const others: [string, CommandResult][] = [
        ['another account', done({ stdout: authWho('Other@Example.test') })],
        ['another tenant', done({ stdout: authWho('Maker@Example.test', otherTenant) })],
        ['another directory identity', done({ stdout: authWho().replace(directoryObject, '00000000-0000-4000-8000-0000000000a2') })],
        ['no readable identity', done({ stdout: 'nothing' })],
        ['a failed command', done({ exitCode: 1, stderr: 'Error: expired' })],
        ['a command that ran out of time', done({ exitCode: null, timedOut: true })],
      ]
      for (const [name, answer] of others) {
        const { pac, calls } = provisioner(answer)
        const outcome = await pac.create(request, expected)
        expect(outcome.kind, name).toBe('refused')
        expect(outcome.output, name).toContain('Nothing was sent')
        expect(calls.map(call => call.args[0]), name).toEqual(['auth'])
      }
      const missing = await provisioner(done({ exitCode: null, spawnError: 'ENOENT' })).pac.create(request, expected)
      expect(missing).toMatchObject({ kind: 'refused', output: expect.stringContaining('could not be started') })
    })

    it('reports that it cannot tell who the request ran as when who it acts as changed, or cannot be read, after the request was sent', async () => {
      for (const [name, after] of [['another tenant', done({ stdout: authWho('Maker@Example.test', otherTenant) })], ['another account', done({ stdout: authWho('Other@Example.test') })], ['an unreadable answer', done({ exitCode: 1 })]] as const) {
        const { pac, calls } = provisioner((args, call) => isWho(args) ? (call === 1 ? done({ stdout: authWho() }) : after) : done({ stdout: '{"ok":true}' }))
        const outcome = await pac.create(request, expected)
        expect(outcome.kind, name).toBe('uncertain')
        expect(outcome.output, name).toContain('cannot tell who the request ran as')
        expect(calls.map(call => call.args[0]), name).toEqual(['auth', 'admin', 'auth'])
      }
    })

    it('maps what happened to an outcome: only a success is accepted, and a failure after the command started is not taken for a refusal', async () => {
      expect(await signedIn(done({ exitCode: 0, stdout: 'ok' })).pac.create(request, expected)).toMatchObject({ kind: 'accepted' })
      // `pac` exits with an error both when it could not send the request and when it could not read the answer to one that it sent.
      expect(await signedIn(done({ exitCode: 1, stderr: 'Error: capacity' })).pac.create(request, expected)).toEqual({ kind: 'uncertain', output: '\nError: capacity' })
      expect(await signedIn(done({ exitCode: null, timedOut: true, stdout: 'partial' })).pac.create(request, expected)).toMatchObject({ kind: 'uncertain' })
      expect(await signedIn(done({ exitCode: null })).pac.create(request, expected)).toMatchObject({ kind: 'uncertain' })
      // A refusal is only what is known to have sent nothing.
      const missing = await signedIn(done({ exitCode: null, spawnError: 'ENOENT' })).pac.create(request, expected)
      expect(missing).toMatchObject({ kind: 'refused', output: expect.stringContaining('could not be started') })
    })
  })

  describe('running a program', () => {
    const node = process.execPath

    it('returns what a program printed and its exit code, and passes its arguments without a shell', async () => {
      expect(await nodeRunner(node, ['-e', 'console.log(process.argv[1])', 'a & b; $(c)'], { timeoutMs: 20_000 })).toMatchObject({ exitCode: 0, stdout: 'a & b; $(c)\n', timedOut: false })
      expect(await nodeRunner(node, ['-e', 'console.error("bad"); process.exit(3)'], { timeoutMs: 20_000 })).toMatchObject({ exitCode: 3, stderr: 'bad\n', timedOut: false })
    })

    it('says when a program is not installed, and when it ran out of time', async () => {
      expect(await nodeRunner('pbc-no-such-program-9f3', [], { timeoutMs: 5_000 })).toMatchObject({ exitCode: null, spawnError: 'ENOENT' })
      expect(await nodeRunner(node, ['-e', 'setTimeout(() => {}, 20000)'], { timeoutMs: 400 })).toMatchObject({ exitCode: null, timedOut: true })
    })
  })
})

describe('what the provider says is shown as text', () => {
  it('removes control characters and escape sequences, and bounds the length', () => {
    expect(excerptProviderOutput('\u001b[1;31mError\u001b[0m\u0000 \u0007text\r\nnext')).toBe('Error text\nnext')
    expect(excerptProviderOutput('x'.repeat(2_000))).toHaveLength(1_501)
    expect(excerptProviderOutput('  \n ')).toBe('')
  })
})

describe('the identifiers that the provider names as an environment\'s', () => {
  const id = '4a1b2c3d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
  const other = '99999999-9999-4999-8999-999999999999'

  it('takes the ones that are labeled as an environment\'s, in the forms that a command prints, in lower case and once', () => {
    expect(environmentIdsIn(`Environment Id: ${id.toUpperCase()}`)).toEqual([id])
    expect(environmentIdsIn(`{"EnvironmentId":"${id}","Other":"x"}`)).toEqual([id])
    expect(environmentIdsIn(`{ "environmentId" : "${id}" }`)).toEqual([id])
    expect(environmentIdsIn(`environment_id=${id}`)).toEqual([id])
    expect(environmentIdsIn(`See https://admin.example.test/environments/${id}/hub`)).toEqual([id])
    expect(environmentIdsIn(`Environment ID : ${id}\n{"environmentId":"${id}"}\n/environments/${id}`)).toEqual([id])
    expect(environmentIdsIn(`Environment Id: ${id}\nEnvironment Id: ${other}`)).toEqual([id, other])
  })

  it('takes no identifier that is not labeled as an environment\'s: a tenant, an operation, a directory object, an organization or a bare one', () => {
    const text = [
      `Tenant Id: ${other}`, `Operation Id: ${other}`, `Entra ID Object Id: ${other}`, `Organization Id: ${other}`, `Unique name: ${other}`,
      `Created ${other} at last`, `{"id":"${other}","operationId":"${other}"}`, `Environment created: ${other}`,
      // The label has to start the word: these are the identifiers of other things.
      `{"previousEnvironmentId":"${other}"}`, `source_environment_id=${other}`, `RelatedEnvironmentId: ${other}`,
    ].join('\n')
    expect(environmentIdsIn(text)).toEqual([])
    expect(environmentIdsIn('')).toEqual([])
  })

  it('keeps no more than ten', () => {
    const many = Array.from({ length: 14 }, (_, index) => `Environment Id: 00000000-0000-4000-8000-${String(index).padStart(12, '0')}`).join('\n')
    expect(environmentIdsIn(many)).toHaveLength(10)
  })
})
