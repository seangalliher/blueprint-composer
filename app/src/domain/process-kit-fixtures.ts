import { parseDocument } from 'yaml'
import type { Blueprint, EvidenceSource, ProcessEdge, ProcessNode } from './contracts'
import { MAX_JSON_BYTES } from './generation-limits'

/** The characters that YAML 1.2 allows in a document (production c-printable), written from the specification. */
const YAML_NOT_PRINTABLE = /[^\t\n\r\u0020-\u007E\u0085\u00A0-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u

/** Reads YAML with a real parser, strictly, and refuses a character that the specification does not allow. */
export function parseStrictYaml(text: string): unknown {
  const offender = YAML_NOT_PRINTABLE.exec(text)
  if (offender) throw new Error(`YAML does not allow U+${offender[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}.`)
  const document = parseDocument(text, { strict: true, uniqueKeys: true })
  const problems = [...document.errors, ...document.warnings]
  if (problems.length > 0) throw new Error(problems.map(problem => problem.message).join(' '))
  return document.toJS()
}

/**
 * A valid blueprint in which a decision leads to two equally deep alternatives, the read `ä` and the rule `z`, that reach the same
 * end. Which alternative the credit model follows used to depend on the locale of the machine, so it shows whether a kit does.
 */
export function tiedAlternativesBlueprint(): Blueprint {
  const source: EvidenceSource = { id: 'source', title: 'Source', text: 'The text of the source.', kind: 'requirement', provenance: 'user' }
  const node = (id: string, kind: ProcessNode['kind'], label: string): ProcessNode => ({ id, kind, label, lane: 'Accounts payable', description: `What happens in ${label}.`, evidenceIds: [source.id] })
  return {
    id: 'tied-alternatives',
    name: 'Tied alternatives',
    domain: 'Finance',
    summary: 'A case takes one of two routes that reach the same end.',
    version: 1,
    reviewStatus: 'draft',
    generator: 'curated',
    sources: [source],
    nodes: [node('start', 'trigger', 'Case arrives'), node('choose', 'decision', 'Choose a route'), node('ä', 'read', 'Read the record'), node('z', 'rule', 'Apply the rule'), node('done', 'end', 'Done')],
    edges: [
      { id: 'edge-1', from: 'start', to: 'choose' },
      { id: 'edge-2', from: 'choose', to: 'ä', label: 'standard' },
      { id: 'edge-3', from: 'choose', to: 'z', label: 'express' },
      { id: 'edge-4', from: 'ä', to: 'done' },
      { id: 'edge-5', from: 'z', to: 'done' },
    ],
    assumptions: ['Either route reaches the same end.'],
    createdAt: '2026-12-18T12:00:00.000Z',
  }
}

export interface ApprovalChainOptions {
  /** How many rounds of read, approval and action follow the start. */
  readonly rounds: number
  /** How many sources there are. Every step cites all of them. */
  readonly sources?: number
  /** The length of each source id. */
  readonly sourceIdLength?: number
}

/**
 * A valid blueprint for tests that need a long process: a start, then rounds of read, approval and action, and one end that a
 * rejection reaches. Nothing is changed before an approval, so the graph passes the same checks as a real blueprint.
 */
export function approvalChainBlueprint({ rounds, sources = 1, sourceIdLength = 8 }: ApprovalChainOptions): Blueprint {
  const sourceList: EvidenceSource[] = Array.from({ length: sources }, (_, index) => ({
    id: `s${index}`.padEnd(sourceIdLength, 'x'),
    title: `Source ${index}`,
    text: `The text of source ${index}.`,
    kind: 'requirement',
    provenance: 'user',
  }))
  const evidenceIds = sourceList.map(source => source.id)
  const node = (id: string, kind: ProcessNode['kind'], label: string): ProcessNode => ({ id, kind, label, lane: 'Accounts payable', description: `What happens in ${label}.`, evidenceIds })
  const nodes: ProcessNode[] = [node('start', 'trigger', 'Invoice arrives')]
  const edges: ProcessEdge[] = []
  const link = (from: string, to: string, label?: string) => edges.push({ id: `edge-${edges.length}`, from, to, ...(label ? { label } : {}) })
  let previous = 'start'
  for (let round = 1; round <= rounds; round += 1) {
    nodes.push(node(`read-${round}`, 'read', `Read record ${round}`), node(`approve-${round}`, 'approval', `Approve payment ${round}`), node(`post-${round}`, 'action', `Post payment ${round}`))
    link(previous, `read-${round}`)
    link(`read-${round}`, `approve-${round}`)
    link(`approve-${round}`, `post-${round}`, 'approved')
    link(`approve-${round}`, 'done', 'rejected')
    previous = `post-${round}`
  }
  nodes.push(node('done', 'end', 'Done'))
  link(previous, 'done')
  return {
    id: 'approval-chain',
    name: 'Approval chain',
    domain: 'Finance',
    summary: 'Each payment is read, approved by a person and then posted.',
    version: 1,
    reviewStatus: 'draft',
    generator: 'curated',
    sources: sourceList,
    nodes,
    edges,
    assumptions: ['Every payment needs an approval.'],
    createdAt: '2026-12-18T12:00:00.000Z',
  }
}

/** The bytes of the compact UTF-8 JSON of a value, which is what the export limit measures. */
export const jsonBytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

/**
 * Edge labels of the shapes that a label reader has been slow on, by the index of the edge and the length of the label. A label can
 * have 4,000 characters, which is the default, and every shape has an index in it, so that the labels of a decision differ.
 */
export const ADVERSARIAL_EDGE_LABELS: readonly { readonly shape: string; readonly labelFor: (index: number, size?: number) => string }[] = [
  { shape: 'text followed by a long run of blanks', labelFor: (index, size = 4000) => `Route ${index}`.padEnd(size - 1, ' ') + 'q' },
  { shape: 'a negator, a long run of blanks and a line break', labelFor: (index, size = 4000) => 'no'.padEnd(size - 8, ' ') + 'x\nz-' + String(index).padStart(4, '0') },
  { shape: 'a negator, a long run of blanks and a carriage return', labelFor: (index, size = 4000) => 'not'.padEnd(size - 10, ' ') + 'x\rz-' + String(index).padStart(4, '0') },
  { shape: 'a negator and a line break after every word', labelFor: (index, size = 4000) => 'no\n'.repeat(Math.floor((size - 8) / 3)) + index },
  { shape: 'a long run of commas before a disjunction', labelFor: (index, size = 4000) => `Route ${index}` + ', '.repeat(Math.floor((size - 20) / 2)) + ' or q' },
  { shape: 'a long run of separators and blanks', labelFor: (index, size = 4000) => `Route ${index}` + ' / '.repeat(Math.floor((size - 20) / 3)) + ' q' },
  { shape: 'refusal words one after another', labelFor: (index, size = 4000) => (`Route ${index} ` + 'rejected missing '.repeat(Math.ceil(size / 17))).slice(0, size) },
]

/**
 * One decision with the most outcomes that a blueprint can have (2,047, with the edge into it making 2,048), each labelled by
 * `labelFor` with a label of `size` characters, that lead to one of two ends.
 */
export function wideDecisionBlueprint(labelFor: (index: number, size?: number) => string, size = 4000): Blueprint {
  const base = approvalChainBlueprint({ rounds: 1 })
  const evidenceIds = base.sources.map(source => source.id)
  const node = (id: string, kind: 'trigger' | 'decision' | 'end', label: string): ProcessNode => ({ id, kind, label, lane: 'Accounts payable', description: `What happens in ${label}.`, evidenceIds })
  return {
    ...base,
    nodes: [node('start', 'trigger', 'Case arrives'), node('choose', 'decision', 'Choose a route'), node('done-a', 'end', 'Done A'), node('done-b', 'end', 'Done B')],
    edges: [
      { id: 'edge-start', from: 'start', to: 'choose' },
      ...Array.from({ length: 2047 }, (_, index) => ({ id: `edge-${index}`, from: 'choose', to: index % 2 === 0 ? 'done-a' : 'done-b', label: labelFor(index, size) })),
    ],
  }
}

/**
 * A trigger, 255 agents that each read a different way into a tail of 255 rules, and an end, with 2,048 edges: every agent step has
 * to cross the whole shared tail to tell whether an action follows it.
 */
export function sharedTailBlueprint(idLength: number): Blueprint {
  const base = approvalChainBlueprint({ rounds: 1 })
  const evidenceIds = base.sources.map(source => source.id)
  const id = (index: number) => `n${String(index).padStart(5, '0')}`.padStart(idLength, 'n')
  const kindOf = (index: number): 'trigger' | 'agent' | 'rule' | 'end' => (index === 0 ? 'trigger' : index <= 255 ? 'agent' : index < 511 ? 'rule' : 'end')
  const nodes: ProcessNode[] = Array.from({ length: 512 }, (_, index) => ({
    id: id(index), kind: kindOf(index), label: `Step ${index}`, lane: 'Accounts payable', description: `What happens in step ${index}.`, evidenceIds,
    ...(kindOf(index) === 'agent' ? { instructions: 'Review the case and compare it with the supplier terms.' } : {}),
  }))
  const edges: ProcessEdge[] = []
  const link = (from: number, to: number) => edges.push({ id: `edge-${edges.length}`, from: id(from), to: id(to) })
  for (let index = 0; index < 511; index += 1) link(index, index + 1)
  for (let index = 1; index <= 254; index += 1) link(index, 256)
  for (let distance = 2; edges.length < 2048; distance += 1) for (let from = 256; from + distance <= 510 && edges.length < 2048; from += 1) link(from, from + distance)
  return { ...base, nodes, edges }
}

/**
 * A start, an approval and then 509 rules that each lead on to the next and, by three more edges, to rules elsewhere in the process,
 * so that nearly all of them lie on cycles, with about 2,040 edges that each have a label of `labelSize` characters.
 */
export function denseCyclicBlueprint(labelSize: number): Blueprint {
  const base = approvalChainBlueprint({ rounds: 1 })
  const evidenceIds = base.sources.map(source => source.id)
  const count = 509
  const node = (id: string, kind: ProcessNode['kind']): ProcessNode => ({ id, kind, label: `Step ${id}`, lane: 'Accounts payable', description: `What happens in ${id}.`, evidenceIds })
  const nodes = [node('start', 'trigger'), node('gate', 'approval'), ...Array.from({ length: count }, (_, index) => node(`w${index}`, 'rule')), node('done', 'end')]
  const edges: ProcessEdge[] = []
  const link = (from: string, to: string, label?: string) => edges.push({ id: `e${edges.length}`, from, to, ...(label ? { label } : {}) })
  const labelled = () => `Route ${edges.length}`.padEnd(labelSize - 1, ' ') + 'q'
  link('start', 'gate')
  link('gate', 'w0', 'approved')
  link('gate', 'done', 'rejected')
  for (let index = 0; index < count && edges.length < 2040; index += 1) {
    link(`w${index}`, index + 1 < count ? `w${index + 1}` : 'done', labelled())
    for (let extra = 0; extra < 3 && edges.length < 2040; extra += 1) link(`w${index}`, `w${(index * 7 + extra * 13 + 1) % count}`, labelled())
  }
  return { ...base, nodes, edges }
}

/**
 * A blueprint whose compact JSON fits the export limit and whose draft skill is still larger than the 1,000,000 bytes that Copilot
 * Cowork takes: the skill writes every `*` of a description as `\*`, so it is twice as long as the text.
 */
export function escapeHeavyBlueprint(): Blueprint {
  const base = approvalChainBlueprint({ rounds: 10 })
  const withDescriptions = (size: number): Blueprint => ({ ...base, nodes: base.nodes.map(node => ({ ...node, description: '*'.repeat(size) })) })
  let size = 15_000
  for (let attempt = 0; attempt < 3; attempt += 1) size += Math.floor((MAX_JSON_BYTES - 2000 - jsonBytes(withDescriptions(size))) / base.nodes.length)
  return withDescriptions(size)
}
