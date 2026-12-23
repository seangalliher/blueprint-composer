import { ApiError } from './errors.js'

export function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof ApiError ? signal.reason : new ApiError('GENERATION_TIMEOUT')
}

export function abortable<Result>(operation: Promise<Result>, signal: AbortSignal): Promise<Result> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason instanceof ApiError ? signal.reason : new ApiError('GENERATION_TIMEOUT'))
    signal.addEventListener('abort', onAbort, { once: true })
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
    if (signal.aborted) onAbort()
  })
}

export async function settlesWithin(operation: Promise<unknown>, milliseconds: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operation.then(() => true, () => true),
      new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), milliseconds) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}