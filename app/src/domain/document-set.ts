import { combineRequirementDocuments, documentReview, parseRequirementDocument, recordNotice, requireValidBlueprint } from './blueprint.js'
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
  const parsed = documents.map((d) => parseRequirementDocument(title, d.text))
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
    { ...base.sources[0], text: combined },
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
      ' documents independently. Check the order, controls and manual review steps before use.' + recordNotice(inventories.length),
  }
  requireValidBlueprint(result)
  return result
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
