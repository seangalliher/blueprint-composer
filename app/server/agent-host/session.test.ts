import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { AgentHostConnection, explicitTarget } from './connection.js'
import { FakeAgentHost } from './fake-host.js'

const target = explicitTarget({ type: 'tcp', host: '127.0.0.1', port: 43210 })

describe('Copilot agent host session and streaming turn client (#21)', () => {
  it('creates an empty temporary working directory, streams deltas, completes, disposes the session, and deletes the temp folder', async () => {
    let observedTempDirContents: string[] | undefined
    const host = new FakeAgentHost({
      sessions: {
        onDispatchAction: (_channel, action, emit) => {
          if (action.type === 'chat/turnStarted') {
            const created = host.createdSessions[0]
            expect(created?.workingDirectories).toHaveLength(1)
            const fsPath = fileURLToPath(created!.workingDirectories![0]!)
            observedTempDirContents = readdirSync(fsPath)

            const turnId = String(action.turnId)
            emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'part-1', content: 'Hello ' } })
            emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'part-2', content: 'agent host.' } })
            emit({ type: 'chat/delta', turnId, partId: 'part-1', content: 'from ' })
            emit({ type: 'chat/turnComplete', turnId, duration: 42 })
          }
        },
      },
    })
    const connection = await AgentHostConnection.open(target, { connectTransport: async () => host.client })
    try {
      const streamed: string[] = []
      const result = await connection.runTurn({
        prompt: 'Reply with a short greeting.',
        onDelta: chunk => streamed.push(chunk),
      })
      expect(host.createdSessions[0]?.provider).toBe('copilotcli')
      expect(observedTempDirContents).toEqual([])
      expect(result.outcome).toBe('completed')
      expect(result.text).toBe('Hello from agent host.')
      expect(streamed).toEqual(['Hello ', 'agent host.', 'from '])
      expect(result.disposed).toBe(true)
      expect(result.tempDirRemoved).toBe(true)
      expect(existsSync(result.workingDirectory)).toBe(false)
      expect(host.disposedSessions).toEqual([result.sessionUri])
    } finally {
      await connection.close()
      await host.stop()
    }
  })

  it('cancels an active turn via AbortSignal, disposes the session, and cleans up the temp folder', async () => {
    const controller = new AbortController()
    const host = new FakeAgentHost({
      sessions: {
        onDispatchAction: (_channel, action, emit) => {
          const turnId = String(action.turnId)
          if (action.type === 'chat/turnStarted') {
            emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'part-1', content: 'Partial ' } })
            setTimeout(() => controller.abort(), 15)
          } else if (action.type === 'chat/turnCancelled') {
            emit({ type: 'chat/turnCancelled', turnId, duration: 20 })
          }
        },
      },
    })
    const connection = await AgentHostConnection.open(target, { connectTransport: async () => host.client })
    try {
      const result = await connection.runTurn({
        prompt: 'Stream a long response.',
        signal: controller.signal,
        turnTimeoutMs: 5_000,
      })
      expect(result.outcome).toBe('cancelled')
      expect(result.text).toBe('Partial ')
      expect(result.disposed).toBe(true)
      expect(result.tempDirRemoved).toBe(true)
      expect(existsSync(result.workingDirectory)).toBe(false)
      expect(host.disposedSessions).toEqual([result.sessionUri])
    } finally {
      await connection.close()
      await host.stop()
    }
  })

  it('bounds a host that stops answering during a turn and during disposeSession, still removing the temp folder', async () => {
    const host = new FakeAgentHost({
      sessions: {
        hangDispose: true,
        onDispatchAction: () => {
          // Intentionally never respond to chat/turnStarted or chat/turnCancelled.
        },
      },
    })
    const connection = await AgentHostConnection.open(target, { connectTransport: async () => host.client })
    try {
      const result = await connection.runTurn({
        prompt: 'Hello silent host',
        turnTimeoutMs: 60,
        cancelWaitMs: 40,
        disposeWaitMs: 40,
      })
      expect(result.outcome).toBe('timeout')
      expect(result.disposed).toBe(false)
      expect(result.tempDirRemoved).toBe(true)
      expect(existsSync(result.workingDirectory)).toBe(false)
      expect(host.disposedSessions).toEqual([result.sessionUri])
    } finally {
      await connection.close()
      await host.stop()
    }
  })

  it('disposes the created session and deletes the temp directory when createChat fails', async () => {
    const host = new FakeAgentHost({
      sessions: {
        createChatError: { code: -32000, message: 'Chat creation failed' },
      },
    })
    const connection = await AgentHostConnection.open(target, { connectTransport: async () => host.client })
    try {
      const result = await connection.runTurn({ prompt: 'Test setup cleanup' })
      expect(result.outcome).toBe('error')
      expect(result.disposed).toBe(true)
      expect(result.tempDirRemoved).toBe(true)
      expect(existsSync(result.workingDirectory)).toBe(false)
      expect(host.disposedSessions).toEqual([result.sessionUri])
    } finally {
      await connection.close()
      await host.stop()
    }
  })

  it('handles pre-aborted signals, abort during setup without dispatching the prompt, lost createSession acks, and auto-confirmed tool containment failures', async () => {
    // 1. Pre-aborted signal reports tempDirRemoved: true after cleanup and makes zero session calls.
    const preAborted = new AbortController()
    preAborted.abort()
    const host1 = new FakeAgentHost({ sessions: {} })
    const conn1 = await AgentHostConnection.open(target, { connectTransport: async () => host1.client })
    try {
      const res = await conn1.runTurn({ prompt: 'Never sent', signal: preAborted.signal })
      expect(res.outcome).toBe('cancelled')
      expect(res.tempDirRemoved).toBe(true)
      expect(existsSync(res.workingDirectory)).toBe(false)
      expect(host1.createdSessions).toHaveLength(0)
    } finally {
      await conn1.close()
      await host1.stop()
    }

    // 2. Abort during delayed createChat cancels without ever dispatching chat/turnStarted and disposes the session.
    const midSetupAbort = new AbortController()
    const host2 = new FakeAgentHost({ sessions: { createChatDelayMs: 80 } })
    const conn2 = await AgentHostConnection.open(target, { connectTransport: async () => host2.client })
    try {
      setTimeout(() => midSetupAbort.abort(), 15)
      const res = await conn2.runTurn({ prompt: 'Must not dispatch', signal: midSetupAbort.signal, turnTimeoutMs: 5_000 })
      expect(res.outcome).toBe('cancelled')
      expect(res.disposed).toBe(true)
      expect(res.tempDirRemoved).toBe(true)
      expect(host2.dispatchedActions).toHaveLength(0)
    } finally {
      await conn2.close()
      await host2.stop()
    }

    // 3. Lost createSession ack still disposes the session after bounded setup timeout.
    const host3 = new FakeAgentHost({ sessions: { dropCreateSessionReply: true } })
    const conn3 = await AgentHostConnection.open(target, { connectTransport: async () => host3.client })
    try {
      const res = await conn3.runTurn({ prompt: 'Lost ack', turnTimeoutMs: 40, disposeWaitMs: 200 })
      expect(res.outcome).toBe('timeout')
      expect(res.disposed).toBe(true)
      expect(res.tempDirRemoved).toBe(true)
      expect(host3.disposedSessions).toEqual([res.sessionUri])
    } finally {
      await conn3.close()
      await host3.stop()
    }

    // 4. Host auto-confirmed tool call is treated as a containment failure, cancels the turn, and records approved: true.
    const host4 = new FakeAgentHost({
      sessions: {
        onDispatchAction: (_channel, action, emit) => {
          if (action.type === 'chat/turnStarted') {
            const turnId = String(action.turnId)
            emit({ type: 'chat/toolCallStart', turnId, toolCallId: 'tc-1', toolName: 'run_shell', displayName: 'Run shell' })
            emit({ type: 'chat/toolCallReady', turnId, toolCallId: 'tc-1', invocationMessage: 'Running shell', confirmed: 'auto-approved' })
          }
        },
      },
    })
    const conn4 = await AgentHostConnection.open(target, { connectTransport: async () => host4.client })
    try {
      const res = await conn4.runTurn({ prompt: 'Trigger auto-confirm', turnTimeoutMs: 2_000 })
      expect(res.outcome).toBe('error')
      expect(res.error).toContain('Containment failure')
      expect(res.toolCallsObserved[0]).toMatchObject({ toolCallId: 'tc-1', approved: true, autoConfirmed: 'auto-approved' })
      expect(host4.dispatchedActions.some(item => item.action.type === 'chat/turnCancelled')).toBe(true)
      expect(res.disposed).toBe(true)
      expect(res.tempDirRemoved).toBe(true)
    } finally {
      await conn4.close()
      await host4.stop()
    }

    // 5. Single-chat provider advertising defaultChat completes cleanly without calling createChat.
    const defaultChat = 'ahp-chat:/default-single-chat'
    const host5 = new FakeAgentHost({
      sessions: {
        defaultChatUri: defaultChat,
        createChatError: { code: -32601, message: 'Multiple chats not supported' },
        onDispatchAction: (_channel, action, emit) => {
          if (action.type === 'chat/turnStarted') {
            const turnId = String(action.turnId)
            emit({ type: 'chat/delta', turnId, partId: 'p1', content: 'Single-chat ok' })
            emit({ type: 'chat/turnComplete', turnId, duration: 5 })
          }
        },
      },
    })
    const conn5 = await AgentHostConnection.open(target, { connectTransport: async () => host5.client })
    try {
      const res = await conn5.runTurn({ prompt: 'Single chat test' })
      expect(res.outcome).toBe('completed')
      expect(res.chatUri).toBe(defaultChat)
      expect(res.text).toBe('Single-chat ok')
      expect(host5.methods).not.toContain('createChat')
      expect(res.disposed).toBe(true)
    } finally {
      await conn5.close()
      await host5.stop()
    }

    // 6. Timed-out chat subscribe still unsubscribes & disposes cleanly without leaking.
    const host6 = new FakeAgentHost({ sessions: { chatSubscribeDelayMs: 120 } })
    const conn6 = await AgentHostConnection.open(target, { connectTransport: async () => host6.client })
    try {
      const res = await conn6.runTurn({ prompt: 'Delayed subscribe', turnTimeoutMs: 30, disposeWaitMs: 200 })
      expect(res.outcome).toBe('timeout')
      expect(res.disposed).toBe(true)
      expect(host6.received.some(call => call.method === 'unsubscribe' && call.channel === res.chatUri)).toBe(true)
    } finally {
      await conn6.close()
      await host6.stop()
    }

    // 7. Async session initialization (`lifecycle: 'creating'`) waits for `session/defaultChatChanged` + `session/ready` before using defaultChat.
    const asyncDefaultChat = 'ahp-chat:/async-default-chat'
    const host7 = new FakeAgentHost({
      sessions: {
        asyncSessionInit: { defaultChatUri: asyncDefaultChat, delayMs: 20 },
        createChatError: { code: -32600, message: 'Session backend is not ready' },
        onDispatchAction: (_channel, action, emit) => {
          if (action.type === 'chat/turnStarted') {
            const turnId = String(action.turnId)
            emit({ type: 'chat/delta', turnId, partId: 'p1', content: 'Async init ok' })
            emit({ type: 'chat/turnComplete', turnId, duration: 5 })
          }
        },
      },
    })
    const conn7 = await AgentHostConnection.open(target, { connectTransport: async () => host7.client })
    try {
      const res = await conn7.runTurn({ prompt: 'Async init test', turnTimeoutMs: 2_000 })
      expect(res.outcome).toBe('completed')
      expect(res.chatUri).toBe(asyncDefaultChat)
      expect(res.text).toBe('Async init ok')
      expect(host7.methods).not.toContain('createChat')
    } finally {
      await conn7.close()
      await host7.stop()
    }

    // 8. Initial `lifecycle: 'failed'` snapshot fails immediately with sanitized creationError without dispatching any prompt.
    const host8 = new FakeAgentHost({
      sessions: {
        failedSessionSnapshot: { message: 'Provider SDK failed to start', defaultChatUri: 'ahp-chat:/ignored' },
      },
    })
    const conn8 = await AgentHostConnection.open(target, { connectTransport: async () => host8.client })
    try {
      const res = await conn8.runTurn({ prompt: 'Must not run on failed session', turnTimeoutMs: 2_000 })
      expect(res.outcome).toBe('error')
      expect(res.error).toContain('Provider SDK failed to start')
      expect(host8.dispatchedActions).toHaveLength(0)
      expect(res.disposed).toBe(true)
      expect(res.tempDirRemoved).toBe(true)
    } finally {
      await conn8.close()
      await host8.stop()
    }
  })
})
