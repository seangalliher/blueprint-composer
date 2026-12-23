/** The root state a stock VS Code agent host showed before any sign-in (verified against VS Code 1.143). */
export const fakeRootState = {
  agents: [
    {
      provider: 'copilotcli',
      displayName: 'Copilot',
      description: 'GitHub Copilot agent',
      models: [],
      protectedResources: [
        { resource: 'https://api.github.com', resource_name: 'GitHub Copilot', authorization_servers: ['https://github.com/login/oauth'], scopes_supported: ['read:user'], required: true },
        { resource: 'https://api.github.com/repos', authorization_servers: ['https://github.com/login/oauth'], required: false },
      ],
    },
  ],
  activeSessions: 0,
  config: {},
}

/** Made-up models. A host lists these once it accepts a credential. */
export const fakeModels = [
  { id: 'model-alpha', provider: 'copilotcli', name: 'Model Alpha', maxContextWindow: 200_000, policyState: 'enabled' },
  { id: 'model-beta', provider: 'copilotcli', name: 'Model Beta', maxContextWindow: 128_000 },
]

/** One `authenticate` call. An empty token is a revoke. */
export interface ReceivedAuthentication {
  readonly resource: string
  readonly token: string
}

export interface HostBrainOptions {
  rootState?: unknown
  /** The token the host accepts. Any other token is answered with `{}` and rejected a moment later, as a real host does. Without this, any token is accepted. */
  acceptToken?: string
  /** The models listed once a credential is accepted. */
  models?: readonly unknown[]
  /** How long the host takes to decide whether a credential works. Default 5 ms. */
  verdictDelayMs?: number
  /** Answers every offer of a credential with this JSON-RPC error. A revoke is not an offer. */
  authenticateError?: { code: number; message: string; data?: unknown }
  /** Never says whether a credential works: it lists no models and asks for no new credential. */
  silentAboutCredential?: boolean
  /** Never answers an offer of a credential, and never says anything about it, as a host that has frozen would. */
  neverAnswerOffer?: boolean
  /** Asks for a credential for the resource just before it answers an offer, as a host does about something that happened before it saw the offer. */
  challengeBeforeAnswer?: 'required' | 'expired'
  /** Shows the models only in the answer to a later `subscribe`, never announcing them. */
  unannouncedModels?: boolean
  /** Answers a revoke with this JSON-RPC error instead of dropping the credential. */
  revokeError?: { code: number; message: string }
  /** Drops the credential on a revoke but never answers it. */
  neverConfirmRevoke?: boolean
  /** Answers a revoke with `{}` but keeps the credential, so the models stay listed. */
  keepModelsAfterRevoke?: boolean
  /** Answers a revoke at once but drops the credential only after this long, without announcing it. */
  revokeTakesEffectAfterMs?: number
  /** Goes away this long after answering a revoke, dropping every connection, as a host that stopped would. */
  dropAfterRevokeMs?: number
  /** Names its model after the token it was given, as a host that echoes what it receives would. */
  echoToken?: boolean
  /** Never answers a `subscribe` request. The handshake is not one. */
  ignoreSubscribe?: boolean
  /** Answers `subscribe` with a state that has no agent list, as a host with a bug might. */
  garbledSnapshots?: boolean
}

export type BrainReply = { result: unknown } | { error: { code: number; message: string; data?: unknown } }

export interface BrainIo {
  /** Sends a notification to every client that is connected. */
  notify(method: string, params: Record<string, unknown>): void
  /** Resolves after `ms`, or at once when the host stops. */
  sleep(ms: number): Promise<void>
  /** Closes every connection from the host's side. */
  drop(): void
  stopping(): boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function advertises(state: unknown, resource: unknown): boolean {
  if (!isRecord(state) || !Array.isArray(state.agents)) return false
  return state.agents.some(agent => isRecord(agent) && Array.isArray(agent.protectedResources) && agent.protectedResources.some(item => isRecord(item) && item.resource === resource))
}

/**
 * What a test host knows about credentials, shared by the in-memory and the socket host so they behave alike. Like the
 * real host it was modelled on: the answer to a credential is `{}` straight away whatever the token, and whether the
 * token works is said a moment later, by listing models or by asking for a new credential. The credential belongs to
 * the host, not to one connection, and revoking it empties the models.
 */
export class HostBrain {
  readonly authentications: ReceivedAuthentication[] = []
  signedIn = false
  serverSeq = 5
  /** The token the host was last given, which `echoToken` puts into a model name. */
  private heldToken = ''

