import { execFile } from 'node:child_process'
import { sameIdentity, type CreateOutcome, type EnvironmentProvisioner, type ProviderIdentity, type ProvisionerReadiness } from './provisioner.js'
import { excerptProviderOutput, type ProvisioningRequest } from './schemas.js'

export interface CommandResult {
  /** The exit code, or nothing when the process was stopped by a signal. */
  readonly exitCode: number | null
  readonly stdout: string
  readonly stderr: string
  readonly timedOut: boolean
  /** Set when the program could not be started at all, such as `ENOENT` when it is not installed. */
  readonly spawnError?: string
}

export type CommandRunner = (command: string, args: readonly string[], options: { timeoutMs: number; signal?: AbortSignal }) => Promise<CommandResult>

const MAX_OUTPUT_BYTES = 256 * 1024

/** Runs a program with its arguments as an array, so that no argument is ever read by a shell. */
export const nodeRunner: CommandRunner = (command, args, { timeoutMs, signal }) => new Promise(resolve => {
  execFile(command, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: MAX_OUTPUT_BYTES, encoding: 'utf8', shell: false, ...(signal ? { signal } : {}) }, (error, stdout, stderr) => {
    if (!error) { resolve({ exitCode: 0, stdout, stderr, timedOut: false }); return }
    const failure = error as NodeJS.ErrnoException & { killed?: boolean; code?: string | number }
    if (typeof failure.code === 'string' && failure.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      resolve({ exitCode: null, stdout, stderr, timedOut: failure.name === 'AbortError', ...(failure.name === 'AbortError' ? {} : { spawnError: failure.code }) })
      return
    }
    resolve({ exitCode: typeof failure.code === 'number' ? failure.code : null, stdout, stderr, timedOut: failure.killed === true })
  })
})

export const PAC_INSTALL_HINT = 'The Power Platform CLI (pac) is not installed, or it is not on the PATH. Install it with "dotnet tool install --global Microsoft.PowerApps.CLI.Tool", then restart the API.'
export const PAC_SIGN_IN_HINT = 'The Power Platform CLI is not signed in. Run "pac auth create" and sign in with the account that you use in Copilot Studio.'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACCOUNT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface AuthWho {
  /** The kind of sign-in, such as `User`. */
  readonly type?: string
  /** Who the CLI acts as, when it says the account, the tenant and, if it says it, the directory identifier in a form that can be compared. */
  readonly identity?: ProviderIdentity
}

/**
 * Reads `pac auth who`, which prints one `Name: value` line for each fact about the active sign-in. A fact is read from the line that
 * starts with exactly its name, so a name that a person gave to a profile, or an environment's name, cannot stand in for the account.
 */
export function parseAuthWho(output: string): AuthWho {
  const field = (name: string) => new RegExp(`^[ \\t]*${name}:[ \\t]*(\\S.*?)[ \\t]*$`, 'mi').exec(output)?.[1]
  const type = field('Type')
  const account = field('User')
  const tenantId = field('Tenant Id')
  const objectId = field('Entra ID Object Id')
  const identity = account && ACCOUNT.test(account) && tenantId && GUID.test(tenantId)
    ? { account: account.toLowerCase(), tenantId: tenantId.toLowerCase(), ...(objectId && GUID.test(objectId) ? { objectId: objectId.toLowerCase() } : {}) }
    : undefined
  return { ...(type ? { type } : {}), ...(identity ? { identity } : {}) }
}

export function parseVersion(output: string): string | undefined {
  return /Version:\s*(\d[0-9A-Za-z.+-]*)/.exec(output)?.[1]
}

/** The arguments of `pac admin create` for a request. Each value is one element, and the request has been checked against its schema. */
export function buildCreateArguments(request: ProvisioningRequest): string[] {
  return [
    'admin', 'create', '--name', request.name, '--type', request.type, '--region', request.region, '--currency', request.currency, '--language', request.language,
    ...(request.domain ? ['--domain', request.domain] : []),
    '--async', '--json',
  ]
}

export interface PacProvisionerOptions {
  readonly run?: CommandRunner
  readonly command?: string
  readonly readTimeoutMs?: number
  readonly createTimeoutMs?: number
}

/** How long each run of `pac` is given at most. The deadlines of the routes that wait for it are worked out from these. */
export const PAC_WAIT_MS = { read: 15_000, create: 180_000 } as const

