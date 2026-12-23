import { describe, expect, it } from 'vitest'
import { splitTableRow, tableRowText } from './table-text'

const alphabet = ['a', ' ', '\\', '|']
const fenceAlphabet = ['~', '`', '\\', 'a', ' ']

/** Every text of up to `maxLength` characters over a small alphabet that holds all the characters a row treats specially. */
function everyText(maxLength: number, characters: readonly string[] = alphabet): string[] {
  const all = ['']
  let level = ['']
  for (let length = 1; length <= maxLength; length += 1) {
    level = level.flatMap(text => characters.map(character => text + character))
    all.push(...level)
  }
  return all
}

/** A row as the Word extractor writes it: trimmed, as every extracted segment is. */
const writeRow = (cells: readonly string[]): string => tableRowText(cells).trim()

describe('table row text', () => {
  it('reads back exactly the cells it writes, for every short cell text and every cell position', () => {
    const texts = everyText(6)
    expect(texts).toHaveLength(5461)
    for (const text of texts) {
      for (const cells of [[text, 'y'], ['x', text], ['x', text, 'y'], ['', text, ''], [text, text]]) {
        expect(splitTableRow(writeRow(cells), false), JSON.stringify(cells)).toEqual(cells.map(cell => cell.trim()))
      }
    }
  })

  it('never starts a row with a fence marker, and still reads back the first cell exactly, for every short text over the marker characters', () => {
    const texts = everyText(7, fenceAlphabet)
    expect(texts).toHaveLength(97656)
    const failures: string[] = []
    for (const text of texts) {
      for (const cells of [[text, 'y'], [text, '']]) {
        const row = writeRow(cells)
        const expected = cells.map(cell => cell.trim())
        if (/^\s*(?:`{3,}|~{3,})/.test(row) || JSON.stringify(splitTableRow(row, false)) !== JSON.stringify(expected)) failures.push(JSON.stringify(cells))
      }
    }
    expect(failures.slice(0, 5)).toEqual([])
  })

  it('writes one backslash before a fence marker that starts the first cell, after any backslashes it has, and reads it away', () => {
    expect(tableRowText(['~~~json\n{}\n~~~', 'Example'])).toBe('\\~~~json {} ~~~ | Example')
    expect(tableRowText(['```', 'x'])).toBe('\\``` | x')
    expect(tableRowText(['\\~~~', 'x'])).toBe('\\\\~~~ | x')
    // Two tildes are not a fence, and a marker that does not start the row is text.
    expect(tableRowText(['~~', 'x'])).toBe('~~ | x')
    expect(tableRowText(['x', '~~~'])).toBe('x | ~~~')
    expect(tableRowText(['', '~~~'])).toBe(' | ~~~')
    expect(tableRowText(['~~~'])).toBe('~~~')
    expect(splitTableRow('\\~~~json {} ~~~ | Example', false)).toEqual(['~~~json {} ~~~', 'Example'])
    expect(splitTableRow('\\\\~~~ | x', false)).toEqual(['\\~~~', 'x'])
    // Markdown is not written by the extractor, so nothing is read away there.
    expect(splitTableRow('| \\~~~ | x |', true)).toEqual(['\\~~~', 'x'])
  })

  it('writes a pipe as \\| and doubles the backslashes before it, and leaves every other backslash alone', () => {
    expect(tableRowText(['A | B', 'x'])).toBe('A \\| B | x')
    expect(tableRowText(['a\\|b', 'x'])).toBe('a\\\\\\|b | x')
    expect(tableRowText(['a\\\\|b', 'x'])).toBe('a\\\\\\\\\\|b | x')
    expect(tableRowText(['C:\\Temp / \\\\server\\share', 'x'])).toBe('C:\\Temp / \\\\server\\share | x')
    expect(tableRowText(['ends with a backslash\\', 'next'])).toBe('ends with a backslash\\ | next')
  })

  it('writes a row of several cells on one line, whatever separates the lines of a cell', () => {
    expect(tableRowText(['One\ntwo', 'three\n\n  four'])).toBe('One two | three four')
    expect(tableRowText(['a\u2028b\u2029c\u0085d', 'x'])).toBe('a b c d | x')
  })

  it('writes a row of one cell as it is, which has no delimiter, so list items stay apart and pipes stay text', () => {
    expect(tableRowText(['1. Verify the invoice.\n2. Record the approval.'])).toBe('1. Verify the invoice.\n2. Record the approval.')
    expect(tableRowText(['1. Compare A | B\nC:\\Temp\\|'])).toBe('1. Compare A | B\nC:\\Temp\\|')
  })

  it('reads \\| as a pipe in the cell, and a run of backslashes before a pipe by its parity', () => {
    expect(splitTableRow('a\\|b | c', false)).toEqual(['a|b', 'c'])
    expect(splitTableRow('a\\\\| c', false)).toEqual(['a\\', 'c'])
    expect(splitTableRow('a\\\\\\| c', false)).toEqual(['a\\| c'])
    expect(splitTableRow('a\\\\\\\\| c', false)).toEqual(['a\\\\', 'c'])
    expect(splitTableRow('C:\\Temp | \\\\server\\share', false)).toEqual(['C:\\Temp', '\\\\server\\share'])
  })

  it('drops the empty cell that an outer pipe leaves in Markdown, and keeps it in extracted Word text', () => {
    expect(splitTableRow('| a | b |', true)).toEqual(['a', 'b'])
    expect(splitTableRow('a | b', true)).toEqual(['a', 'b'])
    expect(splitTableRow('| a | b', true)).toEqual(['a', 'b'])
    expect(splitTableRow('| a | b |', false)).toEqual(['', 'a', 'b', ''])
    expect(splitTableRow('a | b |', false)).toEqual(['a', 'b', ''])
    // A pipe that a backslash escapes is not an outer pipe, and one after an escaped backslash is.
    expect(splitTableRow('| a | b\\|', true)).toEqual(['a', 'b|'])
    expect(splitTableRow('| a | b \\\\|', true)).toEqual(['a', 'b \\'])
    expect(splitTableRow('\\\\| a', true)).toEqual(['\\', 'a'])
    expect(splitTableRow('|', true)).toEqual([])
    expect(splitTableRow('no delimiter', true)).toBeUndefined()
  })

  it('works in time linear in the length of the row', () => {
    const run = '\\'.repeat(400_000)
    const started = performance.now()
    expect(tableRowText([run])).toBe(run)
    const cell = `${run}|${run}`
    expect(splitTableRow(tableRowText([cell, 'z']), false)).toEqual([cell, 'z'])
    expect(splitTableRow(`| a | ${run}`, true)).toEqual(['a', run])
    expect(splitTableRow(`${run}|`, true)).toEqual([run.slice(0, 200_000)])
    expect(splitTableRow(`${run} | ${run}`, false)).toEqual([run, run])
    expect(performance.now() - started).toBeLessThan(2000)
  })
})
