import { execFile } from 'node:child_process'
import { createServer as createHttpServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { AgentHostConnection, explicitTarget } from './connection.js'
import { SocketHost, type SocketHostOptions } from './socket-host.js'

const TOKEN = 'tok-5d0e44f1-do-not-print'

const hosts: SocketHost[] = []
const start = async (options: SocketHostOptions) => {
  const host = await SocketHost.start(options)
  hosts.push(host)
  return host
}
const target = (host: SocketHost, token: string | undefined = TOKEN) => explicitTarget({ type: 'tcp', host: '127.0.0.1', port: host.port }, token)

// The guard reads the ambient proxy settings, so every test starts from known ones: no proxy support requested, and the
// loopback host exempted. A test process that was itself started with Node.js's proxy support took its proxy address at
// startup and cannot forget it, but it reads NO_PROXY for each request, so exempting loopback keeps these tests direct there too.
beforeEach(() => {
  for (const name of ['NODE_USE_ENV_PROXY', 'HTTP_PROXY', 'http_proxy']) vi.stubEnv(name, '')
  for (const name of ['NO_PROXY', 'no_proxy']) vi.stubEnv(name, '127.0.0.1,localhost,[::1]')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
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

// These tests use real sockets, so every limit is generous. They prove that nothing waits on a host that stopped answering.
const LIMIT_MS = 4000

describe('attaching over a real socket', () => {
  it('connects, sends the token in the query and reads the root state', async () => {
    const host = await start({ mode: 'answer', token: TOKEN })
    const connection = await AgentHostConnection.open(target(host), { timeoutMs: 3000 })
    expect(connection.protocolVersion).toBe('1.0.0')
    expect(connection.root.agents[0]).toMatchObject({ provider: 'copilotcli', displayName: 'Copilot' })
    expect(host.requests).toHaveLength(1)
    expect(host.requests[0]).toBe(`GET /?tkn=${TOKEN} HTTP/1.1`)
    expect(host.methods).toEqual(['initialize'])
    await connection.close()
    expect(await host.untilClosed()).toBe(true)
  })

  it('reports a host that refuses the upgrade, as one does for a wrong token, without showing the token', async () => {
    const host = await start({ mode: 'answer', token: 'the-right-token' })
    const error = await rejection(AgentHostConnection.open(target(host, TOKEN), { timeoutMs: 3000 }))
    expect(error.code).toBe('AGENT_HOST_UNREACHABLE')
    for (const text of [error.message, error.detail, JSON.stringify(error)]) expect(text).not.toContain(TOKEN)
    expect(host.methods).toEqual([])
  })

  it('ignores malformed frames from the host and prints nothing of them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const escape = String.fromCharCode(27)
    const bell = String.fromCharCode(7)
    const host = await start({ mode: 'answer', noise: [`${escape}]0;PWNED-TITLE${bell}${escape}[2Jnot json`, '123', new Uint8Array([0xff, 0xfe]), '{"id":9}'] })
    const connection = await AgentHostConnection.open(target(host), { timeoutMs: 3000 })
    expect(connection.root.agents[0]).toMatchObject({ provider: 'copilotcli' })
    expect(warn).not.toHaveBeenCalled()
    await connection.close()
  })

  it('reports a port where nothing is listening', async () => {
    const host = await start({ mode: 'answer' })
    const port = host.port
    await host.stop()
    hosts.splice(hosts.indexOf(host), 1)
    const error = await rejection(AgentHostConnection.open(explicitTarget({ type: 'tcp', host: '127.0.0.1', port }, TOKEN), { timeoutMs: 3000 }))
    expect(error.code).toBe('AGENT_HOST_UNREACHABLE')
    expect(JSON.stringify(error)).not.toContain(TOKEN)
  })
})

describe('a host that stops answering', () => {
  it('is abandoned when it accepts the connection but never answers the upgrade, and the socket is released', async () => {
    const host = await start({ mode: 'mute' })
    const started = Date.now()
    const error = await rejection(AgentHostConnection.open(target(host), { timeoutMs: 200, closeWaitMs: 200 }))
    expect(error.code).toBe('AGENT_HOST_TIMEOUT')
    expect(Date.now() - started).toBeLessThan(LIMIT_MS)
    expect(host.accepted).toBe(1)
    // Closing a connecting socket releases it at once, instead of holding the process open until a network timeout.
    expect(await host.untilClosed(1, LIMIT_MS)).toBe(true)
  })

  it('is abandoned when it completes the upgrade and then freezes', async () => {
    const host = await start({ mode: 'silent' })
    const started = Date.now()
    const error = await rejection(AgentHostConnection.open(target(host), { timeoutMs: 300, closeWaitMs: 200 }))
    expect(error.code).toBe('AGENT_HOST_TIMEOUT')
    expect(Date.now() - started).toBeLessThan(LIMIT_MS)
    expect(host.requests).toHaveLength(1)
  })

  it('does not hold up a close when the host never answers the close frame, and tears down the stalled socket', async () => {
    const host = await start({ mode: 'answer', ignoreClose: true })
    const connection = await AgentHostConnection.open(target(host), { timeoutMs: 3000, closeWaitMs: 200 })
    const started = Date.now()
    await connection.close()
    expect(Date.now() - started).toBeLessThan(LIMIT_MS)
    expect(await host.untilClosed(1, LIMIT_MS)).toBe(true)
  })
})

describe('Node.js proxy settings (#32)', () => {
  it('connects directly and never sends the host token to HTTP_PROXY, even with NODE_USE_ENV_PROXY=1 and empty NO_PROXY', async () => {
    const host = await start({ mode: 'answer', token: TOKEN })
    const proxyRequests: string[] = []
    const proxyServer = createHttpServer((request, response) => {
      proxyRequests.push(request.url ?? '')
      response.writeHead(403)
      response.end()
    })
    await new Promise<void>(resolve => proxyServer.listen(0, '127.0.0.1', resolve))
    const proxyAddress = proxyServer.address()
    if (!proxyAddress || typeof proxyAddress === 'string') throw new Error('Expected TCP proxy address.')
    const proxyUrl = `http://127.0.0.1:${proxyAddress.port}`
    try {
      vi.stubEnv('NODE_USE_ENV_PROXY', '1')
      vi.stubEnv('HTTP_PROXY', proxyUrl)
      vi.stubEnv('http_proxy', proxyUrl)
      vi.stubEnv('NO_PROXY', '')
      vi.stubEnv('no_proxy', '')

      // In-process attach bypasses environment proxy settings completely.
      const connection = await AgentHostConnection.open(target(host), { timeoutMs: 3000 })
      expect(host.requests).toEqual([`GET /?tkn=${TOKEN} HTTP/1.1`])
      expect(proxyRequests).toEqual([])
      await connection.close()

      // Spawn a real Node process started with `--use-env-proxy` so undici's global dispatcher is an EnvHttpProxyAgent.
      const appDir = fileURLToPath(new URL('../../', import.meta.url))
      const childScript = `
        import { AgentHostConnection, explicitTarget } from './server/agent-host/connection.ts';
        const conn = await AgentHostConnection.open(explicitTarget({ type: 'tcp', host: '127.0.0.1', port: ${host.port} }, ${JSON.stringify(TOKEN)}), { timeoutMs: 3000 });
        await conn.close();
        process.stdout.write('direct-ok');
      `
      const childOut = await new Promise<string>((resolve, reject) => {
        execFile(
          process.execPath,
          ['--use-env-proxy', '--import', 'tsx', '--input-type=module', '-e', childScript],
          {
            cwd: appDir,
            env: {
              ...process.env,
              NODE_USE_ENV_PROXY: '1',
              HTTP_PROXY: proxyUrl,
              http_proxy: proxyUrl,
              NO_PROXY: '',
              no_proxy: '',
            },
            timeout: 20_000,
            windowsHide: true,
          },
          (error, stdout, stderr) => {
            if (error) reject(new Error(stderr || error.message))
            else resolve(stdout.trim())
          },
        )
      })
      expect(childOut).toBe('direct-ok')
      expect(host.requests).toEqual([`GET /?tkn=${TOKEN} HTTP/1.1`, `GET /?tkn=${TOKEN} HTTP/1.1`])
      expect(proxyRequests).toEqual([])
    } finally {
      await new Promise<void>(resolve => proxyServer.close(() => resolve()))
    }
  }, 30_000)
})
