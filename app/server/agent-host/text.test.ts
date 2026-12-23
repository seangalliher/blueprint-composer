import { describe, expect, it } from 'vitest'
import { cleanText, hasControlCharacters } from './text.js'

describe('control characters', () => {
  it('finds C0, DEL and C1 controls and nothing else', () => {
    for (const text of ['a\u0000b', 'a\nb', 'a\tb', 'a\u001bb', 'a\u007fb', 'a\u0085b', 'a\u009fb']) expect(hasControlCharacters(text), JSON.stringify(text)).toBe(true)
    for (const text of ['', 'plain', 'unicode é ü 漢字 😀', '\u00a0 non-breaking space', 'a\u00a0b']) expect(hasControlCharacters(text), JSON.stringify(text)).toBe(false)
  })

  it('strips them, keeps the rest and bounds the length', () => {
    expect(cleanText('Copi\u001b[31mlot\u0007\u009b')).toBe('Copi[31mlot')
    expect(cleanText('漢字😀 ok')).toBe('漢字😀 ok')
    expect(cleanText('x'.repeat(500), 10)).toHaveLength(10)
    expect(cleanText(undefined)).toBe('')
    expect(cleanText({ toString: () => 'object' })).toBe('')
  })
})
