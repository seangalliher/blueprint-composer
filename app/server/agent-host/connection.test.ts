import { SUPPORTED_PROTOCOL_VERSIONS } from '@microsoft/agent-host-protocol'
import type { AhpTransport } from '@microsoft/agent-host-protocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { AgentHostConnection, explicitTarget } from './connection.js'
import { FakeAgentHost } from './fake-host.js'

const TOKEN = 'tok-3c9e7b10-do-not-print'
const endpoint = { type: 'tcp', host: '127.0.0.1', port: 54379 } as const
const readOnlyMethods = new Set(['initialize', 'subscribe', 'unsubscribe', 'ping'])
const writeMethods = ['authenticate', 'createSession', 'createChat', 'dispatchAction', 'disposeSession']

const hosts: FakeAgentHost[] = []
const fake = (options?: ConstructorParameters<typeof FakeAgentHost>[0]) => {
  const host = new FakeAgentHost(options)
  hosts.push(host)
  return host
}
afterEach(async () => {
  await Promise.all(hosts.splice(0).map(host => host.stop()))
})

const rejection = async (work: Promise<unknown>): Promise<DetailedApiError> => {
  try {
    await work
  } catch (error) {
    if (error instanceof DetailedApiError) return error
    throw error
  }
  throw new Error('Expected the call to be rejected.')
}

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** 'left' when the host saw the client close its end within the wait, 'connected' when it did not. */
const clientLeaves = (host: FakeAgentHost, ms = 500) => Promise.race([host.clientLeft.then(() => 'left' as const), delay(ms).then(() => 'connected' as const)])

/** A transport that connects but never answers anything, and whose close never completes, like a suspended host. */
const frozenTransport = () => {
  const state = { closeCalls: 0 }
  const transport: AhpTransport = {
    send: () => undefined,
    recv: () => new Promise(() => undefined),
    close: () => {
      state.closeCalls += 1
      return new Promise<void>(() => undefined)
    },
  }
  return { transport, state }
}

