import { createInterface } from 'node:readline/promises'
import type { Readable, Writable } from 'node:stream'

export interface PromptStreams {
  input: Readable
  output: Writable
}

/** Asks a yes or no question. Only an explicit yes counts: anything else is a no, and so is the input ending before an answer. */
export async function confirm(question: string, streams: PromptStreams = { input: process.stdin, output: process.stderr }): Promise<boolean> {
  const lines = createInterface({ input: streams.input, output: streams.output })
  try {
    const answer = await new Promise<string>(resolve => {
      lines.once('close', () => resolve(''))
      lines.question(question).then(resolve, () => resolve(''))
    })
    return /^y(es)?$/i.test(answer.trim())
  } finally {
    lines.close()
  }
}
