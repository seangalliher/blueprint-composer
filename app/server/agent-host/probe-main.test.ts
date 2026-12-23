import { EventEmitter } from 'node:events'
import { PassThrough, Writable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CliIo, runProbeCli } from './probe-main.js'
import { SocketHost, type SocketHostOptions } from './socket-host.js'
import { availableStopSignals, FATAL_EVENTS } from './stop.js'

const TOKEN = 'tok-5e1f0c2a-do-not-print'
const SECRET = 'gho_SENTINEL0123456789abcdefghijklmnopqr'

const hosts: SocketHost[] = []
afterEach(async () => {
  await Promise.all(hosts.splice(0).map(host => host.stop()))
})

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

async function until(done: () => boolean, ms = 4000): Promise<void> {
  const limit = Date.now() + ms
  while (!done()) {
    if (Date.now() > limit) throw new Error('The condition was not met in time.')
    await delay(5)
  }
}

const start = async (options: Partial<SocketHostOptions> = {}) => {
  const host = await SocketHost.start({ mode: 'answer', token: TOKEN, ...options })
  hosts.push(host)
  return host
}

interface Launch {
  interactive?: boolean
  env?: NodeJS.ProcessEnv
  limits?: CliIo['limits']
  /** Streams that replace the test's own, for a test of what happens when the reader of one has gone. */
  stdout?: Writable
  stderr?: Writable
}

/** A stream whose reader has gone: every write fails the way a write to a closed pipe does. */
function brokenStream(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))
    },
  })
}

