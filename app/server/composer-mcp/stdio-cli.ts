import { request as httpRequest } from 'node:http'
import dotenv from 'dotenv'
import { DEFAULT_ENV_PATH } from '../paths.js'
import { MAX_JSON_BYTES } from '../validation.js'

/**
 * Stdio JSON-RPC 2.0 MCP bridge for Copilot CLI and VS Code (#50).
 * Loads the repository `.env` (preserving explicit environment precedence) and forwards each bounded
 * JSON-RPC line over loopback HTTP to the owning Composer API (`POST http://127.0.0.1:<PORT>/api/mcp`),
 * avoiding exclusive SQLite lock contention so agents can propose edits while the Composer UI is open.
 */
function resolveApiPort(env: NodeJS.ProcessEnv): number {
  const raw = env.PORT?.trim()
  if (!raw) return 4174
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return 4174
  return parsed
}

function forwardToLoopbackMcp(port: number, payload: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (fn: () => void) => {
      if (settled) return
      settled = true
      fn()
    }
    const req = httpRequest({
      hostname: '127.0.0.1',
      port,
      path: '/api/mcp',
      method: 'POST',
      headers: {
        Host: `127.0.0.1:${port}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload, 'utf8'),
      },
      timeout: 30_000,
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('error', error => done(() => reject(error)))
      res.on('close', () => {
        if (!res.complete) done(() => reject(new Error('Loopback Composer API closed before completing response.')))
      })
      res.on('end', () => done(() => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })))
    })
    req.on('timeout', () => { req.destroy(new Error('Loopback Composer API request timed out.')) })
    req.on('error', error => done(() => reject(error)))
    req.write(payload)
    req.end()
  })
}

function main(): void {
  dotenv.config({ path: DEFAULT_ENV_PATH, quiet: true })
  const port = resolveApiPort(process.env)
  let buffer = Buffer.alloc(0)
  let discardingOversized = false
  let chain: Promise<void> = Promise.resolve()

  const writeError = (id: string | number | null, code: number, message: string) => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`)
  }

  const enqueueLine = (lineBuf: Buffer) => {
    const trimmed = lineBuf.toString('utf8').trim()
    if (!trimmed) return
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      writeError(null, -32700, 'Parse error')
      return
    }
    const rawId = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && 'id' in parsed
      ? (parsed as { id: unknown }).id
      : undefined
    const responseId: string | number | null = typeof rawId === 'string' || (typeof rawId === 'number' && Number.isFinite(rawId)) || rawId === null
      ? rawId
      : null

    chain = chain.then(async () => {
      try {
        const res = await forwardToLoopbackMcp(port, trimmed)
        if (res.status === 204 || !res.body.trim()) return
        if (res.status >= 200 && res.status < 300) {
          process.stdout.write(`${res.body.trim()}\n`)
        } else if (rawId !== undefined) {
          writeError(responseId, -32000, `Composer API returned HTTP ${res.status}.`)
        }
      } catch {
        if (rawId !== undefined) {
          writeError(responseId, -32000, `Could not reach the Composer API on http://127.0.0.1:${port}/api/mcp. Start the Composer API first.`)
        }
      }
    })
  }

  process.stdin.on('data', (chunk: Buffer) => {
    let offset = 0
    while (offset < chunk.length) {
      const nl = chunk.indexOf(0x0a, offset)
      if (discardingOversized) {
        if (nl === -1) return
        discardingOversized = false
        offset = nl + 1
        continue
      }
      const slice = nl === -1 ? chunk.subarray(offset) : chunk.subarray(offset, nl)
      if (buffer.length + slice.length > MAX_JSON_BYTES) {
        buffer = Buffer.alloc(0)
        writeError(null, -32600, `Request line exceeds maximum size of ${MAX_JSON_BYTES} bytes.`)
        if (nl === -1) {
          discardingOversized = true
          return
        }
        offset = nl + 1
        continue
      }
      buffer = buffer.length === 0 ? Buffer.from(slice) : Buffer.concat([buffer, slice])
      if (nl === -1) return
      const complete = buffer
      buffer = Buffer.alloc(0)
      enqueueLine(complete)
      offset = nl + 1
    }
  })

  process.stdin.on('end', () => {
    if (buffer.length > 0 && !discardingOversized) {
      const tail = buffer
      buffer = Buffer.alloc(0)
      enqueueLine(tail)
    }
    void chain
  })
}

main()
