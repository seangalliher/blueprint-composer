import { EventEmitter } from 'node:events'
import { constants } from 'node:os'
import { describe, expect, it } from 'vitest'
import { availableStopSignals, FATAL_EVENTS, isUnexpectedFailure, STOP_SIGNALS, type StopSignal, stopExitCode, UnexpectedFailure, watchFatal, watchStop } from './stop.js'

const counts = (source: EventEmitter) => Object.fromEntries(STOP_SIGNALS.map(name => [name, source.listenerCount(name)]))

describe('the signals that ask a process to stop', () => {
  it('always include interrupt, terminate and hang up, and break only where the platform has it', () => {
    const names = availableStopSignals()
    expect(names).toEqual(expect.arrayContaining(['SIGINT', 'SIGTERM', 'SIGHUP']))
    expect(names.includes('SIGBREAK')).toBe((constants.signals as Record<string, number | undefined>).SIGBREAK !== undefined)
  })

  it('give the exit status a shell reports for a process that was ended by them', () => {
    expect(stopExitCode('SIGINT')).toBe(130)
    expect(stopExitCode('SIGTERM')).toBe(143)
    expect(stopExitCode('SIGHUP')).toBe(129)
    if (availableStopSignals().includes('SIGBREAK')) expect(stopExitCode('SIGBREAK')).toBe(149)
  })
})

describe('watching for a request to stop', () => {
  it('listens for every signal and stops listening when released', () => {
    const source = new EventEmitter()
    const watch = watchStop(source)
    for (const name of availableStopSignals()) expect(source.listenerCount(name), name).toBe(1)
    watch.release()
    expect(Object.values(counts(source)).every(count => count === 0)).toBe(true)
    watch.release()
    expect(Object.values(counts(source)).every(count => count === 0)).toBe(true)
  })

  it('listens to nothing until it is asked to, and nothing else', () => {
    const source = new EventEmitter()
    expect(Object.values(counts(source)).every(count => count === 0)).toBe(true)
    expect(source.eventNames()).toEqual([])
    watchStop(source).release()
    expect(source.eventNames()).toEqual([])
  })

  it('aborts on the first request, records which one it was and tells the caller once', () => {
    const source = new EventEmitter()
    const told: StopSignal[] = []
    const watch = watchStop(source, name => told.push(name))
    expect(watch.signal.aborted).toBe(false)
    expect(watch.stoppedBy).toBeUndefined()
    source.emit('SIGTERM')
    expect(watch.signal.aborted).toBe(true)
    expect(watch.stoppedBy).toBe('SIGTERM')
    source.emit('SIGINT')
    source.emit('SIGHUP')
    expect(watch.stoppedBy).toBe('SIGTERM')
    expect(told).toEqual(['SIGTERM'])
    watch.release()
  })

  it('still winds down when the notice itself fails', () => {
    const source = new EventEmitter()
    const watch = watchStop(source, () => {
      throw new Error('stderr is gone')
    })
    expect(() => source.emit('SIGINT')).not.toThrow()
    expect(watch.signal.aborted).toBe(true)
    expect(watch.stoppedBy).toBe('SIGINT')
    watch.release()
  })

  it('can be limited to the signals it is given', () => {
    const source = new EventEmitter()
    const watch = watchStop(source, undefined, ['SIGINT'])
    expect(source.listenerCount('SIGINT')).toBe(1)
    expect(source.listenerCount('SIGTERM')).toBe(0)
    source.emit('SIGTERM')
    expect(watch.signal.aborted).toBe(false)
    watch.release()
  })

  it('ignores requests that arrive after it has been released', () => {
    const source = new EventEmitter()
    const watch = watchStop(source)
    watch.release()
    source.emit('SIGINT')
    expect(watch.signal.aborted).toBe(false)
    expect(watch.stoppedBy).toBeUndefined()
  })

  it('can be told to stop without a signal, which names no signal', () => {
    const source = new EventEmitter()
    const watch = watchStop(source)
    watch.stop()
    watch.stop()
    expect(watch.signal.aborted).toBe(true)
    expect(watch.stoppedBy).toBeUndefined()
    watch.release()
  })

  it('carries the reason it was stopped for, and keeps the first one', () => {
    const source = new EventEmitter()
    const watch = watchStop(source)
    const failure = new UnexpectedFailure()
    watch.stop(failure)
    watch.stop(new Error('a second reason'))
    expect(watch.signal.reason).toBe(failure)
    expect(isUnexpectedFailure(watch.signal.reason)).toBe(true)
    watch.release()
  })

  it('does not take a request from the person for a failure of the probe', () => {
    const source = new EventEmitter()
    const watch = watchStop(source)
    source.emit('SIGINT')
    expect(isUnexpectedFailure(watch.signal.reason)).toBe(false)
    expect(isUnexpectedFailure(new Error('x'))).toBe(false)
    expect(isUnexpectedFailure(undefined)).toBe(false)
    watch.release()
  })
})

describe('watching for code that fails with nothing to catch it', () => {
  it('listens for both kinds of failure and stops listening when released', () => {
    const source = new EventEmitter()
    const release = watchFatal(source, () => undefined)
    for (const name of FATAL_EVENTS) expect(source.listenerCount(name), name).toBe(1)
    release()
    release()
    expect(source.eventNames()).toEqual([])
  })

  it('tells the caller which kind it was and what failed, so the process does not end on the spot', () => {
    const source = new EventEmitter()
    const told: [string, unknown][] = []
    const release = watchFatal(source, (event, error) => told.push([event, error]))
    const thrown = new Error('boom')
    const rejected = new Error('nobody caught this')
    source.emit('uncaughtException', thrown)
    source.emit('unhandledRejection', rejected, Promise.resolve())
    expect(told).toEqual([
      ['uncaughtException', thrown],
      ['unhandledRejection', rejected],
    ])
    release()
    source.emit('unhandledRejection', rejected)
    expect(told).toHaveLength(2)
  })

  it('does not let a failure to report make things worse', () => {
    const source = new EventEmitter()
    const release = watchFatal(source, () => {
      throw new Error('stderr is gone')
    })
    expect(() => source.emit('uncaughtException', new Error('boom'))).not.toThrow()
    release()
  })
})
