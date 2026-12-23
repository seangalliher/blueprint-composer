import type { Subscription, SubscriptionEvent } from '@microsoft/agent-host-protocol/client'
import { type HostAgentSummary, isRecord, summarizeAgents } from './root.js'

const MAX_CHALLENGES = 20
const MAX_RESOURCE_LENGTH = 2048

/** Two spellings of one address, such as a missing trailing slash, must count as the same resource. */
function identify(resource: string): string {
  try {
    return new URL(resource).href
  } catch {
    return resource
  }
}

/** How a wait on the watcher ended. */
export type WaitResult = 'done' | 'ended' | 'timeout' | 'aborted'

/**
 * Follows what a host says about its agents after the handshake: the agent list when it changes, and a request for a
 * fresh credential. A host that is handed a credential does not say whether it works in the answer. It says so a moment
 * later, with one of these two, so the answer alone can never be taken as proof that a credential is good.
 *
 * It starts before the handshake so nothing the host says early is lost. It keeps only summaries, never the host's own
 * objects, and it never sees a credential.
 */
export class RootWatch {
  #agents: readonly HostAgentSummary[] | undefined
  readonly #challenged = new Set<string>()
  #agentChanges = 0
  #credentialRequests = 0
  #ended = false
  readonly #listeners = new Set<() => void>()

  private constructor(private readonly subscription: Subscription) {}

  static start(subscription: Subscription): RootWatch {
    const watch = new RootWatch(subscription)
    void watch.#follow()
    return watch
  }

  /** The agent list from the latest change the host announced, or undefined when it has announced none. */
  get agents(): readonly HostAgentSummary[] | undefined {
    return this.#agents
  }

  /** How many times the host announced that its agents changed, and how many times it asked for a credential. Informational. */
  get announcements(): { readonly agentChanges: number; readonly credentialRequests: number } {
    return { agentChanges: this.#agentChanges, credentialRequests: this.#credentialRequests }
  }

  /** True once the host asked for a fresh credential for this resource. */
  challenged(resource: string): boolean {
    return this.#challenged.has(identify(resource))
  }

  /**
   * Forgets what the host asked for this resource until now. A host speaks to a client in order, so every request it made
   * before it took a credential has arrived by the time it answers the credential. Frames reach this side a turn of the
   * event loop apart (see `WellFormedFrames`), so forgetting at that moment leaves only what the credential itself provoked.
   */
  forgetChallenge(resource: string): void {
    this.#challenged.delete(identify(resource))
  }

  /** Waits until `done` is true, the connection ends, `ms` pass or `signal` is aborted. */
  waitFor(done: () => boolean, ms: number, signal?: AbortSignal): Promise<WaitResult> {
    return new Promise(resolve => {
      let timer: NodeJS.Timeout | undefined
      const finish = (result: WaitResult) => {
        clearTimeout(timer)
        this.#listeners.delete(check)
        signal?.removeEventListener('abort', stop)
        resolve(result)
      }
      const stop = () => finish('aborted')
      const check = () => {
        if (done()) finish('done')
        else if (this.#ended) finish('ended')
      }
      timer = setTimeout(() => finish('timeout'), Math.max(0, ms))
      timer.unref()
      this.#listeners.add(check)
      signal?.addEventListener('abort', stop, { once: true })
      // A condition that already holds wins over an abort, so a verdict the host already gave is never thrown away.
      check()
      if (signal?.aborted) finish('aborted')
    })
  }

  stop(): void {
    void this.subscription.close().catch(() => undefined)
  }

  async #follow(): Promise<void> {
    try {
      for await (const event of this.subscription) this.#apply(event)
    } catch {
      // The stream ends with the connection. How it ended does not matter here.
    }
    this.#ended = true
    this.#notify()
  }

  #apply(event: SubscriptionEvent): void {
    try {
      if (event.type === 'authRequired') {
        this.#credentialRequests += 1
        const resource = isRecord(event.params) && isRecord(event.params.resource) ? event.params.resource.resource : undefined
        if (typeof resource === 'string' && resource.length <= MAX_RESOURCE_LENGTH) {
          const id = identify(resource)
          if (this.#challenged.has(id) || this.#challenged.size < MAX_CHALLENGES) this.#challenged.add(id)
        }
      } else if (event.type === 'action') {
        const action = isRecord(event.params) ? event.params.action : undefined
        // The action type is spelled out because the protocol package declares its action names as a const enum.
        if (isRecord(action) && action.type === 'root/agentsChanged') {
          this.#agentChanges += 1
          this.#agents = summarizeAgents(action.agents)
        }
      }
    } catch {
      return
    }
    this.#notify()
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) listener()
  }
}
