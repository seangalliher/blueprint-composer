import { z } from 'zod'
import type { SourceStructure } from './source-structure'

export const pdfItem = /^\s*(?:\d+[.)]|[-•])\s+\S/u
const ratio = z.number().min(-1000).max(1000)
export const pdfObservation = z.strictObject({
  line: z.number().int().min(1).max(50000),
  gap: ratio.nonnegative(),
  indent: ratio,
  size: ratio.positive(),
  sameFont: z.boolean(),
  reason: z.enum(['direction', 'gap', 'column', 'size', 'font', 'outdent', 'heading', 'continuous']),
})
export type PdfObservation = z.infer<typeof pdfObservation>

export function validObservations(body: string, observations: PdfObservation[]) {
  const lines = body.split('\n')
  let previous = 0
  for (const item of observations) {
    const next = item.line + Number(item.reason !== 'continuous')
    if (
      item.line <= previous ||
      next >= lines.length ||
      !pdfItem.test(lines[item.line - 1]) ||
      (next !== item.line && lines[item.line] !== '') ||
      !lines[next].trim() ||
      pdfItem.test(lines[next])
    )
      return false
    previous = item.line
  }
  return true
}

export function pdfReviewIndex(structure?: SourceStructure) {
  const notes = new Map<number, PdfObservation & { nextLine: string }>()
  if (structure?.format !== 'pdf') return notes
  let anchor = 1
  for (const record of structure.records) {
    if (!('text' in record)) break
    const lines = record.text.split('\n')
    for (const item of record.observations ?? []) {
      const next = lines[item.line + Number(item.reason !== 'continuous')]
      if (next) notes.set(anchor + item.line, { ...item, nextLine: next.trim() })
    }
    anchor += lines.length + 2
  }
  return notes
}

export function describeObservation(item: PdfObservation) {
  const reasons = {
    direction: 'The text direction changed.',
    gap: 'The vertical gap was wider than expected.',
    column: 'The next line moved to another column.',
    size: 'The type size changed.',
    font: 'The typeface changed.',
    outdent: 'The next line starts to the left of the list.',
    heading: 'A numbered heading uses a different typeface.',
    continuous:
      Math.abs(item.indent) < 0.2 && item.sameFont && item.size === 1
        ? 'The lines look alike. Check whether the second line is a heading.'
        : 'The next line may continue the instruction. Check for a condition before shortening it.',
  }
  const indent =
    Math.abs(item.indent) < 0.2
      ? 'Aligned'
      : Math.abs(item.indent) + ' text heights ' + (item.indent > 0 ? 'right' : 'left')
  return {
    reason: reasons[item.reason],
    measurements:
      indent +
      ' · Line spacing ' +
      item.gap +
      '× · ' +
      (item.sameFont ? 'Same' : 'Different') +
      ' main font · Size ' +
      Math.round(item.size * 100) +
      '%',
  }
}
