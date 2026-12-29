import { workflowStart } from './workflow-start.js'
import { z } from 'zod'
import { bpcMetadataSchema } from './bpc-taxonomy'
import type { Blueprint, EvidenceSource, ProcessEdge, ProcessNode } from './contracts'
import { copyWithinJsonBudget, MAX_JSON_BYTES, UNSAFE_NARRATIVE_PATTERN } from './generation-limits'
import { pdfReviewIndex, type PdfObservation } from './pdf-review.js'
import { structureSchema, matchesStructure, sourceRows, type SourceRow, type SourceStructure } from './source-structure.js'
import { splitTableRow, wordListParts } from './table-text'

const nonblank = z.string().min(1).regex(/\S/, 'Must contain non-whitespace text')
const identifier = nonblank.max(200)
const sourceSchema = z.strictObject({
  id: identifier,
  title: nonblank.max(500),
  text: nonblank.max(200000),
  kind: z.enum(['documentation', 'policy', 'requirement']),
  provenance: z.enum(['public', 'synthetic', 'user']),
  url: z.url({ protocol: /^https$/ }).optional(),
})
const agentComplexitySchema = z.enum(['auto', 'low', 'medium', 'high'])
export const agentModelSelectionSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('recommended'), complexity: agentComplexitySchema }),
  z.strictObject({ mode: z.literal('selected'), complexity: agentComplexitySchema, modelId: z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/) }),
])
const nodeSchema = z.strictObject({
  id: identifier,
  label: nonblank.max(4000),
  kind: z.enum(['trigger', 'read', 'agent', 'rule', 'decision', 'approval', 'action', 'end']),
  lane: nonblank.max(200),
  description: nonblank.max(20000),
  evidenceIds: z.array(identifier).min(1).max(512),
  instructions: nonblank.max(20000).optional(),
  agentModel: agentModelSelectionSchema.optional(),
  startPlan: workflowStart.optional(),
})
const edgeSchema = z.strictObject({ id: identifier, from: identifier, to: identifier, label: nonblank.max(4000).optional() })
const blueprintSchema = z.strictObject({
  id: identifier,
  name: nonblank.max(300),
  domain: nonblank.max(200),
  summary: nonblank.max(20000),
  version: z.number().int().positive(),
  reviewStatus: z.enum(['draft', 'reviewed']),
  generator: z.enum(['curated', 'local-parser', 'copilot-studio', 'copilot-host']),
  sources: z.array(sourceSchema.extend({structure: structureSchema.optional()}).refine(matchesStructure)).min(1).max(512),
  nodes: z.array(nodeSchema).min(2).max(512),
  edges: z.array(edgeSchema).min(1).max(2048),
  assumptions: z.array(nonblank.max(20000)).min(1).max(100),
  createdAt: z.iso.datetime({ offset: true }),
  bpc: bpcMetadataSchema.optional(),
})

export const blueprintJsonSchema = {
  ...z.toJSONSchema(blueprintSchema.extend({
    sources: z.array(sourceSchema).min(1).max(512),
    reviewStatus: z.literal('draft'), generator: z.literal('copilot-studio'),
    nodes: z.array(nodeSchema.omit({ agentModel: true, startPlan: true })).min(2).max(512),
  }), { target: 'draft-7' }),
  title: 'Draft Process Blueprint',
  description: 'Native custom structured output proposal. Graph and evidence validation are still required. Schema compliance never proves facts, human approval, tool access, deployment, or execution.',
}

function walk(startIds: string[], adjacency: Map<string, string[]>, stops = new Set<string>()): Set<string> {
  const visited = new Set<string>()
  const pending = [...startIds]
  while (pending.length > 0) {
    const current = pending.pop()!
    if (visited.has(current)) continue
    visited.add(current)
    if (!stops.has(current)) pending.push(...(adjacency.get(current) ?? []))
  }
  return visited
}

