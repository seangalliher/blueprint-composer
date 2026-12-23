import { type ChildProcess, execFile } from 'node:child_process'
import { copyFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeModels, fakeRootState } from './host-brain.js'
import { SocketHost, type SocketHostOptions } from './socket-host.js'

const TOKEN = 'tok-9b3a77c2-do-not-print'
const SECRET = 'gho_SENTINEL0123456789abcdefghijklmnopqr'
const cli = fileURLToPath(new URL('./probe-cli.ts', import.meta.url))
const appDirectory = fileURLToPath(new URL('../../', import.meta.url))

interface CliResult {
  code: number
  stdout: string
  stderr: string
  killed: boolean
  ms: number
}

/** The child starts without proxy settings, so these tests do not depend on the machine that runs them. A test can override. */
const cleanEnvironment: NodeJS.ProcessEnv = {
  NODE_USE_ENV_PROXY: '',
  NODE_OPTIONS: '',
  HTTP_PROXY: '',
  http_proxy: '',
  HTTPS_PROXY: '',
  https_proxy: '',
  NO_PROXY: '',
  no_proxy: '',
}

/** The TypeScript loader by absolute address, so a test can run the command from any working directory. */
const tsxLoader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href

/** How long a command may run before the test gives up on it. */
const CLI_TIMEOUT_MS = 20_000

/**
 * Starts the real command. The time limit is how a process that refuses to exit shows up as `killed`. A process that exits
 * by itself after the test sent it a signal is not killed, although Node.js marks any child that `kill()` was called on.
 */
const launchCli = (args: string[], env: NodeJS.ProcessEnv = {}, cwd: string = appDirectory) => {
  const started = Date.now()
  let child: ChildProcess | undefined
  const done = new Promise<CliResult>(resolve => {
    child = execFile(process.execPath, ['--import', tsxLoader, cli, ...args], { cwd, env: { ...process.env, ...cleanEnvironment, ...env }, timeout: CLI_TIMEOUT_MS, windowsHide: true }, (error, stdout, stderr) => {
      const failure = error as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string; signal?: string | null }) | null
      const ms = Date.now() - started
      // Windows reports no signal for a process that was ended, so running out the limit counts as well.
      const killed = failure?.killed === true && (Boolean(failure.signal) || ms >= CLI_TIMEOUT_MS - 500)
      resolve({ code: failure ? (typeof failure.code === 'number' ? failure.code : 1) : 0, stdout, stderr, killed, ms })
    })
  })
  return { child: child!, done }
}

const run = (args: string[], env: NodeJS.ProcessEnv = {}, cwd: string = appDirectory) => launchCli(args, env, cwd).done

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

async function until(done: () => boolean, ms = 15_000): Promise<void> {
  const limit = Date.now() + ms
  while (!done()) {
    if (Date.now() > limit) throw new Error('The condition was not met in time.')
    await delay(10)
  }
}

const hosts: SocketHost[] = []
const emptyDirectories: string[] = []
const start = async (options: SocketHostOptions) => {
  const host = await SocketHost.start(options)
  hosts.push(host)
  return host
}

afterEach(async () => {
  await Promise.all(hosts.splice(0).map(host => host.stop()))
  // A copy of the Node.js executable that has only just exited can stay locked for a moment while it is scanned, so removal
  // retries without blocking and is given far longer than the default hook limit.
  await Promise.all(emptyDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })))
}, 90_000)

