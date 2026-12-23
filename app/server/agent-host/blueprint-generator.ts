import { randomUUID } from 'node:crypto'
import { blueprintJsonSchema, validateBlueprint } from '../../src/domain/blueprint.js'
import type { Blueprint, EvidenceSource, GenerationRequest } from '../../src/domain/contracts.js'
import { ApiError, DetailedApiError } from '../errors.js'
import {
  buildNativeInstructions,
  readNativeOutput,
  verifyFreshOutput,
  type BlueprintGenerator,
  type GeneratorContext,
} from '../generator.js'
import { MAX_JSON_BYTES, blueprintSchema, hasUnsafeNarrative } from '../validation.js'
import type { AgentHostConnection } from './connection.js'
import { createDenyAllPermissionHandler } from './containment.js'
import type { GitHubCredential } from './credential.js'
import {
  HostGenerationError,
  describeHostFailure,
  hostErrorKind,
  schemaProblem,
  structuralKinds,
  unreadableOutputError,
  type HostGenerationDiagnostic,
} from './generation-diagnostic.js'

export const AGENT_HOST_CONSENT_DISCLOSURE =
  'Document content is sent to GitHub Copilot endpoints under your signed-in GitHub account and uses its Copilot entitlement. An eligible validation failure can prompt one extra answer in the same session, which can use more credits. The correction sends only a rule and does not resend documents. Built-in host tools remain denied by default. Declining consent sends nothing and leaves deterministic local extraction available.'

export interface AgentHostWorkspaceConsent {
  readonly workspaceId: string
  readonly accepted: boolean
  readonly acknowledgedDisclosure: boolean
  readonly disclosureVersion?:number
  readonly updatedAt: string
}

export interface AgentHostGeneratorOptions {
  /** Opens a fresh connection to a running standalone Copilot agent host (or returns a test connection). */
  readonly openConnection: () => Promise<AgentHostConnection>
  /** Reads the current per-workspace consent state. Must return accepted+acknowledgedDisclosure=true to send content. */
  readonly getConsent: () => AgentHostWorkspaceConsent | undefined
  /** Optional turn-scoped GitHub credential (lent for the turn and always revoked in finally). */
  readonly credential?: GitHubCredential
  /** Optional model ID override. */
  readonly model?: string
  /** Optional provider override (defaults to advertised copilotcli/copilot). */
  readonly provider?: string
  /** Turn timeout in milliseconds (defaults to 120s). */
  readonly turnTimeoutMs?: number
  /** Optional streaming delta callback for live progress display. */
  readonly onDelta?: (chunk: string) => void
  /** Called once with a record of a failed generation, that holds no text of a document, for the log of the server. */
  readonly onCorrection?:()=>void
  readonly onFailure?: (diagnostic: HostGenerationDiagnostic) => void
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

// Map normalized UTF-16 positions to the staged source once per document.
// Quotes are trimmed before matching, so neither endpoint is whitespace.
function indexedPassage(raw: string) {
  const collapsed = collapseWhitespace(raw)
  const offsets = new Uint32Array(collapsed.length)
  let cursor = 0
  for (const match of raw.matchAll(/\S+/g)) {
    if (cursor) cursor++ // The single normalized space between runs.
    for (let i = 0; i < match[0].length; i++) offsets[cursor++] = match.index + i
  }
  return {
    collapsed,
    passage(start: number, length: number) {
      return raw.slice(offsets[start], offsets[start + length - 1]! + 1)
    },
  }
}

function stripOptionalJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i)
  return fenced?.[1] ? fenced[1].trim() : trimmed
}

/**
 * Reuses `buildNativeInstructions` from `server/generator.ts` and appends the strict verbatim-quote
 * evidence requirement so every proposed blueprint step cites exact passages from the supplied documents (#23).
 */
