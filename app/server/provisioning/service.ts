import { createHash, randomUUID } from 'node:crypto'
import { ApiError, DetailedApiError } from '../errors.js'
import type { EnvironmentSummary } from '../studio-mcp/connection.js'
import { CREATE_ENVIRONMENT_OPERATION, hashPlan, PLAN_LIFETIME_MS, type EnvironmentPlan } from './plan.js'
import { sameIdentity, type EnvironmentProvisioner, type ProvisionerReadiness } from './provisioner.js'
import {
  ACTIVE_STATES, COMMON_REGIONS, DEFAULT_REQUEST_VALUES, environmentIdsIn, excerptProviderOutput, PROVISIONABLE_TYPES, provisioningConfirmationSchema, provisioningRequestSchema,
  type ComposerIdentity, type ProvisionableType, type ProvisioningOperation,
} from './schemas.js'

/** Reading the list of environments more often than this answers from what was read last, so that a page that asks often does not keep the connection busy. */
const POLL_MIN_INTERVAL_MS = 8_000
/** How long a request that was accepted is waited for. A Sandbox takes minutes, so this is generous, and what is not there by then is left to a person. */
const WAIT_LIMIT_MS = 90 * 60_000
const MAX_ISSUED_PLANS = 20
const OPERATIONS_SHOWN = 20
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface ProvisioningStore {
  /** Spends an approval once. It throws when the approval was spent before. */
  consumeProvisioningApproval(input: { approvalHash: string; operation: string; key: string; at: string }): void
  saveProvisioningOperation(operation: ProvisioningOperation): void
  getProvisioningOperation(id: string): ProvisioningOperation | undefined
  listProvisioningOperations(limit: number): ProvisioningOperation[]
}

/**
 * The environments of the signed-in account whose names match a query, and who was signed in when they were read. `complete` is false when
 * the service said that some were not listed or could not be read.
 */
export interface EnvironmentListing {
  readonly environments: readonly EnvironmentSummary[]
  readonly complete: boolean
  readonly identity: { readonly account?: string | undefined; readonly tenantId?: string | undefined }
}

export interface ProvisioningServiceOptions {
  provider: EnvironmentProvisioner
  store: ProvisioningStore
  /** Lower-case environment types that may be created. None turns creation off. */
  allowedTypes: readonly string[]
  /**
   * Who the Composer is signed in to Copilot Studio as, for the overview, and the key of that sign-in, which a page compares with the key of its own
   * status to tell that the sign-in is not the one that the overview was read under. The account is absent when it is not signed in.
   */
  composerIdentity(signal?: AbortSignal): Promise<{ account?: string | undefined; tenantId?: string | undefined; signInKey?: string | undefined }>
  /**
   * The environments that the signed-in account can reach and that match a name, which is where a new one has to appear before the Composer
   * can use it, and who was signed in when that list was read. Every check of who the Composer is signed in as is made of this identity and
   * not of another read, so a sign-in that changes between two reads cannot make a list of one account count for another.
   */
  listEnvironments(query: string, signal?: AbortSignal): Promise<EnvironmentListing>
  now?: () => Date
  newId?: () => string
}

export interface IssuedPlan {
  readonly planId: string
  readonly planHash: string
  readonly plan: EnvironmentPlan
}

