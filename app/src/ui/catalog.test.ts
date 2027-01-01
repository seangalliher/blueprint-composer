import { describe, expect, it } from 'vitest'
import { catalogDrawerRequest, catalogEntryIsActive, catalogPage, catalogProcessDocuments, createCatalogRequest, validateCatalogFile, type CatalogUploadResult } from '../components/CatalogPanel'
import type { CatalogEntry } from '../domain/catalog'
import type { EvidenceSource } from '../domain/contracts'

const entries: CatalogEntry[] = Array.from({ length: 104 }, (_, index) => ({
  id: `SYNTHETIC.${String(index + 1).padStart(3, '0')}`,
  title: `Synthetic catalog entry ${index + 1}`,
  parentId: index ? 'SYNTHETIC.001' : null,
  level: 2,
  status: index < 102 ? 'Active' : index === 102 ? 'Deprecated - old' : 'soft DELETED',
  products: [index % 2 ? 'Synthetic product B' : 'Synthetic product A'],
  referenceUrls: ['https://example.invalid/synthetic-reference'],
  row: index + 2,
}))
const catalog: CatalogUploadResult = { entries, issues: [], sheetName: 'Synthetic catalog', sourceKind: 'uploaded-catalog', filename: 'synthetic-catalog.xlsx', mappedColumns: [{ field: 'id', column: 'A', header: 'Process Sequence ID' }, { field: 'title', column: 'B', header: 'Title' }] }
const detail: EvidenceSource = { id: 'source-synthetic-detail', title: 'Synthetic process detail', text: '1. Read the synthetic input.\n2. Refer the result for human review.', kind: 'requirement', provenance: 'synthetic' }

describe('catalog frontend integration', () => {
  it('paginates active entries in groups of 50 and combines search, product, and status filters', () => {
    expect(catalogPage(entries)).toMatchObject({ total: 102, pageIndex: 0, pageCount: 3 })
    expect(catalogPage(entries).entries).toHaveLength(50)
    expect(catalogPage(entries, '', '', 'active', 1).entries[0]).toBe(entries[50])
    expect(catalogPage(entries, '', '', 'active', 99)).toMatchObject({ entries: entries.slice(100, 102), pageIndex: 2 })
    expect(catalogPage(entries, ' synthetic.002 ', 'Synthetic product B', 'status:Active').entries).toEqual([entries[1]])
    expect(catalogPage(entries, 'synthetic.002', 'Synthetic product A').total).toBe(0)
    expect(catalogPage(entries, '', '', 'inactive').entries).toEqual(entries.slice(102))
    expect(catalogPage(entries, '', '', 'all').total).toBe(104)
    expect(catalogPage(entries, 'missing', '', 'all', 8)).toMatchObject({ entries: [], total: 0, pageIndex: 0, pageCount: 1 })
  })

  it('allows inactive rows to be viewed but never selected, including composite and mixed-case statuses', () => {
    expect(catalogEntryIsActive(entries[102])).toBe(false)
    expect(catalogEntryIsActive(entries[103])).toBe(false)
    expect(() => createCatalogRequest(catalog, entries[102])).toThrow('Select an active catalog row.')
    expect(() => createCatalogRequest(catalog, entries[103])).toThrow('Select an active catalog row.')
  })

  it.each(['Inactive','2 - Retired','obsolete','Removed','soft DELETED'])('blocks %s from design intake',status=>{
    const entry={...entries[0],status}
    expect(catalogEntryIsActive(entry)).toBe(false)
    expect(()=>createCatalogRequest({...catalog,entries:[entry]},entry)).toThrow('Select an active catalog row.')
  })

  it('preserves the exact workbook row, mappings, and references without public provenance or invented execution semantics', () => {
    const duplicate = { ...entries[0], title: 'Synthetic duplicate ID on a different row', row: 900 }
    const request = createCatalogRequest({ ...catalog, entries: [...entries, duplicate] }, duplicate)
    expect(request).toMatchObject({ name: duplicate.title, domain: 'Operations' })
    expect(request.documents).toHaveLength(1)
    const source = request.documents[0]
    expect(source).toMatchObject({ kind: 'requirement', provenance: 'user' })
    expect(source.id).toMatch(/^catalog-[A-Za-z0-9-]+$/)
    expect(source.id.length).toBeLessThan(80)
    expect(source.title.length).toBeLessThanOrEqual(160)
    expect(source.title).toContain('row 900')
    expect(source).not.toHaveProperty('url')
    expect(JSON.parse(source.text)).toEqual({ metadataOnly: true, processDetails: 'required', sourceKind: 'uploaded-catalog', filename: catalog.filename, sheetName: catalog.sheetName, locator: `${catalog.filename} / ${catalog.sheetName} / row 900`, mappedColumns: catalog.mappedColumns, entry: duplicate })
    expect(request).not.toHaveProperty('nodes')
    expect(() => createCatalogRequest(catalog, duplicate)).toThrow('Select an active catalog row.')
    expect(JSON.parse(createCatalogRequest(catalog, { ...entries[0], title: 'Not the original title' }).documents[0].text).entry.title).toBe(entries[0].title)
  })

  it('keeps metadata-only drawer inputs empty until a separate nonempty requirement or document is added', () => {
    const request = createCatalogRequest(catalog, entries[0])
    expect(catalogDrawerRequest(request)).toEqual({ ...request, documents: [] })
    expect(request.documents).toHaveLength(1)
    expect(catalogProcessDocuments(request)).toEqual([])
    const blank = { ...request, documents: [...request.documents, { ...detail, text: '  ' }] }
    expect(catalogDrawerRequest(blank).documents).toEqual([])
    const policy = { ...request, documents: [...request.documents, { ...detail, kind: 'policy' as const }] }
    expect(catalogProcessDocuments(policy)).toEqual([])
    const ready = { ...request, documents: [...request.documents, detail] }
    expect(catalogDrawerRequest(ready)).toBe(ready)
    expect(catalogProcessDocuments(ready)).toEqual([detail])
    expect(catalogProcessDocuments({ ...ready, documents: [...request.documents, { ...detail, kind: 'documentation' }] })).toHaveLength(1)
    expect(catalogDrawerRequest({ ...request, documents: [detail] }).documents).toEqual([detail])
    expect(catalogDrawerRequest({ ...request, documents: [] }).documents).toEqual([])
  })

  it('validates .xlsx, macro extensions, empty files, and the exact 5 MiB boundary before upload', () => {
    expect(() => validateCatalogFile({ name: 'synthetic.XLSX', size: 5 * 1024 * 1024 })).not.toThrow()
    expect(() => validateCatalogFile({ name: 'synthetic.xlsx', size: 5 * 1024 * 1024 + 1 })).toThrow('5 MiB')
    expect(() => validateCatalogFile({ name: 'synthetic.xlsm', size: 1 })).toThrow('Macro-enabled')
    expect(() => validateCatalogFile({ name: 'synthetic.xls', size: 1 })).toThrow('.xlsx')
    expect(() => validateCatalogFile({ name: 'synthetic.xlsx', size: 0 })).toThrow('empty')
  })
})