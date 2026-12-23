import { promisify } from 'node:util'
import { crc32, inflate as zlibInflate, inflateRaw } from 'node:zlib'
import JSZip from 'jszip'
import { SaxesParser } from 'saxes'
import { MAX_DOCUMENT_BINARY_BYTES, MAX_DOCUMENT_CHARACTERS, MAX_PDF_PAGES } from '../src/domain/generation-limits.js'
import { pdfItem, pdfObservation, type PdfObservation } from '../src/domain/pdf-review.js'
import { pdfStepTables } from './pdf-step-table.js'
import { tableAnchor, type SourceRow, type SourceStructure } from '../src/domain/source-structure.js'
import { oneLine, tableRowText, wordListMarker } from '../src/domain/table-text.js'

const inflate = promisify(inflateRaw)
const inflateZlib = promisify(zlibInflate)

export const MAX_DOCX_PARTS = 256
export const MAX_DOCX_EXPANDED_BYTES = 20 * 1024 * 1024
export const MAX_DOCX_DOCUMENT_XML_BYTES = 10 * 1024 * 1024
export const MAX_DOCX_DECOMPRESSION_RATIO = 100
export const DOCX_RATIO_CHECK_MIN_BYTES = 64 * 1024
export const DOCX_ARCHIVE_RATIO_MIN_BYTES = 256 * 1024
export const MAX_DOCX_PARAGRAPHS = 5_000
export const MAX_PDF_EXPANDED_BYTES = 20 * 1024 * 1024
export const MAX_PDF_DECOMPRESSION_RATIO = 100
export const PDF_RATIO_CHECK_MIN_BYTES = 64 * 1024
export const MAX_PDF_STREAMS = 2_000

const WORD_MAIN_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
const HYPERLINK_RELATIONSHIP_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'

export interface ExtractedDocumentSegment {
  observations?: PdfObservation[]
  table?: SourceRow
  position: string
  text: string
}

export interface ExtractedDocumentResult {
  format: 'pdf' | 'docx'
  unit: 'page' | 'paragraph'
  text: string
  characters: number
  structure: SourceStructure
  segmentCount: number
  segments: ExtractedDocumentSegment[]
}

export class DocumentExtractError extends Error {
  readonly status: 413 | 422

  constructor(message: string, status: 413 | 422 = 422) {
    super(message)
    this.name = 'DocumentExtractError'
    this.status = status
  }
}

interface ZipEntryData {
  compressedSize: number
  uncompressedSize: number
  compressedContent: Uint8Array
  compression: { magic: string }
  crc32: number
}

let unpdfPromise: Promise<typeof import('unpdf')> | undefined

function loadUnpdf(): Promise<typeof import('unpdf')> {
  unpdfPromise ??= import('unpdf')
  return unpdfPromise
}

/**
 * Drops control characters, turns a carriage return into a line break, removes the blanks before a line break and keeps at most two line
 * breaks in a row. The text is read once: a pattern for the blanks before a line break would read a long run of blanks again from each
 * of its positions.
 */
export function sanitizeExtractedText(raw: string): string {
  let out = ''
  let blanks = ''
  let lineBreaks = 0
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x0d || code === 0x0a) {
      blanks = ''
      lineBreaks += 1
      if (lineBreaks <= 2) out += '\n'
    } else if (code === 0x20 || code === 0x09) {
      blanks += raw[i]
    } else if (code > 0x20 && code !== 0x7f) {
      out += blanks + raw[i]
      blanks = ''
      lineBreaks = 0
    }
  }
  return out.trim()
}

function formatAnchoredDocument(segments: ExtractedDocumentSegment[], format: 'pdf' | 'docx'): ExtractedDocumentResult {
  const unit: 'page' | 'paragraph' = format === 'pdf' ? 'page' : 'paragraph'
  // Place anchors on their own line so numbered/bulleted procedure lines start at column 0 for local step extraction.
  const blocks = segments.map(segment => tableAnchor(segment.table) + `[${segment.position}]\n${segment.text}`)
  const text = blocks.join('\n\n')
  if (text.length > MAX_DOCUMENT_CHARACTERS) {
    throw new DocumentExtractError(
      `Document extracted text is ${text.length.toLocaleString('en-US')} characters, exceeding the ${MAX_DOCUMENT_CHARACTERS.toLocaleString('en-US')}-character limit.`,
      413,
    )
  }
  return {
    format,
    unit,
    text,
    characters: text.length,
    structure: { format, records: segments.map(({ position, text, table, observations }) => table ? { position, table } : { position, text, ...(observations?{observations}:{}) }) },
    segmentCount: segments.length,
    segments,
  }
}

interface ValidatedDocxParts {
  documentXml: Buffer
  numberingXml?: Buffer
  stylesXml?: Buffer
}

async function validateAndReadDocxXml(buffer: Buffer): Promise<ValidatedDocxParts> {
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new DocumentExtractError('Document must be an unencrypted .docx ZIP archive, not a legacy or encrypted Word file.')
  }
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(buffer, { createFolders: false })
  } catch {
    throw new DocumentExtractError('Document must be a valid, unencrypted .docx ZIP archive.')
  }
  const parts = Object.values(zip.files)
  if (parts.length > MAX_DOCX_PARTS) {
    throw new DocumentExtractError(`Document ZIP exceeds the ${MAX_DOCX_PARTS}-part limit.`, 413)
  }
  if (!zip.file('[Content_Types].xml') || !zip.file('_rels/.rels') || !zip.file('word/document.xml')) {
    throw new DocumentExtractError('Document ZIP is missing required .docx package parts.')
  }

  let declaredBytes = 0
  let expandedBytes = 0
  let wordDocumentType = false
  let wordDocumentXml: Buffer | undefined
  let wordNumberingXml: Buffer | undefined
  let wordStylesXml: Buffer | undefined

  for (const part of parts) {
    const originalName = part.unsafeOriginalName ?? part.name
    if (
      originalName !== part.name
      || originalName.includes('\\')
      || originalName.includes('\0')
      || originalName.startsWith('/')
      || originalName.split('/').some(segment => segment === '..' || segment === '.')
    ) {
      throw new DocumentExtractError('Document ZIP contains an unsafe or normalized part path.')
    }
    if (/vba|macro|activex|(?:^|\/)(?:embeddings|externalLinks)(?:\/|$)/i.test(originalName)) {
      throw new DocumentExtractError('Document macros, embedded objects, and external data links are not supported.')
    }
    if (part.dir) continue

    const data = (part as unknown as { _data?: ZipEntryData })._data
    if (
      !data
      || !Number.isSafeInteger(data.uncompressedSize) || data.uncompressedSize < 0
      || !Number.isSafeInteger(data.compressedSize) || data.compressedSize < 0
      || !(data.compressedContent instanceof Uint8Array)
      || data.compressedContent.byteLength !== data.compressedSize
      || !['\x00\x00', '\x08\x00'].includes(data.compression?.magic)
    ) {
      throw new DocumentExtractError('Document ZIP metadata is unsupported or invalid.')
    }

    if (
      data.uncompressedSize > DOCX_RATIO_CHECK_MIN_BYTES
      && (data.compressedSize === 0 || data.uncompressedSize / data.compressedSize > MAX_DOCX_DECOMPRESSION_RATIO)
    ) {
      throw new DocumentExtractError(
        `Document ZIP exceeds the ${MAX_DOCX_DECOMPRESSION_RATIO}:1 safe decompression ratio limit.`,
        413,
      )
    }

    declaredBytes += data.uncompressedSize
    if (declaredBytes > MAX_DOCX_EXPANDED_BYTES) {
      throw new DocumentExtractError('Document ZIP exceeds the 20 MiB expanded-size limit.', 413)
    }

    let content: Buffer
    try {
      content = data.compression.magic === '\x00\x00'
        ? Buffer.from(data.compressedContent)
        : await inflate(data.compressedContent, {
          maxOutputLength: Math.max(1, Math.min(data.uncompressedSize + 1, MAX_DOCX_EXPANDED_BYTES - expandedBytes + 1)),
        })
    } catch {
      throw new DocumentExtractError('Document ZIP decompression failed or exceeded its safe size limit.', 413)
    }

    expandedBytes += content.length
    if (content.length !== data.uncompressedSize || expandedBytes > MAX_DOCX_EXPANDED_BYTES) {
      throw new DocumentExtractError('Document ZIP expanded size does not match its bounded metadata.', 413)
    }
    if (
      content.length > DOCX_RATIO_CHECK_MIN_BYTES
      && (data.compressedSize === 0 || content.length / data.compressedSize > MAX_DOCX_DECOMPRESSION_RATIO)
    ) {
      throw new DocumentExtractError(
        `Document ZIP exceeds the ${MAX_DOCX_DECOMPRESSION_RATIO}:1 safe decompression ratio limit.`,
        413,
      )
    }
    if (crc32(content) !== (data.crc32 >>> 0)) {
      throw new DocumentExtractError('Document ZIP checksum validation failed.')
    }

    if (part.name === 'word/document.xml') {
      if (content.length > MAX_DOCX_DOCUMENT_XML_BYTES) {
        throw new DocumentExtractError('Document XML body exceeds the 10 MiB limit.', 413)
      }
      wordDocumentXml = content
    } else if (part.name === 'word/numbering.xml') {
      wordNumberingXml = content
    } else if (part.name === 'word/styles.xml') {
      wordStylesXml = content
    }
    if (!/\.(xml|rels|vml)$/i.test(part.name)) continue

    const parser = new SaxesParser()
    parser.on('doctype', () => {
      throw new DocumentExtractError('Document XML DTDs and entities are not supported.')
    })
    parser.on('xmldecl', declaration => {
      if (declaration.encoding && !/^(utf-?8|us-ascii)$/i.test(declaration.encoding)) {
        throw new DocumentExtractError('Document XML must use UTF-8 encoding.')
      }
    })
    parser.on('opentag', tag => {
      const localName = tag.name.split(':').at(-1)
      const attributes = tag.attributes
      if (part.name === '[Content_Types].xml') {
        const contentType = attributes.ContentType ?? ''
        if (/macro|vba|activex|oleObject|externalLink/i.test(contentType)) {
          throw new DocumentExtractError('Document macro-enabled or active-content package types are not supported.')
        }
        if (attributes.PartName === '/word/document.xml' && contentType === WORD_MAIN_CONTENT_TYPE) {
          wordDocumentType = true
        }
      }
      if (/\.rels$/i.test(part.name) && localName === 'Relationship') {
        const relationshipType = attributes.Type ?? ''
        if (
          /externalLink|oleObject|vbaProject|control|attachedTemplate|subDocument|frame|package$/i.test(relationshipType)
          || (attributes.TargetMode === 'External' && relationshipType !== HYPERLINK_RELATIONSHIP_TYPE)
        ) {
          throw new DocumentExtractError('Document external relationships and active content are not supported.')
        }
      }
    })
    try {
      parser.write(new TextDecoder('utf-8', { fatal: true }).decode(content)).close()
    } catch (error) {
      if (error instanceof DocumentExtractError) throw error
      throw new DocumentExtractError('Document contains malformed or non-UTF-8 XML.')
    }
  }

  if (
    expandedBytes > DOCX_ARCHIVE_RATIO_MIN_BYTES
    && expandedBytes / Math.max(1, buffer.length) > MAX_DOCX_DECOMPRESSION_RATIO
  ) {
    throw new DocumentExtractError(
      `Document ZIP exceeds the ${MAX_DOCX_DECOMPRESSION_RATIO}:1 safe overall decompression ratio limit.`,
      413,
    )
  }

  if (!wordDocumentType || !wordDocumentXml) {
    throw new DocumentExtractError('Document is not a standard macro-free .docx Word document.')
  }
  return { documentXml: wordDocumentXml, numberingXml: wordNumberingXml, stylesXml: wordStylesXml }
}

