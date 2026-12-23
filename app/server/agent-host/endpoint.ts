import { DetailedApiError } from '../errors.js'

export type HostEndpoint =
  | { readonly type: 'tcp'; readonly host: string; readonly port: number }
  | { readonly type: 'socket'; readonly path: string }

export type TcpEndpoint = Extract<HostEndpoint, { type: 'tcp' }>

const OCTET = '(0|[1-9]\\d{0,2})'
const LOOPBACK_IPV4 = new RegExp(`^127\\.${OCTET}\\.${OCTET}\\.${OCTET}$`)
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/
const IPV6 = /^(\[[0-9a-f:.]{2,45}\]|[0-9a-f:.]{2,45})$/i
const HOSTNAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i

/**
 * Loopback only. The connection is cleartext ws://, and it carries a bearer token and, in later releases, a GitHub
 * credential. A host on any other address is refused rather than trusted. Only the canonical spellings a host publishes
 * are accepted, so this check and the address built from it can never disagree.
 */
export function isLoopbackHost(host: string): boolean {
  const name = host.toLowerCase()
  if (name === 'localhost' || name === '::1' || name === '[::1]') return true
  const match = LOOPBACK_IPV4.exec(name)
  return match !== null && match.slice(1).every(part => Number(part) <= 255)
}

/** True for an address or name that is safe to store and print: nothing but address or hostname characters. */
export function isWellFormedHost(host: string): boolean {
  if (host.length === 0 || host.length > 255) return false
  if (IPV4.test(host)) return true
  if (host.includes(':')) return IPV6.test(host)
  return HOSTNAME.test(host)
}

export function isValidPort(port: unknown): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535
}

/** The address a client opens. The token travels in the standard VS Code `tkn` query parameter. */
export function webSocketUrl(endpoint: TcpEndpoint, token: string | undefined): string {
  if (!isLoopbackHost(endpoint.host)) throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint host is not a loopback address.')
  if (!isValidPort(endpoint.port)) throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint port is not valid.')
  const host = endpoint.host.includes(':') && !endpoint.host.startsWith('[') ? `[${endpoint.host}]` : endpoint.host
  let url: URL
  try {
    url = new URL(`ws://${host}:${endpoint.port}/`)
  } catch {
    throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint address could not be used.')
  }
  if (token) url.searchParams.set('tkn', token)
  return url.toString()
}

/**
 * Reads an explicit endpoint such as ws://127.0.0.1:54379. A token, user information, query or fragment in the text is
 * refused so the probe never echoes or logs a secret. Supply the token separately.
 */
export function parseExplicitEndpoint(text: string): TcpEndpoint {
  const trimmed = text.trim()
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint is not a valid URL.')
  }
  if (url.protocol !== 'ws:') throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint must use ws://.')
  if (url.username || url.password || url.search || url.hash) {
    throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint must not contain credentials, a query or a fragment. Supply the token separately.')
  }
  if (url.pathname && url.pathname !== '/') throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint must not contain a path.')
  // A URL hides the default port, so port 80 has to be recognized from the text.
  const port = url.port ? Number(url.port) : /:80\/?$/.test(trimmed) ? 80 : 0
  if (!isValidPort(port)) throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint must name a port.')
  if (!isLoopbackHost(url.hostname)) throw new DetailedApiError('AGENT_HOST_ENDPOINT_REFUSED', 'The endpoint host is not a loopback address.')
  return { type: 'tcp', host: url.hostname, port }
}
