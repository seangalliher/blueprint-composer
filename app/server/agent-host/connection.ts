import { randomUUID } from 'node:crypto'
import { SUPPORTED_PROTOCOL_VERSIONS } from '@microsoft/agent-host-protocol'
import { AhpClient, type AhpTransport, RpcError, RpcTimeoutError, TransportError } from '@microsoft/agent-host-protocol/client'
import { DetailedApiError } from '../errors.js'
import type { GitHubCredential } from './credential.js'
import { type HostEndpoint, type TcpEndpoint, webSocketUrl } from './endpoint.js'
import { WellFormedFrames } from './frames.js'
import { type CredentialNeed, credentialNeeds, type HostAgentSummary, type HostRootSummary, isRecord, redactAgents, ROOT_URI, summarizeRoot } from './root.js'
import { RootWatch } from './root-watch.js'
import { pause, settle } from './settle.js'
import { runAgentHostTurn, type AgentHostTurnOptions, type AgentHostTurnResult } from './session.js'
import { cleanText } from './text.js'
import { openWebSocket } from './websocket.js'

/**
 * The whole budget for connecting and the handshake. A host answers slowly when its server child has to start: a fresh
 * host took about 6 seconds on an idle machine and 48 on a busy one, and a server restarted after an idle stop took 3
 * seconds on an idle machine and over 15 on a busy one.
 */
export const DEFAULT_TIMEOUT_MS = 30_000
/** How long to wait for a host to finish closing. A host that never completes the WebSocket close handshake is given up on. */
export const DEFAULT_CLOSE_WAIT_MS = 2_000
/** How long to wait for a host to take a credential and list its models. It bounds offering the credential and waiting for the host's verdict together. A real host took between half a second and four seconds to decide about a credential. */
export const DEFAULT_VERDICT_WAIT_MS = 20_000
/** How long to wait for a host to confirm that it dropped a credential, and to show that it lists nothing for it. A real host showed nothing within 20 milliseconds of answering a revoke. */
export const DEFAULT_REVOKE_WAIT_MS = 5_000
/**
 * How long a host that had not yet decided about a credential is given to do so when the person stops the run. A host
 * answers an offer at once and validates the credential afterwards, so a revoke sent in between could be overtaken by the
 * validation finishing. A real host took between half a second and four seconds, and one that was sent a revoke before it
 * decided never listed models afterwards.
 */
export const DEFAULT_SETTLE_WAIT_MS = 5_000
/** AHP error code for a host that speaks none of the offered protocol versions. */
const UNSUPPORTED_PROTOCOL_CODE = -32005

/** Where to connect and how to prove it. The token is only reachable through `withToken`, never as a property. */
export interface HostTarget {
  readonly endpoint: HostEndpoint
  withToken<T>(reveal: (token: string | undefined) => T): T
}

/** A host the operator named, for example one that publishes no registry entry. */
export function explicitTarget(endpoint: TcpEndpoint, token?: string): HostTarget {
  const secret = token || undefined
  return { endpoint, withToken: reveal => reveal(secret) }
}

export interface ConnectOptions {
  /** Total budget for connecting and the handshake, in milliseconds. */
  timeoutMs?: number
  /** How long to wait for a host to finish closing before giving up on it, in milliseconds. */
  closeWaitMs?: number
  clientId?: string
  /** Replaces the WebSocket transport, for tests. The signal fires when a connection that is still being made is abandoned. */
  connectTransport?: (url: string, signal: AbortSignal) => Promise<AhpTransport>
}

/** What an agent host says it cannot work without, for showing to a person. */
export interface CredentialRequest {
  /** The resource without its query or fragment. */
  readonly resource: string
  /** The agents that need it, by name. */
  readonly agents: readonly string[]
}

/** What lending a credential would do, worked out without reading or sending any credential. */
export interface LoanPlan {
  /**
   * - `ready`: the host needs a GitHub credential and holds none.
   * - `not-needed`: no agent requires a GitHub credential.
   * - `already-signed-in`: the host already lists models for an agent that needs one, so it holds a credential, and
   *   offering another would replace it.
   * - `unsupported-protocol`: the host speaks only the older protocol line, where an empty token is not known to revoke,
   *   so a credential could not be taken back.
   */
  readonly outcome: 'ready' | 'not-needed' | 'already-signed-in' | 'unsupported-protocol'
  /** The resources a GitHub credential would be offered for. Empty unless the plan is `ready`. */
  readonly requests: readonly CredentialRequest[]
  /** Required resources that need some other kind of credential, which the Composer does not offer. */
  readonly unmet: readonly string[]
}