const SKIP_DOCX_SUBTREES = new Set([
  'del',
  'delText',
  'instrText',
  'moveFrom',
  'pPrChange',
  'rPrChange',
  'trPrChange',
  'tcPrChange',
  'tblPrChange',
  'tblGridChange',
  'sectPrChange',
  'numberingChange',
])

function fixedWidth(attrs: Record<string, string>) {
  const font = attrs['w:ascii'] ?? attrs.ascii ?? attrs['w:hAnsi'] ?? attrs.hAnsi ?? ''
  if (attrs['w:asciiTheme'] ?? attrs.asciiTheme ?? attrs['w:hAnsiTheme'] ?? attrs.hAnsiTheme) return false
  const other = attrs['w:hAnsi'] ?? attrs.hAnsi
  return (!other || other === font) && /^(?:Consolas|Courier(?: New)?|Cascadia (?:Code|Mono)|Lucida Console|Menlo|Monaco)$/i.test(font)
}

interface StyleNumRef {
  width?: string
  basedOn?: string
  numId?: string
  ilvl?: string
}

/**
 * The longest name of a style, a list or a level that is read. Word's are a few characters long, and a document that writes one out at more
 * than this is refused. A name can be written at any length, and everything that looks one up, for each paragraph that uses it, reads all of
 * it: the longer a document makes its names, the more time it takes from every paragraph, so what a name may cost has a limit. A name that is
 * too long is not read as if it were not given, because that would make it stand for a name that is: the level that is not given is level 0.
 */
export const MAX_DOCX_NAME_LENGTH = 1_000

/** The name that an element gives in one of its attributes, or nothing when it gives none. A name that is too long refuses the document. */
function nameOf(attrs: Record<string, string>, local: string): string | undefined {
  const value = attrs[`w:${local}`] ?? attrs[local]
  if (value !== undefined && value.length > MAX_DOCX_NAME_LENGTH) {
    throw new DocumentExtractError(`The document names a style, a list or a level with more than ${MAX_DOCX_NAME_LENGTH.toLocaleString('en-US')} characters, which Word does not write.`)
  }
  return value
}

function parseDocxStyles(xmlBuffer: Buffer | undefined) {
  const styles = new Map<string, StyleNumRef>()
  const characters = new Map<string, StyleNumRef>()
  const result = { styles, characters }
  if (!xmlBuffer) return result
  let active = styles
  const xmlText = new TextDecoder('utf-8', { fatal: true }).decode(xmlBuffer)
  const parser = new SaxesParser()
  let currentStyleId: string | undefined
  let inNumPr = false
  let skipDepth = 0

  const attrVal = (attrs: Record<string, string>, local: string): string | undefined => (
    attrs[`w:${local}`] ?? attrs[local]
  )

  parser.on('opentag', tag => {
    const localName = tag.name.split(':').at(-1) ?? ''
    if (SKIP_DOCX_SUBTREES.has(localName)) {
      skipDepth += 1
      return
    }
    if (skipDepth > 0) return
    const attrs = tag.attributes
    if (localName === 'style') {
      const styleType = attrVal(attrs, 'type')
      active = styleType === 'character' ? characters : styles
      const styleId = !styleType || styleType === 'paragraph' || styleType === 'character' ? nameOf(attrs, 'styleId') : undefined
      if (styleId) {
        currentStyleId = styleId
        if (!active.has(styleId)) active.set(styleId, {})
      } else {
        currentStyleId = undefined
      }
    } else if (currentStyleId) {
      const entry = active.get(currentStyleId)!
      if (localName === 'basedOn') {
        entry.basedOn = nameOf(attrs, 'val')
      } else if (localName === 'rFonts') {
        entry.width = fixedWidth(attrs) ? 'fixed' : 'other'
      } else if (localName === 'numPr') {
        inNumPr = true
      } else if (localName === 'numId' && inNumPr) {
        entry.numId = nameOf(attrs, 'val')
      } else if (localName === 'ilvl' && inNumPr) {
        entry.ilvl = nameOf(attrs, 'val')
      }
    }
  })

  parser.on('closetag', tag => {
    const localName = tag.name.split(':').at(-1) ?? ''
    if (SKIP_DOCX_SUBTREES.has(localName)) {
      skipDepth = Math.max(0, skipDepth - 1)
      return
    }
    if (skipDepth > 0) return
    if (localName === 'style') {
      currentStyleId = undefined
      inNumPr = false
    } else if (localName === 'numPr') {
      inNumPr = false
    }
  })

  try {
    parser.write(xmlText).close()
  } catch (error) {
    if (error instanceof DocumentExtractError) throw error
    return result
  }
  return result
}

interface StyleNumbering {
  numId?: string
  ilvl?: string
}

/**
 * Reads the numbering that a style gives its paragraphs: the first numbering identifier, and the first level, found from the style up
 * through the styles that it is based on, until a style is missing or met twice. The two are found on their own, because where one is
 * found does not change where the other is, and each is remembered for every style that was passed on the way, a style that gives
 * nothing included. A long chain of styles, a chain that many paragraphs use, and many styles that are based on the same chain are
 * therefore walked once, and not again for each paragraph or each style.
 */
function inheritedField(styles: Map<string, StyleNumRef>, field: 'numId' | 'ilvl' | 'width') {
  const found = new Map<string, string | null>()
  return (styleId: string | undefined): string | undefined => {
    const remembered = styleId ? found.get(styleId) : undefined
    if (remembered !== undefined) return remembered ?? undefined
    const walked: string[] = []
    const onWalk = new Set<string>()
    let value: string | undefined
    for (let current = styleId; current;) {
      const cached = found.get(current)
      if (cached !== undefined) {
        value = cached ?? undefined
        break
      }
      const entry = styles.get(current)
      if (!entry || onWalk.has(current)) break
      onWalk.add(current)
      walked.push(current)
      if (entry[field] !== undefined) {
        value = entry[field]
        break
      }
      current = entry.basedOn
    }
    for (const style of walked) found.set(style, value ?? null)
    return value
  }
}

export function styleNumberingResolver(styles: Map<string, StyleNumRef>): (styleId: string | undefined) => StyleNumbering {
  const number = inheritedField(styles, 'numId')
  const level = inheritedField(styles, 'ilvl')
  return styleId => ({ numId: number(styleId), ilvl: level(styleId) })
}

interface NumberingLevelSpec {
  numFmt?: string
  start?: number
  startOverride?: number
}

interface DocxNumberingCatalog {
  numToAbstract: Map<string, string>
  /** The levels of each abstract list, by the identifier of the list and then by the level as it is written. */
  abstractLevels: Map<string, Map<string, NumberingLevelSpec>>
  /** The levels that a numbered list sets for itself, by the identifier of the list and then by the level as it is written. */
  numLevelOverrides: Map<string, Map<string, NumberingLevelSpec>>
}

function parseDocxNumbering(xmlBuffer: Buffer | undefined): DocxNumberingCatalog {
  const catalog: DocxNumberingCatalog = {
    numToAbstract: new Map(),
    abstractLevels: new Map(),
    numLevelOverrides: new Map(),
  }
  if (!xmlBuffer) return catalog
  const xmlText = new TextDecoder('utf-8', { fatal: true }).decode(xmlBuffer)
  const parser = new SaxesParser()
  let currentAbstractId: string | undefined
  // The level of the abstract list that is being read, and the override that is being read. What a level says is set on these, so that a
  // level that is written at length, and says a great deal, is not looked up again for each thing that it says.
  let currentLevel: NumberingLevelSpec | undefined
  let currentNumId: string | undefined
  let currentOverride: NumberingLevelSpec | undefined
  let inOverrideLvl = false

  const attrVal = (attrs: Record<string, string>, local: string): string | undefined => (
    attrs[`w:${local}`] ?? attrs[local]
  )

  const levelOf = (table: Map<string, Map<string, NumberingLevelSpec>>, id: string, level: string, fresh: () => NumberingLevelSpec): NumberingLevelSpec => {
    let levels = table.get(id)
    if (!levels) {
      levels = new Map()
      table.set(id, levels)
    }
    let spec = levels.get(level)
    if (!spec) {
      spec = fresh()
      levels.set(level, spec)
    }
    return spec
  }

  parser.on('opentag', tag => {
    const localName = tag.name.split(':').at(-1)
    const attrs = tag.attributes
    if (localName === 'abstractNum') {
      currentAbstractId = nameOf(attrs, 'abstractNumId')
    } else if (localName === 'lvl' && currentAbstractId !== undefined) {
      currentLevel = levelOf(catalog.abstractLevels, currentAbstractId, nameOf(attrs, 'ilvl') ?? '0', () => ({ numFmt: 'decimal', start: 1 }))
    } else if (localName === 'lvl' && currentOverride !== undefined) {
      inOverrideLvl = true
      // A level that a numbered list defines for itself replaces the one of the abstract list, and one that names no number format is
      // numbered, as Word reads it. An override that only restarts the count has no level, and keeps the format of the abstract list.
      currentOverride.numFmt = 'decimal'
    } else if (localName === 'numFmt') {
      const val = attrVal(attrs, 'val')
      if (!val) return
      if (currentLevel) currentLevel.numFmt = val
      else if (inOverrideLvl && currentOverride) currentOverride.numFmt = val
    } else if (localName === 'start') {
      const raw = Number(attrVal(attrs, 'val'))
      if (!Number.isInteger(raw) || raw < 0 || raw > 10_000) return
      if (currentLevel) currentLevel.start = raw
      else if (inOverrideLvl && currentOverride) currentOverride.start = raw
    } else if (localName === 'num') {
      currentNumId = nameOf(attrs, 'numId')
    } else if (localName === 'abstractNumId' && currentNumId !== undefined) {
      const val = nameOf(attrs, 'val')
      if (val) catalog.numToAbstract.set(currentNumId, val)
    } else if (localName === 'lvlOverride' && currentNumId !== undefined) {
      currentOverride = levelOf(catalog.numLevelOverrides, currentNumId, nameOf(attrs, 'ilvl') ?? '0', () => ({}))
    } else if (localName === 'startOverride' && currentOverride) {
      const raw = Number(attrVal(attrs, 'val'))
      if (Number.isInteger(raw) && raw >= 0 && raw <= 10_000) currentOverride.startOverride = raw
    }
  })

  parser.on('closetag', tag => {
    const localName = tag.name.split(':').at(-1)
    if (localName === 'abstractNum') {
      currentAbstractId = undefined
      currentLevel = undefined
    } else if (localName === 'lvl') {
      if (inOverrideLvl) inOverrideLvl = false
      else currentLevel = undefined
    } else if (localName === 'lvlOverride') {
      currentOverride = undefined
      inOverrideLvl = false
    } else if (localName === 'num') {
      currentNumId = undefined
      currentOverride = undefined
      inOverrideLvl = false
    }
  })

  try {
    parser.write(xmlText).close()
  } catch (error) {
    if (error instanceof DocumentExtractError) throw error
    return catalog
  }
  return catalog
}

