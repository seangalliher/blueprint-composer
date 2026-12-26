import { blueprintJsonSchema } from '../../src/domain/blueprint.js'
import type { NativeOutputFailure } from '../generator.js'
import type { ErrorCode } from '../errors.js'
import { ApiError, DetailedApiError } from '../errors.js'
import { cleanText } from './text.js'

/** The checks of a Copilot-hosted generation, in the order that they run, so that a failure says where to look. */
export const HOST_GENERATION_CHECKS = [
  'host-connection', 'host-credential', 'host-timeout',
  'turn-cancelled', 'turn-timeout', 'turn-failed', 'containment', 'credential-not-revoked',
  'secret-echo', 'output-empty', 'output-too-large', 'output-truncated', 'output-not-json', 'output-shape', 'freshness',
  'no-steps', 'invalid-step', 'step-without-evidence', 'step-unknown-source', 'step-without-quote', 'quote-not-in-documents',
  'schema', 'structure', 'unsafe-narrative',
  'other',
] as const

export type HostGenerationCheck = (typeof HOST_GENERATION_CHECKS)[number]

/**
 * A rejection that says which check failed. Its detail goes to the log of the server, so it is written from fixed wording, numbers
 * and names that the Composer defines. It never holds text that a document, the model or the host wrote: a node id, the name of a
 * property, the message of a host or of a parser can all be that text.
 */
export class HostGenerationError extends DetailedApiError {
  readonly check: HostGenerationCheck

  readonly hostKind?: HostErrorKind

  constructor(code: ErrorCode, check: HostGenerationCheck, detail: string, kind?: HostErrorKind) {
    super(code, detail)
    this.name = 'HostGenerationError'
    this.check = check
    if (kind !== undefined) this.hostKind = kind
  }
}

export interface HostGenerationDiagnostic {
  readonly at: string
  readonly code: ErrorCode
  readonly check: HostGenerationCheck
  /** What the check found, in the wording of the Composer. */
  readonly detail: string
  readonly elapsedMs: number
  /** How the turn of the host ended, when there was one. */
  readonly turnOutcome: string | null
  /** The length of the text that the model returned. */
  readonly outputChars: number | null
  readonly documents: number
  readonly documentChars: number
}

export interface HostGenerationFacts {
  readonly now: Date
  readonly elapsedMs: number
  readonly turnOutcome: string | null
  readonly outputChars: number | null
  readonly documents: number
  readonly documentChars: number
  /** Removes the credential that was lent for the turn from a text. */
  readonly redact?: (text: string) => string
}

const DETAIL_LIMIT = 300
const TOKEN = /\b(?:gh[opusr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,})\b/g

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function checkOfCode(code: ErrorCode): HostGenerationCheck {
  if (code === 'AGENT_HOST_TIMEOUT') return 'host-timeout'
  if (code === 'AGENT_HOST_AUTH_REFUSED' || code.startsWith('AGENT_HOST_CREDENTIAL')) return 'host-credential'
  return code.startsWith('AGENT_HOST_') ? 'host-connection' : 'other'
}

/** What an error that no check named says. The messages of such an error can hold the host's words, so only its code and its class are used. */
function fixedDetail(check: HostGenerationCheck, error: unknown): string {
  if (check === 'host-connection') return 'The host could not be reached, or it did not complete its handshake.'
  if (check === 'host-credential') return 'The credential could not be read, or the host refused it.'
  if (check === 'host-timeout') return 'The host did not answer in time.'
  if (error instanceof ApiError) return `The error ${error.code} is not one of the checks.`
  const name = error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(error.name) ? error.name : 'Something'
  return `${name} was thrown, which is not one of the checks.`
}

/**
 * The record of a failed generation. The detail is a last line of defense and not the way that nothing of a document gets in: whatever
 * the detail holds is flattened to one line with its control characters removed before a credential is taken out of it, so that a
 * credential cannot be put back together by what is removed after, and it is cut to 300 characters last.
 */