export function validateBlueprint(input: unknown): { valid: boolean; errors: string[] } {
  const parsed = blueprintSchema.safeParse(input)
  if (!parsed.success) return { valid: false, errors: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'blueprint'}: ${issue.message}`) }
  const blueprint = parsed.data
  const errors: string[] = []
  for (const [label, values] of [['source', blueprint.sources], ['node', blueprint.nodes], ['edge', blueprint.edges]] as const) {
    const ids = new Set<string>()
    for (const value of values) {
      if (ids.has(value.id)) errors.push(`Duplicate ${label} ID: ${value.id}`)
      ids.add(value.id)
    }
  }
  const nodes = new Map(blueprint.nodes.map((node) => [node.id, node]))
  const sourceIds = new Set(blueprint.sources.map((source) => source.id))
  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, string[]>()
  for (const edge of blueprint.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) errors.push(`Edge ${edge.id} has a dangling endpoint: ${edge.from} -> ${edge.to}`)
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to])
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge.from])
  }
  for (const source of blueprint.sources) {
    if (source.kind === 'documentation' && source.provenance === 'public' && !source.url) errors.push(`Public documentation source ${source.id} needs an HTTPS URL.`)
    if (source.url) {
      const url = new URL(source.url)
      if (url.username || url.password) errors.push(`Source ${source.id} URL must not contain credentials.`)
    }
  }
  for (const node of blueprint.nodes) {
    for (const sourceId of node.evidenceIds) {
      if (!sourceIds.has(sourceId)) errors.push(`Node ${node.id} references missing evidence: ${sourceId}`)
    }
    if (new Set(node.evidenceIds).size !== node.evidenceIds.length) errors.push(`Node ${node.id} repeats an evidence reference.`)
    if (node.kind === 'agent' && !node.instructions) errors.push(`Agent ${node.id} needs explicit instructions.`)
    if (node.kind !== 'trigger' && node.startPlan) errors.push('Only a trigger can define a workflow start.')
    if (node.kind !== 'agent' && node.agentModel) errors.push(`Only agent steps can select a model: ${node.id}.`)
    const branches = blueprint.edges.filter((edge) => edge.from === node.id)
    if (node.kind === 'end' && branches.length > 0) errors.push(`End node ${node.id} must not have outgoing edges.`)
    if (node.kind === 'trigger' && incoming.has(node.id)) errors.push(`Trigger ${node.id} must not have incoming edges.`)
    if (node.kind !== 'end' && branches.length === 0) errors.push(`Node ${node.id} has no continuation or end path.`)
    if (node.kind === 'decision' || node.kind === 'approval') {
      const labels = branches.map((edge) => edge.label?.trim().toLowerCase())
      if (branches.length < 2 || labels.some((label) => !label) || new Set(labels).size !== labels.length || new Set(branches.map((edge) => edge.to)).size < 2) {
        errors.push(`${node.kind === 'approval' ? 'Approval' : 'Decision'} ${node.id} needs distinct, labeled outcome branches with different destinations.`)
      }
    }
  }
  const starts = blueprint.nodes.filter((node) => node.kind === 'trigger').map((node) => node.id)
  const ends = blueprint.nodes.filter((node) => node.kind === 'end').map((node) => node.id)
  if (starts.length !== 1) errors.push('Blueprint needs exactly one start trigger.')
  if (ends.length === 0) errors.push('Blueprint needs at least one end node.')
  const reachable = walk(starts, outgoing)
  const terminating = walk(ends, incoming)
  const approvals = new Set(blueprint.nodes.filter((node) => node.kind === 'approval').map((node) => node.id))
  const withoutApproval = walk(starts, outgoing, approvals)
  for (const node of blueprint.nodes) {
    if (!reachable.has(node.id)) errors.push(`Node ${node.id} is unreachable from the start trigger.`)
    if (!terminating.has(node.id)) errors.push(`Node ${node.id} cannot reach an end node.`)
    if (node.kind === 'action' && withoutApproval.has(node.id)) errors.push(`Action ${node.id} has a path bypassing explicit human approval.`)
  }
  return { valid: errors.length === 0, errors }
}

const MAX_REPORTED_ERRORS = 20

export function requireValidBlueprint(blueprint: Blueprint): void {
  const validation = validateBlueprint(blueprint)
  if (validation.valid) return
  // Each error can hold several identifiers, and a blueprint can have thousands of them, so the message holds the first few.
  const more = validation.errors.length - MAX_REPORTED_ERRORS
  throw new Error(`Invalid blueprint: ${validation.errors.slice(0, MAX_REPORTED_ERRORS).join('; ')}${more > 0 ? `; and ${more.toLocaleString('en-US')} more` : ''}`)
}

/**
 * What a skill or a kit is drafted from: a copy of a valid blueprint whose compact JSON fits the export limit, which is the size
 * that the Composer accepts in one request. The limit is a budget for the files that are built, not a statement that a blueprint is
 * or is not saved: a pack can import a larger one. It is checked first, by a walk that stops as soon as the blueprint is over the
 * limit, and everything is then read from the copy, so a caller that changes its blueprint while the files are built cannot make
 * them disagree.
 */
export function snapshotForExport(blueprint: Blueprint, what: 'process kit' | 'business skill'): Blueprint {
  const copy = copyWithinJsonBudget(blueprint, MAX_JSON_BYTES)
  if (!copy) {
    throw new Error(`Cannot build this ${what}: the blueprint is larger than the ${MAX_JSON_BYTES / 1024} KiB (${MAX_JSON_BYTES.toLocaleString('en-US')} bytes of UTF-8 JSON) that a ${what} is built from. Split the process into smaller blueprints.`)
  }
  requireValidBlueprint(copy)
  return copy
}

function mermaidText(value: string): string {
  // oxlint-disable-next-line no-control-regex -- control characters are replaced before the text enters a diagram
  return Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' '))
    .map((character) => /^[A-Za-z0-9 _.,:?!/-]$/.test(character) ? character : `#${character.codePointAt(0)};`).join('')
}

export function toMermaid(blueprint: Blueprint): string {
  requireValidBlueprint(blueprint)
  const nodeIds = new Map(blueprint.nodes.map((node, index) => [node.id, `node${index}`]))
  const lanes = [...new Set(blueprint.nodes.map((node) => node.lane))]
  const lines = ['flowchart TD']
  lanes.forEach((lane, laneIndex) => {
    lines.push(`  subgraph lane${laneIndex}["${mermaidText(lane)}"]`)
    for (const node of blueprint.nodes.filter((entry) => entry.lane === lane)) {
      const [open, close] = node.kind === 'decision' ? ['{', '}'] : node.kind === 'trigger' || node.kind === 'end' ? ['([', '])'] : node.kind === 'approval' ? ['[[', ']]'] : ['[', ']']
      lines.push(`    ${nodeIds.get(node.id)}${open}"${mermaidText(node.label)}"${close}`)
    }
    lines.push('  end')
  })
  for (const edge of blueprint.edges) {
    const label = edge.label ? `|"${mermaidText(edge.label)}"|` : ''
    lines.push(`  ${nodeIds.get(edge.from)} -->${label} ${nodeIds.get(edge.to)}`)
  }
  return lines.join('\n')
}

