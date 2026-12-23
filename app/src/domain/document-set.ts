import { commentNotice, combineRequirementDocuments, documentReview, lineStarts, parseRequirementDocument, recordNotice, requireValidBlueprint } from './blueprint.js'
import { pdfReviewIndex } from './pdf-review.js'
import { sourceRows } from './source-structure.js'
import type { Blueprint, EvidenceSource, ProcessNode } from './contracts'
import { MAX_DOCUMENTS, MAX_DOCUMENT_CHARACTERS } from './generation-limits.js'
export const documentIndex = 'local-document-index'
export function parseDocumentSet(title: string, documents: readonly EvidenceSource[]) {
  if (
    !documents.length ||
    documents.length > MAX_DOCUMENTS ||
    documents.reduce((n, d) => n + d.text.length, 0) > MAX_DOCUMENT_CHARACTERS
  )
    throw Error('Check the number and length of the source documents.')
  const ids = documents.map((d) => d.id)
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) =>
      /^(?:local-document-index$|requirement-document$|local-parser-policy$|doc-\d+-line-)/.test(id),
    )
  )
    throw Error('Give each source a distinct document identifier.')
  const parsed = documents.map((d) => parseRequirementDocument(title, d.text, d.structure))
  const base = parsed[0]
  const combined = combineRequirementDocuments(documents)
  const index: EvidenceSource = {
    id: documentIndex,
    title: 'Document order for local extraction',
    kind: 'policy',
    provenance: 'synthetic',
    text: JSON.stringify(ids),
  }
  const sources: EvidenceSource[] = [
    { id: 'requirement-document', title: base.sources[0].title, text: combined, kind: 'requirement', provenance: 'user' },
    base.sources[1],
    index,
    ...documents,
  ]
  const tasks: ProcessNode[] = []
  const inventories: string[] = []
  for (const [i, b] of parsed.entries()) {
    const doc = documents[i]
    const byId = new Map(b.sources.map(s => [s.id, s]))
    const cite = (key: string) => {
      const line = byId.get(key)!
      const id = 'doc-' + (i + 1) + '-line-' + line.id.slice('requirement-line-'.length)
      const ref = line.title.split(' from ')[0]
      // Consecutive actions in one Word cell share the same evidence row.
      if (sources.at(-1)?.id !== id) sources.push({
        ...line,
        id,
        title: (ref + ' from document ' + (i + 1) + ' · ' + doc.title).slice(0, 500),
      })
      return id
    }
    for (const n of b.nodes) {
      if (n.id === 'unstructured-review') {
        tasks.push({
          ...n,
          id: 'review-source-' + (i + 1),
          label: 'Review unstructured document ' + (i + 1),
          evidenceIds: [doc.id, 'local-parser-policy'],
        })
      } else if (n.id.startsWith('step-')) {
        tasks.push({ ...n, id: 'step-' + (tasks.length + 1), evidenceIds: [cite(n.evidenceIds[0]), 'local-parser-policy'] })
      } else if (n.id === 'document-approval') {
        for (const key of n.evidenceIds) if (key !== 'local-parser-policy') inventories.push(cite(key))
      }
    }
  }
  if (tasks.length > 200)
    throw Error('The combined draft exceeds 200 steps. Split the procedure before saving.')
  const sequence = [base.nodes[0], ...tasks, documentReview(inventories)]
  const edges = sequence.slice(1).map((n, i) => ({ id: 'edge-' + (i + 1), from: sequence[i].id, to: n.id }))
  const result: Blueprint = {
    ...base,
    sources,
    nodes: [...sequence, ...base.nodes.slice(-2)],
    edges: [...edges, ...base.edges.slice(-2)],
    summary:
      'Parsed ' +
      documents.length +
      ' documents independently. Check the order, controls and manual review steps before use.' + recordNotice(inventories.length)
        + (parsed.some(b => b.summary.endsWith(commentNotice)) ? ' ' + commentNotice : ''),
  }
  requireValidBlueprint(result)
  return result
}
/** Resolve an excerpt only against its indexed file and exact original lines.
 * Never search another document for a similar passage. */
export function passageContext(sources: readonly EvidenceSource[], excerpt: EvidenceSource) {
  const guided = /^requirement-line-([1-9]\d{0,4})$/.exec(excerpt.id)
  if (guided) {
    const file = sources.find(s => s.id === 'requirement-document')
    if (!file?.structure) return
    return contextFor(file,excerpt,Number(guided[1])-1)
  }
  const key = /^doc-([1-5])-line-([1-9]\d{0,4})$/.exec(excerpt.id)
  const order = sources.find(s => s.id === documentIndex)
  if (!key || !order) return
  let ids: unknown
  try { ids = JSON.parse(order.text) } catch { return }
  if (!Array.isArray(ids) || ids.length > MAX_DOCUMENTS || new Set(ids).size !== ids.length) return
  const file = sources.find(s => s.id === ids[Number(key[1]) - 1])
  if (file) return contextFor(file, excerpt, Number(key[2]) - 1)
}

function contextFor(file: EvidenceSource, excerpt: EvidenceSource, start:number) {
  if (file.text.length > MAX_DOCUMENT_CHARACTERS) return
  const lines = file.text.split(/\r\n?|\n/)
  const end = start + excerpt.text.split(/\r\n?|\n/).length
  if (end > lines.length) return
  const offsets = lineStarts(file.text, lines)
  if (file.text.slice(offsets[start], offsets[end - 1] + lines[end - 1].length) !== excerpt.text) return
  const anchor = /^(?:\[(Table \d+) offset \d+(?: cells [\dnscxlp,]+)?\] )?\[((?:Page|Paragraphs?) \d+(?:-\d+)?)\]$/
  const marker = lines.slice(0, start).reverse().find(line => anchor.test(line))
  const location = marker?.match(anchor)?.slice(1).filter(Boolean).join(' · ')
  const nearby = (from: number, to: number) => lines.slice(from, to).flatMap((text, i) =>
    text.trim() && !anchor.test(text) ? [{ line: from + i + 1, text }] : [])
  return {
    observation: pdfReviewIndex(file.structure).get(start+1),
    nested: file.structure ? sourceRows(file.text,file.structure)?.get(start)?.nested : undefined,
    title: file.title, start: start + 1, end, location,
    before: nearby(Math.max(0, start - 3), start),
    after: nearby(end, end + 3),
  }
}

export function replaySet(title: string, sources: EvidenceSource[]) {
  const index = sources.find((s) => s.id === documentIndex)
  if (!index) throw Error('Missing local document order')
  const ids: unknown = JSON.parse(index.text)
  if (!Array.isArray(ids) || ids.length > MAX_DOCUMENTS) throw Error('Invalid source order')
  return parseDocumentSet(
    title,
    ids.map((id) => {
      const source = sources.find((s) => s.id === id)
      if (!source) throw Error('Missing original source')
      return source
    }),
  )
}