interface ListLevels {
  byDepth: Map<number, Map<string, number>>
  depths: number[]
  other: Map<string, number>
}

/**
 * The count of the numbered paragraphs of each list at each of its levels. A paragraph at a level starts again every level below it.
 * The counters of a list are kept in groups by the whole number that their level reads as, deepest last, so that the levels below a
 * paragraph are found at the end of the list of depths and nothing else is read: not the levels above it, not the other spellings of
 * the levels at its own depth, and not the other lists. A level that is not a whole number is never started again.
 */
export class ListCounters {
  private readonly lists = new Map<string, ListLevels>()
  /** What each level reads as, worked out once for each, so that a level that is written at length is not read again for every paragraph. */
  private readonly depthOf = new Map<string, number>()

  /** The number of the next paragraph of the list at the level: `start` for the first, else one more than the one before it. */
  next(numId: string, level: string, start: number): number {
    let list = this.lists.get(numId)
    if (!list) {
      list = { byDepth: new Map(), depths: [], other: new Map() }
      this.lists.set(numId, list)
    }
    let depth = this.depthOf.get(level)
    if (depth === undefined) {
      depth = Number.parseInt(level, 10)
      this.depthOf.set(level, depth)
    }
    let counters: Map<string, number>
    if (Number.isInteger(depth)) {
      while (list.depths.length > 0 && list.depths[list.depths.length - 1] > depth) list.byDepth.delete(list.depths.pop()!)
      let group = list.byDepth.get(depth)
      if (!group) {
        group = new Map()
        list.byDepth.set(depth, group)
        list.depths.push(depth)
      }
      counters = group
    } else {
      counters = list.other
    }
    const value = counters.has(level) ? counters.get(level)! + 1 : start
    counters.set(level, value)
    return value
  }
}

// A fixed-width font by itself can be ordinary procedure text. Require a
// separate caption and a switch to consistently fixed-width text. Keep the
// original payload visible and use a fence longer than any marker it contains.
type ExampleCarry = 'caption' | 'payload' | undefined

function markExamplePayloads<T extends { text: string }>(
  rows: readonly T[], mono: (row: T) => boolean, carry?: ExampleCarry,
): ExampleCarry {
  const visible = rows.filter(row => row.text.trim())
  for (let i = 0; i < visible.length; i++) {
    const first = visible[i]
    if (!mono(first)) {
      carry = /^(?:example|sample) payload(?: for step \d+)?\s*:$/i.test(first.text.trim()) ? 'caption' : undefined
      continue
    }
    if (!carry) continue
    // Respect an explicit opening fence. A marker inside an already established
    // payload, even at the top of a new page, is part of the example.
    if (carry === 'caption' && /^\s*(?:~{3,}|\x60{3,})/.test(first.text)) {
      carry = undefined
      continue
    }
    let width = 3
    let last = i
    while (last < visible.length && mono(visible[last])) {
      for (const marker of visible[last].text.matchAll(/~+/g)) width = Math.max(width, marker[0].length + 1)
      last++
    }
    const fence = '~'.repeat(width)
    first.text = fence + '\n' + first.text
    i = last - 1
    visible[i].text += '\n' + fence
    carry = 'payload'
  }
  return visible.length ? carry : undefined
}

interface ParagraphFrame {
  mono: boolean
  ordinal: number
  text: string
  styleId?: string
  numId?: string
  ilvl?: string
}

// Some Word templates put a whole process table in an otherwise empty
// layout cell. Identify only the enclosing table, row and cell tags. Keep
// paragraph events (including empty ones) so evidence keeps its ordinals.
function layoutShellTags(xml: string): Set<number> {
  const ignored = new Set<number>()
  // Cheap filter only. The XML reader makes all structural decisions.
  const tables = xml.matchAll(/<(?:[\w.-]+:)?tbl(?=[\s>])/g)
  if (tables.next().done || tables.next().done) return ignored
  const scan = new SaxesParser()
  let depth = 0
  let tags: number[] = []
  const shell = ['tr', 'tc', 'inner-table', '/tc', '/tr']
  let next = -1
  function match(name: string) {
    if (shell[next] !== name) {
      next = -1
      return
    }
    next++
    if (name !== 'inner-table') tags.push(scan.position)
  }
  scan.on('opentag', tag => {
    const name = tag.name.split(':').at(-1)
    if (name === 'tbl') {
      depth++
      if (depth === 1) {
        tags = [scan.position]
        next = 0
      } else if (depth === 2) match('inner-table')
    } else if (depth === 1 && next >= 0) {
      if (name === 'tr' || name === 'tc') match(name)
      else if (name && (SKIP_DOCX_SUBTREES.has(name) ||
        ['gridSpan', 'gridBefore', 'gridAfter', 'vMerge', 'hMerge', 'numPr'].includes(name))) next = -1
    }
  })
  scan.on('text', value => { if (depth === 1 && value.trim()) next = -1 })
  scan.on('closetag', tag => {
    const name = tag.name.split(':').at(-1)
    if (depth === 1) {
      if (name === 'tc' || name === 'tr') match('/' + name)
      else if (name === 'tbl' && next === shell.length) {
        for (const position of tags) ignored.add(position)
        ignored.add(scan.position)
      }
    }
    if (name === 'tbl') depth--
  })
  try { scan.write(xml).close() } catch { throw new DocumentExtractError('Document XML could not be parsed cleanly.') }
  return ignored
}

// Mixed single-cell rows retain outer lists. Quote each nested passage as
// literal evidence so its numbering or fence cannot change later actions.
function singleCellText(paragraphs: string[], nested: Set<number>): string {
  const result: string[] = []
  for (let i = 0; i < paragraphs.length;) {
    if (!nested.has(i)) {
      result.push(paragraphs[i++])
      continue
    }
    const first = i
    let width = 3
    while (nested.has(i)) {
      for (const marker of paragraphs[i].matchAll(/~+/g)) width = Math.max(width, marker[0].length + 1)
      i++
    }
    const fence = '~'.repeat(width)
    result.push(fence, paragraphs.slice(first, i).join('\n'), fence)
  }
  return result.join('\n')
}

