import { Client, ProtocolError, SdkError, SdkErrorCode, type Transport } from '@modelcontextprotocol/client'
import { SKILL_LIMITS, SkillsClient, SkillVerificationError } from '@modelcontextprotocol/client/ext/skills'
import { DetailedApiError } from '../errors.js'
import { APP_VERSION } from '../version.js'
import { SESSION_OPEN_TIMEOUT_MS } from './budgets.js'
import { BRIDGE_TOOLS, StudioPolicy, type Grant, type SideEffect, type ToolDescriptor } from './policy.js'
import type { SkillCapture, SkillFileCapture, SkillReadOptions, SkillsReading } from './skills.js'

export interface ToolOutcome {
  /** True when the service answered with a tool-level error. The call completed; this is not an uncertain write. */
  isError: boolean
  text: string
  json?: unknown
}

export interface SessionEvent {
  tool: string
  sideEffect?: SideEffect
  outcome: 'ok' | 'tool-error' | 'refused' | 'timeout' | 'failed'
  durationMs: number
}

export interface OpenSessionOptions {
  transport: Transport
  grants: readonly Grant[]
  /** When set, the connected server must report exactly this name and one of these versions. */
  expectServer?: { name: string; versions: readonly string[] }
  /** `auto` probes for the 2026-07-28 era first; `legacy` skips the probe (used by in-process fakes). */
  negotiation?: 'auto' | 'legacy'
  openTimeoutMs?: number
  defaultTimeoutMs?: number
  /** Receives tool names, side effects, outcomes and durations only. Never arguments or results. */
  onEvent?: (event: SessionEvent) => void
}

/** What a call can read while it holds its turn in the queue, before anything is sent. */
export interface PreSendReads {
  /** Discards the bridge's cached read results. It fails when the bridge cannot, because a read after it would not be fresh. */
  clearReadCache(): Promise<void>
  /** Calls a read-only tool at once, because the caller holds the turn. Anything that is not a read is refused. */
  read(name: string, args: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<ToolOutcome>
}

export interface CallOptions {
  /** Connection restrictions, checked in the queue before any durable reservation. */
  checkTarget?: () => void
  timeoutMs?: number
  signal?: AbortSignal
  /**
   * Runs when the call has its turn in the session queue and holds that turn while it reads through `reads`. What it
   * reads is read after every call that was ahead of this one, which is what a caller needs when it must check the
   * service right before it writes. Throwing stops the call, and nothing is sent.
   */
  prepare?: (reads: PreSendReads) => Promise<void>
  /**
   * Runs right after `prepare`, with nothing asynchronous before the send. A caller that checks its own records and
   * spends an approval does both here, so a queue ahead of the call cannot leave the check behind. Throwing stops the
   * call, and nothing is sent.
   */
  beforeSend?: () => void
}

const CACHE_NOT_CLEARED = 'The bridge could not discard its cached reads, so a read now would not be fresh.'

const MAX_OUTCOME_CHARS = 1_000_000
const MAX_TOOLS = 200
/** Effects that wait while an uncertain write is unsettled. */
const durableEffects: ReadonlySet<SideEffect> = new Set<SideEffect>(['connection-write', 'authoring-write', 'publish', 'run', 'delete'])
/**
 * The effects whose own uncertain outcome closes the session to every other durable write. A publish is left out on purpose:
 * it concerns one workflow, and its caller keeps the unconfirmed attempt in persistent storage, keyed by that workflow. A
 * session-wide latch could only be released by reading that one workflow, which stops being possible when it was deleted or
 * unlinked, and it would block writes that have nothing to do with it.
 */
const latchingEffects: ReadonlySet<SideEffect> = new Set<SideEffect>(['connection-write', 'authoring-write', 'run', 'delete'])

class Mutex {
  private tail: Promise<unknown> = Promise.resolve()

  run<Result>(task: () => Promise<Result>): Promise<Result> {
    const result = this.tail.then(task, task)
    this.tail = result.catch(() => undefined)
    return result
  }
}

function describe(tool: { name: string; description?: string; inputSchema: unknown; outputSchema?: unknown; annotations?: unknown }): ToolDescriptor {
  const record = (value: unknown) => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined)
  return {
    name: tool.name,
    ...(typeof tool.description === 'string' ? { description: tool.description } : {}),
    inputSchema: record(tool.inputSchema) ?? {},
    ...(record(tool.outputSchema) ? { outputSchema: record(tool.outputSchema)! } : {}),
    ...(record(tool.annotations) ? { annotations: record(tool.annotations)! } : {}),
  }
}

