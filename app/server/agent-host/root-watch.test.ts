import { getEventListeners } from 'node:events'
import type { Subscription } from '@microsoft/agent-host-protocol/client'
import { describe, expect, it } from 'vitest'
import { RootWatch } from './root-watch.js'

/** A subscription the test drives by hand, so each event arrives exactly when the test says. */
class Feed {
  closed = 0
  private readonly queue: IteratorResult<unknown>[] = []
  private waiting: ((result: IteratorResult<unknown>) => void) | undefined
  private failure: Error | undefined

  push(event: unknown): void {
    this.deliver({ done: false, value: event })
  }

  end(): void {
    this.deliver({ done: true, value: undefined })
  }

  fail(error: Error): void {
    this.failure = error
    this.deliver({ done: true, value: undefined })
  }

  next(): Promise<IteratorResult<unknown>> {
    if (this.failure) return Promise.reject(this.failure)
    const ready = this.queue.shift()
    return ready ? Promise.resolve(ready) : new Promise(resolve => (this.waiting = resolve))
  }

  return(): Promise<IteratorResult<unknown>> {
    this.end()
    return Promise.resolve({ done: true, value: undefined })
  }

  close(): Promise<void> {
    this.closed += 1
    this.end()
    return Promise.resolve()
  }

  [Symbol.asyncIterator](): this {
    return this
  }

  private deliver(result: IteratorResult<unknown>): void {
    const waiting = this.waiting
    if (waiting) {
      this.waiting = undefined
      waiting(result)
    } else {
      this.queue.push(result)
    }
  }
}

const start = () => {
  const feed = new Feed()
  const watch = RootWatch.start(feed as unknown as Subscription)
  return { feed, watch }
}

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 10))
const agentsChanged = (agents: unknown) => ({ type: 'action', params: { channel: 'ahp-root://', action: { type: 'root/agentsChanged', agents }, serverSeq: 6 } })
const authRequired = (resource: unknown) => ({ type: 'authRequired', params: { channel: 'ahp-root://', resource: { resource }, reason: 'expired' } })

describe('watching the root of a host', () => {
  it('keeps a summary of the agents the host announces, and counts the announcements', async () => {
    const { feed, watch } = start()
    expect(watch.agents).toBeUndefined()
    feed.push(agentsChanged([{ provider: 'copilotcli', displayName: 'Copilot', models: [{ id: 'm1', name: 'M1' }], _meta: { secret: 'ignored' } }]))
    await settle()
    expect(watch.agents).toEqual([{ provider: 'copilotcli', displayName: 'Copilot', modelCount: 1, models: [{ id: 'm1', name: 'M1' }], authentication: [] }])
    expect(watch.announcements).toEqual({ agentChanges: 1, credentialRequests: 0 })
    feed.push(agentsChanged([]))
    await settle()
    expect(watch.agents).toEqual([])
  })

  it('ignores every other action', async () => {
    const { feed, watch } = start()
    feed.push({ type: 'action', params: { channel: 'ahp-root://', action: { type: 'root/configChanged', config: {} }, serverSeq: 7 } })
    feed.push({ type: 'action', params: { channel: 'ahp-root://', action: { type: 'root/activeSessionsChanged', activeSessions: 3 }, serverSeq: 8 } })
    feed.push({ type: 'sessionAdded', params: { channel: 'ahp-root://' } })
    await settle()
    expect(watch.agents).toBeUndefined()
    expect(watch.announcements).toEqual({ agentChanges: 0, credentialRequests: 0 })
  })

  it('remembers which resource the host asked a fresh credential for, and counts a spelling variant as the same one', async () => {
    const { feed, watch } = start()
    expect(watch.challenged('https://api.github.com')).toBe(false)
    feed.push(authRequired('https://api.github.com'))
    await settle()
    expect(watch.challenged('https://api.github.com')).toBe(true)
    expect(watch.challenged('https://api.github.com/')).toBe(true)
    expect(watch.challenged('https://api.github.com/repos')).toBe(false)
    expect(watch.challenged('https://other.example')).toBe(false)
    expect(watch.announcements.credentialRequests).toBe(1)
  })

  it('forgets what the host asked for one resource, and only that resource', async () => {
    const { feed, watch } = start()
    feed.push(authRequired('https://api.github.com'))
    feed.push(authRequired('https://api.github.com/repos'))
    await settle()
    watch.forgetChallenge('https://api.github.com/')
    expect(watch.challenged('https://api.github.com')).toBe(false)
    expect(watch.challenged('https://api.github.com/repos')).toBe(true)
    feed.push(authRequired('https://api.github.com'))
    await settle()
    expect(watch.challenged('https://api.github.com')).toBe(true)
    watch.forgetChallenge('https://never-asked.example')
    expect(watch.challenged('https://api.github.com/repos')).toBe(true)
  })

  it('shrugs off anything malformed and keeps listening', async () => {
    const { feed, watch } = start()
    const odd: unknown[] = [
      null,
      7,
      'text',
      {},
      { type: 'action' },
      { type: 'action', params: null },
      { type: 'action', params: { action: 'root/agentsChanged' } },
      { type: 'action', params: { action: { type: 'root/agentsChanged', agents: 'many' } } },
      { type: 'authRequired' },
      { type: 'authRequired', params: null },
      { type: 'authRequired', params: { resource: 7 } },
      { type: 'authRequired', params: { resource: { resource: 7 } } },
      authRequired('x'.repeat(5000)),
    ]
    for (const event of odd) feed.push(event)
    feed.push(agentsChanged([{ provider: 'after', models: [] }]))
    await settle()
    expect(watch.agents?.map(agent => agent.provider)).toEqual(['after'])
    expect(watch.challenged('x'.repeat(5000))).toBe(false)
  })

  it('bounds how many distinct requests it remembers', async () => {
    const { feed, watch } = start()
    for (let index = 0; index < 200; index += 1) feed.push(authRequired(`https://r${index}.example`))
    await settle()
    expect(watch.announcements.credentialRequests).toBe(200)
    const remembered = Array.from({ length: 200 }, (_, index) => watch.challenged(`https://r${index}.example`)).filter(Boolean)
    expect(remembered).toHaveLength(20)
  })

  it('closes its subscription when stopped, and survives a close that fails', () => {
    const { feed, watch } = start()
    watch.stop()
    expect(feed.closed).toBe(1)
    const failing = { close: () => Promise.reject(new Error('already closed')), [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => undefined) }) }
    expect(() => RootWatch.start(failing as unknown as Subscription).stop()).not.toThrow()
  })
})