export async function extractDocxText(buffer: Buffer): Promise<ExtractedDocumentResult> {
  const { documentXml, numberingXml, stylesXml } = await validateAndReadDocxXml(buffer)
  const numbering = parseDocxNumbering(numberingXml)
  const { styles, characters } = parseDocxStyles(stylesXml)
  const characterWidth = inheritedField(characters, 'width')
  const styleNumbering = styleNumberingResolver(styles)
  const styleWidth = inheritedField(styles, 'width')
  const xmlText = new TextDecoder('utf-8', { fatal: true }).decode(documentXml)
  const parser = new SaxesParser()

  const shellTags = layoutShellTags(xmlText)
  const segments: ExtractedDocumentSegment[] = []
  const listCounters = new ListCounters()
  let sourceParagraphOrdinal = 0
  let approxChars = 0
  const paragraphStack: ParagraphFrame[] = []
  const rowStack: { inTrPr: boolean; deleted: boolean }[] = []
  let inTable = 0
  let tableNumber = 0
  let layout:string[]=[]
  let vertical:''|'start'|'continue'=''
  const nestedParagraphs = new Set<number>()
  type MixedCells = NonNullable<SourceRow['nested']>
  let mixed: MixedCells = []
  let cellParts: MixedCells[number]['parts'] = []
  let trackParts = true
  const nestedPath: [number, number, number][] = []
  let nestedId = 0
  let cellDepth = 0
  let inNumPr = false
  let inText = false
  let runMono: boolean | undefined
  const fixed = new Set<ExtractedDocumentSegment>()
  let skipDepth = 0
  let currentCellGridSpan = 1
  let currentRowGridBefore = 0
  let currentRowGridAfter = 0
  let currentCellParagraphs: string[] = []
  let currentRowCells: string[] = []
  let firstCellText = ''
  let currentRowFirstOrdinal: number | undefined
  let currentRowLastOrdinal: number | undefined

  // How many of the rows being read are deleted. It is kept as rows open and close, so that it is not worked out again for each piece of text.
  let deletedRows = 0
  // What the cells of the row being read are known to add to the text, which is not counted in `approxChars` until the row has closed.
  let pendingRowChars = 0
  const isInsideDeletedRow = () => deletedRows > 0
  // A deleted row is not read, so a name in it is not read either.
  const paragraphNameOf = (attrs: Record<string, string>): string | undefined => (isInsideDeletedRow() ? undefined : nameOf(attrs, 'val'))

  const overLimit = () => new DocumentExtractError(
    `Document extracted text exceeds the ${MAX_DOCUMENT_CHARACTERS.toLocaleString('en-US')}-character limit.`,
    413,
  )

  const attrVal = (attrs: Record<string, string>, local: string): string | undefined => (
    attrs[`w:${local}`] ?? attrs[local]
  )

  // What the numbering says about a level of a list is found once for each level, so that a level is looked up once and not again for each
  // paragraph that is in it.
  const levelSettings = new Map<string, Map<string, { numFmt: string; start: number }>>()
  const settingsOf = (numId: string, level: string): { numFmt: string; start: number } => {
    let byLevel = levelSettings.get(numId)
    if (!byLevel) {
      byLevel = new Map()
      levelSettings.set(numId, byLevel)
    }
    let settings = byLevel.get(level)
    if (!settings) {
      const abstractId = numbering.numToAbstract.get(numId)
      const abstractSpec = abstractId !== undefined ? numbering.abstractLevels.get(abstractId)?.get(level) : undefined
      const overrideSpec = numbering.numLevelOverrides.get(numId)?.get(level)
      settings = {
        numFmt: overrideSpec?.numFmt ?? abstractSpec?.numFmt ?? 'bullet',
        start: overrideSpec?.startOverride ?? overrideSpec?.start ?? abstractSpec?.start ?? 1,
      }
      byLevel.set(level, settings)
    }
    return settings
  }

  const formatListPrefix = (numId: string | undefined, ilvl: string | undefined, text: string): string => {
    if (!numId || numId === '0') return text
    if (/^(?:\d+[.)]|[-*•])\s+/.test(text)) return text
    const level = ilvl ?? '0'
    const { numFmt, start } = settingsOf(numId, level)
    // A level whose number format is none has no marker in Word, so its paragraph is text and not a list item.
    if (numFmt === 'none') return text
    if (numFmt === 'bullet') {
      return `- ${text}`
    }
    return `${listCounters.next(numId, level, start)}. ${text}`
  }

  const pushSegment = (position: string, rawText: string, table?:ExtractedDocumentSegment['table']) => {
    const cleaned = sanitizeExtractedText(rawText)
    if (!cleaned) return
    if (segments.length >= MAX_DOCX_PARAGRAPHS) {
      throw new DocumentExtractError(`Document exceeds the ${MAX_DOCX_PARAGRAPHS.toLocaleString('en-US')}-paragraph limit.`, 413)
    }
    approxChars += tableAnchor(table).length + position.length + 3 + cleaned.length + 2
    if (approxChars - 2 > MAX_DOCUMENT_CHARACTERS) {
      throw new DocumentExtractError(
        `Document extracted text exceeds the ${MAX_DOCUMENT_CHARACTERS.toLocaleString('en-US')}-character limit.`,
        413,
      )
    }
    segments.push({ position, text: cleaned, ...(table ? {table} : {}) })
  }

  parser.on('opentag', tag => {
    const localName = tag.name.split(':').at(-1) ?? ''
    if (shellTags.has(parser.position)) return
    const currentRow = rowStack[rowStack.length - 1]
    if (localName === 'del' && currentRow?.inTrPr && skipDepth === 0) {
      // OOXML `<w:trPr><w:del/></w:trPr>` marks the entire table row deleted at any nesting depth.
      if (!currentRow.deleted) deletedRows += 1
      currentRow.deleted = true
    }
    if (SKIP_DOCX_SUBTREES.has(localName)) {
      skipDepth += 1
      return
    }
    if (skipDepth > 0) return

    if (localName === 'tbl') {
      if(inTable===0)tableNumber++
      else nestedPath.push([++nestedId,0,0])
      inTable += 1
    } else if (localName === 'tr' && inTable >= 1) {
      const path = nestedPath.at(-1)
      if (path) { path[1]++; path[2] = 0 }
      rowStack.push({ inTrPr: false, deleted: false })
      if (inTable === 1) {
        currentRowCells = []
        mixed = []
        currentRowGridBefore = 0
        currentRowGridAfter = 0
        currentRowFirstOrdinal = undefined
        currentRowLastOrdinal = undefined
        pendingRowChars = 0
        layout=[]
      }
    } else if (localName === 'trPr' && currentRow && cellDepth < rowStack.length) {
      currentRow.inTrPr = true
    } else if (localName === 'gridBefore' && inTable === 1 && rowStack.length === 1 && cellDepth === 0) {
      const count = Number.parseInt(attrVal(tag.attributes, 'val') ?? '0', 10)
      if (Number.isInteger(count) && count >= 0 && count <= 64) currentRowGridBefore = count
    } else if (localName === 'gridAfter' && inTable === 1 && rowStack.length === 1 && cellDepth === 0) {
      const count = Number.parseInt(attrVal(tag.attributes, 'val') ?? '0', 10)
      if (Number.isInteger(count) && count >= 0 && count <= 64) currentRowGridAfter = count
    } else if (localName === 'tc' && inTable >= 1 && rowStack.length >= 1) {
      const path = nestedPath.at(-1)
      if (path) path[2]++
      cellDepth += 1
      if (inTable === 1 && cellDepth === 1) {
        currentCellGridSpan = 1
        currentCellParagraphs = []
        vertical=''
        nestedParagraphs.clear()
        nestedId = 0
        cellParts = []
        trackParts = true
      }
    } else if(localName==='vMerge' && inTable===1 && cellDepth===1){
      const value=attrVal(tag.attributes,'val')??'continue'
      vertical=value==='restart'?'start':value==='continue'?'continue':''
    } else if (localName === 'gridSpan' && inTable === 1 && cellDepth === 1) {
      const span = Number.parseInt(attrVal(tag.attributes, 'val') ?? '1', 10)
      if (Number.isInteger(span) && span >= 1 && span <= 64) currentCellGridSpan = span
    } else if (localName === 'p') {
      sourceParagraphOrdinal += 1
      if (inTable >= 1 && rowStack.length >= 1) {
        currentRowFirstOrdinal ??= sourceParagraphOrdinal
        currentRowLastOrdinal = sourceParagraphOrdinal
      }
      paragraphStack.push({ ordinal: sourceParagraphOrdinal, text: '', mono: true })
    } else if (localName === 'r') {
      runMono = undefined
    } else if (localName === 'rStyle') {
      // Direct formatting wins in either XML order. An unresolved character
      // style may override the paragraph font, so keep that run visible.
      runMono ??= characterWidth(nameOf(tag.attributes, 'val')) === 'fixed'
    } else if (localName === 'rFonts') {
      runMono = fixedWidth(tag.attributes)
    } else if (localName === 'pStyle' && paragraphStack.length > 0) {
      paragraphStack[paragraphStack.length - 1].styleId = paragraphNameOf(tag.attributes)
    } else if (localName === 'numPr' && paragraphStack.length > 0) {
      inNumPr = true
    } else if (localName === 'numId' && inNumPr && paragraphStack.length > 0) {
      paragraphStack[paragraphStack.length - 1].numId = paragraphNameOf(tag.attributes)
    } else if (localName === 'ilvl' && inNumPr && paragraphStack.length > 0) {
      paragraphStack[paragraphStack.length - 1].ilvl = paragraphNameOf(tag.attributes)
    } else if (localName === 't' && paragraphStack.length > 0) {
      inText = true
    } else if (localName === 'tab' && paragraphStack.length > 0) {
      paragraphStack[paragraphStack.length - 1].text += '\t'
    } else if ((localName === 'br' || localName === 'cr') && paragraphStack.length > 0) {
      paragraphStack[paragraphStack.length - 1].text += '\n'
    }
  })

  parser.on('text', text => {
    if (skipDepth === 0 && !isInsideDeletedRow() && paragraphStack.length > 0 && inText) {
      const frame = paragraphStack[paragraphStack.length - 1]
      if (text.trim() && !(runMono ?? (styleWidth(frame.styleId) === 'fixed'))) frame.mono = false
      frame.text += text
      if (approxChars + frame.text.length > MAX_DOCUMENT_CHARACTERS + 2048) throw overLimit()
    }
  })

  parser.on('closetag', tag => {
    if (shellTags.has(parser.position)) return
    const localName = tag.name.split(':').at(-1) ?? ''
    if (SKIP_DOCX_SUBTREES.has(localName)) {
      skipDepth = Math.max(0, skipDepth - 1)
      return
    }
    if (skipDepth > 0) return

    if (localName === 't') {
      inText = false
    } else if (localName === 'numPr') {
      inNumPr = false
    } else if (localName === 'p' && paragraphStack.length > 0) {
      const frame = paragraphStack.pop()!
      if (isInsideDeletedRow()) return
      const cleaned = sanitizeExtractedText(frame.text)
      const inherited = styleNumbering(frame.styleId)
      const effectiveNumId = frame.numId ?? inherited.numId
      const effectiveIlvl = frame.ilvl ?? inherited.ilvl
      const formatted = cleaned ? formatListPrefix(effectiveNumId, effectiveIlvl, cleaned) : ''
      if (inTable >= 1 && cellDepth >= 1) {
        if (formatted) {
          if (inTable > 1) nestedParagraphs.add(currentCellParagraphs.length)
          if (nestedPath.length > 16 || nestedPath.some(p => !p[1] || !p[2])) trackParts = false
          if (trackParts) cellParts.push({ text: oneLine(formatted), path: nestedPath.map(([t,r,c]) => [t,r,c]) })
          currentCellParagraphs.push(formatted)
          // The row is written with this paragraph at least as long as `oneLine` makes it, so a row that is over the limit by this count is over it when it closes.
          pendingRowChars += oneLine(formatted).length
          if (approxChars + pendingRowChars > MAX_DOCUMENT_CHARACTERS) throw overLimit()
        }
      } else if (formatted) {
        pushSegment(`Paragraph ${frame.ordinal}`, formatted)
        if (frame.mono && !effectiveNumId) fixed.add(segments[segments.length - 1])
      }
    } else if (localName === 'tc' && inTable >= 1 && cellDepth >= 1) {
      if (inTable === 1 && cellDepth === 1) {
        // Retain empty cells and expand w:gridSpan so logical column positions stay aligned with headers.
        const column=currentRowCells.length
        const nested = nestedParagraphs.size > 0
        if(nested) {
          layout.push(column+'n')
          if (trackParts && cellParts.every(p => p.text)) mixed.push({column, parts:cellParts})
        }
        if(currentCellGridSpan>1)layout.push(column+'x'+currentCellGridSpan)
        if(vertical)layout.push(column+(vertical==='start'?'s':'c'))
        if (!currentRowCells.length) firstCellText = singleCellText(currentCellParagraphs, nestedParagraphs)
        const parts = currentCellParagraphs.flatMap(p => p.split(/[\r\n\u0085\u2028\u2029]/)).map(s=>s.trim()).filter(Boolean)
        // Keep exact boundaries for explicit lists with literal separators.
        const listed = parts.length > 1 && !nested &&
          parts.every(p => /^(?:\d+[.)]|[-*+•])\s+\S/.test(p))
        if (listed) layout.push(wordListMarker(column, parts))
        currentRowCells.push((listed ? parts : currentCellParagraphs).join(' / '))
        for (let extra = 1; extra < currentCellGridSpan; extra += 1) {
          currentRowCells.push('')
        }
        currentCellGridSpan = 1
        currentCellParagraphs = []
      }
      cellDepth = Math.max(0, cellDepth - 1)
    } else if (localName === 'trPr' && rowStack.length > 0 && cellDepth < rowStack.length) {
      rowStack[rowStack.length - 1].inTrPr = false
    } else if (localName === 'tr' && rowStack.length > 0) {
      const finishedRow = rowStack.pop()!
      if (finishedRow.deleted) deletedRows -= 1
      if (inTable === 1) {
        if (!finishedRow.deleted && currentRowCells.some(cell => cell.length > 0)) {
          const leading = Array.from({ length: currentRowGridBefore }, () => '')
          const trailing = Array.from({ length: currentRowGridAfter }, () => '')
          const fullRow = [...leading, ...currentRowCells, ...trailing]
          const first = currentRowFirstOrdinal ?? sourceParagraphOrdinal
          const last = currentRowLastOrdinal ?? first
          const position = first === last ? `Paragraph ${first}` : `Paragraphs ${first}-${last}`
          if(fullRow.length===1)pushSegment(position,firstCellText)
          else pushSegment(position,tableRowText(fullRow),{id:tableNumber,offset:currentRowGridBefore,cells:fullRow.map(oneLine),...(mixed.length?{nested:mixed}:{}),...(layout.length?{layout}:{})})
        }
        currentRowCells = []
        currentRowGridBefore = 0
        currentRowGridAfter = 0
        currentRowFirstOrdinal = undefined
        currentRowLastOrdinal = undefined
        pendingRowChars = 0
      }
    } else if (localName === 'tbl') {
      if (inTable > 1) nestedPath.pop()
      inTable = Math.max(0, inTable - 1)
    }
  })

  try {
    parser.write(xmlText).close()
  } catch (error) {
    if (error instanceof DocumentExtractError) throw error
    throw new DocumentExtractError('Document XML could not be parsed cleanly.')
  }

  if (segments.length === 0) {
    throw new DocumentExtractError('Document contains no readable text paragraphs.')
  }
  markExamplePayloads(segments, segment => fixed.has(segment))
  return formatAnchoredDocument(segments, 'docx')
}

function hasPdfHeader(buffer: Buffer): boolean {
  const probe = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1')
  return /%PDF-[12]\.\d/.test(probe)
}