export function buildHostProseInstructions(request: GenerationRequest, freshnessId: string): string {
  const base = buildNativeInstructions(request, freshnessId)
  const rawSchema = JSON.parse(JSON.stringify(blueprintJsonSchema)) as Record<string, unknown>
  const properties = (rawSchema.properties && typeof rawSchema.properties === 'object' ? rawSchema.properties : {}) as Record<string, unknown>
  const schema = {
    ...rawSchema,
    properties: {
      ...properties,
      generator: { type: 'string', const: 'copilot-host' },
    },
  }
  return [
    base,
    '',
    'REQUIRED_BLUEPRINT_JSON_SCHEMA:',
    JSON.stringify(schema),
    'END_REQUIRED_BLUEPRINT_JSON_SCHEMA.',
    '',
    'VERBATIM_EVIDENCE_REQUIREMENTS:',
    '- In `sources`, include one quoted evidence entry for each cited passage (with id such as `quote-1`, `quote-2`, ...), where `text` is an EXACT verbatim quote copied word-for-word (preserving punctuation and numbers) from the supplied documents.',
    '- Every node in `nodes` MUST reference at least one verbatim quote source ID in `evidenceIds` whose `text` appears verbatim in the supplied documents.',
    '- Copy table escape characters exactly as supplied. Keep the backslash before a literal pipe or fence marker and escape the backslash in JSON.',
    '- Never paraphrase or alter numbers/punctuation inside quoted `sources[].text`. Any step without verifiable verbatim evidence will be rejected.',
    '',
    'ROLE_AND_SYSTEM_REQUIREMENTS:',
    '- Set each node `lane` to the role, team or person that the document names as doing that step, in the document\'s own words. Use a generic lane such as "Process owner" only when the document names no one.',
    '- When a step names a system or application, write its name in the node `description` exactly as the document spells it, for example "Dynamics 365 Supply Chain Management". Do not abbreviate it and do not add a system that the document does not name.',
  ].join('\n')
}

/**
 * Verifies a raw model output against the freshness ID, verbatim source-quote contract, existing zod
 * `blueprintSchema`, and `validateBlueprint`. Rejects any step lacking verbatim evidence — never repairs (#23).
 */
