import { inactiveCatalogStatus, type CatalogEntry, type CatalogParseResult } from '../domain/catalog'
import type { EvidenceSource, GenerationRequest } from '../domain/contracts'

export interface CatalogUploadResult extends CatalogParseResult {
  filename: string
  mappedColumns: { field: string; column: string; header: string }[]
}

export function catalogEntryIsActive(entry: CatalogEntry) {
  return !inactiveCatalogStatus(entry.status)
}

export function catalogPage(entries: CatalogEntry[], search = '', product = '', status = 'active', page = 0) {
  const query = search.trim().toLowerCase()
  const matches = entries.filter(entry => {
    const matchesStatus = status === 'all' || (status === 'active' ? catalogEntryIsActive(entry) : status === 'inactive' ? !catalogEntryIsActive(entry) : entry.status === status.slice('status:'.length))
    return matchesStatus && (!product || entry.products.includes(product)) && `${entry.id} ${entry.title} ${entry.products.join(' ')} ${entry.status}`.toLowerCase().includes(query)
  })
  const pageCount = Math.max(1, Math.ceil(matches.length / 50))
  const pageIndex = Math.min(Math.max(0, page), pageCount - 1)
  return { entries: matches.slice(pageIndex * 50, (pageIndex + 1) * 50), total: matches.length, pageIndex, pageCount }
}

export function isCatalogMetadata(source: EvidenceSource) {
  return source.id.startsWith('catalog-')
}

export function catalogProcessDocuments(request: GenerationRequest) {
  return request.documents.filter(source => !isCatalogMetadata(source) && ['requirement', 'documentation'].includes(source.kind) && source.text.trim())
}

export function catalogDrawerRequest(request: GenerationRequest): GenerationRequest {
  return request.documents.some(isCatalogMetadata) && !catalogProcessDocuments(request).length ? { ...request, documents: [] } : request
}

export function createCatalogRequest(catalog: CatalogUploadResult, selected: CatalogEntry): GenerationRequest {
  const entry = catalog.entries.find(candidate => candidate.row === selected.row && candidate.id === selected.id)
  if (!entry || !catalogEntryIsActive(entry)) throw new Error('Select an active catalog row.')
  const locator = `${catalog.filename} / ${catalog.sheetName} / row ${entry.row}`
  const text = JSON.stringify({
    metadataOnly: true,
    processDetails: 'required',
    sourceKind: catalog.sourceKind,
    filename: catalog.filename,
    sheetName: catalog.sheetName,
    locator,
    mappedColumns: catalog.mappedColumns,
    entry,
  }, null, 2)
  if (text.length > 200_000) throw new Error('This row exceeds the source document limit of 200,000 characters.')
  const source: EvidenceSource = {
    id: `catalog-${crypto.randomUUID()}`,
    title: `${`Metadata only: ${entry.id} / ${entry.title}`.slice(0, 70)} / ${catalog.sheetName} row ${entry.row} / ${catalog.filename.slice(0, 32)}`.slice(0, 160),
    text,
    kind: 'requirement',
    provenance: 'user',
  }
  return { name: entry.title.slice(0, 160), domain: 'Operations', documents: [source] }
}

export function validateCatalogFile(file: Pick<File, 'name' | 'size'>) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Choose an .xlsx workbook. Macro-enabled files are not supported.')
  if (file.size > 5 * 1024 * 1024) throw new Error('The maximum workbook size is 5 MiB.')
  if (!file.size) throw new Error('The workbook is empty.')
}