export interface ProvisioningOverview {
  readonly enabled: boolean
  readonly provider: string
  readonly types: readonly ProvisionableType[]
  readonly regions: readonly string[]
  readonly defaults: typeof DEFAULT_REQUEST_VALUES
  readonly readiness?: ProvisionerReadiness
  readonly composerAccount?: string
  readonly composerTenantId?: string
  /** What the sign-in key of the status of the connection is for this sign-in. It is how a page tells that the sign-in changed, tenant included. */
  readonly composerSignInKey?: string
  readonly operations: readonly ProvisioningOperation[]
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const sameName = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase()

/** A complete environment identifier, with `Default-` in front or not. The bridge reads a query of this shape as a lookup by identifier and never as part of a name. */
const ENVIRONMENT_ID_SHAPE = /^(?:default-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * What to ask the list for, to find the environments that have a name. A name is searched for as part of the names of the environments,
 * and the exact name is checked afterwards. A name that has the shape of an identifier would be looked up as one and would find nothing
 * that has it as a name, so it is searched for by all of it but its last character, which is not an identifier and is part of the name.
 */
export function nameSearch(name: string): string {
  const trimmed = name.trim()
  return ENVIRONMENT_ID_SHAPE.test(trimmed) ? trimmed.slice(0, -1) : trimmed
}

function stateNote(state: ProvisioningOperation['state'], name: string, detail: { correlation?: ProvisioningOperation['correlation']; otherNamed?: boolean; stopped?: boolean } = {}): string {
  switch (state) {
    case 'submitting': return 'The request is being sent to the provider.'
    case 'submitted': return detail.otherNamed
      ? `An environment named "${name}" is in the list, but it is not the one that the provider named, so the Composer does not take it for the one that was made and keeps waiting for the one that the provider named. Select Check now to look again.`
      : 'The provider took the request, and the environment is being made. This takes a few minutes. Select Check now to look for it.'
    case 'available': return detail.correlation === 'name'
      ? `An environment named "${name}" is in the list of the account that is signed in. Environment names are not unique and the provider did not name this one, so the Composer cannot prove that it is the one that was just made. Check that it is yours before you use it.`
      : `The environment "${name}" is in the list of the account that is signed in, and it is the one that the provider named. Select it in the list.`
    case 'refused': return 'Nothing was sent to the service: the tool could not be started, or it did not act as the account and tenant that the plan was made for. What it said is below. Review a new plan.'
    case 'uncertain': return detail.stopped
      ? `You stopped waiting for "${name}". The Composer did not find it and has not sent the request again, and it cannot say whether the environment is being made. Look for it in the Power Platform admin center and in the list before you try again.`
      : 'The Composer could not tell whether the request reached the service: the tool stopped, ran out of time, reported an error after it started, or acted as someone else afterwards. The request was not sent again. Look for the environment in the Power Platform admin center and in the list before you try again.'
    case 'timed-out': return `No environment named "${name}" appeared within 90 minutes, and the request was not sent again. Check the Power Platform admin center.`
    case 'ambiguous': return `The list has an environment named "${name}" that the Composer cannot tell from the one that was made: there is more than one, its type is not the requested one, or it is not the one that the provider named. Check them in the list and in the Power Platform admin center.`
  }
}

/**
 * Creates an environment only after a person has reviewed a plan and confirmed it by typing the environment's name. The plan names what
 * will be made, who it is made as, in which tenant, and what could stop it, and its hash is what the confirmation is bound to. A
 * confirmation is single-use, expires, is spent before the provider is called, and the provider is called once: a request whose outcome
 * is not known is reported as such and is never sent again, and the Composer deletes nothing.
 */
export class ProvisioningService {
  private readonly issued = new Map<string, { plan: EnvironmentPlan; hash: string }>()
  private readonly inFlight = new Set<string>()
  private readonly lastPolled = new Map<string, number>()
  /** Whether a confirmation is being handled. Another one that arrives meanwhile is refused at once and is not queued behind it, so that nothing is run later for a page that has gone. */
  private creating = false
  /** The look for the new environment that is being made for an operation. A request for the same look waits for it and does not make another. */
  private readonly polling = new Map<string, Promise<ProvisioningOperation>>()

  constructor(private readonly options: ProvisioningServiceOptions) {}

  get enabled(): boolean {
    return this.options.allowedTypes.length > 0
  }

  private now(): Date {
    return this.options.now?.() ?? new Date()
  }

  private requireEnabled(): void {
    if (!this.enabled) throw new ApiError('PROVISIONING_DISABLED')
  }

  /** The identity that a list was read as, in the form that a plan and an operation keep. Nobody is signed in when it has no account. */
  private composerOf(identity: EnvironmentListing['identity']): ComposerIdentity {
    const account = identity.account?.trim().toLowerCase()
    if (!account) throw new ApiError('STUDIO_SIGNIN_REQUIRED')
    const tenantId = identity.tenantId?.trim().toLowerCase()
    return { account, ...(tenantId && GUID.test(tenantId) ? { tenantId } : {}) }
  }

  /** A request that was being sent when the process ended cannot be known to have been received. */
  private stored(id: string): ProvisioningOperation | undefined {
    const operation = this.options.store.getProvisioningOperation(id)
    if (operation?.state === 'submitting' && !this.inFlight.has(id)) {
      const settled = { ...operation, state: 'uncertain' as const, updatedAt: this.now().toISOString(), note: stateNote('uncertain', operation.request.name) }
      this.options.store.saveProvisioningOperation(settled)
      return settled
    }
    return operation
  }

  operations(): ProvisioningOperation[] {
    return this.options.store.listProvisioningOperations(OPERATIONS_SHOWN).flatMap(entry => this.stored(entry.id) ?? [])
  }

  private active(): ProvisioningOperation | undefined {
    return this.operations().find(operation => ACTIVE_STATES.includes(operation.state))
  }

  async overview(signal?: AbortSignal): Promise<ProvisioningOverview> {
    const types = PROVISIONABLE_TYPES.filter(type => this.options.allowedTypes.includes(type.toLowerCase()))
    const base = { enabled: this.enabled, provider: this.options.provider.id, types, regions: COMMON_REGIONS, defaults: DEFAULT_REQUEST_VALUES }
    if (!this.enabled) return { ...base, operations: [] }
    const [readiness, composer] = await Promise.all([this.options.provider.readiness(signal), this.options.composerIdentity(signal).catch(() => ({} as { account?: string; tenantId?: string; signInKey?: string }))])
    const composerAccount = composer.account?.trim().toLowerCase()
    const composerTenantId = composer.tenantId?.trim().toLowerCase()
    return { ...base, readiness, ...(composerAccount ? { composerAccount } : {}), ...(composerTenantId ? { composerTenantId } : {}), ...(composer.signInKey ? { composerSignInKey: composer.signInKey } : {}), operations: this.operations() }
  }

  async plan(input: unknown, signal?: AbortSignal): Promise<IssuedPlan> {
    this.requireEnabled()
    const parsed = provisioningRequestSchema.safeParse(input)
    if (!parsed.success) throw new DetailedApiError('INVALID_PROVISIONING_REQUEST', parsed.error.issues.map(issue => `${issue.path.join('.') || 'request'}: ${issue.message}`).join(' '))
    const request = parsed.data
    if (!this.options.allowedTypes.includes(request.type.toLowerCase())) throw new ApiError('PROVISIONING_TYPE_REFUSED')
    const [readiness, listing] = await Promise.all([this.options.provider.readiness(signal), this.options.listEnvironments(nameSearch(request.name), signal)])
    const composer = this.composerOf(listing.identity)

    const blockers = [...readiness.problems]
    const identity = readiness.identity
    if (identity) {
      if (identity.account !== composer.account) {
        blockers.push(`The tool that creates environments acts as ${identity.account}, and the Composer is signed in to Copilot Studio as ${composer.account}. An environment made as one account may not be visible to the other. Sign the tool in as ${composer.account} and review the plan again.`)
      }
      if (!composer.tenantId) {
        blockers.push('The Composer could not read the tenant of your Copilot Studio sign-in, so it cannot tell whether the tool creates the environment in the same tenant. Sign in again and review the plan again.')
      } else if (identity.tenantId !== composer.tenantId) {
        blockers.push(`The tool that creates environments acts in tenant ${identity.tenantId}, and the Composer is signed in to Copilot Studio in tenant ${composer.tenantId}. An environment made in one tenant is not visible in the other. Sign the tool in to tenant ${composer.tenantId} and review the plan again.`)
      }
    } else if (readiness.problems.length === 0) {
      blockers.push('The tool that creates environments did not say who it acts as, so the Composer cannot tell whether it is you.')
    }
    if (!listing.complete) {
      blockers.push(`The list of your environments could not be read completely, so the Composer cannot tell whether an environment named "${request.name}" already exists, and it could not tell a new one from it. Check the Power Platform admin center.`)
    }
    const duplicate = listing.environments.find(environment => sameName(environment.name, request.name))
    if (duplicate) blockers.push(`An environment named "${duplicate.name}" already exists, and the Composer could not tell a new one from it. Choose another name.`)

    const issuedAt = this.now()
    const plan: EnvironmentPlan = {
      provider: this.options.provider.id,
      ...(identity ? { providerIdentity: identity } : {}),
      composerIdentity: composer,
      request,
      blockers,
      notes: [
        `A ${request.type} environment with a Dataverse database needs a license that allows it, at least 1 GB of free database capacity in the tenant, and a tenant policy that allows it. The service checks these, and a refusal is shown as it is.`,
        ...(request.type === 'Developer' ? ['A Developer environment is meant for one person, and the service may require it to be a managed environment.'] : []),
        'It takes a few minutes. The Composer looks for the new environment only when you ask, never in the background.',
        'The request is sent once. It is never sent again on its own, and nothing is deleted or changed in any other environment.',
        'The tool acts as whichever profile is active when it runs, and it cannot be told to use another. The Composer checks who that is just before and just after it sends the request, and it cannot see a profile that is switched away and back in between, so do not select or add a profile of the tool while the request is being sent.',
      ],
      cost: 'Not known. The provider does not say what an environment costs. A Sandbox or Developer environment uses Dataverse database capacity of the tenant.',
      issuedAt: issuedAt.toISOString(),
      expiresAt: new Date(issuedAt.getTime() + PLAN_LIFETIME_MS).toISOString(),
    }
    const planHash = hashPlan(plan, sha256)
    const planId = (this.options.newId ?? randomUUID)()
    this.prune(issuedAt)
    this.issued.set(planId, { plan, hash: planHash })
    return { planId, planHash, plan }
  }

  private prune(now: Date): void {
    for (const [id, entry] of this.issued) if (Date.parse(entry.plan.expiresAt) <= now.getTime()) this.issued.delete(id)
    while (this.issued.size >= MAX_ISSUED_PLANS) {
      const oldest = this.issued.keys().next().value
      if (oldest === undefined) break
      this.issued.delete(oldest)
    }
  }

  /**
   * One confirmation is handled at a time, and another that arrives meanwhile is refused as busy and is not queued, so a plan cannot be spent
   * twice by two requests that arrive together and nothing waits behind a request for a page that has gone. A `signal` stops the request
   * until the confirmation is spent. After that the request is sent and what became of it is kept, whoever is still waiting.
   */
  async create(input: unknown, signal?: AbortSignal): Promise<ProvisioningOperation> {
    this.requireEnabled()
    if (this.creating) throw new ApiError('PROVISIONING_BUSY')
    this.creating = true
    try {
      return await this.createInOrder(input, signal)
    } finally {
      this.creating = false
    }
  }

  private async createInOrder(input: unknown, signal?: AbortSignal): Promise<ProvisioningOperation> {
    this.requireEnabled()
    const parsed = provisioningConfirmationSchema.safeParse(input)
    if (!parsed.success) throw new ApiError('INVALID_PROVISIONING_REQUEST')
    const confirmation = parsed.data
    const issued = this.issued.get(confirmation.planId)
    if (!issued || Date.parse(issued.plan.expiresAt) <= this.now().getTime()) {
      this.issued.delete(confirmation.planId)
      throw new ApiError('PROVISIONING_PLAN_EXPIRED')
    }
    const { plan, hash } = issued
    if (confirmation.planHash !== hash || confirmation.confirmName !== plan.request.name) throw new ApiError('PROVISIONING_CONFIRMATION_MISMATCH')
    if (plan.blockers.length > 0 || !plan.providerIdentity) throw new ApiError('PROVISIONING_BLOCKED')
    if (this.active()) throw new ApiError('PROVISIONING_BUSY')

    // What is read here can fail, and nothing has been spent yet. The list says who the Composer was signed in as when it was read, so that
    // the identity that is compared with the plan is the one of this list and not of another read. Who the tool is is read last, so that
    // it is as near as it can be to when the request is sent.
    const listing = await this.options.listEnvironments(nameSearch(plan.request.name), signal)
    if (!listing.complete) throw new ApiError('PROVISIONING_LIST_INCOMPLETE')
    const composer = this.composerOf(listing.identity)
    const readiness = await this.options.provider.readiness(signal)
    const unchanged = readiness.installed && readiness.identity !== undefined && sameIdentity(readiness.identity, plan.providerIdentity)
      && composer.account === plan.composerIdentity.account && composer.tenantId === plan.composerIdentity.tenantId
    // No environment of this name may exist when the request is sent, so that one that has the name afterwards is the one that it made.
    if (!unchanged || listing.environments.some(environment => sameName(environment.name, plan.request.name))) throw new ApiError('PROVISIONING_PLAN_STALE')
    // The reads took time, and a plan that expired while they ran is not spent, and neither is one for a page that has gone.
    const now = this.now()
    if (Date.parse(plan.expiresAt) <= now.getTime()) {
      this.issued.delete(confirmation.planId)
      throw new ApiError('PROVISIONING_PLAN_EXPIRED')
    }
    if (signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The page that asked has gone, so the confirmation was not spent and nothing was sent.')

    // From here on the confirmation is spent, and the provider is called once.
    this.issued.delete(confirmation.planId)
    const startedAt = now.toISOString()
    this.options.store.consumeProvisioningApproval({ approvalHash: hash, operation: CREATE_ENVIRONMENT_OPERATION, key: `${plan.provider}:${plan.request.name.toLowerCase()}`, at: startedAt })
    const id = (this.options.newId ?? randomUUID)()
    const started: ProvisioningOperation = {
      id, planHash: hash, provider: plan.provider, request: plan.request, providerIdentity: plan.providerIdentity, composerIdentity: plan.composerIdentity,
      state: 'submitting', startedAt, updatedAt: startedAt, hintEnvironmentIds: [], note: stateNote('submitting', plan.request.name),
    }
    this.options.store.saveProvisioningOperation(started)
    this.inFlight.add(id)
    let outcome: Awaited<ReturnType<EnvironmentProvisioner['create']>>
    try {
      outcome = await this.options.provider.create(plan.request, plan.providerIdentity)
    } catch (error) {
      outcome = { kind: 'uncertain', output: error instanceof Error ? error.message : 'The provider stopped without an answer.' }
    } finally {
      this.inFlight.delete(id)
    }
    const state = outcome.kind === 'accepted' ? 'submitted' : outcome.kind
    const settled: ProvisioningOperation = {
      ...started, state, updatedAt: this.now().toISOString(), providerOutput: excerptProviderOutput(outcome.output), note: stateNote(state, plan.request.name),
      hintEnvironmentIds: outcome.kind === 'accepted' ? environmentIdsIn(outcome.output) : [],
    }
    this.options.store.saveProvisioningOperation(settled)
    return settled
  }

  /**
   * Looks for the new environment when asked. It never runs on its own, and it reads only the list of environments. One look is made at a
   * time for an operation: a request that arrives while one is being made waits for it and does not make another. A `signal` ends only the
   * wait of the request that has it, and not the look, which others may be waiting for.
   */
  operation(id: string, signal?: AbortSignal): Promise<ProvisioningOperation> {
    let look = this.polling.get(id)
    if (!look) {
      if (signal?.aborted) return Promise.reject(new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The page that asked has gone.'))
      const started = this.lookFor(id)
      look = started
      this.polling.set(id, started)
      const forget = () => { if (this.polling.get(id) === started) this.polling.delete(id) }
      started.then(forget, forget)
    }
    return signal ? whileWaiting(look, signal) : look
  }

  /**
   * Stops waiting for a request that is waited for, because the person says so, so that another request can be made. It says nothing about
   * whether the environment is being made: what became of the request is not known, it is not sent again, and the person is told to look.
   */
  stopWaiting(id: string): ProvisioningOperation {
    const operation = this.stored(id)
    if (!operation) throw new ApiError('NOT_FOUND')
    if (operation.state !== 'submitted') return operation
    const stopped: ProvisioningOperation = { ...operation, state: 'uncertain', updatedAt: this.now().toISOString(), note: stateNote('uncertain', operation.request.name, { stopped: true }) }
    this.options.store.saveProvisioningOperation(stopped)
    return stopped
  }

  private async lookFor(id: string): Promise<ProvisioningOperation> {
    const operation = this.stored(id)
    if (!operation) throw new ApiError('NOT_FOUND')
    if (operation.state !== 'submitted') return operation
    if (this.now().getTime() - (this.lastPolled.get(id) ?? 0) < POLL_MIN_INTERVAL_MS) return operation

    // The list says who was signed in when it was read. A list of another account or tenant could have an environment that has nothing to
    // do with this request, so it is not used.
    const listing = await this.options.listEnvironments(nameSearch(operation.request.name))
    const composer = this.composerOf(listing.identity)
    if (composer.account !== operation.composerIdentity.account || composer.tenantId !== operation.composerIdentity.tenantId) throw new ApiError('PROVISIONING_ACCOUNT_CHANGED')
    if (!listing.complete) throw new ApiError('PROVISIONING_LIST_INCOMPLETE')
    // The next look is held back from when this one ended, and a look that could not be made does not hold back the next one, because the
    // person has fixed what it said and asks again.
    const now = this.now().getTime()
    this.lastPolled.set(id, now)

    const named = listing.environments.filter(environment => sameName(environment.name, operation.request.name))
    const hinted = new Set(operation.hintEnvironmentIds)
    const byId = named.filter(environment => hinted.has(environment.id.toLowerCase()))
    const requestedType = operation.request.type.toLowerCase()
    const typeOf = (environment: EnvironmentSummary) => environment.type?.toLowerCase()
    // A type that is shown and is not the requested one is a conflict. One that is not shown yet is not.
    const conflicting = (environment: EnvironmentSummary) => { const type = typeOf(environment); return type !== undefined && type !== 'unknown' && type !== requestedType }
    // When the provider named an identifier, only an environment with it is the one that was made: another with the name, even the only one,
    // may be one that somebody else made, and the one that was named may only not be listed yet. Without one, an environment is the one that
    // was made when it is the only one with the name and its type is the requested one. When it named more than one, which one it made is
    // not known, so none is taken for it.
    const onlyOne = hinted.size === 0 && named.length === 1 && typeOf(named[0]!) === requestedType
    let state: ProvisioningOperation['state'] = 'submitted'
    let found: EnvironmentSummary | undefined
    let correlation: ProvisioningOperation['correlation']
    if (hinted.size === 1 && byId.length === 1) {
      if (conflicting(byId[0]!)) state = 'ambiguous'
      else { state = 'available'; found = byId[0]; correlation = 'id' }
    }
    else if (hinted.size > 1 && byId.length > 0) state = 'ambiguous'
    else if (onlyOne) { state = 'available'; found = named[0]; correlation = 'name' }
    else if (named.length > 0 && hinted.size === 0) state = 'ambiguous'
    else if (now - Date.parse(operation.startedAt) > WAIT_LIMIT_MS) state = named.length > 0 ? 'ambiguous' : 'timed-out'
    // Nothing that was settled is written over.
    const latest = this.stored(id)
    if (latest?.state !== 'submitted') return latest ?? operation
    const note = stateNote(state, operation.request.name, { ...(correlation ? { correlation } : {}), otherNamed: state === 'submitted' && named.length > 0 })
    if (state === 'submitted' && note === latest.note) return latest
    const settled: ProvisioningOperation = {
      ...latest, state, updatedAt: this.now().toISOString(), note,
      ...(found ? { environmentId: found.id, ...(correlation ? { correlation } : {}) } : {}),
    }
    this.options.store.saveProvisioningOperation(settled)
    return settled
  }
}

/** Waits for work that others may also be waiting for, and ends the wait of one caller whose page has gone, without ending the work. */
function whileWaiting<Result>(work: Promise<Result>, signal: AbortSignal): Promise<Result> {
  if (signal.aborted) return Promise.reject(new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The page that asked has gone.'))
  return new Promise<Result>((resolve, reject) => {
    const gone = () => reject(new DetailedApiError('STUDIO_CALL_TIMEOUT', 'The page that asked has gone.'))
    signal.addEventListener('abort', gone, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', gone))
  })
}