export function verifyHostBlueprintOutput(
  rawText: string,
  request: GenerationRequest,
  freshnessId: string,
  options: { createdAt?: string; persistedId?: string } = {},
): Blueprint {
  const readable = stripOptionalJsonFence(rawText)
  const reading = readNativeOutput(readable)
  if (!reading.ok) throw unreadableOutputError(reading.failure, reading.layer, readable, MAX_JSON_BYTES)
  let fresh: Record<string, unknown>
  try {
    fresh = verifyFreshOutput(reading.value, freshnessId) as Record<string, unknown>
  } catch {
    throw new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'freshness', 'The output does not carry the id that this request gave it, so it is not an answer to this request.')
  }

  const suppliedDocs = request.documents.map(doc => ({
    id: doc.id,
    title: doc.title,
    kind: doc.kind,
    provenance: doc.provenance ?? 'user',
    url: doc.url,
    ...indexedPassage(doc.text),
    raw: doc.text,
  }))
  const suppliedDocsById = new Map(suppliedDocs.map(doc => [doc.id, doc]))
  const suppliedIds = new Set(suppliedDocs.map(doc => doc.id))

  const rawSources = Array.isArray(fresh.sources) ? fresh.sources : []
  const verifiedQuoteSources: EvidenceSource[] = []
  const verifiedQuoteIds = new Set<string>()
  const seenSourceIds = new Set<string>(suppliedIds)

  let evidenceBytes = 0
  const overBudget = () => new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'schema',
    'The complete blueprint with source passages exceeds the save limit. Use shorter excerpts or split the procedure.')
  for (const [index, item] of rawSources.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const quoteText = typeof rec.text === 'string' ? rec.text.trim() : ''
    if (!id || !quoteText) continue

    const collapsedQuote = collapseWhitespace(quoteText)
    if (collapsedQuote.length < 10) continue

    // If the entry reuses a supplied document ID, verify ONLY against that exact document (never another document).
    const ownSuppliedDoc = suppliedDocsById.get(id)
    if (ownSuppliedDoc) {
      if (ownSuppliedDoc.collapsed.includes(collapsedQuote) && ownSuppliedDoc.collapsed.length <= 600) {
        verifiedQuoteIds.add(id)
      }
      continue
    }

    // Separate quote source: must appear verbatim in at least one supplied document.
    const exact = suppliedDocs.find(doc => doc.raw.includes(quoteText))
    const matchingDoc = exact ?? suppliedDocs.find(doc => doc.collapsed.includes(collapsedQuote))
    if (!matchingDoc) {
      throw new HostGenerationError(
        'AGENT_HOST_OUTPUT_REJECTED',
        'quote-not-in-documents',
        `Quoted source ${index + 1} of ${rawSources.length} is text that appears in no document.`,
      )
    }
    if (seenSourceIds.has(id)) continue
    seenSourceIds.add(id)
    verifiedQuoteIds.add(id)
    const passage = exact ? quoteText : matchingDoc.passage(matchingDoc.collapsed.indexOf(collapsedQuote), collapsedQuote.length)
    // A short quote can expand to a long span when the source has whitespace.
    evidenceBytes += Buffer.byteLength(passage)
    if (evidenceBytes > MAX_JSON_BYTES) throw overBudget()
    verifiedQuoteSources.push({
      id,
      title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim().slice(0, 160) : `Excerpt from ${matchingDoc.title}`.slice(0, 160),
      text: passage,
      kind: matchingDoc.kind,
      provenance: matchingDoc.provenance,
      ...(matchingDoc.url ? { url: matchingDoc.url } : {}),
    })
  }

  const rawNodes = Array.isArray(fresh.nodes) ? fresh.nodes : []
  if (rawNodes.length === 0) {
    throw new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'no-steps', 'The output has no steps.')
  }
  for (const [index, node] of rawNodes.entries()) {
    const position = `Step ${index + 1} of ${rawNodes.length}`
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'invalid-step', `${position} is not an object.`)
    }
    const rec = node as Record<string, unknown>
    const evidenceIds = Array.isArray(rec.evidenceIds)
      ? rec.evidenceIds.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      : []
    if (evidenceIds.length === 0) {
      throw new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'step-without-evidence', `${position} cites no evidence; rejected without repair.`)
    }
    const unknownId = evidenceIds.find(id => !seenSourceIds.has(id))
    if (unknownId) {
      throw new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'step-unknown-source', `${position} cites a source that is neither a document nor a quote of the output; rejected without repair.`)
    }
    const hasVerifiedQuote = evidenceIds.some(id => verifiedQuoteIds.has(id))
    if (!hasVerifiedQuote) {
      throw new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'step-without-quote', `${position} cites no quote that appears word for word in a document; rejected without repair.`)
    }
  }

  // Pin authoritative server-controlled fields: preserve original supplied source URLs/provenance, append verified verbatim quotes,
  // strip untrusted model-supplied `agentModel` selections (matching finalizeNativeBlueprint), and pin draft/copilot-host provenance.
  const pinnedSources: EvidenceSource[] = [
    ...request.documents.map(doc => ({
      id: doc.id,
      title: doc.title,
      text: doc.text,
      kind: doc.kind,
      provenance: doc.provenance ?? ('user' as const),
      ...(doc.url ? { url: doc.url } : {}),
      ...(doc.structure ? { structure: doc.structure } : {}),
    })),
    ...verifiedQuoteSources,
  ]

  const sanitizedNodes = rawNodes.map(node => {
    const rec = { ...(node as Record<string, unknown>) }
    delete rec.agentModel
    return rec
  })

  const candidate: Record<string, unknown> = {
    ...fresh,
    id: options.persistedId ?? `host-bp-${randomUUID().slice(0, 12)}`,
    name: request.name.trim(),
    domain: request.domain.trim(),
    version: 1,
    reviewStatus: 'draft',
    generator: 'copilot-host',
    createdAt: options.createdAt ?? new Date().toISOString(),
    sources: pinnedSources,
    nodes: sanitizedNodes,
  }

  const zodChecked = blueprintSchema.safeParse(candidate)
  if (!zodChecked.success) {
    throw new HostGenerationError('AGENT_HOST_OUTPUT_REJECTED', 'schema', schemaProblem(zodChecked.error.issues))
  }
  if (Buffer.byteLength(JSON.stringify(zodChecked.data)) > MAX_JSON_BYTES) throw overBudget()
  const structural = validateBlueprint(zodChecked.data)
  if (!structural.valid) {
    throw new HostGenerationError(
      'AGENT_HOST_OUTPUT_REJECTED',
      'structure',
      `The blueprint breaks ${structural.errors.length} graph rule(s): ${structuralKinds(structural.errors)}.`,
    )
  }
  if (hasUnsafeNarrative(zodChecked.data)) {
    throw new HostGenerationError(
      'AGENT_HOST_OUTPUT_REJECTED',
      'unsafe-narrative',
      'Copilot host blueprint contained unsafe narrative text (code, script, command, or raw URL in process descriptions); rejected without repair.',
    )
  }
  return zodChecked.data
}

