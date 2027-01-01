import { promisify } from 'node:util'
import { crc32, inflateRaw } from 'node:zlib'
import type ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { SaxesParser } from 'saxes'
import { inactiveCatalogStatus, type CatalogEntry, type CatalogParseResult } from '../src/domain/catalog.js'
import { loadExcelJs } from './spreadsheet.js'

export type { CatalogEntry, CatalogParseResult } from '../src/domain/catalog.js'

const MAX_BYTES = 5 * 1024 * 1024
const MAX_ROWS = 15_000
const MAX_COLUMNS = 50
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024
const inflate = promisify(inflateRaw)
const HEADERS = {
  id: ['Process Sequence ID', 'Process sequence ID MS BPC', 'Business process sequence ID', 'ID'],
  parentId: ['Parent ID', 'Parent Process Sequence ID'],
  title: ['Title', 'Name', 'Business process name'],
  level: ['Level'],
  workItemType: ['Work Item Type'],
  products: ['Products', 'Products MS BPC'],
  status: ['Catalog status', 'Catalog status MS BPC'],
  referenceUrls: ['Microsoft references', 'Microsoft references MS BPC'],
} as const

type Field = keyof typeof HEADERS
type Columns = Partial<Record<Field, number>>

export interface CatalogParseOptions {
  sheetName?: string
  headerRow?: number
  columns?: Partial<Record<Field, string>>
}

interface ZipData {
  compressedSize: number
  uncompressedSize: number
  compressedContent: Uint8Array
  compression: { magic: string }
  crc32: number
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (code < 32 || code === 127) return true
  }
  return false
}

function checkRange(reference: string): void {
  const ends = reference.split(':')
  if (ends.length > 2) throw new Error('Catalog contains an invalid cell range.')
  for (const end of ends) {
    const coordinate = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/.exec(end)
    if (!coordinate) throw new Error('Catalog contains an invalid cell coordinate.')
    const column = [...coordinate[1]].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0)
    if (Number(coordinate[2]) > MAX_ROWS || column > MAX_COLUMNS) throw new Error('Catalog exceeds the 15000-row or 50-column worksheet limit (including headers).')
  }
}

