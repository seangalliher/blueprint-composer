import { createServer as createHttpServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { devApiTarget } from './dev-proxy.js'
import { createServer } from 'vite'
import { expect, it, vi } from 'vitest'
import { APP_DIRECTORY } from './paths.js'

it('uses only the root API port with shell precedence and the same limits as setup', () => {
  const folder = mkdtempSync(join(tmpdir(), 'composer-proxy-'))
  try {
    const env = pathToFileURL(join(folder, '.env'))
    expect(devApiTarget(env, undefined)).toBe('http://127.0.0.1:4174')
    writeFileSync(env, 'PORT="4188" # example\nPBC_TEST_PRIVATE=fixture\n')
    expect(devApiTarget(env, undefined)).toBe('http://127.0.0.1:4188')
    expect(process.env.PBC_TEST_PRIVATE).toBeUndefined()
    expect(devApiTarget(env, '4199')).toBe('http://127.0.0.1:4199')
    writeFileSync(env, 'PORT=65536')
    expect(() => devApiTarget(env, undefined)).toThrow('PORT')
    expect(() => devApiTarget(env, '')).toThrow('PORT')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

it('forwards the source workbench to the configured loopback API', async () => {
  const api = createHttpServer((request, response) => response.end('fixture ' + request.url))
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  try {
    const address = api.address()
    if (!address || typeof address === 'string') throw new Error('No API port')
    vi.stubEnv('PORT', String(address.port))
    const web = await createServer({
      configFile: join(APP_DIRECTORY, 'vite.config.ts'),
      root: APP_DIRECTORY,
      server: { port: 0, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
      logLevel: 'silent',
    })
    try {
      // Never contact a default port if the proxy has ignored this fixture.
      expect(web.config.server.proxy?.['/api']).toBe('http://127.0.0.1:' + address.port)
      await web.listen()
      const location = web.httpServer?.address()
      if (!location || typeof location === 'string') throw new Error('No UI port')
      const response = await fetch('http://127.0.0.1:' + location.port + '/api/health?probe=1')
      expect(await response.text()).toBe('fixture /api/health?probe=1')
    } finally {
      await web.close()
    }
  } finally {
    vi.unstubAllEnvs()
    api.close()
  }
})