/** Runs the command in this process with streams and signals of the test's own, so nothing here touches the real terminal. */
function launch(host: SocketHost, args: string[], options: Launch = {}) {
  const stdin = new PassThrough()
  const stdout = options.stdout ?? new PassThrough()
  const stderr = options.stderr ?? new PassThrough()
  const signals = new EventEmitter()
  const exits: number[] = []
  let out = ''
  let err = ''
  if (!options.stdout) stdout.on('data', chunk => (out += String(chunk)))
  if (!options.stderr) stderr.on('data', chunk => (err += String(chunk)))
  const io: CliIo = {
    env: { AGENT_HOST_TOKEN: TOKEN, AGENT_HOST_GITHUB_TOKEN: SECRET, ...options.env },
    stdin,
    stdout,
    stderr,
    interactive: options.interactive ?? false,
    signals,
    hardExit: code => void exits.push(code),
    // A host that never decides is given only a moment to do so, unless a test needs it to take longer.
    limits: { settleMs: 50, ...options.limits },
  }
  const code = runProbeCli(['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '10', ...args], io)
  return { code, stdin, signals, exits, out: () => out, err: () => err }
}

const offers = (host: SocketHost) => host.authentications.filter(call => call.token !== '')
const revokes = (host: SocketHost) => host.authentications.filter(call => call.token === '')
const watching = (signals: EventEmitter) => availableStopSignals().filter(name => signals.listenerCount(name) > 0)
const watchingFatal = (signals: EventEmitter) => FATAL_EVENTS.filter(name => signals.listenerCount(name) > 0)

describe('agreeing to lend the credential', () => {
  it('asks on the terminal, and goes ahead only on a yes', async () => {
    const host = await start()
    const run = launch(host, ['--authenticate-with', 'env'], { interactive: true })
    await until(() => run.err().includes('Continue? [y/N]'))
    expect(host.authentications).toEqual([])
    run.stdin.write('y\n')
    expect(await run.code).toBe(0)
    expect(offers(host).map(call => call.token)).toEqual([SECRET])
    expect(revokes(host)).toHaveLength(1)
    expect(run.out()).toContain('The host accepted it and listed its models.')
  })

  it('does not read or send anything on a no, and says so', async () => {
    for (const answer of ['n\n', '\n', 'no\n', 'maybe\n', 'yes please\n']) {
      const host = await start()
      const run = launch(host, ['--authenticate-with', 'env'], { interactive: true })
      await until(() => run.err().includes('Continue? [y/N]'))
      run.stdin.write(answer)
      expect(await run.code, JSON.stringify(answer)).toBe(1)
      expect(host.authentications, JSON.stringify(answer)).toEqual([])
      expect(run.out(), JSON.stringify(answer)).toContain('You did not confirm, so nothing was read or sent.')
    }
  })

  it('treats a terminal that closes before an answer as a no', async () => {
    const host = await start()
    const run = launch(host, ['--authenticate-with', 'env'], { interactive: true })
    await until(() => run.err().includes('Continue? [y/N]'))
    run.stdin.end()
    expect(await run.code).toBe(1)
    expect(host.authentications).toEqual([])
  })

  it('does not ask when told to go ahead, and leaves the terminal alone', async () => {
    const host = await start()
    const run = launch(host, ['--authenticate-with', 'env', '--yes'], { interactive: true })
    // A no is waiting on the input. If the command read it, the credential would not be offered.
    run.stdin.write('n\n')
    expect(await run.code).toBe(0)
    expect(offers(host)).toHaveLength(1)
    expect(run.err()).not.toContain('Continue?')
    expect(run.stdin.readableLength).toBe(2)
  })

  it('refuses before it connects when there is no terminal to ask in and nothing says to go ahead', async () => {
    const host = await start()
    const run = launch(host, ['--authenticate-with', 'env'], { interactive: false })
    expect(await run.code).toBe(1)
    expect(run.err()).toContain('AGENT_HOST_CONSENT_REQUIRED')
    expect(host.accepted).toBe(0)
  })

  it('prints what it is about to do to the error stream, so a JSON report stays clean', async () => {
    const host = await start()
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--json'])
    expect(await run.code).toBe(0)
    expect(run.err()).toContain('needs a GitHub credential before it will list models')
    expect(JSON.parse(run.out())).toMatchObject({ status: 'connected', credential: { outcome: 'listed', revoked: true } })
  })

  it('reads the credential from the environment it was given, not from the process', async () => {
    const host = await start()
    const original = process.env.AGENT_HOST_GITHUB_TOKEN
    process.env.AGENT_HOST_GITHUB_TOKEN = 'gho_FROMTHEPROCESSENVIRONMENTxxxxxxxxxxxxxx'
    try {
      const run = launch(host, ['--authenticate-with', 'env', '--yes'])
      expect(await run.code).toBe(0)
      expect(offers(host).map(call => call.token)).toEqual([SECRET])
    } finally {
      if (original === undefined) delete process.env.AGENT_HOST_GITHUB_TOKEN
      else process.env.AGENT_HOST_GITHUB_TOKEN = original
    }
  })

  it('never prints either token', async () => {
    const host = await start()
    const run = launch(host, ['--authenticate-with', 'env', '--yes'])
    await run.code
    expect(run.out() + run.err()).not.toContain(SECRET)
    expect(run.out() + run.err()).not.toContain(TOKEN)
  })
})

describe('being told to stop while the credential is lent', () => {
  const stoppable = { silentAboutCredential: true } satisfies Partial<SocketHostOptions>

  it('revokes the credential first, says so, and exits with the signal’s status', async () => {
    for (const [name, status] of [
      ['SIGINT', 130],
      ['SIGTERM', 143],
      ['SIGHUP', 129],
    ] as const) {
      const host = await start(stoppable)
      const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'])
      await until(() => offers(host).length === 1)
      expect(run.err(), name).toContain('Press Ctrl+C to stop')
      const started = Date.now()
      run.signals.emit(name)
      expect(await run.code, name).toBe(status)
      expect(Date.now() - started, name).toBeLessThan(5000)
      expect(host.authentications.map(call => call.token === ''), name).toEqual([false, true])
      expect(run.err(), name).toContain('Stopping. Revoking the credential first')
      expect(run.out(), name).toContain('You stopped the probe before the host decided.')
      expect(run.out(), name).toContain('The host acknowledged the revoke and lists no models for the credential.')
      expect(watching(run.signals), name).toEqual([])
      expect(run.exits, name).toEqual([])
    }
  })

  it('holds the signals only while a credential may be on the host', async () => {
    const host = await start(stoppable)
    const run = launch(host, ['--authenticate-with', 'env', '--wait', '30'], { interactive: true })
    // Asking the question, connecting and reading the credential all happen with the process's usual reaction to Ctrl+C.
    expect(watching(run.signals)).toEqual([])
    expect(watchingFatal(run.signals)).toEqual([])
    await until(() => run.err().includes('Continue? [y/N]'))
    expect(watching(run.signals)).toEqual([])
    expect(watchingFatal(run.signals)).toEqual([])
    run.stdin.write('y\n')
    await until(() => offers(host).length === 1)
    expect(watching(run.signals)).toEqual(availableStopSignals())
    expect(watchingFatal(run.signals)).toEqual([...FATAL_EVENTS])
    run.signals.emit('SIGINT')
    await run.code
    expect(watching(run.signals)).toEqual([])
    expect(watchingFatal(run.signals)).toEqual([])
  })

  it('does not hold the signals at all when no credential is lent', async () => {
    const host = await start()
    const run = launch(host, [])
    expect(await run.code).toBe(0)
    expect(watching(run.signals)).toEqual([])
    const declined = launch(host, ['--authenticate-with', 'env'], { interactive: true })
    await until(() => declined.err().includes('Continue? [y/N]'))
    declined.stdin.write('n\n')
    await declined.code
    expect(watching(declined.signals)).toEqual([])
  })

  it('tells the person how long a host that has not decided yet is waited for, so a pause is not taken for a hang', async () => {
    // The host decides after 1.5 seconds, which ends the wait, so the long setting costs the test nothing.
    const deciding = await start({ verdictDelayMs: 1500 })
    const patient = launch(deciding, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { settleMs: 5000 } })
    await until(() => offers(deciding).length === 1)
    patient.signals.emit('SIGINT')
    expect(await patient.code).toBe(130)
    expect(patient.err()).toContain('Stopping. Revoking the credential first. A host that has not decided about it yet is given up to 5 seconds to, so this can take a moment.')
    const silent = await start(stoppable)
    const brief = launch(silent, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { settleMs: 1000 } })
    await until(() => offers(silent).length === 1)
    brief.signals.emit('SIGINT')
    expect(await brief.code).toBe(130)
    expect(brief.err()).toContain('given up to 1 second to, so this can take a moment.')
  })

  it('lets a host that is still deciding finish before it revokes, so it cannot be left holding the credential', async () => {
    const host = await start({ verdictDelayMs: 400 })
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { settleMs: 3000 } })
    await until(() => offers(host).length === 1)
    run.signals.emit('SIGINT')
    expect(await run.code).toBe(130)
    // Long enough for the host to have decided had it not been waited for. It decided first, and the revoke came after.
    await delay(700)
    expect(host.holdsCredential).toBe(false)
    expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
  })

  it('refuses a wait too short for a host to decide in, before connecting', async () => {
    for (const wait of ['1', '4']) {
      const host = await start()
      const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', wait])
      expect(await run.code, wait).toBe(1)
      expect(run.err(), wait).toContain('--wait must be a whole number from 5 to 300.')
      expect(host.accepted, wait).toBe(0)
    }
    const host = await start()
    expect(await launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '5']).code).toBe(0)
  })

  it('goes on revoking when told to stop a second time, and keeps the first signal’s status', async () => {
    const host = await start(stoppable)
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'])
    await until(() => offers(host).length === 1)
    run.signals.emit('SIGINT')
    run.signals.emit('SIGTERM')
    run.signals.emit('SIGINT')
    expect(await run.code).toBe(130)
    expect(revokes(host)).toHaveLength(1)
    expect(run.err().match(/Stopping\./g)).toHaveLength(1)
  })

  it('still exits with the signal’s status, and warns, when the host never confirms the revoke', async () => {
    const host = await start({ ...stoppable, neverConfirmRevoke: true })
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { revokeWaitMs: 150 } })
    await until(() => offers(host).length === 1)
    run.signals.emit('SIGINT')
    expect(await run.code).toBe(130)
    expect(revokes(host)).toHaveLength(1)
    expect(run.out()).toContain('WARNING: the host did not acknowledge the revoke')
  })

  it('ends the process itself when winding down takes far too long, and only then', async () => {
    const host = await start({ ...stoppable, neverConfirmRevoke: true })
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { revokeWaitMs: 1200, hardExitMs: 150 } })
    await until(() => offers(host).length === 1)
    expect(run.exits).toEqual([])
    run.signals.emit('SIGTERM')
    await until(() => run.exits.length > 0)
    expect(run.exits).toEqual([143])
    expect(await run.code).toBe(143)
  })

  it('disarms that deadline once it has wound down in time', async () => {
    const host = await start(stoppable)
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { hardExitMs: 300 } })
    await until(() => offers(host).length === 1)
    run.signals.emit('SIGINT')
    expect(await run.code).toBe(130)
    await delay(600)
    expect(run.exits).toEqual([])
  })

  it('does not end the process on its own when nobody asked it to stop', async () => {
    const host = await start({ neverConfirmRevoke: true })
    const run = launch(host, ['--authenticate-with', 'env', '--yes'], { limits: { revokeWaitMs: 100, hardExitMs: 10 } })
    expect(await run.code).toBe(1)
    await delay(100)
    expect(run.exits).toEqual([])
  })
})

