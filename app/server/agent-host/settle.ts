export type Settled<T> = { kind: 'done'; value: T } | { kind: 'failed'; error: unknown } | { kind: 'timeout' } | { kind: 'aborted' }

/**
 * Waits for `work` for at most `ms`, and for no longer once `signal` is aborted. A request to a host that has stopped
 * answering cannot be cancelled, so it is abandoned instead: whatever it does later is ignored, and a failure of it is
 * swallowed here, so it can never surface afterwards as an unhandled rejection.
 */
export function settle<T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<Settled<T>> {
  return new Promise(resolve => {
    let timer: NodeJS.Timeout | undefined
    const stop = () => finish({ kind: 'aborted' })
    const finish = (result: Settled<T>) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      resolve(result)
    }
    work.then(
      value => finish({ kind: 'done', value }),
      (error: unknown) => finish({ kind: 'failed', error }),
    )
    timer = setTimeout(() => finish({ kind: 'timeout' }), Math.max(0, ms))
    timer.unref()
    if (signal?.aborted) finish({ kind: 'aborted' })
    else signal?.addEventListener('abort', stop, { once: true })
  })
}

/** Resolves after `ms`. It never keeps the process alive on its own. */
export function pause(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, Math.max(0, ms)).unref()
  })
}