export type ModelOutcome =
  /** The host listed models after taking the credential. */
  | 'listed'
  /** The host acknowledged the credential and listed no models in time. The account may have no Copilot access. */
  | 'none'
  /** The host took the credential and then asked for a new one: it did not accept it. */
  | 'rejected'
  /** The host answered the credential with an error. */
  | 'refused'
  /** The connection failed or timed out once the credential had been offered, or was already closed. */
  | 'interrupted'
  /** The person stopped the run before the host decided. A revoke was sent first, and `revoked` says whether it took effect. */
  | 'cancelled'
  /** No agent needs a GitHub credential. Nothing was sent. */
  | 'not-needed'
  /** The host already lists models for the agent, so it holds a credential. Nothing was sent, so that one is not replaced. */
  | 'already-signed-in'
  /** The host speaks only the older protocol line. Nothing was sent. */
  | 'unsupported-protocol'

/** Why a revoke could not be confirmed. */
export type RevokeProblem =
  /** The host did not answer the revoke, or answered it with an error. */
  | 'not-acknowledged'
  /** The host answered the revoke but went on listing models for the credential. */
  | 'models-remain'
  /** The host answered the revoke but would not say whether it still lists models, so nothing shows that the credential is gone. */
  | 'unverified'

export interface ModelRead {
  readonly outcome: ModelOutcome
  /** The resources the credential was offered for. Empty when nothing was sent. */
  readonly sentFor: readonly string[]
  /** Required resources that need some other kind of credential. */
  readonly unmet: readonly string[]
  /**
   * True when nothing was sent, or when the host acknowledged the revoke of everything that was and then showed that it
   * lists no models for the credential. A host listed none before the credential was offered, so a model that is
   * listed afterwards means the host still holds a credential.
   */
  readonly revoked: boolean
  /** Why `revoked` is false, when something was sent. */
  readonly revokeProblem?: RevokeProblem
  /** The agents as the host listed them once the credential was in place, before it was revoked. */
  readonly agents: readonly HostAgentSummary[]
  /** What the host announced between the credential being offered and the end of the wait. Informational. */
  readonly observed: { readonly agentChanges: number; readonly credentialRequests: number }
  readonly failure?: { readonly code: string; readonly detail: string }
}

export interface ReadModelsOptions {
  /** How long to wait, in milliseconds, for the host to take the credential and list models. Offering and waiting share this time. */
  waitMs?: number
  /** How long to wait, in milliseconds, for the host to confirm the revoke and show that it lists nothing for the credential. */
  revokeWaitMs?: number
  /** How long to let a host that had not yet decided do so before the credential is revoked after a stop, in milliseconds. */
  settleMs?: number
  /**
   * Stops the run early, for example when the person presses Ctrl+C. Nothing more is offered and the wait ends at once,
   * but the revoke still runs, because it is what takes the credential back.
   */
  signal?: AbortSignal
}

interface RevokeResult {
  readonly ok: boolean
  readonly problem?: RevokeProblem
}

const MAX_EXTENSIONS = 100
const QUIET = { agentChanges: 0, credentialRequests: 0 } as const
/** How often the host is asked again whether it still lists models after a revoke. */
const RECHECK_MS = 150

/** Maps any failure to a stable code. Messages are dropped on purpose: a transport error can embed the URL and its token. */
function failure(error: unknown): DetailedApiError {
  if (error instanceof DetailedApiError) return error
  if (error instanceof RpcTimeoutError) return new DetailedApiError('AGENT_HOST_TIMEOUT', `${cleanText(error.method, 40)} timed out after ${Number(error.timeoutMs)} ms.`)
  if (error instanceof RpcError) {
    // The code comes from the host, so it is shown only when it really is a number.
    const code: number | 'invalid' = Number.isSafeInteger(error.code) ? error.code : 'invalid'
    return code === UNSUPPORTED_PROTOCOL_CODE
      ? new DetailedApiError('AGENT_HOST_PROTOCOL_UNSUPPORTED', 'The host supports none of the offered protocol versions.')
      : new DetailedApiError('AGENT_HOST_UNREACHABLE', `The host answered the handshake with error ${code}.`)
  }
  if (error instanceof TransportError) return new DetailedApiError('AGENT_HOST_UNREACHABLE', `The connection failed (${error.kind}).`)
  return new DetailedApiError('AGENT_HOST_UNREACHABLE', error instanceof Error ? `The connection failed (${cleanText(error.name, 40)}).` : 'The connection failed.')
}