function documentId(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619)
  return `requirement-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

export const STEP_LINE = /^\s*(?:\d+[.)]|[-*+\u2022]|step\s+\d+[:.)-])\s+(?:\[[ xX]\]\s+)?(\S.*)$/i
// Offer explicit cut points for the reviewer. Keep the entire evidence quote
// intact, including its list marker, even when only a prefix is used as an action.
export function wrappedActions(quote: string): string[] {
  if (quote.length > 1200 || !quote.includes('\n') || quote.includes('|')) return []
  const lines = quote.split(/\r?\n/)
  const first = lines[0].match(STEP_LINE)?.[1]?.trim()
  if (!first || lines.slice(1).some(line => !line.trim() || STEP_LINE.test(line))) return []
  const actions = [first]
  for (const line of lines.slice(1)) {
    const action = actions[actions.length - 1] + ' ' + line.trim()
    if (action.length > 150) return []
    actions.push(action)
  }
  return actions.some(action => UNSAFE_NARRATIVE_PATTERN.test(action)) ? [] : actions
}

// A sentence ends with a full stop, a question or exclamation mark, an ellipsis or their CJK forms, followed by closing quotes or
// brackets, plain or typographic. A colon or a semicolon ends a clause.
const SENTENCE_END = /[.!?\u2026\u3002\uff01\uff1f:;][\s"'\u2019\u201d\u00bb\u203a)\]}\u300d\u300f\uff09\u3011]*$/
const SENTENCE_FINAL = /[.!?\u2026\u3002\uff01\uff1f][\s"'\u2019\u201d\u00bb\u203a)\]}\u300d\u300f\uff09\u3011]*$/
const LOWERCASE_START = /^\p{Ll}/u
// A line that opens with a short label and a colon ("Note:", "note:") or with a section number ("2.3 Scope", "2.3: Scope") starts a new block.
const LABEL_OR_SECTION = /^\s*(?:\p{L}[\p{L} ]{0,19}:(?:\s|$)|\d+(?:\.\d+)+[.:)]?\s)/u
// A line that starts one of these cannot continue the paragraph above it: a heading, a table row, a quote, a code fence, an HTML
// block or an anchor of extracted text. A rule line is checked by isRuleLine, and a line with a pipe is a row of a table.
const BLOCK_START = /^\s*(?:#{1,6}\s|[|>]|`{3,}|~{3,}|<|\[table \d+ offset \d+(?: cells [\dnscxlp,]+)?\]|\[(?:page|paragraphs?)\s+\d+(?:-\d+)?\])/i
// A hard wrap leaves a long line. A short line is a complete item even without a full stop.
const WRAPPED_LINE_LENGTH = 45
// A line wrapped at a column fills it, so a line that stops well short of the width at which the document wraps ends its paragraph.
const WRAP_FILL = 0.75

/**
 * The width at which a document wraps its lines: nine tenths of its text lines are no longer than this. A line counts only when it
 * is a plain line of a paragraph or an item that holds more than one word. A heading, a table row (a line with a pipe), a quote, a
 * code fence and the code in it, indented code, a comment or a block of HTML, an anchor, a rule and a line that is one unbroken
 * token such as a long address do not wrap, and neither does the title that the Sources drawer puts above a document, so none of
 * them counts and the width does not depend on how long they are.
 */
function wrapWidth(lines: readonly string[], marks: LineMarks): number {
  const lengths = lines
    .filter((line, index) => (
      !marks.fenced[index] && !marks.raw[index] && !BLOCK_START.test(line) && !INDENTED_CODE.test(line) && !isRuleLine(line)
      && !/^ {0,3}\[[^\]\r\n]+\]:[ \t]+\S/.test(line)
      && !line.includes('|') && /\s/.test(line.trim())
    ))
    .map(line => line.trim().length)
    .filter(length => length > 0)
    .sort((first, second) => first - second)
  return lengths.length > 0 ? lengths[Math.floor(lengths.length * 0.9)] : 0
}

/** Where each of the lines, split at CRLF, CR or LF, starts in the text. */
export function lineStarts(text: string, lines: readonly string[]): number[] {
  const starts: number[] = []
  let position = 0
  for (const line of lines) {
    starts.push(position)
    position += line.length + (text.startsWith('\r\n', position + line.length) ? 2 : 1)
  }
  return starts
}

/** A line of capitals, such as "ROLES AND RESPONSIBILITIES", is a heading, and not the end of a sentence above it. */
function isAllCapsHeading(text: string): boolean {
  return text === text.toUpperCase() && text !== text.toLowerCase() && (text.includes(' ') || text.length >= 6)
}

/**
 * A line of three or more hyphens, asterisks or underscores, with spaces or tabs allowed between them, is a thematic break,
 * and a line of equals signs underlines a heading. Neither is text, and neither is a bullet such as "- - -".
 */
function isRuleLine(line: string): boolean {
  const text = line.trim()
  if (/^=+$/.test(text)) return true
  const mark = text[0]
  if (mark !== '-' && mark !== '*' && mark !== '_') return false
  let marks = 0
  for (const character of text) {
    if (character === mark) marks += 1
    else if (character !== ' ' && character !== '\t') return false
  }
  return marks >= 3
}

/** After a run of backticks, a code fence's line holds no other backtick, which would make the run inline code. */
function opensFence(marker: string, rest: string): boolean {
  return marker[0] === '~' || !rest.includes('`')
}

// An HTML block in CommonMark's sixth condition starts with one of these tags, opening or closing, and holds raw HTML up to the next blank line.
const HTML_BLOCK_START = /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|pre|script|search|section|style|summary|table|tbody|td|textarea|tfoot|th|thead|title|tr|track|ul)(?:[\s>]|\/>|$)/i
const HTML_COMMENT_START = /^ {0,3}<!--/
// Four spaces, or a tab, indent a line into a block of code.
const INDENTED_CODE = /^(?: {4}| {0,3}\t)/

interface RawBlocks {
  readonly comment: boolean
  readonly html: boolean
}

const NO_RAW_BLOCKS: RawBlocks = { comment: false, html: false }