async function validateArchive(buffer: Buffer): Promise<string[]> {
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) throw new Error('Catalog must be an unencrypted XLSX ZIP, not a legacy or encrypted Office file.')
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(buffer, { createFolders: false })
  } catch {
    throw new Error('Catalog must be a valid, unencrypted XLSX ZIP archive.')
  }
  const parts = Object.values(zip.files)
  if (parts.length > 256) throw new Error('Catalog ZIP exceeds the 256-part limit.')
  if (!zip.file('[Content_Types].xml') || !zip.file('xl/workbook.xml') || !zip.file('_rels/.rels')) throw new Error('Catalog ZIP is missing required XLSX package parts.')
  let declaredBytes = 0
  let expandedBytes = 0
  let totalRows = 0
  let workbookType = false
  let mergedCells = false
  for (const part of parts) {
    const originalName = part.unsafeOriginalName ?? part.name
    if (originalName !== part.name || originalName.includes('\\') || originalName.includes('\0') || originalName.startsWith('/') || originalName.split('/').some((segment) => segment === '..' || segment === '.')) {
      throw new Error('Catalog ZIP contains an unsafe or normalized part path.')
    }
    if (/vba|macro|activex|(?:^|\/)(?:embeddings|externalLinks)(?:\/|$)/i.test(originalName)) throw new Error('Catalog macros, embedded objects, and external data links are not supported.')
    if (part.dir) continue
    const data = (part as unknown as { _data?: ZipData })._data
    if (!data || !Number.isSafeInteger(data.uncompressedSize) || data.uncompressedSize < 0 || !Number.isSafeInteger(data.compressedSize) || data.compressedSize < 0 || !(data.compressedContent instanceof Uint8Array) || data.compressedContent.byteLength !== data.compressedSize || !['\x00\x00', '\x08\x00'].includes(data.compression?.magic)) {
      throw new Error('Catalog ZIP metadata is unsupported or invalid.')
    }
    declaredBytes += data.uncompressedSize
    if (declaredBytes > MAX_EXPANDED_BYTES) throw new Error('Catalog ZIP exceeds the 32 MiB expanded-size limit.')
    let content: Buffer
    try {
      content = data.compression.magic === '\x00\x00'
        ? Buffer.from(data.compressedContent)
        : await inflate(data.compressedContent, { maxOutputLength: Math.max(1, Math.min(data.uncompressedSize + 1, MAX_EXPANDED_BYTES - expandedBytes + 1)) })
    } catch {
      throw new Error('Catalog ZIP decompression failed or exceeded its declared size limit.')
    }
    expandedBytes += content.length
    if (content.length !== data.uncompressedSize || expandedBytes > MAX_EXPANDED_BYTES) throw new Error('Catalog ZIP expanded size does not match its bounded metadata.')
    if (crc32(content) !== (data.crc32 >>> 0)) throw new Error('Catalog ZIP checksum validation failed.')
    if (!/\.(xml|rels|vml)$/i.test(part.name)) continue
    const parser = new SaxesParser()
    const worksheet = /^xl\/worksheets\/[^/]+\.xml$/.test(part.name)
    let rowCells = 0
    parser.on('doctype', () => { throw new Error('Catalog XML DTDs and entities are not supported.') })
    parser.on('xmldecl', (declaration) => {
      if (declaration.encoding && !/^(utf-?8|us-ascii)$/i.test(declaration.encoding)) throw new Error('Catalog XML must use UTF-8 encoding.')
    })
    parser.on('opentag', (tag) => {
      const name = tag.name.split(':').at(-1)
      const attributes = tag.attributes
      if (part.name === '[Content_Types].xml') {
        const contentType = attributes.ContentType ?? ''
        if (/macro|vba|activex|oleObject|externalLink/i.test(contentType)) throw new Error('Catalog macro-enabled or active-content package types are not supported.')
        if (attributes.PartName === '/xl/workbook.xml' && contentType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml') workbookType = true
      }
      if (/\.rels$/i.test(part.name) && name === 'Relationship') {
        const relationshipType = attributes.Type ?? ''
        if (/externalLink|oleObject|vbaProject|control|attachedTemplate|package$/i.test(relationshipType) || attributes.TargetMode === 'External' && relationshipType !== 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink') {
          throw new Error('Catalog external data relationships and active content are not supported.')
        }
      }
      if (!worksheet) return
      if (name === 'row') {
        totalRows += 1
        rowCells = 0
        if (totalRows > MAX_ROWS || !/^[1-9]\d*$/.test(attributes.r ?? '') || Number(attributes.r) > MAX_ROWS) throw new Error('Catalog exceeds the 15000-row limit or contains an invalid row coordinate.')
      }
      if (name === 'c') {
        rowCells += 1
        if (rowCells > MAX_COLUMNS) throw new Error('Catalog exceeds the 50-column limit.')
        checkRange(attributes.r ?? '')
      }
      if (name === 'col' && (!/^[1-9]\d*$/.test(attributes.max ?? '') || Number(attributes.max) > MAX_COLUMNS)) throw new Error('Catalog exceeds the 50-column formatting limit.')
      if (['dimension', 'mergeCell', 'hyperlink'].includes(name ?? '') && attributes.ref) checkRange(attributes.ref)
      if (name === 'mergeCell') mergedCells = true
    })
    try {
      parser.write(new TextDecoder('utf-8', { fatal: true }).decode(content)).close()
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Catalog ')) throw error
      throw new Error(`Catalog contains invalid XML in ${part.name}.`)
    }
  }
  if (!workbookType) throw new Error('Catalog must declare an ordinary XLSX workbook, not XLSM, XLSB, or a template.')
  return mergedCells ? ['Merged cells are not expanded; each catalog row must supply its own ID and title.'] : []
}