describe('attaching to a host', () => {
  it('performs the handshake and reads the root state, and sends nothing that could write', async () => {
    const host = fake({ extensions: ['vscode.agentHost', 'vscode.importSession'] })
    const urls: string[] = []
    const connection = await AgentHostConnection.open(explicitTarget(endpoint, TOKEN), { connectTransport: async url => (urls.push(url), host.client) })
    expect(connection.protocolVersion).toBe('1.0.0')
    expect(connection.root.agents[0]).toMatchObject({ provider: 'copilotcli', displayName: 'Copilot', modelCount: 0 })
    expect(connection.extensions).toEqual(['vscode.agentHost', 'vscode.importSession'])
    expect(host.offered).toEqual([[...SUPPORTED_PROTOCOL_VERSIONS]])
    expect(host.clientIds[0]).toMatch(/^process-blueprint-composer-/)
    expect(urls).toEqual([`ws://127.0.0.1:54379/?tkn=${TOKEN}`])
    expect(host.methods.every(method => readOnlyMethods.has(method)), host.methods.join()).toBe(true)
    for (const method of writeMethods) expect(host.methods).not.toContain(method)
    await connection.close()
  })

  it('connects without a token when the host publishes none', async () => {
    const host = fake()
    const urls: string[] = []
    const connection = await AgentHostConnection.open(explicitTarget(endpoint), { connectTransport: async url => (urls.push(url), host.client) })
    expect(urls).toEqual(['ws://127.0.0.1:54379/'])
    await connection.close()
  })

  it('closes its end of the connection, which is how the host sees the client leave', async () => {
    const host = fake()
    const connection = await AgentHostConnection.open(explicitTarget(endpoint, TOKEN), { connectTransport: async () => host.client })
    expect(await clientLeaves(host, 100)).toBe('connected')
    await connection.close()
    expect(await clientLeaves(host)).toBe('left')
  })

  it('can be closed twice and returns the same work', async () => {
    const host = fake()
    const connection = await AgentHostConnection.open(explicitTarget(endpoint, TOKEN), { connectTransport: async () => host.client })
    const first = connection.close()
    expect(connection.close()).toBe(first)
    await first
    await expect(connection.close()).resolves.toBeUndefined()
  })

  it('refuses a non-loopback or non-TCP endpoint before connecting anywhere', async () => {
    let attempts = 0
    const connectTransport = async () => {
      attempts += 1
      return fake().client
    }
    for (const target of [
      explicitTarget({ type: 'tcp', host: '10.0.0.5', port: 9 }, TOKEN),
      explicitTarget({ type: 'tcp', host: '[::1', port: 9 }, TOKEN),
      explicitTarget({ type: 'tcp', host: '127.0.0.08', port: 9 }, TOKEN),
      { endpoint: { type: 'socket', path: '\\\\.\\pipe\\vscode-agent-host-x' } as const, withToken: <T>(reveal: (token: string | undefined) => T) => reveal(TOKEN) },
    ]) {
      const error = await rejection(AgentHostConnection.open(target, { connectTransport }))
      expect(error.code).toBe('AGENT_HOST_ENDPOINT_REFUSED')
      expect(error.detail).not.toContain(TOKEN)
    }
    expect(attempts).toBe(0)
  })

  it('never lets the token reach an error, even when the transport puts the address in its message', async () => {
    const error = await rejection(
      AgentHostConnection.open(explicitTarget(endpoint, TOKEN), {
        connectTransport: async url => {
          throw new Error(`connect ECONNREFUSED ${url}`)
        },
      }),
    )
    expect(error.code).toBe('AGENT_HOST_UNREACHABLE')
    for (const text of [error.message, error.detail, JSON.stringify(error), String(error.stack?.split('\n')[0])]) expect(text).not.toContain(TOKEN)
  })

  it('reports a host that speaks no offered protocol version', async () => {
    const refusing = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { connectTransport: async () => fake({ initializeError: { code: -32005, message: 'Unsupported', data: { supportedVersions: ['9.0.0'] } } }).client }))
    expect(refusing.code).toBe('AGENT_HOST_PROTOCOL_UNSUPPORTED')
    const claiming = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { connectTransport: async () => fake({ claimVersion: '7.0.0' }).client }))
    expect(claiming.code).toBe('AGENT_HOST_PROTOCOL_UNSUPPORTED')
    expect(claiming.detail).toContain('7.0.0')
  })

  it('reports a host that sends no root state', async () => {
    const error = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { connectTransport: async () => fake({ omitRootSnapshot: true }).client }))
    expect(error.code).toBe('AGENT_HOST_PROTOCOL_UNSUPPORTED')
  })

  it('maps any other handshake error to an unreachable host without repeating the host message', async () => {
    const error = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { connectTransport: async () => fake({ initializeError: { code: -32000, message: 'secret-detail-from-host' } }).client }))
    expect(error.code).toBe('AGENT_HOST_UNREACHABLE')
    expect(error.detail).toContain('-32000')
    expect(error.detail).not.toContain('secret-detail-from-host')
  })

  it('shows a handshake error code only when the host really sent a number', async () => {
    for (const code of ['\u001b]0;PWNED\u0007', 'x'.repeat(5_000_000), 1.5, null]) {
      const error = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { timeoutMs: 1000, connectTransport: async () => fake({ initializeError: { code: code as unknown as number, message: 'm' } }).client }))
      expect(error.code, String(code).slice(0, 10)).toBe('AGENT_HOST_UNREACHABLE')
      expect(error.detail).toBe('The host answered the handshake with error invalid.')
    }
  })
})

