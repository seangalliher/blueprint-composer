import { negotiateProtocolVersion } from '@microsoft/agent-host-protocol'
import { type AhpTransport, InMemoryTransport } from '@microsoft/agent-host-protocol/client'
import { type BrainReply, fakeModels, fakeRootState, HostBrain, type HostBrainOptions, type ReceivedAuthentication } from './host-brain.js'

export { fakeModels, fakeRootState, type ReceivedAuthentication }

export interface FakeSessionHandlers {
  /** Custom error to return for `createSession` or `createChat`. */
  createSessionError?: { code: number; message: string }
  createChatError?: { code: number; message: string }
  /** When true, `createSession` records creation but drops its reply (tests lost-ack cleanup). */
  dropCreateSessionReply?: boolean
  /** Delay before answering `createChat` (tests abort-during-setup). */
  createChatDelayMs?: number
  /** Delay before answering chat `subscribe` (tests timed-out subscription cleanup). */
  chatSubscribeDelayMs?: number
  /** Optional defaultChat URI advertised in session snapshots (models single-chat providers). */
  defaultChatUri?: string
  /** When true, session subscribe starts in `lifecycle: 'creating'` and asynchronously emits defaultChatChanged + session/ready. */
  asyncSessionInit?: { defaultChatUri: string; delayMs?: number }
  /** When set, session subscribe immediately returns `lifecycle: 'failed'` with this creationError message. */
  failedSessionSnapshot?: { message: string; defaultChatUri?: string }
  /** When true, `disposeSession` never answers (tests bounded cleanup). */
  hangDispose?: boolean
  /** Invoked when the client dispatches an action on a chat channel (`chat/turnStarted`, `chat/turnCancelled`, `chat/toolCallConfirmed`). */
  onDispatchAction?: (
    channel: string,
    action: Record<string, unknown>,
    emit: (action: Record<string, unknown>) => void,
  ) => void | Promise<void>
}

export interface FakeAgentHostOptions extends HostBrainOptions {
  /** Names advertised as host extensions in the handshake. */
  extensions?: readonly string[]
  /** Answers the handshake after this delay. */
  initializeDelayMs?: number
  /** Answers the handshake with this JSON-RPC error. */
  initializeError?: { code: number; message: string; data?: unknown }
  /** Claims this protocol version whatever the client offered. */
  claimVersion?: string
  /** Leaves the root state out of the handshake snapshots. */
  omitRootSnapshot?: boolean
  /** Announces these models, as an agent change, just before answering the handshake, as a host that is already signed in might. */
  announceBeforeHandshake?: readonly unknown[]
  /** Asks for a credential for this resource just after answering the handshake, as a host that starts out signed out might. */
  challengeAfterHandshake?: string
  /** Enables AHP session & turn RPCs (`createSession`, `createChat`, `dispatchAction`, `disposeSession`) for #21/#22/#23 tests. */
  sessions?: FakeSessionHandlers
}

/** The methods a fake host saw, so a test can prove a caller stayed read-only. */
export interface ReceivedCall {
  readonly method: string
  readonly channel: string | undefined
}

/**
 * An in-memory Agent Host Protocol server for tests. It answers the handshake, root subscriptions, ping and
 * `authenticate`, and refuses everything else the way a real host refuses an unknown method.
 */
export class FakeAgentHost {
  readonly client: AhpTransport
  readonly received: ReceivedCall[] = []
  readonly offered: string[][] = []
  readonly clientIds: string[] = []
  readonly createdSessions: Array<{ channel: string; provider?: string; workingDirectories?: string[] }> = []
  readonly disposedSessions: string[] = []
  readonly dispatchedActions: Array<{ channel: string; action: Record<string, unknown> }> = []
  private chatSeq = 100
  private readonly server: AhpTransport
  private readonly serving: Promise<void>
  private readonly sleeping = new Set<() => void>()
  private readonly brain: HostBrain
  private stopping = false
  private markLeft: () => void = () => undefined
  /** Resolves when the client closes its end of the connection, which is how a real host sees a client leave. */
  readonly clientLeft = new Promise<void>(resolve => {
    this.markLeft = resolve
  })

  constructor(private readonly options: FakeAgentHostOptions = {}) {
    const [client, server] = InMemoryTransport.pair()
    this.client = client
    this.server = server
    this.brain = new HostBrain(options, {
      notify: (method, params) => this.send({ jsonrpc: '2.0', method, params }),
      sleep: ms => this.sleep(ms),
      drop: () => void Promise.resolve(this.server.close()).catch(() => undefined),
      stopping: () => this.stopping,
    })
    this.serving = this.serve()
  }

