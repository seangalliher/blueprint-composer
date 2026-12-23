/// <reference types="node" />

import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect } from '@playwright/test'
import { chromium, type Download, type Page } from 'playwright-core'
import { getSeedBlueprints, seedScenario, validateBlueprint } from '../domain'
import type { Blueprint, BootstrapData, GenerationJob, ProofEvidence } from '../domain/contracts'

const base = process.argv[2] ?? 'http://127.0.0.1:5177'
assert(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Smoke tests may target only a local frontend server.')
const screenshots = fileURLToPath(new URL('../../test-results/workbench/', import.meta.url))
await mkdir(screenshots, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' })
const page = await context.newPage()
const pageErrors: string[] = []
page.on('pageerror', error => pageErrors.push(error.message))
page.on('dialog', dialog => { void dialog.accept() })

let models = getSeedBlueprints()
let records: ProofEvidence[] = []
let generatorReady = false
let offline = false
let failSave = false
let failPoll = false
let jobOutcome: 'succeeded' | 'failed' = 'succeeded'
let queuedJob: GenerationJob | null = null
let pollCount = 0
let jobNumber = 0
const apiCalls: { method: string; path: string }[] = []

await context.route('**/api/**', async route => {
  const request = route.request()
  const path = new URL(request.url()).pathname
  apiCalls.push({ method: request.method(), path })
  if (path === '/api/bootstrap') {
    if (offline) return route.fulfill({ status: 503, json: { error: 'Mock API unavailable for offline-state test.' } })
    const bootstrap: BootstrapData = {
      blueprints: models,
      scenario: seedScenario,
      nativeEvidence: records,
      capabilities: { generatorReady, mode: generatorReady ? 'native-browser' : 'not-configured', message: generatorReady ? 'Mock native connection for isolated UI testing.' : 'Native generator not configured in this test fixture.' },
    }
    return route.fulfill({ json: bootstrap })
  }
  if (path === '/api/blueprints' && request.method() === 'POST') {
    if (failSave) return route.fulfill({ status: 503, json: { error: 'Mock save unavailable.' } })
    const submitted = request.postDataJSON() as Blueprint
    assert(validateBlueprint(submitted).valid)
    const persisted = models.find(item => item.id === submitted.id)
    if (persisted) assert.equal(submitted.version, persisted.version)
    const blueprint = { ...submitted, version: persisted ? persisted.version + 1 : 1 }
    models = models.some(item => item.id === blueprint.id) ? models.map(item => item.id === blueprint.id ? blueprint : item) : [...models, blueprint]
    return route.fulfill({ json: blueprint })
  }
  if (path === '/api/jobs' && request.method() === 'POST') {
    assert(generatorReady)
    jobNumber += 1
    pollCount = 0
    queuedJob = { id: `mock-job-${jobNumber}`, status: 'queued', stage: 'Mock request queued by server', request: request.postDataJSON(), createdAt: '2026-09-09T12:00:00.000Z', updatedAt: '2026-09-09T12:00:00.000Z' }
    return route.fulfill({ status: 202, json: queuedJob })
  }
  if (queuedJob && path === `/api/jobs/${queuedJob.id}`) {
    if (failPoll) { failPoll = false; return route.fulfill({ status: 503, json: { error: 'Mock status endpoint interrupted.' } }) }
    pollCount += 1
    const next: GenerationJob = pollCount === 1
      ? { ...queuedJob, status: 'running', stage: 'Mock native extraction observed', updatedAt: '2026-09-09T12:00:01.000Z' }
      : jobOutcome === 'failed'
        ? { ...queuedJob, status: 'failed', stage: 'Mock native generation failed', error: 'Native failure test fixture.', updatedAt: '2026-09-09T12:00:02.000Z' }
        : { ...queuedJob, status: 'succeeded', stage: 'Mock blueprint returned', blueprint: { ...getSeedBlueprints()[0], id: `native-mock-${jobNumber}`, name: `Native mock result ${jobNumber}`, generator: 'copilot-studio', reviewStatus: 'draft' }, updatedAt: '2026-09-09T12:00:02.000Z' }
    return route.fulfill({ json: next })
  }
  throw new Error(`Unexpected API call in isolated smoke test: ${request.method()} ${path}`)
})

async function downloadContent(download: Download) {
  const stream = await download.createReadStream()
  assert(stream)
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function addTextInput(target: Page, modelName: string) {
  await target.getByRole('button', { name: 'New blueprint', exact: true }).click()
  await target.getByLabel('Model name', { exact: true }).fill(modelName)
  await target.getByRole('button', { name: 'Add requirement text', exact: true }).first().click()
  await target.getByLabel('Document title', { exact: true }).fill('Mock requirement input')
  await target.getByLabel('Requirement text', { exact: true }).fill('1. Read held batch evidence.\n2. Compare cleared replacement stock.\n3. Refer the proposal to a human owner.')
  await target.getByRole('button', { name: 'Add document', exact: true }).click()
}

async function noPageOverflow(label: string) {
  const dimensions = await page.evaluate(() => ({ width: window.innerWidth, document: document.documentElement.scrollWidth }))
  assert(dimensions.document <= dimensions.width, `${label}: page overflows horizontally (${dimensions.document} > ${dimensions.width})`)
}

try {
  await page.goto(`${base}/?theme=light`, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: 'Process Blueprint Composer', exact: true })).toBeVisible()
  await expect(page.locator('.library-model')).toHaveCount(3)
  await expect(page.locator('.react-flow__node')).toHaveCount(6)
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(7)
  await expect(page.locator('.workspace-scope')).toHaveText('Server workspace')
  await noPageOverflow('Initial desktop')
  await page.screenshot({ path: join(screenshots, 'blueprint-1440-initial.png'), fullPage: true })
  console.log('PASS: initial workbench, three models, directed graph, and truthful readiness.')

  await page.getByLabel('Search models', { exact: true }).fill('invoice')
  await expect(page.locator('.library-model')).toHaveCount(1)
  await page.locator('.library-model').click()
  await expect(page.locator('.model-heading h2')).toHaveText('Invoice exception triage')
  await page.getByRole('button', { name: 'Clear model search', exact: true }).click()
  await page.getByLabel('Filter models by review status').selectOption('reviewed')
  await expect(page.getByText('No matching models', { exact: true })).toBeVisible()
  await page.getByLabel('Filter models by review status').selectOption('all')
  await page.getByLabel('Filter models by domain').selectOption('Supply chain')
  await expect(page.locator('.library-model')).toHaveCount(1)
  await page.locator('.library-model').click()
  await page.getByLabel('Filter models by domain').selectOption('all')
  await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
  await expect(page.locator('.step-list > li')).toHaveCount(14)
  await page.getByRole('button', { name: 'Diagram view', exact: true }).click()
  await page.getByRole('button', { name: 'Focus selected step at 100%', exact: true }).click()
  await expect(page.getByLabel('Graph zoom')).toHaveText('100%')
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect(page.getByLabel('Graph zoom')).not.toHaveText('100%')
  await page.getByRole('button', { name: 'Arrange top to bottom', exact: true }).click()
  await page.getByRole('button', { name: 'Arrange left to right', exact: true }).click()
  console.log('PASS: model search/filter/selection, accessible steps, and graph controls.')

  const baseVersion = models[0].version
  await page.getByLabel('Step label', { exact: true }).fill('Quality hold flagged for review')
  await page.getByLabel('Responsible role', { exact: true }).fill('Quality lead')
  await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
  await expect(page.locator('.model-metadata')).toContainText(`v${baseVersion}`)
  await expect(page.locator('.save-state')).toHaveText('Unsaved edits')
  failSave = true
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.app-alert')).toContainText('Mock save unavailable.')
  await expect(page.locator('.save-state')).toHaveText('Unsaved edits')
  failSave = false
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.save-state')).toHaveText('Saved')
  await expect(page.locator('.model-metadata')).toContainText(`v${baseVersion + 1}`)
  await page.getByRole('button', { name: 'Mark reviewed', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Confirm model review', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: /I have reviewed the process steps/ }).check()
  await page.getByRole('button', { name: 'Confirm model review', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.model-metadata')).toContainText('Model reviewed')
  assert.equal(models[0].reviewStatus, 'reviewed')
  assert.equal(models[0].version, baseVersion + 2)
  await page.getByLabel('Step label', { exact: true }).fill('Quality hold changed after review')
  await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
  await expect(page.locator('.model-metadata')).toContainText(`v${baseVersion + 2}`)
  await expect(page.locator('.model-metadata')).toContainText('Draft')
  console.log('PASS: draft base-version retention, save-version increment, failed-save retention/retry, explicit review, and review invalidation.')

  await page.locator('.source-reference').first().click()
  await expect(page.getByRole('dialog', { name: 'Sources & generation' })).toBeVisible()
  await expect(page.locator('.source-preview pre')).not.toBeEmpty()
  const referenceTitle = await page.locator('.source-preview h3').innerText()
  await page.getByRole('button', { name: `Remove ${referenceTitle} from generation inputs`, exact: true }).click()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await page.locator('.source-reference').first().click()
  await expect(page.locator('.source-preview h3')).toHaveText(referenceTitle)
  await expect(page.getByText('Model source, not a generation input', { exact: true })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles({ name: 'customer-recovery.md', mimeType: 'text/markdown', buffer: Buffer.from('1. Read held batch evidence.\n2. Preserve reservations.') })
  await expect(page.locator('.document-list')).toContainText('customer-recovery.md')
  await expect(page.getByRole('button', { name: 'Generate with Copilot', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await addTextInput(page, 'Warehouse handoff local test')
  await page.getByRole('button', { name: 'Extract steps', exact: true }).click()
  await expect(page.locator('.model-heading h2')).toHaveText('Warehouse handoff local test')
  await expect(page.locator('.model-metadata')).toContainText('local-parser')
  await expect(page.locator('.save-state')).toHaveText('Unsaved edits')
  const [mermaidDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Mermaid source (.mmd)', exact: true }).click()])
  assert((await downloadContent(mermaidDownload)).startsWith('flowchart TD'))
  const [jsonDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download JSON authoring pack (not a native import ZIP)', exact: true }).click()])
  const authoringPack = JSON.parse(await downloadContent(jsonDownload)) as unknown
  assert(JSON.stringify(authoringPack).includes('Warehouse handoff local test'))
  const [reportDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download HTML report (print to PDF)', exact: true }).click()])
  const report = await downloadContent(reportDownload)
  assert(report.startsWith('<!doctype html>') && report.includes('Warehouse handoff local test') && !/<script/i.test(report))
  console.log('PASS: source reference selection, Markdown upload, explicit local extraction, and the three exports.')

  await page.getByRole('tab', { name: 'Recovery', exact: true }).click()
  await expect(page.getByText('Seeded synthetic scenario', { exact: true })).toBeVisible()
  await expect(page.locator('.comparison-table tbody tr')).toHaveCount(4)
  await page.getByRole('radio', { name: /Cheap stock without quality clearance/ }).check()
  await expect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeDisabled()
  await page.getByRole('radio', { name: /Wait for scheduled cleared supply/ }).check()
  await expect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeDisabled()
  await page.getByRole('radio', { name: /Expedite approved supplier lot/ }).check()
  await expect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeDisabled()
  await page.getByLabel('Incremental cost budget USD', { exact: true }).fill('7000')
  await expect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeEnabled()
  await expect(page.locator('.cost-cash-comparison')).toContainText('$7,000')
  await expect(page.locator('.cost-cash-comparison')).toContainText('$37,000')
  await page.getByRole('button', { name: 'Prepare action pack', exact: true }).click()
  const [manifestDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download proposed manifest', exact: true }).click()])
  const manifest = JSON.parse(await downloadContent(manifestDownload))
  assert.equal(manifest.executionStatus, 'NOT_EXECUTED')
  assert.equal(manifest.businessApproval, 'NOT_GRANTED')
  assert.equal(manifest.forecast.cashRequired, 37000)
  await expect(page.getByText('No recovery execution evidence', { exact: true })).toBeVisible()
  await expect(page.getByText('Seeded synthetic scenario', { exact: true })).toBeInViewport()
  await noPageOverflow('Recovery desktop')
  await page.screenshot({ path: join(screenshots, 'recovery-1440.png'), fullPage: true })
  console.log('PASS: recovery exclusions, budget reranking, cash/cost comparison, and proposed-only manifest.')

  await page.getByRole('tab', { name: 'Evidence', exact: true }).click()
  await expect(page.getByText('No proof evidence received', { exact: true })).toBeVisible()
  records = [{ id: 'mock-native-proof', title: 'Mocked native node observation', kind: 'native-node-test', observedAt: '2026-09-09T12:00:00.000Z', workflowUrl: 'https://example.com/mock-workflow', details: { scope: 'Isolated browser-test fixture', readStatus: 'verified', erpWrites: false } }]
  generatorReady = true
  await page.getByRole('button', { name: 'Refresh evidence', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mocked native node observation', exact: true })).toBeVisible()
  await expect(page.locator('.evidence-details')).toContainText('Isolated browser-test fixture')
  await expect(page.getByRole('link', { name: 'Open workflow' })).toHaveAttribute('href', 'https://example.com/mock-workflow')
  await page.screenshot({ path: join(screenshots, 'evidence-1440.png'), fullPage: true })
  console.log('PASS: empty evidence, refreshed server records, observed details, and safe workflow links.')

  await addTextInput(page, 'Native request mock')
  await page.getByRole('button', { name: 'Generate with Copilot', exact: true }).click()
  await expect(page.getByText('Mock request queued by server', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Stop monitoring', exact: true }).click()
  await expect(page.getByText('Monitoring paused. The server job may still be running.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Resume monitoring', exact: true }).click()
  await expect(page.getByText('Mock native extraction observed', { exact: true }).first()).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.model-heading h2')).toHaveText('Native mock result 1', { timeout: 10_000 })
  await expect(page.locator('.model-metadata')).toContainText('Copilot Studio')
  console.log('PASS: actual API-request shape, observed queued/running stages, pause/resume, and selecting the returned result.')

  await addTextInput(page, 'Failed native request mock')
  jobOutcome = 'failed'
  failPoll = true
  await page.getByRole('button', { name: 'Generate with Copilot', exact: true }).click()
  await expect(page.getByText(/Monitoring interrupted: Mock status endpoint interrupted/)).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Resume monitoring', exact: true }).click()
  await expect(page.getByText('Native failure test fixture.', { exact: true })).toBeVisible({ timeout: 10_000 })
  jobOutcome = 'succeeded'
  await page.getByRole('button', { name: 'Retry generation', exact: true }).click()
  await expect(page.locator('.model-heading h2')).toHaveText('Native mock result 3', { timeout: 10_000 })
  assert(!apiCalls.some(call => /cancel|execute|erp|transfer/.test(call.path)))
  console.log('PASS: polling failure, server-reported generation failure/retry, and no invented cancellation or ERP endpoint.')

  models = getSeedBlueprints()
  records = []
  generatorReady = false
  offline = true
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.locator('.connection-banner')).toContainText('Local samples only.')
  await expect(page.locator('.workspace-scope')).toHaveText('Local curated samples')
  offline = false
  await page.locator('.connection-banner').getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.locator('.workspace-scope')).toHaveText('Server workspace')
  console.log('PASS: offline samples explicitly labeled and actual bootstrap retry recovery.')

  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto(`${base}/?theme=light`, { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { name: 'Process Blueprint Composer', exact: true })).toBeVisible()
    await expect(page.locator('.react-flow__node')).toHaveCount(6)
    await expect(page.locator('.blueprint-canvas')).toHaveAttribute('data-viewport-ready', 'true')
    await expect(page.getByRole('button', { name: 'Stage overview', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => Number.parseInt(await page.getByLabel('Graph zoom').innerText(), 10)).toBeGreaterThanOrEqual(70)
    const framing = await page.evaluate(() => {
      const step = document.querySelector('.react-flow__node[data-id="quality-event"]')!.getBoundingClientRect()
      const canvas = document.querySelector('.flow-wrap')!.getBoundingClientRect()
      return { stepTop: step.top, stepBottom: step.bottom, stepLeft: step.left, stepRight: step.right, canvasTop: canvas.top, canvasBottom: canvas.bottom, canvasLeft: canvas.left, canvasRight: canvas.right }
    })
    assert(framing.stepTop >= framing.canvasTop && framing.stepBottom <= framing.canvasBottom && framing.stepLeft >= framing.canvasLeft && framing.stepRight <= framing.canvasRight, `Selected first step must be fully framed at ${viewport.width}px: ${JSON.stringify(framing)}`)
    await noPageOverflow(`Blueprint ${viewport.width}`)
    await page.screenshot({ path: join(screenshots, `blueprint-${viewport.width}.png`), fullPage: true })
    if (viewport.width === 390) {
      await page.getByRole('button', { name: 'Show model library', exact: true }).click()
      await expect(page.locator('.library-model')).toHaveCount(3)
      await page.getByRole('button', { name: 'Collapse model library', exact: true }).click()
      await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      await page.locator('.step-list-button').nth(2).click()
      await expect(page.getByLabel('Step label', { exact: true })).toBeVisible()
      await expect(page.getByLabel('Step label', { exact: true })).toHaveValue('Trace affected commitments')
      await noPageOverflow('Mobile inspector')
      await page.screenshot({ path: join(screenshots, 'inspector-390.png'), fullPage: true })
      await page.getByRole('tab', { name: 'Recovery', exact: true }).click()
      await noPageOverflow('Mobile recovery')
      await page.getByRole('button', { name: 'Prepare action pack', exact: true }).scrollIntoViewIfNeeded()
      await expect(page.getByText('Seeded synthetic scenario', { exact: true })).toBeInViewport()
      await page.screenshot({ path: join(screenshots, 'recovery-390.png'), fullPage: true })
      await page.getByRole('tab', { name: 'Evidence', exact: true }).click()
      await noPageOverflow('Mobile evidence')
    }
    console.log(`PASS: ${viewport.width}x${viewport.height} responsive layout and page overflow check.`)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${base}/?theme=dark`, { waitUntil: 'networkidle' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await noPageOverflow('Dark theme')
  await page.screenshot({ path: join(screenshots, 'blueprint-dark-1440.png'), fullPage: true })
  assert.deepEqual(pageErrors, [], `Browser runtime errors: ${pageErrors.join('; ')}`)
  console.log(`PASS: dark theme and zero browser runtime errors. Screenshots: ${screenshots}`)
} catch (error) {
  await page.screenshot({ path: join(screenshots, 'failure.png'), fullPage: true }).catch(() => undefined)
  console.error(`SMOKE FAILURE. Screenshots: ${screenshots}`)
  throw error
} finally {
  await browser.close()
}