function within<T>(work: Promise<T>, ms: number, onLate: (value: T) => void): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  let expired = false
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true
      reject(new DetailedApiError('AGENT_HOST_TIMEOUT', `The connection was not established within ${ms} ms.`))
    }, ms)
  })
  const guarded = work.then(value => {
    if (expired) onLate(value)
    return value
  })
  return Promise.race([guarded, deadline]).finally(() => clearTimeout(timer))
}

/**
 * Waits for `work` for at most `ms`, then stops waiting. Closing a WebSocket completes only when the host finishes the
 * close handshake, and a host that is blocked or suspended never does, so no caller may wait on it without a limit.
 * Whatever `work` does later is ignored.
 */
async function boundedWait(work: Promise<unknown> | undefined, ms: number): Promise<void> {
  if (!work) return
  let timer: NodeJS.Timeout | undefined
  const quiet = work.then(() => undefined, () => undefined)
  const limit = new Promise<void>(resolve => {
    timer = setTimeout(resolve, ms)
    timer.unref()
  })
  await Promise.race([quiet, limit])
  clearTimeout(timer)
}

function closeTransport(transport: AhpTransport): Promise<unknown> {
  try {
    return Promise.resolve(transport.close())
  } catch (error) {
    return Promise.reject(error)
  }
}

/** Maps a failure to hand a credential over. The host's message is dropped on purpose, and a code is shown only when it really is a number. */
function refusal(error: unknown): DetailedApiError {
  if (error instanceof RpcError) {
    const code: number | 'invalid' = Number.isSafeInteger(error.code) ? error.code : 'invalid'
    return new DetailedApiError('AGENT_HOST_AUTH_REFUSED', `The host refused the credential (error ${code}).`)
  }
  return failure(error)
}

/**
 * An attachment to a running agent host. By default it performs the handshake and reads the root state, nothing more:
 * it never creates a session or sends a turn. The one thing it can do beyond reading is `readModels`, and that needs a
 * `GitHubCredential`, which only exists when the person named where it comes from. The protocol client is private so no
 * caller can widen that.
 */
export class AgentHostConnection {
  private closing: Promise<void> | undefined

  private constructor(
    private readonly client: AhpClient,
    private readonly watch: RootWatch,
    private readonly needs: readonly CredentialNeed[],
    private readonly closeWaitMs: number,
    readonly protocolVersion: string,
    readonly root: HostRootSummary,
    /** Names of the optional host extensions advertised at the handshake. Informational only. */
    readonly extensions: readonly string[],
  ) {}