describe('waiting on the root of a host', () => {
  it('is done at once when the condition already holds', async () => {
    const { watch } = start()
    expect(await watch.waitFor(() => true, 1000)).toBe('done')
  })

  it('is done as soon as an announcement makes the condition true', async () => {
    const { feed, watch } = start()
    const waiting = watch.waitFor(() => watch.agents?.some(agent => agent.modelCount > 0) === true, 5000)
    await settle()
    feed.push(agentsChanged([{ provider: 'a', models: [{ id: 'm' }] }]))
    expect(await waiting).toBe('done')
  })

  it('is done as soon as the host asks for a credential, when that is what is waited for', async () => {
    const { feed, watch } = start()
    const waiting = watch.waitFor(() => watch.challenged('https://api.github.com'), 5000)
    feed.push(authRequired('https://api.github.com'))
    expect(await waiting).toBe('done')
  })

  it('gives up after the time allowed', async () => {
    const { watch } = start()
    const started = Date.now()
    expect(await watch.waitFor(() => false, 40)).toBe('timeout')
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('says the connection ended instead of waiting out the time, however it ended', async () => {
    const ended = start()
    const waiting = ended.watch.waitFor(() => false, 10_000)
    ended.feed.end()
    expect(await waiting).toBe('ended')
    // Asking again after the end answers at once.
    expect(await ended.watch.waitFor(() => false, 10_000)).toBe('ended')

    const broken = start()
    const waitingOnBroken = broken.watch.waitFor(() => false, 10_000)
    broken.feed.fail(new Error('socket reset'))
    expect(await waitingOnBroken).toBe('ended')
  })

  it('prefers the condition over the end of the connection', async () => {
    const { feed, watch } = start()
    feed.end()
    await settle()
    expect(await watch.waitFor(() => true, 1000)).toBe('done')
  })

  it('stops waiting at once when told to, instead of waiting out the time', async () => {
    const { watch } = start()
    const controller = new AbortController()
    const started = Date.now()
    const waiting = watch.waitFor(() => false, 10_000, controller.signal)
    await settle()
    controller.abort()
    expect(await waiting).toBe('aborted')
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('answers at once when it is told to stop before it starts', async () => {
    const { watch } = start()
    expect(await watch.waitFor(() => false, 10_000, AbortSignal.abort())).toBe('aborted')
  })

  it('keeps a verdict the host already gave over a request to stop', async () => {
    const { watch } = start()
    expect(await watch.waitFor(() => true, 10_000, AbortSignal.abort())).toBe('done')
  })

  it('leaves nothing listening on the signal once it has finished, however it finished', async () => {
    const { feed, watch } = start()
    const controller = new AbortController()
    const listeners = () => getEventListeners(controller.signal, 'abort').length
    expect(await watch.waitFor(() => true, 1000, controller.signal)).toBe('done')
    expect(listeners()).toBe(0)
    expect(await watch.waitFor(() => false, 20, controller.signal)).toBe('timeout')
    expect(listeners()).toBe(0)
    const waiting = watch.waitFor(() => false, 5000, controller.signal)
    expect(listeners()).toBe(1)
    feed.end()
    expect(await waiting).toBe('ended')
    expect(listeners()).toBe(0)
  })
})
