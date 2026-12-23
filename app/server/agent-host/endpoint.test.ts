import { describe, expect, it } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { isLoopbackHost, isValidPort, isWellFormedHost, parseExplicitEndpoint, webSocketUrl } from './endpoint.js'

const refusal = (run: () => unknown): DetailedApiError => {
  try {
    run()
  } catch (error) {
    if (error instanceof DetailedApiError) return error
    throw error
  }
  throw new Error('Expected the call to be refused.')
}

describe('loopback check', () => {
  it('accepts only the canonical loopback spellings', () => {
    for (const host of ['127.0.0.1', '127.1.2.3', '127.255.255.255', '127.0.0.0', 'localhost', 'LOCALHOST', '::1', '[::1]']) expect(isLoopbackHost(host), host).toBe(true)
  })

  it('refuses every other address, including look-alikes and malformed forms', () => {
    for (const host of [
      '',
      '0.0.0.0',
      '10.0.0.5',
      '192.168.1.2',
      '8.8.8.8',
      'example.com',
      '127.0.0.1.example.com',
      'localhost.example.com',
      '127.0.0.256',
      '127.0.0',
      '::',
      '::ffff:127.0.0.1',
      ' 127.0.0.1 ',
      '127.0.0.1\n',
      '127.0.0.1\u0000',
      '[::1',
      '::1]',
      '[127.0.0.1]',
      '[localhost]',
      '127.0.0.08',
      '127.0.0.09',
      '127.0.0.010',
      '127.000.000.001',
      '0127.0.0.1',
      '2130706433',
      '0x7f.0.0.1',
    ]) {
      expect(isLoopbackHost(host), JSON.stringify(host)).toBe(false)
    }
  })

  it('accepts only real port numbers', () => {
    for (const port of [1, 80, 54379, 65535]) expect(isValidPort(port), String(port)).toBe(true)
    for (const port of [0, -1, 65536, 1.5, Number.NaN, '80', null, undefined]) expect(isValidPort(port), String(port)).toBe(false)
  })
})

describe('well-formed host', () => {
  it('accepts addresses and hostnames, whether or not they are loopback', () => {
    for (const host of ['127.0.0.1', '10.0.0.9', '127.0.0.08', 'example.com', 'a-b.example.com', 'localhost', 'A.B.C', '::1', '[::1]', 'fe80::1', '[2001:db8::1]', '::ffff:10.0.0.1']) expect(isWellFormedHost(host), host).toBe(true)
  })

  it('refuses anything that carries other characters, so a stored host is always safe to print', () => {
    for (const host of [
      '',
      'a b',
      'a/b',
      'a@b',
      'a?b',
      'a#b',
      'a\\b',
      '\u001b]0;PWNED\u0007\u001b[2J',
      'host\n',
      '[::1',
      '::1]',
      '-bad.example.com',
      'bad-.example.com',
      'a..b',
      '.a',
      'a.',
      'exämple.com',
      `${'a'.repeat(64)}.example.com`,
      'a'.repeat(256),
      'zz:zz',
      '[]',
    ]) {
      expect(isWellFormedHost(host), JSON.stringify(host.slice(0, 40))).toBe(false)
    }
  })

  it('answers a long hostile string quickly', () => {
    const started = Date.now()
    for (const text of [`${'a-'.repeat(120)}!`, `${'a.'.repeat(120)}!`, '1.'.repeat(120), ':'.repeat(255), `[${':'.repeat(250)}`]) isWellFormedHost(text)
    expect(Date.now() - started).toBeLessThan(250)
  })
})

describe('web socket address', () => {
  it('puts the token in the standard query parameter and encodes it', () => {
    expect(webSocketUrl({ type: 'tcp', host: '127.0.0.1', port: 54379 }, 'a-b_c')).toBe('ws://127.0.0.1:54379/?tkn=a-b_c')
    const encoded = webSocketUrl({ type: 'tcp', host: 'localhost', port: 1234 }, 'a b&c=d/é')
    expect(new URL(encoded).searchParams.get('tkn')).toBe('a b&c=d/é')
    expect(encoded).not.toContain(' ')
  })

  it('omits the query when the host publishes no token and brackets an IPv6 host', () => {
    expect(webSocketUrl({ type: 'tcp', host: '127.0.0.1', port: 9 }, undefined)).toBe('ws://127.0.0.1:9/')
    expect(webSocketUrl({ type: 'tcp', host: '::1', port: 9 }, 't')).toBe('ws://[::1]:9/?tkn=t')
    expect(webSocketUrl({ type: 'tcp', host: '[::1]', port: 9 }, 't')).toBe('ws://[::1]:9/?tkn=t')
  })

  it('refuses a host that is not loopback before building any address', () => {
    expect(refusal(() => webSocketUrl({ type: 'tcp', host: '10.1.2.3', port: 9 }, 'secret')).code).toBe('AGENT_HOST_ENDPOINT_REFUSED')
    expect(refusal(() => webSocketUrl({ type: 'tcp', host: 'example.com', port: 9 }, 'secret')).detail).not.toContain('secret')
  })

  it('refuses a malformed host with a coded error and never a TypeError', () => {
    for (const host of ['[::1', '::1]', '[127.0.0.1]', '[localhost]', '127.0.0.08', '127.0.0.09', '127.0.0.1/evil', 'a b']) {
      expect(refusal(() => webSocketUrl({ type: 'tcp', host, port: 9 }, 'secret')).code, host).toBe('AGENT_HOST_ENDPOINT_REFUSED')
    }
    expect(refusal(() => webSocketUrl({ type: 'tcp', host: '127.0.0.1', port: 0 }, 'secret')).code).toBe('AGENT_HOST_ENDPOINT_REFUSED')
  })
})

describe('explicit endpoint', () => {
  it('reads a loopback ws address', () => {
    expect(parseExplicitEndpoint('ws://127.0.0.1:54379')).toEqual({ type: 'tcp', host: '127.0.0.1', port: 54379 })
    expect(parseExplicitEndpoint(' ws://localhost:8080/ ')).toEqual({ type: 'tcp', host: 'localhost', port: 8080 })
    expect(parseExplicitEndpoint('ws://[::1]:9000')).toEqual({ type: 'tcp', host: '[::1]', port: 9000 })
  })

  it('recognizes port 80, which a URL does not spell out', () => {
    expect(parseExplicitEndpoint('ws://127.0.0.1:80')).toEqual({ type: 'tcp', host: '127.0.0.1', port: 80 })
    expect(parseExplicitEndpoint('ws://localhost:80/')).toEqual({ type: 'tcp', host: 'localhost', port: 80 })
  })

  it('refuses anything that could carry a secret or leave the machine', () => {
    for (const text of [
      'not a url',
      '',
      'http://127.0.0.1:80',
      'wss://127.0.0.1:443',
      'ws://user:pass@127.0.0.1:9',
      'ws://127.0.0.1:9?tkn=secret',
      'ws://127.0.0.1:9#fragment',
      'ws://127.0.0.1:9/agent',
      'ws://127.0.0.1',
      'ws://127.0.0.1:0',
      'ws://10.0.0.5:9',
      'ws://example.com:9',
    ]) {
      expect(refusal(() => parseExplicitEndpoint(text)).code, text).toBe('AGENT_HOST_ENDPOINT_REFUSED')
    }
  })

  it('never echoes the refused text, which may hold a token', () => {
    const error = refusal(() => parseExplicitEndpoint('ws://127.0.0.1:9?tkn=topsecret'))
    expect(error.detail).not.toContain('topsecret')
    expect(error.message).not.toContain('topsecret')
  })
})