  get methods(): string[] {
    return this.received.map(call => call.method)
  }

  /** Every `authenticate` call the host received, in order. An empty token is a revoke. */
  get authentications(): readonly ReceivedAuthentication[] {
    return this.brain.authentications
  }

  /** True while the host holds a credential it accepted and nobody revoked. */
  get holdsCredential(): boolean {
    return this.brain.signedIn
  }

  /** Signs the host in from outside, as another client would, and announces the models to everyone connected. */
  announceModels(models: readonly unknown[] = fakeModels): void {
    this.brain.announceModels(models)
  }

  /** Asks every connected client for a fresh credential for this resource now. */
  rejectNow(resource: string, reason: 'required' | 'expired'): void {
    this.brain.challenge(resource, reason)
  }

  async stop(): Promise<void> {
    this.stopping = true
    for (const wake of [...this.sleeping]) wake()
    await Promise.resolve(this.server.close())
    await this.serving
  }

  /** A delay that ends early when the host is stopped, so a long handshake delay never holds up a test. */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => {
      let timer: NodeJS.Timeout | undefined
      const wake = () => {
        clearTimeout(timer)
        this.sleeping.delete(wake)
        resolve()
      }
      timer = setTimeout(wake, ms)
      this.sleeping.add(wake)
    })
  }

  private async serve(): Promise<void> {
    for (;;) {
      let frame
      try {
        frame = await this.server.recv()
      } catch {
        break
      }
      if (!frame) break
      if (frame.kind !== 'text') continue
      let message: Record<string, unknown>
      try {
        message = JSON.parse(frame.text) as Record<string, unknown>
      } catch {
        continue
      }
      await this.handle(message)
    }
    if (!this.stopping) this.markLeft()
  }

  private send(message: Record<string, unknown>): void {
    try {
      void Promise.resolve(this.server.send(JSON.stringify(message))).catch(() => undefined)
    } catch {
      // The client left before the host had its say, as a client that gave up on a slow host does.
    }
  }

  private reply(id: unknown, body: BrainReply): void {
    this.send({ jsonrpc: '2.0', id, ...body })
  }

  private async handle(message: Record<string, unknown>): Promise<void> {
    const method = typeof message.method === 'string' ? message.method : ''
    const params = (typeof message.params === 'object' && message.params !== null ? message.params : {}) as Record<string, unknown>
    this.received.push({ method, channel: typeof params.channel === 'string' ? params.channel : undefined })
    if (method === 'dispatchAction' && this.options.sessions) {
      const channel = typeof params.channel === 'string' ? params.channel : ''
      const action = (typeof params.action === 'object' && params.action !== null ? params.action : {}) as Record<string, unknown>
      this.dispatchedActions.push({ channel, action })
      const emit = (serverAction: Record<string, unknown>) => {
        this.chatSeq += 1
        this.send({
          jsonrpc: '2.0',
          method: 'action',
          params: {
            channel,
            action: serverAction,
            serverSeq: this.chatSeq,
          },
        })
      }
      await this.options.sessions.onDispatchAction?.(channel, action, emit)
      return
    }
    if (message.id === undefined) return
    switch (method) {
      case 'initialize':
        return this.initialize(message.id, params)
      case 'ping':
        return this.reply(message.id, { result: {} })
      case 'subscribe': {
        if (!this.brain.answersSubscribe) return
        const channel = typeof params.channel === 'string' ? params.channel : 'ahp-root://'
        if (channel.startsWith('ahp-session:') && this.options.sessions) {
          if (this.options.sessions.failedSessionSnapshot) {
            const { message: errMessage, defaultChatUri } = this.options.sessions.failedSessionSnapshot
            return this.reply(message.id, {
              result: {
                snapshot: {
                  resource: channel,
                  state: {
                    lifecycle: 'failed',
                    creationError: { errorType: 'session_init', message: errMessage },
                    ...(defaultChatUri ? { defaultChat: defaultChatUri } : {}),
                  },
                  fromSeq: this.chatSeq,
                },
              },
            })
          }
          if (this.options.sessions.asyncSessionInit) {
            const { defaultChatUri, delayMs = 15 } = this.options.sessions.asyncSessionInit
            this.reply(message.id, { result: { snapshot: { resource: channel, state: { lifecycle: 'creating' }, fromSeq: this.chatSeq } } })
            void this.sleep(delayMs).then(() => {
              if (this.stopping) return
              this.chatSeq += 1
              this.send({ jsonrpc: '2.0', method: 'action', params: { channel, action: { type: 'session/defaultChatChanged', defaultChat: defaultChatUri }, serverSeq: this.chatSeq } })
              this.chatSeq += 1
              this.send({ jsonrpc: '2.0', method: 'action', params: { channel, action: { type: 'session/ready' }, serverSeq: this.chatSeq } })
            })
            return
          }
          const state = this.options.sessions.defaultChatUri
            ? { lifecycle: 'ready', defaultChat: this.options.sessions.defaultChatUri }
            : { lifecycle: 'ready' }
          return this.reply(message.id, { result: { snapshot: { resource: channel, state, fromSeq: this.chatSeq } } })
        }
        if (channel.startsWith('ahp-chat:') && this.options.sessions) {
          if (this.options.sessions.chatSubscribeDelayMs) await this.sleep(this.options.sessions.chatSubscribeDelayMs)
          return this.reply(message.id, { result: { snapshot: { resource: channel, state: { turns: [] }, fromSeq: this.chatSeq } } })
        }
        return this.reply(message.id, { result: { snapshot: { resource: channel, state: this.brain.snapshotState(), fromSeq: this.brain.serverSeq } } })
      }
      case 'authenticate': {
        const answer = this.brain.authenticate(params)
        if (answer) this.reply(message.id, answer)
        return
      }
      case 'createSession': {
        if (!this.options.sessions) return this.reply(message.id, { error: { code: -32601, message: `Unknown method ${method}` } })
        if (this.options.sessions.createSessionError) return this.reply(message.id, { error: this.options.sessions.createSessionError })
        this.createdSessions.push({
          channel: String(params.channel ?? ''),
          provider: typeof params.provider === 'string' ? params.provider : undefined,
          workingDirectories: Array.isArray(params.workingDirectories) ? params.workingDirectories.map(String) : undefined,
        })
        if (this.options.sessions.dropCreateSessionReply) return
        return this.reply(message.id, { result: null })
      }
      case 'createChat': {
        if (!this.options.sessions) return this.reply(message.id, { error: { code: -32601, message: `Unknown method ${method}` } })
        if (this.options.sessions.createChatDelayMs) await this.sleep(this.options.sessions.createChatDelayMs)
        if (this.options.sessions.createChatError) return this.reply(message.id, { error: this.options.sessions.createChatError })
        return this.reply(message.id, { result: null })
      }
      case 'disposeSession': {
        if (!this.options.sessions) return this.reply(message.id, { error: { code: -32601, message: `Unknown method ${method}` } })
        this.disposedSessions.push(String(params.channel ?? ''))
        if (this.options.sessions.hangDispose) return
        return this.reply(message.id, { result: null })
      }
      default:
        return this.reply(message.id, { error: { code: -32601, message: `Unknown method ${method}` } })
    }
  }

  private async initialize(id: unknown, params: Record<string, unknown>): Promise<void> {
    const offered = Array.isArray(params.protocolVersions) ? params.protocolVersions.filter((version): version is string => typeof version === 'string') : []
    this.offered.push(offered)
    if (typeof params.clientId === 'string') this.clientIds.push(params.clientId)
    if (this.options.initializeDelayMs) await this.sleep(this.options.initializeDelayMs)
    if (this.options.initializeError) return this.reply(id, { error: this.options.initializeError })
    const version = this.options.claimVersion ?? negotiateProtocolVersion(offered)
    if (!version) return this.reply(id, { error: { code: -32005, message: 'Unsupported protocol version', data: { supportedVersions: ['1.0.0', '0.9.0'] } } })
    const snapshots = this.options.omitRootSnapshot ? [] : [{ resource: 'ahp-root://', state: this.brain.rootState, fromSeq: 5 }]
    const meta = Object.fromEntries((this.options.extensions ?? []).map(name => [name, true]))
    if (this.options.announceBeforeHandshake) this.brain.announceAgents(this.brain.rootWith(this.options.announceBeforeHandshake))
    this.reply(id, { result: { protocolVersion: version, serverSeq: 5, defaultDirectory: 'file:///home/test', _meta: meta, snapshots } })
    if (this.options.challengeAfterHandshake) this.brain.challenge(this.options.challengeAfterHandshake, 'required')
  }
}
