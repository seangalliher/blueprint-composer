import { createElement } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LazyBoundary } from '../components/LazyBoundary'
import { LazyGenerationContext, retryableLazy } from './retryable-lazy'

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let html = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    html += decoder.decode(value, { stream: true })
  }
  return html + decoder.decode()
}

describe('retryableLazy & LazyBoundary (#30)', () => {
  it('invokes loader once on persistent failure without a retry storm, then recovers cleanly on a new generation', async () => {
    let calls = 0
    const loader = vi.fn(async () => {
      calls += 1
      if (calls === 1) throw new Error('Chunk fetch failed')
      return { default: () => createElement('span', null, 'loaded-ok') }
    })
    const Component = retryableLazy(loader)

    // First render inside LazyBoundary (generation "1:0") — loader rejects once and does NOT loop.
    const errors: unknown[] = []
    const stream1 = await renderToReadableStream(
      createElement(LazyBoundary, { label: 'test module' }, createElement(Component)),
      { onError: err => { errors.push(err) } },
    )
    await stream1.allReady
    expect(loader).toHaveBeenCalledTimes(1)
    expect(errors.some(err => err instanceof Error && err.message === 'Chunk fetch failed')).toBe(true)

    // Re-rendering in the SAME generation ('1:0') reuses the rejected wrapper without calling loader again.
    const errorsRepeat: unknown[] = []
    const streamSame = await renderToReadableStream(
      createElement(LazyGenerationContext.Provider, { value: '1:0' }, createElement(Component)),
      { onError: err => { errorsRepeat.push(err) } },
    ).catch(err => { errorsRepeat.push(err); return undefined })
    if (streamSame) await streamSame.allReady
    expect(loader).toHaveBeenCalledTimes(1)

    // Advancing to a new generation ('1:1', as LazyBoundary Retry or modal reopen does) invokes loader fresh and succeeds.
    const stream2 = await renderToReadableStream(
      createElement(LazyGenerationContext.Provider, { value: '1:1' }, createElement(Component)),
    )
    await stream2.allReady
    expect(await readStream(stream2)).toContain('loaded-ok')
    expect(loader).toHaveBeenCalledTimes(2)

    // Once resolved, subsequent generations reuse the resolved module without extra loader calls.
    const stream3 = await renderToReadableStream(
      createElement(LazyGenerationContext.Provider, { value: '2:0' }, createElement(Component)),
    )
    await stream3.allReady
    expect(await readStream(stream3)).toContain('loaded-ok')
    expect(loader).toHaveBeenCalledTimes(2)
  })
})
