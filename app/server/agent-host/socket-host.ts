import { createHash } from 'node:crypto'
import { createServer, type Server, type Socket } from 'node:net'
import { negotiateProtocolVersion } from '@microsoft/agent-host-protocol'
import { HostBrain, type HostBrainOptions, type ReceivedAuthentication } from './host-brain.js'

const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

/**
 * How the host behaves once a client connects:
 * - `mute` accepts the TCP connection and never answers the upgrade request.
 * - `refuse` answers the upgrade request with HTTP 403, as a host does for a wrong token.
 * - `silent` completes the WebSocket upgrade and then ignores everything, like a suspended process.
 * - `answer` completes the upgrade and speaks the Agent Host Protocol like FakeAgentHost.
 */
export type SocketHostMode = 'mute' | 'refuse' | 'silent' | 'answer'

export interface SocketHostOptions extends HostBrainOptions {
  mode: SocketHostMode
  /** Refuse an upgrade whose query does not carry this token, as VS Code does. */
  token?: string
  /** In answer mode, never reply to the client's close frame. */
  ignoreClose?: boolean
  /** In answer mode, frames to send before the answer to `initialize`, as a misbehaving host might: text, or bytes for a binary frame. */
  noise?: readonly (string | Uint8Array)[]
  /** In answer mode, answers an offer of a credential and asks for a new one in the same network write, as a host that decides at once might. */
  rejectInSameWrite?: boolean
}

function decodeClientFrames(buffer: Buffer): { frames: { opcode: number; payload: Buffer }[]; rest: Buffer } {
  const frames: { opcode: number; payload: Buffer }[] = []
  let offset = 0
  for (;;) {
    const available = buffer.length - offset
    if (available < 2) break
    const opcode = buffer[offset]! & 0x0f
    const masked = (buffer[offset + 1]! & 0x80) !== 0
    let length = buffer[offset + 1]! & 0x7f
    let header = 2
    if (length === 126) {
      if (available < 4) break
      length = buffer.readUInt16BE(offset + 2)
      header = 4
    } else if (length === 127) {
      if (available < 10) break
      length = Number(buffer.readBigUInt64BE(offset + 2))
      header = 10
    }
    const maskLength = masked ? 4 : 0
    if (available < header + maskLength + length) break
    const payload = Buffer.from(buffer.subarray(offset + header + maskLength, offset + header + maskLength + length))
    if (masked) {
      const mask = buffer.subarray(offset + header, offset + header + 4)
      for (let index = 0; index < payload.length; index += 1) payload[index] = payload[index]! ^ mask[index % 4]!
    }
    frames.push({ opcode, payload })
    offset += header + maskLength + length
  }
  return { frames, rest: buffer.subarray(offset) }
}

function encodeServerFrame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length
  const header = length < 126 ? Buffer.from([0x80 | opcode, length]) : length < 65536 ? Buffer.from([0x80 | opcode, 126, length >> 8, length & 0xff]) : undefined
  if (!header) throw new Error('This test host sends only small frames.')
  return Buffer.concat([header, payload])
}

/**
 * A raw TCP server that behaves like an agent host over a real socket. FakeAgentHost cannot reproduce a stalled host,
 * because an in-memory transport closes instantly.
 */
export class SocketHost {
  readonly requests: string[] = []
  readonly methods: string[] = []
  accepted = 0
  closedConnections = 0
  private readonly sockets = new Set<Socket>()
  private readonly speaking = new Set<Socket>()
  private readonly brain: HostBrain
  private stopped = false

  private constructor(
    private readonly server: Server,
    private readonly options: SocketHostOptions,
  ) {
    this.brain = new HostBrain(options, {
      notify: (method, params) => {
        const frame = encodeServerFrame(0x1, Buffer.from(JSON.stringify({ jsonrpc: '2.0', method, params })))
        for (const socket of this.speaking) socket.write(frame)
      },
      sleep: ms =>
        new Promise<void>(resolve => {
          setTimeout(resolve, ms).unref()
        }),
      drop: () => {
        for (const socket of this.sockets) socket.destroy()
      },
      stopping: () => this.stopped,
    })
  }

  static async start(options: SocketHostOptions): Promise<SocketHost> {
    const server = createServer()
    const host = new SocketHost(server, options)
    server.on('connection', socket => host.serve(socket))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    return host
  }

  get port(): number {
    const address = this.server.address()
    if (!address || typeof address === 'string') throw new Error('The test host is not listening.')
    return address.port
  }

  /** Every `authenticate` call the host received, in order. An empty token is a revoke. */
  get authentications(): readonly ReceivedAuthentication[] {
    return this.brain.authentications
  }

