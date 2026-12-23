import { getEventListeners } from 'node:events'
import { describe, expect, it } from 'vitest'
import { pause, settle } from './settle.js'

const never = () => new Promise<never>(() => undefined)

describe('settling a wait', () => {
  it('hands back the value of work that finishes in time', async () => {
    expect(await settle(Promise.resolve(42), 1000)).toEqual({ kind: 'done', value: 42 })
  })

  it('hands back the error of work that fails, instead of throwing it', async () => {
    const error = new Error('no')
    expect(await settle(Promise.reject(error), 1000)).toEqual({ kind: 'failed', error })
  })

  it('gives up on work that takes too long, and says so', async () => {
    const started = Date.now()
    expect(await settle(never(), 40)).toEqual({ kind: 'timeout' })
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('treats a time that has already run out as a timeout without waiting', async () => {
    expect(await settle(never(), 0)).toEqual({ kind: 'timeout' })
    expect(await settle(never(), -50)).toEqual({ kind: 'timeout' })
  })

  it('stops waiting when the signal is aborted', async () => {
    const controller = new AbortController()
    const waiting = settle(never(), 10_000, controller.signal)
    controller.abort()
    expect(await waiting).toEqual({ kind: 'aborted' })
  })

  it('does not wait at all when the signal was aborted before it began', async () => {
    expect(await settle(never(), 10_000, AbortSignal.abort())).toEqual({ kind: 'aborted' })
  })

  it('swallows what abandoned work does later, so nothing surfaces as an unhandled rejection', async () => {
    const unhandled: unknown[] = []
    const record = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', record)
    try {
      let fail: (error: Error) => void = () => undefined
      const late = new Promise<never>((_, reject) => (fail = reject))
      expect(await settle(late, 20)).toEqual({ kind: 'timeout' })
      fail(new Error('too late to matter'))
      const controller = new AbortController()
      let failAfterAbort: (error: Error) => void = () => undefined
      const waiting = settle(new Promise<never>((_, reject) => (failAfterAbort = reject)), 10_000, controller.signal)
      controller.abort()
      await waiting
      failAfterAbort(new Error('also too late'))
      await pause(40)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', record)
    }
  })

  it('leaves nothing listening on the signal once it has finished, however it finished', async () => {
    const controller = new AbortController()
    const listeners = () => getEventListeners(controller.signal, 'abort').length
    await settle(Promise.resolve(1), 1000, controller.signal)
    expect(listeners()).toBe(0)
    await settle(Promise.reject(new Error('x')), 1000, controller.signal)
    expect(listeners()).toBe(0)
    await settle(never(), 20, controller.signal)
    expect(listeners()).toBe(0)
    const waiting = settle(never(), 10_000, controller.signal)
    expect(listeners()).toBe(1)
    controller.abort()
    await waiting
    expect(listeners()).toBe(0)
  })
})

describe('pausing', () => {
  it('resolves after about the time asked, and at once for none', async () => {
    const started = Date.now()
    await pause(40)
    expect(Date.now() - started).toBeGreaterThanOrEqual(30)
    await pause(0)
    await pause(-5)
  })
})