function decodePdfNameEscapes(text: string): string {
  return text.replace(/#([0-9a-fA-F]{2})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
}

type PdfDictValue =
  | { kind: 'name'; name: string }
  | { kind: 'array'; items: PdfDictValue[] }
  | { kind: 'dict'; entries: Map<string, PdfDictValue> }
  | { kind: 'int'; value: number }
  | { kind: 'null' }
  | { kind: 'ref' }
  | { kind: 'other' }

const PDF_DELIMITERS = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%'])
const PDF_INT_TOKEN = /^[+-]?\d+$/
const PDF_NUM_TOKEN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
const IMAGE_ONLY_PDF_FILTERS = new Set(['DCTDecode', 'DCT', 'JPXDecode', 'CCITTFaxDecode', 'CCF', 'JBIG2Decode'])
const NON_EXPANDING_PDF_FILTERS = new Set(['ASCIIHexDecode', 'AHx', 'ASCII85Decode', 'A85'])
const MAX_PDF_PREDICTOR_COLUMNS = 65_536
const MAX_PDF_PREDICTOR_COLORS = 16
const MAX_PDF_PREDICTOR_BPC = 16
const MAX_PDF_PREDICTOR_ROW_BYTES = 65_536

function validateDecodeParmsEntry(value: PdfDictValue | undefined): number {
  if (!value) return 1
  if (value.kind === 'array') {
    let maxPredictor = 1
    for (const item of value.items) maxPredictor = Math.max(maxPredictor, validateDecodeParmsEntry(item))
    return maxPredictor
  }
  if (value.kind === 'null') return 1
  if (value.kind !== 'dict') {
    throw new DocumentExtractError('Document PDF uses indirect or unsupported /DecodeParms.', 422)
  }
  const readBoundedInt = (key: string, fallback: number, min: number, max: number): number => {
    const entry = value.entries.get(key)
    if (!entry) return fallback
    if (entry.kind !== 'int' || !Number.isSafeInteger(entry.value) || entry.value < min || entry.value > max) {
      throw new DocumentExtractError(`Document PDF /DecodeParms /${key} exceeds safe bounds.`, 413)
    }
    return entry.value
  }
  const predictor = readBoundedInt('Predictor', 1, 1, 15)
  if (predictor > 1) {
    const columns = readBoundedInt('Columns', 1, 1, MAX_PDF_PREDICTOR_COLUMNS)
    const colors = readBoundedInt('Colors', 1, 1, MAX_PDF_PREDICTOR_COLORS)
    const bpc = readBoundedInt('BitsPerComponent', 8, 1, MAX_PDF_PREDICTOR_BPC)
    const rowBytes = Math.ceil((columns * colors * bpc) / 8)
    if (rowBytes > MAX_PDF_PREDICTOR_ROW_BYTES) {
      throw new DocumentExtractError('Document PDF /DecodeParms predictor row size exceeds safe bounds.', 413)
    }
  }
  return predictor
}

/**
 * Scans a decoded `/Type /ObjStm` body with the PDF dictionary lexer so compressed
 * `/S /JavaScript` and `/S /Launch` action dictionaries cannot hide inside object streams.
 */
function scanPdfObjectStreamForProhibitedActions(latin1: string): void {
  const len = latin1.length
  const maxNesting = 32
  let pos = 0

  const skipWsAndComments = () => {
    while (pos < len) {
      const ch = latin1[pos]
      if (isPdfWhitespace(ch)) {
        pos += 1
        continue
      }
      if (ch === '%') {
        while (pos < len && latin1[pos] !== '\n' && latin1[pos] !== '\r') pos += 1
        continue
      }
      break
    }
  }

  const skipLiteralString = () => {
    pos += 1
    let depth = 1
    while (pos < len && depth > 0) {
      if (latin1[pos] === '\\') {
        pos += 2
        continue
      }
      if (latin1[pos] === '(') depth += 1
      else if (latin1[pos] === ')') depth -= 1
      pos += 1
    }
  }

  const skipHexString = () => {
    pos += 1
    while (pos < len && latin1[pos] !== '>') pos += 1
    if (pos < len) pos += 1
  }

  const readName = (): string => {
    pos += 1
    const start = pos
    while (pos < len && !isPdfWhitespace(latin1[pos]) && !PDF_DELIMITERS.has(latin1[pos])) pos += 1
    return decodePdfNameEscapes(latin1.slice(start, pos))
  }

  const scanValue = (nesting: number): { kind: 'name'; name: string } | { kind: 'ref' } | { kind: 'other' } => {
    if (nesting > maxNesting) {
      throw new DocumentExtractError('Document PDF object stream exceeds nesting limits.')
    }
    skipWsAndComments()
    if (pos >= len) return { kind: 'other' }
    const ch = latin1[pos]
    if (ch === '/') return { kind: 'name', name: readName() }
    if (ch === '(') {
      skipLiteralString()
      return { kind: 'other' }
    }
    if (ch === '<' && latin1[pos + 1] === '<') {
      scanDictionary(nesting + 1)
      return { kind: 'other' }
    }
    if (ch === '<') {
      skipHexString()
      return { kind: 'other' }
    }
    if (ch === '[') {
      pos += 1
      while (pos < len) {
        skipWsAndComments()
        if (pos >= len) break
        if (latin1[pos] === ']') {
          pos += 1
          break
        }
        scanValue(nesting + 1)
      }
      return { kind: 'other' }
    }
    const wordStart = pos
    while (pos < len && !isPdfWhitespace(latin1[pos]) && !PDF_DELIMITERS.has(latin1[pos])) pos += 1
    if (pos === wordStart) {
      throw new DocumentExtractError('Document PDF object stream contains an unexpected token.')
    }
    const word = latin1.slice(wordStart, pos)
    if (PDF_NUM_TOKEN.test(word)) {
      const saved = pos
      skipWsAndComments()
      const genStart = pos
      while (pos < len && !isPdfWhitespace(latin1[pos]) && !PDF_DELIMITERS.has(latin1[pos])) pos += 1
      const maybeGen = latin1.slice(genStart, pos)
      if (PDF_NUM_TOKEN.test(maybeGen)) {
        skipWsAndComments()
        const rStart = pos
        while (pos < len && !isPdfWhitespace(latin1[pos]) && !PDF_DELIMITERS.has(latin1[pos])) pos += 1
        if (latin1.slice(rStart, pos) === 'R') return { kind: 'ref' }
      }
      pos = saved
    }
    return { kind: 'other' }
  }

  const scanDictionary = (nesting: number) => {
    if (nesting > maxNesting) {
      throw new DocumentExtractError('Document PDF object stream dictionary exceeds nesting limits.')
    }
    pos += 2 // consume '<<'
    while (pos < len) {
      skipWsAndComments()
      if (pos >= len) break
      if (latin1[pos] === '>' && latin1[pos + 1] === '>') {
        pos += 2
        return
      }
      if (latin1[pos] !== '/') {
        pos += 1
        continue
      }
      const key = readName()
      const val = scanValue(nesting + 1)
      if (key === 'S' && val.kind !== 'name') {
        throw new DocumentExtractError('Document PDF uses indirect or non-name /S action declarations, which are not supported.')
      }
      if (key === 'S' && val.kind === 'name' && (val.name === 'JavaScript' || val.name === 'Launch')) {
        throw new DocumentExtractError(`Document PDF contains compressed /${val.name} actions, which are not supported.`)
      }
    }
  }

  while (pos < len) {
    skipWsAndComments()
    if (pos >= len) break
    const ch = latin1[pos]
    if (ch === '(') skipLiteralString()
    else if (ch === '<' && latin1[pos + 1] === '<') scanDictionary(0)
    else if (ch === '<') skipHexString()
    else if (ch === '/') readName()
    else pos += 1
  }
}

function isPdfWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\0'
}

function extractFiltersFromDict(entries: Map<string, PdfDictValue>): string[] {
  if (entries.has('F') || entries.has('FFilter')) {
    throw new DocumentExtractError('Document PDF references external stream files, which are not supported.')
  }
  const filterVal = entries.get('Filter')
  if (!filterVal) return []
  if (filterVal.kind === 'name') return [filterVal.name]
  if (filterVal.kind === 'array') {
    if (filterVal.items.length === 0) {
      throw new DocumentExtractError('Document PDF contains an empty /Filter array.')
    }
    const names: string[] = []
    for (const item of filterVal.items) {
      if (item.kind !== 'name') {
        throw new DocumentExtractError('Document PDF contains an invalid or indirect /Filter entry.')
      }
      names.push(item.name)
    }
    return names
  }
  throw new DocumentExtractError('Document PDF uses an indirect or unsupported /Filter declaration.')
}

/**
 * Single linear O(N) forward lexical pass over the PDF that tokenizes dictionaries, strings
 * (including multiline literals and hex strings), arrays, and comments before bounding every
 * stream's decompression ratio and expanded size prior to invoking PDF.js.
 */
