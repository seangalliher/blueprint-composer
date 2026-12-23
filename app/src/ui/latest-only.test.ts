import { describe, expect, it } from 'vitest'
import { latestOnly } from './latest-only'

function deferred<Value>() {
  let resolve!: (value: Value) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<Value>((resolveValue, rejectValue) => { resolve = resolveValue; reject = rejectValue })
  return { promise, resolve, reject }
}

describe('latestOnly', () => {
  it('delivers the last answer asked for, even when an older one arrives after it', async () => {
    const delivered: string[] = []
    const loader = latestOnly<string>(value => delivered.push(value))
    const older = deferred<string>()
    const newer = deferred<string>()
    const first = loader.load(() => older.promise)
    const second = loader.load(() => newer.promise)
    newer.resolve('newer')
    await second
    older.resolve('older')
    await first
    expect(delivered).toEqual(['newer'])
  })

  it('delivers answers that arrive in order, one after another', async () => {
    const delivered: string[] = []
    const loader = latestOnly<string>(value => delivered.push(value))
    await loader.load(async () => 'one')
    await loader.load(async () => 'two')
    expect(delivered).toEqual(['one', 'two'])
  })

  it('drops an answer that arrives after cancel, and delivers the next one', async () => {
    const delivered: string[] = []
    const loader = latestOnly<string>(value => delivered.push(value))
    const slow = deferred<string>()
    const pending = loader.load(() => slow.promise)
    loader.cancel()
    slow.resolve('too late')
    await pending
    await loader.load(async () => 'fresh')
    expect(delivered).toEqual(['fresh'])
  })

  it('does not deliver a failed load, and lets the caller handle it', async () => {
    const delivered: string[] = []
    const loader = latestOnly<string>(value => delivered.push(value))
    await expect(loader.load(async () => { throw new Error('Network down.') })).rejects.toThrow('Network down.')
    expect(delivered).toEqual([])
  })
})
