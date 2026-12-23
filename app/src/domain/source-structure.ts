import { z } from 'zod'
import { pdfObservation, validObservations } from './pdf-review.js'
import { tableRowText } from './table-text.js'

const coordinate = z.number().int().positive().max(99999999)
const nestedCell = z.strictObject({
  column: z.number().int().min(0).max(50000),
  parts: z
    .array(
      z.strictObject({
        path: z.array(z.tuple([coordinate, coordinate, coordinate])).max(16),
        text: z.string().min(1).max(50000),
      }),
    )
    .min(1)
    .max(5000),
})

const rowSchema = z.strictObject({
  id: z.number().int().positive().max(99999999),
  nested: z.array(nestedCell).min(1).max(5000).optional(),
  offset: z.number().int().min(0).max(64),
  layout: z
    .array(z.string().regex(/^\d+(?:[nsc]|x\d+|l\d+(?:l\d+)*)$/))
    .min(1)
    .max(50000)
    .optional(),
  cells: z
    .array(
      z
        .string()
        .max(50000)
        .refine((s) => !/[\r\n\u0085\u2028\u2029]/.test(s) && s === s.trim()),
    )
    .min(2)
    .max(50000),
})
const position = z.string().regex(/^(?:Page \d+|Paragraphs? \d+(?:-\d+)?)$/)
export const structureSchema = z.strictObject({
  format: z.enum(['docx', 'pdf']),
  records: z
    .array(
      z.union([
        z.strictObject({
          position,
          text: z.string().min(1).max(50000),
          observations: z.array(pdfObservation).min(1).max(200).optional(),
        }),
        z.strictObject({ position, table: rowSchema }),
      ]),
    )
    .min(1)
    .max(5000),
})
export type SourceStructure = z.infer<typeof structureSchema>
export type SourceRow = z.infer<typeof rowSchema>

export function tableAnchor(table?: Omit<SourceRow, 'cells'>): string {
  const flags = [...(table?.layout ?? [])]
  for (const cell of table?.nested ?? []) {
    flags.push(
      cell.column +
        cell.parts
          .map((part) => 'p' + part.text.length + part.path.map((path) => 'x' + path.join('x')).join(''))
          .join(''),
    )
  }
  return table
    ? '[Table ' +
        table.id +
        ' offset ' +
        table.offset +
        (flags.length ? ' cells ' + flags.join(',') : '') +
        '] '
    : ''
}

/** Index actual Word row lines only after reproducing the entire staged document. */
export function sourceRows(text: string, structure: SourceStructure) {
  const rows = new Map<number, SourceRow>()
  const blocks: string[] = []
  let line = 0
  for (const record of structure.records) {
    if (record.position.startsWith('Page ') !== (structure.format === 'pdf')) return
    if (
      'text' in record &&
      record.observations &&
      (structure.format !== 'pdf' || !validObservations(record.text, record.observations))
    )
      return
    const table = 'table' in record ? record.table : undefined
    if (table) {
      if (
        structure.format !== 'docx' ||
        table.offset >= table.cells.length ||
        table.cells.slice(0, table.offset).some(Boolean)
      )
        return
      const flags = new Set(table.layout)
      let previous = -1
      for (const cell of table.nested ?? []) {
        if (
          cell.column <= previous ||
          !flags.has(cell.column + 'n') ||
          !cell.parts.some((part) => part.path.length) ||
          cell.parts.map((part) => part.text).join(' / ') !== table.cells[table.offset + cell.column]
        )
          return
        previous = cell.column
      }
      rows.set(line + 1, table)
    }
    const body = 'text' in record ? record.text : tableRowText(record.table.cells).trim()
    const block = tableAnchor(table) + '[' + record.position + ']\n' + body
    blocks.push(block)
    line += block.split('\n').length + 1
  }
  return blocks.join('\n\n') === text.replace(/\r\n/g, '\n') ? rows : undefined
}

export function matchesStructure(source: { text: string; structure?: SourceStructure }) {
  return !source.structure || !!sourceRows(source.text, source.structure)
}
