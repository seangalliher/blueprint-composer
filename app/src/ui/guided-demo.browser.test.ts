import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium, type Page } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import type { ProcessNode } from '../domain/contracts'
import { initialProcessCatalog } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'
import { canonicalArtifactJson } from '../domain/capabilities'
import { demoCatalog, demoStages } from '../domain/guided-demo'
import { parseRecentWork, recentWorkKey } from './home'
import { navigationSearch } from './navigation'
import { mockBlueprintRevisionHistory, openWorkspaceView, workspaceNavigation } from './test-navigation'
import { expectNoAccessibilityViolations } from './test-accessibility'
import { bootstrapFixture, emptyHistory } from './browser-test-harness'

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('walks the guided demo from catalog to outcomes without workspace, native, or ERP effects', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'guided-demo-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const writeAttempts: string[] = []
  const pageErrors: string[] = []
  const screenshots: string[] = []
  const checks: string[] = []
  const demoSection = (page: Page) => page.locator('section.guided-demo')
  const footerNext = (page: Page) => demoSection(page).locator('.demo-footer .button-primary')
  const stageTitle = (page: Page) => demoSection(page).locator('.demo-stage-heading h3')
  const journeyStep = (page: Page, index: number) => demoSection(page).locator('.demo-journey li').nth(index).getByRole('button')
  const advance = async (page: Page, title: string) => {
    await footerNext(page).click()
    await uiExpect(stageTitle(page)).toHaveText(title)
    await uiExpect(stageTitle(page)).toBeFocused()
    expect(await demoSection(page).locator('.demo-journey').evaluate(strip => {
      const active = strip.querySelector('[aria-current="step"]')!.getBoundingClientRect()
      const bounds = strip.getBoundingClientRect()
      return active.left >= bounds.left - 1 && active.right <= bounds.right + 1
    })).toBe(true)
  }
  const buildDemoBlueprint = async (page: Page) => {
    await advance(page, demoStages[2].title)
    await uiExpect(demoSection(page).locator('.demo-notice')).toContainText('No AI call or workspace save was made.')
  }
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const mobile = viewport.width === 390
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true })
      const templates = getSeedBlueprints()
      const catalog = initialProcessCatalog(templates)
      const source = templates[0]
      const workspaceSnapshot = canonicalArtifactJson({ templates, catalog })
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === frontend && request.method() === 'GET') {
          if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
          if (url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(templates) }); return }
          if (url.pathname === '/api/process-catalog') { await route.fulfill({ json: catalog }); return }
          const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
          if (history) { await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit: Number(url.searchParams.get('limit') ?? '50'), offset: 0, total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return }
          const revision = /^\/api\/(blueprints|processes)\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
          if (revision) {
            const snapshot = (revision[1] === 'blueprints' ? templates as { id: string; version: number }[] : catalog).find(record => record.id === revision[2] && record.version === Number(revision[3]))
            await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'Exact fixture revision unavailable.' } }); return
          }
          if (await mockBlueprintRevisionHistory(route, templates, catalog)) return
        }
        if (request.method() !== 'GET') writeAttempts.push(`${request.method()} ${url.pathname}`)
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await context.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      const demo = demoSection(page)
      const heading = stageTitle(page)
      const next = footerNext(page)
      const shot = async (name: string) => {
        const file = join(artifacts, `guided-demo-${name}-${viewport.width}.png`)
        await page.screenshot({ path: file, fullPage: true })
        screenshots.push(file)
      }
      const noOverflow = async (stage: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect([stage, ...await demo.evaluate(root => [root, ...root.querySelectorAll<HTMLElement>('*')]
          .filter(element => element.scrollWidth - element.clientWidth > 1
            && !(element instanceof HTMLSelectElement || element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
            && !element.closest('.flow-wrap')
            && !element.closest('.demo-journey')
            && !element.parentElement?.closest('.outcome-chart-frame')
            && getComputedStyle(element).overflowX === 'visible')
          .map(element => `${element.tagName}.${element.className}`))]).toEqual([stage])
      }
      const textFits = async (selector: string, parts: string) => demo.locator(selector).evaluateAll((nodes, selection) => nodes.flatMap(node => {
        const box = node.getBoundingClientRect()
        const items = [...node.querySelectorAll<HTMLElement>(selection)]
        const overlapping = items.filter((item, index) => items.slice(index + 1).some(other => {
          if (item.contains(other) || other.contains(item)) return false
          const left = item.getBoundingClientRect()
          const right = other.getBoundingClientRect()
          return left.left < right.right - 1 && right.left < left.right - 1 && left.top < right.bottom - 1 && right.top < left.bottom - 1
        }))
        const clipped = items.filter(item => item.scrollWidth > item.clientWidth + 1)
        const outside = items.filter(item => {
          const rect = item.getBoundingClientRect()
          return rect.right > box.right + 1 || rect.left < box.left - 1
        })
        return [...overlapping, ...clipped, ...outside].map(item => `${item.tagName}.${item.className}`)
      }), parts)

      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: source.id, version: source.version }, nodeId: source.nodes[1].id }, '?theme=light')}`)
      await uiExpect(page.locator('.model-heading h2')).toHaveText(source.name)
      await uiExpect(page.locator('.blueprint-canvas')).toHaveAttribute('data-viewport-ready', 'true')
      await expectNoAccessibilityViolations(page, `${viewport.width}: Design view`)
      const workspaceLocation = page.url()
      const recentBaseline = await page.evaluate(key => localStorage.getItem(key), recentWorkKey)
      expect(parseRecentWork(recentBaseline)).toHaveLength(1)

      const navigation = await workspaceNavigation(page)
      await uiExpect(navigation.getByRole('link')).toHaveCount(5)
      await navigation.getByRole('link', { name: 'Guided demo', exact: true }).press('Enter')
      await uiExpect(page).toHaveURL(/[?&]view=demo(?:&|$)/)
      if (mobile) await uiExpect(page.getByRole('dialog', { name: 'Navigation', exact: true })).toHaveCount(0)
      expect([...new URL(page.url()).searchParams.keys()].sort()).toEqual(['theme', 'view'])
      await uiExpect(demo.getByRole('heading', { name: 'Purchase order preparation', exact: true })).toBeVisible()
      await uiExpect(demo.locator('.demo-boundary')).toContainText('No AI calls, ERP writes, publication or external communications.')
      expect(await page.evaluate(key => localStorage.getItem(key), recentWorkKey)).toBe(recentBaseline)
      checks.push(`${viewport.width}: the sidebar link opens the demo without process or blueprint revisions and without recording recent work`)

      await uiExpect(demo.locator('.demo-stage-heading .eyebrow')).toContainText('Step 1 of 6')
      await uiExpect(heading).toHaveText(demoStages[0].title)
      await uiExpect(demo.locator('.demo-catalog-entry')).toContainText(demoCatalog.scenarioId)
      await uiExpect(demo.locator('.demo-reference-table tbody tr')).toHaveCount(2)
      await uiExpect(demo.locator('.demo-reference-table tbody td:not(.mono)')).toHaveText(['Create purchase orders', 'Add lines to a purchase order'])
      const references = demo.locator('.demo-source-links a')
      expect(await references.evaluateAll(nodes => nodes.map(node => [(node as HTMLAnchorElement).href, node.getAttribute('target'), node.getAttribute('rel')])))
        .toEqual([[demoCatalog.catalogUrl, '_blank', 'noopener noreferrer'], [demoCatalog.procedureUrl, '_blank', 'noopener noreferrer']])
      expect(context.pages()).toHaveLength(1)
      expect(await textFits('.demo-journey button', ':scope > span, :scope > svg')).toEqual([])
      expect(await demo.locator('.demo-journey button > span').evaluateAll(elements => elements.every(element => element.getBoundingClientRect().height <= 22))).toBe(true)
      await noOverflow('catalog')
      await shot('catalog')
      await expectNoAccessibilityViolations(page, `${viewport.width}: guided demo catalog stage`)

      await demo.getByRole('button', { name: 'Presenter', exact: true }).click()
      await uiExpect(demo.locator('.demo-mode button[aria-pressed="true"]')).toHaveText('Presenter')
      await uiExpect(demo.locator('.demo-takeaway')).toBeHidden()
      expect(await page.evaluate(() => document.fullscreenElement !== null)).toBe(false)
      const notes = demo.locator('.demo-presenter-notes')
      await notes.locator('summary').click()
      await uiExpect(notes.locator('li')).toHaveCount(demoStages[0].notes.length)
      await uiExpect(notes).toContainText(demoStages[0].notes[0])
      await noOverflow('presenter')
      await shot('presenter')
      await demo.getByRole('button', { name: 'Guided', exact: true }).click()
      await uiExpect(demo.locator('.demo-takeaway')).toContainText(demoStages[0].takeaway)
      checks.push(`${viewport.width}: presenter mode swaps the takeaway for per-step notes in place without entering fullscreen`)

      await advance(page, demoStages[1].title)
      await uiExpect(demo.locator('.demo-request dd')).toHaveText(['DEMO-REQUEST-001', 'USMF', 'US-101', 'T0004 / Black', '2 / 21'])
      await demo.getByRole('button', { name: 'Inspect source summary', exact: true }).click()
      const sourceModal = page.getByRole('dialog', { name: 'Demo source reference', exact: true })
      await uiExpect(sourceModal.locator('.badge')).toHaveText('public')
      await uiExpect(sourceModal.getByRole('link', { name: 'Open public reference', exact: true })).toHaveAttribute('href', demoCatalog.procedureUrl)
      await uiExpect(sourceModal.getByRole('button')).toHaveCount(1)
      await sourceModal.getByRole('button', { name: 'Close dialog', exact: true }).click()
      await uiExpect(sourceModal).toHaveCount(0)
      const quantity = demo.getByLabel('Quantity (ea)', { exact: true })
      await uiExpect(quantity).toHaveValue('1')
      for (const invalid of ['0', '11', '2.5', '']) {
        await quantity.fill(invalid)
        await uiExpect(next).toBeDisabled()
        await uiExpect(demo.locator('#demo-quantity-error')).toHaveText('Enter a whole number from 1 to 10.')
      }
      await quantity.fill('3')
      await uiExpect(next).toBeEnabled()
      await noOverflow('requirements')
      await shot('requirements')
      checks.push(`${viewport.width}: an out-of-range or fractional example quantity blocks the build and the public source opens read-only`)

      await buildDemoBlueprint(page)
      const artifactMeta = demo.locator('.demo-artifact-meta').first()
      await uiExpect(artifactMeta).toContainText('Prepared demo blueprint v1')
      await uiExpect(artifactMeta).toContainText('9 steps / 2 agents / 4 source references')
      await uiExpect(artifactMeta).toContainText('Not saved to workspace')
      const canvas = demo.locator('.blueprint-canvas')
      const inspector = demo.locator('.node-inspector')
      await uiExpect(canvas.locator('.canvas-count')).toContainText('9 steps')
      await uiExpect(canvas).toHaveAttribute('data-viewport-ready', 'true')
      const canvasBox = (await canvas.boundingBox())!
      const shellBox = (await demo.locator('.demo-blueprint').boundingBox())!
      const inspectorBox = (await inspector.boundingBox())!
      expect(canvasBox.width).toBeGreaterThan(240)
      expect(canvasBox.height).toBeGreaterThan(240)
      expect(canvasBox.x).toBeGreaterThanOrEqual(shellBox.x - 1)
      expect(canvasBox.x + canvasBox.width).toBeLessThanOrEqual(shellBox.x + shellBox.width + 1)
      expect(await canvas.locator('.react-flow__node').count()).toBeGreaterThan(0)
      if (mobile) expect(inspectorBox.width).toBeCloseTo(shellBox.width, 0)
      else expect(inspectorBox.x + inspectorBox.width).toBeLessThanOrEqual(shellBox.x + shellBox.width + 1)
      await noOverflow('blueprint')
      await shot('blueprint-graph')
      await expectNoAccessibilityViolations(page, `${viewport.width}: guided demo blueprint graph`)
      // React Flow 13 raises the edges of the selected step above their labels unless elevateEdgesOnSelect is off.
      expect(new Set(await canvas.locator('.react-flow__edge').evaluateAll(edges => edges.map(edge => edge.closest('svg')!.style.zIndex)))).toEqual(new Set(['0']))
      // axe cannot see the focus ring: React Flow removes its own outline, and the layout sets each edge's stroke inline.
      await page.keyboard.press('Tab')
      const focusedEdge = canvas.locator('.react-flow__edge').first()
      await focusedEdge.focus()
      // Reduced motion turns each change into a 0.01 ms transition, so the new value is not computed until the next frame.
      await uiExpect.poll(() => focusedEdge.evaluate(edge => [edge.matches(':focus-visible'), getComputedStyle(edge.querySelector('.react-flow__edge-path')!).strokeWidth])).toEqual([true, '3px'])
      const focusedNode = canvas.locator('.react-flow__node').first()
      await focusedNode.focus()
      await uiExpect.poll(() => focusedNode.evaluate(node => [node.matches(':focus-visible'), getComputedStyle(node.querySelector('.process-node')!).outlineStyle])).toEqual([true, 'solid'])
      await canvas.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      const steps = canvas.locator('.step-list li')
      await uiExpect(steps).toHaveCount(9)
      await steps.nth(1).getByRole('button').click()
      await uiExpect(inspector.locator('h3')).toHaveText('Interpret the request')
      const modelSelect = inspector.getByRole('combobox', { name: 'Model', exact: true })
      await uiExpect(modelSelect).toHaveValue('recommended')
      await modelSelect.selectOption({ label: 'Claude Sonnet 5' })
      await uiExpect(modelSelect).toHaveValue('claude-sonnet-5')
      await uiExpect(inspector.locator('.field-hint').filter({ hasText: 'Apply edits to update this tour' })).toBeVisible()
      await next.click()
      await uiExpect(heading).toHaveText(demoStages[2].title)
      await uiExpect(demo.getByRole('alert')).toContainText('Apply or reset unapplied step edits')
      await uiExpect(modelSelect).toHaveValue('claude-sonnet-5')
      await steps.nth(6).getByRole('button').click()
      await inspector.getByLabel('Responsible role', { exact: true }).fill('Demo verification reviewer')
      await inspector.getByRole('button', { name: 'Apply edits', exact: true }).click()
      await uiExpect(artifactMeta).toContainText('Prepared demo blueprint v2')
      await next.click()
      await uiExpect(heading).toHaveText(demoStages[2].title)
      await uiExpect(demo.getByRole('alert')).toContainText('Apply or reset unapplied step edits')
      await steps.nth(1).getByRole('button').click()
      await uiExpect(modelSelect).toHaveValue('claude-sonnet-5')
      await inspector.getByRole('button', { name: 'Apply edits', exact: true }).click()
      await uiExpect(artifactMeta).toContainText('Prepared demo blueprint v3')
      await uiExpect(demo.locator('.demo-notice')).toContainText('Demo revision updated in this tour only. No workspace save was made.')
      await inspector.locator('.source-reference').filter({ hasText: 'Synthetic purchase request' }).click()
      await uiExpect(sourceModal.locator('.badge')).toHaveText('synthetic')
      await uiExpect(sourceModal).toContainText('prepare 3 ea of item T0004 from vendor US-101')
      await uiExpect(sourceModal.getByRole('link')).toHaveCount(0)
      await sourceModal.getByRole('button', { name: 'Close dialog', exact: true }).click()
      await noOverflow('blueprint-list')
      await shot('blueprint-inspector')
      checks.push(`${viewport.width}: the accessible step list selects the demo agent step and a model choice raises only the tour revision`)

      await advance(page, demoStages[3].title)
      const planMeta = demo.locator('.demo-workflow .demo-artifact-meta')
      await uiExpect(planMeta).toContainText('Compiled locally')
      await uiExpect(planMeta).toContainText('Not created or published')
      const planRows = demo.locator('.demo-native-plan > li')
      await uiExpect(planRows).toHaveCount(3)
      await uiExpect(planRows.nth(0)).toContainText('Case details')
      await uiExpect(planRows.nth(1)).toContainText('1. Interpret the request')
      await uiExpect(planRows.nth(1)).toContainText('Claude Sonnet 5 / selected')
      await uiExpect(planRows.nth(1)).toContainText('Tool-free review / structured output')
      await uiExpect(planRows.nth(2)).toContainText('2. Verify the prepared order')
      await uiExpect(demo.locator('.demo-omitted li')).toHaveCount(4)
      await uiExpect(demo.locator('.demo-omitted')).toContainText('Unconfigured')
      expect(await textFits('.demo-native-plan > li', 'strong, p')).toEqual([])
      await noOverflow('workflow')
      await shot('workflow')
      const planDownload = page.waitForEvent('download')
      await demo.locator('.demo-workflow').getByRole('button', { name: 'Download demo pack', exact: true }).click()
      const planFile = await planDownload
      expect(planFile.suggestedFilename()).toBe('purchase-preparation-guided-demo.json')
      const planStream = await planFile.createReadStream()
      if (!planStream) throw new Error('The demo pack download did not expose its content.')
      const planChunks: Buffer[] = []
      for await (const chunk of planStream) planChunks.push(Buffer.from(chunk))
      const pack = JSON.parse(Buffer.concat(planChunks).toString('utf8'))
      expect(pack).toMatchObject({ kind: 'guided-demo-handoff', provenance: 'demonstration-only', businessWrites: 0, externalCalls: 0, published: false, businessApproval: 'NOT_GRANTED', simulation: null })
      expect(pack.guide).toHaveLength(6)
      expect(pack.request.quantity).toBe(3)
      expect(pack.authoringPack).toMatchObject({ artifactType: 'process-blueprint-authoring-pack', status: 'draft', isNativeSolution: false })
      expect(pack.reviewPlan).toMatchObject({ kind: 'tool-free-review-draft', publish: false, execute: false })
      expect(pack.reviewPlan.agents.map((agent: { model: { id: string; selection: string } }) => [agent.model.id, agent.model.selection])).toEqual([['claude-sonnet-5', 'selected'], ['claude-opus-5', 'recommended']])
      expect(pack.blueprint.nodes.find((node: ProcessNode) => node.id === 'demo-interpret').agentModel).toMatchObject({ mode: 'selected', modelId: 'claude-sonnet-5' })
      checks.push(`${viewport.width}: the compiled review plan reports two tool-free agents, four unconfigured controls, and an export that carries the model choice without publication`)

      await advance(page, demoStages[4].title)
      const caseButtons = demo.locator('.demo-case-controls button')
      await uiExpect(caseButtons).toHaveText(['Normal request', 'Missing information', 'Rejected approval', 'Repeat request'])
      await uiExpect(caseButtons.nth(3)).toBeDisabled()
      const runSummary = demo.locator('.demo-run-summary')
      const simulate = demo.getByRole('button', { name: 'Simulate request', exact: true })
      await simulate.click()
      await uiExpect(runSummary).toContainText('Simulated: prepared')
      await uiExpect(runSummary).toContainText('2 example records created')
      await uiExpect(runSummary).toContainText('ERP writes: 0')
      await uiExpect(demo.locator('.demo-readback h4')).toHaveText('Example order DEMO-PO-001')
      await uiExpect(demo.locator('.demo-readback dd')).toHaveText(['1 / 1', 'US-101 / T0004 / Black', '3 ea', 'Unverified'])
      expect(await textFits('.demo-run-trace li', 'strong, p')).toEqual([])
      await noOverflow('simulation')
      await shot('simulation-normal')
      await expectNoAccessibilityViolations(page, `${viewport.width}: guided demo simulation stage`)
      await uiExpect(caseButtons.nth(3)).toBeEnabled()
      await caseButtons.nth(3).click()
      await uiExpect(runSummary).toHaveCount(0)
      await simulate.click()
      await uiExpect(runSummary).toContainText('Simulated: already-exists')
      await uiExpect(runSummary).toContainText('0 example records created')
      await caseButtons.nth(1).click()
      await simulate.click()
      await uiExpect(runSummary).toContainText('Simulated: blocked')
      await uiExpect(runSummary).toContainText('0 example records created')
      await uiExpect(demo.locator('.demo-readback h4')).toHaveText('Example order DEMO-PO-001')
      await caseButtons.nth(2).click()
      await simulate.click()
      await uiExpect(runSummary).toContainText('Simulated: rejected')
      await uiExpect(demo.locator('.demo-run-trace li')).toHaveCount(5)
      await uiExpect(demo.locator('.demo-run-trace li').nth(3)).toContainText('rejected this request')
      await uiExpect(demo.locator('.demo-run-trace li').nth(4)).toContainText('No example records created.')
      await shot('simulation-rejected')
      expect(writeAttempts).toEqual([])
      checks.push(`${viewport.width}: normal, repeat, missing and rejected cases keep created records at two, zero, zero and zero with no request leaving the page`)

      await demo.getByRole('button', { name: 'Clear example records', exact: true }).click()
      await uiExpect(runSummary).toHaveCount(0)
      await uiExpect(caseButtons.nth(0)).toHaveAttribute('aria-pressed', 'true')
      await uiExpect(caseButtons.nth(3)).toBeDisabled()
      await simulate.click()
      await uiExpect(runSummary).toContainText('Simulated: prepared')
      await uiExpect(runSummary).toContainText('2 example records created')
      await caseButtons.nth(3).click()
      await journeyStep(page, 2).click()
      await uiExpect(heading).toHaveText(demoStages[2].title)
      await canvas.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      await steps.nth(1).getByRole('button').click()
      await inspector.getByLabel('Responsible role', { exact: true }).fill('Demo procurement reviewer')
      await inspector.getByRole('button', { name: 'Apply edits', exact: true }).click()
      await uiExpect(artifactMeta).toContainText('Prepared demo blueprint v4')
      await journeyStep(page, 4).click()
      await uiExpect(heading).toHaveText(demoStages[4].title)
      await uiExpect(runSummary).toHaveCount(0)
      await uiExpect(caseButtons.nth(3)).toBeDisabled()
      await uiExpect(caseButtons.nth(0)).toHaveAttribute('aria-pressed', 'true')
      checks.push(`${viewport.width}: a later blueprint edit clears the compiled plan, the simulated run and the example order`)

      await demo.getByRole('button', { name: 'Presenter', exact: true }).click()
      await demo.getByRole('button', { name: 'Restart demo', exact: true }).click()
      const restartModal = page.getByRole('dialog', { name: 'Restart guided demo?', exact: true })
      await uiExpect(restartModal).toContainText('Saved processes, plans, history and native workflows will not change.')
      await restartModal.getByRole('button', { name: 'Keep exploring', exact: true }).click()
      await uiExpect(heading).toHaveText(demoStages[4].title)
      await demo.getByRole('button', { name: 'Restart demo', exact: true }).click()
      await restartModal.getByRole('button', { name: 'Restart tour', exact: true }).click()
      await uiExpect(heading).toHaveText(demoStages[0].title)
      await uiExpect(heading).toBeFocused()
      await uiExpect(demo.locator('.demo-mode button[aria-pressed="true"]')).toHaveText('Presenter')
      await demo.getByRole('button', { name: 'Guided', exact: true }).click()
      await journeyStep(page, 5).click()
      await uiExpect(heading).toHaveText(demoStages[1].title)
      await uiExpect(demo.locator('.demo-notice')).toContainText('Build the demo blueprint from the current request before continuing.')
      await uiExpect(demo.getByLabel('Quantity (ea)', { exact: true })).toHaveValue('1')
      checks.push(`${viewport.width}: a confirmed restart resets the request, stage and artifacts, keeps the presenter choice, and re-blocks later stages`)

      await buildDemoBlueprint(page)
      await uiExpect(artifactMeta).toContainText('Prepared demo blueprint v1')
      await journeyStep(page, 4).click()
      await simulate.click()
      await uiExpect(runSummary).toContainText('Simulated: prepared')
      await uiExpect(demo.locator('.demo-readback dd').nth(2)).toHaveText('1 ea')
      await advance(page, demoStages[5].title)
      await uiExpect(demo.locator('.demo-outcomes')).toContainText('Ten illustrative cases, separate from the single-request simulation.')
      const charts = demo.locator('section.outcome-visuals')
      await uiExpect(charts).toHaveAttribute('aria-label', 'Synthetic example charts')
      await uiExpect(demo.locator('.outcome-chart-frame')).toHaveCount(3)
      await uiExpect(charts.locator('.outcome-kpi-value')).toHaveText(['10.3 minutes', '4.8 minutes', '3.53 USD', '80%'])
      const bars = await charts.locator('[data-chart="metric-comparison"] svg path').evaluateAll(nodes => nodes.map(node => (node as SVGGraphicsElement).getBBox()).map(box => ({ width: box.width, height: box.height })))
      expect(bars).toHaveLength(3)
      expect(bars.every(bar => bar.width > 1 && bar.height > 1)).toBe(true)
      const sectors = await charts.locator('[data-chart="case-outcomes"] svg path').evaluateAll(nodes => nodes.map(node => (node as SVGGraphicsElement).getBBox().width))
      expect(sectors).toHaveLength(3)
      expect(sectors.every(width => width > 1)).toBe(true)
      await uiExpect(demo.locator('[data-chart="sample-cycle-time"] svg circle')).toHaveCount(10)
      await noOverflow('outcomes')
      await shot('outcomes')
      await expectNoAccessibilityViolations(page, `${viewport.width}: guided demo outcomes stage`)
      const packDownload = page.waitForEvent('download')
      await demo.locator('.demo-finish').getByRole('button', { name: 'Download demo pack', exact: true }).click()
      const packFile = await packDownload
      expect(packFile.suggestedFilename()).toBe('purchase-preparation-guided-demo.json')
      const packStream = await packFile.createReadStream()
      if (!packStream) throw new Error('The outcome demo pack download did not expose its content.')
      const packChunks: Buffer[] = []
      for await (const chunk of packStream) packChunks.push(Buffer.from(chunk))
      const finalPack = JSON.parse(Buffer.concat(packChunks).toString('utf8'))
      expect(finalPack.simulation).toMatchObject({ kind: 'demo-simulation', execution: 'SIMULATED', state: 'prepared', createdRecords: 2, externalCalls: 0, businessWrites: 0, fullTotals: null })
      expect(finalPack.illustrativeScorecard.cases).toHaveLength(10)
      expect(finalPack.request.quantity).toBe(1)
      await next.click()
      await uiExpect(demo.locator('.demo-finish h4')).toHaveText('Tour completed')
      await uiExpect(demo.locator('.demo-notice')).toContainText('remain local to this tour')
      await shot('finished')
      checks.push(`${viewport.width}: the outcomes step renders three synthetic charts, exports the simulated run, and finishes the tour`)

      await demo.getByRole('button', { name: 'Return to workspace', exact: true }).click()
      await uiExpect(page).toHaveURL(workspaceLocation)
      await uiExpect(page.locator('.model-heading h2')).toHaveText(source.name)
      const recentAfter = parseRecentWork(await page.evaluate(key => localStorage.getItem(key), recentWorkKey))
      expect(recentAfter).toHaveLength(1)
      expect(recentAfter[0].context).toEqual(parseRecentWork(recentBaseline)[0].context)
      expect(canonicalArtifactJson({ templates, catalog })).toBe(workspaceSnapshot)

      await openWorkspaceView(page, 'Home')
      const homeRecent = await page.evaluate(key => localStorage.getItem(key), recentWorkKey)
      await page.getByRole('button', { name: 'Start guided demo', exact: true }).click()
      await uiExpect(page).toHaveURL(/[?&]view=demo(?:&|$)/)
      await uiExpect(heading).toHaveText(demoStages[0].title)
      expect(await page.evaluate(key => localStorage.getItem(key), recentWorkKey)).toBe(homeRecent)
      await demo.getByRole('button', { name: 'Exit demo', exact: true }).click()
      await uiExpect(page).toHaveURL(/[?&]view=home(?:&|$)/)
      await uiExpect(page.getByRole('region', { name: 'Home', exact: true }).getByRole('heading', { name: 'Home', exact: true })).toBeVisible()
      checks.push(`${viewport.width}: Home starts and exits the tour without changing recent work or workspace records`)
      expect(writeAttempts).toEqual([])
      expect(forbiddenRequests).toEqual([])
      await context.close()
    }

    const offline = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
    await offline.routeWebSocket('**/*', socket => socket.close())
    await offline.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === frontend && request.method() === 'GET') {
        if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        await route.fulfill({ status: 503, json: { error: 'Fixture workspace unavailable.' } }); return
      }
      if (request.method() !== 'GET') writeAttempts.push(`${request.method()} ${url.pathname}`)
      forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
    })
    const deepPage = await offline.newPage()
    deepPage.on('pageerror', error => pageErrors.push(error.message))
    const deepDemo = demoSection(deepPage)
    await deepPage.goto(`${frontend}/?theme=light&view=demo`)
    await uiExpect(deepDemo.getByRole('heading', { name: 'Purchase order preparation', exact: true })).toBeVisible()
    await uiExpect(deepPage.locator('#workbench')).not.toContainText('Workspace unavailable')
    await uiExpect(deepPage.locator('#workbench .connection-banner')).toHaveCount(0)
    await advance(deepPage, demoStages[1].title)
    await buildDemoBlueprint(deepPage)
    await advance(deepPage, demoStages[3].title)
    await uiExpect(deepDemo.locator('.demo-native-plan > li')).toHaveCount(3)
    await advance(deepPage, demoStages[4].title)
    await deepDemo.getByRole('button', { name: 'Simulate request', exact: true }).click()
    await uiExpect(deepDemo.locator('.demo-run-summary')).toContainText('Simulated: prepared')
    await advance(deepPage, demoStages[5].title)
    await uiExpect(deepDemo.locator('.outcome-chart-frame')).toHaveCount(3)
    await footerNext(deepPage).click()
    await uiExpect(deepDemo.locator('.demo-finish h4')).toHaveText('Tour completed')
    expect(await deepPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const offlineShot = join(artifacts, 'guided-demo-offline-deep-link-1440.png')
    await deepPage.screenshot({ path: offlineShot, fullPage: true })
    screenshots.push(offlineShot)
    checks.push('1440: a direct view=demo link completes every stage while the workspace API is unavailable')
    await offline.close()

    const missingCharts = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
    let refusedChartModules = 0
    await missingCharts.routeWebSocket('**/*', socket => socket.close())
    await missingCharts.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === frontend && request.method() === 'GET') {
        if (url.pathname.endsWith('/OutcomeCharts.tsx')) { refusedChartModules++; await route.abort('failed'); return }
        if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        await route.fulfill({ status: 503, json: { error: 'Fixture workspace unavailable.' } }); return
      }
      forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
      if (request.method() !== 'GET') writeAttempts.push(`${request.method()} ${url.pathname}`)
      await route.abort('blockedbyclient')
    })
    const fallbackPage = await missingCharts.newPage()
    fallbackPage.on('pageerror', error => pageErrors.push(error.message))
    await fallbackPage.goto(`${frontend}/?view=demo`)
    await advance(fallbackPage, demoStages[1].title)
    await buildDemoBlueprint(fallbackPage)
    await journeyStep(fallbackPage, 5).click()
    const fallback = demoSection(fallbackPage).getByRole('region', { name: 'Illustrative outcome summary', exact: true })
    await uiExpect(fallback).toContainText('Charts could not be loaded')
    await uiExpect(fallback.locator('dd')).toHaveCount(4)
    await uiExpect(fallback).toContainText('10.3 minutes')
    await uiExpect(fallback).toContainText('Synthetic / not pilot results')
    expect(refusedChartModules).toBeGreaterThan(0)
    await uiExpect(demoSection(fallbackPage).getByRole('button', { name: 'Download demo pack', exact: true })).toBeEnabled()
    await footerNext(fallbackPage).click()
    await uiExpect(demoSection(fallbackPage).locator('.demo-finish h4')).toHaveText('Tour completed')
    checks.push('390: missing chart module falls back to labeled numeric sample values without losing tour completion or export')
    await missingCharts.close()

    expect(pageErrors).toEqual([])
    expect(writeAttempts).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ artifacts, viewports: [1440, 390], checks, screenshots, businessWrites: 0, writeAttempts, pageErrors, forbiddenRequests }, null, 2))
    console.log(JSON.stringify({ artifacts, checks, screenshots }, null, 2))
  } finally { await browser.close(); await frontendServer.close() }
}, 300_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('tours the actual portfolio and creates an isolated sample workflow', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'guided-demo-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', error => forbiddenRequests.push(error.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === frontend && !url.pathname.startsWith('/api/')) return route.continue()
      forbiddenRequests.push(url.pathname)
      return route.abort()
    })
    await page.goto(frontend + '/?view=portfolio&org=sample&tour=1', { timeout: 30000 })
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    for (let step = 1; step <= 6; step++) {
      await uiExpect(page.locator('.pf-hint')).toContainText(step + ' of 8')
      if (step === 4) {
        await uiExpect(page.locator('.allocation')).toContainText('Workflow + inline agent')
        await click('One case')
        await uiExpect(page.locator('.allocation summary strong').nth(1)).toHaveText('Cowork')
        await uiExpect(page.locator('.allocation summary strong').nth(6)).toHaveText('Person')
        await click('Recurring')
      }
      if (step === 3) {
        await click('The agent')
        await uiExpect(page.locator('.pf-welcome')).toContainText('AP reviewer')
        await page.locator('.pf-welcome').getByText('Accounts payable').click()
      }
      await click('Find control')
      await uiExpect(page.locator('.pf-hint')).toContainText(step + ' of 8')
      await page.locator('button[data-focus=true]').click()
    }
    await uiExpect(page.locator('.pf-result')).toContainText('Duplicate note prevented')
    await page.getByLabel('Resolution note already exists').uncheck()
    await click('Run receipt check')
    await uiExpect(page.locator('.pf-result')).toContainText('short by 2 units')
    await click('View outcomes')
    await uiExpect(page.locator('.pf-hint')).toContainText('8 of 8')
    await click('Finish tour')
    await uiExpect(page.getByRole('navigation', { name: 'Workspace' }).getByRole('button')).toHaveText([
      'Home', 'Process map', 'Company model', 'Process catalog', 'Blueprint library', 'Workflows',
      'Agents', 'Insights', 'Settings', 'Help & tours',
    ])
    await click('Home')
    await uiExpect(page.getByRole('heading', { name: 'Northwind', exact: true })).toBeVisible()
    await uiExpect(page.getByRole('button', { name: 'Create company', exact: true })).toHaveCount(0)
    await click('Process catalog')
    await uiExpect(page.locator('h1')).toHaveText('Business Process Catalog')
    await click('Blueprint library')
    await uiExpect(page.locator('h1')).toHaveText('Blueprint library')
    await click('Process map')
    await uiExpect(page.getByRole('button',{name:'Map',exact:true})).toHaveAttribute('aria-pressed','true')
    await uiExpect(page.locator('.pf-map .lane-card').first()).toBeVisible()
    await page.getByLabel('Business area',{exact:true}).selectOption('Source to pay')
    await page.locator('.pf-map').getByText('Freight invoice exceptions',{exact:true}).click()
    await uiExpect(page.locator('.map-preview').getByRole('heading',{level:2,name:'Freight invoice exceptions'})).toHaveText('Freight invoice exceptions')
    await click('Expand')
    await page.getByRole('dialog').getByRole('button',{name:'Flow',exact:true}).click()
    await click('Diagram view')
    await uiExpect(page.getByRole('dialog').locator('.react-flow__node')).toHaveCount(10)
    await click('Accessible step list')
    await uiExpect(page.locator('.step-list li')).toHaveCount(10)
    await page.keyboard.press('Escape')
    await click('Create workflow')
    await click('Continue')
    await click('Continue')
    await click('Save sample draft')
    await uiExpect(page.locator('article')).toContainText('Draft 1')
    await page.setViewportSize({ width: 390, height: 844 })
    await click('Process map')
    await uiExpect(page.locator('.pf-main')).toContainText('8 processes · 4 workflow links')
    expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
    await page.reload()
    await uiExpect(page.locator('.pf-main')).toContainText('8 processes · 3 workflow links')
    expect(forbiddenRequests).toEqual([])
  } finally {
    await browser.close()
    await frontendServer.close()
  }
}, 60000)
