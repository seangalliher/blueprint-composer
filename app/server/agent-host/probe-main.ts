import type { Readable, Writable } from 'node:stream'
import { DetailedApiError } from '../errors.js'
import { DEFAULT_CLOSE_WAIT_MS, DEFAULT_REVOKE_WAIT_MS, DEFAULT_SETTLE_WAIT_MS, explicitTarget } from './connection.js'
import { parseCredentialSource, readCredential } from './credential.js'
import { parseExplicitEndpoint } from './endpoint.js'
import { formatHostProbeReport, formatLoanConsent, type LoanProgress, probeExitCode, runHostProbe } from './probe.js'
import { confirm } from './prompt.js'
import { registryDirectories } from './registry.js'
import { type FatalEvent, type SignalSource, type StopSignal, stopExitCode, UnexpectedFailure, watchFatal, watchStop } from './stop.js'

export const usage = `Copilot agent host probe.

Usage: npm run host:probe -- [--user-data-dir <dir>] [--pid <n>] [--url ws://127.0.0.1:<port>] [--no-connect] [--json] [--timeout <seconds>]
                             [--authenticate-with <env|gh:account>] [--yes] [--wait <seconds>]

Finds a persistent agent host, one that keeps running after VS Code and the Agents app close, and reads what it offers.
Start one with:  code agent host

  --user-data-dir  The directory you gave "code agent host --user-data-dir". Default: the standard VS Code locations.
                   The AGENT_HOST_USER_DATA_DIR environment variable does the same.
  --pid            Use the host with this process id when several are running.
  --url            A loopback host that publishes no registry entry. Put its token in AGENT_HOST_TOKEN, never in the URL.
  --no-connect     List hosts without contacting any of them.
  --json           Print the report as JSON.
  --timeout        Seconds allowed for connecting and the handshake. Default 30. A host whose server was idle can need from 3 to over 15,
                   and a host that has just started took 48 on a busy machine, so pass 90 straight after starting one.

  --authenticate-with  Lend a GitHub credential to the host just long enough to read the models it offers, then revoke it.
                   You always name the source; there is no default and no search:
                     env         the AGENT_HOST_GITHUB_TOKEN environment variable
                     gh:<account>  the GitHub CLI login for that exact account
                   The probe tells you what it is about to do and asks first. Nothing is read or sent before you agree.
  --yes            Agree without being asked. Required when there is no terminal to ask in. The same details are still printed.
  --wait           Seconds the host is given to take the credential and list models, from 5 to 300. Default 20. Revoking
                   takes up to 5 more. Press Ctrl+C while the credential is lent and it is revoked before the probe exits.

Without --authenticate-with the probe never signs in. With or without it, the probe never creates a session or starts a model
turn, and it never prints or saves a token. A host that belongs to a VS Code window stops with that window, so it is listed
but not used. If Node.js proxy settings (NODE_USE_ENV_PROXY with HTTP_PROXY) would send the connection to a proxy, the probe
refuses; add the host's exact address, such as 127.0.0.1, to NO_PROXY.
Exit code: 0 host found, 2 no usable host, 1 a host could not be reached, the options were wrong, or a requested credential
did not work or was not confirmed revoked, and 128 plus the signal number when you stop it with Ctrl+C or a signal.`

/** The shortest `--wait` accepted, in seconds. */
const MIN_WAIT_SECONDS = 5

/** How often the idle timer that holds the process open wakes up. Only its existence matters. */
const KEEP_ALIVE_MS = 60_000