async function validatePdfStreams(buffer: Buffer): Promise<void> {
  const latin1 = buffer.toString('latin1')
  const len = latin1.length
  const maxNesting = 32
  const uniqueKeys = new Set(['Filter', 'F', 'FFilter', 'Length', 'Subtype', 'Type', 'DecodeParms', 'DP', 'Predictor', 'Columns', 'Colors', 'BitsPerComponent'])
  let pos = 0
  let streamCount = 0
  let totalExpanded = 0

  const skipWsAndComments = () => {
    while (pos < len) {
      const ch = latin1[pos]
      if (isPdfWhitespace(ch)) {
        pos += 1
        continue
      }
      if (ch === '%') {
        while (pos < len && latin1[pos] !== '\n' && latin1[pos] !== '\r') pos += 1
        continue
      }
      break
    }
  }

  const skipLiteralString = () => {
    pos += 1 // consume '('
    let depth = 1
    while (pos < len && depth > 0) {
      const ch = latin1[pos]
      if (ch === '\\') {
        pos += 2
        continue
      }
      if (ch === '(') depth += 1
      else if (ch === ')') depth -= 1
      pos += 1
    }
    if (depth !== 0) {
      throw new DocumentExtractError('Document PDF contains an unterminated literal string.')
    }
  }

  const skipHexString = () => {
    pos += 1 // consume '<'
    while (pos < len && latin1[pos] !== '>') pos += 1
    if (pos >= len) {
      throw new DocumentExtractError('Document PDF contains an unterminated hex string.')
    }
    pos += 1 // consume '>'
  }

  const readName = (): string => {
    if (latin1[pos] !== '/') {
      throw new DocumentExtractError('Document PDF dictionary expected a name token.')
    }
    pos += 1
    const start = pos
    while (pos < len && !isPdfWhitespace(latin1[pos]) && !PDF_DELIMITERS.has(latin1[pos])) pos += 1
    return decodePdfNameEscapes(latin1.slice(start, pos))
  }

  const readWord = (): string => {
    const start = pos
    while (pos < len && !isPdfWhitespace(latin1[pos]) && !PDF_DELIMITERS.has(latin1[pos])) pos += 1
    return latin1.slice(start, pos)
  }

  const readDictionary = (nesting: number, captureEntries: boolean): Map<string, PdfDictValue> => {
    if (nesting > maxNesting) {
      throw new DocumentExtractError('Document PDF dictionary exceeds nesting limits.')
    }
    pos += 2 // consume '<<'
    const entries = new Map<string, PdfDictValue>()
    while (pos < len) {
      skipWsAndComments()
      if (pos >= len) {
        throw new DocumentExtractError('Document PDF contains an unterminated dictionary.')
      }
      if (latin1[pos] === '>' && latin1[pos + 1] === '>') {
        pos += 2
        return entries
      }
      const key = readName()
      const value = readValue(nesting + 1)
      if (key === 'S' && value.kind !== 'name') {
        throw new DocumentExtractError('Document PDF uses indirect or non-name /S action declarations, which are not supported.')
      }
      if (key === 'S' && value.kind === 'name' && (value.name === 'JavaScript' || value.name === 'Launch')) {
        throw new DocumentExtractError(`Document PDF contains embedded /${value.name} actions, which are not supported.`)
      }
      if (captureEntries) {
        if (uniqueKeys.has(key) && entries.has(key)) {
          throw new DocumentExtractError(`Document PDF stream dictionary contains duplicate /${key} keys.`)
        }
        entries.set(key, value)
      }
    }
    throw new DocumentExtractError('Document PDF contains an unterminated dictionary.')
  }

  const readValue = (nesting: number): PdfDictValue => {
    if (nesting > maxNesting) {
      throw new DocumentExtractError('Document PDF object exceeds nesting limits.')
    }
    skipWsAndComments()
    if (pos >= len) throw new DocumentExtractError('Document PDF dictionary value is truncated.')
    const ch = latin1[pos]
    if (ch === '/') return { kind: 'name', name: readName() }
    if (ch === '(') {
      skipLiteralString()
      return { kind: 'other' }
    }
    if (ch === '<' && latin1[pos + 1] === '<') {
      const nestedEntries = readDictionary(nesting + 1, nesting <= 2)
      return { kind: 'dict', entries: nestedEntries }
    }
    if (ch === '<') {
      skipHexString()
      return { kind: 'other' }
    }
    if (ch === '[') {
      pos += 1
      const items: PdfDictValue[] = []
      while (pos < len) {
        skipWsAndComments()
        if (pos >= len) throw new DocumentExtractError('Document PDF contains an unterminated array.')
        if (latin1[pos] === ']') {
          pos += 1
          return { kind: 'array', items }
        }
        items.push(readValue(nesting + 1))
      }
      throw new DocumentExtractError('Document PDF contains an unterminated array.')
    }
    const word = readWord()
    if (!word) throw new DocumentExtractError('Document PDF dictionary contains an unexpected token.')
    if (PDF_NUM_TOKEN.test(word)) {
      const saved = pos
      skipWsAndComments()
      const maybeGen = readWord()
      if (PDF_NUM_TOKEN.test(maybeGen)) {
        skipWsAndComments()
        const maybeR = readWord()
        if (maybeR === 'R') return { kind: 'ref' }
      }
      pos = saved
      if (PDF_INT_TOKEN.test(word)) return { kind: 'int', value: Number.parseInt(word, 10) }
    }
    if (word === 'null') return { kind: 'null' }
    return { kind: 'other' }
  }

  const tryConsumeStreamHeader = (): number | undefined => {
    const saved = pos
    skipWsAndComments()
    if (!latin1.startsWith('stream', pos)) {
      pos = saved
      return undefined
    }
    let cursor = pos + 6
    while (cursor < len && (latin1[cursor] === ' ' || latin1[cursor] === '\t' || latin1[cursor] === '\f' || latin1[cursor] === '\0')) {
      cursor += 1
    }
    if (latin1[cursor] === '\r' && latin1[cursor + 1] === '\n') {
      pos = cursor + 2
      return pos
    }
    if (latin1[cursor] === '\n' || latin1[cursor] === '\r') {
      pos = cursor + 1
      return pos
    }
    pos = saved
    return undefined
  }

  while (pos < len) {
    skipWsAndComments()
    if (pos >= len) break
    const ch = latin1[pos]
    if (ch === '(') {
      skipLiteralString()
      continue
    }
    if (ch === '<' && latin1[pos + 1] === '<') {
      const dictEntries = readDictionary(0, true)
      const dataStart = tryConsumeStreamHeader()
      if (dataStart === undefined) continue

      streamCount += 1
      if (streamCount > MAX_PDF_STREAMS) {
        throw new DocumentExtractError(`Document PDF exceeds the ${MAX_PDF_STREAMS.toLocaleString('en-US')}-stream limit.`, 413)
      }
      const filters = extractFiltersFromDict(dictEntries)
      const subtype = dictEntries.get('Subtype')
      const streamType = dictEntries.get('Type')
      if (streamType?.kind === 'ref' || subtype?.kind === 'ref') {
        throw new DocumentExtractError('Document PDF uses indirect stream type references, which are not supported.')
      }
      const isImageObject = subtype?.kind === 'name' && subtype.name === 'Image'
      const isObjStm = (streamType?.kind === 'name' && streamType.name === 'ObjStm')
        || (!isImageObject && dictEntries.has('First') && dictEntries.has('N'))

      if (filters.length > 1) {
        throw new DocumentExtractError('Document PDF uses chained stream filters, which are not supported.', 422)
      }
      const predictor = Math.max(
        validateDecodeParmsEntry(dictEntries.get('DecodeParms')),
        validateDecodeParmsEntry(dictEntries.get('DP')),
      )
      if (isObjStm && predictor > 1) {
        throw new DocumentExtractError('Document PDF uses predicted object streams, which are not supported.', 422)
      }

      const lengthEntry = dictEntries.get('Length')
      const declaredLength = lengthEntry?.kind === 'int' ? lengthEntry.value : undefined
      let dataEnd = -1
      let nextCursor = -1
      if (declaredLength !== undefined && Number.isSafeInteger(declaredLength) && declaredLength >= 0 && dataStart + declaredLength <= buffer.length) {
        const afterSlice = latin1.slice(dataStart + declaredLength, Math.min(len, dataStart + declaredLength + 32))
        const trailingEnd = /^\s*endstream\b/.exec(afterSlice)
        if (trailingEnd) {
          dataEnd = dataStart + declaredLength
          nextCursor = dataStart + declaredLength + trailingEnd[0].length
        }
      }
      if (dataEnd < 0) {
        const endIdx = latin1.indexOf('endstream', dataStart)
        if (endIdx < 0) {
          throw new DocumentExtractError('Document PDF contains an unterminated stream.')
        }
        dataEnd = endIdx
        if (dataEnd > dataStart && buffer[dataEnd - 1] === 0x0a) dataEnd -= 1
        if (dataEnd > dataStart && buffer[dataEnd - 1] === 0x0d) dataEnd -= 1
        nextCursor = endIdx + 'endstream'.length
      }
      const rawSlice = buffer.subarray(dataStart, Math.max(dataStart, dataEnd))
      pos = nextCursor

      if (filters.length === 0) {
        totalExpanded += rawSlice.length
        if (totalExpanded > MAX_PDF_EXPANDED_BYTES) {
          throw new DocumentExtractError('Document PDF expanded streams exceed the 20 MiB limit.', 413)
        }
        if (isObjStm) scanPdfObjectStreamForProhibitedActions(rawSlice.toString('latin1'))
        continue
      }

      const filter = filters[0]
      if (NON_EXPANDING_PDF_FILTERS.has(filter)) {
        if (isObjStm) {
          throw new DocumentExtractError(`Document PDF uses unsupported filter /${filter} on an object stream.`, 422)
        }
        totalExpanded += rawSlice.length
        if (totalExpanded > MAX_PDF_EXPANDED_BYTES) {
          throw new DocumentExtractError('Document PDF expanded streams exceed the 20 MiB limit.', 413)
        }
        continue
      }
      if (IMAGE_ONLY_PDF_FILTERS.has(filter)) {
        if (!isImageObject) {
          throw new DocumentExtractError(`Document PDF applies image filter /${filter} to a non-image stream.`, 422)
        }
        totalExpanded += rawSlice.length
        if (totalExpanded > MAX_PDF_EXPANDED_BYTES) {
          throw new DocumentExtractError('Document PDF expanded streams exceed the 20 MiB limit.', 413)
        }
        continue
      }
      if (filter !== 'FlateDecode' && filter !== 'Fl') {
        throw new DocumentExtractError(`Document PDF uses unsupported stream filter /${filter}.`, 422)
      }

      const remainingBudget = MAX_PDF_EXPANDED_BYTES - totalExpanded
      const ratioBudget = Math.max(PDF_RATIO_CHECK_MIN_BYTES, rawSlice.length * MAX_PDF_DECOMPRESSION_RATIO)
      const maxOutputLength = Math.max(1, Math.min(remainingBudget, ratioBudget) + 1)

      let expanded: Buffer
      try {
        expanded = await inflateZlib(rawSlice, { maxOutputLength })
      } catch (error) {
        const code = (error as { code?: string })?.code
        if (code === 'ERR_BUFFER_TOO_LARGE') {
          throw new DocumentExtractError(
            `Document PDF compressed stream exceeds the safe ${MAX_PDF_DECOMPRESSION_RATIO}:1 decompression ratio or 20 MiB expanded-size limit.`,
            413,
          )
        }
        // Fall back to raw deflate under the same bounded cap; fail closed if neither decodes cleanly.
        try {
          expanded = await inflate(rawSlice, { maxOutputLength })
        } catch (rawError) {
          if ((rawError as { code?: string })?.code === 'ERR_BUFFER_TOO_LARGE') {
            throw new DocumentExtractError(
              `Document PDF compressed stream exceeds the safe ${MAX_PDF_DECOMPRESSION_RATIO}:1 decompression ratio or 20 MiB expanded-size limit.`,
              413,
            )
          }
          throw new DocumentExtractError('Document PDF contains a corrupt or unsupported FlateDecode stream.')
        }
      }

      if (
        expanded.length > PDF_RATIO_CHECK_MIN_BYTES
        && expanded.length / Math.max(1, rawSlice.length) > MAX_PDF_DECOMPRESSION_RATIO
      ) {
        throw new DocumentExtractError(
          `Document PDF compressed stream exceeds the safe ${MAX_PDF_DECOMPRESSION_RATIO}:1 decompression ratio limit.`,
          413,
        )
      }
      totalExpanded += expanded.length
      if (totalExpanded > MAX_PDF_EXPANDED_BYTES) {
        throw new DocumentExtractError('Document PDF expanded streams exceed the 20 MiB limit.', 413)
      }
      if (isObjStm) scanPdfObjectStreamForProhibitedActions(expanded.toString('latin1'))
      continue
    }
    if (ch === '<') {
      skipHexString()
      continue
    }
    if (ch === '/') {
      readName()
      continue
    }
    if (PDF_DELIMITERS.has(ch)) {
      pos += 1
      continue
    }
    const word = readWord()
    if (word === 'stream') {
      throw new DocumentExtractError('Document PDF contains a stream without a valid enclosing dictionary.')
    }
  }
}

// A line that starts more than this many text heights from the previous line, whose text height differs from it by more than this
// share, whose left edge is more than PDF_COLUMN_JUMP text heights away, or whose text shares no font with the line above or is in
// another direction, starts a new paragraph. Ordinary line spacing is about 1.2 text heights; text set at wider spacing has a gap
// that is its own line pitch, measured over PDF_PITCH_WINDOW lines on either side and over the page among lines of the same size
// and font, so a gap needs to be PDF_PITCH_STRETCH times that pitch as well.
const PDF_PARAGRAPH_GAP = 1.6
const PDF_PARAGRAPH_SIZE_CHANGE = 0.12
const PDF_PITCH_STRETCH = 1.3
const PDF_PITCH_WINDOW = 3
const PDF_COLUMN_JUMP = 10
// Text heights within this share of the smallest in a group are the same kind of text when line pitches are compared. Print one
// point smaller, such as a 9 point footer under 10 point text, is set at its own spacing.
const PDF_PITCH_SIZE_GROUP = 0.04
// Lines whose baselines are more than this many text heights apart are in different parts of the page, such as the body and a
// footer, and their spacing is not compared.
const PDF_REGION_JUMP = 6
// A font that makes up this share of the text of two lines is one they have in common, as when a phrase in bold sits in a sentence.
const PDF_SHARED_FONT = 0.1

