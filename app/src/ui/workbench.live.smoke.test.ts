import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium } from 'playwright-core'
import { expect, it } from 'vitest'
import type { Blueprint, BootstrapData } from '../domain/contracts'

it.skipIf(process.env.PBC_LIVE_SMOKE !== '1')('validates the live workbench without native generation and restores seed content', async () => {
  const frontend = 'http://127.0.0.1:5177'
  const api = 'http://127.0.0.1:4174'
  const runId = new Date().toISOString().replace(/[:.]/g, '-')
  const artifacts = fileURLToPath(new URL(`../../test-results/workbench-live/${runId}/`, import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const checks: string[] = []
  const requests: { method: string; url: string; status?: number }[] = []
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  const screenshotNames: string[] = []
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce', acceptDownloads: true })
  const page = await context.newPage()
  let original: Blueprint | undefined
  let lastSeedWrite: Blueprint | undefined
  let restoredVersion: number | undefined
  let localModel: Blueprint | undefined
  let localModelCreated = false
  const layoutMeasurements: unknown[] = []
  const downloads: string[] = []
  let failure: unknown

  async function check(label: string, assertion: () => unknown | Promise<unknown>) {
    await assertion()
    checks.push(label)
  }

  async function readBlueprint(id: string) {
    const response = await context.request.get(`${api}/api/blueprints/${encodeURIComponent(id)}`)
    requests.push({ method: 'GET', url: response.url(), status: response.status() })
    await check('Read persisted blueprint from live API', () => expect(response.status()).toBe(200))
    return await response.json() as Blueprint
  }

  async function writeBlueprint(blueprint: Blueprint) {
    const response = await context.request.post(`${api}/api/blueprints`, { data: blueprint })
    requests.push({ method: 'POST', url: response.url(), status: response.status() })
    await check('Live API accepts versioned write', () => expect(response.status()).toBe(200))
    return await response.json() as Blueprint
  }

  async function restoreSeed() {
    if (!original || !lastSeedWrite) return
    const snapshot = original
    const latest = await readBlueprint(snapshot.id)
    await check('Cleanup will not overwrite concurrent seed edits', () => expect(latest).toEqual(lastSeedWrite))
    let restored = await writeBlueprint({ ...snapshot, version: latest.version })
    if (restored.reviewStatus !== snapshot.reviewStatus) restored = await writeBlueprint({ ...restored, reviewStatus: snapshot.reviewStatus })
    restoredVersion = restored.version
    await check('Original seed content and review state restored, retaining newer version', () => expect({ ...restored, version: snapshot.version }).toEqual(snapshot))
    await check('Restored seed is persisted', async () => expect(await readBlueprint(snapshot.id)).toEqual(restored))
    lastSeedWrite = undefined
  }

  async function saveSeed(button: 'Save' | 'Confirm model review') {
    const [response] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/blueprints' && response.request().method() === 'POST'),
      page.getByRole('button', { name: button, exact: true }).click(),
    ])
    if (response.ok()) lastSeedWrite = await response.json() as Blueprint
    await check(`${button} reaches the live API successfully`, () => expect(response.status()).toBe(200))
    await check(`${button} leaves the UI saved`, () => uiExpect(page.locator('.save-state')).toHaveText('Saved'))
    return lastSeedWrite!
  }

  async function selectModel(name: string) {
    if (!await page.getByLabel('Search models', { exact: true }).isVisible()) await page.getByRole('button', { name: 'Show model library', exact: true }).click()
    await page.getByLabel('Search models', { exact: true }).fill(name)
    await page.locator('.library-model').filter({ has: page.getByText(name, { exact: true }) }).click()
    await check('Selected model is rendered', () => uiExpect(page.locator('.model-heading h2')).toHaveText(name))
  }

  async function screenshot(name: string, validateLayout = true) {
    if (validateLayout) {
      await page.evaluate(() => {
        if (document.querySelector('dialog[open], [role="dialog"]')) return
        window.scrollTo(0, 0)
        document.querySelectorAll('.scroll-view').forEach(element => { element.scrollTop = 0 })
      })
      const layout = await page.evaluate(() => {
        const modal = document.querySelector('dialog[open], [role="dialog"]')
        const selectors = modal
          ? '.modal-header, .modal-body, .drawer-body, .modal-footer, .drawer-footer'
          : '.app-header, .workspace-tabs-row, .model-heading, .model-command-bar, .blueprint-canvas, .node-inspector, .model-bottom-bar, .recovery-heading, .recovery-provenance, .recovery-metrics, .recovery-exposure, .alternatives-section, .selected-plan-detail, .actual-outcome, .evidence-connection, .evidence-totals, .evidence-register, .evidence-footer'
        const regions = Array.from(modal ? (modal.querySelector('.modal-inner') ?? modal).children : document.querySelectorAll(selectors)).map(element => ({ element, bounds: element.getBoundingClientRect() })).filter(item => item.bounds.width > 0 && item.bounds.height > 0)
        const overlaps: string[] = []
        for (let leftIndex = 0; leftIndex < regions.length; leftIndex += 1) {
          for (let rightIndex = leftIndex + 1; rightIndex < regions.length; rightIndex += 1) {
            const left = regions[leftIndex]!
            const right = regions[rightIndex]!
            if (left.element.contains(right.element) || right.element.contains(left.element)) continue
            const width = Math.min(left.bounds.right, right.bounds.right) - Math.max(left.bounds.left, right.bounds.left)
            const height = Math.min(left.bounds.bottom, right.bounds.bottom) - Math.max(left.bounds.top, right.bounds.top)
            if (width > 1 && height > 1) overlaps.push(`${left.element.className} / ${right.element.className}: ${Math.round(width)}x${Math.round(height)}`)
          }
        }
        const offscreenControls = Array.from((modal ?? document).querySelectorAll('button, input:not([type="file"]), select, textarea')).filter(element => !element.closest('.react-flow, .table-scroll, [hidden]')).filter(element => {
          const bounds = element.getBoundingClientRect()
          return bounds.width > 0 && bounds.height > 0 && (bounds.left < -1 || bounds.right > window.innerWidth + 1)
        }).map(element => element.getAttribute('aria-label') ?? element.textContent?.trim())
        return { viewport: window.innerWidth, document: document.documentElement.scrollWidth, overlaps, offscreenControls }
      })
      layoutMeasurements.push({ screenshot: name, ...layout })
      await check(`${name}: no document horizontal overflow`, () => expect(layout.document).toBeLessThanOrEqual(layout.viewport))
      await check(`${name}: content regions do not overlap`, () => expect(layout.overlaps).toEqual([]))
      await check(`${name}: controls stay within viewport`, () => expect(layout.offscreenControls).toEqual([]))
    }
    await page.screenshot({ path: join(artifacts, name), fullPage: await page.getByRole('dialog').count() === 0 })
    if (!screenshotNames.includes(name)) screenshotNames.push(name)
  }

  async function download(buttonName: string, suffix: string) {
    const [result] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: buttonName, exact: true }).click()])
    await check('Browser download completes', async () => expect(await result.failure()).toBeNull())
    const name = basename(result.suggestedFilename())
    await check('Download has the advertised file type', () => expect(name.endsWith(suffix)).toBe(true))
    await result.saveAs(join(artifacts, name))
    downloads.push(name)
    return await readFile(join(artifacts, name), 'utf8')
  }

  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('response', response => {
    if (new URL(response.url()).pathname.startsWith('/api/')) requests.push({ method: response.request().method(), url: response.url(), status: response.status() })
  })
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    const local = [frontend, api].includes(url.origin)
    const allowedApi = !url.pathname.startsWith('/api/') || /^\/api\/(bootstrap|health|blueprints(?:\/[^/]+)?)$/.test(url.pathname)
    if (local && allowedApi) await route.continue()
    else {
      forbiddenRequests.push(`${route.request().method()} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
    }
  })

  try {
    const health = await context.request.get(`${api}/api/health`)
    requests.push({ method: 'GET', url: health.url(), status: health.status() })
    await check('Existing live API is healthy', () => expect(health.status()).toBe(200))
    const bootstrapResponse = await context.request.get(`${api}/api/bootstrap`)
    requests.push({ method: 'GET', url: bootstrapResponse.url(), status: bootstrapResponse.status() })
    await check('Read real bootstrap', () => expect(bootstrapResponse.status()).toBe(200))
    const bootstrap = await bootstrapResponse.json() as BootstrapData
    original = bootstrap.blueprints.find(blueprint => blueprint.generator === 'curated' && blueprint.nodes.some(node => node.id === 'quality-event'))
    await check('Existing curated quality-recovery seed is available', () => expect(original).toBeDefined())
    const seed = original!
    await writeFile(join(artifacts, 'original-seed.json'), JSON.stringify(seed, null, 2))
    await page.goto(`${frontend}/?theme=light`, { waitUntil: 'networkidle' })
    await check('UI uses the live server workspace', () => uiExpect(page.locator('.workspace-scope')).toHaveText('Server workspace'))
    await selectModel(seed.name)
    await check('UI starts at the persisted version', () => uiExpect(page.locator('.model-metadata .mono')).toHaveText(`v${seed.version}`))
    await check('Seed graph has visible nodes', () => uiExpect(page.locator('.react-flow__node').first()).toBeVisible())
    await screenshot('blueprint-before-1440.png')

    await page.getByLabel('Step label', { exact: true }).fill('Quality hold flagged for human review')
    await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
    await check('Local edit retains base version', () => uiExpect(page.locator('.model-metadata .mono')).toHaveText(`v${seed.version}`))
    await check('Local edit is unsaved', () => uiExpect(page.locator('.save-state')).toHaveText('Unsaved edits'))
    await check('Unsaved content cannot be marked reviewed', () => uiExpect(page.getByRole('button', { name: 'Mark reviewed', exact: true })).toBeDisabled())
    await check('Draft edit has not changed the live record', async () => expect(await readBlueprint(seed.id)).toEqual(seed))
    await page.getByLabel('Step label', { exact: true }).fill('Quality hold flagged for model review')
    await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
    await check('Repeated local edits still retain base version', () => uiExpect(page.locator('.model-metadata .mono')).toHaveText(`v${seed.version}`))
    const saved = await saveSeed('Save')
    await check('Successful save increments version once', () => expect(saved.version).toBe(seed.version + 1))
    await check('Saved edit remains a draft', () => expect(saved.reviewStatus).toBe('draft'))
    await check('Live API contains edited label', () => expect(saved.nodes.find(node => node.id === 'quality-event')?.label).toBe('Quality hold flagged for model review'))
    await page.reload({ waitUntil: 'networkidle' })
    await selectModel(seed.name)
    await check('Edited label persists across reload', () => uiExpect(page.getByLabel('Step label', { exact: true })).toHaveValue('Quality hold flagged for model review'))
    await check('Saved version persists across reload', () => uiExpect(page.locator('.model-metadata .mono')).toHaveText(`v${saved.version}`))

    await page.getByRole('button', { name: 'Mark reviewed', exact: true }).click()
    await check('Model review requires explicit acknowledgement', () => uiExpect(page.getByRole('button', { name: 'Confirm model review', exact: true })).toBeDisabled())
    await check('Review explicitly excludes business approval and execution', () => uiExpect(page.getByRole('dialog').locator('.boundary-note')).toHaveText('Model review is not business approval, authorization to write to ERP, or proof of execution.'))
    await screenshot('model-review-1440.png')
    await page.getByRole('checkbox', { name: /I have reviewed the process steps/ }).check()
    const reviewed = await saveSeed('Confirm model review')
    await check('Explicit user model review is persisted', () => expect(reviewed.reviewStatus).toBe('reviewed'))
    await check('Model review increments persisted version', () => expect(reviewed.version).toBe(saved.version + 1))
    await check('UI confirms no business approval was granted', () => uiExpect(page.locator('.notice')).toContainText('No business action was approved.'))
    await page.reload({ waitUntil: 'networkidle' })
    await selectModel(seed.name)
    await check('Model review persists across reload', () => uiExpect(page.locator('.model-metadata')).toContainText('Model reviewed'))
    await page.getByLabel('Step label', { exact: true }).fill('Unsubmitted review invalidation check')
    await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
    await check('Subsequent edit invalidates local model review', () => uiExpect(page.locator('.model-metadata')).toContainText('Draft'))
    await check('Review invalidation retains saved base version', () => uiExpect(page.locator('.model-metadata .mono')).toHaveText(`v${reviewed.version}`))
    await check('Unsubmitted edit leaves reviewed server record untouched', async () => expect(await readBlueprint(seed.id)).toEqual(reviewed))
    await page.reload({ waitUntil: 'networkidle' })
    await selectModel(seed.name)
    await page.getByLabel('Step label', { exact: true }).fill('')
    await check('UI blocks an empty step label', () => uiExpect(page.getByRole('button', { name: 'Apply edits', exact: true })).toBeDisabled())
    await page.getByRole('button', { name: 'Reset unapplied edits', exact: true }).click()

    const invalid = { ...reviewed, edges: [...reviewed.edges, { id: 'live-invalid-edge', from: 'quality-event', to: 'missing-live-node' }] }
    const rejected = await context.request.post(`${api}/api/blueprints`, { data: invalid })
    requests.push({ method: 'POST', url: rejected.url(), status: rejected.status() })
    await check('Invalid graph save is rejected by the real API', () => expect(rejected.status()).toBe(422))
    await check('Validation failure names the corrective checks', async () => expect(await rejected.json()).toMatchObject({ code: 'INVALID_BLUEPRINT', error: 'The blueprint is invalid. Check its structure, graph, and source evidence references.' }))
    await check('Invalid save does not clobber the valid record', async () => expect(await readBlueprint(seed.id)).toEqual(reviewed))

    await page.getByLabel('Step label', { exact: true }).fill('Unsaved local conflict draft')
    await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
    lastSeedWrite = await writeBlueprint({ ...reviewed, nodes: reviewed.nodes.map(node => node.id === 'quality-event' ? { ...node, label: 'Quality hold checked by another reviewer' } : node) })
    const [conflict] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/blueprints' && response.request().method() === 'POST'),
      page.getByRole('button', { name: 'Save', exact: true }).click(),
    ])
    await check('Stale UI save receives real HTTP 409', () => expect(conflict.status()).toBe(409))
    await check('Save failure provides actionable reload guidance', () => uiExpect(page.locator('.app-alert')).toContainText('Reload it before saving your edits.'))
    await check('Failed save retains the draft label', () => uiExpect(page.getByLabel('Step label', { exact: true })).toHaveValue('Unsaved local conflict draft'))
    await check('Failed save retains unsaved state', () => uiExpect(page.locator('.save-state')).toHaveText('Unsaved edits'))
    await check('Failed stale save leaves newer server data intact', async () => expect(await readBlueprint(seed.id)).toEqual(lastSeedWrite))
    await screenshot('save-conflict-1440.png')
    await restoreSeed()
    await page.reload({ waitUntil: 'networkidle' })

    const localName = 'Warehouse recovery handoff (live UI validation)'
    const sourceTitle = 'Warehouse recovery handoff requirements'
    const requirement = '1. Read held batch evidence.\n2. Compare cleared replacement stock.\n3. Refer the proposal to a human owner.'
    localModel = bootstrap.blueprints.find(blueprint => blueprint.name === localName && blueprint.generator === 'local-parser' && blueprint.version === 1 && blueprint.reviewStatus === 'draft' && blueprint.sources.some(source => source.title === sourceTitle && source.text === requirement))
    if (!localModel) {
      await page.getByRole('button', { name: 'New blueprint', exact: true }).click()
      await page.getByLabel('Model name', { exact: true }).fill(localName)
      await page.getByRole('button', { name: 'Add requirement text', exact: true }).first().click()
      await page.getByLabel('Document title', { exact: true }).fill(sourceTitle)
      await page.getByLabel('Requirement text', { exact: true }).fill(requirement)
      await page.getByRole('button', { name: 'Add document', exact: true }).click()
      await screenshot('local-parser-input-1440.png')
      await page.getByRole('button', { name: 'Extract steps', exact: true }).click()
      await check('Local parser selects the newly extracted model', () => uiExpect(page.locator('.model-heading h2')).toHaveText(localName))
      await check('Extraction is explicitly not AI generation', () => uiExpect(page.locator('.notice')).toContainText('No AI was called.'))
      await check('New local extraction is unsaved', () => uiExpect(page.locator('.save-state')).toHaveText('Unsaved edits'))
      const [created] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === '/api/blueprints' && response.request().method() === 'POST'),
        page.getByRole('button', { name: 'Save', exact: true }).click(),
      ])
      await check('New local model is created through live API', () => expect(created.status()).toBe(201))
      localModel = await created.json() as Blueprint
      localModelCreated = true
    }
    const local = localModel
    await check('Persisted local model has truthful provenance and draft status', () => expect(local).toMatchObject({ version: 1, generator: 'local-parser', reviewStatus: 'draft' }))
    await page.reload({ waitUntil: 'networkidle' })
    await selectModel(localName)
    await check('Reloaded local model is saved', () => uiExpect(page.locator('.save-state')).toHaveText('Saved'))
    await check('UI labels the local model as local-parser', () => uiExpect(page.locator('.model-metadata')).toContainText('local-parser'))
    await check('UI labels the local model as Draft', () => uiExpect(page.locator('.model-metadata')).toContainText('Draft'))
    await check('Reloaded local record is identical in live API', async () => expect(await readBlueprint(local.id)).toEqual(local))
    const mermaid = await download('Download Mermaid source (.mmd)', '.mmd')
    await check('Mermaid download contains a real flowchart', () => expect(mermaid.startsWith('flowchart TD')).toBe(true))
    await check('Mermaid download includes parsed requirements', () => expect(mermaid).toContain('Read held batch evidence'))
    const pack = JSON.parse(await download('Download JSON authoring pack (not a native import ZIP)', '.json'))
    await check('Authoring pack embeds the saved local blueprint', () => expect(pack.proposedBlueprint).toEqual(local))
    await check('Authoring pack does not imply native import, approval, or execution', () => expect(pack).toMatchObject({ artifactType: 'process-blueprint-authoring-pack', status: 'draft', isNativeSolution: false, approval: { state: 'not-approved' }, deployment: { state: 'not-deployed', published: false, executionState: 'not-executed' } }))
    const report = await download('Download HTML report (print to PDF)', '-report.html')
    await check('HTML report is one self-contained page for the saved local blueprint', () => {
      expect(report.startsWith('<!doctype html>')).toBe(true)
      expect(report).toContain(localName)
      expect(report).toContain('Read held batch evidence')
      expect(report).not.toMatch(/<script|<link|<img/i)
    })
    await check('HTML report says the blueprint is an unreviewed draft and not an approval', () => expect(report).toContain('This blueprint has not been reviewed.'))
    await screenshot('local-parser-saved-1440.png')

    await page.getByRole('tab', { name: 'Recovery', exact: true }).click()
    await page.getByLabel('Incremental cost budget USD', { exact: true }).fill('5000')
    const transfer = page.locator('.comparison-table tbody tr').filter({ hasText: '$2,400' })
    const supplier = page.locator('.comparison-table tbody tr').filter({ hasText: 'Expedite approved supplier lot' })
    const unsafe = page.locator('.comparison-table tbody tr').filter({ hasText: 'Cheap stock without quality clearance' })
    await check('Recovery remains truthfully labeled synthetic', () => uiExpect(page.getByText('Seeded synthetic scenario', { exact: true })).toBeVisible())
    await check('Four recovery alternatives are shown', () => uiExpect(page.locator('.comparison-table tbody tr')).toHaveCount(4))
    await check('Budget 5000 recommends the transfer', () => uiExpect(transfer).toContainText('Ranked #1'))
    await check('The recommended transfer is selected initially', () => uiExpect(transfer.getByRole('radio')).toBeChecked())
    await check('Transfer forecast covers 400 units', () => uiExpect(transfer.locator('td').nth(0).locator('strong')).toHaveText('400'))
    await check('Transfer incremental cost is 2400', () => uiExpect(transfer.locator('td').nth(1).locator('strong')).toHaveText('$2,400'))
    await check('Transfer selected forecast shows 400 units', () => uiExpect(page.locator('.recovery-metric').nth(2).locator('strong')).toHaveText('400 units'))
    await check('Supplier is over budget at 5000', () => uiExpect(supplier).toContainText('Over budget'))
    await check('Unsafe cheap stock is rejected', () => uiExpect(unsafe).toContainText('Rejected'))
    await check('Unsafe cheap stock is not automatically selected', () => uiExpect(unsafe.getByRole('radio')).not.toBeChecked())
    await screenshot('recovery-5000-1440.png')
    await unsafe.getByRole('radio').check()
    await check('Rejected stock cannot produce an action pack', () => uiExpect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeDisabled())
    await page.getByRole('radio', { name: /Wait for scheduled cleared supply/ }).check()
    await check('Wait baseline cannot produce a transfer action', () => uiExpect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeDisabled())
    await supplier.getByRole('radio').check()
    await check('Over-budget supplier cannot produce an action pack', () => uiExpect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeDisabled())
    await page.getByLabel('Incremental cost budget USD', { exact: true }).fill('7000')
    await check('Budget 7000 ranks supplier first', () => uiExpect(supplier).toContainText('Ranked #1'))
    await check('Supplier forecast covers 500 units', () => uiExpect(page.locator('.recovery-metric').nth(2).locator('strong')).toHaveText('500 units'))
    await check('Selected supplier is eligible at budget 7000', () => uiExpect(page.getByRole('button', { name: 'Prepare action pack', exact: true })).toBeEnabled())
    await check('Raising budget never makes unsafe stock eligible', () => uiExpect(unsafe).toContainText('Rejected'))
    await check('Raising budget does not select unsafe stock', () => uiExpect(unsafe.getByRole('radio')).not.toBeChecked())
    await check('Supplier incremental cost is separate from cash requirement', () => uiExpect(page.locator('.cost-cash-comparison')).toContainText('$37,000'))
    await page.getByRole('button', { name: 'Prepare action pack', exact: true }).click()
    await check('Proposed action remains explicitly unapproved', () => uiExpect(page.getByRole('dialog').locator('.compact-facts')).toContainText('Not granted'))
    await screenshot('proposed-action-1440.png')
    const manifest = JSON.parse(await download('Download proposed manifest', '.json'))
    await check('Manifest remains unexecuted and unapproved', () => expect(manifest).toMatchObject({ executionStatus: 'NOT_EXECUTED', businessApproval: 'NOT_GRANTED', forecast: { cashRequired: 37000, onTimeQuantity: 500, incrementalCost: 7000 } }))
    await check('No realized recovery outcome is claimed', () => uiExpect(page.getByText('No recovery execution evidence', { exact: true })).toBeVisible())

    await page.getByRole('tab', { name: /^Evidence/ }).click()
    await page.getByRole('button', { name: 'Refresh evidence', exact: true }).click()
    await check('Exactly two real captured records exist', () => expect(bootstrap.nativeEvidence).toHaveLength(2))
    await check('Captured records are not synthetic fixtures', () => expect(bootstrap.nativeEvidence.every(record => record.kind !== 'synthetic')).toBe(true))
    await check('Evidence view renders both real records', () => uiExpect(page.locator('.evidence-record')).toHaveCount(2))
    for (const record of bootstrap.nativeEvidence) {
      await page.locator('.evidence-record').filter({ hasText: record.title }).click()
      await check('Evidence title matches live API record', () => uiExpect(page.locator('#evidence-detail-title')).toHaveText(record.title))
      await check('Record observation time matches API', () => uiExpect(page.locator('.record-provenance time')).toHaveAttribute('datetime', record.observedAt))
      for (const [key, value] of Object.entries(record.details)) {
        await check(`Evidence detail ${record.id}.${key} matches API`, () => uiExpect(page.locator('.evidence-details > div').filter({ has: page.getByText(key, { exact: true }) }).locator('dd')).toHaveText(String(value)))
      }
      if (record.kind === 'native-node-test') await check('Native observation is labeled a node test, not a full run', () => uiExpect(page.locator('.evidence-record-detail > .section-heading')).toContainText('Native node test'))
      await check('Captured evidence disclaims end-to-end recovery and business approval', () => uiExpect(page.locator('.evidence-record-detail .boundary-note')).toContainText('It does not establish a completed end-to-end recovery or business approval.'))
      if (record.workflowUrl) await check('Workflow URL is displayed without being opened', () => uiExpect(page.getByRole('link', { name: 'Open workflow' })).toHaveAttribute('href', record.workflowUrl!))
    }

    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.goto(`${frontend}/?theme=light`, { waitUntil: 'networkidle' })
      await selectModel(seed.name)
      await check('Restored seed label is shown for demo capture', () => uiExpect(page.locator('.react-flow__node[data-id="quality-event"]')).toContainText(seed.nodes.find(node => node.id === 'quality-event')!.label))
      await check('Graph viewport is ready for capture', () => uiExpect(page.locator('.blueprint-canvas')).toHaveAttribute('data-viewport-ready', 'true'))
      await check('Selected first step is fully framed', () => uiExpect.poll(async () => page.evaluate(() => {
        const step = document.querySelector('.react-flow__node[data-id="quality-event"]')!.getBoundingClientRect()
        const canvas = document.querySelector('.flow-wrap')!.getBoundingClientRect()
        return step.top >= canvas.top && step.bottom <= canvas.bottom && step.left >= canvas.left && step.right <= canvas.right
      })).toBe(true))
      await screenshot(`blueprint-${viewport.width}.png`)
      await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      await check('Accessible list contains every seed step', () => uiExpect(page.locator('.step-list > li')).toHaveCount(seed.nodes.length))
      await screenshot(`step-list-${viewport.width}.png`)
      await page.locator('.step-list-button').nth(2).click()
      await check('Selected step opens the inspector', () => uiExpect(page.getByLabel('Step label', { exact: true })).toBeVisible())
      await screenshot(`inspector-${viewport.width}.png`)
      await page.locator('.source-reference').first().click()
      await check('Source drawer has actual source text', () => uiExpect(page.locator('.source-preview pre')).not.toBeEmpty())
      await screenshot(`sources-${viewport.width}.png`)
      await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
      await page.getByRole('tab', { name: 'Recovery', exact: true }).click()
      await page.getByLabel('Incremental cost budget USD', { exact: true }).fill('5000')
      await page.locator('.comparison-table tbody tr').filter({ hasText: '$2,400' }).getByRole('radio').check()
      await screenshot(`recovery-5000-${viewport.width}.png`)
      await page.getByLabel('Incremental cost budget USD', { exact: true }).fill('7000')
      await page.getByRole('radio', { name: /Expedite approved supplier lot/ }).check()
      await screenshot(`recovery-7000-${viewport.width}.png`)
      for (const [index, record] of bootstrap.nativeEvidence.entries()) {
        await page.getByRole('tab', { name: /^Evidence/ }).click()
        await page.locator('.evidence-record').filter({ hasText: record.title }).click()
        await screenshot(`evidence-${index + 1}-${viewport.width}.png`)
      }
    }
    await check('No browser runtime errors', () => expect(pageErrors).toEqual([]))
    await check('No native generation, demo browser, or external navigation attempted', () => expect(forbiddenRequests).toEqual([]))
  } catch (error) {
    failure = error
    await screenshot('failure.png', false).catch(() => undefined)
  } finally {
    try {
      await restoreSeed()
    } catch (error) {
      failure = failure ? new AggregateError([failure, error], 'Validation and seed restoration failed; inspect original-seed.json before changing data.') : error
    }
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ frontend, api, mode: 'live HTTP; no mocked responses; independent Edge context', passed: !failure, assertionCount: checks.length, checks, requests, forbiddenRequests, pageErrors, screenshots: screenshotNames, layoutMeasurements, downloads, localModel: localModel && { id: localModel.id, name: localModel.name, createdThisRun: localModelCreated }, originalVersion: original?.version, restoredVersion, failure: failure instanceof Error ? failure.stack : failure }, null, 2))
    await context.close()
    await browser.close()
    console.log(`LIVE SMOKE: ${checks.length} assertions passed. Artifacts: ${artifacts}. Seed restored at version ${restoredVersion ?? 'unchanged'}.`)
  }
  if (failure) throw failure
}, 240_000)

it.skipIf(process.env.PBC_LIVE_SMOKE !== '1')('keeps the mobile source drawer modal and inside the viewport', async () => {
  const frontend = 'http://127.0.0.1:5177'
  const artifacts = fileURLToPath(new URL('../../test-results/workbench-live/mobile-drawer/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', reducedMotion: 'reduce' })
  const page = await context.newPage()
  const blocked: string[] = []
  const checks: string[] = []
  let failure: unknown
  async function check(label: string, assertion: () => unknown | Promise<unknown>) {
    await assertion()
    checks.push(label)
  }
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === frontend && request.method() === 'GET' && !url.pathname.startsWith('/api/jobs')) await route.continue()
    else {
      blocked.push(`${request.method()} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
    }
  })
  try {
    await page.goto(`${frontend}/?theme=light`, { waitUntil: 'networkidle' })
    await check('Read-only check uses the live server', () => uiExpect(page.locator('.workspace-scope')).toHaveText('Server workspace'))
    await page.getByRole('button', { name: 'Step inspector', exact: true }).click()
    const source = page.locator('.source-reference').first()
    await source.click()
    const dialog = page.getByRole('dialog', { name: 'Sources & generation' })
    await check('Source drawer is visible', () => uiExpect(dialog).toBeVisible())
    await check('Source drawer is a native modal', () => uiExpect.poll(async () => dialog.evaluate(element => element.matches(':modal'))).toBe(true))
    await check('Opening drawer places focus inside it', () => uiExpect.poll(async () => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true))
    const bounds = await dialog.evaluate(element => {
      const rectangle = element.getBoundingClientRect()
      return { left: rectangle.left, top: rectangle.top, right: rectangle.right, bottom: rectangle.bottom }
    })
    await check('Drawer left is inside mobile viewport', () => expect(bounds.left).toBeGreaterThanOrEqual(0))
    await check('Drawer top is inside mobile viewport', () => expect(bounds.top).toBeGreaterThanOrEqual(0))
    await check('Drawer right is inside mobile viewport', () => expect(bounds.right).toBeLessThanOrEqual(390))
    await check('Drawer bottom is inside mobile viewport', () => expect(bounds.bottom).toBeLessThanOrEqual(844))
    await page.screenshot({ path: join(artifacts, 'sources-390-viewport.png'), fullPage: false })
    const image = await readFile(join(artifacts, 'sources-390-viewport.png'))
    await check('Dialog capture is exactly 390 pixels wide', () => expect(image.readUInt32BE(16)).toBe(390))
    await check('Dialog capture is exactly 844 pixels high', () => expect(image.readUInt32BE(20)).toBe(844))
    await check('Viewport capture does not dismiss native modal', () => uiExpect.poll(async () => dialog.evaluate(element => element.matches(':modal'))).toBe(true))
    await check('Capture leaves focus inside modal', async () => expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true))
    await dialog.getByRole('button', { name: 'Close dialog', exact: true }).focus()
    await page.keyboard.press('Shift+Tab')
    const focus = await dialog.evaluate(element => ({
      inside: element.contains(document.activeElement),
      tag: document.activeElement?.tagName,
      className: document.activeElement?.className,
      nativeModal: element.matches(':modal'),
    }))
    await check('Backward Tab does not focus a background control', () => expect(focus.inside || focus.tag === 'BODY', JSON.stringify(focus)).toBe(true))
    await check('Keyboard traversal preserves native modality', () => expect(focus.nativeModal).toBe(true))
    await dialog.getByRole('button', { name: 'Close dialog', exact: true }).focus()
    await page.locator('.skip-link').evaluate(element => (element as HTMLElement).focus())
    await check('Background skip link is inert while dialog is open', () => uiExpect(page.locator('.skip-link')).not.toBeFocused())
    await check('Background focus attempt keeps focus in the modal', async () => expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true))
    await page.keyboard.press('Escape')
    await check('Escape closes the drawer', () => uiExpect(dialog).toHaveCount(0))
    await check('Closing restores focus to the source trigger', () => uiExpect(source).toBeFocused())
    await check('No API writes or external requests were attempted', () => expect(blocked).toEqual([]))
  } catch (error) {
    failure = error
    await page.screenshot({ path: join(artifacts, 'failure.png'), fullPage: false }).catch(() => undefined)
  } finally {
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ mode: 'read-only live browser', assertionCount: checks.length, checks, blocked, failure: failure instanceof Error ? failure.stack : failure }, null, 2))
    await context.close()
    await browser.close()
    console.log(`MOBILE DRAWER: ${checks.length} assertions passed. Artifacts: ${artifacts}`)
  }
  if (failure) throw failure
}, 45_000)