interface SeenInTurn {
  turnOutcome: string | null
  outputChars: number | null
}

/**
 * Helper-agent prose-to-blueprint generator backed by a persistent Copilot agent host (#23).
 * - Enforces explicit per-workspace consent before opening any connection or sending content.
 * - Reuses `buildNativeInstructions`, `readNativeOutput`, and `verifyFreshOutput`.
 * - Runs with the deny-all containment handler (`#22`) and turn-scoped credential loan/revoke.
 * - Rejects any step lacking a verified verbatim quote from the supplied documents.
 * - Reports every failure after consent, with the check that failed and no text of a document (#112).
 */
export class AgentHostBlueprintGenerator implements BlueprintGenerator {
  constructor(private readonly options: AgentHostGeneratorOptions) {}

  async generate(request: GenerationRequest, context: GeneratorContext): Promise<Blueprint> {
    const startedAt = Date.now()
    const seen: SeenInTurn = { turnOutcome: null, outputChars: null }
    try {
      return await this.run(request, context, seen)
    } catch (error) {
      this.report(error, request, startedAt, seen)
      throw error
    }
  }

  /** Writes what failed for the log of the server, unless nothing was sent. A log that fails does not change the answer. */
  private report(error: unknown, request: GenerationRequest, startedAt: number, seen: SeenInTurn): void {
    if (!this.options.onFailure || (error instanceof ApiError && error.code === 'AGENT_HOST_CONSENT_REQUIRED')) return
    const credential = this.options.credential
    try {
      this.options.onFailure(describeHostFailure(error, {
        now: new Date(),
        elapsedMs: Date.now() - startedAt,
        turnOutcome: seen.turnOutcome,
        outputChars: seen.outputChars,
        documents: request.documents.length,
        documentChars: request.documents.reduce((total, document) => total + document.text.length, 0),
        ...(credential ? { redact: (text: string) => credential.redact(text) } : {}),
      }))
    } catch { /* the log is not the answer */ }
  }

