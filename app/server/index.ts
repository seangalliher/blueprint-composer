import { createServer, type Server } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import * as domain from '../src/domain/index.js'
import { createApp, type AppRuntime } from './app.js'
import { DEFAULT_ENV_PATH } from './paths.js'
import { bridgeStartupWarnings } from './studio-mcp/bridge.js'

export { createApp } from './app.js'

export async function startServer(): Promise<{ server: Server; runtime: AppRuntime }> {
  dotenv.config({ path: DEFAULT_ENV_PATH, quiet: true })
  const runtime = createApp(domain)
  const server = createServer({
    requestTimeout: 15_000,
    headersTimeout: 10_000,
    keepAliveTimeout: 5000,
    connectionsCheckingInterval: 1000,
    maxHeaderSize: 8192,
  }, runtime.app)
  server.maxHeadersCount = 32
  server.maxRequestsPerSocket = 100
  server.setTimeout(15_000, (socket) => socket.destroy())
  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once('error', rejectListen)
      server.listen(runtime.configuration.port, '127.0.0.1', () => {
        server.off('error', rejectListen)
        resolveListen()
      })
    })
    return { server, runtime }
  } catch (error) {
    await runtime.close()
    throw error
  }
}

async function main(): Promise<void> {
  try {
    const { server, runtime } = await startServer()
    console.log(`Process Blueprint API listening on http://127.0.0.1:${runtime.configuration.port}`)
    for (const notice of runtime.configuration.deprecations) console.warn(notice)
    for (const line of bridgeStartupWarnings(runtime.configuration.transport)) console.warn(line)
    let stopping = false
    const stop = () => {
      if (stopping) return
      stopping = true
      const serverClosed = new Promise<void>((resolveClose) => server.close(() => resolveClose()))
      server.closeIdleConnections()
      void Promise.all([serverClosed, runtime.close()]).then(() => process.exit(0), () => process.exit(1))
    }
    if (process.env.PBC_DESKTOP === '1') {
      process.stdin.once('end', stop)
      process.stdin.resume()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  } catch {
    console.error('The local API could not start. Check Node.js 24, PORT, local origin configuration, and local-data permissions.')
    process.exitCode = 1
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) void main()