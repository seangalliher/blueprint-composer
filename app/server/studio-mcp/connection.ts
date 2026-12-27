import { createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { DEFAULT_ENVIRONMENT_TYPES } from '../config.js'
import { ApiError, DetailedApiError } from '../errors.js'
import { BRIDGE_WAIT_MS, LOCK_WAIT_MAX_MS } from './budgets.js'
import { shapeOf } from './contract.js'
import { BRIDGE_TOOLS, type ToolDescriptor } from './policy.js'
import type { CallOptions, StudioMcpSession } from './session.js'

const SIGN_IN_TIMEOUT_MS = 5 * 60_000

const bridgeToolNames: ReadonlySet<string> = new Set(Object.values(BRIDGE_TOOLS))

export interface EnvironmentSummary {
  id: string
  name: string
  type?: string
  location?: string
  isDefault?: boolean
  canAuthor?: boolean
  typeConflict?: true
}

export interface ConnectionStatus {
  transport: 'mcp'
  bridgeVersion: string
  /** The service deployment the bridge is fixed to. The public package reports `prod`. */
  ring: string
  credentialsPersisted?: boolean
  signedIn: boolean
  /** True while the person is completing the Microsoft sign-in prompt. */
  signingIn: boolean
  account?: string
  /** See `signInKey`: it changes when the account or its tenant does, and the tenant is not in it. Absent when nobody is signed in. */
  signInKey?: string
  environment?: EnvironmentSummary
  environmentAllowed?: boolean
  /** The lower-case environment types where authoring is allowed, or `any` when the check is off. */
  allowedEnvironmentTypes: string[]
  onlineToolCount: number
  ready: boolean
  /** The most recent background sign-in failure, cleared when a new attempt starts. */
  lastError?: { code: string; at: string }
  checkedAt: string
}

export interface StudioConnectionOptions {
  openSession: () => Promise<StudioMcpSession>
  /** Lower-case environment types where authoring is allowed. `any` disables the check. */
  allowedEnvironmentTypes?: readonly string[]
  /** How long a read of the environments, a selection or a sign-out waits for the connection before it is refused as busy. */
  lockWaitMaxMs?: number
  now?: () => Date
}

const bridgeStatusSchema = z.object({
  bridgeVersion: z.string(),
  ring: z.string(),
  signedIn: z.boolean(),
  account: z.unknown().optional(),
  environment: z.unknown().optional(),
}).passthrough()

const guidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const guid = new RegExp(`^${guidPattern}$`, 'i')
const guidInPath = new RegExp(`/environments/(${guidPattern})(?:$|[/?#])`, 'i')

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function pick(source: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

/** Power Platform reports the environment GUID as `name` and a resource path as `id`. Prefer the GUID. */
function environmentId(entry: Record<string, unknown>): string | undefined {
  const candidates = [pick(entry, ['environmentId', 'environmentName']), (() => { const name = pick(entry, ['name']); return name && guid.test(name) ? name : undefined })(), pick(entry, ['id'])]
  for (const candidate of candidates) if (candidate) return guidInPath.exec(candidate)?.[1] ?? candidate
  return undefined
}

function environmentType(entry: Record<string, unknown>): string | undefined {
  for (const key of ['environmentSku', 'environmentType', 'sku', 'type']) {
    const value = entry[key]
    // A resource type such as Microsoft.BusinessAppPlatform/scopes/environments is not an environment type.
    if (typeof value === 'string' && value.trim() && !/[/.]/.test(value)) return value.trim()
  }
  return undefined
}

/** Maps an environment entry of unverified shape. A display name stands in for a missing identifier. */
export function summarizeEnvironment(value: unknown): EnvironmentSummary | undefined {
  if (typeof value === 'string' && value.trim()) return { id: value.trim(), name: value.trim() }
  const entry = record(value)
  if (!entry) return undefined
  const properties = record(entry.properties)
  const merged = { ...properties, ...entry }
  const displayName = pick(merged, ['displayName', 'friendlyName', 'name'])
  const id = environmentId(merged) ?? displayName
  if (!id) return undefined
  const type = environmentType(merged)
  const location = pick(merged, ['location', 'region', 'geo'])
  return {
    id,
    name: displayName ?? id,
    ...(properties?.isDefault===true || type?.toLowerCase()==='default' ? {isDefault:true}
      : typeof merged.isDefault==='boolean' ? {isDefault:merged.isDefault} : {}),
    ...(properties?.canAuthor===false ? {canAuthor:false}
      : typeof merged.canAuthor==='boolean' ? {canAuthor:merged.canAuthor} : {}),
    ...(type ? { type } : {}),
    ...(location ? { location } : {}),
  }
}

function sameEnvironment(left: EnvironmentSummary, right: EnvironmentSummary): boolean {
  // Only an identical identifier may lend its listed type to a status report. A name match never can.
  return left.id.toLowerCase() === right.id.toLowerCase()
}

/** Completes what the bridge reported with what the list said. Restrictions win over conflicting or incomplete metadata; a name equal to the id is a placeholder. */
function mergeEnvironment(reported: EnvironmentSummary, remembered: EnvironmentSummary): EnvironmentSummary {
  const type = reported.type ?? remembered.type
  const conflict = reported.typeConflict || remembered.typeConflict ||
    (reported.type && remembered.type && reported.type.toLowerCase() !== remembered.type.toLowerCase())
  const location = reported.location ?? remembered.location
  return {
    id: reported.id,
    ...(conflict ? { typeConflict: true as const } : {}),
    ...(remembered.isDefault ? {isDefault:true} : reported.isDefault!==undefined ? {isDefault:reported.isDefault} : {}),
    ...(remembered.canAuthor===false ? {canAuthor:false} : reported.canAuthor!==undefined ? {canAuthor:reported.canAuthor} : {}),
    name: reported.name !== reported.id ? reported.name : remembered.name,
    ...(type ? { type } : {}),
    ...(location ? { location } : {}),
  }
}

/** A short, single-line excerpt of a tool's error text for developer-only details. It never reaches an HTTP response. */
function excerpt(text: string): string {
  let line = ''
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    line += code < 0x20 || code === 0x7f ? ' ' : character
  }
  return line.replace(/ {2,}/g, ' ').trim().slice(0, 300)
}

function arrayCandidates(json: unknown, depth = 2): unknown[][] {
  if (Array.isArray(json)) return [json]
  const entry = record(json)
  return !entry || depth <= 0 ? [] : Object.values(entry).flatMap(value => arrayCandidates(value, depth - 1))
}

/** Reads environments from a response of unverified shape. When entries exist but none can be read, the error carries the structure only. */
export function environmentList(json: unknown, textLength: number): EnvironmentSummary[] {
  const candidates = arrayCandidates(json)
  for (const candidate of candidates) {
    const parsed = candidate.flatMap(item => summarizeEnvironment(item) ?? [])
    // Never use a name or the first row to break a tie between conflicting IDs.
    if (new Set(parsed.map(row=>row.id.toLowerCase())).size !== parsed.length)
      throw new DetailedApiError('STUDIO_CALL_FAILED', 'Studio returned duplicate environment IDs. Refresh the environment list before selecting a target.')
    if (parsed.length) return parsed
  }
  const single = candidates.length === 0 ? summarizeEnvironment(json) : undefined
  if (single) return [single]
  if (json === undefined && textLength > 0) throw new DetailedApiError('STUDIO_CALL_FAILED', `The environment list was not JSON (${textLength} characters).`)
  if (candidates.some(candidate => candidate.length > 0) || (json !== undefined && candidates.length === 0)) {
    throw new DetailedApiError('STUDIO_CALL_FAILED', `The environment list has an unrecognized shape: ${JSON.stringify(shapeOf(json))}`)
  }
  return []
}

function accountLabel(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  const entry = record(value)
  // Bridge 1.0.2 reports { username, tenantId }. The tenant identifier is never put in a status.
  return entry ? pick(entry, ['username', 'userPrincipalName', 'upn', 'email', 'mail', 'displayName', 'name']) : undefined
}

function accountTenant(value: unknown): string | undefined {
  const tenant = record(value)?.tenantId
  return typeof tenant === 'string' && tenant.trim() ? tenant.trim() : undefined
}

/** Who the bridge says is signed in. The tenant stays on the server for checks and is never part of ConnectionStatus. */
export interface SignedInIdentity {
  account?: string
  tenantId?: string
}

const SIGN_IN_KEY_SECRET = randomBytes(32)

/**
 * A value that is the same for one sign-in, an account in a tenant, for as long as the API runs, and that differs for another sign-in. A page
 * that keeps it can tell that the sign-in is no longer the one that it read something about, as when the same account name is signed in to
 * another tenant, which the account of the status alone does not show. It is a keyed hash, so it says nothing of the account or the tenant,
 * which stay on the server, and nobody has a sign-in key without an account.
 */
export function signInKey(identity: SignedInIdentity): string | undefined {
  const account = identity.account?.trim().toLowerCase()
  if (!account) return undefined
  const tenant = identity.tenantId?.trim().toLowerCase() ?? ''
  return createHmac('sha256', SIGN_IN_KEY_SECRET).update(JSON.stringify([account, tenant])).digest('hex').slice(0, 32)
}

export interface EnvironmentListing {
  environments: EnvironmentSummary[]
  /** False when the service says that the list is not everything the account can reach: it was too large to list, or some entries could not be read. */
  complete: boolean
  /** Who was signed in when the list was read. */
  identity: SignedInIdentity
}

export class StudioConnection {
  private current: StudioMcpSession | undefined
  private opening: Promise<StudioMcpSession> | undefined
  private signInRun: Promise<void> | undefined
  private signInAbort: AbortController | undefined
  private prompting = false
  private closing = false
  private lastError: { code: string; at: string } | undefined
  private lastStatus: ConnectionStatus | undefined
  /** Guidance the connected service sent with its status. Long, so it is never part of ConnectionStatus. */
  private lastServiceInstructions: string | undefined
  /** An unresolved uncertain write survives the loss of the session that made it. */
  private carriedUncertain: { tool: string; at: string } | undefined
  /** The environment as listed when this connection selected it. The bridge's own status may omit its type. */
  private selected: { environment:EnvironmentSummary; key:string | undefined } | undefined
  private readonly allowed: readonly string[]
  private exclusiveTail: Promise<unknown> = Promise.resolve()

  constructor(private readonly options: StudioConnectionOptions) {
    this.allowed = (options.allowedEnvironmentTypes ?? DEFAULT_ENVIRONMENT_TYPES).map(type => type.toLowerCase())
  }

  /**
   * Serializes multi-step operations (such as validate -> create -> readback) against environment switches and
   * disconnects so the selected environment cannot change mid-operation. If `signal` aborts before the lock is
   * acquired, `work` is never invoked. With `maxWaitMs`, a request that has not had its turn by then is refused as busy and its work is
   * never run, even when its turn comes later; once the work has started the limit no longer applies and the work finishes as it would have.
   */
  runExclusive<Result>(work: () => Promise<Result>, signal?: AbortSignal, maxWaitMs?: number): Promise<Result> {
    if (signal?.aborted) {
      return Promise.reject(new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The operation was cancelled before it started.'))
    }
    let started = false
    let abandoned = false
    const run = async (): Promise<Result> => {
      if (abandoned) throw new DetailedApiError('STUDIO_CONNECTION_BUSY', 'The connection was not free in time, so the action was not run.')
      if (signal?.aborted) {
        throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The operation was cancelled while waiting for the connection lock.')
      }
      started = true
      return work()
    }
    const result = this.exclusiveTail.then(run, run)
    this.exclusiveTail = result.catch(() => undefined)
    if (maxWaitMs === undefined) return result
    let timer: ReturnType<typeof setTimeout> | undefined
    const refused = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        if (started) return
        abandoned = true
        reject(new DetailedApiError('STUDIO_CONNECTION_BUSY', `The connection was not free within ${Math.round(maxWaitMs / 1000)} seconds, so the action was not run.`))
      }, maxWaitMs)
    })
    return Promise.race([result, refused]).finally(() => clearTimeout(timer))
  }

  private get lockWaitMaxMs(): number {
    return this.options.lockWaitMaxMs ?? LOCK_WAIT_MAX_MS
  }

  private stamp(): string {
    return (this.options.now?.() ?? new Date()).toISOString()
  }

  private ensureSession(): Promise<StudioMcpSession> {
    if (this.closing) return Promise.reject(new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'The connection is closed.'))
    if (this.current?.isOpen) return Promise.resolve(this.current)
    if (this.current?.uncertainWrite) this.carriedUncertain = this.current.uncertainWrite
    this.opening ??= this.options.openSession()
      .then(session => {
        if (this.carriedUncertain) session.restoreUncertainWrite(this.carriedUncertain)
        this.current = session
        return session
      })
      .finally(() => { this.opening = undefined })
    return this.opening
  }

  private environmentAllowed(environment: EnvironmentSummary): boolean {
    if (environment.typeConflict) return false
    if (this.allowed.includes('any')) return true
    return environment.type !== undefined && this.allowed.includes(environment.type.toLowerCase())
  }

  /** Guidance the connected service supplied in its status, once an environment is selected. */
  get serviceInstructions(): string | undefined {
    return this.lastServiceInstructions
  }

  /** A `signal` ends the wait for the bridge's answer, so that a caller that has gone away does not hold the connection while it waits. */
  async status(signal?: AbortSignal): Promise<ConnectionStatus> {
    return (await this.readStatus(signal)).status
  }

  /** The status and who is signed in, from one read, so that a check of who is signed in is never made of another read than the one it is for. */
  private async readStatus(signal?: AbortSignal): Promise<{ status: ConnectionStatus; identity: SignedInIdentity }> {
    // While the person completes the sign-in prompt the bridge is busy, so answer from the last known state. Nobody is signed in then.
    if (this.prompting && this.lastStatus) return { status: { ...this.lastStatus, signingIn: true, ready: false, checkedAt: this.stamp() }, identity: {} }
    const session = await this.ensureSession()
    const outcome = await session.call(BRIDGE_TOOLS.status, {}, { timeoutMs: BRIDGE_WAIT_MS.status, ...(signal ? { signal } : {}) })
    const parsed = bridgeStatusSchema.safeParse(outcome.json)
    if (outcome.isError || !parsed.success) {
      const shape = outcome.json === undefined ? `text of ${outcome.text.length} characters` : JSON.stringify(shapeOf(outcome.json))
      throw new DetailedApiError('STUDIO_CALL_FAILED', `The bridge returned an unexpected status: ${outcome.isError ? excerpt(outcome.text) : shape}`)
    }
    if (!parsed.data.signedIn) this.selected = undefined
    const instructions = (parsed.data as { serverInstructions?: unknown }).serverInstructions
    this.lastServiceInstructions = parsed.data.signedIn && typeof instructions === 'string' ? instructions.slice(0, 200_000) : undefined
    const reported = summarizeEnvironment(parsed.data.environment)
    const onlineToolCount = this.onlineTools(session).length
    const account = accountLabel(parsed.data.account)
    const tenantId = accountTenant(parsed.data.account)
    const identity: SignedInIdentity = parsed.data.signedIn ? { ...(account ? { account } : {}), ...(tenantId ? { tenantId } : {}) } : {}
    const key = signInKey(identity)
    if (this.selected && (this.selected.key !== key || (reported && !sameEnvironment(reported,this.selected.environment))))
      this.selected = undefined
    const environment = reported && this.selected ? mergeEnvironment(reported,this.selected.environment) : reported
    if (environment && parsed.data.signedIn && (environment.canAuthor===false || environment.isDefault || environment.typeConflict))
      this.selected = {environment,key}
    const environmentAllowed = environment ? this.environmentAllowed(environment) : undefined
    const status: ConnectionStatus = {
      transport: 'mcp',
      bridgeVersion: parsed.data.bridgeVersion,
      ring: parsed.data.ring,
      signedIn: parsed.data.signedIn,
      ...(parsed.data.signedIn && typeof parsed.data.credentialsPersisted === "boolean"
        ? { credentialsPersisted: parsed.data.credentialsPersisted } : {}),
      signingIn: this.signInRun !== undefined,
      ...(account ? { account } : {}),
      ...(key ? { signInKey: key } : {}),
      ...(environment ? { environment, environmentAllowed } : {}),
      allowedEnvironmentTypes: [...this.allowed],
      onlineToolCount,
      ready: parsed.data.signedIn && environmentAllowed === true && onlineToolCount > 0,
      ...(this.lastError ? { lastError: this.lastError } : {}),
      checkedAt: this.stamp(),
    }
    this.lastStatus = status
    return { status, identity }
  }

  /** Opens the user's sign-in prompt. A signed-in session is reused; it is never replaced implicitly. */
  async connect(signal?: AbortSignal): Promise<ConnectionStatus> {
    const before = await this.status()
    if (before.signedIn) return before
    const session = await this.ensureSession()
    this.prompting = true
    try {
      const outcome = await session.call(BRIDGE_TOOLS.connect, {}, { timeoutMs: SIGN_IN_TIMEOUT_MS, signal })
      if (outcome.isError) throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', `Sign-in did not complete: ${excerpt(outcome.text)}`)
    } finally {
      this.prompting = false
    }
    return this.status()
  }

  /** Starts sign-in without waiting for the person to finish. Poll status for the result. */
  beginSignIn(): void {
    if (this.signInRun) return
    const controller = new AbortController()
    this.signInAbort = controller
    this.lastError = undefined
    this.signInRun = this.connect(controller.signal)
      .then(() => undefined, (error: unknown) => {
        this.lastError = { code: error instanceof ApiError ? error.code : 'INTERNAL_ERROR', at: this.stamp() }
      })
      .finally(() => {
        this.signInRun = undefined
        this.signInAbort = undefined
      })
  }

  cancelSignIn(): void {
    this.signInAbort?.abort()
  }

  async listEnvironments(query?: string): Promise<EnvironmentSummary[]> {
    return (await this.readEnvironments(query)).environments
  }

  /** Reads the list, and says who the bridge said was signed in when it was read. It takes no lock: a caller that holds the lock uses it, and one that does not uses `listEnvironmentsAs`. */
  private async readEnvironments(query: string | undefined, signal?: AbortSignal): Promise<EnvironmentListing> {
    const session = await this.ensureSession()
    const { status, identity } = await this.readStatus(signal)
    if (!status.signedIn) throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', 'Not signed in.')
    const outcome = await session.call(BRIDGE_TOOLS.listEnvironments, query ? { query } : {}, { timeoutMs: BRIDGE_WAIT_MS.list, ...(signal ? { signal } : {}) })
    if (outcome.isError) throw new DetailedApiError('STUDIO_CALL_FAILED', `The environment list could not be read: ${excerpt(outcome.text)}`)
    const flags = record(outcome.json)
    const unreadable = typeof flags?.unreadableEntries === 'number' ? flags.unreadableEntries : 0
    const environments = environmentList(outcome.json, outcome.text.length)
    const active = status.environment
    const listed = active && environments.find(e => sameEnvironment(e,active))
    if (active && listed) {
      const combined = mergeEnvironment(active, listed)
      if (combined.isDefault || combined.canAuthor === false || combined.typeConflict)
        this.selected = { environment: combined, key: signInKey(identity) }
    }
    return { environments, complete: flags?.tooManyEnvironments !== true && unreadable === 0, identity }
  }

  /**
   * The environments of the signed-in account that match a name, with whether the answer is all of them (the service says when a list is too
   * large to list, and when entries could not be read, and an environment that a person expects can be among what is missing) and who was
   * signed in when it was read. The read is made while holding the lock that sign-out and environment changes take, and who is signed in is
   * checked before and after it, so the identity that comes with the list is the one that it was read as, and a caller that compares it with
   * the one that it expected has compared the identity of this list and not of another read. A `signal` ends the wait for the bridge.
   */
  async listEnvironmentsAs(query: string, signal?: AbortSignal): Promise<EnvironmentListing> {
    return this.runExclusive(async () => {
      const listing = await this.readEnvironments(query, signal)
      const after = await this.readStatus(signal)
      if (!after.status.signedIn || after.identity.account !== listing.identity.account || after.identity.tenantId !== listing.identity.tenantId) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'The Copilot Studio sign-in changed while the environments were being listed, so the list is not used.')
      }
      return listing
    }, signal, this.lockWaitMaxMs)
  }

  /** Who the bridge says is signed in, with the tenant. The tenant is read for the checks that something is done in the same tenant, and it is never put in a status. */
  async identity(signal?: AbortSignal): Promise<SignedInIdentity> {
    return (await this.readStatus(signal)).identity
  }

  /** Selects one environment by exact identifier or unique name. Refuses types outside the allowlist. A `signal` ends the wait for the lock; it does not stop a selection that has started. */
  async selectEnvironment(requested: string, signal?: AbortSignal, expectedSignIn?: string): Promise<ConnectionStatus> {
    return this.runExclusive(async () => {
      const wanted = requested.trim()
      if (!wanted) throw new DetailedApiError('STUDIO_ENVIRONMENT_NOT_FOUND', 'No environment was requested.')
      const listing = await this.readEnvironments(wanted, signal)
      if (expectedSignIn && (signInKey(listing.identity) !== expectedSignIn || signInKey(await this.identity(signal)) !== expectedSignIn)) {
        throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', 'The account changed. Reconnect and choose the sandbox again.')
      }
      const candidates = listing.environments
      const byId = candidates.filter(environment => environment.id.toLowerCase() === wanted.toLowerCase())
      const byName = candidates.filter(environment => environment.name.toLowerCase() === wanted.toLowerCase())
      const matches = byId.length === 1 ? byId : byName
      if (matches.length !== 1) throw new DetailedApiError('STUDIO_ENVIRONMENT_NOT_FOUND', `${matches.length} environments matched.`)
      const [environment] = matches
      if (!environment || !this.environmentAllowed(environment)) {
        throw new DetailedApiError('STUDIO_ENVIRONMENT_REFUSED', `Environment type ${environment?.type ?? 'unknown'} is not allowed.`)
      }
      const session = await this.ensureSession()
      const outcome = await session.call(BRIDGE_TOOLS.selectEnvironment, { environment: environment.id }, { timeoutMs: BRIDGE_WAIT_MS.select })
      if (outcome.isError) throw new DetailedApiError('STUDIO_CALL_FAILED', `The environment could not be selected: ${excerpt(outcome.text)}`)
      this.selected = { environment, key:signInKey(listing.identity) }
      // The service tool list replaces the bootstrap catalog after selection.
      await session.refreshTools()
      return this.status()
    }, signal, this.lockWaitMaxMs)
  }

  /** Refreshes and returns the live online tool descriptors from the current session for fail-closed contract verification. */
  async onlineToolDescriptors(signal?: AbortSignal): Promise<ToolDescriptor[]> {
    const session = await this.ensureSession()
    await session.refreshTools(signal)
    return this.onlineTools(session)
  }

  /** Calls an online Copilot Studio MCP tool through the active session's policy and mutex. */
  async callOnlineTool(
    tool: string,
    args: Readonly<Record<string, unknown>>,
    options: CallOptions = {},
  ) {
    const session = await this.ensureSession()
    return session.call(tool, args, {
      ...options,
      checkTarget: () => {
        const target = this.selected?.environment ?? this.lastStatus?.environment
        if (target?.typeConflict)
          throw new DetailedApiError('STUDIO_ENVIRONMENT_REFUSED','The reported environment types disagree. Confirm the type and select the environment again.')
        if (target?.canAuthor===false || target?.isDefault || target?.type?.toLowerCase()==='default')
          throw new DetailedApiError('STUDIO_ENVIRONMENT_REFUSED','Choose a dedicated environment with maker access. After access changes, select the environment again.')
      },
    })
  }

  /** Discards the bridge's cached read results, so that the next read of the service is a fresh one. It fails when the bridge cannot. */
  async clearReadCache(signal?: AbortSignal): Promise<void> {
    const session = await this.ensureSession()
    await session.clearReadCache(signal)
  }

  /** Returns the current unresolved uncertain-write marker, including one carried from a prior closed session. */
  get uncertainWrite(): { tool: string; at: string } | undefined {
    return this.current?.uncertainWrite ?? this.carriedUncertain
  }

  /**
   * Acknowledges an uncertain write only when the exact `{ tool, at }` marker matches and occurred at or before
   * the person's reconciliation timestamp. Unrelated or newer uncertain writes remain latched.
   */
  acknowledgeUncertainWriteIfReconciled(expected: { tool: string; at: string }, reconciledAt: string): boolean {
    const reconciledTime = Date.parse(reconciledAt)
    if (!Number.isFinite(reconciledTime)) return false
    const active = this.current?.uncertainWrite
    const carried = this.carriedUncertain
    let cleared = false
    if (active && active.tool === expected.tool && active.at === expected.at && Date.parse(active.at) <= reconciledTime) {
      this.current!.acknowledgeUncertainWrite()
      cleared = true
    }
    if (carried && carried.tool === expected.tool && carried.at === expected.at && Date.parse(carried.at) <= reconciledTime) {
      this.carriedUncertain = undefined
      cleared = true
    }
    return cleared
  }

  /** A `signal` ends the wait for the lock, so that a sign-out that its page has given up on is not run later; it does not stop one that has started. */
  async disconnect(signal?: AbortSignal): Promise<void> {
    return this.runExclusive(async () => {
      // A pending sign-in would otherwise finish after this call and undo it.
      if (this.signInRun) {
        this.cancelSignIn()
        await this.signInRun
      }
      if (this.closing) return
      // A bridge that remembers the sign-in restores it when it starts, so a disconnect that finds no session still has to start one and
      // tell it to forget, or the next status read would start the bridge and bring the sign-in back.
      let session = this.current?.isOpen ? this.current : undefined
      if (!session) {
        try {
          session = await this.ensureSession()
        } catch (error) {
          // With no bridge installed no bridge remembers anything, so there is nothing to disconnect.
          if (error instanceof ApiError && error.code === 'STUDIO_BRIDGE_NOT_INSTALLED') return
          throw error
        }
      }
      const outcome = await session.call(BRIDGE_TOOLS.disconnect, {}, { timeoutMs: BRIDGE_WAIT_MS.disconnect })
      if (outcome.isError) throw new DetailedApiError('STUDIO_CALL_FAILED', `The bridge declined to disconnect: ${excerpt(outcome.text)}`)
      this.selected = undefined
      this.lastStatus = undefined
      this.lastServiceInstructions = undefined
      // The bridge says whether what it remembered is gone. Out of memory but still on disk, a sign-in comes back with the next start.
      const reported: unknown = outcome.json
      const notRemoved = typeof reported === 'object' && reported !== null && (reported as { persistedCredentialsCleared?: unknown }).persistedCredentialsCleared === false
      try {
        await session.refreshTools()
      } catch (error) {
        // A failure to remove the remembered sign-in outranks a refresh that failed, because it is the one that outlasts a restart.
        if (!notRemoved) throw error
      }
      if (notRemoved) throw new DetailedApiError('STUDIO_SIGNOUT_INCOMPLETE', 'The bridge signed out but reported that the sign-in it remembered was not removed.')
    }, signal, this.lockWaitMaxMs)
  }

  /** Returns the session only when signed in with an allowed environment selected. */
  async requireReady(): Promise<StudioMcpSession> {
    const status = await this.status()
    if (!status.signedIn) throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', 'Not signed in.')
    if (!status.environment) throw new DetailedApiError('STUDIO_ENVIRONMENT_REQUIRED', 'No environment selected.')
    if (!status.environmentAllowed) throw new DetailedApiError('STUDIO_ENVIRONMENT_REFUSED', 'The selected environment type is not allowed.')
    return this.ensureSession()
  }

  private onlineTools(session: StudioMcpSession): ToolDescriptor[] {
    return session.toolList().filter(tool => !bridgeToolNames.has(tool.name))
  }

  async onlineToolList(): Promise<ToolDescriptor[]> {
    return this.onlineTools(await this.ensureSession())
  }

  async close(): Promise<void> {
    this.closing = true
    this.cancelSignIn()
    // Wait for work in flight, so an open that is still starting cannot finish later and leave a bridge process running.
    await this.signInRun
    await this.opening?.then(() => undefined, () => undefined)
    const session = this.current
    this.current = undefined
    await session?.close()
  }
}