/** Everything the command touches outside itself, so a test can run it in process with its own streams and signals. */
export interface CliIo {
  env: NodeJS.ProcessEnv
  stdin: Readable
  stdout: Writable
  stderr: Writable
  /** True when a person can answer a question: both the input and the stream the question is written to are terminals. */
  interactive: boolean
  /** Where requests to stop arrive. The process is one. */
  signals: SignalSource
  /** Ends the process at once. It is used only when winding down after a request to stop takes far too long. */
  hardExit?: (code: number) => void
  /** Shortens waits that a test cannot afford. */
  limits?: { revokeWaitMs?: number; settleMs?: number; hardExitMs?: number }
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

function positiveInteger(text: string | undefined, name: string, max: number, min = 1): number | undefined {
  if (text === undefined) return undefined
  const value = Number(text)
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be a whole number from ${min} to ${max}.`)
  return value
}

/** Resolves once the text has been handed to the operating system, so a following exit cannot cut it off. */
function write(stream: Writable, text: string): Promise<void> {
  return new Promise(resolve => stream.write(text, () => resolve()))
}

/**
 * A stream whose reader has gone, such as a pipe that was closed or a terminal that hung up, reports an error, and with
 * nothing listening Node.js ends the process on the spot. That must not happen while a credential is lent, so the command
 * outlives its own output. A write that fails still finishes, because its callback runs.
 */
function ignoreStreamErrors(streams: readonly Writable[]): () => void {
  const ignore = () => undefined
  for (const stream of streams) stream.on('error', ignore)
  return () => {
    for (const stream of streams) stream.off('error', ignore)
  }
}

/** Names what failed without repeating what it said, which could carry text a host sent. */
function describeFailure(error: unknown): string {
  try {
    const name = error instanceof Error && /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : 'Error'
    const code = isRecord(error) && typeof error.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code) ? ` ${error.code}` : ''
    return `${name}${code}`
  } catch {
    // A failure whose properties throw when they are read is still only a failure.
    return 'Error'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function describeProgress(event: LoanProgress): string {
  return `Offering the credential and waiting up to ${Math.round(event.waitMs / 1000)} s for the host to list its models. Press Ctrl+C to stop: the credential is revoked first.\n`
}

/**
 * Runs the probe command and returns its exit code. It never ends the process itself, except through `io.hardExit` when
 * winding down after a request to stop takes far too long.
 */
export async function runProbeCli(args: string[], io: CliIo): Promise<number> {
  const unlisten = ignoreStreamErrors([io.stdout, io.stderr])
  // Some waits use timers that deliberately do not hold the process open, and a host that went away leaves no connection to.
  // With nothing else pending, Node.js would end the process silently with status 13 before the credential is checked.
  const keepAlive = setInterval(() => undefined, KEEP_ALIVE_MS)
  try {
    return await run(args, io)
  } finally {
    clearInterval(keepAlive)
    unlisten()
  }
}

async function run(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    await write(io.stdout, `${usage}\n`)
    return 0
  }
  let stopped: StopSignal | undefined
  let crashed = false
  let watchdog: NodeJS.Timeout | undefined
  try {
    const pid = positiveInteger(option(args, '--pid'), '--pid', 2 ** 31 - 1)
    const seconds = positiveInteger(option(args, '--timeout'), '--timeout', 300)
    // A host answers an offer at once and decides a moment later, which took up to four seconds. A shorter wait could give up
    // while the host is still deciding, and a host that decides after the revoke can be left holding the credential.
    const waitSeconds = positiveInteger(option(args, '--wait'), '--wait', 300, MIN_WAIT_SECONDS)
    const url = option(args, '--url')
    const userDataDir = option(args, '--user-data-dir')
    const source = args.includes('--authenticate-with') ? parseCredentialSource(option(args, '--authenticate-with') ?? '') : undefined
    const agreed = args.includes('--yes')
    if (source && args.includes('--no-connect')) throw new Error('--authenticate-with needs a connection, so it cannot be combined with --no-connect.')
    if (source && !agreed && !io.interactive) {
      throw new DetailedApiError('AGENT_HOST_CONSENT_REQUIRED', 'There is no terminal to ask in. Run again with --yes to agree to what the probe describes.')
    }
    const revokeWaitMs = io.limits?.revokeWaitMs ?? DEFAULT_REVOKE_WAIT_MS
    const settleMs = io.limits?.settleMs ?? DEFAULT_SETTLE_WAIT_MS
    // What the person is told when winding down starts. A host that has not decided yet is waited for, which is not instant.
    const settleSeconds = Math.max(1, Math.round(settleMs / 1000))
    const patience = `Revoking the credential first. A host that has not decided about it yet is given up to ${settleSeconds} second${settleSeconds === 1 ? '' : 's'} to, so this can take a moment.`
    const report = await runHostProbe({
      registry: userDataDir ? { directories: registryDirectories({ ...io.env, AGENT_HOST_USER_DATA_DIR: userDataDir }) } : undefined,
      target: url ? explicitTarget(parseExplicitEndpoint(url), io.env.AGENT_HOST_TOKEN) : undefined,
      pid,
      connect: !args.includes('--no-connect'),
      connection: seconds ? { timeoutMs: seconds * 1000 } : undefined,
      lend: source
        ? {
            source,
            waitMs: waitSeconds ? waitSeconds * 1000 : undefined,
            revokeWaitMs,
            settleMs,
            consent: async consent => {
              await write(io.stderr, `${formatLoanConsent(consent).join('\n')}\n`)
              return agreed || confirm('Continue? [y/N] ', { input: io.stdin, output: io.stderr })
            },
            read: chosen => readCredential(chosen, { env: io.env }),
            progress: event => void write(io.stderr, describeProgress(event)),
            // Requests to stop are held only while a credential may be on the host. Everywhere else the process ends as
            // usual, because nothing needs undoing and a handler that waited for work to finish would only get in the way.
            // Code that fails with nothing to catch it would end the process without the revoke, so it is held the same way.
            guard: async work => {
              const windDown = () => {
                // Letting the host finish deciding, the revoke and the close are each bounded, and this is their sum with room to spare.
                const hardExitMs = io.limits?.hardExitMs ?? settleMs + revokeWaitMs + DEFAULT_CLOSE_WAIT_MS + 3_000
                // The status is chosen when the deadline passes, so a signal that follows a failure still decides it, as it does when winding down succeeds.
                watchdog ??= setTimeout(() => io.hardExit?.(watch.stoppedBy ? stopExitCode(watch.stoppedBy) : 1), hardExitMs)
                watchdog.unref()
              }
              const watch = watchStop(io.signals, () => {
                windDown()
                void write(io.stderr, `Stopping. ${patience}\n`)
              })
              const unwatchFatal = watchFatal(io.signals, (event: FatalEvent, error: unknown) => {
                const first = !crashed
                crashed = true
                // Ending the work comes first, then the deadline, and only then a notice, which must not be able to get in their way.
                watch.stop(new UnexpectedFailure())
                if (!first) return
                windDown()
                void write(io.stderr, `Stopping after an unexpected ${event === 'uncaughtException' ? 'error' : 'rejection'} (${describeFailure(error)}). ${patience}\n`)
              })
              try {
                return await work(watch.signal)
              } finally {
                unwatchFatal()
                watch.release()
                stopped ??= watch.stoppedBy
              }
            },
          }
        : undefined,
    })
    await write(io.stdout, `${args.includes('--json') ? JSON.stringify(report, null, 2) : formatHostProbeReport(report).join('\n')}\n`)
    return stopped ? stopExitCode(stopped) : crashed ? 1 : probeExitCode(report)
  } catch (error) {
    const detail = error instanceof DetailedApiError ? `${error.code}: ${error.detail}` : error instanceof Error ? error.message : 'unknown error'
    await write(io.stderr, `Probe failed. ${detail}\n`)
    return stopped ? stopExitCode(stopped) : 1
  } finally {
    clearTimeout(watchdog)
  }
}