describe('time limits', () => {
  it('times out a handshake that never completes, and the client really leaves', async () => {
    const host = fake({ initializeDelayMs: 400 })
    const error = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { timeoutMs: 40, connectTransport: async () => host.client }))
    expect(error.code).toBe('AGENT_HOST_TIMEOUT')
    expect(await clientLeaves(host)).toBe('left')
  })

  it('shares one budget between connecting and the handshake', async () => {
    const host = fake({ initializeDelayMs: 10_000 })
    const error = await rejection(
      AgentHostConnection.open(explicitTarget(endpoint), {
        timeoutMs: 1500,
        connectTransport: async () => {
          await delay(500)
          return host.client
        },
      }),
    )
    expect(error.code).toBe('AGENT_HOST_TIMEOUT')
    // The handshake was given what connecting left over. A fresh budget would have said 1500 ms here.
    const waited = Number(/initialize timed out after (\d+) ms/.exec(error.detail)?.[1])
    expect(waited).toBeGreaterThan(0)
    expect(waited).toBeLessThanOrEqual(1100)
  })

  it('abandons a connection that never opens, tells it to stop, and closes one that opens too late', async () => {
    let release: (transport: AhpTransport) => void = () => undefined
    let closed = false
    let signal: AbortSignal | undefined
    const late: AhpTransport = { send: () => undefined, recv: async () => null, close: () => void (closed = true) }
    const error = await rejection(
      AgentHostConnection.open(explicitTarget(endpoint), {
        timeoutMs: 30,
        connectTransport: (_url, abandon) => {
          signal = abandon
          return new Promise<AhpTransport>(resolve => (release = resolve))
        },
      }),
    )
    expect(error.code).toBe('AGENT_HOST_TIMEOUT')
    expect(signal?.aborted).toBe(true)
    release(late)
    await delay(20)
    expect(closed).toBe(true)
  })

  it('does not leak a rejection when a connection fails after the deadline', async () => {
    const unhandled: unknown[] = []
    const record = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', record)
    try {
      let fail: (error: Error) => void = () => undefined
      const error = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { timeoutMs: 20, connectTransport: () => new Promise<AhpTransport>((_, reject) => (fail = reject)) }))
      expect(error.code).toBe('AGENT_HOST_TIMEOUT')
      fail(new Error('late failure'))
      await delay(30)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', record)
    }
  })

  it('does not wait on a host that never finishes closing while a handshake fails', async () => {
    const { transport, state } = frozenTransport()
    const started = Date.now()
    const error = await rejection(AgentHostConnection.open(explicitTarget(endpoint), { timeoutMs: 60, closeWaitMs: 60, connectTransport: async () => transport }))
    expect(error.code).toBe('AGENT_HOST_TIMEOUT')
    expect(state.closeCalls).toBe(1)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('does not wait on a host that never finishes closing when the connection is closed', async () => {
    const host = fake()
    const answered = host.client
    const closeCalls: number[] = []
    // A host that answers the handshake and then stops cooperating: its close never completes.
    const stalling: AhpTransport = {
      send: message => answered.send(message),
      recv: () => answered.recv(),
      close: () => {
        closeCalls.push(Date.now())
        return new Promise<void>(() => undefined)
      },
    }
    const connection = await AgentHostConnection.open(explicitTarget(endpoint), { closeWaitMs: 60, connectTransport: async () => stalling })
    const started = Date.now()
    await connection.close()
    expect(closeCalls).toHaveLength(1)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  // A connection that opens after the deadline is closed in the background. Its close can fail, and nothing waits for it.
  const opensTooLate = async (close: () => Promise<void>) => {
    const unhandled: unknown[] = []
    const record = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', record)
    try {
      let release: (transport: AhpTransport) => void = () => undefined
      const closeCalls: number[] = []
      const late: AhpTransport = {
        send: () => undefined,
        recv: async () => null,
        close: () => {
          closeCalls.push(Date.now())
          return close()
        },
      }
      const error = await rejection(AgentHostConnection.open(explicitTarget(endpoint, TOKEN), { timeoutMs: 20, closeWaitMs: 20, connectTransport: () => new Promise<AhpTransport>(resolve => (release = resolve)) }))
      expect(error.code).toBe('AGENT_HOST_TIMEOUT')
      release(late)
      // Long enough for the close to start, for the wait on it to run out and for a late failure to arrive.
      await delay(200)
      expect(closeCalls).toHaveLength(1)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', record)
    }
  }

  it('does not leak a rejection when a connection that opens too late fails to close, even after the wait is over', async () => {
    await opensTooLate(() => new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`late close failure ${TOKEN}`)), 80)))
  })

  it('does not leak when a connection that opens too late throws while closing', async () => {
    await opensTooLate(() => {
      throw new Error(`failed to close ws://127.0.0.1:9/?tkn=${TOKEN}`)
    })
  })
})
