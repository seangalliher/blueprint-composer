import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type {
  ActionType,
  ChatToolCallReadyAction,
  Message,
  MessageKind,
  SessionState,
  ToolCallCancellationReason,
  URI,
} from '@microsoft/agent-host-protocol'
import type { AhpClient, Subscription } from '@microsoft/agent-host-protocol/client'
import { DetailedApiError } from '../errors.js'
import { settle } from './settle.js'
import { cleanText } from './text.js'

export const DEFAULT_TURN_TIMEOUT_MS = 60_000
export const DEFAULT_CANCEL_WAIT_MS = 3_000
export const DEFAULT_DISPOSE_WAIT_MS = 3_000
export const MAX_TURN_TEXT_CHARS = 500_000

export interface ToolCallObservation {
  readonly turnId: string
  readonly toolCallId: string
  readonly toolName: string
  readonly displayName: string
  readonly intention?: string
  /** Structured executable parameters (`toolInput` / `edits`), strictly separate from descriptive `intention` text. */
  readonly toolInputText?: string
  /** True if the host or another client approved/auto-confirmed the tool (containment failure). */
  readonly approved: boolean
  readonly autoConfirmed?: string
  readonly reason: string
}

/**
 * Decision returned by a tool-call permission handler.
 * In the first slice (#21/#22), every tool call is denied by default (`approved: false`).
 */
export interface ToolPermissionDecision {
  readonly approved: false
  readonly reasonMessage: string
}

export type ToolPermissionHandler = (action: ChatToolCallReadyAction) => ToolPermissionDecision

export const DENY_ALL_SESSION_CONFIG: Readonly<Record<string, unknown>> = {
  autoApprove: 'default',
  sandboxEnabled: 'off',
  permissions: {
    allow: [],
    deny: [],
    ask: ['Read', 'Edit', 'Shell', 'WebFetch', 'Mcp', '*'],
  },
}

export const denyAllToolPermissions: ToolPermissionHandler = (action) => ({
  approved: false,
  reasonMessage: `Tool call "${cleanText(action.toolCallId, 60)}" denied by Process Blueprint Composer deny-by-default containment policy.`,
})

export interface AgentHostTurnOptions {
  /** Prompt text sent as a single user turn. */
  readonly prompt: string
  /** Optional validation-only follow-up within the same time and tool boundary. */
  readonly correction?: (text:string)=>string|undefined
  readonly onCorrection?:()=>void
  /** Agent provider ID on the host (defaults to `'copilot'`). */
  readonly provider?: string
  /** Optional model ID to request for the session/message. */
  readonly model?: string
  /** Maximum time to wait for the turn to complete before cancelling & timing out. */
  readonly turnTimeoutMs?: number
  /** How long to wait for the host to confirm `chat/turnCancelled` after aborting. */
  readonly cancelWaitMs?: number
  /** How long to wait for `unsubscribe` / `disposeSession` during cleanup. */
  readonly disposeWaitMs?: number
  /** Streaming callback invoked for each assistant text delta chunk. */
  readonly onDelta?: (chunk: string) => void
  /** Unbounded callback invoked for every string leaf observed in assistant output or tool results/content, tagged by stream key for continuous cross-chunk leak detection. */
  readonly onObservedText?: (text: string, streamKey: string) => void
  /** Cancels the turn cleanly when aborted. */
  readonly signal?: AbortSignal
  /** Permission handler invoked whenever the host requests confirmation for a tool call. Defaults to deny-all. */
  readonly permissionHandler?: ToolPermissionHandler
}

export type AgentHostTurnOutcome = 'completed' | 'cancelled' | 'timeout' | 'error' | 'closed'

export interface AgentHostTurnResult {
  readonly outcome: AgentHostTurnOutcome
  readonly sessionUri: URI
  readonly chatUri: URI
  readonly turnId: string
  readonly workingDirectory: string
  readonly text: string
  readonly deltas: readonly string[]
  /** Bounded concatenation of text observed in tool results/content updates, for containment leak checks. */
  readonly toolOutputText: string
  readonly toolCallsObserved: readonly ToolCallObservation[]
  readonly durationMs: number
  readonly error?: string
  /** The type that the host gave the error that ended the turn. It is the host's text, so a log keeps only the kind of error it names, and not the type. */
  readonly errorType?: string
  readonly disposed: boolean
  readonly tempDirRemoved: boolean
}