function normalizeHeader(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

function displayValue(cell: ExcelJS.Cell): ExcelJS.CellValue {
  const value = cell.value
  if (value !== null && typeof value === 'object' && 'hyperlink' in value && !('formula' in value) && !('sharedFormula' in value)) return value.text
  return value
}

function cellText(cell: ExcelJS.Cell, issues: string[], field: string): string {
  const value = displayValue(cell)
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'object') {
    if ('formula' in value || 'sharedFormula' in value) {
      issues.push(`Row ${cell.row}: formula in ${field} ignored, including its cached result.`)
      return ''
    }
    if ('richText' in value) return value.richText.map((part) => part.text).join('').trim()
  }
  issues.push(`Row ${cell.row}: unsupported ${field} cell ignored.`)
  return ''
}

function identifier(cell: ExcelJS.Cell, issues: string[], field: string): string {
  const value = displayValue(cell)
  if (typeof value !== 'number') {
    const text = cellText(cell, issues, field)
    if (text.length > 256 || hasControlCharacters(text)) {
      issues.push(`Row ${cell.row}: ${field} exceeds 256 characters or contains control characters; identifier omitted.`)
      return ''
    }
    return text
  }
  const format = cell.numFmt || 'General'
  if (Number.isSafeInteger(value) && value >= 0 && value < 1e15) {
    if (format === 'General' || format === '@') return String(value)
    if (/^0{1,15}$/.test(format)) return String(value).padStart(format.length, '0')
  }
  const fixedFormat = /^(0{1,15})\.(0{1,12})$/.exec(format)
  if (fixedFormat && Number.isFinite(value) && value >= 0 && value < 1e15) {
    const formatted = value.toFixed(fixedFormat[2].length)
    const [whole, fraction] = formatted.split('.')
    if (Number(formatted) === value && whole.length + fraction.length <= 15) {
      return `${whole.padStart(fixedFormat[1].length, '0')}.${fraction}`
    }
  }
  issues.push(`Row ${cell.row}: ambiguous numeric ${field} or number format; store the identifier as text. Row data was not guessed.`)
  return ''
}

function headerColumns(sheet: ExcelJS.Worksheet, row: number, options: CatalogParseOptions): { columns: Columns, problems: string[], titleColumns: { column: number; level: number }[] } {
  const columns: Columns = {}
  const problems: string[] = []
  const labels: string[] = []
  const titleColumns: { column: number; level: number }[] = []
  sheet.getRow(row).eachCell((cell, column) => {
    labels[column] = normalizeHeader(cellText(cell, problems, 'header'))
  })
  for (const field of Object.keys(HEADERS) as Field[]) {
    const override = options.columns?.[field]
    const aliases = override === undefined ? HEADERS[field].map(normalizeHeader).filter(alias => !(field === 'id' && alias === 'id' && labels.includes('process sequence id ms bpc'))) : [normalizeHeader(override)]
    const matches: number[] = []
    labels.forEach((label, column) => { if (label && aliases.includes(label)) matches.push(column) })
    if (field === 'title' && override === undefined && matches.length === 0) {
      labels.forEach((label, column) => {
        const numbered = /^title ([1-7])$/.exec(label)
        if (numbered) titleColumns.push({ column, level: Number(numbered[1]) })
      })
      if (titleColumns.length) {
        if (new Set(titleColumns.map(title => title.level)).size !== titleColumns.length) problems.push('Ambiguous numbered title headers.')
        columns.title = titleColumns[0].column
        continue
      }
    }
    if (matches.length > 1) problems.push(`Ambiguous ${field} headers in columns ${matches.join(', ')}.`)
    if (matches.length >= 1) columns[field] = matches[0]
    if (matches.length === 0 && (field === 'id' || field === 'title' || override !== undefined)) {
      problems.push(`Missing ${field} header. Expected ${aliases.join(' / ')}.`)
    }
  }
  const assigned = new Map<number, Field>()
  for (const [field, column] of Object.entries(columns) as [Field, number][]) {
    const existing = assigned.get(column)
    if (existing) problems.push(`Column ${column} cannot map to both ${existing} and ${field}.`)
    assigned.set(column, field)
  }
  return { columns, problems, titleColumns }
}