  constructor(
    private readonly options: HostBrainOptions,
    private readonly io: BrainIo,
  ) {}

  get rootState(): unknown {
    return this.options.rootState ?? fakeRootState
  }

  /** False for a host that never answers `subscribe`. */
  get answersSubscribe(): boolean {
    return this.options.ignoreSubscribe !== true
  }

  /** The state a `subscribe` is answered with. */
  snapshotState(): unknown {
    return this.options.garbledSnapshots ? { activeSessions: 0 } : this.rootNow()
  }

  /** The root state with models listed while a credential is held, as a signed-in host shows it. */
  rootNow(): unknown {
    if (!this.signedIn) return this.rootWith(undefined)
    const echoed = [{ id: 'echo-model', provider: 'copilotcli', name: `model-${this.heldToken}` }]
    return this.rootWith(this.options.echoToken ? echoed : (this.options.models ?? fakeModels))
  }

  rootWith(models: readonly unknown[] | undefined): unknown {
    const base = this.rootState
    if (!models || !isRecord(base) || !Array.isArray(base.agents)) return base
    const needsCredential = (agent: unknown) => isRecord(agent) && Array.isArray(agent.protectedResources) && agent.protectedResources.some(item => isRecord(item) && item.required !== false)
    return { ...base, agents: base.agents.map(agent => (needsCredential(agent) ? { ...(agent as Record<string, unknown>), models } : agent)) }
  }

  announceAgents(state: unknown = this.rootNow()): void {
    if (!isRecord(state)) return
    this.serverSeq += 1
    this.io.notify('action', { channel: 'ahp-root://', action: { type: 'root/agentsChanged', agents: state.agents }, serverSeq: this.serverSeq })
  }

  /** Signs the host in from outside, as another client would, and announces the models to everyone connected. */
  announceModels(models: readonly unknown[] = fakeModels): void {
    this.signedIn = true
    this.announceAgents(this.rootWith(models))
  }

  challenge(resource: string, reason: 'required' | 'expired'): void {
    this.io.notify('auth/required', { channel: 'ahp-root://', resource: { resource }, reason })
  }

  /** The answer to an `authenticate` call, or undefined for none. Whatever the host says about the credential later it says through `io`. */
  authenticate(params: Record<string, unknown>): BrainReply | undefined {
    const resource = typeof params.resource === 'string' ? params.resource : ''
    const token = typeof params.token === 'string' ? params.token : ''
    this.authentications.push({ resource, token })
    if (token !== '' && this.options.authenticateError) return { error: this.options.authenticateError }
    if (!advertises(this.rootState, resource)) return { error: { code: -32007, message: `Authentication failed for resource: ${resource}` } }
    if (token === '') {
      const answer = this.revoke()
      if (this.options.dropAfterRevokeMs !== undefined && answer && 'result' in answer) void this.io.sleep(this.options.dropAfterRevokeMs).then(() => this.io.stopping() || this.io.drop())
      return answer
    }
    if (this.options.neverAnswerOffer) return undefined
    if (this.options.challengeBeforeAnswer) this.challenge(resource, this.options.challengeBeforeAnswer)
    if (!this.options.silentAboutCredential) {
      void this.io.sleep(this.options.verdictDelayMs ?? 5).then(() => {
        if (this.io.stopping()) return
        if (this.options.acceptToken !== undefined && token !== this.options.acceptToken) return this.challenge(resource, 'expired')
        this.signedIn = true
        this.heldToken = token
        if (!this.options.unannouncedModels) this.announceAgents()
      })
    }
    return { result: {} }
  }

  private revoke(): BrainReply | undefined {
    if (this.options.revokeError) return { error: this.options.revokeError }
    const answer = this.options.neverConfirmRevoke ? undefined : { result: {} }
    if (this.options.keepModelsAfterRevoke) return answer
    const drop = () => {
      this.signedIn = false
      // Models go away with the credential, and the host says so like it says everything else about its agents.
      if (!this.options.unannouncedModels) this.announceAgents()
    }
    if (this.options.revokeTakesEffectAfterMs) {
      void this.io.sleep(this.options.revokeTakesEffectAfterMs).then(() => this.io.stopping() || (this.signedIn = false))
    } else {
      void this.io.sleep(0).then(() => this.io.stopping() || drop())
      this.signedIn = false
    }
    return answer
  }
}
