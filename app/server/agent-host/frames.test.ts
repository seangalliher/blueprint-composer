import { AhpClient, type AhpTransport, InMemoryTransport, type TransportFrame } from '@microsoft/agent-host-protocol/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WellFormedFrames } from './frames.js'

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)

/** A transport that delivers exactly these frames and then closes cleanly. */
const scripted = (frames: TransportFrame[]): AhpTransport => {
  const queue = [...frames]
  return { send: () => undefined, recv: async () => queue.shift() ?? null, close: () => undefined }
}

const text = (value: string): TransportFrame => ({ kind: 'text', text: value })
const binary = (...bytes: number[]): TransportFrame => ({ kind: 'binary', data: new Uint8Array(bytes) })

const drain = async (transport: AhpTransport) => {
  const frames: TransportFrame[] = []
  for (let frame = await transport.recv(); frame !== null; frame = await transport.recv()) frames.push(frame)
  return frames
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('well-formed frames', () => {
  it('turns text and binary JSON-RPC messages into parsed frames', async () => {
    const wrapped = new WellFormedFrames(scripted([text('{"jsonrpc":"2.0","id":1,"result":{}}'), binary(...new TextEncoder().encode('{"jsonrpc":"2.0","method":"ping"}'))]))
    expect(await drain(wrapped)).toEqual([
      { kind: 'parsed', message: { jsonrpc: '2.0', id: 1, result: {} } },
      { kind: 'parsed', message: { jsonrpc: '2.0', method: 'ping' } },
    ])
    expect(wrapped.dropped).toBe(0)
  })

  it('drops frames that are not JSON, not an object, not JSON-RPC or not UTF-8, and keeps going', async () => {
    const good = '{"jsonrpc":"2.0","id":2,"result":{}}'
    const wrapped = new WellFormedFrames(
      scripted([
        text(`${ESC}]0;PWNED${BEL}${ESC}[2Jnot json`),
        text(''),
        text('123'),
        text('null'),
        text('"text"'),
        text('[1,2,3]'),
        text('[{"jsonrpc":"2.0","id":1,"result":{}}]'),
        text('{"id":1,"result":{}}'),
        text('{"jsonrpc":"1.0","id":1,"result":{}}'),
        binary(0xff, 0xfe, 0xfd),
        { kind: 'parsed', message: 5 as unknown as never },
        text(good),
      ]),
    )
    expect(await drain(wrapped)).toEqual([{ kind: 'parsed', message: JSON.parse(good) }])
    expect(wrapped.dropped).toBe(11)
  })

  it('passes sends and close straight through and ends when the host ends', async () => {
    const sent: unknown[] = []
    let closed = 0
    const inner: AhpTransport = { send: message => void sent.push(message), recv: async () => null, close: () => void (closed += 1) }
    const wrapped = new WellFormedFrames(inner)
    wrapped.send('{"jsonrpc":"2.0","method":"x"}')
    await wrapped.close()
    expect(sent).toEqual(['{"jsonrpc":"2.0","method":"x"}'])
    expect(closed).toBe(1)
    expect(await wrapped.recv()).toBeNull()
  })

  it('lets errors from the transport through, because they are not frames', async () => {
    const failing: AhpTransport = { send: () => undefined, recv: () => Promise.reject(new Error('abnormal close')), close: () => undefined }
    await expect(new WellFormedFrames(failing).recv()).rejects.toThrow('abnormal close')
  })

  it('hands frames over a turn of the event loop apart, so what one frame sets off finishes before the next arrives', async () => {
    const wrapped = new WellFormedFrames(scripted([text('{"jsonrpc":"2.0","id":1,"result":{}}'), text('{"jsonrpc":"2.0","method":"auth/required"}')]))
    const order: string[] = []
    await wrapped.recv()
    // What a caller does after an answer is a chain of promise jobs, far longer than the few it takes to deliver a ready frame.
    let chain: Promise<unknown> = Promise.resolve()
    for (let hop = 0; hop < 25; hop += 1) chain = chain.then(() => undefined)
    void chain.then(() => order.push('the answer was dealt with'))
    await wrapped.recv()
    order.push('the next frame arrived')
    expect(order).toEqual(['the answer was dealt with', 'the next frame arrived'])
  })
})

describe('with the protocol client', () => {
  const answerInitialize = (server: AhpTransport) =>
    void (async () => {
      const request = await server.recv()
      if (!request || request.kind !== 'text') return
      const { id } = JSON.parse(request.text) as { id: number }
      // Noise first, then the real answer, as a misbehaving host might send them.
      server.send(`${ESC}]0;PWNED-TITLE${BEL}${ESC}[2Jnot json`)
      server.send('123')
      server.send(JSON.stringify({ jsonrpc: '2.0', id, result: { protocolVersion: '1.0.0', serverSeq: 1, snapshots: [] } }))
    })()

  it('lets the client finish the handshake and prints nothing, where the bare client would print the frame', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const [clientSide, server] = InMemoryTransport.pair()
    answerInitialize(server)
    const client = new AhpClient(new WellFormedFrames(clientSide), { requestTimeoutMs: 2000 })
    client.connect()
    const result = await client.initialize({ clientId: 'test', protocolVersions: ['1.0.0'] })
    expect(result.protocolVersion).toBe('1.0.0')
    expect(warn).not.toHaveBeenCalled()
    await client.shutdown()
  })

  it('shows why the wrapper is needed: the bare client echoes host bytes to the terminal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const [clientSide, server] = InMemoryTransport.pair()
    answerInitialize(server)
    const client = new AhpClient(clientSide, { requestTimeoutMs: 2000 })
    client.connect()
    await client.initialize({ clientId: 'test', protocolVersions: ['1.0.0'] }).catch(() => undefined)
    expect(warn.mock.calls.flat().join(' ')).toContain(ESC)
    await client.shutdown()
  })
})