describe('output that nobody reads any more', () => {
  /** Records uncaught exceptions, which is what an unhandled stream error becomes. */
  const watchUncaught = () => {
    const seen: unknown[] = []
    const record = (error: unknown) => void seen.push(error)
    process.on('uncaughtException', record)
    return { seen, release: () => void process.off('uncaughtException', record) }
  }

  it('still revokes and exits with the signal’s status when the error stream has gone, as when a pipe it was sent to closes first', async () => {
    const uncaught = watchUncaught()
    try {
      const host = await start({ silentAboutCredential: true })
      const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { stderr: brokenStream() })
      await until(() => offers(host).length === 1)
      run.signals.emit('SIGINT')
      expect(await run.code).toBe(130)
      expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
      await delay(50)
      expect(uncaught.seen).toEqual([])
    } finally {
      uncaught.release()
    }
  })

  it('still reports the right exit status when the output stream has gone', async () => {
    const uncaught = watchUncaught()
    try {
      const host = await start()
      const run = launch(host, ['--authenticate-with', 'env', '--yes'], { stdout: brokenStream() })
      expect(await run.code).toBe(0)
      expect(revokes(host)).toHaveLength(1)
      await delay(50)
      expect(uncaught.seen).toEqual([])
    } finally {
      uncaught.release()
    }
  })

  it('listens for the errors of the streams only while it runs', async () => {
    const host = await start()
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const before = [stdout.listenerCount('error'), stderr.listenerCount('error')]
    const run = launch(host, [], { stdout, stderr })
    expect([stdout.listenerCount('error'), stderr.listenerCount('error')]).toEqual([before[0]! + 1, before[1]! + 1])
    await run.code
    expect([stdout.listenerCount('error'), stderr.listenerCount('error')]).toEqual(before)
  })
})

