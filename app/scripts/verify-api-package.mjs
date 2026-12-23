import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function pickFreePort() {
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

function checkHealth(port) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: '127.0.0.1',
      port,
      path: '/api/health',
      method: 'GET',
      agent: false,
      headers: { Host: `127.0.0.1:${port}`, Connection: 'close' },
    }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    req.end()
  })
}

const port = await pickFreePort()
const dataDir = mkdtempSync(join(tmpdir(), 'pbc-ci-api-'))
const child = spawn(process.execPath, ['dist-server/index.js'], {
  env: { ...process.env, PORT: String(port), PBC_DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
})

const deadline = Date.now() + 15_000
let ok = false

try {
  while (Date.now() < deadline) {
    try {
      const response = await checkHealth(port)
      if (response.status === 200) {
        const body = JSON.parse(response.body)
        if (body?.status === 'ok') {
          console.log('Compiled API health check passed:', body)
          ok = true
          break
        }
      }
    } catch {
      // Waiting for compiled API to bind.
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  if (!ok) {
    throw new Error('Compiled API did not answer /api/health within 15 seconds.')
  }
} finally {
  child.kill('SIGTERM')
  await new Promise(resolve => {
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* exited */ }
      resolve()
    }, 2000)
    child.once('exit', () => { clearTimeout(timer); resolve() })
  })
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
}
