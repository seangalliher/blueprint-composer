import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import { canonicalArtifactJson } from '../domain/capabilities'
import { initialProcessCatalog } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'
import { parseRecentWork, recentWorkKey, recordRecentWork, serializeRecentWork } from './home'
import { navigationSearch } from './navigation'
import { mockBlueprintRevisionHistory, openWorkflowsButton, openWorkspaceView, workspaceNavigation } from './test-navigation'
import { expectNoAccessibilityViolations } from './test-accessibility'
import { bootstrapFixture, emptyHistory, fixtureUrl, retainedFixture } from './browser-test-harness'

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('explores connected process maps without changing catalog context or records', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'process-map-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      const originals = getSeedBlueprints()
      const templates = originals.map((blueprint, index) => index === 0 ? { ...blueprint, version: blueprint.version + 1 } : blueprint)
      const catalog = initialProcessCatalog(templates)
      catalog[0].workflows = [
        { name: 'Prior review draft', url: fixtureUrl, blueprintVersion: originals[0].version, lifecycle: 'draft', verification: 'user-linked', linkedAt: '2026-09-12T00:00:00.000Z' },
        { name: 'Current review draft', url: fixtureUrl.replace('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'), blueprintVersion: templates[0].version, lifecycle: 'draft', verification: 'browser-verified', linkedAt: '2026-09-12T00:00:00.000Z' },
      ]
      catalog.push({ ...catalog[0], id: 'process-another-quality', name: 'A very long process name that stays inside its map node and has a clearly distinguishable identity', ownerRole: 'An equally descriptive accountable operations owner', workflows: [] })
      catalog.push({ ...catalog[1], id: 'process-missing-blueprint', name: 'Source not loaded', blueprintId: 'missing-source', workflows: [] })
      const originalSnapshot = canonicalArtifactJson({ catalog, templates })
      let unavailable = false
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (request.method() === 'GET' && url.origin === frontend) {
          if (url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(templates) }); return }
          if (url.pathname === '/api/process-catalog') { await route.fulfill(unavailable ? { status: 503, json: { error: 'Map catalog temporarily unavailable.' } } : { json: catalog }); return }
          if (await mockBlueprintRevisionHistory(route, [...originals, ...templates], catalog)) return
          const revision = /^\/api\/(blueprints|processes)\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
          if (revision) {
            const snapshot = (revision[1] === 'blueprints' ? [...originals, ...templates] : catalog).find(item => item.id === revision[2] && item.version === Number(revision[3]))
            await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'Requested source unavailable.' } }); return
          }
          const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
          if (history) { await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit: Number(url.searchParams.get('limit')), offset: 0, total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return }
          if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        }
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await context.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      await page.goto(`${frontend}/?theme=light&view=processes`)
      await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(5)
      const mapMode = page.getByRole('button', { name: 'Process map view', exact: true })
      const listMode = page.getByRole('button', { name: 'Process list view', exact: true })
      await mapMode.focus()
      await page.keyboard.press('Enter')
      await uiExpect(mapMode).toHaveAttribute('aria-pressed', 'true')
      await uiExpect(mapMode).toBeFocused()
      await uiExpect(page.locator('.pc-table')).toHaveCount(0)
      const map = page.getByRole('region', { name: 'Connected process map', exact: true })
      await uiExpect(map.locator('.pc-map-canvas')).toHaveAttribute('data-viewport-ready', 'true')
      await uiExpect(map.locator('.react-flow__node')).toHaveCount(4)
      await uiExpect(map.locator('.react-flow__edge-path')).toHaveCount(3)
      await uiExpect.poll(() => map.locator('.react-flow__edge-path').evaluateAll(paths => paths.every(path => (path.getAttribute('d')?.length ?? 0) > 10))).toBe(true)
      const edgeStartsAtPort = () => map.locator('.pc-map-canvas').evaluate(element => {
        const port = element.querySelector('[data-id="catalog"] .react-flow__handle.source')!.getBoundingClientRect()
        const path = element.querySelector<SVGPathElement>('.react-flow__edge-path')!
        const point = path.getPointAtLength(0)
        const start = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM()!)
        return Math.abs(start.x - port.left - port.width / 2) < 5 && Math.abs(start.y - port.top - port.height / 2) < 5
      })
      await uiExpect.poll(edgeStartsAtPort).toBe(true)
      if (viewport.width === 1440) {
        await page.setViewportSize({ width: 390, height: 844 })
        await uiExpect(map.locator('[data-id="catalog"] .react-flow__handle.source')).toHaveClass(/react-flow__handle-left/)
        await uiExpect.poll(edgeStartsAtPort).toBe(true)
        await page.setViewportSize(viewport)
        await uiExpect(map.locator('[data-id="catalog"] .react-flow__handle.source')).toHaveClass(/react-flow__handle-right/)
        await uiExpect.poll(edgeStartsAtPort).toBe(true)
      }
      await uiExpect(map).toContainText('Business-area membership / not execution order')
      if (viewport.width === 390) {
        await uiExpect.poll(() => map.locator('.pc-map-canvas').evaluate(element => {
          const bounds = element.getBoundingClientRect()
          const root = element.querySelector('[data-id="catalog"]')!.getBoundingClientRect()
          const first = element.querySelector('.react-flow__node-catalog:nth-child(2)')!.getBoundingClientRect()
          return root.top >= bounds.top && root.left >= bounds.left && root.right <= bounds.right
            && first.top >= root.bottom && first.left >= bounds.left && first.right <= bounds.right && first.bottom <= bounds.bottom - 56
        })).toBe(true)
      }
      await uiExpect.poll(async () => {
        const scale = Number(/scale\(([^)]+)\)/.exec((await map.locator('.react-flow__viewport').getAttribute('style')) ?? '')?.[1])
        return Number((await map.getByLabel('Process map zoom').textContent())!.replace('%', '')) === Math.round(scale * 100)
      }).toBe(true)
      const initialZoom = Number((await map.getByLabel('Process map zoom').textContent())!.replace('%', ''))
      await map.getByRole('button', { name: 'Zoom in process map', exact: true }).click()
      await uiExpect.poll(async () => Number((await map.getByLabel('Process map zoom').textContent())!.replace('%', ''))).toBeGreaterThan(initialZoom)
      await map.getByRole('button', { name: 'Zoom out process map', exact: true }).click()
      await map.getByRole('button', { name: 'Fit process map', exact: true }).click()
      await map.screenshot({ path: join(artifacts, `overview-${viewport.width}.png`) })
      const areaSelect = map.getByLabel('Map business area', { exact: true })
      await areaSelect.focus()
      await areaSelect.press('ArrowDown')
      await uiExpect(areaSelect).toBeFocused()
      const firstArea = await areaSelect.inputValue()
      await areaSelect.press('ArrowDown')
      await uiExpect(areaSelect).toBeFocused()
      await uiExpect(areaSelect).not.toHaveValue(firstArea)
      await areaSelect.selectOption('all')
      const areaButton = map.getByRole('button', { name: `Explore business area ${catalog[0].businessArea}`, exact: true })
      await areaButton.focus()
      await page.keyboard.press('Enter')
      await uiExpect(map.locator('.pc-map-location')).toBeFocused()
      await uiExpect(map.locator('.pc-map-location')).toContainText(catalog[0].businessArea)
      await uiExpect(map.locator('.react-flow__node')).toHaveCount(3)
      await uiExpect(map.locator('.react-flow__edge-path')).toHaveCount(2)
      const processNode = map.locator(`[data-id="process:${catalog[0].id}"]`)
      await uiExpect(processNode).toContainText(`Blueprint v${templates[0].version} / 1 on source`)
      await uiExpect(processNode).toContainText('2 workflow links')
      await uiExpect.poll(() => map.locator('.pc-map-node').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1))).toBe(true)
      await map.screenshot({ path: join(artifacts, `area-${viewport.width}.png`) })
      const pane = map.locator('.react-flow__pane')
      await pane.scrollIntoViewIfNeeded()
      const box = (await pane.boundingBox())!
      const beforePan = await map.locator('.react-flow__viewport').getAttribute('style')
      await page.mouse.move(box.x + box.width - 12, box.y + 24)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width - 82, box.y + 54, { steps: 6 })
      await page.mouse.up()
      await uiExpect.poll(() => map.locator('.react-flow__viewport').getAttribute('style')).not.toBe(beforePan)
      const pannedViewport = await map.locator('.react-flow__viewport').getAttribute('style')
      await page.getByRole('button', { name: 'Refresh process catalog', exact: true }).click()
      await uiExpect(page.locator('.pc-list')).toHaveAttribute('aria-busy', 'false')
      await uiExpect(map.locator('.react-flow__viewport')).toHaveAttribute('style', pannedViewport!)
      await processNode.getByRole('button', { name: `Select process ${catalog[0].name}`, exact: true }).focus()
      await page.keyboard.press('Enter')
      await uiExpect(page.locator('#process-workspace-title')).toBeFocused()
      await uiExpect(page.locator('#process-workspace-title')).toHaveText(catalog[0].name)
      expect(new URL(page.url()).searchParams.get('processVersion')).toBe(String(catalog[0].version))
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(templates[0].version))
      await openWorkflowsButton(page).click()
      await uiExpect(page.getByRole('region', { name: 'Registered workflows', exact: true })).toContainText('Current review draft')
      await uiExpect(page.getByRole('region', { name: 'Other blueprint versions', exact: true })).toContainText(`Blueprint v${originals[0].version}`)
      await openWorkspaceView(page, 'Processes')
      await uiExpect(map.locator('.pc-map-location')).toContainText(catalog[0].businessArea)
      await page.getByLabel('Search processes', { exact: true }).fill(catalog[1].name)
      await uiExpect(map.locator('.pc-map-empty')).toContainText('No matching processes in this business area')
      await map.locator('.pc-map-location').getByRole('button', { name: 'All business areas', exact: true }).click()
      await uiExpect(map.locator('.react-flow__node')).toHaveCount(2)
      await listMode.click()
      await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(1)
      await uiExpect(page.getByLabel('Search processes', { exact: true })).toHaveValue(catalog[1].name)
      await mapMode.click()
      await page.getByLabel('Search processes', { exact: true }).fill('nothing-in-the-catalog')
      await uiExpect(page.getByRole('heading', { name: 'No matching processes', exact: true })).toBeVisible()
      await uiExpect(map).toHaveCount(0)
      await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
      await page.getByLabel('Filter processes by workflow links', { exact: true }).selectOption('linked')
      await uiExpect(map.locator('.pc-map-footer')).toContainText('1 filtered process')
      await page.getByLabel('Filter processes by workflow links', { exact: true }).selectOption('all')
      await map.getByLabel('Map business area', { exact: true }).selectOption(`area:${encodeURIComponent(catalog[1].businessArea)}`)
      await uiExpect(map.locator('[data-id="process:process-missing-blueprint"]')).toContainText('Blueprint unavailable')
      await page.getByRole('button', { name: 'New process', exact: true }).click()
      await page.getByLabel('Process name', { exact: true }).fill('Map session draft')
      await page.getByLabel('Owner role', { exact: true }).fill('Map draft owner')
      const draftArea = await page.getByLabel('Business area', { exact: true }).inputValue()
      const draftId = new URL(page.url()).searchParams.get('processId')!
      await openWorkspaceView(page, 'Processes')
      await map.getByLabel('Map business area', { exact: true }).selectOption(`area:${encodeURIComponent(draftArea)}`)
      await uiExpect(map.locator(`[data-id="process:${draftId}"]`)).toContainText('Unsaved')
      await listMode.click()
      await uiExpect(page.locator('.pc-table')).toContainText('Map session draft')
      await mapMode.click()
      await map.getByRole('button', { name: 'Select process Map session draft', exact: true }).click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Map draft owner')
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
      unavailable = true
      await page.getByRole('button', { name: 'Refresh process catalog', exact: true }).click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Map catalog temporarily unavailable.' })).toBeVisible()
      await uiExpect(mapMode).toHaveAttribute('aria-pressed', 'true')
      unavailable = false
      await page.getByRole('alert').getByRole('button', { name: 'Retry', exact: true }).click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Map catalog temporarily unavailable.' })).toHaveCount(0)
      await page.reload()
      await uiExpect(mapMode).toHaveAttribute('aria-pressed', 'true')
      await uiExpect(map.locator('.pc-map-location')).toHaveText('All business areas')
      expect(await page.evaluate(() => localStorage.getItem('pbc.process-catalog-layout'))).toBe('map')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.goto(`${frontend}/?theme=dark&view=processes`)
      await uiExpect(map.locator('.react-flow__node')).toHaveCount(4)
      await map.screenshot({ path: join(artifacts, `dark-${viewport.width}.png`) })
      await page.evaluate(() => localStorage.setItem('pbc.process-catalog-layout', 'invalid'))
      await page.reload()
      await uiExpect(listMode).toHaveAttribute('aria-pressed', 'true')
      expect(canonicalArtifactJson({ catalog, templates })).toBe(originalSnapshot)
      await context.close()
    }
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ viewports: [1440, 390], membershipOnly: true, zoomPanFit: true, filtersAndDrafts: true, exactRevisions: true, writes: 0, pageErrors, forbiddenRequests }, null, 2))
  } finally { await browser.close(); await frontendServer.close() }
}, 120_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('resumes exact work on Home and keeps unknown outcomes separate from examples', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'home-dashboard-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      const originals = getSeedBlueprints()
      const source = originals[0]
      const templates = originals.map((blueprint, index) => index === 0 ? { ...blueprint, version: blueprint.version + 1, reviewStatus: 'draft' as const } : blueprint)
      const catalog = initialProcessCatalog(templates)
      const workflow = { name: 'Recorded review draft', url: fixtureUrl, blueprintVersion: source.version, lifecycle: 'draft' as const, verification: 'browser-verified' as const, linkedAt: '2026-09-12T00:00:00.000Z' }
      catalog[0].workflows = [workflow]
      catalog[2].workflows = [{ ...workflow, blueprintVersion: templates[2].version }]
      const retainedProcess = structuredClone(catalog[0])
      catalog[0] = { ...catalog[0], version: catalog[0].version + 1 }
      const originalSnapshot = canonicalArtifactJson({ originals, templates, catalog })
      let catalogUnavailable = false
      let bootstrapUnavailable = false
      let allHistoryUnavailable = false
      const historyReads: string[] = []
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === frontend && request.method() === 'GET') {
          if (url.pathname === '/api/bootstrap') {
            await route.fulfill(bootstrapUnavailable ? { status: 503, json: { error: 'Fixture blueprint listing unavailable.' } } : { json: bootstrapFixture(templates) }); return
          }
          if (url.pathname === '/api/process-catalog') {
            await route.fulfill(catalogUnavailable ? { status: 503, json: { error: 'Fixture process listing unavailable.' } } : { json: catalog }); return
          }
          if (await mockBlueprintRevisionHistory(route, [...originals, ...templates], catalog)) return
          const revision = /^\/api\/(blueprints|processes)\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
          if (revision) {
            const snapshot = (revision[1] === 'blueprints' ? [...originals, ...templates] : [retainedProcess, ...catalog]).find(record => record.id === revision[2] && record.version === Number(revision[3]))
            await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'Exact fixture revision unavailable.' } }); return
          }
          const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
          if (history) {
            historyReads.push(history[1])
            if (allHistoryUnavailable || history[1] === catalog[1].id) { await route.fulfill({ status: 503, json: { error: 'Fixture history unavailable.' } }); return }
            const retained = history[1] === catalog[0].id ? retainedFixture(catalog[0], source, 'failed', false) : emptyHistory()
            await route.fulfill({ json: { ...retained, processId: history[1], page: { limit: Number(url.searchParams.get('limit')), offset: 0, total: retained.jobs.length ? 2 : 0, hasMore: retained.jobs.length > 0 }, executionClaim: 'NOT_INFERRED' } }); return
          }
          if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        }
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await context.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('dialog', dialog => void dialog.accept())
      const home = page.getByRole('region', { name: 'Home', exact: true })
      await page.goto(`${frontend}/?theme=light&view=home`)
      await uiExpect(page).toHaveURL(/view=home/)
      await uiExpect(home.getByRole('heading', { name: 'Home', exact: true })).toBeVisible()
      await uiExpect(home.locator('.home-metrics > div').filter({ hasText: 'Saved processes' }).locator('dd')).toHaveText('3')
      await uiExpect(home.locator('.home-metrics > div').filter({ hasText: 'Registered workflows' }).locator('dd')).toHaveText('1Unique linked identities / not active runs')
      await uiExpect(home.locator('.home-metrics')).toContainText('not active runs')
      await uiExpect(home.locator('.home-metrics')).toContainText('Not connected')
      await uiExpect(home.locator('.home-outcome-row')).toHaveCount(3)
      await uiExpect(home.locator('.home-outcome-row').first()).toContainText('Not measured')
      await uiExpect(home.locator('.home-value')).not.toContainText('$')
      await uiExpect(home.locator('.home-attention-list')).toContainText('Recorded draft job failed')
      await uiExpect(home.locator('.home-history-status')).toContainText('2 of 3 processes checked')
      await uiExpect(home.locator('.home-history-status')).toContainText('Limited coverage')
      await uiExpect(home.getByRole('alert').filter({ hasText: 'History unavailable for' })).toBeVisible()
      const readCount = historyReads.length
      allHistoryUnavailable = true
      await home.getByRole('button', { name: 'Refresh Home', exact: true }).click()
      await uiExpect(home.getByRole('alert')).toHaveText('History unavailable for 3 of 3 processes.')
      await uiExpect(home.locator('.home-history-errors li')).toHaveCount(3)
      expect(historyReads.length - readCount).toBe(3)
      allHistoryUnavailable = false
      await home.getByRole('button', { name: 'Refresh Home', exact: true }).click()
      await uiExpect(home.locator('.home-history-status')).toContainText('2 of 3 processes checked')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: join(artifacts, `home-${viewport.width}.png`), fullPage: true })
      await expectNoAccessibilityViolations(page, `${viewport.width}: Home`)
      const navigation = await workspaceNavigation(page)
      await uiExpect(navigation.getByRole('link')).toHaveCount(5)
      await uiExpect(navigation.getByRole('link', { name: 'Samples', exact: true })).toHaveCount(0)
      await uiExpect(navigation.getByRole('link', { name: 'Guided demo', exact: true })).toHaveCount(1)
      await uiExpect(navigation.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page')
      if (viewport.width === 390) await page.keyboard.press('Escape')
      await home.getByRole('link', { name: 'Inspect history', exact: true }).click()
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe(String(source.version))
      expect(new URL(page.url()).searchParams.get('processVersion')).toBe(String(catalog[0].version))
      expect(new URL(page.url()).searchParams.get('view')).toBe('workflows')
      expect(forbiddenRequests).toEqual([])
      // The visit is recorded once the page has its data, and the next step loads another page, so wait until it is on record.
      await uiExpect.poll(async () => parseRecentWork(await page.evaluate(key => localStorage.getItem(key), recentWorkKey)).some(entry => entry.context.view === 'workflows'), { timeout: 20_000 }).toBe(true)

      const oldContext = { view: 'blueprint' as const, process: retainedProcess, blueprint: source, nodeId: source.nodes[1].id }
      const oldLocation = `${frontend}/${navigationSearch(oldContext, '?theme=light')}`
      await page.goto(oldLocation)
      await uiExpect(page.locator('.model-heading')).toContainText('Retained revision / read only')
      await openWorkspaceView(page, 'Home')
      await home.getByRole('button', { name: `Pin ${source.name} / Design`, exact: true }).click()
      await uiExpect(home.getByRole('button', { name: `Unpin ${source.name} / Design`, exact: true })).toHaveAttribute('aria-pressed', 'true')
      await page.reload()
      await home.getByRole('button', { name: 'Pinned (1)', exact: true }).click()
      await uiExpect(home.locator('.home-work-list li')).toHaveCount(1)
      const stored = await page.evaluate(key => localStorage.getItem(key), recentWorkKey)
      expect(parseRecentWork(stored).some(entry => entry.pinned && entry.context.process?.version === retainedProcess.version && entry.context.blueprint?.version === source.version && entry.context.nodeId === source.nodes[1].id)).toBe(true)
      expect(stored).not.toContain(source.name)
      expect(stored).not.toContain(source.sources[0].text)
      await home.getByRole('button', { name: 'Clear recent', exact: true }).click()
      await uiExpect(home.locator('.home-work-list li')).toHaveCount(1)
      await home.locator('.home-work-list').getByRole('link').click()
      await uiExpect(page).toHaveURL(oldLocation)
      await openWorkspaceView(page, 'Templates')
      await page.getByLabel('Filter templates by origin', { exact: true }).selectOption('example')
      await uiExpect(page.locator('.template-card')).toHaveCount(templates.length)
      await page.getByLabel('Filter templates by origin', { exact: true }).selectOption('created')
      await uiExpect(page.locator('.template-card')).toHaveCount(0)
      await page.getByLabel('Filter templates by origin', { exact: true }).selectOption('all')
      await uiExpect(page.getByRole('button', { name: 'Try quality recovery example', exact: true })).toHaveCount(0)
      await page.getByRole('button', { name: 'Return to blueprint', exact: true }).click()
      await uiExpect(page).toHaveURL(oldLocation)
      await openWorkspaceView(page, 'Home')
      await uiExpect(home.locator('.home-outcomes')).not.toContainText('$')
      expect(parseRecentWork(await page.evaluate(key => localStorage.getItem(key), recentWorkKey)).every(entry => !['home', 'templates'].includes(entry.context.view))).toBe(true)

      await openWorkspaceView(page, 'Processes')
      await page.getByRole('button', { name: 'New process', exact: true }).click()
      await page.getByLabel('Blueprint', { exact: true }).selectOption(templates[1].id)
      await page.getByLabel('Process name', { exact: true }).fill('Home resume process')
      await page.getByLabel('Owner role', { exact: true }).fill('Retained Home owner')
      const newDraftId = new URL(page.url()).searchParams.get('processId')!
      await openWorkspaceView(page, 'Home')
      await uiExpect(home.locator('.home-unfinished')).toContainText('Home resume process')
      expect(await page.evaluate(key => localStorage.getItem(key), recentWorkKey)).not.toContain(newDraftId)
      await home.getByRole('button', { name: 'Resume Home resume process', exact: true }).click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Retained Home owner')
      await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(templates[1].id)
      expect(new URL(page.url()).searchParams.get('processId')).toBe(newDraftId)
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click()

      await openWorkspaceView(page, 'Templates')
      await page.getByRole('article', { name: source.name, exact: true }).getByRole('link', { name: source.name, exact: true }).click()
      if (viewport.width === 390) await page.getByRole('button', { name: 'Step inspector', exact: true }).click()
      await page.getByLabel('Step label', { exact: true }).fill('Home retained blueprint change')
      await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
      await openWorkspaceView(page, 'Home')
      await home.getByRole('button', { name: `Resume ${source.name}`, exact: true }).click()
      if (viewport.width === 390) await page.getByRole('button', { name: 'Step inspector', exact: true }).click()
      await uiExpect(page.getByLabel('Step label', { exact: true })).toHaveValue('Home retained blueprint change')
      await openWorkspaceView(page, 'Templates')
      await page.getByRole('button', { name: 'New blueprint', exact: true }).click()
      const drawer = page.getByRole('dialog')
      await drawer.getByLabel('Blueprint name', { exact: true }).fill('Home staged requirements')
      await drawer.getByLabel('Add requirement text', { exact: true }).click()
      await drawer.getByLabel('Document title', { exact: true }).fill('Unfinished source')
      await drawer.getByLabel('Requirement text', { exact: true }).fill('1. Review a request with a named human owner.')
      await page.keyboard.press('Escape')
      await openWorkspaceView(page, 'Home')
      await page.screenshot({ path: join(artifacts, `unfinished-${viewport.width}.png`), fullPage: true })
      await home.getByRole('button', { name: 'Resume Generation inputs: Home staged requirements', exact: true }).click()
      await uiExpect(drawer.getByLabel('Blueprint name', { exact: true })).toHaveValue('Home staged requirements')
      await uiExpect(drawer.getByLabel('Document title', { exact: true })).toHaveValue('Unfinished source')
      await uiExpect(drawer.getByLabel('Requirement text', { exact: true })).toHaveValue('1. Review a request with a named human owner.')
      await page.keyboard.press('Escape')
      expect(forbiddenRequests).toEqual([])

      const unavailableContext = { ...oldContext, process: { id: catalog[0].id, version: catalog[0].version }, blueprint: { id: source.id, version: 999 } }
      const unavailableHistory = recordRecentWork([], unavailableContext, new Date().toISOString()).map(entry => ({ ...entry, pinned: true }))
      await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: recentWorkKey, value: serializeRecentWork(unavailableHistory) })
      await page.reload()
      await home.locator('.home-work-list').getByRole('link', { name: source.name, exact: true }).click()
      await uiExpect(page.getByRole('heading', { name: 'Requested revision unavailable', exact: true })).toBeVisible()
      expect(new URL(page.url()).searchParams.get('blueprintVersion')).toBe('999')
      await openWorkspaceView(page, 'Home')
      catalogUnavailable = true
      await home.getByRole('button', { name: 'Refresh Home', exact: true }).click()
      await uiExpect(home.getByRole('alert').filter({ hasText: 'Process catalog unavailable.' })).toBeVisible()
      await uiExpect(home.locator('.home-heading')).toContainText('Last successful workspace snapshot')
      bootstrapUnavailable = true
      await page.reload()
      await uiExpect(home.locator('.home-metrics > div').filter({ hasText: 'Saved processes' }).locator('dd')).toHaveText('Unknown')
      await uiExpect(home.locator('.home-metrics > div').filter({ hasText: 'Reviewed blueprints' }).locator('dd')).toContainText('Unknown')
      await uiExpect(home.locator('.home-heading')).toContainText('Workspace unavailable')
      await uiExpect(home.locator('.home-heading')).not.toContainText('Last successful')
      await uiExpect(home.locator('.home-outcomes')).toContainText('unavailable')
      await page.screenshot({ path: join(artifacts, `unavailable-${viewport.width}.png`), fullPage: true })
      catalogUnavailable = false
      bootstrapUnavailable = false
      let compactHistory = recordRecentWork([], {
        view: 'blueprint', process: { id: retainedProcess.id, version: retainedProcess.version },
        blueprint: { id: source.id, version: source.version }, nodeId: source.nodes[1].id,
      }, '2026-09-12T09:00:00.000Z').map(entry => ({ ...entry, pinned: true }))
      for (let index = 0; index < 6; index += 1) {
        compactHistory = recordRecentWork(compactHistory, {
          view: 'processes', process: { id: index === 5 ? catalog[0].id : `recent-process-${index}`, version: catalog[0].version },
          blueprint: { id: templates[0].id, version: templates[0].version },
        }, new Date(Date.parse('2026-09-12T10:00:00.000Z') + index * 1000).toISOString())
      }
      const latestContext = { view: 'blueprint' as const, process: { id: catalog[0].id, version: catalog[0].version }, blueprint: { id: templates[0].id, version: templates[0].version }, nodeId: templates[0].nodes[1].id }
      compactHistory = recordRecentWork(compactHistory, latestContext, '2026-09-12T11:00:00.000Z')
      await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: recentWorkKey, value: serializeRecentWork(compactHistory) })
      await page.reload()
      await uiExpect(home.locator('.home-work-list li')).toHaveCount(5)
      const recentLinks = home.locator('.home-work-list').getByRole('link')
      const recentProcessIds = await recentLinks.evaluateAll(elements => elements.map(element => new URL((element as HTMLAnchorElement).href).searchParams.get('processId')))
      expect(recentProcessIds).toEqual([catalog[0].id, 'recent-process-4', 'recent-process-3', 'recent-process-2', 'recent-process-1'])
      expect(new Set(recentProcessIds).size).toBe(5)
      await uiExpect(recentLinks).toHaveText([catalog[0].name, ...[4, 3, 2, 1].map(index => `Revision not loaded: recent-process-${index}`)])
      await uiExpect(recentLinks.first()).toHaveAttribute('href', navigationSearch(latestContext, '?theme=light'))
      expect(parseRecentWork(await page.evaluate(key => localStorage.getItem(key), recentWorkKey))).toHaveLength(compactHistory.length)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: join(artifacts, `recent-five-${viewport.width}.png`), fullPage: true })
      await home.getByRole('button', { name: 'Pinned (1)', exact: true }).click()
      await uiExpect(home.locator('.home-work-list li')).toHaveCount(1)
      await uiExpect(home.locator('.home-work-list').getByRole('link')).toHaveAttribute('href', navigationSearch(compactHistory.find(entry => entry.pinned)!.context, '?theme=light'))
      await home.getByRole('button', { name: 'Recent', exact: true }).click()
      await uiExpect(home.locator('.home-work-list li')).toHaveCount(5)
      await page.evaluate(key => localStorage.setItem(key, '{malformed'), recentWorkKey)
      await page.reload()
      await uiExpect(home.getByRole('alert').filter({ hasText: 'Recent work could not be restored' })).toBeVisible()
      await home.getByRole('button', { name: 'Clear recent', exact: true }).click()
      await uiExpect(home.getByRole('alert').filter({ hasText: 'Recent work could not be restored' })).toHaveCount(0)
      expect(parseRecentWork(await page.evaluate(key => localStorage.getItem(key), recentWorkKey))).toEqual([])
      expect(canonicalArtifactJson({ originals, templates, catalog })).toBe(originalSnapshot)
      await context.close()
    }
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ viewports: [1440, 390], exactResume: true, sessionDrafts: true, unknownOutcomes: true, examplesIsolated: true, writes: 0, pageErrors, forbiddenRequests }, null, 2))
  } finally { await browser.close(); await frontendServer.close() }
}, 120_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('keeps workspace links contextual and the mobile drawer keyboard-accessible', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'process-navigation-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      const templates = getSeedBlueprints()
      const catalog = initialProcessCatalog(templates)
      const originalSnapshots = JSON.stringify({ templates, catalog })
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === frontend && request.method() === 'GET') {
          if (url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(templates) }); return }
          if (url.pathname === '/api/process-catalog') { await route.fulfill({ json: catalog }); return }
          const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
          if (history && catalog.some(record => record.id === history[1])) {
            await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit: Number(url.searchParams.get('limit') ?? '50'), offset: Number(url.searchParams.get('offset') ?? '0'), total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return
          }
          if (await mockBlueprintRevisionHistory(route, templates, catalog)) return
          if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        }
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await context.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      await page.goto(`${frontend}/?theme=light&view=processes`)
      await uiExpect(page.getByRole('button', { name: 'New process', exact: true })).toBeEnabled()
      await uiExpect(page.locator('.process-catalog-view')).toHaveAttribute('data-presentation', 'catalog')
      await uiExpect(page.locator('.pc-detail, .library-model, .library-panel')).toHaveCount(0)
      await uiExpect(page.getByRole('tablist')).toHaveCount(0)
      await uiExpect(page.getByRole('button', { name: 'New blueprint', exact: true })).toHaveCount(0)
      await uiExpect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toHaveText('Processes')
      const catalogWidth = await page.locator('.pc-list').evaluate(element => {
        const container = element.closest('.process-catalog-view')!
        const style = getComputedStyle(container)
        return { actual: element.getBoundingClientRect().width, available: container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) }
      })
      expect(catalogWidth.actual).toBeCloseTo(catalogWidth.available, 0)
      const navigation = await workspaceNavigation(page)
      await uiExpect(navigation.getByRole('link')).toHaveCount(5)
      await uiExpect(navigation.getByRole('link', { name: 'Processes', exact: true })).toHaveAttribute('aria-current', 'page')
      if (viewport.width === 390) {
        await page.keyboard.press('Escape')
        await uiExpect(page.getByRole('dialog', { name: 'Navigation', exact: true })).toHaveCount(0)
        await uiExpect(page.getByRole('button', { name: 'Open navigation', exact: true })).toBeFocused()
      } else {
        const catalogLocation = page.url()
        const expandedWidth = (await page.locator('.app-sidebar').boundingBox())!.width
        const collapse = page.getByRole('button', { name: 'Collapse navigation', exact: true })
        await collapse.focus()
        await page.keyboard.press('Enter')
        const expand = page.getByRole('button', { name: 'Expand navigation', exact: true })
        await uiExpect(expand).toBeFocused()
        await uiExpect(expand).toHaveAttribute('aria-expanded', 'false')
        await uiExpect.poll(async () => (await page.locator('.app-sidebar').boundingBox())?.width).toBe(64)
        expect(expandedWidth).toBeGreaterThan(64)
        expect(page.url()).toBe(catalogLocation)
        for (const label of ['Home', 'Processes', 'Templates', 'Guided demo', 'Observations']) {
          await uiExpect(navigation.getByRole('link', { name: label, exact: true })).toHaveAttribute('title', label)
        }
        await page.screenshot({ path: join(artifacts, 'navigation-collapsed.png') })
        await page.reload()
        await uiExpect(expand).toBeVisible()
        await uiExpect(page.locator('.app-layout')).toHaveClass(/navigation-collapsed/)
        await page.setViewportSize({ width: 390, height: 844 })
        const mobileNavigation = await workspaceNavigation(page)
        await uiExpect(mobileNavigation.getByRole('link', { name: 'Processes', exact: true }).locator('span')).toBeVisible()
        await page.keyboard.press('Escape')
        await uiExpect(page.getByRole('button', { name: 'Open navigation', exact: true })).toBeFocused()
        await page.setViewportSize(viewport)
        await uiExpect(expand).toBeVisible()
        await expand.click()
        await uiExpect(collapse).toBeFocused()
        await uiExpect(collapse).toHaveAttribute('aria-expanded', 'true')
        await uiExpect(page.locator('.app-layout')).not.toHaveClass(/navigation-collapsed/)
        await page.reload()
        await uiExpect(collapse).toBeVisible()
      }
      await page.screenshot({ path: join(artifacts, `catalog-${viewport.width}.png`) })
      await page.getByLabel('Search processes', { exact: true }).fill(catalog[0].name)
      await uiExpect(page.locator('.pc-process-button')).toHaveCount(1)
      await page.locator('.pc-process-button').click()
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      expect(new URL(page.url()).searchParams.get('processId')).toBe(catalog[0].id)
      await openWorkspaceView(page, 'Templates')
      await uiExpect(page.getByRole('searchbox', { name: 'Search templates', exact: true })).toBeVisible()
      await uiExpect(page.locator('.template-card')).toHaveCount(getSeedBlueprints().length)
      await uiExpect(page.getByRole('button', { name: 'New blueprint', exact: true })).toBeVisible()
      await uiExpect(page.getByRole('button', { name: 'New process', exact: true })).toBeHidden()
      await uiExpect(page.locator('.library-model, .library-panel')).toHaveCount(0)
      await uiExpect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toHaveText('Templates')
      await page.screenshot({ path: join(artifacts, `templates-${viewport.width}.png`) })
      await expectNoAccessibilityViolations(page, `${viewport.width}: Templates`)
      const chosen = templates[1]
      await page.getByLabel('Search templates', { exact: true }).fill(chosen.name)
      await page.getByLabel('Filter templates by domain', { exact: true }).selectOption(chosen.domain)
      await page.getByLabel('Filter templates by review status', { exact: true }).selectOption(chosen.reviewStatus === 'draft' ? 'reviewed' : 'draft')
      await uiExpect(page.locator('.template-card')).toHaveCount(0)
      await uiExpect(page.getByRole('heading', { name: 'No matching templates', exact: true })).toBeVisible()
      await page.getByLabel('Filter templates by review status', { exact: true }).selectOption(chosen.reviewStatus)
      await uiExpect(page.locator('.template-card')).toHaveCount(1)
      await page.getByRole('article', { name: chosen.name, exact: true }).getByRole('button', { name: 'Use template', exact: true }).click()
      await uiExpect(page.locator('.pc-detail-heading')).toContainText('New business process')
      await uiExpect(page.getByLabel('Process name', { exact: true })).toHaveValue(chosen.name)
      await uiExpect(page.getByLabel('Business area', { exact: true })).toHaveValue(chosen.bpc?.bpcAreaTitle ?? chosen.domain)
      await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(chosen.id)
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('')
      await uiExpect(page.getByLabel('Outcome description', { exact: true })).toHaveValue('')
      await uiExpect(page.getByLabel('Outcome metric', { exact: true })).toHaveValue('')
      await uiExpect(openWorkflowsButton(page)).toBeDisabled()
      const association = new URL(page.url()).searchParams
      expect(association.get('blueprintId')).toBe(chosen.id)
      expect(association.get('blueprintVersion')).toBe(String(chosen.version))
      expect(association.get('processId')).toMatch(/^process-[0-9a-f-]{36}$/)
      expect(catalog.some(record => record.id === association.get('processId'))).toBe(false)
      expect(catalog.some(record => record.blueprintId === chosen.id)).toBe(true)
      expect(forbiddenRequests).toEqual([])
      await page.getByLabel('Owner role', { exact: true }).fill('Template association draft owner')
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
      await uiExpect(page.getByRole('dialog', { name: 'Discard process changes?', exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Template association draft owner')
      await page.screenshot({ path: join(artifacts, `template-association-${viewport.width}.png`) })
      await page.getByRole('button', { name: 'Open blueprint', exact: true }).click()
      await uiExpect(page.locator('.model-heading h2')).toHaveText(chosen.name)
      await uiExpect(page.locator('.template-association')).toContainText(`Unbound template. Source blueprint v${chosen.version}`)
      await uiExpect(page.getByRole('navigation', { name: 'Blueprint views', exact: true }).getByRole('button', { name: 'Workflows', exact: true })).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'New blueprint', exact: true })).toBeVisible()
      expect(new URL(page.url()).searchParams.has('processId')).toBe(false)
      expect(new URL(page.url()).searchParams.get('blueprintId')).toBe(chosen.id)
      const templateNavigation = await workspaceNavigation(page)
      await uiExpect(templateNavigation.getByRole('link', { name: 'Templates', exact: true })).toHaveAttribute('aria-current', 'page')
      if (viewport.width === 390) {
        await page.keyboard.press('Escape')
        await uiExpect(page.getByRole('button', { name: 'Open navigation', exact: true })).toBeFocused()
      }
      await openWorkspaceView(page, 'Processes')
      await uiExpect(page.getByLabel('Search processes', { exact: true })).toHaveValue(catalog[0].name)
      await page.getByLabel('Search processes', { exact: true }).fill(chosen.name)
      await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(2)
      await page.locator('.pc-process-button').filter({ has: page.locator('.pc-unsaved') }).click()
      await uiExpect(page.getByLabel('Owner role', { exact: true })).toHaveValue('Template association draft owner')
      await uiExpect(page.getByLabel('Blueprint', { exact: true })).toHaveValue(chosen.id)
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click()
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
      await uiExpect(page.getByLabel('Search processes', { exact: true })).toHaveValue(chosen.name)
      await uiExpect(page.locator('.pc-table tbody tr')).toHaveCount(1)
      await uiExpect(page.locator('.pc-unsaved')).toHaveCount(0)
      await openWorkspaceView(page, 'Templates')
      await uiExpect(page.getByLabel('Search templates', { exact: true })).toHaveValue(chosen.name)
      await uiExpect(page.getByLabel('Filter templates by domain', { exact: true })).toHaveValue(chosen.domain)
      await uiExpect(page.getByLabel('Filter templates by review status', { exact: true })).toHaveValue(chosen.reviewStatus)
      await page.getByRole('button', { name: 'Clear template search', exact: true }).click()
      await page.getByLabel('Filter templates by domain', { exact: true }).selectOption('all')
      await page.getByLabel('Filter templates by review status', { exact: true }).selectOption('all')
      await uiExpect(page.locator('.template-card')).toHaveCount(templates.length)
      expect(JSON.stringify({ templates, catalog })).toBe(originalSnapshots)
      await openWorkspaceView(page, 'Processes')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await context.close()
    }
    expect(forbiddenRequests).toEqual([])
    expect(pageErrors).toEqual([])
  } finally {
    await writeFile(join(artifacts, 'navigation-validation.json'), JSON.stringify({ frontend, forbiddenRequests, pageErrors }, null, 2))
    await browser.close()
    await frontendServer.close()
  }
}, 120_000)