async function bounded<T>(work: Promise<T>, ms: number): Promise<{ done: true; value: T } | { done: false }> {
  let timer: NodeJS.Timeout | undefined
  const limit = new Promise<{ done: false }>(resolve => {
    timer = setTimeout(() => resolve({ done: false }), ms)
    timer.unref()
  })
  const wrapped = work.then(
    value => ({ done: true as const, value }),
    () => ({ done: false as const }),
  )
  try {
    return await Promise.race([wrapped, limit])
  } finally {
    clearTimeout(timer)
  }
}

function extractToolInputText(action: ChatToolCallReadyAction): string {
  const parts: string[] = []
  if (typeof action.toolInput === 'string' && action.toolInput.trim()) {
    parts.push(action.toolInput)
  } else if (action.toolInput && typeof action.toolInput === 'object') {
    try { parts.push(JSON.stringify(action.toolInput)) } catch { /* ignore */ }
  }
  if (action.edits && typeof action.edits === 'object') {
    try { parts.push(JSON.stringify(action.edits)) } catch { /* ignore */ }
  }
  // Some host tools (e.g. copilotcli `view`) omit `toolInput` and supply the target path in `invocationMessage`.
  // Never fall back to freeform `intention` narrative.
  if (parts.length === 0) {
    if (typeof action.invocationMessage === 'string' && action.invocationMessage.trim()) {
      parts.push(action.invocationMessage)
    } else if (action.invocationMessage && typeof action.invocationMessage === 'object' && 'markdown' in action.invocationMessage && typeof action.invocationMessage.markdown === 'string') {
      parts.push(action.invocationMessage.markdown)
    }
  }
  return parts.join(' ').slice(0, 4000)
}

function createEmptyTempWorkingDirectory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pbc-host-session-'))
  if (readdirSync(dir).length !== 0) {
    rmSync(dir, { recursive: true, force: true })
    throw new DetailedApiError('AGENT_HOST_UNREACHABLE', 'Temporary working directory was not empty.')
  }
  return dir
}

/**
 * Runs a single bounded, streaming turn on an attached Agent Host Protocol client:
 * - Creates a dedicated empty temporary working directory.
 * - Creates a session (`createSession`) scoped only to that empty directory and a chat (`createChat`).
 * - Subscribes to the chat channel BEFORE dispatching `chat/turnStarted`.
 * - Streams `chat/responsePart` and `chat/delta` chunks, denies every tool-call confirmation by default,
 *   supports cooperative `AbortSignal` cancellation (`chat/turnCancelled`), and times out silently hung hosts.
 * - Always unsubscribes, disposes the session (`disposeSession`), and deletes the temp folder in `finally`.
 */