  static async open(target: HostTarget, options: ConnectOptions = {}): Promise<AgentHostConnection> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    const closeWaitMs = options.closeWaitMs ?? DEFAULT_CLOSE_WAIT_MS
    const startedAt = Date.now()
    const abandon = new AbortController()
    let client: AhpClient | undefined
    let transport: AhpTransport | undefined
    let watch: RootWatch | undefined
    try {
      if (target.endpoint.type !== 'tcp') throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'Only a loopback TCP endpoint is supported in this release.')
      const endpoint = target.endpoint
      const url = target.withToken(token => webSocketUrl(endpoint, token))
      const connect = options.connectTransport ?? openWebSocket
      transport = new WellFormedFrames(await within(connect(url, abandon.signal), timeoutMs, late => void boundedWait(closeTransport(late), closeWaitMs)))
      client = new AhpClient(transport, { requestTimeoutMs: Math.max(1, timeoutMs - (Date.now() - startedAt)) })
      // Listening starts before the handshake, so nothing the host announces about its agents right away is missed.
      watch = RootWatch.start(client.attachSubscription(ROOT_URI))
      client.connect()
      const init = await client.initialize({
        clientId: options.clientId ?? `process-blueprint-composer-${randomUUID()}`,
        protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
        initialSubscriptions: [ROOT_URI],
      })
      if (!SUPPORTED_PROTOCOL_VERSIONS.includes(init.protocolVersion)) {
        throw new DetailedApiError('AGENT_HOST_PROTOCOL_UNSUPPORTED', `The host selected protocol ${cleanText(init.protocolVersion, 20)}, which was not offered.`)
      }
      const snapshot = Array.isArray(init.snapshots) ? init.snapshots.find(candidate => candidate?.resource === ROOT_URI) : undefined
      if (!snapshot) throw new DetailedApiError('AGENT_HOST_PROTOCOL_UNSUPPORTED', 'The host sent no root state.')
      const extensions = isRecord(init._meta) ? Object.keys(init._meta).slice(0, MAX_EXTENSIONS).map(name => cleanText(name, 100)).filter(Boolean) : []
      return new AgentHostConnection(client, watch, credentialNeeds(snapshot.state), closeWaitMs, init.protocolVersion, summarizeRoot(snapshot.state), extensions)
    } catch (error) {
      abandon.abort()
      watch?.stop()
      await boundedWait(client ? client.shutdown() : transport ? closeTransport(transport) : undefined, closeWaitMs)
      throw failure(error)
    }
  }

  /** The agents as the host lists them now: the latest change it announced, or the handshake state when it announced none. */
  get agents(): readonly HostAgentSummary[] {
    return this.watch.agents ?? this.root.agents
  }

  private get githubNeeds(): CredentialNeed[] {
    return this.needs.filter(need => need.github)
  }

  private listsModels(needs: readonly CredentialNeed[], agents: readonly HostAgentSummary[] = this.agents): boolean {
    const providers = new Set(needs.flatMap(need => need.providers))
    return agents.some(agent => providers.has(agent.provider) && agent.modelCount > 0)
  }

  /** Works out what lending a credential would do, before any credential is read, shown to a person or sent. */
  loanPlan(): LoanPlan {
    const wanted = this.githubNeeds
    const unmet = this.needs.filter(need => !need.github).map(need => need.label)
    if (!wanted.length) return { outcome: 'not-needed', requests: [], unmet }
    if (this.listsModels(wanted)) return { outcome: 'already-signed-in', requests: [], unmet }
    // Only the 1.x line is specified to treat an empty token as a revoke, and a credential that cannot be taken back is never lent.
    if (!this.protocolVersion.startsWith('1.')) return { outcome: 'unsupported-protocol', requests: [], unmet }
    const names = new Map(this.root.agents.map(agent => [agent.provider, agent.displayName]))
    return { outcome: 'ready', requests: wanted.map(need => ({ resource: need.label, agents: need.providers.map(provider => names.get(provider) ?? provider) })), unmet }
  }

  /** False once this side has closed the connection or the host has dropped it. Nothing can be sent on it any more. */
  private get usable(): boolean {
    return this.closing === undefined && this.client.connectionState.status === 'connected'
  }

  /**
   * Lends a GitHub credential to the host just long enough to read the models it lists, then revokes it. The credential
   * is offered only for required resources on GitHub's own API origin, never for one a host names elsewhere, and never
   * when the host already lists models, which would replace a sign-in someone else made. A host does not say in its
   * answer whether a credential works. It says so a moment later, by listing models or by asking again, so this waits for
   * that.
   *
   * Every wait is bounded and none can outlast the revoke: offering and waiting for the verdict share `waitMs`, the
   * last look at the host's state is bounded, and so is the revoke. `signal` ends the run early and the revoke still
   * runs. Expected failures are returned, not thrown, so the caller always learns whether the credential was taken back.
   */
  async readModels(credential: GitHubCredential, options: ReadModelsOptions = {}): Promise<ModelRead> {
    const waitMs = options.waitMs ?? DEFAULT_VERDICT_WAIT_MS
    const revokeWaitMs = options.revokeWaitMs ?? DEFAULT_REVOKE_WAIT_MS
    const settleMs = options.settleMs ?? DEFAULT_SETTLE_WAIT_MS
    const signal = options.signal
    const plan = this.loanPlan()
    const redact = (text: string) => credential.redact(text)
    const sentNothing = (outcome: ModelOutcome, problem?: DetailedApiError): ModelRead => ({
      outcome,
      sentFor: [],
      unmet: plan.unmet.map(redact),
      revoked: true,
      agents: redactAgents(this.agents, redact),
      observed: QUIET,
      ...(problem ? { failure: { code: problem.code, detail: problem.detail } } : {}),
    })
    if (plan.outcome !== 'ready') return sentNothing(plan.outcome)
    if (signal?.aborted) return sentNothing('cancelled')

    const wanted = this.githubNeeds
    const attempted: CredentialNeed[] = []
    const rejected = () => attempted.some(need => this.watch.challenged(need.resource))
    const before = this.watch.announcements
    const deadline = Date.now() + waitMs
    const left = () => Math.max(0, deadline - Date.now())
    let outcome: ModelOutcome = 'none'
    let agents = this.agents
    let observed: ModelRead['observed'] = QUIET
    let failed: DetailedApiError | undefined
    let revoke: RevokeResult = { ok: true }
    try {
      for (const need of wanted) {
        if (signal?.aborted) break
        if (!this.usable) throw new DetailedApiError('AGENT_HOST_UNREACHABLE', 'The connection closed before the credential could be offered.')
        attempted.push(need)
        const offered = await settle(
          Promise.resolve().then(() => credential.withToken(token => this.client.request('authenticate', { channel: ROOT_URI, resource: need.resource, token }))),
          left(),
          signal,
        )
        if (offered.kind === 'failed') throw offered.error
        if (offered.kind === 'timeout') throw new DetailedApiError('AGENT_HOST_TIMEOUT', `The host did not answer the credential within ${waitMs} ms.`)
        if (offered.kind === 'aborted') break
        // A host speaks in order, and `WellFormedFrames` hands its frames over a turn of the event loop apart, so by now
        // whatever the host asked for before it took this credential has arrived, and what follows is its answer to it.
        this.watch.forgetChallenge(need.resource)
      }
      if (signal?.aborted) {
        outcome = 'cancelled'
      } else {
        const verdict = await this.watch.waitFor(() => rejected() || this.listsModels(wanted), left(), signal)
        if (rejected()) {
          outcome = 'rejected'
        } else if (this.listsModels(wanted)) {
          outcome = 'listed'
          agents = this.agents
        } else if (verdict === 'aborted') {
          outcome = 'cancelled'
        } else if (verdict === 'ended') {
          throw new DetailedApiError('AGENT_HOST_UNREACHABLE', 'The connection closed before the host answered.')
        } else {
          // The host may have changed its agents without announcing it, so look once more before giving up.
          const reread = await settle(this.rereadRoot(), Math.min(waitMs, revokeWaitMs), signal)
          if (reread.kind === 'done' && reread.value && this.listsModels(wanted, reread.value.agents)) {
            outcome = 'listed'
            agents = reread.value.agents
          } else if (reread.kind === 'aborted') {
            outcome = 'cancelled'
          }
        }
      }
    } catch (error) {
      outcome = error instanceof RpcError ? 'refused' : 'interrupted'
      failed = refusal(error)
    } finally {
      // Stopped before the host decided, it may still be validating the credential. A revoke that it overtakes would leave
      // the credential behind, so the host is given a moment to finish first. The wait ends the moment it does.
      if (outcome === 'cancelled' && attempted.length) await this.watch.waitFor(() => rejected() || this.listsModels(wanted), settleMs)
      // What the host said and the list it showed are read before the revoke, which changes both.
      const after = this.watch.announcements
      observed = { agentChanges: after.agentChanges - before.agentChanges, credentialRequests: after.credentialRequests - before.credentialRequests }
      if (outcome !== 'listed') agents = this.agents
      revoke = await this.revoke(attempted, revokeWaitMs, wanted)
    }
    return {
      outcome,
      sentFor: attempted.map(need => redact(need.label)),
      unmet: plan.unmet.map(redact),
      revoked: revoke.ok,
      ...(revoke.problem ? { revokeProblem: revoke.problem } : {}),
      agents: redactAgents(agents, redact),
      observed,
      ...(failed ? { failure: { code: failed.code, detail: failed.detail } } : {}),
    }
  }

  /**
   * Runs one bounded, streaming helper-agent turn in a dedicated empty temporary working directory,
   * selecting an advertised provider (preferring `copilotcli` / `copilot`), denying all tool calls by default,
   * and disposing the session on every exit path (#21/#22).
   */
  async runTurn(options: AgentHostTurnOptions): Promise<AgentHostTurnResult> {
    if (!this.usable) {
      throw new DetailedApiError('AGENT_HOST_UNREACHABLE', 'The agent host connection is closed.')
    }
    const advertised = this.agents.map(agent => agent.provider)
    let provider = options.provider
    if (provider) {
      if (advertised.length > 0 && !advertised.includes(provider)) {
        throw new DetailedApiError('INVALID_REQUEST', `Agent provider "${cleanText(provider, 60)}" is not advertised by this host.`)
      }
    } else {
      provider = advertised.find(id => id === 'copilotcli' || id === 'copilot') ?? advertised[0] ?? 'copilotcli'
    }
    return runAgentHostTurn(this.client, { ...options, provider })
  }

  /**
   * Runs one turn with an optional turn-scoped GitHub credential loan (#23).
   * If the host needs a credential (`planLoan().outcome === 'ready'`) and `credential` is provided,
   * the credential is offered for the turn and ALWAYS revoked in `finally`.
   */
  async runTurnWithCredential(
    options: AgentHostTurnOptions,
    credential?: GitHubCredential,
    loanOptions: { waitMs?: number; revokeWaitMs?: number; settleMs?: number } = {},
  ): Promise<{ readonly turn: AgentHostTurnResult; readonly credentialLent: boolean; readonly credentialRevoked: boolean }> {
    if (!this.usable) {
      throw new DetailedApiError('AGENT_HOST_UNREACHABLE', 'The agent host connection is closed.')
    }
    const plan = this.loanPlan()
    const waitMs = loanOptions.waitMs ?? DEFAULT_VERDICT_WAIT_MS
    const revokeWaitMs = loanOptions.revokeWaitMs ?? DEFAULT_REVOKE_WAIT_MS
    const settleMs = loanOptions.settleMs ?? DEFAULT_SETTLE_WAIT_MS
    const wanted = this.githubNeeds
    const attempted: CredentialNeed[] = []
    let credentialLent = false
    let offerAcknowledged = false
    let authDecided = false
    const rejected = () => offerAcknowledged && attempted.some(need => this.watch.challenged(need.resource))
    let turnResult: AgentHostTurnResult | undefined
    let primaryError: unknown

    try {
      if (credential && plan.outcome === 'ready') {
        const deadline = Date.now() + waitMs
        const left = () => Math.max(1, deadline - Date.now())
        for (const need of wanted) {
          if (options.signal?.aborted) break
          attempted.push(need)
          // Clear any pre-offer challenge before dispatching authenticate so a stale handshake challenge
          // can never be mistaken for a rejection verdict if this offer is cancelled before acknowledgement.
          this.watch.forgetChallenge(need.resource)
          const offered = await settle(
            Promise.resolve().then(() => credential.withToken(token => this.client.request('authenticate', { channel: ROOT_URI, resource: need.resource, token }))),
            left(),
            options.signal,
          )
          if (offered.kind === 'failed') {
            authDecided = offered.error instanceof RpcError
            throw refusal(offered.error)
          }
          if (offered.kind === 'timeout') throw new DetailedApiError('AGENT_HOST_TIMEOUT', `The host did not answer the credential within ${waitMs} ms.`)
          if (offered.kind === 'aborted') break
          this.watch.forgetChallenge(need.resource)
          offerAcknowledged = true
          credentialLent = true
        }
        if (options.signal?.aborted) {
          throw new DetailedApiError('AGENT_HOST_TIMEOUT', 'Credential loan was cancelled before starting the turn.')
        }
        if (credentialLent) {
          const verdict = await this.watch.waitFor(() => rejected() || this.listsModels(wanted), left(), options.signal)
          if (rejected()) {
            authDecided = true
            throw new DetailedApiError('AGENT_HOST_AUTH_REFUSED', 'The host rejected the lent GitHub credential.')
          }
          if (this.listsModels(wanted)) {
            authDecided = true
          } else if (verdict === 'aborted') {
            throw new DetailedApiError('AGENT_HOST_TIMEOUT', 'Credential validation was cancelled before starting the turn.')
          } else if (verdict === 'ended') {
            throw new DetailedApiError('AGENT_HOST_UNREACHABLE', 'The host connection closed before validating the credential.')
          } else {
            const reread = await settle(this.rereadRoot(), Math.min(waitMs, revokeWaitMs), options.signal)
            if (reread.kind === 'aborted') {
              throw new DetailedApiError('AGENT_HOST_TIMEOUT', 'Credential validation was cancelled before starting the turn.')
            }
            if (reread.kind === 'done' && reread.value && this.listsModels(wanted, reread.value.agents)) {
              authDecided = true
            } else {
              throw new DetailedApiError('AGENT_HOST_TIMEOUT', 'The host did not list models for the lent credential in time.')
            }
          }
        }
      }
      turnResult = await this.runTurn(options)
    } catch (error) {
      primaryError = error
    }

    let credentialRevoked = true
    if (attempted.length > 0) {
      if (!authDecided) {
        await this.watch.waitFor(() => rejected() || this.listsModels(wanted), settleMs)
        authDecided = rejected() || this.listsModels(wanted)
      }
      const revoke = await this.revoke(attempted, revokeWaitMs, wanted)
      credentialRevoked = authDecided && revoke.ok
      if (!credentialRevoked) {
        throw new DetailedApiError(
          'AGENT_HOST_UNREACHABLE',
          !authDecided
            ? 'Credential validation did not settle before revocation; revocation could not be verified.'
            : `Could not confirm revocation of the turn-scoped GitHub credential (${revoke.problem ?? 'unverified'}).`,
        )
      }
    }
    if (primaryError !== undefined) throw primaryError
    return { turn: turnResult!, credentialLent, credentialRevoked }
  }

  /**
   * The host's root state as the host reports it now, or undefined when it does not answer or answers with something
   * that has no agent list. A missing list must never be read as a list with no models.
   */
  private async rereadRoot(): Promise<HostRootSummary | undefined> {
    try {
      const result = await this.client.request('subscribe', { channel: ROOT_URI })
      const state: unknown = result?.snapshot?.state
      return isRecord(state) && Array.isArray(state.agents) ? summarizeRoot(state) : undefined
    } catch {
      return undefined
    }
  }

  /**
   * An empty token revokes. Each resource is asked separately so one failure cannot stop the rest, and none can take
   * longer than `ms`. The host's `{}` only says it received the request, so the host is then asked for its state until
   * it shows that it lists no model for the credential. A host listed none before the credential was offered, so that
   * is the evidence that it really let go, whatever the run found.
   */
  private async revoke(attempted: readonly CredentialNeed[], ms: number, wanted: readonly CredentialNeed[]): Promise<RevokeResult> {
    if (!attempted.length) return { ok: true }
    const deadline = Date.now() + ms
    const acknowledged = await Promise.all(
      attempted.map(async need => {
        const sent = await settle(
          Promise.resolve().then(() => this.client.request('authenticate', { channel: ROOT_URI, resource: need.resource, token: '' })),
          ms,
        )
        return sent.kind === 'done'
      }),
    )
    if (!acknowledged.every(Boolean)) return { ok: false, problem: 'not-acknowledged' }
    let looked = false
    for (;;) {
      const remaining = deadline - Date.now()
      // A connection that is gone cannot answer, so polling it would only run out the clock.
      if (remaining <= 0 || !this.usable) return { ok: false, problem: looked ? 'models-remain' : 'unverified' }
      const reread = await settle(this.rereadRoot(), remaining)
      if (reread.kind === 'done' && reread.value) {
        looked = true
        if (!this.listsModels(wanted, reread.value.agents)) return { ok: true }
      }
      await pause(Math.min(RECHECK_MS, Math.max(0, deadline - Date.now())))
    }
  }

  /** Closes the connection. It returns within the close wait even if the host never answers the close. Safe to call twice. */
  close(): Promise<void> {
    this.watch.stop()
    this.closing ??= boundedWait(this.client.shutdown(), this.closeWaitMs)
    return this.closing
  }
}