/**
 * Creates an environment with the Power Platform CLI, acting as the account that the person signed it in with (`pac auth create`). The
 * Composer never sees or stores that sign-in. The request is sent with `--async`, so the command returns when the request is accepted,
 * and the Composer finds the environment in the list of the signed-in Copilot Studio account.
 *
 * `pac admin create` acts as whichever profile is active, and it cannot be told to use another one, so the identity is read with
 * `pac auth who` just before the request is sent and again after it. Nothing is sent as another identity when that is seen before, and
 * a change that is still in place after the request is reported as an outcome that is not known. A profile that is switched away and
 * back between the two reads cannot be seen, and nothing here can prevent it: the checks guard against running as the wrong profile by
 * mistake, and not against another process of the same user, which can use `pac` as that user can.
 */
export class PacProvisioner implements EnvironmentProvisioner {
  readonly id = 'pac'
  private readonly run: CommandRunner
  private readonly command: string
  private readonly readTimeoutMs: number
  private readonly createTimeoutMs: number

  constructor(options: PacProvisionerOptions = {}) {
    this.run = options.run ?? nodeRunner
    this.command = options.command ?? 'pac'
    this.readTimeoutMs = options.readTimeoutMs ?? PAC_WAIT_MS.read
    this.createTimeoutMs = options.createTimeoutMs ?? PAC_WAIT_MS.create
  }

  private who(signal?: AbortSignal): Promise<CommandResult> {
    return this.run(this.command, ['auth', 'who'], { timeoutMs: this.readTimeoutMs, ...(signal ? { signal } : {}) })
  }

  async readiness(signal?: AbortSignal): Promise<ProvisionerReadiness> {
    const result = await this.who(signal)
    if (result.spawnError) return { provider: this.id, installed: false, problems: [PAC_INSTALL_HINT] }
    const text = `${result.stdout}\n${result.stderr}`
    const version = parseVersion(text)
    const base = { provider: this.id, installed: true, ...(version ? { version } : {}) }
    if (result.timedOut) return { ...base, problems: ['The Power Platform CLI did not answer in time. Try again.'] }
    if (result.exitCode !== 0) {
      return { ...base, problems: [/profile/i.test(text) ? PAC_SIGN_IN_HINT : `The Power Platform CLI could not say who it is signed in as: ${excerptProviderOutput(text, 300)}`] }
    }
    const who = parseAuthWho(result.stdout)
    if (who.type !== undefined && !/^user$/i.test(who.type)) {
      return { ...base, problems: [`The Power Platform CLI is signed in as a ${who.type}, not as a person. Run "pac auth create" and sign in with the account that you use in Copilot Studio.`] }
    }
    if (!who.identity) {
      return { ...base, problems: ['The Power Platform CLI is signed in, but the account and tenant of that sign-in could not be read, so the Composer cannot tell whether it is yours. Run "pac auth who" to see them.'] }
    }
    return { ...base, identity: who.identity, problems: [] }
  }

  async create(request: ProvisioningRequest, expected: ProviderIdentity, signal?: AbortSignal): Promise<CreateOutcome> {
    const before = await this.who(signal)
    if (before.spawnError) return { kind: 'refused', output: `The Power Platform CLI could not be started (${before.spawnError}). ${PAC_INSTALL_HINT}` }
    const beforeIdentity = parseAuthWho(before.stdout).identity
    if (before.exitCode !== 0 || !beforeIdentity || !sameIdentity(beforeIdentity, expected)) {
      return { kind: 'refused', output: 'The Power Platform CLI does not act as the account and tenant that the plan was reviewed for, or who it acts as could not be read. Nothing was sent. Review a new plan.' }
    }
    const result = await this.run(this.command, buildCreateArguments(request), { timeoutMs: this.createTimeoutMs, ...(signal ? { signal } : {}) })
    const output = `${result.stdout}\n${result.stderr}`
    if (result.spawnError) return { kind: 'refused', output: `The Power Platform CLI could not be started (${result.spawnError}). ${PAC_INSTALL_HINT}` }
    // A command that was stopped, or that ran out of time, may have sent its request, so nothing is assumed about it.
    if (result.timedOut || result.exitCode === null) return { kind: 'uncertain', output }
    const after = await this.who(signal)
    const afterIdentity = after.exitCode === 0 ? parseAuthWho(after.stdout).identity : undefined
    if (!afterIdentity || !sameIdentity(afterIdentity, expected)) {
      return { kind: 'uncertain', output: `${output}\nThe Power Platform CLI acted as another account or tenant after the request was sent, or who it acts as could not be read, so the Composer cannot tell who the request ran as.` }
    }
    // `pac` exits with an error both when it could not send the request and when it could not read the answer to one that it sent, and its
    // output is not a structured answer that tells them apart, so a failure after the command started is not taken for a refusal.
    return { kind: result.exitCode === 0 ? 'accepted' : 'uncertain', output }
  }
}