function references(cell: ExcelJS.Cell, issues: string[]): string[] {
  const text = cellText(cell, issues, 'Microsoft references')
  const value = cell.value
  const candidates = typeof value === 'object' && value !== null && 'hyperlink' in value
    ? [value.hyperlink]
    : text.split(/[\s;|]+/).filter(Boolean)
  const urls = new Set<string>()
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate)
      if (!/^https?:\/\//i.test(candidate) || hasControlCharacters(candidate) || candidate.includes(' ') || candidate.includes('\\') || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsafe URL')
      urls.add(url.href)
    } catch {
      issues.push(`Row ${cell.row}: non-HTTP(S), credential-bearing, or invalid reference URL omitted.`)
    }
  }
  return [...urls]
}

export async function parseCatalogWorkbook(buffer: Buffer, options: CatalogParseOptions = {}): Promise<CatalogParseResult> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_BYTES) throw new Error('Catalog XLSX must be a nonempty Buffer of at most 5 MiB.')
  const input = Buffer.from(buffer)
  const headerRow = options.headerRow ?? 1
  if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > MAX_ROWS) throw new Error('Catalog headerRow must be between 1 and 15000.')
  for (const value of Object.values(options.columns ?? {})) {
    if (typeof value !== 'string' || !normalizeHeader(value)) throw new Error('Catalog column overrides must be nonempty header names.')
  }
  const issues = await validateArchive(input)
  const Excel = await loadExcelJs()
  const workbook = new Excel.Workbook()
  try {
    const workbookData = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
    await workbook.xlsx.load(workbookData, { ignoreNodes: ['mergeCells', 'conditionalFormatting', 'dataValidations', 'drawing', 'picture', 'extLst'] })
  } catch {
    throw new Error('Catalog must be a valid, unencrypted XLSX workbook.')
  }
  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > MAX_ROWS || sheet.columnCount > MAX_COLUMNS) throw new Error('Catalog exceeds the 15000-row or 50-column worksheet limit (including headers).')
  }
  const candidates = options.sheetName === undefined
    ? workbook.worksheets.filter((sheet) => {
      const { columns } = headerColumns(sheet, headerRow, options)
      return columns.id !== undefined && columns.title !== undefined
    })
    : workbook.worksheets.filter((sheet) => sheet.name === options.sheetName)
  if (candidates.length !== 1) {
    const detail = workbook.worksheets.map((sheet) => `${sheet.name}: ${headerColumns(sheet, headerRow, options).problems.join(' ')}`).join(' ')
    throw new Error(`Catalog header mapping failed: expected one matching worksheet, found ${candidates.length}. Set sheetName/headerRow/columns explicitly. ${detail}`)
  }
  const sheet = candidates[0]
  const { columns, problems, titleColumns } = headerColumns(sheet, headerRow, options)
  if (problems.length) throw new Error(`Catalog header mapping failed on ${sheet.name}: ${problems.join(' ')}`)
  let entries: CatalogEntry[] = []
  const parents = new Map<number, string | null>()
  const textAt = (row: ExcelJS.Row, field: Field): string => columns[field] === undefined ? '' : cellText(row.getCell(columns[field]), issues, field)
  for (let rowNumber = headerRow + 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber)
    if (!row.hasValues) continue
    const id = identifier(row.getCell(columns.id!), issues, 'id')
    const titles = titleColumns.map(title => ({ ...title, text: cellText(row.getCell(title.column), issues, 'numbered title') })).filter(title => title.text)
    if (titleColumns.length && titles.length !== 1) {
      issues.push(`Row ${rowNumber}: expected one populated numbered title; ambiguous or empty hierarchy row omitted.`)
      parents.clear()
      continue
    }
    const title = titleColumns.length ? titles[0].text : textAt(row, 'title')
    if (!id || !title) {
      issues.push(`Row ${rowNumber}: missing or unsupported ID/title; row omitted.`)
      if (titleColumns.length) {
        for (const level of parents.keys()) if (level >= titles[0].level) parents.delete(level)
        parents.set(titles[0].level, null)
      }
      continue
    }
    let parentId = columns.parentId === undefined ? null : identifier(row.getCell(columns.parentId), issues, 'parentId') || null
    if (titleColumns.length) {
      const titleLevel = titles[0].level
      for (const level of parents.keys()) if (level >= titleLevel) parents.delete(level)
      if (columns.parentId === undefined) {
        const ancestor = [...parents.entries()].sort((left, right) => right[0] - left[0])[0]
        parentId = ancestor?.[1] ?? null
        if (ancestor && parentId === null) issues.push(`Row ${rowNumber}: inferred parent is unknown because the preceding parent row has no usable ID.`)
      }
      parents.set(titleLevel, id)
    }
    const levelText = textAt(row, 'level')
    const level = columns.level === undefined && titleColumns.length ? titles[0].level : /^\d+$/.test(levelText) && Number.isSafeInteger(Number(levelText)) ? Number(levelText) : null
    if (levelText && level === null) issues.push(`Row ${rowNumber}: invalid Level; numeric level left unknown.`)
    const status = textAt(row, 'status')
    if (inactiveCatalogStatus(status)) issues.push(`Row ${rowNumber}: ${status} catalog entry retained as inactive metadata.`)
    entries.push({
      id, parentId, level, title,
      products: [...new Set(textAt(row, 'products').split(/[;,|\r\n]+/).map((product) => product.trim()).filter(Boolean))],
      status,
      referenceUrls: columns.referenceUrls === undefined ? [] : references(row.getCell(columns.referenceUrls), issues),
      row: rowNumber,
    })
  }
  const idRows = new Map<string, number[]>()
  for (const entry of entries) {
    const rows = idRows.get(entry.id) ?? []
    rows.push(entry.row)
    idRows.set(entry.id, rows)
  }
  const duplicateIds:string[]=[]
  for (const [id, rows] of idRows) {
    if(rows.length>1)duplicateIds.push(id)
    if (rows.length > 1) issues.push(`Duplicate ID "${id}" at rows ${rows.join(', ')}; all occurrences omitted to avoid an ambiguous identity.`)
  }
  entries = entries.filter((entry) => idRows.get(entry.id)!.length === 1)
  const ids = new Set(entries.map((entry) => entry.id))
  let inferred = false
  for (const entry of entries) {
    if (columns.parentId === undefined && !titleColumns.length && entry.id.split('.').every(Boolean)) {
      let separator = entry.id.lastIndexOf('.')
      while (separator > 0) {
        const prefix = entry.id.slice(0, separator)
        if (ids.has(prefix)) {
          entry.parentId = prefix
          inferred = true
          break
        }
        separator = prefix.lastIndexOf('.')
      }
    }
    if (entry.parentId && (!ids.has(entry.parentId) || entry.parentId === entry.id)) issues.push(`Row ${entry.row}: ${columns.parentId === undefined ? 'inferred' : 'explicit'} parent "${entry.parentId}" is ${idRows.get(entry.parentId)?.length && idRows.get(entry.parentId)!.length > 1 ? 'ambiguous because duplicate parent rows were omitted' : 'missing or self-referential'}; relationship retained for review.`)
  }
  if (inferred) issues.push('hierarchy inferred from existing literal dotted ID prefixes; this is classification metadata, not execution order or workflow edges.')
  if (titleColumns.length) issues.push('Numbered Title columns supply indentation levels; parent membership is inferred from preceding shallower rows, not execution order or workflow edges. Ambiguous rows break the inferred chain.')
  if (columns.workItemType !== undefined) issues.push('Work Item Type is not converted into a numeric Level; no levels are inferred from ID segments.')
  if (!entries.length) issues.push('No usable catalog entries found.')
  return { entries, ...(duplicateIds.length ? { duplicateIds } : {}), issues, sheetName: sheet.name, sourceKind: 'uploaded-catalog' }
}