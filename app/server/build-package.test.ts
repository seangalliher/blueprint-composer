import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveConfiguredDataDirectory } from './config.js'
import { APP_DIRECTORY, BRIDGE_INSTALL_DIRECTORY_PATH, DEFAULT_DATA_DIRECTORY, DEFAULT_ENV_PATH, REPO_ROOT } from './paths.js'

function pickFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = address && typeof address !== 'string' ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

function sendHttp(port: number, path: string, hostHeader: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: '127.0.0.1',
      port,
      path,
      method: 'GET',
      agent: false,
      headers: { Host: hostHeader, Connection: 'close' },
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('deployable API package (#29)', () => {
  it('resolves repo root, local-data, .env, and bridge directory outside app/ and dist-server/', () => {
    const normApp = APP_DIRECTORY.replaceAll('\\', '/')
    const normRoot = REPO_ROOT.replaceAll('\\', '/')
    const normData = DEFAULT_DATA_DIRECTORY.replaceAll('\\', '/')
    expect(normApp.endsWith('/app')).toBe(true)
    expect(normData).toBe(`${normRoot}/local-data/`)
    expect(normData.startsWith(`${normApp}/`)).toBe(false)
    expect(DEFAULT_ENV_PATH.replaceAll('\\', '/')).toBe(`${normRoot}/.env`)
    expect(BRIDGE_INSTALL_DIRECTORY_PATH.replaceAll('\\', '/')).toBe(`${normRoot}/tools/studio-bridge/`)
    expect(() => resolveConfiguredDataDirectory('relative/data')).toThrow(/absolute/)
    expect(() => resolveConfiguredDataDirectory(join(APP_DIRECTORY, 'dist-server'))).toThrow(/outside/)
    expect(() => resolveConfiguredDataDirectory(join(APP_DIRECTORY, '..data'))).toThrow(/outside/)
    if (process.platform === 'win32') {
      expect(() => resolveConfiguredDataDirectory(`\\\\?\\${join(APP_DIRECTORY, 'dist-server')}`)).toThrow(/outside/)
    }
    const linkParent = mkdtempSync(join(tmpdir(), 'pbc-link-test-'))
    const linkPath = join(linkParent, 'alias-into-app')
    try {
      symlinkSync(APP_DIRECTORY, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
      expect(() => resolveConfiguredDataDirectory(join(linkPath, 'dist-server'))).toThrow(/outside/)
    } finally {
      rmSync(linkParent, { recursive: true, force: true })
    }
  })

  it('starts the compiled dist-server/index.js without tsx, serves /api/health, and enforces Host checks', async context => {
    const entry = join(APP_DIRECTORY, 'dist-server', 'index.js')
    if (!existsSync(entry)) return context.skip()

    const port = await pickFreeLoopbackPort()
    const tempDataDir = mkdtempSync(join(tmpdir(), 'pbc-api-pkg-'))
    const child = spawn(process.execPath, [entry], {
      cwd: APP_DIRECTORY,
      env: { ...process.env, PORT: String(port), PBC_DATA_DIR: tempDataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    try {
      const deadline = Date.now() + 15_000
      let healthy = false
      while (Date.now() < deadline) {
        try {
          const res = await sendHttp(port, '/api/health', `127.0.0.1:${port}`)
          if (res.status === 200) {
            expect(JSON.parse(res.body)).toMatchObject({ status: 'ok' })
            healthy = true
            break
          }
        } catch {
          // Wait for listen
        }
        await new Promise(resolve => setTimeout(resolve, 150))
      }
      expect(healthy).toBe(true)

      // Host boundary stays enforced in the compiled API package.
      const rejected = await sendHttp(port, '/api/health', 'attacker.example:4174')
      expect(rejected.status).toBe(403)
    } finally {
      child.kill('SIGTERM')
      await new Promise<void>(resolve => {
        const timer = setTimeout(() => {
          try { child.kill('SIGKILL') } catch { /* exited */ }
          resolve()
        }, 3000)
        child.once('exit', () => { clearTimeout(timer); resolve() })
      })
      rmSync(tempDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    }
  }, 25_000)
})
