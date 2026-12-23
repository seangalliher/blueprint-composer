import { fencedPayload, plainText, type Block } from './blocks.js'

const PAGE_WIDTH = 612
const PAGE_HEIGHT = 792
const MARGIN = 56
const TOP = PAGE_HEIGHT - 64
const BOTTOM = 70

type Font = 'F1' | 'F2' | 'F3'

interface Placed {
  readonly text: string
  readonly font: Font
  readonly size: number
  readonly x: number
  readonly y: number
}

/** Helvetica averages about half an em per character; wrapping on that keeps every line inside the margins. */
const charsFor = (width: number, size: number) => Math.max(8, Math.floor(width / (size * 0.52)))

function wrap(text: string, maxChars: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > maxChars) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

const escapePdf = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')

function assertPrintable(text: string): void {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 32 || code > 126) throw new Error(`The sample PDF writer draws printable ASCII only; found U+${code.toString(16).toUpperCase().padStart(4, '0')} in "${text.slice(0, 40)}".`)
  }
}

/** Lays the blocks out on pages: wrapped lines with a hanging indent for lists, and columns for tables. */
function layout(blocks: readonly Block[]): Placed[][] {
  const pages: Placed[][] = [[]]
  let y = TOP
  const usable = PAGE_WIDTH - 2 * MARGIN
  const place = (text: string, font: Font, size: number, x: number, lineHeight: number) => {
    if (y - lineHeight < BOTTOM) {
      pages.push([])
      y = TOP
    }
    assertPrintable(text)
    pages.at(-1)!.push({ text, font, size, x, y })
    y -= lineHeight
  }
  const gap = (points: number) => { y -= points }
  // A paragraph or list item that fits on one page is never split, so a page footer cannot land inside a sentence.
  const keepTogether = (height: number) => {
    if (y - height < BOTTOM && height < TOP - BOTTOM) {
      pages.push([])
      y = TOP
    }
  }

  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const size = block.level === 1 ? 16 : block.level === 2 ? 13 : 11.5
        const lines = wrap(plainText(block.text), charsFor(usable, size * 1.1))
        keepTogether(lines.length * size * 1.4 + 60)
        gap(block.level === 1 ? 4 : 10)
        for (const line of lines) place(line, 'F2', size, MARGIN, size * 1.4)
        gap(3)
        break
      }
      case 'paragraph': {
        const lines = wrap(plainText(block.text), charsFor(usable, 10.5))
        keepTogether(lines.length * 14)
        for (const line of lines) place(line, 'F1', 10.5, MARGIN, 14)
        gap(7)
        break
      }
      case 'numbered':
      case 'bullets': {
        block.items.forEach((item, index) => {
          const marker = block.type === 'numbered' ? `${index + 1}.` : block.checkbox ? '- [ ]' : '-'
          const lines = wrap(plainText(item), charsFor(usable - 26, 10.5))
          keepTogether(lines.length * 14)
          lines.forEach((line, lineIndex) => place(lineIndex === 0 ? `${marker} ${line}` : line, 'F1', 10.5, lineIndex === 0 ? MARGIN : MARGIN + 26, 14))
          gap(2)
        })
        gap(5)
        break
      }
      case 'table': {
        const columns = block.header.length
        const weights = block.header.map((_, index) => (index === 0 && block.header[0].length <= 3 ? 0.07 : 1))
        const total = weights.reduce((sum, weight) => sum + weight, 0)
        const widths = weights.map(weight => (usable * weight) / total)
        const starts = widths.map((_, index) => MARGIN + widths.slice(0, index).reduce((sum, width) => sum + width, 0))
        const drawRow = (cells: readonly string[], font: Font) => {
          const wrapped = cells.map((cell, index) => wrap(plainText(cell), charsFor(widths[index] - 8, 9.5)))
          const height = Math.max(...wrapped.map(lines => lines.length))
          if (y - height * 13 < BOTTOM) {
            pages.push([])
            y = TOP
          }
          const top = y
          wrapped.forEach((lines, column) => lines.forEach((line, lineIndex) => {
            assertPrintable(line)
            pages.at(-1)!.push({ text: line, font, size: 9.5, x: starts[column], y: top - lineIndex * 13 })
          }))
          y = top - height * 13 - 4
        }
        drawRow(block.header.slice(0, columns), 'F2')
        for (const row of block.rows) drawRow(row, 'F1')
        gap(6)
        break
      }
      case 'code':
        keepTogether((block.lines.length + 2) * 12)
        for (const line of fencedPayload(block.lines)) place(line, 'F3', 9, MARGIN + 8, 12)
        gap(7)
        break
    }
  }
  return pages
}

export function buildPdf(blocks: readonly Block[]): Buffer {
  const pages = layout(blocks)
  // Object numbers: 1 catalog, 2 pages, 3 to 5 fonts, then a content stream (6 + 2n) and its page (7 + 2n) for each page n.
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${7 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
  ]
  pages.forEach((placed, index) => {
    const footer = `Page ${index + 1} of ${pages.length}`
    const stream = [...placed, { text: footer, font: 'F1' as const, size: 8, x: PAGE_WIDTH / 2 - 24, y: 36 }]
      .map(item => `BT /${item.font} ${item.size} Tf ${item.x.toFixed(2)} ${item.y.toFixed(2)} Td (${escapePdf(item.text)}) Tj ET`)
      .join('\n')
    objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${6 + index * 2} 0 R >>`)
  })
  return assemble(objects)
}

function assemble(objects: readonly string[]): Buffer {
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out, 'latin1'))
    out += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