/** A run of text on one line of a PDF page and the layout of that text. */
interface PdfSpan {
  value: string
  width: number
  characters: number
  size: number
  baseline: number
  /** Where the run starts along the baseline. */
  start: number
  font: string
  /** The direction of the text, as a unit vector. */
  ux: number
  uy: number
}

interface PdfLine {
  text: string
  spans: PdfSpan[]
}

/** What most of the text of a line has, so that a list number or a mark in the margin does not stand for the whole line. */
interface PdfLayout {
  size: number
  baseline: number
  left: number
  /** The font of most of the text. */
  font: string
  /** The share of the text that is in each font. */
  fonts: ReadonlyMap<string, number>
  x: number
  y: number
}

const newPdfLine = (): PdfLine => ({ text: '', spans: [] })

/** The median of a value over the characters of the line, so that a few large characters, such as a list number, cannot decide it. */
function medianOf(spans: readonly PdfSpan[], read: (span: PdfSpan) => number): number {
  const sorted = [...spans].sort((first, second) => read(first) - read(second))
  const half = sorted.reduce((total, span) => total + span.characters, 0) / 2
  let seen = 0
  for (const span of sorted) {
    seen += span.characters
    if (seen >= half) return read(span)
  }
  return read(sorted[sorted.length - 1])
}

function layoutOf(spans: readonly PdfSpan[]): PdfLayout {
  const counts = new Map<string, number>()
  let font = spans[0].font
  let most = 0
  let total = 0
  let left = Infinity
  let x = 0
  let y = 0
  for (const span of spans) {
    const characters = (counts.get(span.font) ?? 0) + span.characters
    counts.set(span.font, characters)
    total += span.characters
    if (characters > most) {
      font = span.font
      most = characters
    }
    left = Math.min(left, span.start)
    x += span.ux * span.characters
    y += span.uy * span.characters
  }
  const length = Math.hypot(x, y) || 1
  const fonts = new Map([...counts].map(([name, characters]) => [name, characters / (total || 1)] as const))
  return { size: medianOf(spans, span => span.size), baseline: medianOf(spans, span => span.baseline), left, font, fonts, x: x / length, y: y / length }
}

const sameDirection = (before: PdfLayout, after: PdfLayout): boolean => before.x * after.x + before.y * after.y >= 0.8
const sameFlow = (before: PdfLayout, after: PdfLayout): boolean => (
  sameDirection(before, after) && Math.abs(after.size - before.size) <= before.size * PDF_PARAGRAPH_SIZE_CHANGE
)

/** Whether two lines have a font in common. A phrase in bold inside a sentence leaves the font of the rest of the sentence in both. */
function sharesFont(before: PdfLayout, after: PdfLayout): boolean {
  for (const [font, share] of before.fonts) {
    if (share >= PDF_SHARED_FONT && (after.fonts.get(font) ?? 0) >= PDF_SHARED_FONT) return true
  }
  return false
}

/** The distance between two consecutive lines of one run of text, as a multiple of the text height, or nothing for other pairs. */
function ordinaryRatio(before: PdfLayout | undefined, after: PdfLayout | undefined): number | undefined {
  if (!before || !after || !sameFlow(before, after) || !sharesFont(before, after)) return undefined
  const ratio = Math.abs(after.baseline - before.baseline) / before.size
  return ratio >= 0.5 && ratio <= 4 ? ratio : undefined
}

/**
 * The ordinary distance between consecutive lines, from such ratios. The tenth percentile is used, since gaps between paragraphs
 * are wider than the pitch of a paragraph, and an estimate that is too low only brings the rule back to the plain gap. Nothing is
 * returned when there are few pairs.
 */
function tenthPercentile(ratios: number[]): number | undefined {
  if (ratios.length < 3) return undefined
  ratios.sort((first, second) => first - second)
  return ratios[Math.floor((ratios.length - 1) * 0.1)]
}

/**
 * Lines are compared with lines of their own kind: text of a height within PDF_PITCH_SIZE_GROUP of the smallest in its group, in a
 * font, in the same part of the page. Smaller print, such as a footnote, and a footer or a header set apart from the body are set at
 * their own spacing and say nothing about the body, and neither does code in another font. A line is of the kind of each font that
 * makes up a tenth of its text, so that a phrase in bold does not set it apart from the lines around it.
 *
 * Returns the pitch that the gap above a line has to exceed: the smaller of the pitch of lines of its own kind around it, in a
 * window, and over its part of the page.
 */
function pitchModel(layouts: readonly (PdfLayout | undefined)[]): (index: number) => number | undefined {
  const sizes = [...new Set(layouts.flatMap(layout => (layout ? [layout.size] : [])))].sort((first, second) => first - second)
  const groups = new Map<number, number>()
  let group = -1
  let smallest = 0
  for (const size of sizes) {
    if (group < 0 || size > smallest * (1 + PDF_PITCH_SIZE_GROUP)) {
      group += 1
      smallest = size
    }
    groups.set(size, group)
  }
  // A line is compared only with the lines of its own part of the page: a run of lines whose baselines are never more than
  // PDF_REGION_JUMP text heights apart, so that a footer or a header set at another spacing cannot change the pitch of the body.
  const regionAt: number[] = []
  let region = 0
  layouts.forEach((layout, at) => {
    const above = layouts[at - 1]
    if (at > 0 && (!layout || !above || Math.abs(layout.baseline - above.baseline) > PDF_REGION_JUMP * Math.max(layout.size, above.size))) region += 1
    regionAt.push(region)
  })
  const kind = (layout: PdfLayout, font: string, at: number): string => `${regionAt[at]}|${groups.get(layout.size)}|${font}`
  // The kinds of a line: its main font first, then every other font that makes up a tenth of its text.
  const kindsOf = (layout: PdfLayout, at: number): string[] => [
    kind(layout, layout.font, at),
    ...[...layout.fonts]
      .filter(([font, share]) => font !== layout.font && share >= PDF_SHARED_FONT)
      .sort((first, second) => second[1] - first[1])
      .map(([font]) => kind(layout, font, at)),
  ]
  // A pair of lines belongs to the main kind of the line above.
  const ratioAt = layouts.map((layout, at) => (at > 0 ? ordinaryRatio(layouts[at - 1], layout) : undefined))
  const kindAt = layouts.map((_, at) => (at > 0 && layouts[at - 1] ? kind(layouts[at - 1]!, layouts[at - 1]!.font, at - 1) : ''))
  const pools = new Map<string, number[]>()
  ratioAt.forEach((ratio, at) => {
    if (ratio === undefined) return
    const pool = pools.get(kindAt[at])
    if (pool) pool.push(ratio)
    else pools.set(kindAt[at], [ratio])
  })
  const wide = new Map<string, number | undefined>()
  const pageOf = (name: string): number | undefined => {
    if (!wide.has(name)) wide.set(name, tenthPercentile([...(pools.get(name) ?? [])]))
    return wide.get(name)
  }
  return index => {
    const kinds = kindsOf(layouts[index]!, index)
    const ratios: number[] = []
    for (let at = Math.max(1, index - PDF_PITCH_WINDOW); at <= Math.min(layouts.length - 1, index + PDF_PITCH_WINDOW); at += 1) {
      const ratio = ratioAt[at]
      if (ratio !== undefined && kinds.includes(kindAt[at])) ratios.push(ratio)
    }
    const near = tenthPercentile(ratios)
    const page = kinds.map(pageOf).find(pitch => pitch !== undefined)
    return near !== undefined && page !== undefined ? Math.min(near, page) : near ?? page
  }
}

function startsPdfParagraph(before: PdfLayout, after: PdfLayout, pitch: number | undefined): PdfObservation['reason'] | undefined {
  if (!sameDirection(before, after)) return 'direction'
  const size = Math.max(before.size, after.size)
  if (Math.abs(after.baseline - before.baseline) > size * Math.max(PDF_PARAGRAPH_GAP, (pitch ?? 0) * PDF_PITCH_STRETCH)) return 'gap'
  if (Math.abs(after.left - before.left) > size * PDF_COLUMN_JUMP) return 'column'
  if (Math.abs(after.size - before.size) > before.size * PDF_PARAGRAPH_SIZE_CHANGE) return 'size'
  if (!sharesFont(before, after)) return 'font'
}

// An outdent back past a list marker separates a new section from the item.
// Also recognize a section number in the body font followed by a different title font.
function endsPdfListItem(item: string, next: string, before: PdfLayout, after: PdfLayout): PdfObservation['reason'] | undefined {
  if (!/^\s*(?:\d+[.)]|[-•])\s+/u.test(item)) return
  const size = Math.max(before.size, after.size)
  if (before.left - after.left >= size * 1.5) return 'outdent'
  if (before.font !== after.font && (after.fonts.get(after.font) ?? 0) >= 0.75 &&
    /^\s*\d+(?:\.\d+)+\s+\p{Lu}/u.test(next)) return 'heading'
}

// Short lists may have fewer than three line pairs to measure pitch. Only
// relax the gap for a lowercase continuation with a hanging indent or a
// matching gap back to the next list marker. Other layout checks still apply.
function shortListPitch(lines: readonly PdfLine[], layouts: readonly (PdfLayout | undefined)[], index: number) {
  const previous = layouts[index - 1]
  const current = layouts[index]
  const marker = /^\s*(?:\d+[.)]|[-•])\s+/u
  if (!previous || !current || !marker.test(lines[index - 1].text) || !/^\s*\p{Ll}/u.test(lines[index].text)) return
  const gap = ordinaryRatio(previous, current)
  if (!gap || gap <= PDF_PARAGRAPH_GAP || gap > 2.1 || previous.font !== current.font) return
  const indent = (current.left - previous.left) / previous.size
  if (indent >= 0.75 && indent <= 2.5) return gap
  const next = layouts[index + 1]
  if (!next || Math.abs(indent) > 0.2 || !marker.test(lines[index + 1].text) ||
    next.font !== previous.font || Math.abs(next.left - previous.left) > previous.size * 0.2) return
  const secondGap = ordinaryRatio(current, next)
  if (secondGap && Math.abs(gap - secondGap) <= 0.1 &&
    (current.baseline - previous.baseline) * (next.baseline - current.baseline) > 0) return gap
}

type PageObservations = Map<string, PdfObservation | undefined>