function mapFailure(error: unknown, tool: string, aborted: boolean): DetailedApiError {
  if (error instanceof DetailedApiError) return error
  if (aborted) return new DetailedApiError('STUDIO_CALL_TIMEOUT', `${tool}: the call was aborted.`)
  if (error instanceof SdkError) {
    switch (error.code) {
      case SdkErrorCode.RequestTimeout:
        return new DetailedApiError('STUDIO_CALL_TIMEOUT', `${tool}: the call timed out.`)
      case SdkErrorCode.ConnectionClosed:
      case SdkErrorCode.NotConnected:
      case SdkErrorCode.SendFailed:
        return new DetailedApiError('STUDIO_MCP_UNAVAILABLE', `${tool}: the bridge connection is closed.`)
      case SdkErrorCode.UnsupportedResultType:
      case SdkErrorCode.InputRequiredRoundsExceeded:
        return new DetailedApiError('STUDIO_INPUT_REQUIRED', `${tool}: the service requested input.`)
      default:
        return new DetailedApiError('STUDIO_CALL_FAILED', `${tool}: SDK error ${error.code}.`)
    }
  }
  if (error instanceof ProtocolError) return new DetailedApiError('STUDIO_CALL_FAILED', `${tool}: protocol error ${error.code}.`)
  return new DetailedApiError('STUDIO_CALL_FAILED', `${tool}: unexpected failure.`)
}

/** Failures after which the service may or may not have applied the write. A definitive rejection is not uncertain. */
function leavesOutcomeUncertain(error: DetailedApiError): boolean {
  return error.code === 'STUDIO_CALL_TIMEOUT' || error.code === 'STUDIO_MCP_UNAVAILABLE' || error.code === 'STUDIO_INPUT_REQUIRED'
}

export class StudioMcpSession {
  private readonly client: Client
  private readonly policy: StudioPolicy
  private readonly mutex = new Mutex()
  private tools = new Map<string, ToolDescriptor>()
  private closed = false
  private uncertain: { tool: string; at: string } | undefined

  private constructor(private readonly options: OpenSessionOptions) {
    this.policy = new StudioPolicy(options.grants)
    this.client = new Client({ name: 'process-blueprint-composer', version: APP_VERSION }, {
      versionNegotiation: options.negotiation === 'legacy' ? { mode: 'legacy' } : { mode: 'auto', probe: { timeoutMs: 15_000 } },
      // The Composer never answers a service-initiated prompt on a person's behalf.
      inputRequired: { autoFulfill: false },
      listMaxPages: 8,
      listChanged: {
        tools: {
          onChanged: (error, tools) => {
            if (error || !tools) return
            // This runs in a timer, so it must not throw. An update that cannot be applied keeps the previous list,
            // and the next explicit refreshTools() reports the problem.
            try { this.replaceTools(tools) } catch { /* keep the previous tool list */ }
          },
        },
      },
    })
    this.client.onclose = () => { this.closed = true }
  }