describe('failing while the credential is lent', () => {
  const stoppable = { silentAboutCredential: true } satisfies Partial<SocketHostOptions>

  it('revokes the credential, exits with 1 and names only the kind of failure when code throws with nothing to catch it', async () => {
    const host = await start(stoppable)
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'])
    await until(() => offers(host).length === 1)
    run.signals.emit('uncaughtException', Object.assign(new TypeError(`it said ${SECRET} and ${TOKEN}`), { code: 'ERR_TEST' }))
    expect(await run.code).toBe(1)
    expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
    expect(run.err()).toContain('Stopping after an unexpected error (TypeError ERR_TEST). Revoking the credential first')
    expect(run.err() + run.out()).not.toContain('it said')
    expect(run.err() + run.out()).not.toContain(SECRET)
    expect(run.err() + run.out()).not.toContain(TOKEN)
    expect(run.out()).toContain('The probe stopped early because of an unexpected failure')
    expect(run.out()).not.toContain('You stopped the probe')
    expect(watchingFatal(run.signals)).toEqual([])
    expect(watching(run.signals)).toEqual([])
  })

  it('does not print a name that is not a plain identifier, such as one that holds a secret', async () => {
    for (const named of [Object.assign(new Error('x'), { name: SECRET }), Object.assign(new Error('x'), { name: 'Has Spaces' }), Object.assign(new Error('x'), { name: 'A'.repeat(41) }), Object.assign(new Error('x'), { name: '' })]) {
      const host = await start(stoppable)
      const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'])
      await until(() => offers(host).length === 1)
      run.signals.emit('uncaughtException', named)
      expect(await run.code).toBe(1)
      expect(run.err()).toContain('Stopping after an unexpected error (Error). Revoking the credential first')
      expect(run.err() + run.out()).not.toContain(SECRET)
    }
  })

  it('still winds down, with the deadline armed, when what failed throws as it is looked at', async () => {
    const host = await start({ ...stoppable, neverConfirmRevoke: true })
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { revokeWaitMs: 1200, hardExitMs: 150 } })
    await until(() => offers(host).length === 1)
    const hostile = new Error('x')
    Object.defineProperty(hostile, 'name', {
      get() {
        throw new Error('not a name')
      },
    })
    run.signals.emit('uncaughtException', hostile)
    await until(() => run.exits.length > 0)
    expect(run.exits).toEqual([1])
    expect(await run.code).toBe(1)
    expect(revokes(host)).toHaveLength(1)
    expect(run.err()).toContain('Stopping after an unexpected error (Error).')
  })

  it('ends with the signal’s status when winding down takes too long after a failure and then a signal', async () => {
    const host = await start({ ...stoppable, neverConfirmRevoke: true })
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { revokeWaitMs: 1200, hardExitMs: 300 } })
    await until(() => offers(host).length === 1)
    run.signals.emit('uncaughtException', new Error('first'))
    run.signals.emit('SIGINT')
    await until(() => run.exits.length > 0)
    expect(run.exits).toEqual([130])
    expect(await run.code).toBe(130)
  })

  it('reports it as a failure, not as something the person did, when the run is cut short by one', async () => {
    const host = await start(stoppable)
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30', '--json'])
    await until(() => offers(host).length === 1)
    run.signals.emit('uncaughtException', new Error('boom'))
    expect(await run.code).toBe(1)
    expect(JSON.parse(run.out())).toMatchObject({ credential: { outcome: 'failed', revoked: true } })
  })

  it('still reports it as the person’s doing when they stopped it first and something failed afterwards', async () => {
    const host = await start(stoppable)
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30', '--json'])
    await until(() => offers(host).length === 1)
    run.signals.emit('SIGINT')
    run.signals.emit('uncaughtException', new Error('boom'))
    expect(await run.code).toBe(130)
    expect(JSON.parse(run.out())).toMatchObject({ credential: { outcome: 'cancelled', revoked: true } })
  })

  it('does the same for a rejection that nothing handled, whatever it was rejected with', async () => {
    for (const reason of ['a plain string', undefined, { name: 'Not<A>Name', code: 'lower case' }]) {
      const host = await start(stoppable)
      const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'])
      await until(() => offers(host).length === 1)
      run.signals.emit('unhandledRejection', reason, Promise.resolve())
      expect(await run.code, String(reason)).toBe(1)
      expect(revokes(host), String(reason)).toHaveLength(1)
      expect(run.err(), String(reason)).toContain('Stopping after an unexpected rejection (Error). Revoking the credential first')
    }
  })

  it('exits with 1 even when the loan itself went well, because something did not', async () => {
    // The host lists models at once, acknowledges the revoke, and then takes a while to let go, so the check of the revoke is still running.
    const host = await start({ revokeTakesEffectAfterMs: 500 })
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'])
    await until(() => revokes(host).length === 1)
    run.signals.emit('uncaughtException', new RangeError('late'))
    expect(await run.code).toBe(1)
    expect(run.out()).toContain('The host accepted it and listed its models.')
    expect(run.out()).toContain('The host acknowledged the revoke and no longer lists the models.')
  })

  it('tells of the failure once and arms the deadline that ends the process when winding down takes far too long', async () => {
    const host = await start({ ...stoppable, neverConfirmRevoke: true })
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '30'], { limits: { revokeWaitMs: 1200, hardExitMs: 150 } })
    await until(() => offers(host).length === 1)
    run.signals.emit('uncaughtException', new Error('first'))
    run.signals.emit('uncaughtException', new Error('second'))
    await until(() => run.exits.length > 0)
    expect(run.exits).toEqual([1])
    expect(await run.code).toBe(1)
    expect(run.err().match(/Stopping after/g)).toHaveLength(1)
  })

  it('does not treat a failure outside the loan as its business', async () => {
    const host = await start()
    const run = launch(host, ['--authenticate-with', 'env'], { interactive: true })
    await until(() => run.err().includes('Continue? [y/N]'))
    expect(run.signals.listenerCount('uncaughtException')).toBe(0)
    run.stdin.write('n\n')
    await run.code
  })
})

