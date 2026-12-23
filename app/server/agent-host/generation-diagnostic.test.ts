import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ApiError, DetailedApiError } from '../errors.js'
import {
  HostGenerationError,
  describeHostFailure,
  formatHostGenerationDiagnostic,
  hostErrorKind,
  schemaProblem,
  structuralKinds,
  unreadableOutputError,
  type HostGenerationFacts,
} from './generation-diagnostic.js'

const NOW = new Date('2026-12-20T20:00:00.000Z')

function facts(overrides: Partial<HostGenerationFacts> = {}): HostGenerationFacts {
  return { now: NOW, elapsedMs: 31_204.6, turnOutcome: 'completed', outputChars: 4096, documents: 1, documentChars: 3201, ...overrides }
}

describe('describing a failed generation (#112)', () => {
  it('keeps the code, the check and the counts of a rejection that says which check failed', () => {
    const error = new HostGenerationError('NATIVE_OUTPUT_INVALID', 'step-unknown-source', 'Step 2 of 9 cites a source that is neither a document nor a quote of the output.')
    expect(describeHostFailure(error, facts())).toEqual({
      at: '2026-12-20T20:00:00.000Z', code: 'NATIVE_OUTPUT_INVALID', check: 'step-unknown-source',
      detail: 'Step 2 of 9 cites a source that is neither a document nor a quote of the output.',
      elapsedMs: 31_205, turnOutcome: 'completed', outputChars: 4096, documents: 1, documentChars: 3201,
    })
  })

  it('writes an error that no check named from its code and its class, never from its message, which can hold what a host wrote', () => {
    const hostWords = 'SSN-123-45-6789 is in the document'
    const described = (error: unknown) => describeHostFailure(error, facts({ turnOutcome: null, outputChars: null }))
    expect(described(new DetailedApiError('AGENT_HOST_TIMEOUT', hostWords))).toMatchObject({ check: 'host-timeout', detail: 'The host did not answer in time.', turnOutcome: null, outputChars: null })
    expect(described(new DetailedApiError('AGENT_HOST_AUTH_REFUSED', hostWords))).toMatchObject({ check: 'host-credential', detail: 'The credential could not be read, or the host refused it.' })
    expect(described(new DetailedApiError('AGENT_HOST_CREDENTIAL_UNAVAILABLE', hostWords)).check).toBe('host-credential')
    expect(described(new DetailedApiError('AGENT_HOST_UNREACHABLE', hostWords))).toMatchObject({ check: 'host-connection', detail: 'The host could not be reached, or it did not complete its handshake.' })
    expect(described(new DetailedApiError('AGENT_HOST_PROTOCOL_UNSUPPORTED', hostWords)).check).toBe('host-connection')
    expect(described(new DetailedApiError('INVALID_REQUEST', hostWords))).toMatchObject({ code: 'INVALID_REQUEST', check: 'other', detail: 'The error INVALID_REQUEST is not one of the checks.' })
    expect(described(new ApiError('NATIVE_OUTPUT_INVALID'))).toMatchObject({ code: 'NATIVE_OUTPUT_INVALID', check: 'other' })
    expect(described(new TypeError(hostWords))).toMatchObject({ code: 'INTERNAL_ERROR', check: 'other', detail: 'TypeError was thrown, which is not one of the checks.' })
    const named = new Error(hostWords)
    named.name = hostWords
    expect(described(named).detail).toBe('Something was thrown, which is not one of the checks.')
    expect(described('boom').detail).toBe('Something was thrown, which is not one of the checks.')
    for (const error of [new DetailedApiError('AGENT_HOST_TIMEOUT', hostWords), new TypeError(hostWords), named]) expect(JSON.stringify(described(error))).not.toContain('SSN')
  })

  it('takes a credential out after the control characters, so that it cannot be put back together by what is removed, and cuts the detail last', () => {
    const token = 'gho_0123456789abcdefABCDEF'
    const lent = 'a-credential-that-was-lent'
    const detail = [
      `rate limit\n\tfor ${token.slice(0, 8)}\u0000${token.slice(8)}`,
      `and ${lent.slice(0, 10)}\u0007${lent.slice(10)}`,
      'x '.repeat(400),
    ].join(' ')
    const diagnostic = describeHostFailure(new HostGenerationError('NATIVE_OUTPUT_INVALID', 'turn-failed', detail), facts({ redact: text => text.replaceAll(lent, '[redacted]') }))
    expect(diagnostic.detail.startsWith('rate limit for [redacted] and [redacted] x x')).toBe(true)
    expect(diagnostic.detail).not.toMatch(/gho_|credential-that|a-credential/)
    for (const control of ['\u0000', '\u0007', '\n', '\t']) expect(diagnostic.detail).not.toContain(control)
    expect(diagnostic.detail).toHaveLength(300)
  })

  it('writes one line for a terminal, that says what was seen and how much was sent', () => {
    const error = new HostGenerationError('AGENT_HOST_TIMEOUT', 'turn-timeout', 'Copilot agent host timed out before completing the blueprint, 120012 ms into the turn.')
    const line = formatHostGenerationDiagnostic(describeHostFailure(error, facts({ elapsedMs: 123_456, turnOutcome: 'timeout', outputChars: 0, documents: 2, documentChars: 5000 })))
    expect(line).toBe('Copilot host generation failed after 123.5 s: AGENT_HOST_TIMEOUT, check turn-timeout. Copilot agent host timed out before completing the blueprint, 120012 ms into the turn. (turn timeout, 0 characters of output; 2 document(s), 5000 characters sent.)')
    const none = formatHostGenerationDiagnostic(describeHostFailure(new DetailedApiError('AGENT_HOST_UNREACHABLE', 'closed'), facts({ turnOutcome: null, outputChars: null })))
    expect(none).toContain('(no turn; 1 document(s), 3201 characters sent.)')
  })
})

