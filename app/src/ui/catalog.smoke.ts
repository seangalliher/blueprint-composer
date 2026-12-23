import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import ExcelJS from 'exceljs'
import { expect } from '@playwright/test'
import { chromium, type Page } from 'playwright-core'
import type { CatalogUploadResult } from '../components/CatalogPanel'
import type { Blueprint, BootstrapData } from '../domain/contracts'

const frontend = process.env.PBC_CATALOG_FRONTEND ?? 'http://127.0.0.1:5177'
const api = process.env.PBC_CATALOG_API ?? 'http://127.0.0.1:4174'
for (const address of [frontend, api]) {
  const url = new URL(address)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.port === '9223') throw new Error('Catalog smoke testing requires the existing local app endpoints, not a debug browser or external service.')
}
const runId = new Date().toISOString().replace(/[:.]/g, '-')
const artifacts = fileURLToPath(new URL(`../../test-results/catalog-live/${runId}/`, import.meta.url))
await mkdir(artifacts, { recursive: true })
const checks: string[] = []
const requests: { method: string; path: string; status: number }[] = []
const forbiddenRequests: string[] = []
const pageErrors: string[] = []
const layouts: unknown[] = []
const pendingObservations: unknown[] = []
const screenshots: string[] = []
const steps = ['Read synthetic intake.', 'Compare synthetic records.', 'Refer the synthetic recommendation for human review.']
const detailText = steps.map((step, index) => `${index + 1}. ${step}`).join('\n')
const workbook = new ExcelJS.Workbook()
workbook.creator = 'Synthetic frontend test; not an official catalog'
const sheet = workbook.addWorksheet('Synthetic Catalog')
sheet.addRow(['Process Sequence ID', 'Title', 'Level', 'Products', 'Catalog Status', 'Parent ID', 'Microsoft References'])
sheet.addRow(['99.10', 'Synthetic catalog root', 2, 'Synthetic Product A', 'Active', '', 'https://example.invalid/synthetic/root'])
for (let index = 1; index <= 101; index += 1) {
  const suffix = String(index).padStart(3, '0')
  sheet.addRow([`99.10.${suffix}`, `Synthetic intake entry ${suffix}`, 3, index % 2 ? 'Synthetic Product B' : 'Synthetic Product A', 'Active', '99.10', { text: 'Synthetic reference only', hyperlink: `https://example.invalid/synthetic/${suffix}` }])
}
sheet.addRow(['99.10.102', 'Synthetic retired intake entry', 3, 'Synthetic Product A', 'Deprecated - retained for history', '99.10'])
sheet.addRow(['99.10.103', 'Synthetic deleted intake entry', 3, 'Synthetic Product B', 'Deleted - archived', '99.10'])
sheet.addRow(['99.10.104', '', 3, 'Synthetic Product A', 'Active', '99.10'])
sheet.addRow(['', 'Synthetic row without an ID', 3, 'Synthetic Product A', 'Active', '99.10'])
const workbookBytes = Buffer.from(await workbook.xlsx.writeBuffer())
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const audit = await browser.newContext()
let original: BootstrapData | undefined
let failure: unknown

async function bootstrap() {
  const response = await audit.request.get(`${api}/api/bootstrap`)
  requests.push({ method: 'GET', path: '/api/bootstrap', status: response.status() })
  expect(response.status()).toBe(200)
  return await response.json() as BootstrapData
}

async function chooseWorkbook(page: Page, name: string, buffer: Buffer) {
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('dialog', { name: 'Import catalog', exact: true }).getByRole('button', { name: /^(Choose|Replace) workbook$/ }).click(),
  ])
  await picker.setFiles({ name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer })
}

async function screenshot(page: Page, name: string) {
  const layout = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!
    const bounds = dialog.getBoundingClientRect()
    const regions = Array.from(dialog.querySelector('.modal-inner')!.children).map(element => element.getBoundingClientRect())
    const overlaps = regions.slice(1).some((region, index) => region.top < regions[index].bottom - 1)
    const clippedControls = Array.from(dialog.querySelectorAll<HTMLElement>('button, input:not([type="file"]), select, textarea, th, td')).filter(element => {
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || element.scrollWidth > element.clientWidth + 1)
    }).map(element => element.getAttribute('aria-label') ?? element.textContent?.trim())
    return { width: window.innerWidth, documentWidth: document.documentElement.scrollWidth, dialog: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom }, height: window.innerHeight, overlaps, clippedControls }
  })
  layouts.push({ name, ...layout })
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.width)
  expect(layout.dialog.left).toBeGreaterThanOrEqual(0)
  expect(layout.dialog.right).toBeLessThanOrEqual(layout.width)
  expect(layout.dialog.top).toBeGreaterThanOrEqual(0)
  expect(layout.dialog.bottom).toBeLessThanOrEqual(layout.height)
  expect(layout.overlaps).toBe(false)
  expect(layout.clippedControls).toEqual([])
  await page.screenshot({ path: join(artifacts, name) })
  screenshots.push(name)
}