// A page may also contain converted tables and fenced samples. Resolve only
// unique pairs after page cleanup so neither can shift an observed line.
function pageObservations(text:string, candidates: PageObservations) {
  const lines=text.split('\n')
  const result:PdfObservation[]=[]
  const found=new Set<string>()
  for (let i=0;i+1<lines.length;i++) {
    if (!pdfItem.test(lines[i])) continue
    const next=lines[i+1] || lines[i+2]
    if (!next) continue
    const pair=lines[i].trim()+'\n'+next.trim()
    const observation=candidates.get(pair)
    if (!observation) continue
    if (found.has(pair)) {candidates.set(pair,undefined);continue}
    found.add(pair)
    if ((observation.reason==='continuous')!==Boolean(lines[i+1])) continue
    observation.line=i+1
    result.push(observation)
  }
  const unique=new Set(candidates.values())
  return result.filter(item=>unique.has(item))
}

function joinPdfLines(lines: readonly PdfLine[], candidates:PageObservations): string {
  const layouts = lines.map(line => (line.spans.length > 0 ? layoutOf(line.spans) : undefined))
  const pitchAt = pitchModel(layouts)
  let text = ''
  lines.forEach((line, index) => {
    const before = layouts[index - 1]
    const after = layouts[index]
    if (index > 0) {
      const boundary = before && after && (startsPdfParagraph(before, after, pitchAt(index) ?? shortListPitch(lines, layouts, index))
        || endsPdfListItem(lines[index - 1].text, line.text, before, after))
      text += boundary ? '\n\n' : '\n'
      const first=lines[index-1].text.trim()
      const next=line.text.trim()
      if (before && after && pdfItem.test(first) && next && !pdfItem.test(next) && !first.includes('\n') && !next.includes('\n')) {
        const pair=first+'\n'+next
        const ratio=(distance:number)=>Math.round(100*distance/before.size)/100
        const reason=boundary ?? 'continuous'
        const item=pdfObservation.safeParse({line:1,reason,indent:ratio(after.left-before.left),
          gap:ratio(Math.abs(after.baseline-before.baseline)),size:ratio(after.size),sameFont:before.font===after.font})
        candidates.set(pair,candidates.has(pair)?undefined:item.data)
      }
    }
    text += line.text
  })
  return text
}

export async function extractPdfText(buffer: Buffer): Promise<ExtractedDocumentResult> {
  if (!hasPdfHeader(buffer)) {
    throw new DocumentExtractError('Document is not a valid PDF file (missing %PDF header).')
  }
  await validatePdfStreams(buffer)

  const { getDocumentProxy } = await loadUnpdf()
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer), {
      useSystemFonts: false,
      disableFontFace: true,
      disableAutoFetch: true,
      disableStream: true,
      stopAtErrors: true,
      isOffscreenCanvasSupported: false,
      verbosity: 0,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/password|encrypt/i.test(message)) {
      throw new DocumentExtractError('Document PDF is encrypted or password-protected and cannot be extracted.')
    }
    throw new DocumentExtractError('Document PDF is malformed or unreadable.')
  }

  try {
    if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1) {
      throw new DocumentExtractError('Document PDF contains no readable pages.')
    }
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new DocumentExtractError(`Document PDF has ${pdf.numPages} pages, exceeding the ${MAX_PDF_PAGES}-page limit.`, 413)
    }

    const hasJsActionPayload = (payload: unknown): boolean => (
      payload instanceof Map
        ? payload.size > 0
        : payload !== null && typeof payload === 'object' && Object.keys(payload).length > 0
    )

    const jsActions = await pdf.getJSActions().catch(() => null)
    if (hasJsActionPayload(jsActions)) {
      throw new DocumentExtractError('Document PDF contains embedded JavaScript actions, which are not supported.')
    }
    const metadata = await pdf.getMetadata().catch(() => null)
    const info = metadata?.info as { IsXFAPresent?: boolean; EncryptFilterName?: string | null } | undefined
    if (info?.IsXFAPresent) {
      throw new DocumentExtractError('Document PDF contains XFA active forms, which are not supported.')
    }
    if (info?.EncryptFilterName) {
      throw new DocumentExtractError('Document PDF is encrypted and cannot be extracted.')
    }

    const segments: ExtractedDocumentSegment[] = []
    let approxChars = 0

    let observationsLeft = 200
    let priorExample: ExampleCarry
    let priorGrid: ReturnType<typeof pdfStepTables>['carry']
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      try {
        const pageJsActions = await page.getJSActions().catch(() => null)
        if (hasJsActionPayload(pageJsActions)) {
          throw new DocumentExtractError('Document PDF contains page-level JavaScript actions, which are not supported.')
        }
        const annotations = await page.getAnnotations().catch(() => [])
        for (const annotation of annotations) {
          const annot = annotation as { actions?: unknown; js?: unknown; unsafeUrl?: unknown } | null
          if (!annot) continue
          if (
            hasJsActionPayload(annot.actions)
            || Boolean(annot.js)
            || (typeof annot.unsafeUrl === 'string' && annot.unsafeUrl.trim() !== '' && !/^\s*(?:https?:|mailto:)/i.test(annot.unsafeUrl))
          ) {
            throw new DocumentExtractError('Document PDF contains unsafe annotation/widget actions, which are not supported.')
          }
        }
        const textContent = await page.getTextContent()
        const lines = [newPdfLine()]
        let prevEndS: number | undefined
        let prevT: number | undefined
        let prevUx: number | undefined
        let prevUy: number | undefined
        let prevEndedWithBreakOrSpace = true
        for (const item of textContent.items) {
          if (!('str' in item)) continue
          const value = item.str
          const transform = Array.isArray(item.transform) ? item.transform : undefined
          const hasTransform = transform !== undefined && transform.length >= 6
            && typeof transform[0] === 'number' && typeof transform[1] === 'number'
            && typeof transform[4] === 'number' && typeof transform[5] === 'number'
          let ux = 1
          let uy = 0
          let s: number | undefined
          let t: number | undefined
          let baselineScale = 0
          if (hasTransform) {
            baselineScale = Math.hypot(transform[0], transform[1])
            if (baselineScale > 0) {
              ux = transform[0] / baselineScale
              uy = transform[1] / baselineScale
            }
            // Project (tx, ty) onto baseline unit vector (ux, uy) and perpendicular (-uy, ux) so rotated text works identically.
            s = transform[4] * ux + transform[5] * uy
            t = -transform[4] * uy + transform[5] * ux
          }
          const fontSize = Math.max(
            typeof item.height === 'number' && item.height > 0 ? item.height : 0,
            baselineScale,
            10,
          )
          if (value) {
            if (
              !prevEndedWithBreakOrSpace
              && s !== undefined && t !== undefined
              && prevEndS !== undefined && prevT !== undefined
              && prevUx !== undefined && prevUy !== undefined
            ) {
              const sameDirection = ux * prevUx + uy * prevUy >= 0.8
              if (!sameDirection || Math.abs(t - prevT) > fontSize * 0.6) {
                lines.push(newPdfLine())
              } else if (!value.startsWith(' ') && s - prevEndS > fontSize * 0.18) {
                lines[lines.length - 1].text += ' '
              }
            }
            const line = lines[lines.length - 1]
            line.text += value
            const characters = value.trim().length
            // The size is the height of the text, which horizontal scaling does not change, and not the scale along the baseline.
            const matrixHeight = hasTransform ? Math.hypot(transform[2], transform[3]) : 0
            const size = typeof item.height === 'number' && item.height > 0 ? item.height : matrixHeight > 0 ? matrixHeight : baselineScale
            if (characters > 0 && s !== undefined && t !== undefined && Number.isFinite(s) && Number.isFinite(t) && size > 0 && Number.isFinite(size)) {
              line.spans.push({ value: value.trim(), width: item.width, characters, size, baseline: t, start: s, font: typeof item.fontName === 'string' ? item.fontName : '', ux, uy })
            }
            prevEndedWithBreakOrSpace = /\s$/.test(value)
            if (s !== undefined && t !== undefined) {
              const width = typeof item.width === 'number' && item.width >= 0 ? item.width : 0
              prevEndS = s + width
              prevT = t
              prevUx = ux
              prevUy = uy
            }
          }
          if (item.hasEOL) {
            lines.push(newPdfLine())
            prevEndedWithBreakOrSpace = true
            prevEndS = undefined
            prevT = undefined
            prevUx = undefined
            prevUy = undefined
          }
        }
        const monoFonts = new Set(Object.entries(textContent.styles)
          .filter(([, style]) => style.fontFamily === 'monospace').map(([name]) => name))
        // Carry only between adjacent plain-text blocks at a page boundary.
        // Keep page numbers in the evidence, outside each page's own fences.
        const visible = lines.filter(line => line.text.trim())
        const pageLabel = 'page ' + pageNumber + ' of ' + pdf.numPages
        const header = visible[0]?.text.trim().toLowerCase() === pageLabel ? visible.shift() : undefined
        const footer = visible.at(-1)?.text.trim().toLowerCase() === pageLabel ? visible.pop() : undefined
        let nextExample: ExampleCarry
        const candidates:PageObservations = new Map()
        const layout = pdfStepTables(lines, part => {
          const body = part.filter(line => line !== header && line !== footer && line.text.trim())
          if (body.length) {
            const incoming = body[0] === visible[0] ? priorExample : undefined
            const outgoing = markExamplePayloads(body, line =>
              line.spans.length > 0 && line.spans.every(span => monoFonts.has(span.font)), incoming)
            if (body.at(-1) === visible.at(-1)) nextExample = outgoing
          }
          return joinPdfLines(part,candidates)
        }, priorGrid)
        priorExample = nextExample
        priorGrid = layout.carry
        const cleaned = sanitizeExtractedText(layout.text)
        if (!cleaned) continue
        const position = `Page ${pageNumber}`
        approxChars += position.length + 3 + cleaned.length + 2
        if (approxChars - 2 > MAX_DOCUMENT_CHARACTERS) {
          throw new DocumentExtractError(
            `Document extracted text exceeds the ${MAX_DOCUMENT_CHARACTERS.toLocaleString('en-US')}-character limit.`,
            413,
          )
        }
        const observations=pageObservations(cleaned,candidates).slice(0,observationsLeft)
        observationsLeft-=observations.length
        segments.push({ position, text: cleaned, ...(observations.length?{observations}:{}) })
      } finally {
        page.cleanup()
      }
    }

    if (segments.length === 0) {
      throw new DocumentExtractError('Document PDF contains no extractable text (scanned image-only PDFs are not supported).')
    }
    return formatAnchoredDocument(segments, 'pdf')
  } catch (error) {
    if (error instanceof DocumentExtractError) throw error
    throw new DocumentExtractError('Document PDF could not be extracted cleanly.')
  } finally {
    await pdf.cleanup(false).catch(() => undefined)
    await pdf.loadingTask?.destroy().catch(() => undefined)
  }
}

export async function extractDocumentText(filename: string, buffer: Buffer): Promise<ExtractedDocumentResult> {
  if (buffer.length === 0) {
    throw new DocumentExtractError('Document file is empty.')
  }
  if (buffer.length > MAX_DOCUMENT_BINARY_BYTES) {
    throw new DocumentExtractError(
      `Document exceeds the ${(MAX_DOCUMENT_BINARY_BYTES / (1024 * 1024)).toFixed(0)} MiB file size limit.`,
      413,
    )
  }
  const lower = filename.trim().toLowerCase()
  if (lower.endsWith('.docx')) return extractDocxText(buffer)
  if (lower.endsWith('.pdf')) return extractPdfText(buffer)
  throw new DocumentExtractError('Only .pdf and .docx binary documents are supported by this extractor.')
}
