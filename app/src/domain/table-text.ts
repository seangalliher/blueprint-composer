/**
 * How a table row is written as text. The Word extractor writes rows and the local parser reads them, so both halves are
 * here and are exact inverses over the rows the extractor writes.
 *
 * A row of several cells is its cells joined with " | ", on one line. A pipe inside a cell is written \| and the backslashes
 * directly before it are doubled, so a run of k backslashes followed by a pipe is read as k / 2 backslashes and a delimiter
 * when k is even, or (k - 1) / 2 backslashes and a pipe in the cell when k is odd. A run of backslashes that no pipe follows
 * is left as it is, so a path such as C:\Temp or \\server\share is not changed. A line that starts with three backticks or
 * tildes opens a code fence in the parser, so when the first cell starts with such a marker, after any backslashes, one more
 * backslash is written in front of it and read away again. Text that an earlier version extracted has no such backslash, so a
 * first cell of it that began with a backslash and a marker loses one backslash when read. A row of one cell has no
 * delimiter, so it is written as it is: its line breaks may separate the items of a list, and its pipes and fence markers are
 * text. Every function here makes one pass over its input.
 */

/** Backslashes, then a run of three or more backticks or tildes. */
const BACKSLASHES_AND_FENCE_MARKER = /^\\*(?:`{3,}|~{3,})/

/** A cell on one line: every line break, including U+0085, U+2028 and U+2029, becomes a space. */
export function oneLine(text: string): string {
  return text.split(/[\n\u0085\u2028\u2029]/).map(line => line.trim()).filter(Boolean).join(' ')
}

function escapePipes(text: string): string {
  let escaped = ''
  let copied = 0
  for (let pipe = text.indexOf('|'); pipe !== -1; pipe = text.indexOf('|', pipe + 1)) {
    let runStart = pipe
    while (runStart > copied && text[runStart - 1] === '\\') runStart -= 1
    escaped += `${text.slice(copied, pipe)}${'\\'.repeat(pipe - runStart + 1)}|`
    copied = pipe + 1
  }
  return escaped + text.slice(copied)
}

/** Preserve the original item boundaries when an item contains the row's own separator. */
export function wordListMarker(column: number, parts: readonly string[]): string {
  const lengths = parts.some(part => part.includes(' / ')) ? parts.map(part => 'l' + part.length).join('') : ''
  return column + 'l' + parts.length + lengths
}

export function wordListParts(column: number, cell: string | undefined, marker: string | undefined): string[] | undefined {
  if (!cell || !marker) return
  const [index, total, ...lengths] = marker.split('l')
  if (index !== String(column)) return
  const parts: string[] = []
  if (!lengths.length) {
    const legacy = cell.split(' / ')
    return legacy.length > 1 && total === String(legacy.length) ? legacy : undefined
  }
  if (lengths.length < 2 || total !== String(lengths.length)) return
  let start = 0
  for (const size of lengths) {
    if (!/^[1-9]\d{0,4}$/.test(size)) return
    if (start) {
      if (!cell.startsWith(' / ', start)) return
      start += 3
    }
    const end = start + Number(size)
    if (end > cell.length) return
    parts.push(cell.slice(start, end))
    start = end
  }
  return start === cell.length ? parts : undefined
}

/** The text of a table row, from the text of its cells. */
export function tableRowText(cells: readonly string[]): string {
  if (cells.length === 1) return cells[0]
  const written = cells.map(cell => escapePipes(oneLine(cell)))
  if (written.length > 0 && BACKSLASHES_AND_FENCE_MARKER.test(written[0])) written[0] = `\\${written[0]}`
  return written.join(' | ')
}

/**
 * Splits a table row into trimmed cells, or returns nothing for a line without a pipe. In Markdown the outer pipes are
 * decoration, so a pipe at either end leaves an empty cell that is dropped. Text extracted from a Word file has no outer
 * pipes, so there a pipe at an end is a delimiter next to an empty cell, which the cell count of the row has to keep.
 */
export function splitTableRow(line: string, outerPipes: boolean): string[] | undefined {
  const body = line.trim()
  if (!body.includes('|')) return undefined
  const cells: string[] = []
  let cell = ''
  let endsWithDelimiter = false
  let position = 0
  while (position < body.length) {
    const character = body[position]
    if (character === '|') {
      cells.push(cell)
      cell = ''
      position += 1
      endsWithDelimiter = position === body.length
    } else if (character === '\\') {
      let run = 1
      while (body[position + run] === '\\') run += 1
      const beforePipe = body[position + run] === '|'
      cell += '\\'.repeat(beforePipe ? Math.floor(run / 2) : run)
      position += run
      if (beforePipe && run % 2 === 1) {
        cell += '|'
        position += 1
      }
    } else {
      cell += character
      position += 1
    }
  }
  cells.push(cell)
  if (outerPipes) {
    if (body.startsWith('|')) cells.shift()
    if (endsWithDelimiter) cells.pop()
  }
  const trimmed = cells.map(value => value.trim())
  // The first cell of a Word row was written with one backslash more than it has, in front of a fence marker.
  if (!outerPipes && trimmed.length > 1 && /^\\+(?:`{3,}|~{3,})/.test(trimmed[0])) trimmed[0] = trimmed[0].slice(1)
  return trimmed
}