/** Whether a comment that is opened in the line at or after `from` is still open at its end. */
function commentOpenAfter(line: string, from: number): boolean {
  for (let position = from; ;) {
    const open = line.indexOf('<!--', position)
    if (open === -1) return false
    // An explicitly quoted literal in Markdown prose cannot start a retired procedure.
    const left = line[open - 1]
    const right = line[open + 4]
    if (open > from && ((["'",'"','`'].includes(left) && right === left) ||
        (left === '“' && right === '”') || (left === '‘' && right === '’'))) {
      position = open + 5
      continue
    }
    const close = line.indexOf('-->', open + 4)
    if (close === -1) return true
    position = close + 3
  }
}

/**
 * A comment or a block of HTML holds raw text, so a table in it is not a table. A comment runs from wherever it opens to the line
 * that closes it, over blank lines too, and a block of HTML to the next blank line, as in CommonMark. The two are tracked apart: a
 * comment can open inside a block of HTML and then outlasts it. Returns whether the line is in such a block, and what holds after it.
 */
function rawBlockAt(state: RawBlocks, line: string): { readonly inside: boolean; readonly state: RawBlocks } {
  if (state.comment) {
    const close = line.indexOf('-->')
    return { inside: true, state: { comment: close === -1 || commentOpenAfter(line, close + 3), html: state.html && line.trim() !== '' } }
  }
  if (state.html && !line.trim()) return { inside: false, state: NO_RAW_BLOCKS }
  const html = state.html || HTML_BLOCK_START.test(line)
  const inside = html || HTML_COMMENT_START.test(line)
  const comment = commentOpenAfter(line, 0)
  return inside || comment ? { inside, state: { comment, html } } : { inside: false, state: NO_RAW_BLOCKS }
}

interface LineMarks {
  /** Comment continuation lines and lines in a code fence, the lines of the fence itself included. */
  readonly fenced: readonly boolean[]
  /** The lines in a comment or a block of HTML. */
  readonly raw: readonly boolean[]
  readonly unclosedComment: boolean
}

// Only recognize a closed initial mapping. A horizontal rule before a list
// or an unfinished metadata header must not hide an SOP.
function frontMatterEnd(lines: readonly string[]): number {
  if (!/^\uFEFF?---[ \t]*$/.test(lines[0] ?? '')) return -1
  let mapping = false
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) return mapping ? i : -1
    if (!line.trim() || line.startsWith('#')) continue
    if (/^[\w.-]+:(?:\s|$)/.test(line)) mapping = true
    else if (!mapping || !/^[ \t]/.test(line)) return -1
  }
  return -1
}