  private async run(request: GenerationRequest, context: GeneratorContext, seen: SeenInTurn): Promise<Blueprint> {
    const consent = this.options.getConsent()
    if (!consent || !consent.accepted || !consent.acknowledgedDisclosure) {
      throw new DetailedApiError('AGENT_HOST_CONSENT_REQUIRED', AGENT_HOST_CONSENT_DISCLOSURE)
    }
    if (context.signal.aborted) {
      throw new HostGenerationError('AGENT_HOST_TIMEOUT', 'turn-cancelled', 'The request was cancelled before the host was connected.')
    }

    context.onStage('Running native Agent')
    const freshnessId = `fresh-${randomUUID()}`
    const prompt = buildHostProseInstructions(request, freshnessId)
    const containsSecretEcho = (text: string) => (
      Boolean(this.options.credential && this.options.credential.redact(text) !== text)
      || /\b(?:gh[opusr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,})\b/.test(text)
    )
    const correction=(text:string)=>{
      const current=this.options.getConsent()
      if(consent.disclosureVersion!==2 || current?.disclosureVersion!==2 || !current.accepted || !current.acknowledgedDisclosure ||
         current.workspaceId!==consent.workspaceId || current.updatedAt!==consent.updatedAt || !text.includes(freshnessId) ||
         !stripOptionalJsonFence(text).trim().startsWith('{') || /\\u[0-9a-f]{4}|\\x[0-9a-f]{2}|"refusal"\s*:|cannot (?:help|comply)|unable to (?:help|comply)/i.test(text) ||
         containsSecretEcho(text))return
      try{
        verifyHostBlueprintOutput(text,request,freshnessId)
      }catch(error){
        if(!(error instanceof HostGenerationError))return
        const check=error.check
        if(!['structure','schema','quote-not-in-documents','step-without-quote','step-unknown-source','step-without-evidence','output-truncated','output-not-json','invalid-step','no-steps'].includes(check))return
        const rule=check==='structure'?error.detail.split(': ')[1]??check:check
        if(/other|credentials/.test(rule))return
        return 'Return a complete replacement JSON using the original request, same id and verbatim evidence. Fix this validation check: '+rule
      }
    }
    const connection = await this.options.openConnection()
    try {
      context.onStage('Reading native outputs')
      const { handler } = createDenyAllPermissionHandler()
      const { turn, credentialLent, credentialRevoked } = await connection.runTurnWithCredential(
        {
          prompt,
          provider: this.options.provider,
          model: this.options.model,
          turnTimeoutMs: this.options.turnTimeoutMs ?? 120_000,
          signal: context.signal,
          onDelta: this.options.onDelta,
          permissionHandler: handler,
          correction:this.options.onDelta?undefined:correction,
          onCorrection:this.options.onCorrection,
        },
        this.options.credential,
      )
      seen.turnOutcome = turn.outcome
      seen.outputChars = turn.text.length
      if (credentialLent && !credentialRevoked) {
        throw new HostGenerationError('AGENT_HOST_UNREACHABLE', 'credential-not-revoked', 'Could not confirm that the turn-scoped GitHub credential was revoked by the host.')
      }
      if (turn.toolCallsObserved.some(call => call.approved)) {
        throw new HostGenerationError('NATIVE_OUTPUT_INVALID', 'containment', 'Containment violation: host approved a tool call during blueprint generation.')
      }
      if (turn.outcome === 'cancelled') {
        throw new HostGenerationError('AGENT_HOST_TIMEOUT', 'turn-cancelled', 'Blueprint generation was cancelled.')
      }
      if (turn.outcome === 'timeout') {
        throw new HostGenerationError('AGENT_HOST_TIMEOUT', 'turn-timeout', `Copilot agent host timed out before completing the blueprint, ${turn.durationMs} ms into the turn.`)
      }
      if (turn.outcome !== 'completed') {
        // The type and the message that the host wrote are its words and can hold what it was sent, so the log gets a kind of error, and the length of the message.
        const kind = hostErrorKind(turn.errorType)
        throw new HostGenerationError('AGENT_HOST_TURN_FAILED', 'turn-failed', `The host ended the turn with outcome ${turn.outcome}${turn.errorType === undefined ? '' : `, error kind ${kind}`}${turn.error ? `, and a message of ${turn.error.length} character(s) that is not kept` : ''}.`, kind)
      }
      if (containsSecretEcho(turn.text)) {
        throw new HostGenerationError('NATIVE_OUTPUT_INVALID', 'secret-echo', 'Copilot host output echoed a credential or GitHub token; rejected without saving.')
      }
      const verified = verifyHostBlueprintOutput(turn.text, request, freshnessId)
      if (containsSecretEcho(JSON.stringify(verified))) {
        throw new HostGenerationError('NATIVE_OUTPUT_INVALID', 'secret-echo', 'Decoded Copilot host blueprint contained a credential or GitHub token; rejected without saving.')
      }
      return verified
    } finally {
      await connection.close()
    }
  }
}
