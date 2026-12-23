/**
 * The layout of a sample document, independent of the file format. One list of blocks becomes the Markdown source, the
 * Word file and the PDF, so the three can never describe a different process.
 */
export type Block =
  | { readonly type: 'heading'; readonly level: 1 | 2 | 3; readonly text: string }
  | { readonly type: 'paragraph'; readonly text: string }
  | { readonly type: 'numbered'; readonly items: readonly string[] }
  | { readonly type: 'bullets'; readonly items: readonly string[]; readonly checkbox?: boolean }
  | { readonly type: 'table'; readonly header: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly type: 'code'; readonly lines: readonly string[] }

/** Splits a paragraph into runs, so `**bold**` can be bold in Word and PDF and stay as it is in Markdown. */
export function inlineRuns(text: string): { text: string; bold: boolean }[] {
  const runs: { text: string; bold: boolean }[] = []
  const parts = text.split('**')
  parts.forEach((part, index) => {
    if (part) runs.push({ text: part, bold: index % 2 === 1 })
  })
  return runs
}

export function plainText(text: string): string {
  return text.split('**').join('')
}

export function blocksToMarkdown(blocks: readonly Block[]): string {
  const out: string[] = []
  for (const block of blocks) {
    switch (block.type) {
      case 'heading':
        out.push(`${'#'.repeat(block.level)} ${block.text}`, '')
        break
      case 'paragraph':
        out.push(block.text, '')
        break
      case 'numbered':
        block.items.forEach((item, index) => out.push(`${index + 1}. ${item}`))
        out.push('')
        break
      case 'bullets':
        for (const item of block.items) out.push(block.checkbox ? `- [ ] ${item}` : `- ${item}`)
        out.push('')
        break
      case 'table':
        out.push(`| ${block.header.join(' | ')} |`, `| ${block.header.map(() => '---').join(' | ')} |`)
        for (const row of block.rows) out.push(`| ${row.join(' | ')} |`)
        out.push('')
        break
      case 'code':
        out.push('```json', ...block.lines, '```', '')
        break
    }
  }
  while (out.at(-1) === '') out.pop()
  return `${out.join('\n')}\n`
}
