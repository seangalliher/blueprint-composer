import { Agent as HttpAgent } from 'node:http'
import { type AhpTransport, TransportError } from '@microsoft/agent-host-protocol/client'
import { WebSocketTransport } from '@microsoft/agent-host-protocol/ws'
import WsWebSocket from 'ws'

const CLOSE_TERMINATE_MS = 1_500

/**
 * Opens the loopback host connection with the `ws` client and a dedicated non-proxying `http.Agent`,
 * so Node.js's global undici dispatcher and `NODE_USE_ENV_PROXY` / `HTTP_PROXY` settings can never
 * intercept the upgrade request or receive the host token.
 *
 * Errors are replaced with fixed text on purpose so the URL (and therefore the `?tkn=` token)
 * can never appear in an error message.
 */
export function openWebSocket(url: string, signal: AbortSignal): Promise<AhpTransport> {
  return new Promise<AhpTransport>((resolve, reject) => {
    if (signal.aborted) {
      reject(new TransportError('closed', 'The connection was abandoned.'))
      return
    }
    const agent = new HttpAgent({ keepAlive: false })
    let socket: WsWebSocket
    try {
      socket = new WsWebSocket(url, { agent, followRedirects: false })
    } catch {
      agent.destroy()
      reject(new TransportError('io', 'The WebSocket could not be created.'))
      return
    }
    let settled = false
    const finish = (outcome: { transport: AhpTransport } | { error: TransportError }) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      if ('error' in outcome) {
        try {
          socket.terminate()
        } catch {
          // Already closed.
        }
        agent.destroy()
        reject(outcome.error)
      } else {
        resolve(outcome.transport)
      }
    }
    const onAbort = () => finish({ error: new TransportError('closed', 'The connection was abandoned.') })
    signal.addEventListener('abort', onAbort, { once: true })
    socket.addEventListener('open', () => {
      if (settled) return
      try {
        const inner: AhpTransport = WebSocketTransport.fromSocket(socket as unknown as WebSocket)
        const wrapped: AhpTransport = {
          send: message => inner.send(message),
          recv: () => inner.recv(),
          close: async () => {
            let timer: NodeJS.Timeout | undefined
            let onSocketClose: (() => void) | undefined
            try {
              const closed = socket.readyState === WsWebSocket.CLOSED
                ? Promise.resolve()
                : new Promise<void>(resolveClose => {
                  onSocketClose = () => resolveClose()
                  socket.once('close', onSocketClose)
                })
              await inner.close()
              if (socket.readyState !== WsWebSocket.CLOSED) {
                await Promise.race([
                  closed,
                  new Promise<void>(resolveTimeout => {
                    timer = setTimeout(() => {
                      try { socket.terminate() } catch { /* already closed */ }
                      resolveTimeout()
                    }, CLOSE_TERMINATE_MS)
                    timer.unref()
                  }),
                ])
              }
            } finally {
              if (timer) clearTimeout(timer)
              if (onSocketClose) socket.off('close', onSocketClose)
              agent.destroy()
            }
          },
        }
        finish({ transport: wrapped })
      } catch {
        finish({ error: new TransportError('io', 'The WebSocket could not be used.') })
      }
    })
    socket.addEventListener('error', () => finish({ error: new TransportError('io', 'The WebSocket failed to open.') }))
    socket.addEventListener('close', () => finish({ error: new TransportError('closed', 'The WebSocket closed before it opened.') }))
  })
}
