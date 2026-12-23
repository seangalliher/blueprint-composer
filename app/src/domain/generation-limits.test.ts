import { describe, expect, it } from 'vitest'
import { copyWithinJsonBudget, jsonBytesExceed, MAX_JSON_BYTES, UNSAFE_NARRATIVE_PATTERN } from './generation-limits'

/** The pattern as it was before #116, kept as an oracle. It backtracks in quadratic time, so it is run on short text only. */
const LEGACY_PATTERN = /(?:https?:\/\/|www\.|(?:javascript|vbscript|data|file):|<\s*\/?\s*[A-Za-z][^>]*>|```|~~~|=>|\$\(|\b(?:eval|exec|require|Function)\s*\(|\bfunction\s*\w*\s*\(|\b(?:const|let|var)\s+[\w$]+\s*=|(?<![\w$])[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+\s*\(|\b(?:curl|wget|powershell|cmd\.exe)\b)/i

/** A small deterministic generator, so that a failure can be reproduced. */
function mulberry32(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const TOKENS = [
  '<', '>', '/', ' ', '  ', '\n', '\t', '\u00a0', 'a', 'B', 'x', 'é', '1', '.', '(', ')', '$', '_', '=', ':', ',', '"', "'",
  'function', 'const ', 'let ', 'var ', 'Function', 'eval', 'exec', 'require', 'curl', 'powershell', 'cmd.exe', 'wget',
  'https://', 'http:', 'www.', 'data', 'file', 'javascript', 'vbscript', '```', '~~~', '=>', '$(', '</', '<a', '<b>', 'a.b(', 'x.y.z(',
]

describe('UNSAFE_NARRATIVE_PATTERN', () => {
  it.each([
    ['https://example.com/x', true],
    ['see www.example.com', true],
    ['javascript:alert(1)', true],
    ['<b>bold</b>', true],
    ['< / script >', true],
    ['a <b with no closing bracket', false],
    ['1 < 2 and 3 > 2', false],
    ['Use ```code``` here', true],
    ['(x) => x', true],
    ['$(whoami)', true],
    ['eval (code)', true],
    ['function f(a)', true],
    ['function  (a)', true],
    ['functionality (new)', true],
    ['const total = 1', true],
    ['invoice.total (see policy)', true],
    ['obj.method(1)', true],
    ['a.b.c.d (1)', true],
    ['foo().bar.baz(1)', true],
    ['1a.b(2)', false],
    ['a . b(2)', false],
    ['Approve the invoice (see the policy).', false],
    ['Check the vendor balance before posting.', false],
    ['Run curl now', true],
    ['The cmd.exe shell', true],
  ])('classifies %j as %s', (text, expected) => {
    expect(UNSAFE_NARRATIVE_PATTERN.test(text)).toBe(expected)
  })

  it('gives the same answer as the pattern that it replaced, on random text built from the tokens that the pattern reads', () => {
    const random = mulberry32(116)
    let unsafe = 0
    const samples = 250_000
    for (let sample = 0; sample < samples; sample += 1) {
      let text = ''
      for (let count = 1 + Math.floor(random() * 14); count > 0; count -= 1) text += TOKENS[Math.floor(random() * TOKENS.length)]
      const expected = LEGACY_PATTERN.test(text)
      if (expected) unsafe += 1
      if (UNSAFE_NARRATIVE_PATTERN.test(text) !== expected) throw new Error(`The patterns disagree on ${JSON.stringify(text)}: the old one says ${expected}.`)
    }
    // Both outcomes are common, so the comparison is not vacuous.
    expect(unsafe).toBeGreaterThan(samples * 0.05)
    expect(unsafe).toBeLessThan(samples * 0.95)
  })

  it('tests a long field of every adversarial shape in linear time', () => {
    // Twice the 20,000 characters that a field can have, so that the quadratic pattern needs about a second for each shape.
    const size = 40_000
    const inputs: Record<string, string> = {
      'a long dotted chain': `${'x.'.repeat(size / 2 - 1)}x`,
      'a long dotted chain ending in a call': `${'x.'.repeat(size / 2 - 1)}x(`,
      'tags that never close': '<a'.repeat(size / 2),
      'one tag opener and a long run of blanks': `<${' '.repeat(size)}`,
      'a function and a long run of blanks': `function${' '.repeat(size)}`,
      'a function, a word and a long run of blanks': `function ${'a'.repeat(size / 2)}${' '.repeat(size / 2)}`,
      'a declaration and a long word': `const ${'a'.repeat(size)}`,
      'a long run of blanks and a dotted pair': `${' '.repeat(size)}x.y`,
      'dotted pairs and blanks before many parentheses': `${'x.y ' .repeat(size / 8)}${'( '.repeat(size / 8)}`,
      'many parentheses after a long word': `${'a'.repeat(size / 2)}${'('.repeat(size / 2)}`,
    }
    const started = performance.now()
    for (const [name, text] of Object.entries(inputs)) {
      const before = performance.now()
      UNSAFE_NARRATIVE_PATTERN.test(text)
      expect(performance.now() - before, name).toBeLessThan(250)
    }
    // The ten of them together are a few milliseconds of work, not the seconds that the old pattern needed for the first.
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('the JSON budget', () => {
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

  it('never says that a value is over a budget that its JSON fits, whatever the value holds', () => {
    const random = mulberry32(1174)
    const strings = ['', 'a', 'ab c', 'é', '€€', '😀', '\ud800', '\u0001', '"', '\\', '\n', 'x'.repeat(50)]
    const make = (depth: number): unknown => {
      const choice = Math.floor(random() * (depth > 3 ? 5 : 8))
      if (choice === 0) return strings[Math.floor(random() * strings.length)]
      if (choice === 1) return Math.floor(random() * 1e6) - 5e5
      if (choice === 2) return random() < 0.5
      if (choice === 3) return null
      if (choice === 4) return random() < 0.5 ? undefined : () => 1
      if (choice <= 6) return Array.from({ length: Math.floor(random() * 5) }, () => make(depth + 1))
      return Object.fromEntries(Array.from({ length: Math.floor(random() * 5) }, (_, index) => [`k${index}${strings[Math.floor(random() * strings.length)]}`, make(depth + 1)]))
    }
    let nested = 0
    for (let sample = 0; sample < 5000; sample += 1) {
      const value = { root: make(0) }
      const exact = bytes(value)
      if (exact > 40) nested += 1
      if (jsonBytesExceed(value, exact)) throw new Error(`The walk says that ${JSON.stringify(value)} is over ${exact} bytes, which is its length.`)
      if (!jsonBytesExceed(value, 1)) throw new Error(`The walk does not see that ${JSON.stringify(value)} is over a byte.`)
    }
    // Values of every size are made, so the check is not vacuous.
    expect(nested).toBeGreaterThan(500)
  })

  it('counts a value that is referred to many times as many times as JSON writes it, and stops early', () => {
    const shared = Array.from({ length: 1000 }, () => 'x'.repeat(100))
    // A thousand references to one array: about 100 MB of JSON, and almost nothing in memory.
    const value = Array.from({ length: 1000 }, () => shared)
    const started = performance.now()
    expect(jsonBytesExceed(value, MAX_JSON_BYTES)).toBe(true)
    expect(copyWithinJsonBudget(value, MAX_JSON_BYTES)).toBeUndefined()
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('stops on a value that refers to itself, and on a sparse array of a very large length', () => {
    const loop: Record<string, unknown> = { name: 'loop' }
    loop.self = loop
    loop.list = [loop, loop]
    expect(jsonBytesExceed(loop, MAX_JSON_BYTES)).toBe(true)
    expect(copyWithinJsonBudget(loop, MAX_JSON_BYTES)).toBeUndefined()
    expect(jsonBytesExceed(new Array(2_000_000_000), MAX_JSON_BYTES)).toBe(true)
  })

  it('leaves out what JSON leaves out', () => {
    expect(jsonBytesExceed({ a: undefined, b: () => 1, c: Symbol('c') }, 2)).toBe(false)
  })

  it('copies a value of exactly the budget, in bytes of UTF-8, and refuses one a byte longer', () => {
    const value = { a: '€'.repeat(10) }
    expect(bytes(value)).toBe(38)
    const copy = copyWithinJsonBudget(value, 38)
    expect(copy).toEqual(value)
    expect(copy).not.toBe(value)
    expect(copyWithinJsonBudget(value, 37)).toBeUndefined()
    expect(copyWithinJsonBudget(undefined, 37)).toBeUndefined()
  })
})