try {
  original = await bootstrap()
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const label = `${viewport.width}x${viewport.height}`
    const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', acceptDownloads: true })
    const page = await context.newPage()
    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('request', request => {
      const url = new URL(request.url())
      if (![frontend, api].includes(url.origin) || (url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method()) && url.pathname !== '/api/catalog')) forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
    })
    page.on('response', response => {
      const path = new URL(response.url()).pathname
      if (path.startsWith('/api/')) requests.push({ method: response.request().method(), path, status: response.status() })
    })
    await page.goto(`${frontend}/?theme=light`, { waitUntil: 'networkidle' })
    await expect(page.locator('.workspace-scope')).toHaveText('Server workspace')
    if (!await page.getByRole('button', { name: 'Import catalog', exact: true }).isVisible()) await page.getByRole('button', { name: 'Show model library', exact: true }).click()
    await page.getByRole('button', { name: 'Import catalog', exact: true }).click()
    const catalogDialog = page.getByRole('dialog', { name: 'Import catalog', exact: true })
    await expect(catalogDialog).toBeVisible()
    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.press(index % 2 ? 'Tab' : 'Shift+Tab')
      expect(await page.evaluate(() => document.querySelector('dialog[open]')!.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(catalogDialog).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Import catalog', exact: true })).toBeFocused()
    await page.getByRole('button', { name: 'Import catalog', exact: true }).click()
    checks.push(`${label}: accessible modal, keyboard containment, Escape, and restored focus`)

    const beforeInvalid = requests.filter(request => request.path === '/api/catalog').length
    await chooseWorkbook(page, 'synthetic-macro.xlsm', Buffer.from('Synthetic extension validation'))
    await expect(catalogDialog.getByRole('alert')).toContainText('Macro-enabled files are not supported')
    await chooseWorkbook(page, 'synthetic-oversize.xlsx', Buffer.alloc(5 * 1024 * 1024 + 1))
    await expect(catalogDialog.getByRole('alert')).toContainText('5 MiB')
    await chooseWorkbook(page, 'synthetic-empty.xlsx', Buffer.alloc(0))
    await expect(catalogDialog.getByRole('alert')).toContainText('empty')
    expect(requests.filter(request => request.path === '/api/catalog')).toHaveLength(beforeInvalid)
    checks.push(`${label}: macro extension, oversized, and empty files rejected before HTTP upload`)

    const corruptResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/catalog' && response.request().method() === 'POST')
    await chooseWorkbook(page, 'synthetic-corrupt.xlsx', Buffer.from('Synthetic non-Excel payload'))
    const rejected = await corruptResponse
    expect(rejected.ok()).toBe(false)
    const parseFailure = await rejected.json() as { error: string; code: string }
    expect(parseFailure.code).toBe('CATALOG_PARSE_FAILED')
    await expect(catalogDialog.getByRole('alert')).toContainText(parseFailure.error)
    await expect(catalogDialog.getByRole('button', { name: 'Choose workbook', exact: true })).toBeEnabled()
    checks.push(`${label}: real parser HTTP failure shown with retryable picker`)

    await page.evaluate(() => {
      const observations: { text: string | null; pickerDisabled: boolean }[] = []
      Object.assign(window, { catalogUploadObservations: observations })
      new MutationObserver(() => {
        const message = document.querySelector('.catalog-pending')
        const picker = document.querySelector<HTMLInputElement>('input[aria-label="Upload catalog workbook"]')
        if (message && picker) observations.push({ text: message.textContent, pickerDisabled: picker.disabled })
      }).observe(document.body, { childList: true, subtree: true, attributes: true })
    })
    const uploadResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/catalog' && response.request().method() === 'POST')
    await chooseWorkbook(page, 'synthetic-catalog.xlsx', workbookBytes)
    const uploaded = await uploadResponse
    expect(uploaded.status()).toBe(200)
    expect(uploaded.request().postDataJSON()).toEqual({ filename: 'synthetic-catalog.xlsx', workbookBase64: workbookBytes.toString('base64') })
    const imported = await uploaded.json() as CatalogUploadResult
    expect(imported).toMatchObject({ filename: 'synthetic-catalog.xlsx', sheetName: 'Synthetic Catalog', sourceKind: 'uploaded-catalog' })
    expect(imported.entries).toHaveLength(104)
    expect(imported.issues.length).toBeGreaterThan(0)
    const pending = await page.evaluate(() => (window as unknown as { catalogUploadObservations: { text: string; pickerDisabled: boolean }[] }).catalogUploadObservations)
    expect(pending.some(observation => observation.text === 'Uploading and parsing workbook' && observation.pickerDisabled)).toBe(true)
    pendingObservations.push({ viewport, observations: pending })
    await expect(catalogDialog.locator('.catalog-pending')).toHaveCount(0)
    await expect(catalogDialog.locator('.catalog-table tbody tr')).toHaveCount(50)
    await expect(catalogDialog.locator('.catalog-pagination')).toContainText('1-50 of 102')
    await catalogDialog.locator('.catalog-mappings summary').click()
    for (const mapping of imported.mappedColumns) await expect(catalogDialog.locator('.catalog-mappings')).toContainText(`${mapping.column} / ${mapping.header}`)
    for (const issue of imported.issues) await expect(catalogDialog.locator('.catalog-issues')).toContainText(issue)
    await screenshot(page, `synthetic-catalog-${viewport.width}.png`)
    await catalogDialog.locator('.catalog-mappings summary').click()
    checks.push(`${label}: actual picker upload, canonical base64, observed pending state, parsed rows, issues, and mapped headers`)

    await catalogDialog.getByRole('button', { name: 'Next catalog page', exact: true }).click()
    await expect(catalogDialog.locator('.catalog-pagination')).toContainText('51-100 of 102')
    await catalogDialog.getByRole('button', { name: 'Next catalog page', exact: true }).click()
    await expect(catalogDialog.locator('.catalog-table tbody tr')).toHaveCount(2)
    await expect(catalogDialog.getByRole('button', { name: 'Next catalog page', exact: true })).toBeDisabled()
    await catalogDialog.getByLabel('Filter catalog by status', { exact: true }).selectOption('inactive')
    await expect(catalogDialog.locator('.catalog-pagination')).toContainText('1-2 of 2')
    for (const button of await catalogDialog.locator('.catalog-select').all()) await expect(button).toBeDisabled()
    await catalogDialog.locator('.catalog-row-metadata summary').first().click()
    await expect(catalogDialog.locator('.catalog-row-metadata').first()).toContainText('synthetic-catalog.xlsx')
    await catalogDialog.getByLabel('Filter catalog by status', { exact: true }).selectOption('all')
    await expect(catalogDialog.locator('.catalog-pagination')).toContainText('1-50 of 104')
    await catalogDialog.getByLabel('Filter catalog by status', { exact: true }).selectOption('status:Active')
    await catalogDialog.getByLabel('Filter catalog by product', { exact: true }).selectOption('Synthetic Product B')
    await catalogDialog.getByLabel('Search catalog entries', { exact: true }).fill('99.10.001')
    await expect(catalogDialog.locator('.catalog-table tbody tr')).toHaveCount(1)
    await catalogDialog.getByLabel('Filter catalog by product', { exact: true }).selectOption('Synthetic Product A')
    await expect(catalogDialog.getByText('No matching catalog entries.', { exact: true })).toBeVisible()
    await catalogDialog.getByLabel('Filter catalog by product', { exact: true }).selectOption('')
    const entry = imported.entries.find(candidate => candidate.id === '99.10.001')!
    expect(entry.row).toBe(3)
    await expect(catalogDialog.locator('.catalog-row-locator')).toHaveText(`Synthetic Catalog / row ${entry.row}`)
    await screenshot(page, `synthetic-catalog-selection-${viewport.width}.png`)
    checks.push(`${label}: 50-row pagination, status/product/search filters, reset, and inactive rows viewable but disabled`)

    await catalogDialog.getByRole('button', { name: `Select ${entry.id}: ${entry.title}`, exact: true }).click()
    const sources = page.getByRole('dialog', { name: 'Sources & generation', exact: true })
    const generate = sources.getByRole('button', { name: 'Generate with Copilot', exact: true })
    const extract = sources.getByRole('button', { name: 'Extract steps', exact: true })
    await expect(sources).toBeVisible()
    await expect(sources.getByLabel('Model name', { exact: true })).toHaveValue(entry.title)
    await expect(generate).toBeDisabled()
    await expect(extract).toBeDisabled()
    await expect(sources.getByRole('heading', { name: 'Metadata only / Process details required', exact: true })).toBeVisible()
    const metadataId = (await sources.locator('.source-metadata .mono').textContent())!
    expect(metadataId).toMatch(/^catalog-[A-Za-z0-9-]+$/)
    const metadata = JSON.parse((await sources.locator('.source-preview pre').textContent())!)
    expect(metadata).toMatchObject({ filename: imported.filename, sheetName: imported.sheetName, entry, mappedColumns: imported.mappedColumns, metadataOnly: true, processDetails: 'required', locator: 'synthetic-catalog.xlsx / Synthetic Catalog / row 3' })
    expect(entry.referenceUrls).toEqual(['https://example.invalid/synthetic/001'])
    await expect(sources.locator('.source-preview a')).toHaveCount(0)
    await sources.getByLabel('Model name', { exact: true }).fill('Synthetic renamed title only')
    await expect(generate).toBeDisabled()
    await sources.getByLabel('Model name', { exact: true }).fill(entry.title)
    await screenshot(page, `synthetic-metadata-only-${viewport.width}.png`)

    await sources.getByRole('button', { name: 'Add requirement text', exact: true }).first().click()
    await sources.getByLabel('Document title', { exact: true }).fill('Synthetic process details')
    await sources.getByLabel('Requirement text', { exact: true }).fill(detailText)
    await sources.getByRole('button', { name: 'Add document', exact: true }).click()
    await expect(sources.locator('.document-row')).toHaveCount(2)
    await expect(extract).toBeEnabled()
    await expect(generate).toBeEnabled({ enabled: original.capabilities.generatorReady })
    await sources.getByRole('button', { name: 'Remove Synthetic process details from generation inputs', exact: true }).click()
    await expect(generate).toBeDisabled()
    await expect(extract).toBeDisabled()
    expect(JSON.parse((await sources.locator('.source-preview pre').textContent())!)).toEqual(metadata)
    const [detailPicker] = await Promise.all([page.waitForEvent('filechooser'), sources.getByRole('button', { name: 'Upload .txt or .md documents, maximum 200 KB each', exact: true }).click()])
    await detailPicker.setFiles({ name: 'synthetic-process-details.md', mimeType: 'text/markdown', buffer: Buffer.from(detailText) })
    await expect(sources.locator('.document-row')).toHaveCount(2)
    await expect(extract).toBeEnabled()
    await expect(generate).toBeEnabled({ enabled: original.capabilities.generatorReady })
    await screenshot(page, `synthetic-process-details-${viewport.width}.png`)
    checks.push(`${label}: exact row provenance retained; title-only blocked; new text/document unlocks inputs; removing details blocks again`)

    await extract.click()
    await expect(page.locator('.model-heading h2')).toHaveText(entry.title)
    await expect(page.locator('.save-state')).toHaveText('Unsaved edits')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download JSON authoring pack (not a native import ZIP)', exact: true }).click()])
    const packPath = join(artifacts, `synthetic-catalog-${viewport.width}-authoring-pack.json`)
    await download.saveAs(packPath)
    const pack = JSON.parse(await readFile(packPath, 'utf8')) as { proposedBlueprint: Blueprint }
    const extracted = pack.proposedBlueprint
    expect(extracted.generator).toBe('local-parser')
    expect(extracted.reviewStatus).toBe('draft')
    expect(extracted.nodes.filter(node => node.kind === 'rule').map(node => node.label)).toEqual(steps)
    expect(extracted.nodes.some(node => node.evidenceIds.includes(metadataId))).toBe(false)
    const retained = extracted.sources.find(source => source.id === metadataId)!
    expect(retained).toMatchObject({ provenance: 'user', kind: 'requirement' })
    expect(retained).not.toHaveProperty('url')
    expect(JSON.parse(retained.text)).toEqual(metadata)
    checks.push(`${label}: unsaved local extraction uses only explicit supplied steps and retains uncited catalog provenance`)
    await context.close()
    console.log(`Catalog ${label}: upload, metadata gate, layout, and local extraction passed.`)
  }
  expect(forbiddenRequests).toEqual([])
  expect(pageErrors).toEqual([])
  checks.push('No route mocks, native generation, blueprint writes, external requests, or browser console exceptions')
} catch (error) {
  failure = error
} finally {
  if (original) {
    try {
      expect((await bootstrap()).blueprints).toEqual(original.blueprints)
      checks.push('All persisted blueprint records are unchanged from the initial live snapshot')
    } catch (error) { failure ??= error }
  }
  await browser.close()
  await writeFile(join(artifacts, 'report.json'), JSON.stringify({ outcome: failure ? 'failed' : 'passed', fixture: 'Synthetic in-memory ExcelJS workbook; not an official catalog', frontend, api, generatorReady: original?.capabilities.generatorReady, nativeGenerationInvoked: false, routeMocks: false, checks, requests, forbiddenRequests, pageErrors, pendingObservations, layouts, screenshots, failure: failure instanceof Error ? failure.stack : failure }, null, 2))
  console.log(`Catalog evidence: ${artifacts}`)
}
if (failure) throw failure
console.log(`Catalog live validation passed: ${checks.length} checks.`)