  /** True while the host holds a credential it accepted and nobody revoked. */
  get holdsCredential(): boolean {
    return this.brain.signedIn
  }

  /** Resolves true once this many client connections have closed, or false after the timeout. */
  async untilClosed(count = 1, timeoutMs = 2000): Promise<boolean> {
    const until = Date.now() + timeoutMs
    while (this.closedConnections < count) {
      if (Date.now() > until) return false
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    return true
  }

  async stop(): Promise<void> {
    this.stopped = true
    for (const socket of this.sockets) socket.destroy()
    await new Promise<void>(resolve => this.server.close(() => resolve()))
  }

  private serve(socket: Socket): void {
    this.accepted += 1
    this.sockets.add(socket)
    socket.on('error', () => undefined)
    socket.on('close', () => {
      this.sockets.delete(socket)
      this.speaking.delete(socket)
      this.closedConnections += 1
    })
    let head = Buffer.alloc(0)
    let upgraded = false
    let pending = Buffer.alloc(0)
    socket.on('data', chunk => {
      if (upgraded) {
        pending = Buffer.concat([pending, chunk])
        const { frames, rest } = decodeClientFrames(pending)
        pending = Buffer.from(rest)
        for (const frame of frames) this.onFrame(socket, frame)
        return
      }
      head = Buffer.concat([head, chunk])
      const end = head.indexOf('\r\n\r\n')
      if (end < 0) return
      const text = head.subarray(0, end).toString('latin1')
      const lines = text.split('\r\n')
      this.requests.push(lines[0] ?? '')
      if (this.options.mode === 'mute') return
      const key = /^sec-websocket-key:\s*(.+)$/im.exec(text)?.[1]?.trim()
      const tokenMismatch = this.options.token !== undefined && !(lines[0] ?? '').includes(`tkn=${encodeURIComponent(this.options.token)}`)
      if (this.options.mode === 'refuse' || tokenMismatch || !key) {
        socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        return
      }
      const accept = createHash('sha1').update(key + WEBSOCKET_GUID).digest('base64')
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
      upgraded = true
      pending = Buffer.from(head.subarray(end + 4))
      if (this.options.mode === 'silent') return
      this.speaking.add(socket)
      const { frames, rest } = decodeClientFrames(pending)
      pending = Buffer.from(rest)
      for (const frame of frames) this.onFrame(socket, frame)
    })
  }

  private onFrame(socket: Socket, frame: { opcode: number; payload: Buffer }): void {
    if (this.options.mode !== 'answer') return
    if (frame.opcode === 0x8) {
      if (!this.options.ignoreClose) {
        socket.write(encodeServerFrame(0x8, frame.payload))
        socket.end()
      }
      return
    }
    if (frame.opcode !== 0x1) return
    let message: { id?: unknown; method?: unknown; params?: Record<string, unknown> }
    try {
      message = JSON.parse(frame.payload.toString('utf8')) as typeof message
    } catch {
      return
    }
    const method = typeof message.method === 'string' ? message.method : ''
    this.methods.push(method)
    if (message.id === undefined) return
    const params = message.params ?? {}
    const send = (body: Record<string, unknown>) => socket.write(encodeServerFrame(0x1, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...body }))))
    if (method === 'initialize') {
      for (const noise of this.options.noise ?? []) socket.write(encodeServerFrame(typeof noise === 'string' ? 0x1 : 0x2, Buffer.from(noise)))
      const offered = Array.isArray(params.protocolVersions) ? (params.protocolVersions as string[]) : []
      send({ result: { protocolVersion: negotiateProtocolVersion(offered), serverSeq: 5, _meta: {}, snapshots: [{ resource: 'ahp-root://', state: this.brain.rootState, fromSeq: 5 }] } })
    } else if (method === 'ping') {
      send({ result: {} })
    } else if (method === 'subscribe') {
      if (this.brain.answersSubscribe) send({ result: { snapshot: { resource: params.channel, state: this.brain.snapshotState(), fromSeq: this.brain.serverSeq } } })
    } else if (method === 'authenticate') {
      const answer = this.brain.authenticate(params)
      if (answer && this.options.rejectInSameWrite && params.token !== '' && 'result' in answer) {
        const resource = typeof params.resource === 'string' ? params.resource : ''
        const reply = encodeServerFrame(0x1, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...answer })))
        const challenge = encodeServerFrame(0x1, Buffer.from(JSON.stringify({ jsonrpc: '2.0', method: 'auth/required', params: { channel: 'ahp-root://', resource: { resource }, reason: 'expired' } })))
        socket.write(Buffer.concat([reply, challenge]))
      } else if (answer) {
        send(answer)
      }
    } else {
      send({ error: { code: -32601, message: 'Unknown method' } })
    }
  }
}
