// Source-only launcher. Supply a folder containing an approved erp-mcp.json.
// No access token crosses this boundary. Never open the installed workspace.
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import * as domain from '../../src/domain/index.js'
import { createApp } from '../app.js'
import { readRegistration } from '../erp-mcp.js'
import { prerequisiteSession } from './prerequisite-session.js'

async function run() {
  const [flag, source, port, ...extra] = process.argv.slice(2)
  if (flag !== '--reuse-prerequisites' || !source || !port || extra.length) throw Error()
  const mapping = readRegistration(source)
  const temporary = mkdtempDisposableSync(join(tmpdir(), 'composer-preflight-'))
  try {
    writeFileSync(join(temporary.path, 'erp-mcp.json'), JSON.stringify(mapping), {flag: 'wx', mode: 0o600})
    process.env.NODE_ENV = 'test'
    const runtime = createApp(domain, {
      dataDirectory: temporary.path,
      env: { PORT: port, PBC_DESKTOP: '1', PBC_DEV_ORIGINS: '' },
      TEST_ONLY: {
        prerequisiteSession: (select, load, shutdown) => prerequisiteSession(select, () => {
          if (!isDeepStrictEqual(mapping, readRegistration(source)) || !isDeepStrictEqual(mapping, load())) throw Error()
          return mapping
        }, shutdown),
      },
    })
    const server = createServer(runtime.app)
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        process.once('SIGINT', resolve)
        process.once('SIGTERM', resolve)
        process.stdin.once('end', resolve)
        process.stdin.resume()
        server.listen(runtime.configuration.port, '127.0.0.1', () => {
          console.log('Isolated Finance test at http://127.0.0.1:' + runtime.configuration.port + '/')
          console.log('Prerequisites only. Sign-in stays in memory for up to 15 minutes. Stop this process to sign out.')
        })
      })
    } finally {
      process.stdin.pause()
      server.close()
      server.closeAllConnections()
      await runtime.close()
    }
  } finally {
    temporary.remove()
  }
}

run().catch(() => {
  console.error('Finance test unavailable. Check the test option, sandbox mapping folder, Node version and port.')
  process.exitCode = 1
})