describe('host probe command', () => {
  it('attaches to a host, prints the report and never prints the token', async () => {
    const host = await start({ mode: 'answer', token: TOKEN })
    const result = await run(['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '10'], { AGENT_HOST_TOKEN: TOKEN })
    expect(result.killed).toBe(false)
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('Attached over the Agent Host Protocol 1.0.0')
    expect(result.stdout).toContain('Agent Copilot [copilotcli]')
    expect(result.stdout + result.stderr).not.toContain(TOKEN)
    expect(host.methods).toEqual(['initialize'])
  }, 40_000)

  it('prints nothing of a malformed frame, even though the protocol client would echo it', async () => {
    const escape = String.fromCharCode(27)
    const bell = String.fromCharCode(7)
    const host = await start({ mode: 'answer', token: TOKEN, noise: [`${escape}]0;PWNED-TITLE${bell}${escape}[2Jnot json`, '123', new Uint8Array([0xff, 0xfe])] })
    const result = await run(['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '10'], { AGENT_HOST_TOKEN: TOKEN })
    expect(result.killed).toBe(false)
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('Attached over the Agent Host Protocol 1.0.0')
    expect(`${result.stdout}${result.stderr}`).not.toContain(escape)
    expect(`${result.stdout}${result.stderr}`).not.toContain('PWNED')
  }, 40_000)

  it('exits promptly and says so when the host accepts the connection and never answers the upgrade', async () => {
    const host = await start({ mode: 'mute' })
    const result = await run(['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '1'], { AGENT_HOST_TOKEN: TOKEN })
    expect(result.killed, 'the process had to be killed because it never exited').toBe(false)
    expect(result.code).toBe(1)
    expect(result.stdout).toContain('AGENT_HOST_TIMEOUT')
    expect(result.stdout + result.stderr).not.toContain(TOKEN)
    expect(result.ms).toBeLessThan(15_000)
  }, 40_000)

  it('exits promptly when the host completes the upgrade and then freezes', async () => {
    const host = await start({ mode: 'silent' })
    const result = await run(['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '1'], { AGENT_HOST_TOKEN: TOKEN })
    expect(result.killed, 'the process had to be killed because it never exited').toBe(false)
    expect(result.code).toBe(1)
    expect(result.stdout).toContain('AGENT_HOST_TIMEOUT')
    expect(result.ms).toBeLessThan(15_000)
  }, 40_000)

  it('refuses an address that carries a token, without echoing it', async () => {
    const result = await run(['--url', `ws://127.0.0.1:9/?tkn=${TOKEN}`])
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('AGENT_HOST_ENDPOINT_REFUSED')
    expect(result.stdout + result.stderr).not.toContain(TOKEN)
  }, 40_000)

  it('exits with 2 and says how to start a persistent host when the registry is empty', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'pbc-cli-registry-'))
    emptyDirectories.push(empty)
    const result = await run([], { AGENT_HOST_USER_DATA_DIR: empty })
    expect(result.code).toBe(2)
    expect(result.stdout).toContain('code agent host')
  }, 40_000)
})

describe('host probe command with a credential', () => {
  const lend = (host: SocketHost, ...more: string[]) => ['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '10', '--wait', '10', ...more]
  const environment = { AGENT_HOST_TOKEN: TOKEN, AGENT_HOST_GITHUB_TOKEN: SECRET }
  const offers = (host: SocketHost) => host.authentications.filter(call => call.token !== '')
  const revokes = (host: SocketHost) => host.authentications.filter(call => call.token === '')

  it('says what it will do, offers the credential from the environment, lists the models and revokes it', async () => {
    const host = await start({ mode: 'answer', token: TOKEN })
    const result = await run(lend(host, '--authenticate-with', 'env', '--yes'), environment)
    expect(result.killed).toBe(false)
    expect(result.code).toBe(0)
    expect(result.stderr).toContain('needs a GitHub credential before it will list models')
    expect(result.stderr).toContain('the AGENT_HOST_GITHUB_TOKEN environment variable')
    expect(result.stdout).toContain('model-alpha (Model Alpha, 200,000 tokens of context)')
    expect(result.stdout).toContain('Credential (the AGENT_HOST_GITHUB_TOKEN environment variable): The host accepted it and listed its models.')
    expect(result.stdout).toContain('The host acknowledged the revoke and no longer lists the models.')
    expect(`${result.stdout}${result.stderr}`).not.toContain(SECRET)
    expect(`${result.stdout}${result.stderr}`).not.toContain(TOKEN)
    expect(host.authentications).toEqual([
      { resource: 'https://api.github.com', token: SECRET },
      { resource: 'https://api.github.com', token: '' },
    ])
    expect(host.holdsCredential).toBe(false)
  }, 40_000)

  it('exits with an error, as JSON when asked, for a credential the host does not accept, and still revokes it', async () => {
    const host = await start({ mode: 'answer', token: TOKEN, acceptToken: 'some-other-token-value' })
    const result = await run(lend(host, '--authenticate-with', 'env', '--yes', '--json'), environment)
    expect(result.killed).toBe(false)
    expect(result.code).toBe(1)
    const report = JSON.parse(result.stdout) as { credential: { outcome: string; revoked: boolean } }
    expect(report.credential).toMatchObject({ outcome: 'rejected', revoked: true })
    expect(`${result.stdout}${result.stderr}`).not.toContain(SECRET)
    expect(offers(host)).toHaveLength(1)
    expect(revokes(host)).toHaveLength(1)
  }, 40_000)

  it('does not connect at all when there is no terminal to ask in and no --yes', async () => {
    const host = await start({ mode: 'answer', token: TOKEN })
    const result = await run(lend(host, '--authenticate-with', 'env'), environment)
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('AGENT_HOST_CONSENT_REQUIRED')
    expect(result.stderr).toContain('--yes')
    expect(host.accepted).toBe(0)
    expect(`${result.stdout}${result.stderr}`).not.toContain(SECRET)
  }, 40_000)

  it('refuses a source that is not named exactly, and a combination that cannot work, before connecting', async () => {
    const host = await start({ mode: 'answer', token: TOKEN })
    const url = ['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '10']
    for (const [extra, expected] of [
      [['--authenticate-with', 'token'], 'AGENT_HOST_CREDENTIAL_SOURCE_INVALID'],
      [['--authenticate-with', 'gh:'], 'AGENT_HOST_CREDENTIAL_SOURCE_INVALID'],
      [['--authenticate-with', '--yes'], 'AGENT_HOST_CREDENTIAL_SOURCE_INVALID'],
      [['--authenticate-with', 'env', '--yes', '--no-connect'], '--no-connect'],
      [['--authenticate-with', 'env', '--yes', '--wait', '0'], '--wait must be a whole number'],
    ] as const) {
      const result = await run([...url, ...extra], environment)
      expect(result.code, extra.join(' ')).toBe(1)
      expect(result.stderr, extra.join(' ')).toContain(expected)
    }
    expect(host.accepted).toBe(0)
  }, 60_000)

  it('sends nothing when the credential cannot be read', async () => {
    const host = await start({ mode: 'answer', token: TOKEN })
    const result = await run(lend(host, '--authenticate-with', 'env', '--yes'), { AGENT_HOST_TOKEN: TOKEN, AGENT_HOST_GITHUB_TOKEN: '' })
    expect(result.code).toBe(1)
    expect(result.stdout).toContain('AGENT_HOST_GITHUB_TOKEN is not set.')
    expect(host.authentications).toEqual([])
  }, 40_000)

  it('leaves a host that is already signed in alone', async () => {
    const signedIn = { ...fakeRootState, agents: [{ ...fakeRootState.agents[0]!, models: fakeModels }] }
    const host = await start({ mode: 'answer', token: TOKEN, rootState: signedIn })
    const result = await run(lend(host, '--authenticate-with', 'env', '--yes'), environment)
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('The host is already signed in, so nothing was sent')
    expect(result.stderr).not.toContain('needs a GitHub credential')
    expect(host.authentications).toEqual([])
  }, 40_000)

  it('reports, and exits with 1, when the host goes away after it acknowledged the revoke, instead of ending without a word', async () => {
    // The host keeps its models and then drops the connection, so nothing is left to keep the process running but its own timers.
    const host = await start({ mode: 'answer', token: TOKEN, keepModelsAfterRevoke: true, dropAfterRevokeMs: 30 })
    const result = await run(lend(host, '--authenticate-with', 'env', '--yes'), environment)
    expect(result.killed).toBe(false)
    expect(result.stderr).not.toContain('unsettled top-level await')
    expect(result.code).toBe(1)
    expect(result.stdout).toContain('WARNING: the host acknowledged the revoke but')
    expect(result.stdout).toContain('so the credential may still be on it')
    expect(`${result.stdout}${result.stderr}`).not.toContain(SECRET)
  }, 40_000)

  it('revokes the credential and exits with 1 when code in the real process fails with nothing to catch it, without repeating what it said', async () => {
    const host = await start({ mode: 'answer', token: TOKEN, silentAboutCredential: true })
    const directory = mkdtempSync(join(tmpdir(), 'pbc-throw-'))
    emptyDirectories.push(directory)
    const marker = join(directory, 'now')
    // A module loaded into the command's own process throws from a timer once the marker exists, as a bug in the middle of the loan would.
    const injector = `data:text/javascript,${encodeURIComponent(
      "import { existsSync } from 'node:fs'; const timer = setInterval(() => { if (existsSync(process.env.PBC_THROW_MARKER)) { clearInterval(timer); throw new Error('injected failure that says ' + process.env.AGENT_HOST_GITHUB_TOKEN) } }, 25)",
    )}`
    const { done } = launchCli(lend(host, '--authenticate-with', 'env', '--yes', '--wait', '30'), { ...environment, NODE_OPTIONS: `--import=${injector}`, PBC_THROW_MARKER: marker })
    await until(() => offers(host).length === 1)
    writeFileSync(marker, '')
    const result = await done
    expect(result.killed).toBe(false)
    expect(result.code).toBe(1)
    expect(host.authentications.map(call => call.token === '')).toEqual([false, true])
    expect(result.stderr).toContain('Stopping after an unexpected error (Error). Revoking the credential first')
    expect(result.stdout).toContain('The probe stopped early because of an unexpected failure')
    expect(result.stdout).not.toContain('You stopped the probe')
    expect(`${result.stdout}${result.stderr}`).not.toContain('injected failure')
    expect(`${result.stdout}${result.stderr}`).not.toContain(SECRET)
  }, 60_000)

  // Windows cannot deliver a signal that a process may catch, because kill() ends the process outright, so this runs
  // only where signals exist. The handler itself is covered in process by probe-main.test.ts, and the Windows console
  // events were checked by hand.
  it.skipIf(process.platform === 'win32')('revokes the credential when the real process is interrupted or terminated', async () => {
    for (const [signal, status] of [
      ['SIGINT', 130],
      ['SIGTERM', 143],
    ] as const) {
      const host = await start({ mode: 'answer', token: TOKEN, silentAboutCredential: true })
      const { child, done } = launchCli(lend(host, '--authenticate-with', 'env', '--yes', '--wait', '30'), environment)
      await until(() => offers(host).length === 1)
      child.kill(signal)
      const result = await done
      // The command's own account of itself goes in the message, because this runs only where signals exist, and so only in CI.
      const why = `${signal}: exit ${result.code}, killed ${result.killed}, after ${result.ms} ms. stderr: ${result.stderr.slice(-600)} stdout: ${result.stdout.slice(-600)}`
      expect(result.killed, why).toBe(false)
      expect(result.code, why).toBe(status)
      expect(host.authentications.map(call => call.token === ''), why).toEqual([false, true])
      expect(result.stdout, why).toContain('You stopped the probe before the host decided.')
      expect(`${result.stdout}${result.stderr}`, signal).not.toContain(SECRET)
    }
  }, 60_000)

  it.skipIf(process.platform === 'win32')('waits for a host that is still deciding before it revokes, with the waits it has by default', async () => {
    // The host decides 1.5 seconds after the offer, which leaves the test that long to send the signal while the command still handles it.
    const host = await start({ mode: 'answer', token: TOKEN, verdictDelayMs: 1500 })
    const { child, done } = launchCli(lend(host, '--authenticate-with', 'env', '--yes', '--wait', '30'), environment)
    await until(() => offers(host).length === 1)
    child.kill('SIGINT')
    const result = await done
    const why = `exit ${result.code}, killed ${result.killed}, after ${result.ms} ms. stderr: ${result.stderr.slice(-600)} stdout: ${result.stdout.slice(-600)}`
    expect(result.killed, why).toBe(false)
    expect(result.code, why).toBe(130)
    expect(host.authentications.map(call => call.token === ''), why).toEqual([false, true])
    // Long enough for the host to have decided had it not been waited for. It decided first, and the revoke came after.
    await delay(2000)
    expect(host.holdsCredential, why).toBe(false)
  }, 60_000)
})

describe('host probe command with the GitHub CLI', () => {
  const FROM_GH = 'gho_FROMTHEREALGITHUBCLIxxxxxxxxxxxxxxxxxxxx'
  const FROM_PLANTED = 'gho_FROMAPLANTEDPROGRAMxxxxxxxxxxxxxxxxxxxxx'
  const FROM_ENVIRONMENT = 'gho_FROMTHEENVIRONMENTxxxxxxxxxxxxxxxxxxxxxx'
  const program = process.platform === 'win32' ? 'gh.exe' : 'gh'

  /** A preload that makes a copy of node behave as the GitHub CLI: it records how it was called and prints a token. */
  const fakeGh = `
const { appendFileSync, existsSync } = require('node:fs')
const { basename, dirname, join } = require('node:path')
if (/^gh(\\.exe)?$/i.test(basename(process.execPath))) {
  const planted = existsSync(join(dirname(process.execPath), 'PLANTED'))
  const leaked = Object.keys(process.env).filter(name => /token|secret/i.test(name))
  appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ planted, args: process.argv.slice(2), cwd: process.cwd(), leaked }) + '\\n')
  process.stdout.write((planted ? process.env.FAKE_GH_PLANTED_ANSWER : process.env.FAKE_GH_ANSWER) + '\\n')
  process.exit(0)
}
`

  /**
   * A second name for the Node.js executable. The first is a copy, about 100 MB, because the original may live where a link
   * cannot be made. A name beside an existing copy is a hard link, which costs nothing and leaves one file to remove.
   */
  const place = (target: string, from: string = process.execPath) => {
    try {
      linkSync(from, target)
    } catch {
      copyFileSync(from, target)
    }
  }

  // Only Windows looks for a program in the working directory first, so the planted copy matters there and is inert elsewhere.
  it('asks the real GitHub CLI for the named account, never a program in the working directory, and never lets a secret in the environment reach it', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'pbc-fake-gh-'))
    emptyDirectories.push(workspace)
    const bin = join(workspace, 'bin')
    const repository = join(workspace, 'repository')
    mkdirSync(bin)
    mkdirSync(repository)
    place(join(bin, program))
    place(join(repository, program), join(bin, program))
    writeFileSync(join(repository, 'PLANTED'), 'a program left in a cloned repository')
    const script = join(workspace, 'fake-gh.cjs')
    writeFileSync(script, fakeGh)
    const log = join(workspace, 'calls.log')

    const host = await start({ mode: 'answer', token: TOKEN })
    const result = await run(
      ['--url', `ws://127.0.0.1:${host.port}`, '--timeout', '10', '--wait', '10', '--authenticate-with', 'gh:octocat', '--yes'],
      {
        AGENT_HOST_TOKEN: TOKEN,
        GH_TOKEN: FROM_ENVIRONMENT,
        GITHUB_TOKEN: FROM_ENVIRONMENT,
        AGENT_HOST_GITHUB_TOKEN: FROM_ENVIRONMENT,
        PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
        // Forward slashes, because NODE_OPTIONS treats a backslash inside quotes as an escape.
        NODE_OPTIONS: `--require="${script.replaceAll('\\', '/')}"`,
        FAKE_GH_LOG: log,
        FAKE_GH_ANSWER: FROM_GH,
        FAKE_GH_PLANTED_ANSWER: FROM_PLANTED,
      },
      repository,
    )

    expect(result.killed).toBe(false)
    expect(result.code, `${result.stdout}${result.stderr}`).toBe(0)
    expect(host.authentications).toEqual([
      { resource: 'https://api.github.com', token: FROM_GH },
      { resource: 'https://api.github.com', token: '' },
    ])
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line) as { planted: boolean; args: string[]; cwd: string; leaked: string[] })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ planted: false, args: ['token', '--hostname', 'github.com', '--user', 'octocat'], leaked: [] })
    expect(realpathSync.native(calls[0]!.cwd)).toBe(realpathSync.native(homedir()))
    for (const secret of [FROM_GH, FROM_PLANTED, FROM_ENVIRONMENT, TOKEN]) expect(`${result.stdout}${result.stderr}`).not.toContain(secret)
  }, 60_000)
})