describe('a host that decides at once', () => {
  it('reports a rejection that reaches it in the same network read as the answer, instead of waiting out the whole time in silence', async () => {
    const host = await start({ silentAboutCredential: true, rejectInSameWrite: true })
    const started = Date.now()
    const run = launch(host, ['--authenticate-with', 'env', '--yes', '--wait', '5'])
    expect(await run.code).toBe(1)
    expect(Date.now() - started).toBeLessThan(3500)
    expect(run.out()).toContain('The host did not accept it: it asked for a new credential.')
    expect(offers(host)).toHaveLength(1)
    expect(revokes(host)).toHaveLength(1)
  })
})

describe('staying alive while it runs', () => {
  it('holds the event loop open for as long as the command runs, because some of its waits do not, and lets go afterwards', async () => {
    const host = await start()
    const created = vi.spyOn(globalThis, 'setInterval')
    const cleared = vi.spyOn(globalThis, 'clearInterval')
    try {
      const run = launch(host, [])
      const timer = created.mock.results[0]?.value as NodeJS.Timeout
      expect(created).toHaveBeenCalledTimes(1)
      expect(timer.hasRef()).toBe(true)
      await run.code
      expect(cleared).toHaveBeenCalledWith(timer)
    } finally {
      created.mockRestore()
      cleared.mockRestore()
    }
  })
})

describe('the usage text', () => {
  it('names the options, the Ctrl+C behaviour and the exit status for a signal', async () => {
    const host = await start()
    const run = launch(host, ['--help'])
    expect(await run.code).toBe(0)
    expect(run.out()).toContain('--authenticate-with')
    expect(run.out()).toContain('Press Ctrl+C while the credential is lent and it is revoked before the probe exits.')
    expect(run.out()).toContain('128 plus the signal number')
    expect(host.accepted).toBe(0)
  })
})
