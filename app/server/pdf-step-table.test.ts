import { describe, expect, it } from 'vitest'
import { pdfStepTables, type Run } from './pdf-step-table.js'
const row = (y: number, ...cells: string[]) => {
  const spans: Run[] = cells.map((value, i) => ({
    start: i * 100,
    size: 10,
    baseline: y,
    width: 40,
    ux: 1,
    uy: 0,
    value,
  }))
  return { spans, text: cells.join(' ') }
}
const plain = (rows: ReturnType<typeof row>[]) => rows.map((l) => l.text).join('\n')
const header = () => row(720, '#', 'Role', 'Action', 'System')
const step = () => row(700, '1', 'Clerk', 'Verify A|B')
describe('PDF step columns', () => {
  it('preserves paragraph boundaries, escapes cell content and carries only sequential rows onto a new page', () => {
    const page = pdfStepTables(
      [row(770, 'Intro'), row(760), row(750, 'More'), header(), step(), row(20, 'Page 1 of 2')],
      plain,
    )
    expect(page.text).toContain('Intro\n\nMore')
    expect(page.text).toContain('Verify A\\|B')
    expect(page.text).toContain('Page 1 of 2')
    expect(page.carry?.next).toBe(2)
    const more = row(740, '2', 'Buyer', 'Review', 'Finance')
    const next = pdfStepTables([more, row(700, 'Controls')], plain, page.carry)
    expect(next.text).toContain('2 | Buyer | Review | Finance')
    expect(next.carry).toBeUndefined()
    const unrelated = [row(740, '3', 'Clerk', 'Review', 'Finance')]
    expect(pdfStepTables(unrelated, plain, page.carry).text).toBe(plain(unrelated))
  })
  it.each(['rotated', 'misaligned', 'overlap', 'empty role', 'unpositioned', 'wrong order'])(
    'keeps original text for %s data',
    (kind) => {
      const data = step()
      if (kind === 'rotated') data.spans[0].uy = 1
      if (kind === 'misaligned') data.spans[2].start += 16
      if (kind === 'overlap') data.spans[1].width = 110
      if (kind === 'empty role') {
        data.spans.splice(1, 1)
        data.text = '1 Verify A|B'
      }
      if (kind === 'unpositioned') data.text += ' retained text'
      if (kind === 'wrong order') data.spans[2].baseline += 30
      const rows = [header(), data]
      expect(pdfStepTables(rows, plain)).toEqual({ text: plain(rows) })
    },
  )
})
