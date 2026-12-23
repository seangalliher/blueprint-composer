import type { AhpTransport, JsonRpcMessage, TransportFrame } from '@microsoft/agent-host-protocol/client'

type ParsedFrame = Extract<TransportFrame, { kind: 'parsed' }>

const utf8 = new TextDecoder('utf-8', { fatal: true })

function isMessage(value: unknown): value is ParsedFrame['message'] {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && (value as { jsonrpc?: unknown }).jsonrpc === '2.0'
}

/**
 * Hands the protocol client only frames that are well-formed JSON-RPC messages, and drops the rest without a word.
 *
 * Left alone, the client reports a frame it cannot parse by printing the parser's message, which quotes the first bytes
 * of the frame, and a frame that parses to something other than an object stops it with a TypeError. The bytes come
 * from another process, so neither is acceptable: nothing a host sends may reach a terminal unfiltered, or end the
 * connection by being odd. A request whose reply was dropped simply times out, which is what the client intends for a
 * bad frame.
 */
export class WellFormedFrames implements AhpTransport {
  /** How many frames were dropped. Informational. */
  dropped = 0

  constructor(private readonly inner: AhpTransport) {}

  send(message: JsonRpcMessage | string): Promise<void> | void {
    return this.inner.send(message)
  }

  async recv(): Promise<TransportFrame | null> {
    for (;;) {
      // Frames that arrive in one network read would otherwise be handed over a few microtasks apart, before whatever the
      // previous frame set off has finished. Waiting a turn of the event loop lets the consequences of each frame settle
      // before the next arrives, so a caller that acts on an answer has done so before it hears what the host said next.
      await new Promise<void>(resolve => setImmediate(resolve))
      const frame = await this.inner.recv()
      if (frame === null) return null
      if (frame.kind === 'parsed') {
        if (isMessage(frame.message)) return frame
        this.dropped += 1
        continue
      }
      let value: unknown
      try {
        value = JSON.parse(frame.kind === 'text' ? frame.text : utf8.decode(frame.data))
      } catch {
        this.dropped += 1
        continue
      }
      if (isMessage(value)) return { kind: 'parsed', message: value }
      this.dropped += 1
    }
  }

  close(): Promise<void> | void {
    return this.inner.close()
  }
}