  static async open(options: OpenSessionOptions): Promise<StudioMcpSession> {
    const session = new StudioMcpSession(options)
    try {
      await session.start()
    } catch (error) {
      await session.close()
      throw error instanceof DetailedApiError ? error : new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'The bridge could not be started.')
    }
    return session
  }

  private async start(): Promise<void> {
    await this.client.connect(this.options.transport, { timeout: this.options.openTimeoutMs ?? SESSION_OPEN_TIMEOUT_MS })
    const server = this.client.getServerVersion()
    const expected = this.options.expectServer
    if (expected && (server?.name !== expected.name || !expected.versions.includes(server.version))) {
      throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', `Unexpected server ${String(server?.name)} ${String(server?.version)}.`)
    }
    await this.refreshTools()
  }

  private replaceTools(tools: readonly { name: string; description?: string; inputSchema: unknown; outputSchema?: unknown; annotations?: unknown }[]): void {
    if (tools.length > MAX_TOOLS) throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'The service listed an unexpected number of tools.')
    this.tools = new Map(tools.map(tool => [tool.name, describe(tool)]))
  }

  /** Always fetches. After an environment is selected the service tool list replaces the bootstrap list, even when names match. */
  async refreshTools(signal?: AbortSignal): Promise<ToolDescriptor[]> {
    const { tools } = await this.client.listTools(undefined, { cacheMode: 'refresh', ...(signal ? { signal } : {}) })
    this.replaceTools(tools)
    return this.toolList()
  }

  toolList(): ToolDescriptor[] {
    return [...this.tools.values()].map(tool => structuredClone(tool))
  }

  get isOpen(): boolean {
    return !this.closed
  }

  get server(): { name: string; version: string } | undefined {
    return this.client.getServerVersion()
  }

  get protocolVersion(): string | undefined {
    return this.client.getNegotiatedProtocolVersion()
  }

  get uncertainWrite(): { tool: string; at: string } | undefined {
    return this.uncertain
  }

  /** Call only after reading the service state and deciding another attempt is safe. */
  acknowledgeUncertainWrite(): void {
    this.uncertain = undefined
  }

  /** Carries an unresolved marker from a session that was lost to its replacement. */
  restoreUncertainWrite(marker: { tool: string; at: string }): void {
    this.uncertain ??= marker
  }

  async call(name: string, args: Record<string, unknown> = {}, options: CallOptions = {}): Promise<ToolOutcome> {
    if (this.closed) throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'The bridge session is closed.')
    const sideEffect = this.authorize(name, args)
    if (name === 'manage_processes' && args.action === 'create' && (!options.beforeSend || sideEffect !== 'authoring-write'))
      throw new DetailedApiError('STUDIO_CALL_REFUSED', 'A confirmed process reservation is required.')
    if (sideEffect === 'read') {
      if (options.prepare || options.beforeSend) throw new Error('prepare and beforeSend apply only to a call that waits for its turn.')
      return this.execute(name, args, sideEffect, options)
    }
    return this.mutex.run(async () => {
      if (durableEffects.has(sideEffect) && this.uncertain) {
        throw new DetailedApiError('STUDIO_WRITE_UNCERTAIN', `${this.uncertain.tool} left an uncertain outcome.`)
      }
      const cleanup = name==='manage_workflows' && args.action==='set_enabled' &&
        (args.parameters as {enabled?:unknown} | undefined)?.enabled===false
      const check = durableEffects.has(sideEffect) && !cleanup ? options.checkTarget : undefined
      check?.()
      await options.prepare?.(this.preSendReads(options.signal))
      check?.()
      options.beforeSend?.()
      return this.execute(name, args, sideEffect, options)
    })
  }

  /** Discards the bridge's cached read results, so that the next read of the service is a fresh one. */
  async clearReadCache(signal?: AbortSignal): Promise<void> {
    const outcome = await this.call(BRIDGE_TOOLS.clearReadCache, {}, { timeoutMs: 15_000, ...(signal ? { signal } : {}) })
    if (outcome.isError) throw new DetailedApiError('STUDIO_CALL_FAILED', CACHE_NOT_CLEARED)
  }

  private authorize(name: string, args: Record<string, unknown>): SideEffect {
    const decision = this.policy.decide(name, this.tools.get(name), args)
    if (!decision.allowed) {
      this.options.onEvent?.({ tool: name, outcome: 'refused', durationMs: 0 })
      throw new DetailedApiError('STUDIO_CALL_REFUSED', decision.reason)
    }
    return decision.sideEffect
  }

  /** The reads a call may make while it holds the turn. They skip the queue, which the caller already holds, and are checked like any other call. */
  private preSendReads(signal: AbortSignal | undefined): PreSendReads {
    const optionsFor = (timeoutMs: number | undefined): CallOptions => ({ ...(timeoutMs ? { timeoutMs } : {}), ...(signal ? { signal } : {}) })
    return {
      clearReadCache: async () => {
        const sideEffect = this.authorize(BRIDGE_TOOLS.clearReadCache, {})
        const outcome = await this.execute(BRIDGE_TOOLS.clearReadCache, {}, sideEffect, optionsFor(15_000))
        if (outcome.isError) throw new DetailedApiError('STUDIO_CALL_FAILED', CACHE_NOT_CLEARED)
      },
      read: async (name, args, options) => {
        const sideEffect = this.authorize(name, args)
        if (sideEffect !== 'read') throw new DetailedApiError('STUDIO_CALL_REFUSED', `${name}: only a read can run before a call is sent.`)
        return this.execute(name, args, sideEffect, optionsFor(options?.timeoutMs))
      },
    }
  }

  private async execute(name: string, args: Record<string, unknown>, sideEffect: SideEffect, options: CallOptions): Promise<ToolOutcome> {
    const started = Date.now()
    const latches = latchingEffects.has(sideEffect)
    const finish = (outcome: SessionEvent['outcome']) => this.options.onEvent?.({ tool: name, sideEffect, outcome, durationMs: Date.now() - started })
    if (options.signal?.aborted) {
      finish('timeout')
      throw new DetailedApiError('STUDIO_CALL_TIMEOUT', `${name}: the call was aborted before it was sent.`)
    }
    let result: Awaited<ReturnType<Client['callTool']>>
    try {
      result = await this.client.callTool({ name, arguments: args }, { timeout: options.timeoutMs ?? this.options.defaultTimeoutMs ?? 60_000, signal: options.signal })
    } catch (error) {
      const mapped = mapFailure(error, name, options.signal?.aborted === true)
      if (latches && leavesOutcomeUncertain(mapped)) this.uncertain ??= { tool: name, at: new Date().toISOString() }
      finish(mapped.code === 'STUDIO_CALL_TIMEOUT' ? 'timeout' : 'failed')
      throw mapped
    }
    // The service completed the call. If its answer cannot be used, a durable write may still have been applied.
    const text = (result.content ?? []).flatMap(part => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])).join('\n')
    if (text.length > MAX_OUTCOME_CHARS) {
      if (latches) this.uncertain ??= { tool: name, at: new Date().toISOString() }
      finish('failed')
      throw new DetailedApiError('STUDIO_CALL_FAILED', `${name}: the response exceeded the size limit.`)
    }
    const outcome: ToolOutcome = { isError: result.isError === true, text, json: result.structuredContent ?? parseJson(text) }
    finish(outcome.isError ? 'tool-error' : 'ok')
    return outcome
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.client.close().catch(() => undefined)
  }

  /** Instructions the bridge sent when the session opened. */
  get instructions(): string | undefined {
    return this.client.getInstructions()
  }

  /**
   * Reads the service's skills through the MCP Skills extension and verifies every file against the
   * service's declared size and digest. A file that fails verification is never returned. A dynamic skill
   * declares no size or digest, so its text is kept only when `keepUnverifiedText` is set, marked unverified.
   */
  async readSkills(options: SkillReadOptions = {}): Promise<SkillsReading> {
    if (this.closed) throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'The bridge session is closed.')
    if (!this.policy.allowsSkills) {
      this.options.onEvent?.({ tool: 'skills/list', outcome: 'refused', durationMs: 0 })
      throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Reading skills is not permitted for this operation.')
    }
    const started = Date.now()
    try {
      const reader = new SkillsClient(this.client, { skipInvalid: true })
      if (!reader.supported) return { supported: false, skills: [], invalid: [], incomplete: false }
      const request = { timeout: options.timeoutMs ?? 60_000, cacheMode: 'refresh' as const, ...(options.signal ? { signal: options.signal } : {}) }
      const maxFileBytes = options.maxFileBytes ?? 1_048_576
      let remainingBytes = options.maxTotalBytes ?? 8_388_608
      const maxSkills = options.maxSkills ?? 25
      const listing = await reader.list(undefined, request)
      const reading: SkillsReading = {
        supported: true, skills: [], incomplete: listing.skills.length > maxSkills,
        invalid: listing.invalid.slice(0, 50).map(entry => ({ index: entry.index, reason: entry.reason.slice(0, 300) })),
      }
      for (const skill of listing.skills.slice(0, maxSkills)) {
        const entries = skill.resources === 'dynamic' ? [{ uri: skill.uri, digest: '', size: 0 }] : skill.resources.slice(0, SKILL_LIMITS.files)
        const capture: SkillCapture = { name: skill.frontmatter.name, description: skill.frontmatter.description, uri: skill.uri, dynamic: skill.resources === 'dynamic', files: [] }
        if (skill.resources !== 'dynamic' && skill.resources.length > SKILL_LIMITS.files) reading.incomplete = true
        for (const entry of entries) {
          const file: SkillFileCapture = { uri: entry.uri, size: entry.size, digest: entry.digest, outcome: 'skipped' }
          capture.files.push(file)
          if (!capture.dynamic && entry.size > maxFileBytes) { file.reason = 'larger than the capture limit'; reading.incomplete = true; continue }
          if (!capture.dynamic && entry.size > remainingBytes) { file.reason = 'total capture limit reached'; reading.incomplete = true; continue }
          try {
            const read = await reader.read(skill, entry.uri, request)
            file.outcome = 'read'
            file.verified = read.verified
            if (read.text === undefined) continue
            if (!read.verified && !options.keepUnverifiedText) {
              file.reason = 'unverified content is not kept'
            } else if (read.bytes.byteLength <= maxFileBytes && read.bytes.byteLength <= remainingBytes) {
              file.text = read.text
              remainingBytes -= read.bytes.byteLength
            } else {
              file.truncated = true
              reading.incomplete = true
            }
          } catch (error) {
            if (error instanceof SkillVerificationError) { file.outcome = 'failed'; file.reason = `verification: ${error.reason}`; continue }
            const mapped = mapFailure(error, 'skills/read', options.signal?.aborted === true)
            if (mapped.code === 'STUDIO_MCP_UNAVAILABLE' || mapped.code === 'STUDIO_CALL_TIMEOUT') throw mapped
            file.outcome = 'failed'
            file.reason = mapped.code
          }
        }
        reading.skills.push(capture)
      }
      this.options.onEvent?.({ tool: 'skills/list', sideEffect: 'read', outcome: 'ok', durationMs: Date.now() - started })
      return reading
    } catch (error) {
      const mapped = mapFailure(error, 'skills/list', options.signal?.aborted === true)
      this.options.onEvent?.({ tool: 'skills/list', sideEffect: 'read', outcome: mapped.code === 'STUDIO_CALL_TIMEOUT' ? 'timeout' : 'failed', durationMs: Date.now() - started })
      throw mapped
    }
  }
}

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return undefined
  }
}
