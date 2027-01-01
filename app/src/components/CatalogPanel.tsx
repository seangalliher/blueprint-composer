/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, CircleAlert, FileSpreadsheet, LoaderCircle, Search, Upload } from 'lucide-react'
import type { CatalogEntry } from '../domain/catalog'
import type { GenerationRequest } from '../domain/contracts'
import { Badge, IconButton, Modal } from '../ui/Controls'
import { catalogEntryIsActive, catalogPage, createCatalogRequest, validateCatalogFile, type CatalogUploadResult } from '../ui/catalog-panel-helpers'
import { errorMessage, requestJson } from '../ui/workbench'

export { catalogDrawerRequest, catalogEntryIsActive, catalogPage, catalogProcessDocuments, createCatalogRequest, isCatalogMetadata, validateCatalogFile, type CatalogUploadResult } from '../ui/catalog-panel-helpers'

export async function uploadCatalog(file: File, signal: AbortSignal) {
  validateCatalogFile(file)
  const workbookBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => reader.abort()
    signal.addEventListener('abort', abort, { once: true })
    reader.onloadend = () => signal.removeEventListener('abort', abort)
    reader.onerror = () => reject(new Error('The workbook could not be read. Choose it again.'))
    reader.onabort = () => reject(new DOMException('Upload cancelled.', 'AbortError'))
    reader.onload = () => {
      if (typeof reader.result !== 'string') reject(new Error('The workbook could not be read.'))
      else resolve(reader.result.slice(reader.result.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
    if (signal.aborted) reader.abort()
  })
  return requestJson<CatalogUploadResult>('/api/catalog', { method: 'POST', body: JSON.stringify({ filename: file.name, workbookBase64 }), signal })
}

export function CatalogPanel({ catalog, onCatalogChange, onSelect, onClose }: {
  catalog: CatalogUploadResult | null
  onCatalogChange: (catalog: CatalogUploadResult | null) => void
  onSelect: (request: GenerationRequest) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const [product, setProduct] = useState('')
  const [status, setStatus] = useState('active')
  const [page, setPage] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const uploadController = useRef<AbortController | null>(null)
  useEffect(() => () => uploadController.current?.abort(), [])
  useEffect(() => {
    const dialog = input.current?.closest('dialog')
    if (!dialog) return
    const keepFocus = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), select:not(:disabled), summary, [tabindex="0"]')].filter(element => element.getClientRects().length > 0)
      const first = controls[0]
      const last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus() }
    }
    dialog.addEventListener('keydown', keepFocus)
    return () => dialog.removeEventListener('keydown', keepFocus)
  }, [])
  const entries = catalog?.entries ?? []
  const products = [...new Set(entries.flatMap(entry => entry.products))].sort()
  const statuses = [...new Set(entries.map(entry => entry.status))].sort()
  const result = catalogPage(entries, search, product, status, page)

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    uploadController.current?.abort()
    const controller = new AbortController()
    uploadController.current = controller
    setError(null)
    setPending(true)
    onCatalogChange(null)
    try {
      const imported = await uploadCatalog(file, controller.signal)
      if (controller.signal.aborted) return
      onCatalogChange(imported)
      setSearch('')
      setProduct('')
      setStatus('active')
      setPage(0)
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure))
    } finally {
      if (!controller.signal.aborted) setPending(false)
    }
  }

  function select(entry: CatalogEntry) {
    try { if (catalog && !pending) onSelect(createCatalogRequest(catalog, entry)) }
    catch (failure) { setError(errorMessage(failure)) }
  }

  return (
    <Modal title="Import catalog" titleId="catalog-title" className="catalog-panel" onClose={onClose}>
      <div className="catalog-body">
        <section className="catalog-upload" aria-label="Catalog workbook">
          <FileSpreadsheet size={23} aria-hidden="true" />
          <div><strong>{catalog?.filename ?? 'Catalog workbook'}</strong><p className="field-hint">.xlsx / Maximum 5 MiB / No macros</p></div>
          <button className="button button-secondary" onClick={() => input.current?.click()} disabled={pending}>{pending ? <LoaderCircle size={16} className="spin" /> : <Upload size={16} />}<span>{catalog ? 'Replace workbook' : 'Choose workbook'}</span></button>
          <input ref={input} className="sr-only" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Upload catalog workbook" tabIndex={-1} disabled={pending} onChange={event => void upload(event)} />
        </section>
        {pending && <p className="catalog-pending icon-line" role="status"><LoaderCircle size={16} className="spin" />Uploading and parsing workbook</p>}
        {error && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
        {catalog && <>
          <div className="catalog-summary"><span>{catalog.sheetName} / {entries.length.toLocaleString()} entries</span><Badge>Metadata only</Badge><span className="field-hint">Process details required</span></div>
          <details className="catalog-mappings"><summary>Mapped headers <span className="count">{catalog.mappedColumns.length}</span></summary><dl>{catalog.mappedColumns.map((mapping, index) => <div key={`${mapping.column}-${index}`}><dt>{mapping.field}</dt><dd><span className="mono">{mapping.column}</span> / {mapping.header}</dd></div>)}</dl></details>
          <details className="catalog-issues" open={catalog.issues.length > 0}><summary>Parser issues <span className="count">{catalog.issues.length}</span></summary>{catalog.issues.length ? <ul>{catalog.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul> : <p className="field-hint">No parser issues.</p>}</details>
          <div className="catalog-filters">
            <label className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search catalog entries" placeholder="Search catalog" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} /></label>
            <label className="field">Product<select value={product} aria-label="Filter catalog by product" onChange={event => { setProduct(event.target.value); setPage(0) }}><option value="">All products</option>{products.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
            <label className="field">Status<select value={status} aria-label="Filter catalog by status" onChange={event => { setStatus(event.target.value); setPage(0) }}><option value="active">Active only</option><option value="all">All statuses</option><option value="inactive">Inactive only</option>{statuses.map(item => <option key={item} value={`status:${item}`}>{item || 'Unspecified'}</option>)}</select></label>
          </div>
          <table className="catalog-table"><caption className="sr-only">Catalog entries</caption><colgroup><col className="catalog-id-column" /><col /><col className="catalog-level-column" /><col className="catalog-status-column" /></colgroup><thead><tr><th scope="col">ID</th><th scope="col">Title</th><th scope="col">Level</th><th scope="col">Status</th></tr></thead><tbody>{result.entries.map(entry => <tr key={entry.row} className={catalogEntryIsActive(entry) ? '' : 'catalog-inactive'}>
            <td className="mono">{entry.id}</td>
            <td><button className="catalog-select text-button" onClick={() => select(entry)} disabled={!catalogEntryIsActive(entry)} aria-label={`Select ${entry.id}: ${entry.title}`}><span>{entry.title}</span><ArrowRight size={14} aria-hidden="true" /></button><small className="catalog-row-locator">{catalog.sheetName} / row {entry.row}</small><details className="catalog-row-metadata"><summary>Row metadata</summary><dl><dt>Workbook</dt><dd>{catalog.filename}</dd><dt>Parent ID</dt><dd>{entry.parentId ?? 'Not supplied'}</dd><dt>Products</dt><dd>{entry.products.join(', ') || 'Not supplied'}</dd><dt>References</dt><dd>{entry.referenceUrls.length ? entry.referenceUrls.map((reference, index) => <span key={index}>{reference}</span>) : 'Not supplied'}</dd></dl></details></td>
            <td>{entry.level ?? 'Unspecified'}</td><td>{entry.status || 'Unspecified'}{!catalogEntryIsActive(entry) && <small>Not selectable</small>}</td>
          </tr>)}</tbody></table>
          {!result.total && <p className="catalog-empty" role="status">No matching catalog entries.</p>}
        </>}
      </div>
      <footer className="modal-footer catalog-pagination"><span role="status">{catalog ? `${result.total ? result.pageIndex * 50 + 1 : 0}-${Math.min((result.pageIndex + 1) * 50, result.total)} of ${result.total.toLocaleString()}` : 'No workbook loaded'}</span><div className="tool-group"><IconButton label="Previous catalog page" disabled={!catalog || pending || result.pageIndex === 0} onClick={() => setPage(result.pageIndex - 1)}><ChevronLeft size={17} /></IconButton><span className="mono">{result.pageIndex + 1} / {result.pageCount}</span><IconButton label="Next catalog page" disabled={!catalog || pending || result.pageIndex + 1 >= result.pageCount} onClick={() => setPage(result.pageIndex + 1)}><ChevronRight size={17} /></IconButton></div></footer>
    </Modal>
  )
}