export function describeHostFailure(error: unknown, facts: HostGenerationFacts): HostGenerationDiagnostic {
  const check: HostGenerationCheck = error instanceof HostGenerationError ? error.check : error instanceof ApiError ? checkOfCode(error.code) : 'other'
  const flat = cleanText(collapse(error instanceof HostGenerationError ? error.detail : fixedDetail(check, error)), 4000)
  const redacted = (facts.redact ? facts.redact(flat) : flat).replace(TOKEN, '[redacted]')
  return {
    at: facts.now.toISOString(),
    code: error instanceof ApiError ? error.code : 'INTERNAL_ERROR',
    check,
    detail: redacted.slice(0, DETAIL_LIMIT),
    elapsedMs: Math.max(0, Math.round(facts.elapsedMs)),
    turnOutcome: facts.turnOutcome,
    outputChars: facts.outputChars,
    documents: facts.documents,
    documentChars: facts.documentChars,
  }
}

/** One line for the terminal of the server. */
export function formatHostGenerationDiagnostic(diagnostic: HostGenerationDiagnostic): string {
  const turn = diagnostic.turnOutcome ? `turn ${diagnostic.turnOutcome}${diagnostic.outputChars === null ? '' : `, ${diagnostic.outputChars} characters of output`}` : 'no turn'
  return `Copilot host generation failed after ${(diagnostic.elapsedMs / 1000).toFixed(1)} s: ${diagnostic.code}, check ${diagnostic.check}. ${diagnostic.detail} (${turn}; ${diagnostic.documents} document(s), ${diagnostic.documentChars} characters sent.)`
}

/** An output that could not be read: nothing, too long, cut short, not JSON, or JSON of another shape. No text of it is kept. */
export function unreadableOutputError(failure: NativeOutputFailure, layer: number, text: string, byteLimit: number): HostGenerationError {
  const inside = layer > 0 ? ' inside a wrapper' : ''
  if (failure === 'empty') return new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'output-empty', 'The host returned no text.')
  if (failure === 'too-large') return new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'output-too-large', `The output is ${Buffer.byteLength(text, 'utf8')} bytes, over the limit of ${byteLimit}.`)
  if (failure === 'cut-short') return new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'output-truncated', `The output ends before its JSON is complete${inside} (${text.length} characters).`)
  if (failure === 'not-json') {
    const first = text.trimStart()[0]
    const beginning = first === '{' ? 'starts like a JSON object' : first === '`' ? 'starts with a code fence' : 'starts with other text'
    return new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'output-not-json', `The output is not JSON${inside}: it ${beginning} (${text.length} characters).`)
  }
  return new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'output-shape', 'The output is JSON, but not a blueprint with nodes and edges, alone or in an output, outputs or result wrapper.')
}

/** The graph rules that `validateBlueprint` states, by their fixed wording without the id that each one names. */
const STRUCTURAL_KINDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Duplicate (?:source|node|edge) ID: /, 'duplicate-id'],
  [/^Edge .+ has a dangling endpoint: /, 'dangling-edge'],
  [/^Public documentation source .+ needs an HTTPS URL\.$/, 'source-needs-url'],
  [/^Source .+ URL must not contain credentials\.$/, 'source-url-credentials'],
  [/^Node .+ references missing evidence: /, 'missing-evidence'],
  [/^Node .+ repeats an evidence reference\.$/, 'repeated-evidence'],
  [/^Agent .+ needs explicit instructions\.$/, 'agent-without-instructions'],
  [/^Only a trigger can define a workflow start\.$/, 'start-trigger'],
  [/^Only agent steps can select a model: /, 'model-on-non-agent'],
  [/^End node .+ must not have outgoing edges\.$/, 'end-with-outgoing-edge'],
  [/^Trigger .+ must not have incoming edges\.$/, 'trigger-with-incoming-edge'],
  [/^Node .+ has no continuation or end path\.$/, 'no-continuation'],
  [/^(?:Approval|Decision) .+ needs distinct, labeled outcome branches with different destinations\.$/, 'branches'],
  [/^Blueprint needs exactly one start trigger\.$/, 'start-trigger'],
  [/^Blueprint needs at least one end node\.$/, 'no-end'],
  [/^Node .+ is unreachable from the start trigger\.$/, 'unreachable'],
  [/^Node .+ cannot reach an end node\.$/, 'cannot-reach-end'],
  [/^Action .+ has a path bypassing explicit human approval\.$/, 'approval-bypass'],
]