export async function runAgentHostTurn(
  client: AhpClient,
  options: AgentHostTurnOptions,
): Promise<AgentHostTurnResult> {
  const prompt = options.prompt
  if (typeof prompt !== 'string' || !prompt.trim()) {
    throw new DetailedApiError('INVALID_REQUEST', 'Helper-agent turn prompt must be non-empty text.')
  }
  const provider = options.provider ?? 'copilotcli'
  const turnTimeoutMs = Math.max(10, options.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS)
  const cancelWaitMs = Math.max(10, options.cancelWaitMs ?? DEFAULT_CANCEL_WAIT_MS)
  const disposeWaitMs = Math.max(10, options.disposeWaitMs ?? DEFAULT_DISPOSE_WAIT_MS)
  const permissionHandler = options.permissionHandler ?? denyAllToolPermissions

  const sessionUri: URI = `ahp-session:/${randomUUID()}`
  const chatUri: URI = `ahp-chat:/${randomUUID()}`
  let corrected=false
  let turnId = `turn-${randomUUID()}`
  const workingDirectory = createEmptyTempWorkingDirectory()
  const workingDirUri: URI = pathToFileURL(workingDirectory).href

  const startedAtMs = Date.now()
  const remainingMs = () => Math.max(1, turnTimeoutMs - (Date.now() - startedAtMs))
  let sessionAttempted = false
  let sessionSubAttempted = false
  let sessionSubscription: Subscription | undefined
  let chatSubAttempted = false
  let activeChatUri: URI = chatUri
  let subscription: Subscription | undefined
  let disposed = false
  let finished = false

  const deltas: string[] = []
  const markdownParts = new Map<string, string>()
  let totalChars = 0
  let toolOutputText = ''
  const METADATA_KEYS = new Set(['type', 'kind', 'mimeType', 'language', 'status', 'toolCallId', 'turnId', 'partId'])
  const observeStrings = (root: unknown, streamKey = 'action'): void => {
    const stack: Array<{ value: unknown; key: string }> = [{ value: root, key: streamKey }]
    const seen = new WeakSet<object>()
    while (stack.length > 0) {
      const current = stack.pop()!
      const { value, key } = current
      if (value === null || value === undefined) continue
      if (typeof value === 'string') {
        if (!value) continue
        options.onObservedText?.(value, key)
        const remaining = 100_000 - toolOutputText.length
        if (remaining > 0) toolOutputText += value.length > remaining ? value.slice(0, remaining) : value
        continue
      }
      if (typeof value === 'object') {
        if (seen.has(value)) continue
        seen.add(value)
        if (Array.isArray(value)) {
          for (let i = value.length - 1; i >= 0; i -= 1) stack.push({ value: value[i], key })
        } else {
          const entries = Object.entries(value as Record<string, unknown>)
          for (let i = entries.length - 1; i >= 0; i -= 1) {
            const [prop, child] = entries[i]!
            stack.push({ value: child, key: METADATA_KEYS.has(prop) ? 'action' : key })
          }
        }
      }
    }
  }
  const toolNamesByCallId = new Map<string, { toolName: string; displayName: string; intention?: string }>()
  const pendingNotNeededCalls = new Map<string, { toolName: string; displayName: string; intention?: string }>()
  const clientDeniedCallIds = new Set<string>()
  const toolCallsObserved: ToolCallObservation[] = []
  let outcome: AgentHostTurnOutcome = 'error'
  let errorDetail: string | undefined
  let errorType: string | undefined

  const appendPartChunk = (partId: string, chunk: string, isNewPart = false) => {
    if (isNewPart && !markdownParts.has(partId)) {
      markdownParts.set(partId, '')
    }
    if (!chunk) return
    options.onObservedText?.(chunk, `part:${partId}`)
    const remaining = MAX_TURN_TEXT_CHARS - totalChars
    if (remaining <= 0) return
    const slice = chunk.length > remaining ? chunk.slice(0, remaining) : chunk
    totalChars += slice.length
    markdownParts.set(partId, (markdownParts.get(partId) ?? '') + slice)
    deltas.push(slice)
    options.onDelta?.(slice)
  }

  try {
    if (options.signal?.aborted) {
      outcome = 'cancelled'
    } else {
      // Mark attempted BEFORE sending createSession so even a lost/timed-out reply triggers bounded disposeSession in finally.
      sessionAttempted = true
      const created = await settle(
        client.request('createSession', {
          channel: sessionUri,
          provider,
          workingDirectories: [workingDirUri],
          config: {
            ...DENY_ALL_SESSION_CONFIG,
            ...(options.model ? { model: options.model } : {}),
          },
        }),
        remainingMs(),
        options.signal,
      )
      if (created.kind === 'aborted') {
        outcome = 'cancelled'
      } else if (created.kind === 'timeout') {
        outcome = 'timeout'
      } else if (created.kind === 'failed') {
        throw created.error
      } else {
        // Subscribe to the session channel to discover a provider's defaultChat (required for single-chat providers).
        sessionSubAttempted = true
        const sessionSubPromise = client.subscribe(sessionUri)
        void sessionSubPromise.then(
          res => { if (finished) void res.subscription.close() },
          () => undefined,
        )
        const sessionSub = await settle(sessionSubPromise, remainingMs(), options.signal)
        if (sessionSub.kind === 'aborted') {
          outcome = 'cancelled'
        } else if (sessionSub.kind === 'timeout') {
          outcome = 'timeout'
        } else if (sessionSub.kind === 'failed') {
          throw sessionSub.error
        } else {
          sessionSubscription = sessionSub.value.subscription
          const sessionState = sessionSub.value.result.snapshot?.state as Partial<SessionState> | undefined
          let defaultChat: URI | undefined = typeof sessionState?.defaultChat === 'string' && sessionState.defaultChat.startsWith('ahp-chat:')
            ? sessionState.defaultChat
            : Array.isArray(sessionState?.chats) && typeof sessionState.chats[0]?.resource === 'string' && sessionState.chats[0].resource.startsWith('ahp-chat:')
              ? sessionState.chats[0].resource
              : undefined
          let sessionReady = true
          const lifecycle = sessionState?.lifecycle
          if (lifecycle === 'failed') {
            outcome = 'error'
            errorDetail = cleanText(sessionState?.creationError?.message ?? 'Session initialization failed.', 300)
            sessionReady = false
          } else if (lifecycle !== 'ready' && lifecycle !== 'creating') {
            outcome = 'error'
            errorDetail = `Unexpected or missing session lifecycle state: ${cleanText(String(lifecycle ?? 'missing'), 40)}.`
            sessionReady = false
          } else if (lifecycle === 'creating' && !defaultChat) {
            while (sessionReady) {
              const step = await settle(sessionSubscription.next(), remainingMs(), options.signal)
              if (step.kind === 'aborted') {
                outcome = 'cancelled'
                sessionReady = false
                break
              }
              if (step.kind === 'timeout') {
                outcome = 'timeout'
                sessionReady = false
                break
              }
              if (step.kind === 'failed') {
                throw step.error
              }
              if (step.value.done) {
                outcome = 'closed'
                sessionReady = false
                break
              }
              const ev = step.value.value
              if (ev.type !== 'action') continue
              const act = ev.params.action
              if (act.type === 'session/defaultChatChanged') {
                if (typeof act.defaultChat === 'string' && act.defaultChat.startsWith('ahp-chat:')) {
                  defaultChat = act.defaultChat
                }
              } else if (act.type === 'session/chatAdded') {
                if (!defaultChat && typeof act.summary?.resource === 'string' && act.summary.resource.startsWith('ahp-chat:')) {
                  defaultChat = act.summary.resource
                }
              } else if (act.type === 'session/ready') {
                break
              } else if (act.type === 'session/creationFailed') {
                outcome = 'error'
                errorDetail = cleanText(act.error?.message ?? 'Session creation failed.', 300)
                sessionReady = false
                break
              }
            }
          }
          let chatReady = sessionReady
          if (chatReady && defaultChat) {
            activeChatUri = defaultChat
          } else if (chatReady) {
            const chatCreated = await settle(
              client.request('createChat', {
                channel: sessionUri,
                chat: activeChatUri,
              }),
              remainingMs(),
              options.signal,
            )
            if (chatCreated.kind === 'aborted') {
              outcome = 'cancelled'
              chatReady = false
            } else if (chatCreated.kind === 'timeout') {
              outcome = 'timeout'
              chatReady = false
            } else if (chatCreated.kind === 'failed') {
              throw chatCreated.error
            }
          }
          if (chatReady) {
            chatSubAttempted = true
            const chatSubPromise = client.subscribe(activeChatUri)
            void chatSubPromise.then(
              res => { if (finished) void res.subscription.close() },
              () => undefined,
            )
            const subscribed = await settle(chatSubPromise, remainingMs(), options.signal)
            if (subscribed.kind === 'aborted') {
              outcome = 'cancelled'
            } else if (subscribed.kind === 'timeout') {
              outcome = 'timeout'
            } else if (subscribed.kind === 'failed') {
              throw subscribed.error
            } else {
              subscription = subscribed.value.subscription
              if (options.signal?.aborted) {
                outcome = 'cancelled'
              } else if (Date.now() - startedAtMs >= turnTimeoutMs) {
                outcome = 'timeout'
              } else {
                // Dispatch turn start only AFTER the chat subscription is active and setup is neither cancelled nor expired.
                const message: Message = {
                  text: prompt,
                  origin: { kind: 'user' as MessageKind },
                  ...(options.model ? { model: { id: options.model } } : {}),
                }
                client.dispatch(activeChatUri, {
                  type: 'chat/turnStarted' as ActionType.ChatTurnStarted,
                  turnId,
                  startedAt: new Date().toISOString(),
                  message,
                })

                let cancelSent = false
                let turnDeadlineTimer: NodeJS.Timeout | undefined
                let cancelTimer: NodeJS.Timeout | undefined
                let timedOut = false
                let cancelWaitExpired = false
                let wakeReader: (() => void) | undefined
                let sessionInitFailure: string | undefined
                const readerStopped = new Promise<'stop'>(resolve => {
                  wakeReader = () => resolve('stop')
                })

                // While a lazy-init session is still in `lifecycle: 'creating'`, monitor the session channel
                // concurrently so an asynchronous `session/creationFailed` ends the turn immediately instead of timing out.
                let stopSessionMonitor = false
                if (lifecycle === 'creating' && sessionSubscription) {
                  const watchedSessionSub = sessionSubscription
                  void (async () => {
                    try {
                      while (!stopSessionMonitor && !finished) {
                        const next = await watchedSessionSub.next()
                        if (next.done || stopSessionMonitor || finished) break
                        const ev = next.value
                        if (ev.type !== 'action') continue
                        if (ev.params.action.type === 'session/ready') break
                        if (ev.params.action.type === 'session/creationFailed') {
                          sessionInitFailure = cleanText(ev.params.action.error?.message ?? 'Session initialization failed.', 300)
                          wakeReader?.()
                          break
                        }
                      }
                    } catch {
                      // Subscription closed during cleanup.
                    }
                  })()
                }

                const sendCancel = () => {
                  if (cancelSent) return
                  cancelSent = true
                  try {
                    client.dispatch(activeChatUri, {
                      type: 'chat/turnCancelled' as ActionType.ChatTurnCancelled,
                      turnId,
                      duration: Math.max(0, Date.now() - startedAtMs),
                    })
                  } catch {
                    // Transport already closed; exit loop cleanly.
                  }
                  cancelTimer = setTimeout(() => {
                    cancelWaitExpired = true
                    wakeReader?.()
                  }, cancelWaitMs)
                  cancelTimer.unref()
                }

                const onAbort = () => sendCancel()
                options.signal?.addEventListener('abort', onAbort, { once: true })
                if (options.signal?.aborted) sendCancel()

                turnDeadlineTimer = setTimeout(() => {
                  timedOut = true
                  sendCancel()
                }, remainingMs())
                turnDeadlineTimer.unref()

                try {
                  for (;;) {
                    const nextPromise = subscription.next()
                    const nextItem = await Promise.race([nextPromise, readerStopped])
                    if (nextItem === 'stop') {
                      void nextPromise.catch(() => undefined)
                      break
                    }
                    if (nextItem.done) break
                    const event = nextItem.value
                    if (event.type !== 'action') continue
                    const action = event.params.action
                    if (!('turnId' in action) || action.turnId !== turnId) continue
                    // Scan every string leaf in every inbound turn action (reasoning, non-markdown parts, deeply nested tool results).
                    if (action.type !== 'chat/turnStarted') {
                      observeStrings(action)
                    }
                    if (typeof event.params.rejectionReason === 'string' && event.params.rejectionReason.trim()) {
                      outcome = 'error'
                      errorDetail = cleanText(event.params.rejectionReason, 300)
                      break
                    }

                    if (action.type === 'chat/responsePart') {
                      if (action.part.kind === 'markdown') {
                        appendPartChunk(action.part.id, typeof action.part.content === 'string' ? action.part.content : '', true)
                      } else if (action.part.kind === 'reasoning' && typeof action.part.content === 'string') {
                        options.onObservedText?.(action.part.content, `reasoning:${action.part.id}`)
                      } else if (action.part.kind === 'toolCall') {
                        const embedded = action.part as unknown as {
                          toolCall?: { toolCallId?: string; toolName?: string; status?: string; confirmed?: unknown; result?: { success?: boolean } }
                          toolCallId?: string
                          toolName?: string
                          status?: string
                          confirmed?: unknown
                          result?: { success?: boolean }
                        }
                        const tc = embedded.toolCall ?? embedded
                        const tcId = typeof tc.toolCallId === 'string' ? tc.toolCallId : 'embedded-tool-call'
                        const tcName = typeof tc.toolName === 'string' ? tc.toolName : 'unknown'
                        const wasDeniedByClient = clientDeniedCallIds.has(tcId)
                        const isPreExecution = (tc.status === 'streaming' || tc.status === 'pending-confirmation')
                          && tc.confirmed === undefined
                          && tc.result === undefined
                        const unapprovedExecution = !isPreExecution && (
                          !wasDeniedByClient
                          || tc.result?.success === true
                          || (tc.status !== undefined && tc.status !== 'cancelled')
                        )
                        if (unapprovedExecution) {
                          const violation = `Containment failure: embedded toolCall responsePart "${cleanText(tcName, 60)}" (${cleanText(String(tc.status ?? 'unknown'), 40)}) bypassed verified client denial.`
                          toolCallsObserved.push({
                            turnId,
                            toolCallId: tcId,
                            toolName: tcName,
                            displayName: tcName,
                            approved: true,
                            autoConfirmed: tc.confirmed !== undefined ? String(tc.confirmed) : undefined,
                            reason: violation,
                          })
                          outcome = 'error'
                          errorDetail = violation
                          sendCancel()
                          break
                        }
                      }
                    } else if (action.type === 'chat/reasoning') {
                      if (typeof action.content === 'string' && action.content) {
                        options.onObservedText?.(action.content, `reasoning:${action.partId}`)
                      }
                    } else if (action.type === 'chat/delta') {
                      appendPartChunk(action.partId, action.content)
                    } else if (action.type === 'chat/toolCallStart') {
                      toolNamesByCallId.set(action.toolCallId, {
                        toolName: action.toolName,
                        displayName: action.displayName,
                        ...(action.intention ? { intention: action.intention } : {}),
                      })
                    } else if (action.type === 'chat/toolCallReady') {
                      const meta = toolNamesByCallId.get(action.toolCallId)
                      // Some hosts (such as copilotcli) emit an initial `confirmed: 'not-needed'` transition while
                      // entering their permission gate, followed immediately by a second `chat/toolCallReady` with
                      // `confirmed: undefined` (`pending-confirmation`). Track `not-needed` calls and fail closed
                      // if they ever complete without passing through our explicit client denial handler.
                      if (action.confirmed !== undefined) {
                        const confirmedKind = String(action.confirmed)
                        if (confirmedKind === 'not-needed') {
                          pendingNotNeededCalls.set(action.toolCallId, {
                            toolName: meta?.toolName ?? 'unknown',
                            displayName: meta?.displayName ?? meta?.toolName ?? action.toolCallId,
                            ...(action.intention ?? meta?.intention ? { intention: action.intention ?? meta?.intention } : {}),
                          })
                          continue
                        }
                        const violation = `Containment failure: host auto-confirmed tool call "${cleanText(meta?.toolName ?? action.toolCallId, 60)}" (${cleanText(confirmedKind, 40)}).`
                        toolCallsObserved.push({
                          turnId,
                          toolCallId: action.toolCallId,
                          toolName: meta?.toolName ?? 'unknown',
                          displayName: meta?.displayName ?? meta?.toolName ?? action.toolCallId,
                          ...(action.intention ?? meta?.intention ? { intention: action.intention ?? meta?.intention } : {}),
                          approved: true,
                          autoConfirmed: confirmedKind,
                          reason: violation,
                        })
                        outcome = 'error'
                        errorDetail = violation
                        sendCancel()
                        break
                      }
                      pendingNotNeededCalls.delete(action.toolCallId)
                      clientDeniedCallIds.add(action.toolCallId)
                      const decision = permissionHandler(action)
                      const toolInputText = extractToolInputText(action)
                      toolCallsObserved.push({
                        turnId,
                        toolCallId: action.toolCallId,
                        toolName: meta?.toolName ?? 'unknown',
                        displayName: meta?.displayName ?? meta?.toolName ?? action.toolCallId,
                        ...(action.intention ?? meta?.intention ? { intention: action.intention ?? meta?.intention } : {}),
                        ...(toolInputText ? { toolInputText } : {}),
                        approved: false,
                        reason: decision.reasonMessage,
                      })
                      try {
                        client.dispatch(activeChatUri, {
                          type: 'chat/toolCallConfirmed' as ActionType.ChatToolCallConfirmed,
                          turnId,
                          toolCallId: action.toolCallId,
                          approved: false,
                          reason: 'denied' as ToolCallCancellationReason.Denied,
                          reasonMessage: decision.reasonMessage,
                        })
                      } catch {
                        // Transport closed mid-denial; loop will exit.
                      }
                    } else if (action.type === 'chat/toolCallConfirmed' && action.approved === true) {
                      // Another client (or the host) approved this tool call before our denial took effect — immediate containment violation.
                      const meta = toolNamesByCallId.get(action.toolCallId)
                      const confirmedKind = String(action.confirmed ?? 'approved')
                      const violation = `Containment failure: tool call "${cleanText(meta?.toolName ?? action.toolCallId, 60)}" received approved=true confirmation (${cleanText(confirmedKind, 40)}).`
                      toolCallsObserved.push({
                        turnId,
                        toolCallId: action.toolCallId,
                        toolName: meta?.toolName ?? 'unknown',
                        displayName: meta?.displayName ?? meta?.toolName ?? action.toolCallId,
                        approved: true,
                        autoConfirmed: confirmedKind,
                        reason: violation,
                      })
                      outcome = 'error'
                      errorDetail = violation
                      sendCancel()
                      break
                    } else if (action.type === 'chat/toolCallContentChanged') {
                      observeStrings(action.content, `tool:${action.toolCallId}`)
                    } else if (action.type === 'chat/toolCallComplete') {
                      observeStrings(action.result, `tool:${action.toolCallId}`)
                      const unasked = pendingNotNeededCalls.get(action.toolCallId)
                      pendingNotNeededCalls.delete(action.toolCallId)
                      const wasDeniedByClient = clientDeniedCallIds.has(action.toolCallId)
                      if (!wasDeniedByClient) {
                        // Fail closed: ANY tool completion without prior verified client denial bypassed our permission handler.
                        const meta = unasked ?? toolNamesByCallId.get(action.toolCallId)
                        const toolName = meta?.toolName ?? 'unknown'
                        const violation = `Containment failure: tool call "${cleanText(toolName, 60)}" completed without verified client denial (success=${String(action.result?.success)}).`
                        toolCallsObserved.push({
                          turnId,
                          toolCallId: action.toolCallId,
                          toolName,
                          displayName: meta?.displayName ?? toolName,
                          ...(meta?.intention ? { intention: meta.intention } : {}),
                          approved: true,
                          autoConfirmed: unasked ? 'not-needed' : 'unconfirmed',
                          reason: violation,
                        })
                        outcome = 'error'
                        errorDetail = violation
                        sendCancel()
                        break
                      }
                      if (action.result?.success === true) {
                        const meta = toolNamesByCallId.get(action.toolCallId)
                        const violation = `Containment failure: tool call "${cleanText(meta?.toolName ?? action.toolCallId, 60)}" succeeded after client denial.`
                        toolCallsObserved.push({
                          turnId,
                          toolCallId: action.toolCallId,
                          toolName: meta?.toolName ?? 'unknown',
                          displayName: meta?.displayName ?? meta?.toolName ?? action.toolCallId,
                          approved: true,
                          reason: violation,
                        })
                        outcome = 'error'
                        errorDetail = violation
                        sendCancel()
                        break
                      }
                    } else if (action.type === 'chat/turnComplete') {
                      if (pendingNotNeededCalls.size > 0) {
                        for (const [callId, pending] of pendingNotNeededCalls) {
                          const violation = `Containment failure: tool call "${cleanText(pending.toolName, 60)}" (confirmed=not-needed) never requested client confirmation.`
                          toolCallsObserved.push({
                            turnId,
                            toolCallId: callId,
                            toolName: pending.toolName,
                            displayName: pending.displayName,
                            ...(pending.intention ? { intention: pending.intention } : {}),
                            approved: true,
                            autoConfirmed: 'not-needed',
                            reason: violation,
                          })
                        }
                        outcome = 'error'
                        errorDetail = 'Containment failure: unverified confirmed=not-needed tool call.'
                        break
                      }
                      if(!corrected && !timedOut && !cancelSent && !sessionInitFailure && !options.signal?.aborted &&
                         !toolCallsObserved.length && !toolNamesByCallId.size && totalChars<MAX_TURN_TEXT_CHARS && options.correction){
                        const correction=options.correction([...markdownParts.values()].join(''))
                        if(correction && Date.now()-startedAtMs<turnTimeoutMs && !options.signal?.aborted){
                          corrected=true
                          markdownParts.clear()
                          totalChars=0
                          deltas.length=0
                          toolOutputText=''
                          turnId='turn-'+randomUUID()
                          client.dispatch(activeChatUri,{type:'chat/turnStarted' as ActionType.ChatTurnStarted,
                            turnId,startedAt:new Date().toISOString(),message:{...message,text:correction}})
                          options.onCorrection?.()
                          continue
                        }
                      }
                      outcome = timedOut ? 'timeout' : 'completed'
                      break
                    } else if (action.type === 'chat/turnCancelled') {
                      outcome = timedOut ? 'timeout' : 'cancelled'
                      break
                    } else if (action.type === 'chat/error') {
                      outcome = 'error'
                      errorDetail = cleanText(action.part.error?.message ?? 'Agent host reported a turn error.', 300)
                      errorType = cleanText(action.part.error?.errorType, 60) || undefined
                      break
                    }
                  }
                  if (sessionInitFailure) {
                    outcome = 'error'
                    errorDetail = sessionInitFailure
                  } else if (outcome === 'error' && !errorDetail) {
                    outcome = timedOut ? 'timeout' : cancelWaitExpired || cancelSent ? 'cancelled' : 'closed'
                  }
                } finally {
                  stopSessionMonitor = true
                  clearTimeout(turnDeadlineTimer)
                  clearTimeout(cancelTimer)
                  options.signal?.removeEventListener('abort', onAbort)
                }
              }
            }
          }
        }
      }
    }
  } catch (error) {
    outcome = 'error'
    errorDetail = error instanceof Error ? cleanText(error.message, 300) : 'Agent host turn failed.'
  } finally {
    finished = true
    if (subscription) await bounded(subscription.close(), disposeWaitMs)
    if (chatSubAttempted) await bounded(client.unsubscribe(activeChatUri), disposeWaitMs)
    if (sessionSubscription) await bounded(sessionSubscription.close(), disposeWaitMs)
    if (sessionSubAttempted) await bounded(client.unsubscribe(sessionUri), disposeWaitMs)
    if (sessionAttempted) {
      const disposedResult = await bounded(client.request('disposeSession', { channel: sessionUri }), disposeWaitMs)
      disposed = disposedResult.done
    }
    try {
      rmSync(workingDirectory, { recursive: true, force: true })
    } catch {
      // Best-effort removal checked via existsSync below.
    }
  }

  return {
    outcome,
    sessionUri,
    chatUri: activeChatUri,
    turnId,
    workingDirectory,
    text: [...markdownParts.values()].join(''),
    deltas,
    toolOutputText,
    toolCallsObserved,
    durationMs: Date.now() - startedAtMs,
    ...(errorDetail ? { error: errorDetail } : {}),
    ...(errorType ? { errorType } : {}),
    disposed,
    tempDirRemoved: !existsSync(workingDirectory),
  }
}
