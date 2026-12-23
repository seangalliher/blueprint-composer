import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { confirm } from './prompt.js'

/** Answers the question with exactly this input, and ends it, as a terminal does when it is closed. */
const ask = async (input: string | undefined) => {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const shown: string[] = []
  stdout.on('data', chunk => shown.push(String(chunk)))
  const answer = confirm('Continue? [y/N] ', { input: stdin, output: stdout })
  if (input !== undefined) stdin.write(input)
  stdin.end()
  return { answer: await answer, shown: shown.join('') }
}

describe('asking a yes or no question', () => {
  it('counts an explicit yes, in any case', async () => {
    for (const text of ['y\n', 'Y\n', 'yes\n', 'YES\n', 'Yes\r\n', '  y  \n']) expect((await ask(text)).answer, JSON.stringify(text)).toBe(true)
  })

  it('counts everything else as no', async () => {
    for (const text of ['n\n', 'N\n', 'no\n', '\n', '\r\n', ' \n', 'yep\n', 'yeah\n', 'ye\n', 'y y\n', 'yes please\n', '1\n', 'true\n', 'ok\n', 'sure\n', 'yy\n', 'y;\n']) {
      expect((await ask(text)).answer, JSON.stringify(text)).toBe(false)
    }
  })

  it('counts input that ends before an answer as no, and does not hang', async () => {
    expect((await ask(undefined)).answer).toBe(false)
  })

  it('shows the question', async () => {
    expect((await ask('n\n')).shown).toContain('Continue? [y/N] ')
  })
})