/** Which graph rules a blueprint broke and how many times each, in the names above, and nothing of the ids. */
export function structuralKinds(errors: readonly string[]): string {
  const counts = new Map<string, number>()
  for (const error of errors) {
    const kind = STRUCTURAL_KINDS.find(([pattern]) => pattern.test(error))?.[1] ?? 'other'
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return [...counts].map(([kind, count]) => count > 1 ? `${kind} x${count}` : kind).join(', ')
}

function collectFieldNames(schema: unknown, names = new Set<string>(), seen = new Set<unknown>()): Set<string> {
  if (!schema || typeof schema !== 'object' || seen.has(schema)) return names
  seen.add(schema)
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'properties' && value && typeof value === 'object') for (const name of Object.keys(value)) names.add(name)
    collectFieldNames(value, names, seen)
  }
  return names
}

/** The names of the fields of a blueprint. A property that a model adds has the name that the model chose, so it is not one of them. */
const KNOWN_FIELDS = collectFieldNames(blueprintJsonSchema)

function safePath(path: readonly PropertyKey[]): string {
  const text = path.map(part => typeof part === 'number' ? `[${part}]` : typeof part === 'string' && KNOWN_FIELDS.has(part) ? `.${part}` : '.?').join('').replace(/^\./, '')
  return text || 'the blueprint'
}

/** What the first of the schema's problems was, by its code and where it was, with the names of fields of the blueprint only. */
export function schemaProblem(issues: ReadonlyArray<{ readonly code: string; readonly path: readonly PropertyKey[] }>): string {
  const first = issues[0]
  const code = first && /^[a-z_]{1,40}$/.test(first.code) ? first.code : 'unknown'
  return `The blueprint does not match the schema: ${issues.length} problem(s), the first is ${code} at ${first ? safePath(first.path) : 'the blueprint'}.`
}

/** The kinds of error that a host can end a turn with, by the Composer's own names. The type that a host writes is never kept, because it is the host's text. */
export const HOST_ERROR_KINDS = ['rate-limit', 'quota', 'timeout', 'auth', 'filtered', 'length', 'cancelled', 'service', 'unknown'] as const

export type HostErrorKind = (typeof HOST_ERROR_KINDS)[number]

const HOST_ERROR_WORDS: ReadonlyArray<readonly [HostErrorKind, ReadonlySet<string>]> = [
  ['rate-limit', new Set(['ratelimit', 'ratelimited', 'throttle', 'throttled', 'throttling', 'toomany', '429'])],
  ['quota', new Set(['quota', 'billing', 'premium', 'entitlement'])],
  ['timeout', new Set(['timeout', 'timedout', 'deadline'])],
  ['auth', new Set(['auth', 'authentication', 'authorization', 'unauthorized', 'forbidden', 'token', 'credential', 'credentials', 'permission', '401', '403'])],
  ['filtered', new Set(['filter', 'filtered', 'policy', 'safety', 'moderation', 'refusal', 'refused', 'violation'])],
  ['length', new Set(['length', 'context', 'toolong', 'toolarge', 'maxtokens'])],
  ['cancelled', new Set(['cancel', 'cancelled', 'canceled', 'abort', 'aborted', 'interrupted'])],
  ['service', new Set(['network', 'connection', 'socket', 'fetch', 'dns', 'offline', 'unavailable', 'overloaded', 'server', 'capacity', 'busy'])],
]

/** Which kind of error the type of a host's error says it is. The answer is one of the names above and never the type itself. */
export function hostErrorKind(type: unknown): HostErrorKind {
  if (typeof type !== 'string') return 'unknown'
  const tokens = type.slice(0, 200).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const words = new Set(tokens)
  for (let index = 0; index + 1 < tokens.length; index += 1) words.add(`${tokens[index]!}${tokens[index + 1]!}`)
  const found = HOST_ERROR_WORDS.find(([, vocabulary]) => [...words].some(word => vocabulary.has(word)))
  if (found) return found[0]
  return [...words].some(word => /^5\d\d$/.test(word)) ? 'service' : 'unknown'
}