describe('naming why an output could not be read (#112)', () => {
  it('tells nothing, too long, cut short, not JSON and another shape apart, with numbers and no text of the output', () => {
    expect(unreadableOutputError('empty', 0, '', 100)).toMatchObject({ check: 'output-empty', detail: 'The host returned no text.' })
    expect(unreadableOutputError('too-large', 0, 'abcdefghij', 4)).toMatchObject({ check: 'output-too-large', detail: 'The output is 10 bytes, over the limit of 4.' })
    expect(unreadableOutputError('cut-short', 0, '{"nodes":[', 100)).toMatchObject({ check: 'output-truncated', detail: 'The output ends before its JSON is complete (10 characters).' })
    expect(unreadableOutputError('cut-short', 1, '{"output":"{', 100).detail).toBe('The output ends before its JSON is complete inside a wrapper (12 characters).')
    expect(unreadableOutputError('not-json', 0, '  Here is the blueprint {', 100)).toMatchObject({ check: 'output-not-json', detail: 'The output is not JSON: it starts with other text (25 characters).' })
    expect(unreadableOutputError('not-json', 0, '```json\n{', 100).detail).toBe('The output is not JSON: it starts with a code fence (9 characters).')
    expect(unreadableOutputError('not-json', 2, '{"a": 1}}', 100).detail).toBe('The output is not JSON inside a wrapper: it starts like a JSON object (9 characters).')
    expect(unreadableOutputError('shape', 0, '[1]', 100)).toMatchObject({ check: 'output-shape' })
    expect(unreadableOutputError('not-json', 0, 'SSN-123-45-6789 in prose', 100).detail).not.toContain('SSN')
  })
})

describe('naming which graph rules a blueprint broke (#112)', () => {
  it('counts each rule by a name of the Composer and keeps nothing of the ids that the messages name', () => {
    expect(structuralKinds([
      'Node SSN-123-45-6789 has no continuation or end path.',
      'Node SSN-123-45-6789 cannot reach an end node.',
      'Decision choose-path needs distinct, labeled outcome branches with different destinations.',
      'Approval approve needs distinct, labeled outcome branches with different destinations.',
      'Blueprint needs exactly one start trigger.',
      'something that is not a rule: SSN-123-45-6789',
    ])).toBe('no-continuation, cannot-reach-end, branches x2, start-trigger, other')
  })

  it('knows every rule that validateBlueprint states, so that a change in its wording is seen here', () => {
    const source = readFileSync(new URL('../../src/domain/blueprint.ts', import.meta.url), 'utf8')
    const messages = [...source.matchAll(/errors\.push\((`[^`]*`|'[^']*')\)/g)].map(match => match[1]!.slice(1, -1).replace(/\$\{([^}]*)\}/g, (_whole, expression: string) => expression.includes("'Approval'") ? 'Approval' : expression === 'label' ? 'node' : 'x'))
    expect(messages.length).toBeGreaterThanOrEqual(17)
    for (const message of messages) expect(structuralKinds([message]), message).not.toBe('other')
  })
})

describe('naming the first problem of a schema without naming what the model wrote (#112)', () => {
  it('uses the code of the problem and the names of the fields of a blueprint, and a question mark for any other name', () => {
    expect(schemaProblem([{ code: 'unrecognized_keys', path: ['nodes', 2, 'SSN-123-45-6789'] }, { code: 'too_small', path: ['nodes', 1, 'lane'] }])).toBe('The blueprint does not match the schema: 2 problem(s), the first is unrecognized_keys at nodes[2].?.')
    expect(schemaProblem([{ code: 'too_small', path: ['nodes', 0, 'evidenceIds', 3] }])).toContain('at nodes[0].evidenceIds[3].')
    expect(schemaProblem([{ code: 'custom', path: [] }])).toContain('at the blueprint.')
    expect(schemaProblem([{ code: 'SSN: 123 and more', path: [Symbol('SSN')] }])).toBe('The blueprint does not match the schema: 1 problem(s), the first is unknown at ?.')
  })

  it('names the kind of error that the type of a host error says, from a list of the Composer\'s own names, and never the type itself', () => {
    const kinds: Record<string, string[]> = {
      'rate-limit': ['rate_limit', 'rateLimited', 'RATE_LIMIT_EXCEEDED', 'throttled', 'too_many_requests', '429'],
      quota: ['quota_exceeded', 'billing_error', 'PremiumRequests'],
      timeout: ['timeout', 'TimedOut', 'request_timed_out', 'deadline_exceeded'],
      auth: ['unauthorized', 'auth_failed', 'invalid_token', '403'],
      filtered: ['content_filter', 'filtered', 'policy_violation'],
      length: ['context_length_exceeded', 'max_tokens'],
      cancelled: ['canceled', 'aborted'],
      service: ['network_error', 'service_unavailable', 'overloaded', 'internal_server_error', '503'],
      unknown: ['generation_failed', 'EmployeeAliceSSN-123-45-6789', 'Project Falcon payroll and more', '', 'x'.repeat(500)],
    }
    for (const [kind, types] of Object.entries(kinds)) for (const type of types) expect(hostErrorKind(type), type).toBe(kind)
    for (const type of [7, undefined, null, {}]) expect(hostErrorKind(type), String(type)).toBe('unknown')
  })
})
