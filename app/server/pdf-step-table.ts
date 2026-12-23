import { tableRowText } from '../src/domain/table-text.js'

export type Run = {
  value: string
  width: number
  start: number
  baseline: number
  size: number
  ux: number
  uy: number
}
type Line = { text: string; spans: Run[] }
type Grid = { columns: number[]; next: number; size: number; header: string }
const numbered = /^[1-9]\d{0,5}$/

// Consume a table only if its explicit headings and every cell agree with
// the physical layout. Preserve page boundaries and leave uncertain runs
// to the ordinary text extractor. No new actions are inferred.
export function pdfStepTables<T extends Line>(lines: T[], plain: (part: T[]) => string, prior?: Grid) {
  const blocks: string[] = []
  let start = 0
  let carry: Grid | undefined
  // Preserve all blank lines outside converted tables. A page with
  // unpositioned content cannot safely be reassembled from spans alone.
  const positions: number[] = []
  const visible = lines.filter((line, index) => {
    if (!line.spans.length && !line.text.trim()) return false
    positions.push(index)
    return true
  })
  const compact = (s: string) => s.replace(/\s/g, '')
  if (visible.some((line) => compact(line.text) !== compact(line.spans.map((s) => s.value).join(''))))
    return { text: plain(lines) }
  for (let i = 0; i < visible.length; i++) {
    const spans = visible[i].spans
    let grid: Grid
    let cursor = i
    if (
      spans.length === 4 &&
      /^(#|Step|No\.?) Role Action System$/i.test(spans.map((s) => s.value).join(' '))
    ) {
      const columns = spans.map((s) => s.start)
      const size = spans[0].size
      if (
        !spans.every(
          (s, k) =>
            s.ux === 1 &&
            s.uy === 0 &&
            s.width > 0 &&
            Math.abs(s.baseline - spans[0].baseline) < size * 0.2 &&
            (k === 3 || s.start + s.width < columns[k + 1]),
        )
      )
        continue
      grid = { columns, size, next: 1, header: tableRowText(spans.map((s) => s.value)) }
      cursor++
    } else if (!i && prior) grid = { ...prior }
    else continue
    const rows = [grid.header]
    const tolerance = grid.size * 0.25
    let valid = true
    let floor = cursor === i ? Infinity : spans[0].baseline
    while (cursor < visible.length) {
      const first = visible[cursor].spans[0]
      if (!first || !numbered.test(first.value)) break
      if (
        Number(first.value) !== grid.next ||
        first.baseline >= floor ||
        Math.abs(first.start - grid.columns[0]) > tolerance
      ) {
        valid = false
        break
      }
      const cells: string[][] = [[], [], [], []]
      const last: number[] = []
      floor = first.baseline
      do {
        for (const run of visible[cursor].spans) {
          const col = grid.columns.findIndex((x) => Math.abs(x - run.start) <= tolerance)
          if (
            col < 0 ||
            run.ux !== 1 ||
            run.uy !== 0 ||
            !(run.width > 0) ||
            Math.abs(run.size - grid.size) > grid.size * 0.25 ||
            (col < 3 && run.start + run.width > grid.columns[col + 1] + tolerance) ||
            (last[col] === undefined
              ? Math.abs(run.baseline - first.baseline) > tolerance
              : col === 0 || run.baseline >= last[col] || last[col] - run.baseline > grid.size * 2)
          ) {
            valid = false
            break
          }
          last[col] = run.baseline
          floor = Math.min(floor, run.baseline)
          cells[col].push(run.value)
        }
        cursor++
        const next = visible[cursor]?.spans[0]
        if (!next || next.start < grid.columns[1] - tolerance || next.baseline < floor - grid.size * 2) break
      } while (valid)
      if (!valid || !cells[1].length || !cells[2].length) {
        valid = false
        break
      }
      rows.push(tableRowText(cells.map((c) => c.join(' '))))
      grid.next++
    }
    if (!valid || rows.length === 1) continue
    if (start < positions[i]) blocks.push(plain(lines.slice(start, positions[i])))
    blocks.push(rows.join('\n'))
    start = positions[cursor - 1] + 1
    i = cursor - 1
    if (
      cursor === visible.length ||
      (cursor === visible.length - 1 && /^Page \d+ of \d+$/i.test(visible[cursor].text.trim()))
    )
      carry = grid
  }
  if (start === 0) return { text: plain(lines) }
  if (start < lines.length) blocks.push(plain(lines.slice(start)))
  return { text: blocks.join('\n\n'), carry }
}