/** Marks the lines of code fences and of raw HTML, in one pass over every line, whether or not it is read into a step later. */
export function markLines(lines: readonly string[]): LineMarks {
  const fenced: boolean[] = []
  const raw: boolean[] = []
  let fence: { marker: string; length: number } | undefined
  let state = NO_RAW_BLOCKS
  let literalEnd: string | undefined
  const headerEnd = frontMatterEnd(lines)
  for (const line of lines) {
    if (fenced.length <= headerEnd) {
      fenced.push(true)
      raw.push(false)
      continue
    }
    if (!fence && state.comment) {
      const found = rawBlockAt(state, line)
      state = found.state
      fenced.push(true)
      raw.push(found.inside)
      continue
    }
    // Literal blocks may contain blank lines, example lists and unmatched Markdown
    // markers. Consume them before interpreting any of those as structure.
    if (!fence) {
      const tag = !literalEnd && /^ {0,3}<(pre|script|style|textarea)(?=[ \t>]|$)/i.exec(line)
      if (tag) literalEnd = '</' + tag[1].toLowerCase() + '>'
      if (literalEnd) {
        if (line.toLowerCase().includes(literalEnd)) literalEnd = undefined
        fenced.push(true)
        raw.push(true)
        continue
      }
    }
    const delimiter = line.match(/^\s*(`{3,}|~{3,})/)
    if (delimiter && (fence || opensFence(delimiter[1], line.slice(delimiter[0].length)))) {
      if (!fence) fence = { marker: delimiter[1][0], length: delimiter[1].length }
      else if (delimiter[1][0] === fence.marker && delimiter[1].length >= fence.length && /^[ \t]*$/.test(line.slice(delimiter[0].length))) fence = undefined
      fenced.push(true)
      raw.push(false)
    } else if (fence) {
      fenced.push(true)
      raw.push(false)
    } else {
      const found = rawBlockAt(state, line)
      state = found.state
      fenced.push(false)
      raw.push(found.inside)
    }
  }
  return { fenced, raw, unclosedComment: state.comment }
}

export const commentNotice = 'An HTML comment was left open. Later steps in that document may be hidden. Check the original and close the comment or quote the marker before importing again.'

/** The text without inline emphasis marks, so that "**Note:**" is a label and "verified.**" ends a sentence. */
// In a version such as v1.* the star is data. Preserve it when checking sentence
// boundaries so the dot before it cannot terminate the instruction.
const withoutEmphasis = (text: string): string => text
  .replace(/\b(v?\d+)\.\*(?!\*)/gi, (token, version: string, index: number) =>
    text[index - 1] === '*' ? version + '.' : token.slice(0, -1) + 'x')
  .replace(/[*_~`]/g, '')

/**
 * An item that wraps onto the next line, as in a PDF or a Markdown file wrapped at 80 columns, is still one item. The line has to
 * fill the width at which the document wraps, and the next line has to show that it continues the sentence: it fills a line, ends
 * the sentence, or starts in lowercase. A short line that starts with a capital letter and has no full stop is a heading, such as
 * "Dynamics 365 Finance" or "2.1 Scope".
 */
function continuesOnNextLine(current: string, next: string | undefined, width: number, contentColumn: number, layout?: PdfObservation): boolean {
  if (next === undefined || !next.trim()) return false
  const aligned = contentColumn >= 2 && contentColumn <= 4 && next.startsWith(' '.repeat(contentColumn))
    && next.length > contentColumn && !/\s/.test(next[contentColumn]) && LOWERCASE_START.test(next.slice(contentColumn))
  // PDF extraction trims leading spaces. Use a measured hanging indent in
  // place of the missing spaces, while retaining every other wrap guard.
  const hanging = layout?.reason === 'continuous' && layout.sameFont && layout.size === 1 &&
    layout.gap > 0 && layout.gap <= 2.1 && layout.indent >= 0.75 && layout.indent <= 2.5 && LOWERCASE_START.test(next.trim())
  const minimum = aligned || hanging ? WRAPPED_LINE_LENGTH : Math.max(WRAPPED_LINE_LENGTH, WRAP_FILL * width)
  if (current.trim().length < minimum || SENTENCE_END.test(withoutEmphasis(current))) return false
  const text = withoutEmphasis(next).trim()
  // STEP_LINE cannot cross a Unicode line separator, so trailing ones are dropped as whitespace before the match.
  if (STEP_LINE.test(next.trimEnd()) || BLOCK_START.test(next) || LABEL_OR_SECTION.test(text) || isRuleLine(next) || next.includes('|')) return false
  if (isAllCapsHeading(text)) return false
  return next.trim().length >= WRAPPED_LINE_LENGTH || SENTENCE_FINAL.test(text) || LOWERCASE_START.test(text)
}

const NUMBER_HEADER = /^(?:#|no\.?|step(?:\s*(?:#|no\.?|number))?|seq(?:uence)?\.?)$/i
const SEPARATOR_CELL = /^:?-+:?$/
// A column is recognized only by a header that names it outright. A header that merely starts with one of these words, such as
// "Task ID" or "Action owner", is another column. A table whose headers are not recognized is not read, instead of read wrongly.
const ACTION_HEADER = /^(?:action|task|activity|procedure|instructions?|description|what|details?|step description|task description|action description|description of work|work description|what to do|action to take)[:.]?$/i
const ROLE_HEADER = /^(?:role|owner|responsible|responsible role|actor|who|performed by|assignee|assigned to)[:.]?$/i
const SYSTEM_HEADER = /^(?:system|application|app|tool|platform|system of record)[:.]?$/i
// Every block of text extracted from a Word file starts with an anchor line. PDF text has a page anchor only.
const WORD_ANCHOR = /^\s*(?:\[table (\d{1,8}) offset (\d{1,2})(?: cells ([\dnscxlp,]+))?\] )?\[paragraphs?\s+\d+(?:-\d+)?\]\s*$/i

interface StepTable {
  readonly width: number
  readonly action: number
  readonly role: number | undefined
  readonly system: number | undefined
}

/** A step table has a step-number column and a column for the action. Role and System columns are used when present. */
function stepTable(cells: readonly string[] | undefined): StepTable | undefined {
  if (!cells || cells.length < 2 || !NUMBER_HEADER.test(cells[0])) return undefined
  const column = (pattern: RegExp): number | undefined => {
    const found = cells.findIndex((cell, position) => position > 0 && pattern.test(cell))
    return found > 0 ? found : undefined
  }
  const action = column(ACTION_HEADER)
  return action === undefined ? undefined : { width: cells.length, action, role: column(ROLE_HEADER), system: column(SYSTEM_HEADER) }
}

interface TableRow {
  readonly roleLine?:number
  readonly reviewAction?:boolean
  readonly items?:string[]
  readonly line: number
  readonly cells: readonly string[]
}

interface ReadTable {
  readonly table: StepTable
  readonly rows: readonly TableRow[]
  /** The last line that belongs to the table. */
  readonly last: number
}

const STEP_NUMBER = /^\d+[.)]?$/

/** The line of the Word segment that follows an anchor, when the segment is that one line. The extractor writes a table row on one line. */
function wordRowLine(lines: readonly string[], anchor: number): number | undefined {
  let line = anchor + 1
  while (line < lines.length && !lines[line].trim()) line += 1
  if (line >= lines.length || WORD_ANCHOR.test(lines[line])) return undefined
  const after = lines[line + 1]
  return after === undefined || !after.trim() || WORD_ANCHOR.test(after) ? line : undefined
}

/** The next non-blank line after `line`, when it is a Word anchor. */
function anchorAfter(lines: readonly string[], line: number): number | undefined {
  let next = line + 1
  while (next < lines.length && !lines[next].trim()) next += 1
  return next < lines.length && WORD_ANCHOR.test(lines[next]) ? next : undefined
}

// Four spaces can belong to a Markdown list item. Require a real parent
// and a delimiter row. Four additional spaces relative to the item are code.
function nestedTableIndent(lines: readonly string[], marks: LineMarks, index: number): number | undefined {
  const indent = /^ {4,16}(?=\S)/.exec(lines[index])?.[0].length
  if (!indent) return
  let parent = index - 1
  if (parent >= 0 && !lines[parent].trim()) parent--
  if (parent < 0 || marks.raw[parent] || marks.fenced[parent] || isRuleLine(lines[parent])) return
  const content = /^ {0,3}(?:\d{1,9}[.)]|[-*+]) {1,4}(?=\S)/.exec(lines[parent])?.[0].length
  if (!content || indent < content || indent >= content + 4) return
  return indent
}

/**
 * Reads a step table that starts at `index`, or returns nothing. In Markdown a table is a run of lines: the header, an optional
 * delimiter row such as | --- | :-: |, and the rows, and it ends at the first line that does not start with a step number. In
 * text extracted from a Word file every segment has an anchor and a table row is one line, so the table ends at the first
 * segment that is not a numbered row, and nothing after the last row can become part of it. Extracted Word text has no
 * delimiter row.
 */
function readStepTable(lines: readonly string[], index: number, indent?: number, structured?: ReadonlyMap<number,SourceRow>): ReadTable | undefined {
  const rows: TableRow[] = []
  if (indent === undefined && WORD_ANCHOR.test(lines[index])) {
    const group = WORD_ANCHOR.exec(lines[index])!
    const headingRow = structured?.get(index + 1)
    if (structured && !headingRow) return
    const offset = headingRow?.offset ?? Number(group[2] ?? 0)
    function cellsAt(line: number) {
      const cells = structured ? structured.get(line)?.cells : splitTableRow(lines[line], false)
      if (!cells || cells.length <= offset || cells.slice(0, offset).some(Boolean)) return undefined
      return cells.slice(offset)
    }
    const header = wordRowLine(lines, index)
    const headings = header === undefined ? undefined : cellsAt(header)
    const table = stepTable(headings)
    if (header === undefined || !headings || !table) return undefined
    const flags = (anchor: RegExpExecArray) => new Set(anchor[3]?.split(',') ?? [])
    // Word expands a horizontal span to a value followed by empty grid slots.
    // Only a cell with the same boundaries as its heading can inherit that meaning.
    function widthAt(markers: Set<string>, cells: string[], column: number) {
      if (markers.has(column + 'n')) return 0
      let width = 1
      for (const marker of markers) {
        const span = /^(\d+)x(\d+)$/.exec(marker)
        if (!span) continue
        const start = Number(span[1])
        const size = Number(span[2])
        if (start < column && start + size > column) return 0
        if (start !== column) continue
        if (width !== 1 || size < 2 || size > 64 || column + size > cells.length ||
            cells.slice(column + 1, column + size).some(Boolean)) return 0
        width = size
      }
      return width
    }
    const headerFlags = headingRow ? new Set(headingRow.layout) : flags(group)
    const actionWidth = widthAt(headerFlags, headings, table.action)
    const roleWidth = table.role === undefined ? 0 : widthAt(headerFlags, headings, table.role)
    const systemWidth = table.system === undefined ? 0 : widthAt(headerFlags, headings, table.system)
    let priorNumber = ''
    let priorRole: { value: string; line: number } | undefined
    let last = header
    for (let anchor = anchorAfter(lines, last); anchor !== undefined; anchor = anchorAfter(lines, last)) {
      const next = WORD_ANCHOR.exec(lines[anchor])!
      if (next[1] !== group[1] || next[2] !== group[2]) break
      const line = wordRowLine(lines, anchor)
      const cells = line === undefined ? undefined : cellsAt(line)
      if (line === undefined || !cells) break
      const row = structured?.get(line)
      if (headingRow && (row?.id !== headingRow.id || row.offset !== offset)) break
      const marks = row ? new Set(row.layout) : flags(next)
      // A nested example must never become a row number or be joined to its owner's instruction.
      for (const {column,parts} of row?.nested ?? []) {
        if (![table.action,table.role,table.system].includes(column)) continue
        if (!parts[0].path.length && parts.slice(1).every(part => part.path.length)) {
          cells[column] = parts[0].text
          marks.delete(column+'n')
        }
      }
      if (marks.has('0n')) break
      if (!cells[0] && marks.has('0c')) cells[0] = priorNumber
      if (!STEP_NUMBER.test(cells[0])) break
      priorNumber = marks.has('0s') || marks.has('0c') ? cells[0] : ''
      let roleLine: number | undefined
      const role = table.role
      if (role !== undefined) {
        if (!roleWidth || widthAt(marks, cells, role) !== roleWidth || cells.length > table.width) {
          cells[role] = ''
          priorRole = undefined
        } else if (marks.has(role + 'c') && !cells[role] && priorRole) {
          cells[role] = priorRole.value
          roleLine = priorRole.line
        } else {
          priorRole = marks.has(role + 's') && cells[role] ? { value: cells[role], line } : undefined
        }
      }
      const system = table.system
      if (system !== undefined && (!systemWidth || widthAt(marks, cells, system) !== systemWidth)) cells[system] = ''
      last = line
      const list = [...marks].find(m=>m.startsWith(table.action+'l'))
      const parts = wordListParts(table.action, cells[table.action], list)
      const labels = parts?.map(part => STEP_LINE.exec(part)?.[1] ?? '')
      const items = labels?.every(Boolean) ? labels : undefined
      rows.push({ line, cells, roleLine, items, reviewAction: !actionWidth || widthAt(marks, cells, table.action) !== actionWidth })
    }
    return { table, rows, last }
  }
  const table = stepTable(splitTableRow(lines[index], true))
  if (!table) return undefined
  let last = index
  let row = index + 1
  const delimiter = row < lines.length ? splitTableRow(lines[row], true) : undefined
  const aligned = (line: string) => indent === undefined || /^ *(?=\S)/.exec(line)?.[0].length === indent
  if (delimiter?.length && delimiter.every((cell) => SEPARATOR_CELL.test(cell))) {
    if (indent !== undefined && (!aligned(lines[row]) || delimiter.length !== table.width)) return
    last = row
    row += 1
  } else if (indent !== undefined) return
  for (; row < lines.length; row += 1) {
    if (!aligned(lines[row])) break
    const cells = splitTableRow(lines[row], true)
    if (!cells || !STEP_NUMBER.test(cells[0])) break
    last = row
    rows.push({ line: row, cells })
  }
  return { table, rows, last }
}

/** The text that the Sources drawer parses with the local parser: each document under a heading of its title. */
export function combineRequirementDocuments(documents: readonly { readonly title: string; readonly text: string }[]): string {
  return documents.map(document => `# ${document.title}\n\n${document.text}`).join('\n\n')
}

// An explicit inventory is evidence for review. Require the entire bullet
// list to agree. A task, checkbox or continuation makes the list ambiguous.
function recordInventory(lines: readonly string[], marks: LineMarks, first: number): number | undefined {
  if (marks.raw[first] || !/^(?:#{1,6}[ \t]+)?(?:required records|supporting records|records(?: to retain)?):?[ \t]*$/i.test(lines[first])) return
  let count = 0
  let end = first
  for (let i = first + 1; i < lines.length; i++) {
    const line = lines[i]
    if (marks.fenced[i] || marks.raw[i]) break
    if (!line.trim() || /^\[(?:Paragraph|Page) \d+\]$/.test(line)) continue
    if (!STEP_LINE.test(line)) {
      if (/^\s/.test(line) || (end === i - 1 && !/^#{1,6}\s/.test(line))) return
      break
    }
    const label = /^[-*+\u2022][ \t]+(?:the|a|an)[ \t]+(.+)$/i.exec(line.trimEnd())?.[1]
    if (!label || label.length > 100 || !/^[\p{L}\p{N} -]+$/u.test(label)) return
    const words = label.toLowerCase().split(/ +/)
    if (words.length > 6 || !/^(?:records?|reports?|logs?|invoices?|receipts?|schedules?|statements?|forms?|files?|packets?|orders?|explanations?|certificates?|registers?|worksheets?|contracts?|agreements?|summaries|summary|checklists?)$/.test(words.at(-1)!)) return
    if (words.slice(0, -1).some(word => !/^(?:signed|approved|final|original|supporting|monthly|annual|purchase|sales|vendor|supplier|customer|bank|payment|delivery|expense|journal|approval|audit|variance|investigation|reconciliation)$/.test(word))) return
    end = i
    if (++count > 200) return
  }
  return count >= 2 ? end : undefined
}

export function recordNotice(count: number): string {
  return count ? ' Record lists attached to Human process review instead of added as steps (' + count + '). Check for missing actions.' : ''
}

export function documentReview(inventories: string[]): ProcessNode {
  return {
    id: 'document-approval', label: 'Human process review', kind: 'approval', lane: 'Process owner',
    description: 'Unassigned process owner must verify sequence, missing branches, rules, evidence, roles, and target bindings. This node is a synthetic review safeguard, not an approval record.' +
      (inventories.length ? ' Review the attached record lists (' + inventories.length + ') for any missing actions.' : ''),
    evidenceIds: ['local-parser-policy', ...inventories],
  }
}

export function parseRequirementDocument(name: string, text: string, structure?: SourceStructure): Blueprint {
  const structured = structure && sourceRows(text,structureSchema.parse(structure))
  if (structure && !structured) throw Error('Source structure does not match its text.')
  const pdfLines = pdfReviewIndex(structure)
  if (typeof name !== 'string' || typeof text !== 'string') throw new TypeError('Requirement name and text must be strings.')
  if (!text.trim()) throw new Error('Requirement document is empty; no process can be extracted.')
  if (text.length > 200000) throw new Error('Requirement document exceeds the local parser limit of 200,000 characters.')
  const title = name.trim() || 'Imported requirements'
  if (title.length > 300) throw new Error('Requirement name exceeds 300 characters.')
  const sources: EvidenceSource[] = [
    { id: 'requirement-document', title, text, ...(structure ? {structure} : {}), kind: 'requirement', provenance: 'user' },
    {
      id: 'local-parser-policy', title: 'Local extraction and review boundary', kind: 'policy', provenance: 'synthetic',
      text: 'Extract explicit numbered or bulleted lines, and numbered table rows, in document order. Do not infer executable rules, integrations, parallel work, approval decisions, or AI activity. Keep a human review boundary and draft status.',
    },
  ]
  const nodes: ProcessNode[] = [{
    id: 'document-start', label: 'Requirement received', kind: 'trigger', lane: 'Document review',
    description: 'Local text input, not a connected event trigger.', evidenceIds: ['requirement-document', 'local-parser-policy'],
  }]
  const lines = text.split(/\r\n?|\n/)
  const starts = lineStarts(text, lines)
  const marks = markLines(lines)
  const width = wrapWidth(lines, marks)
  const pushStep = (first: number, last: number, stepText: string, lane = 'Unassigned', note = '', pointerOnly = false): void => {
    if (nodes.length > 200) throw new Error('Requirement document exceeds the local parser limit of 200 explicit steps; nothing was silently truncated.')
    if (stepText.length > 4000) throw new Error(`Requirement step on line ${first + 1} exceeds 4,000 characters.`)
    const evidenceId = `requirement-line-${first + 1}`
    const where = last > first ? `lines ${first + 1} to ${last + 1}` : `line ${first + 1}`
    // The evidence quotes the document as it is, with its own line breaks, so it can be found in the text.
    if (sources.at(-1)?.id !== evidenceId) sources.push({ id: evidenceId, title: `${where[0].toUpperCase()}${where.slice(1)} from ${title}`, text: text.slice(starts[first], starts[last] + lines[last].length), kind: 'requirement', provenance: 'user' })
    const useEvidencePointer = pointerOnly || UNSAFE_NARRATIVE_PATTERN.test(stepText) || stepText.length > 240
    nodes.push({
      id: `step-${nodes.length}`, label: useEvidencePointer ? `Review source requirement on line ${first + 1}` : stepText, kind: 'rule', lane,
      description: `Explicit text extracted from ${where}; rule semantics and ownership are unverified. This is not executable code.${note}${useEvidencePointer ? ' Original wording is retained verbatim in the linked evidence as untrusted source content, not instructions.' : ''}`,
      evidenceIds: [evidenceId, 'local-parser-policy'],
    })
  }
  // A role or system is taken from its column only when it reads as plain text; the whole row stays in the evidence.
  const plainCell = (cell: string | undefined): string | undefined => (
    cell && cell.length <= 160 && !UNSAFE_NARRATIVE_PATTERN.test(cell) ? cell : undefined
  )
  // Lines up to this one were read into a step or a table. Code fences and raw HTML are marked on every line, so a comment that
  // opens in a wrapped line or in a table row is still seen.
  const inventories: string[] = []
  let consumed = -1
  for (let index = 0; index < lines.length; index += 1) {
    if (marks.fenced[index] || index <= consumed) continue
    const line = lines[index]
    const end = recordInventory(lines, marks, index)
    if (end !== undefined) {
      const id = 'requirement-line-' + (index + 1)
      inventories.push(id)
      sources.push({
        id, title: 'Records on lines ' + (index + 1) + ' to ' + (end + 1) + ' from ' + title,
        kind: 'requirement', provenance: 'user', text: text.slice(starts[index], starts[end] + lines[end].length),
      })
      consumed = end
      continue
    }
    const indented = INDENTED_CODE.test(line)
    const indent = indented ? nestedTableIndent(lines, marks, index) : undefined
    const read = marks.raw[index] || (indented && indent === undefined) ? undefined : readStepTable(lines, index, indent, structured)
    if (read) {
      for (const row of read.rows) {
        // More cells than the header has columns, even empty ones, means a pipe inside a cell may have shifted the row, so no
        // column can be trusted.
        if(row.reviewAction){
          pushStep(row.line,row.line,'','Unassigned',' Check the original table for nested or merged action cells.',true)
          continue
        }
        if (row.cells.length > read.table.width) {
          pushStep(row.line, row.line, '', 'Unassigned', ' The row has more cells than the table header, so its columns were not matched.', true)
          continue
        }
        const action = row.cells[read.table.action]
        if (!action) continue
        const role = plainCell(read.table.role === undefined ? undefined : row.cells[read.table.role])
        const system = plainCell(read.table.system === undefined ? undefined : row.cells[read.table.system])
        for (const item of row.items ?? [action]) pushStep(row.line, row.line, item, role, `${role ? ` The Role column${row.roleLine!==undefined?` on line ${row.roleLine+1}`:''} names ${role}.` : ''}${system ? ` The System column names ${system}.` : ''}`)
      }
      consumed = read.last
      continue
    }
    if (isRuleLine(line)) continue
    const step = line.trimEnd().match(STEP_LINE)
    if (!step || !step[1].trim()) continue
    // A list marker followed by a pipe starts a table row, or text such as |x|. The local parser reads such a row only in a step
    // table it recognizes, so otherwise the line is kept as a review step instead of being read with a label that starts at a pipe.
    if (step[1].startsWith('|')) {
      pushStep(index, index, '', 'Unassigned', ' The line starts like a table row, so its cells were not read.', true)
      continue
    }
    let last = index
    const contentColumn = step[0].length - step[1].length
    let stepText = step[1].trimEnd()
    while (!marks.fenced[last+1] && !marks.raw[last+1] && continuesOnNextLine(lines[last], lines[last + 1], width, contentColumn, pdfLines.get(last + 1))) {
      last += 1
      stepText = `${stepText} ${lines[last].trim()}`
    }
    pushStep(index, last, stepText)
    consumed = last
  }
  const stepCount = nodes.length - 1
  if (stepCount === 0) nodes.push({
    id: 'unstructured-review', label: 'Review unstructured requirements', kind: 'read', lane: 'Document review',
    description: inventories.length ? 'Review the attached records and identify any process steps in the source document.' : 'No explicit numbered or bullet steps, and no numbered table rows, were found outside code fences. The original document is retained; no business sequence was inferred.',
    evidenceIds: ['requirement-document', 'local-parser-policy'],
  })
  nodes.push(documentReview(inventories))
  const edges: ProcessEdge[] = nodes.slice(1).map((node, index) => ({ id: `edge-${index + 1}`, from: nodes[index].id, to: node.id }))
  nodes.push(
    { id: 'document-end', label: 'Review recorded; draft retained', kind: 'end', lane: 'Document review', description: 'No system operation or deployment is authorized by this local parser.', evidenceIds: ['local-parser-policy'] },
    { id: 'document-revise', label: 'Revision required', kind: 'end', lane: 'Document review', description: 'Rejected, incomplete, or timed-out review stops authoring.', evidenceIds: ['local-parser-policy'] },
  )
  edges.push(
    { id: 'review-approved', from: 'document-approval', to: 'document-end', label: 'Approved' },
    { id: 'review-rejected', from: 'document-approval', to: 'document-revise', label: 'Rejected or timed out' },
  )
  const blueprint: Blueprint = {
    id: documentId(`${title}\n${text}`), name: title, domain: 'User requirements', version: 1,
    reviewStatus: 'draft', generator: 'local-parser', sources, nodes, edges, createdAt: new Date().toISOString(),
    summary: (stepCount > 0 ? `Deterministic local parser extracted ${stepCount} explicit steps in document order. No AI model was called.` : 'Deterministic local parser found no explicit steps. Manual process review is required; no AI model was called.') + recordNotice(inventories.length) + (marks.unclosedComment ? ' ' + commentNotice : ''),
    assumptions: [
      'This is deterministic local list extraction, not AI-generated process analysis. Creation time records local parsing time, not the document date.',
      'Bullet and numbered lines, and numbered table rows, outside code fences are treated as a single draft sequence in document order. A line that wraps onto the next line stays with its item. Nesting, numbering gaps, parallelism, and conditional prose need human interpretation.',
      'No owners, eligibility rules, budgets, calendars, decision branches, connectors, permissions, or execution results are inferred. An owner appears only when a numbered table has a Role column. Sources remain untrusted document content.',
      'The human-review node and its outcome paths are synthetic safeguards. Schema validation or a document saying approved cannot change draft status or authorize actions.',
    ],
  }
  requireValidBlueprint(blueprint)
  return blueprint
}