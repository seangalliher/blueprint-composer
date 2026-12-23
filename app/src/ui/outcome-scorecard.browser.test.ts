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
import { hashDecisionValue, type DecisionContext } from '../domain/decision-lab'
import { createOutcomeReviewHandoff, outcomePlanSchema, outcomePlanSaveSchema, outcomeReviewHandoffSchema, SCORECARD_LIMITS, type OutcomePlan, type OutcomePlanRevision, type OutcomePlanSave } from '../domain/outcomes'
import { previewOutcomeEvidence } from '../../server/outcomes'
import type { EvidenceCase, EvidenceEventInput } from '../../server/evidence'
import { mockBlueprintRevisionHistory, openWorkspaceView, processListButton } from './test-navigation'
import { bootstrapFixture, emptyHistory } from './browser-test-harness'

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('edits proposed outcome baselines and previews only matched unverified evidence', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'outcome-scorecard-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []
  const previews: OutcomePlan[] = []
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const browserContext = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true })
      const templates = getSeedBlueprints()
      const catalog = initialProcessCatalog(templates)
      const processRecord = catalog[0]
      const blueprint = templates[0]
      const originalSnapshot = canonicalArtifactJson({ catalog, templates })
      const exactContext: DecisionContext = {
        workspaceId: 'local', processId: processRecord.id,
        processRevision: { version: processRecord.version, contentHash: await hashDecisionValue(processRecord) },
        blueprintRevision: { blueprintId: blueprint.id, revisionId: 'revision-scorecard-fixture', version: blueprint.version, contentHash: await hashDecisionValue(blueprint) },
      }
      let contextMode: 'ready' | 'stale' | 'unavailable' = 'ready'
      let previewMode: 'ready' | 'currency' | 'coverage' | 'hash' | 'unavailable' = 'ready'
      let planReadMode: 'ready' | 'unavailable' | 'tampered' = 'ready'
      let loseSaveResponse = false
      let saveFailureStatus: number | undefined
      let saveRejectionCode: string | undefined
      const planRevisions: OutcomePlanRevision[] = []
      const planRequests = new Map<string, { request: OutcomePlanSave; revision: OutcomePlanRevision }>()
      const saveCalls: OutcomePlanSave[] = []
      await browserContext.routeWebSocket('**/*', socket => socket.close())
      await browserContext.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === frontend) {
          if (request.method() === 'GET' && url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(templates) }); return }
          if (request.method() === 'GET' && url.pathname === '/api/process-catalog') { await route.fulfill({ json: catalog }); return }
          if (await mockBlueprintRevisionHistory(route, templates)) return
          const contextPath = /^\/api\/processes\/([^/]+)\/context$/.exec(url.pathname)
          if (request.method() === 'GET' && contextPath) {
            const process = catalog.find(record => record.id === contextPath[1])!
            const source = templates.find(source => source.id === process.blueprintId)!
            const response: DecisionContext = {
              ...exactContext, processId: process.id, processRevision: { version: process.version, contentHash: await hashDecisionValue(process) },
              blueprintRevision: { ...exactContext.blueprintRevision, blueprintId: source.id, version: source.version, contentHash: await hashDecisionValue(source) },
            }
            if (contextMode === 'stale') response.processRevision.version++
            await route.fulfill(contextMode === 'unavailable' ? { status: 503, json: { error: 'Context temporarily unavailable.' } } : { json: response }); return
          }
          const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
          if (request.method() === 'GET' && history) { await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit: Number(url.searchParams.get('limit')), offset: 0, total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return }
          const plans = /^\/api\/processes\/([^/]+)\/outcome-plans$/.exec(url.pathname)
          if (plans && request.method() === 'GET') {
            const process = catalog.find(record => record.id === plans[1])!
            const source = templates.find(source => source.id === process.blueprintId)!
            const context = { ...exactContext, processId: process.id, processRevision: { version: process.version, contentHash: await hashDecisionValue(process) }, blueprintRevision: { ...exactContext.blueprintRevision, blueprintId: source.id, version: source.version, contentHash: await hashDecisionValue(source) } }
            const entries = plans[1] === processRecord.id ? [...planRevisions].reverse() : []
            const offset = Number(url.searchParams.get('offset') ?? 0)
            const response = { context, currentVersion: entries.length, current: entries[0] ?? null, revisions: entries.slice(offset, offset + 10), page: { limit: 10, offset, total: entries.length, hasMore: offset + 10 < entries.length } }
            if (planReadMode === 'tampered' && response.current) response.current = { ...response.current, planHash: 'f'.repeat(64) }
            await route.fulfill(planReadMode === 'unavailable' ? { status: 503, json: { error: 'Saved plans temporarily unavailable.' } } : { json: response }); return
          }
          if (plans && request.method() === 'POST') {
            const input = outcomePlanSaveSchema.parse(request.postDataJSON())
            saveCalls.push(input)
            const prior = planRequests.get(input.requestId)
            if (prior) { expect(prior.request).toEqual(input); await route.fulfill({ json: { revision: prior.revision, replayed: true } }); return }
            if (saveRejectionCode) { await route.fulfill({ status: 422, json: { code: saveRejectionCode, error: 'Saved plan integrity check failed.' } }); return }
            if (contextMode === 'stale') { await route.fulfill({ status: 409, json: { code: 'STALE_REVISION', error: 'The source revision changed.' } }); return }
            if (input.expectedVersion !== planRevisions.length) { await route.fulfill({ status: 409, json: { code: 'PLAN_VERSION_CONFLICT', error: 'A newer measurement plan exists.' } }); return }
            const content = { version: planRevisions.length + 1, parentVersion: planRevisions.length || null, recordedAt: new Date().toISOString(), changeReason: input.changeReason, authorIdentity: null, authority: 'local-draft' as const, plan: input.plan, planHash: await hashDecisionValue(input.plan) }
            const revision = { ...content, recordHash: await hashDecisionValue(content) }
            planRevisions.push(revision)
            planRequests.set(input.requestId, { request: input, revision })
            if (loseSaveResponse) {
              loseSaveResponse = false
              if (saveFailureStatus) await route.fulfill({ status: saveFailureStatus, json: { code: 'INTERNAL_ERROR', error: 'The save response was interrupted.' } })
              else await route.abort('failed')
              return
            }
            await route.fulfill({ status: 201, json: { revision, replayed: false } }); return
          }
          if (request.method() === 'POST' && url.pathname === `/api/processes/${processRecord.id}/outcome-plans/review-handoff`) {
            const input = request.postDataJSON()
            const revision = planRevisions.find(revision => revision.version === input.version)!
            await route.fulfill({ json: createOutcomeReviewHandoff(revision, input.proposedReviewerId) }); return
          }
          if (request.method() === 'POST' && url.pathname === `/api/processes/${processRecord.id}/outcomes/preview`) {
            const input = request.postDataJSON()
            expect(input.suppliedSanitized).toBe(true)
            previews.push(outcomePlanSchema.parse(input.plan))
            if (previewMode === 'unavailable') { await route.fulfill({ status: 503, json: { error: 'Preview temporarily unavailable.' } }); return }
            try {
              const result = previewOutcomeEvidence(input.plan, input.content, exactContext, new Date('2026-10-02T00:00:00Z'), [])
              if (previewMode === 'currency') result.costs.currency = 'EUR'
              if (previewMode === 'coverage') result.coverage.succeeded = result.coverage.cases + 1
              if (previewMode === 'hash') result.planHash = 'f'.repeat(64)
              await route.fulfill({ json: result })
            } catch (error) {
              await route.fulfill({ status: 422, json: { error: error instanceof Error ? error.message : 'Invalid preview', code: typeof error === 'object' && error && 'code' in error ? error.code : 'INVALID_REQUEST' } })
            }
            return
          }
          if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
        }
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await browserContext.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('dialog', dialog => void dialog.accept())
      await page.goto(`${frontend}/?theme=light&view=home`)
      const launcher = page.getByRole('button', { name: `Outcome scorecard for ${processRecord.name}`, exact: true })
      await uiExpect(launcher).toBeEnabled()
      await launcher.click()
      const scorecard = page.getByRole('dialog', { name: 'Outcome scorecard', exact: true })
      await uiExpect(scorecard.getByRole('heading', { name: processRecord.name, exact: true })).toBeVisible()
      await uiExpect(scorecard.getByLabel('Proposed owner ID', { exact: true })).toBeEnabled()
      await uiExpect(scorecard.getByRole('button', { name: 'Export plan', exact: true })).toBeDisabled()
      await uiExpect(scorecard.getByRole('button', { name: 'Import evidence', exact: true })).toBeDisabled()
      const dates = scorecard.locator('.outcome-windows input[type="date"]')
      await uiExpect(dates).toHaveCount(4)
      await page.emulateMedia({ forcedColors: 'active' })
      await dates.first().focus()
      for (const direction of ['Tab', 'Shift+Tab']) {
        let count = 0
        for (let i = 0; i < 30; i++) {
          const active = scorecard.locator('.outcome-windows input[type="date"]:focus-within')
          if (!await active.count()) break
          await uiExpect(active).toHaveCSS('outline-style', 'solid')
          await uiExpect(active).toHaveCSS('outline-width', '2px')
          count++
          await page.keyboard.press(direction)
        }
        expect(count).toBeGreaterThanOrEqual(4)
        expect(count).toBeLessThan(30)
        if (direction === 'Tab') await page.keyboard.press('Shift+Tab')
      }
      await page.emulateMedia({ forcedColors: 'none' })
      if (viewport.width === 1440) expect((await scorecard.boundingBox())!.width).toBe(980)
      else {
        const heading = (await scorecard.getByRole('heading', { name: processRecord.name, exact: true }).boundingBox())!
        expect(heading.width).toBeGreaterThan(240)
        expect(heading.height).toBeLessThan(110)
      }
      await scorecard.screenshot({ path: join(artifacts, `editor-${viewport.width}.png`) })
      await uiExpect(scorecard).toContainText('not validated baseline evidence')
      await scorecard.getByLabel('Proposed owner ID', { exact: true }).fill('quality-owner')
      await scorecard.getByLabel('Population ID', { exact: true }).fill('quality-incidents')
      await scorecard.locator('#outcome-baselineWindow-start').fill('2026-08-01')
      await scorecard.locator('#outcome-baselineWindow-end').fill('2026-09-01')
      await scorecard.locator('#outcome-window-start').fill('2026-09-01')
      await scorecard.locator('#outcome-window-end').fill('2026-10-01')
      await scorecard.locator('#metric-0-baseline').fill('10')
      await scorecard.locator('#metric-0-target').fill('5')
      await scorecard.locator('#metric-0-source').fill('manual-baseline')
      await scorecard.locator('#metric-0-samples').fill('20')
      await scorecard.getByRole('button', { name: 'Add metric', exact: true }).click()
      await scorecard.locator('#metric-1-label').fill('Total case cost')
      await scorecard.locator('#metric-1-id').fill('cost')
      await scorecard.locator('#metric-1-purpose').selectOption('total-cost')
      await scorecard.locator('#metric-1-baseline').fill('8')
      await scorecard.locator('#metric-1-target').fill('4')
      await scorecard.locator('#metric-1-source').fill('manual-baseline')
      await scorecard.locator('#metric-1-samples').fill('20')
      const charts = scorecard.locator('section.outcome-visuals')
      const comparisonBars = charts.locator('[data-chart="metric-comparison"] svg path')
      await uiExpect(charts).toHaveAttribute('aria-label', 'Proposed plan charts')
      await uiExpect(charts.locator('figure.outcome-comparison')).toHaveAttribute('aria-label', `${processRecord.outcome.metric} proposed baseline and target comparison`)
      await uiExpect(charts.locator('.outcome-kpi-value')).toHaveText(['Unknown', 'Unknown'])
      await uiExpect(charts.locator('.outcome-chart-kpis small').first()).toHaveText('No results imported')
      await uiExpect(charts.locator('[data-chart="case-outcomes"]')).toContainText('Case outcomes not available.')
      await uiExpect(comparisonBars).toHaveCount(2)
      await uiExpect(charts.locator('.outcome-chart-legend > div').nth(2)).toContainText('Unknown')
      expect((await charts.boundingBox())!.y).toBeLessThan((await scorecard.locator('#measurement-plan-title').boundingBox())!.y)
      const compareMetric = charts.getByRole('combobox', { name: /^Compare metric/ })
      await compareMetric.selectOption({ label: 'Total case cost' })
      await uiExpect(charts.locator('.outcome-chart-legend dd')).toHaveText(['8 USD', '4 USD', 'Unknown'])
      await compareMetric.selectOption({ label: processRecord.outcome.metric })
      await uiExpect(scorecard.getByRole('button', { name: 'Export plan', exact: true })).toBeEnabled()
      await scorecard.locator('#outcome-baselineWindow-end').fill('2026-09-15')
      await uiExpect(scorecard.getByRole('button', { name: 'Export plan', exact: true })).toBeDisabled()
      await scorecard.locator('#outcome-baselineWindow-end').fill('2026-09-01')
      const downloaded = page.waitForEvent('download')
      await scorecard.getByRole('button', { name: 'Export plan', exact: true }).click()
      const exported = await downloaded
      const stream = await exported.createReadStream()
      if (!stream) throw new Error('The plan download did not expose its content.')
      const chunks: Buffer[] = []
      for await (const chunk of stream) chunks.push(Buffer.from(chunk))
      const plan = outcomePlanSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      expect(plan).toMatchObject({ status: 'draft', baselineReview: 'required', context: exactContext, ownerId: 'quality-owner', populationId: 'quality-incidents' })
      expect(plan.metrics[0]).toMatchObject({ baseline: 10, target: 5 })
      const activeStorage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))
      expect(activeStorage).not.toContain('manual-baseline')
      expect(activeStorage).not.toContain('quality-owner')
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      await uiExpect(launcher).toBeFocused()
      await uiExpect(page.getByRole('article', { name: `${processRecord.name} outcome`, exact: true })).toContainText('Proposed baseline')
      await page.getByRole('button', { name: `Resume Measurement plan: ${processRecord.name}`, exact: true }).click()
      await uiExpect(scorecard.locator('#metric-0-baseline')).toHaveValue('10')
      await uiExpect(scorecard.getByLabel('Proposed owner ID', { exact: true })).toBeEnabled()
      await scorecard.getByLabel('Import measurement plan JSON', { exact: true }).setInputFiles({ name: 'bad-plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...plan, context: { ...plan.context, processId: 'wrong-process' } })) })
      await uiExpect(scorecard.getByRole('alert')).toContainText('does not match these exact revisions')
      const importedPlan = { ...plan, metrics: plan.metrics.map((metric, index) => index === 0 ? { ...metric, target: 6 } : metric) }
      await scorecard.getByLabel('Import measurement plan JSON', { exact: true }).setInputFiles({ name: 'replacement-plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(importedPlan)) })
      await uiExpect(scorecard.getByRole('button', { name: 'Use imported plan', exact: true })).toBeEnabled()
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('5')
      await scorecard.getByRole('button', { name: 'Use imported plan', exact: true }).click()
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('6')

      const provenance = { kind: 'captured' as const, sourceId: 'case-capture', sourceRevision: 'capture-1', contentHash: 'a'.repeat(64), recordedAt: '2026-09-11T12:00:00Z', ownerId: plan.ownerId }
      const access = { scopeId: 'local-preview', sourceIds: ['case-capture'], requiredRoles: ['reader' as const] }
      const caseRecord = (suffix: string): EvidenceCase => ({
        schemaVersion: 1, kind: 'case', id: `case-${suffix}`, correlationId: `correlation-${suffix}`, context: exactContext,
        native: null, policy: null, testRevision: null, ownerId: plan.ownerId, createdAt: provenance.recordedAt, window: plan.window, provenance, access,
        metrics: plan.metrics.map(metric => ({ id: metric.id, unit: metric.unit, window: plan.window, ownerId: plan.ownerId, direction: metric.direction, baseline: { value: null, provenance: null } })),
      })
      const firstCase = caseRecord('one')
      const secondCase = caseRecord('two')
      const attempt: EvidenceEventInput = { schemaVersion: 1, id: 'attempt-one', caseId: firstCase.id, context: exactContext, correlationId: firstCase.correlationId,
        kind: 'attempt', outcome: 'pending', native: null, policy: null, testRevision: null, observedAt: '2026-09-11T11:00:00Z', ownerId: plan.ownerId, provenance, access, measurements: [], details: {} }
      const observed: EvidenceEventInput = { ...attempt, id: 'observed-one', kind: 'observed', outcome: 'succeeded', observedAt: provenance.recordedAt, attemptEventId: attempt.id, receiptId: 'receipt-one',
        measurements: plan.metrics.map(metric => ({ metricId: metric.id, value: metric.id === 'cost' ? 4 : 3, unit: metric.unit, window: plan.window, ownerId: plan.ownerId })), details: { latencyMs: 15, payload: 'redact-this-private-field' } }
      const failed: EvidenceEventInput = { ...observed, id: 'observed-two', caseId: secondCase.id, correlationId: secondCase.correlationId, outcome: 'failed', attemptEventId: undefined, receiptId: undefined,
        measurements: observed.measurements.map(metric => ({ ...metric, value: metric.metricId === 'cost' ? 2 : 5 })), details: {} }
      const content = JSON.stringify({ schemaVersion: 1, kind: 'scorecard-evidence-import', context: exactContext, populationId: plan.populationId,
        fixture: { schemaVersion: 1, kind: 'evidence-fixture', cases: [firstCase, secondCase], events: [observed, failed, attempt, observed] } })
      const inputFile = scorecard.getByLabel('Import scorecard evidence JSON', { exact: true })
      await inputFile.setInputFiles({ name: 'too-large.json', mimeType: 'application/json', buffer: Buffer.alloc(SCORECARD_LIMITS.bytes + 1, ' ') })
      await uiExpect(scorecard.getByRole('alert')).toContainText('200,000-byte limit')
      await inputFile.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{broken') })
      await uiExpect(scorecard.getByRole('button', { name: 'Preview evidence', exact: true })).toHaveCount(0)
      await inputFile.setInputFiles({ name: 'evidence.json', mimeType: 'application/json', buffer: Buffer.from(content) })
      await uiExpect(scorecard.getByRole('button', { name: 'Preview evidence', exact: true })).toBeDisabled()
      await scorecard.getByRole('checkbox').check()
      await scorecard.getByRole('button', { name: 'Preview evidence', exact: true }).click()
      const importedResults = scorecard.getByRole('region', { name: 'Imported results', exact: true })
      await uiExpect(importedResults).toBeVisible()
      await uiExpect(importedResults).toContainText('Not independently verified')
      await uiExpect(importedResults.locator('tbody tr').first()).toContainText('4 minutes')
      await uiExpect(importedResults).toContainText('Within proposed target in sample')
      await uiExpect(importedResults).toContainText('1 succeeded / 1 failed / 0 denied / 0 unknown')
      await uiExpect(importedResults).toContainText('1 duplicate events')
      await uiExpect(importedResults).toContainText('1 fields redacted')
      await uiExpect(importedResults).not.toContainText('redact-this-private-field')
      await uiExpect(importedResults.locator('dl > div').filter({ has: page.getByText('Cost per successful imported case', { exact: true }) })).toContainText('6 USD')
      await uiExpect(importedResults.locator('dl > div').filter({ has: page.getByText('Realized ROI', { exact: true }) })).toContainText('Not measured')
      await uiExpect(charts).toHaveAttribute('aria-label', 'Unverified import charts')
      await uiExpect(charts.locator('.outcome-kpi-value')).toHaveText(['4 minutes', '3 USD'])
      await uiExpect(charts.locator('.outcome-chart-kpis small').first()).toHaveText('Imported mean / 2 of 2 cases')
      await uiExpect(comparisonBars).toHaveCount(3)
      await uiExpect(charts.locator('[data-chart="case-outcomes"] .outcome-donut-total strong')).toHaveText('2')
      await uiExpect(charts.locator('[data-chart="case-outcomes"] svg path')).toHaveCount(2)
      await uiExpect(charts.locator('.outcome-distribution-key dd')).toHaveText(['1', '1', '0', '0'])
      await charts.scrollIntoViewIfNeeded()
      await charts.screenshot({ path: join(artifacts, `charts-${viewport.width}.png`) })
      await charts.locator('.outcome-chart-values summary').click()
      await uiExpect(charts.locator('.outcome-chart-table tbody tr').first()).toContainText('4 minutes')
      await uiExpect(charts.locator('.outcome-chart-table tbody tr').first()).toContainText('2/2')
      await charts.locator('.outcome-chart-values summary').click()
      await scorecard.getByRole('button', { name: 'Sample scorecard', exact: true }).click()
      await uiExpect(charts).toHaveAttribute('aria-label', 'Synthetic example charts')
      await uiExpect(charts.locator('.outcome-kpi-value').first()).toHaveText('10.3 minutes')
      await uiExpect(scorecard.locator('[data-chart="sample-cycle-time"] svg')).toBeVisible()
      await uiExpect(importedResults).toHaveCount(0)
      await scorecard.getByRole('button', { name: 'Process scorecard', exact: true }).click()
      await uiExpect(importedResults).toBeVisible()
      await uiExpect(charts).toHaveAttribute('aria-label', 'Unverified import charts')
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('6')
      await uiExpect(scorecard).toContainText('evidence.json')
      expect(await importedResults.locator('.outcome-result-table').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      if (viewport.width === 390) expect((await importedResults.locator('caption').boundingBox())!.width).toBeGreaterThan(300)
      await importedResults.locator('.outcome-result-table').scrollIntoViewIfNeeded()
      await scorecard.screenshot({ path: join(artifacts, `metrics-${viewport.width}.png`) })
      await scorecard.locator('.outcome-body').evaluate(element => { element.scrollTop = element.scrollHeight })
      await uiExpect(importedResults.getByText('Realized ROI', { exact: true })).toBeInViewport()
      await scorecard.screenshot({ path: join(artifacts, `preview-${viewport.width}.png`) })
      expect(await scorecard.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      const summary = page.getByRole('article', { name: `${processRecord.name} outcome`, exact: true })
      await uiExpect(summary).toContainText('Imported mean')
      await uiExpect(summary).toContainText('Unverified / 2 of 2 cases')
      await uiExpect(summary).toContainText('Not measured')
      await launcher.click()
      await uiExpect(importedResults).toBeVisible()
      await scorecard.locator('#metric-0-target').fill('7')
      await uiExpect(importedResults).toHaveCount(0)
      for (const mode of ['currency', 'coverage', 'hash', 'unavailable'] as const) {
        previewMode = mode
        await scorecard.getByRole('checkbox').check()
        await scorecard.getByRole('button', { name: 'Preview evidence', exact: true }).click()
        await uiExpect(scorecard.getByRole('alert')).toContainText(mode === 'unavailable' ? 'Preview temporarily unavailable' : 'No results were accepted')
        await uiExpect(importedResults).toHaveCount(0)
        await uiExpect(scorecard.locator('#metric-0-baseline')).toHaveValue('10')
      }
      previewMode = 'ready'
      await scorecard.getByRole('button', { name: 'Preview evidence', exact: true }).click()
      await uiExpect(importedResults).toBeVisible()
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      contextMode = 'stale'
      await launcher.click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'no longer current' })).toBeVisible()
      await uiExpect(importedResults).toHaveCount(0)
      await uiExpect(scorecard).toContainText('retained preview belongs to an unavailable or superseded revision')
      await uiExpect(scorecard.getByRole('button', { name: 'Preview evidence', exact: true })).toBeDisabled()
      contextMode = 'ready'
      await scorecard.getByRole('button', { name: 'Recheck', exact: true }).click()
      await uiExpect(importedResults).toBeVisible()
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      contextMode = 'unavailable'
      await launcher.click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'Context temporarily unavailable' })).toBeVisible()
      await uiExpect(importedResults).toHaveCount(0)
      const savesBeforeSample = saveCalls.length
      await scorecard.getByRole('button', { name: 'Sample scorecard', exact: true }).click()
      await uiExpect(charts).toHaveAttribute('aria-label', 'Synthetic example charts')
      await uiExpect(scorecard).not.toContainText('Context temporarily unavailable')
      await scorecard.getByRole('button', { name: 'Process scorecard', exact: true }).click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'Context temporarily unavailable' })).toBeVisible()
      expect(saveCalls.length).toBe(savesBeforeSample)
      contextMode = 'ready'
      await scorecard.getByRole('button', { name: 'Recheck', exact: true }).click()
      await uiExpect(importedResults).toBeVisible()
      const close = scorecard.getByRole('button', { name: 'Close', exact: true })
      await close.focus()
      for (let step = 0; step < 5; step++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[open]'))).toBe(true) }
      await page.keyboard.press('Escape')
      await uiExpect(launcher).toBeFocused()
      await openWorkspaceView(page, 'Processes')
      await processListButton(page, processRecord.name).click()
      await page.getByRole('button', { name: 'Outcome scorecard', exact: true }).click()
      await uiExpect(importedResults).toBeVisible()
      await uiExpect(scorecard.locator('#metric-0-baseline')).toHaveValue('10')
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      await openWorkspaceView(page, 'Home')
      await page.getByRole('button', { name: `Outcome scorecard for ${catalog[1].name}`, exact: true }).click()
      await uiExpect(scorecard.getByLabel('Proposed owner ID', { exact: true })).toHaveValue('')
      await uiExpect(scorecard.locator('#metric-0-baseline')).toHaveValue('')
      await uiExpect(importedResults).toHaveCount(0)
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      await uiExpect(page.getByRole('article', { name: `${catalog[1].name} outcome`, exact: true })).toContainText('Not recorded')
      await uiExpect(page.getByRole('article', { name: `${catalog[1].name} outcome`, exact: true })).not.toContainText('Draft incomplete')
      expect(canonicalArtifactJson({ catalog, templates })).toBe(originalSnapshot)
      expect(forbiddenRequests).toEqual([])
      await page.reload()
      await uiExpect(page.getByRole('region', { name: 'Unfinished work', exact: true })).toHaveCount(0)
      await uiExpect(summary).not.toContainText('Imported mean')
      await launcher.click()
      await uiExpect(scorecard.getByLabel('Proposed owner ID', { exact: true })).toBeEnabled()
      await scorecard.getByLabel('Import measurement plan JSON', { exact: true }).setInputFiles({ name: 'persisted-plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(plan)) })
      await scorecard.getByRole('button', { name: 'Use imported plan', exact: true }).click()
      const savePlan = scorecard.getByRole('button', { name: 'Save plan revision', exact: true })
      await uiExpect(savePlan).toBeDisabled()
      await scorecard.getByLabel('Change reason', { exact: true }).fill('Initial persisted draft')
      loseSaveResponse = true
      await savePlan.click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'previous save has not been reconciled' })).toBeVisible()
      await uiExpect(scorecard.locator('#metric-0-target')).toBeDisabled()
      await scorecard.getByRole('button', { name: 'Sample scorecard', exact: true }).click()
      await uiExpect(scorecard.locator('[data-chart="sample-cycle-time"] svg')).toBeVisible()
      await scorecard.getByRole('button', { name: 'Process scorecard', exact: true }).click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'previous save has not been reconciled' })).toBeVisible()
      await uiExpect(scorecard.locator('#metric-0-target')).toBeDisabled()
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      await launcher.click()
      await uiExpect(scorecard.getByRole('button', { name: 'Retry plan save', exact: true })).toBeEnabled()
      await scorecard.getByRole('button', { name: 'Retry plan save', exact: true }).click()
      await uiExpect(scorecard).toContainText('saved as revision 1')
      expect(planRevisions).toHaveLength(1)
      expect(saveCalls[0].requestId).toBe(saveCalls[1].requestId)
      await scorecard.locator('#metric-0-baseline').fill('1e999')
      await uiExpect(scorecard.getByRole('heading', { name: processRecord.name, exact: true })).toBeVisible()
      await uiExpect(scorecard.locator('#metric-0-baseline')).toHaveValue('')
      await scorecard.locator('#metric-0-baseline').fill('10')
      await scorecard.locator('#metric-0-target').fill('4')
      await scorecard.getByLabel('Change reason', { exact: true }).fill('Tighter proposed target')
      await savePlan.click()
      await uiExpect(scorecard).toContainText('saved as revision 2')
      await scorecard.getByLabel('Inspect saved revision', { exact: true }).selectOption('1')
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('5')
      await uiExpect(scorecard.locator('#metric-0-target')).toBeDisabled()
      await scorecard.getByLabel('Proposed reviewer ID', { exact: true }).fill('named-reviewer')
      const reviewDownload = page.waitForEvent('download')
      await scorecard.getByRole('button', { name: 'Export review handoff', exact: true }).click()
      const reviewStream = await (await reviewDownload).createReadStream()
      if (!reviewStream) throw new Error('No review handoff stream.')
      const reviewChunks: Buffer[] = []
      for await (const chunk of reviewStream) reviewChunks.push(Buffer.from(chunk))
      const handoff = outcomeReviewHandoffSchema.parse(JSON.parse(Buffer.concat(reviewChunks).toString('utf8')))
      expect(handoff).toMatchObject({ revision: planRevisions[0], proposedReviewerId: 'named-reviewer', actorAuthenticated: false, businessApproval: 'NOT_GRANTED' })
      expect(handoff.checks.every(check => check.status === 'pending')).toBe(true)
      await scorecard.getByRole('button', { name: 'Use revision as draft', exact: true }).click()
      await scorecard.getByRole('button', { name: 'Use imported plan', exact: true }).click()
      await uiExpect(scorecard.getByRole('button', { name: 'Export review handoff', exact: true })).toBeDisabled()
      await scorecard.getByLabel('Change reason', { exact: true }).fill('Restore initial target for review')
      await savePlan.click()
      await uiExpect(scorecard).toContainText('saved as revision 3')
      expect(planRevisions[2].plan).toEqual(planRevisions[0].plan)
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      await page.reload()
      await uiExpect(summary).toContainText('Saved plan v3 / local draft')
      await uiExpect(summary).toContainText('10 minutes')
      await uiExpect(summary).not.toContainText('Imported mean')
      await launcher.click()
      await uiExpect(scorecard).toContainText('Latest saved plan: v3')
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('5')
      await uiExpect(scorecard.getByRole('button', { name: 'Preview evidence', exact: true })).toHaveCount(0)
      await uiExpect(savePlan).toBeDisabled()
      await scorecard.locator('#metric-0-target').fill('3')
      const otherContent = { ...planRevisions[2], version: 4, parentVersion: 3, changeReason: 'Another editor', plan: { ...plan, metrics: plan.metrics.map((metric, index) => index ? metric : { ...metric, target: 6 }) } }
      otherContent.planHash = await hashDecisionValue(otherContent.plan)
      const { recordHash: ignoredHash, ...otherRecord } = otherContent
      expect(ignoredHash).toBeTruthy()
      planRevisions.push({ ...otherRecord, recordHash: await hashDecisionValue(otherRecord) })
      await scorecard.getByLabel('Change reason', { exact: true }).fill('Retained local changes')
      await savePlan.click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'A newer plan revision exists.' })).toBeVisible()
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('3')
      await scorecard.getByRole('button', { name: 'Refresh saved plans', exact: true }).click()
      await uiExpect(scorecard).toContainText('Latest saved plan: v4')
      await scorecard.getByRole('button', { name: 'Keep draft on latest base', exact: true }).click()
      await savePlan.click()
      await uiExpect(scorecard).toContainText('saved as revision 5')
      expect(planRevisions[4].plan.metrics[0].target).toBe(3)
      await inputFile.setInputFiles({ name: 'temporary-evidence.json', mimeType: 'application/json', buffer: Buffer.from(content) })
      await scorecard.getByRole('checkbox').check()
      await scorecard.getByRole('button', { name: 'Preview evidence', exact: true }).click()
      await uiExpect(importedResults).toBeVisible()
      const refreshedPlan = { ...plan, metrics: plan.metrics.map((metric, index) => index ? metric : { ...metric, target: 8 }) }
      const refreshedRecord = { ...otherRecord, version: 6, parentVersion: 5, changeReason: 'Another editor while this session is clean', plan: refreshedPlan, planHash: await hashDecisionValue(refreshedPlan) }
      planRevisions.push({ ...refreshedRecord, recordHash: await hashDecisionValue(refreshedRecord) })
      await scorecard.getByRole('button', { name: 'Refresh saved plans', exact: true }).click()
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('8')
      await uiExpect(scorecard.getByRole('button', { name: 'Keep draft on latest base', exact: true })).toHaveCount(0)
      await uiExpect(importedResults).toHaveCount(0)
      await uiExpect(scorecard).toContainText('temporary-evidence.json')
      await uiExpect(scorecard.getByRole('checkbox')).not.toBeChecked()
      await uiExpect(savePlan).toBeDisabled()
      await scorecard.locator('#metric-0-target').fill('2')
      await scorecard.getByLabel('Change reason', { exact: true }).fill('Server response and source revision recovery')
      loseSaveResponse = true
      saveFailureStatus = 503
      await savePlan.click()
      await uiExpect(scorecard.getByRole('button', { name: 'Retry plan save', exact: true })).toBeEnabled()
      const interruptedRequest = saveCalls.at(-1)!
      contextMode = 'stale'
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      await launcher.click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'no longer current' })).toBeVisible()
      await scorecard.getByRole('button', { name: 'Retry plan save', exact: true }).click()
      await uiExpect(scorecard).toContainText('saved as revision 7')
      expect(saveCalls.at(-1)!.requestId).toBe(interruptedRequest.requestId)
      expect(planRevisions).toHaveLength(7)
      await uiExpect(scorecard.locator('#metric-0-target')).toBeDisabled()
      contextMode = 'ready'
      await scorecard.getByRole('button', { name: 'Recheck', exact: true }).click()
      await uiExpect(scorecard.locator('#metric-0-target')).toBeEnabled()
      await scorecard.locator('#metric-0-target').fill('1')
      await scorecard.getByLabel('Change reason', { exact: true }).fill('Source changed before append')
      contextMode = 'stale'
      await savePlan.click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'process or blueprint changed' })).toBeVisible()
      await uiExpect(scorecard.getByRole('button', { name: 'Keep draft on latest base', exact: true })).toHaveCount(0)
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('1')
      await uiExpect(savePlan).toBeDisabled()
      expect(planRevisions).toHaveLength(7)
      contextMode = 'ready'
      await scorecard.getByRole('button', { name: 'Recheck', exact: true }).click()
      await uiExpect(scorecard.locator('#metric-0-target')).toBeEnabled()
      const historyBounds = (await scorecard.getByLabel('Inspect saved revision', { exact: true }).boundingBox())!
      expect(historyBounds.height).toBeGreaterThanOrEqual(36)
      if (viewport.width === 390) expect((await scorecard.getByLabel('Change reason', { exact: true }).boundingBox())!.width).toBeGreaterThan(300)
      await scorecard.screenshot({ path: join(artifacts, `saved-history-${viewport.width}.png`) })
      planReadMode = 'unavailable'
      await scorecard.getByRole('button', { name: 'Refresh saved plans', exact: true }).click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'Saved plans temporarily unavailable.' })).toBeVisible()
      await uiExpect(savePlan).toBeDisabled()
      planReadMode = 'tampered'
      await scorecard.getByRole('button', { name: 'Refresh saved plans', exact: true }).click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'identity or integrity validation' })).toBeVisible()
      planReadMode = 'ready'
      await scorecard.getByRole('button', { name: 'Refresh saved plans', exact: true }).click()
      while (planRevisions.length < 12) {
        const version = planRevisions.length + 1
        const content = { ...refreshedRecord, version, parentVersion: version - 1, changeReason: `Retained draft ${version}` }
        planRevisions.push({ ...content, recordHash: await hashDecisionValue(content) })
      }
      await scorecard.getByRole('button', { name: 'Refresh saved plans', exact: true }).click()
      await uiExpect(scorecard).toContainText('Latest saved plan: v12')
      await uiExpect(scorecard.getByLabel('Inspect saved revision', { exact: true }).locator('option[value="1"]')).toHaveCount(0)
      await scorecard.getByRole('button', { name: 'Load older plan revisions', exact: true }).click()
      await scorecard.getByLabel('Inspect saved revision', { exact: true }).selectOption('1')
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('5')
      await uiExpect(scorecard.getByRole('button', { name: 'Load older plan revisions', exact: true })).toHaveCount(0)
      await scorecard.getByRole('button', { name: 'Refresh saved plans', exact: true }).click()
      await uiExpect(scorecard.getByLabel('Inspect saved revision', { exact: true })).toHaveValue('editing')
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('1')
      await uiExpect(scorecard.locator('#metric-0-target')).toBeEnabled()
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      planReadMode = 'unavailable'
      await page.reload()
      await uiExpect(summary).toContainText('Unavailable')
      await uiExpect(summary).not.toContainText('Not recorded')
      await uiExpect(summary).not.toContainText('Proposed baseline')
      planReadMode = 'ready'
      await page.getByRole('button', { name: 'Refresh Home', exact: true }).click()
      await uiExpect(summary).toContainText('Saved plan v12 / local draft')
      await uiExpect(summary).toContainText('Not measured')
      contextMode = 'stale'
      await launcher.click()
      await uiExpect(scorecard).toContainText('Latest saved plan: v12')
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'no longer current' })).toBeVisible()
      await scorecard.getByLabel('Inspect saved revision', { exact: true }).selectOption('12')
      await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('8')
      await uiExpect(scorecard.locator('#metric-0-target')).toBeDisabled()
      await uiExpect(savePlan).toBeDisabled()
      contextMode = 'ready'
      await scorecard.getByRole('button', { name: 'Recheck', exact: true }).click()
      await uiExpect(scorecard.locator('#metric-0-target')).toBeEnabled()
      await scorecard.locator('#metric-0-target').fill('9')
      await scorecard.getByLabel('Change reason', { exact: true }).fill('Retain request during an integrity failure')
      saveRejectionCode = 'RECORD_HASH_MISMATCH'
      await savePlan.click()
      await uiExpect(scorecard.getByRole('alert').filter({ hasText: 'Saved plan integrity check failed.' })).toBeVisible()
      await uiExpect(scorecard.locator('#metric-0-target')).toBeDisabled()
      const recoveryDownload = page.waitForEvent('download')
      await scorecard.getByRole('button', { name: 'Export pending save request', exact: true }).click()
      const recoveryStream = await (await recoveryDownload).createReadStream()
      if (!recoveryStream) throw new Error('No pending save export stream.')
      const recoveryChunks: Buffer[] = []
      for await (const chunk of recoveryStream) recoveryChunks.push(Buffer.from(chunk))
      const recoveryRequest = outcomePlanSaveSchema.parse(JSON.parse(Buffer.concat(recoveryChunks).toString('utf8')))
      expect(recoveryRequest).toEqual(saveCalls.at(-1))
      expect(recoveryRequest.plan.metrics[0].target).toBe(9)
      expect(planRevisions).toHaveLength(12)
      await uiExpect(scorecard.getByRole('button', { name: 'Export plan', exact: true })).toBeEnabled()
      saveRejectionCode = undefined
      await scorecard.getByRole('button', { name: 'Retry plan save', exact: true }).click()
      await uiExpect(scorecard).toContainText('saved as revision 13')
      expect(saveCalls.at(-1)!.requestId).toBe(recoveryRequest.requestId)
      await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      expect(canonicalArtifactJson({ catalog, templates })).toBe(originalSnapshot)
      expect(JSON.stringify(planRevisions)).not.toContain('redact-this-private-field')
      await browserContext.close()
    }
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    expect(previews.length).toBeGreaterThanOrEqual(12)
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ viewportWidths: [1440, 390], previewRequests: previews.length, businessWrites: 0, exactContext: true, draftOnly: true, importedUnverified: true, pageErrors, forbiddenRequests }, null, 2))
  } finally { await browser.close(); await frontendServer.close() }
  // This test takes 65 to 100 s on a CI runner and more than 180 s on a busy developer machine, so it shares the 300 s limit of the longest test in this file.
}, 300_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('draws the synthetic sample scorecard without adopting it as process outcome data', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'sample-scorecard-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const writeAttempts: string[] = []
  const pageErrors: string[] = []
  try {
    for (const surface of [{ width: 1440, height: 1000, colorScheme: 'light' as const }, { width: 390, height: 844, colorScheme: 'light' as const }, { width: 390, height: 844, colorScheme: 'dark' as const }]) {
      const browserContext = await browser.newContext({ viewport: { width: surface.width, height: surface.height }, colorScheme: surface.colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true })
      const templates = getSeedBlueprints()
      const catalog = initialProcessCatalog(templates)
      const processRecord = catalog[0]
      const blueprint = templates[0]
      const originalSnapshot = canonicalArtifactJson({ catalog, templates })
      const contextFor = async (id: string): Promise<DecisionContext> => {
        const record = catalog.find(entry => entry.id === id)!
        const source = templates.find(entry => entry.id === record.blueprintId)!
        return {
          workspaceId: 'local', processId: record.id, processRevision: { version: record.version, contentHash: await hashDecisionValue(record) },
          blueprintRevision: { blueprintId: source.id, revisionId: 'revision-sample-fixture', version: source.version, contentHash: await hashDecisionValue(source) },
        }
      }
      await browserContext.routeWebSocket('**/*', socket => socket.close())
      await browserContext.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === frontend && request.method() === 'GET') {
          if (url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(templates) }); return }
          if (url.pathname === '/api/process-catalog') { await route.fulfill({ json: catalog }); return }
          if (await mockBlueprintRevisionHistory(route, templates)) return
          const context = /^\/api\/processes\/([^/]+)\/context$/.exec(url.pathname)
          if (context) { await route.fulfill({ json: await contextFor(context[1]) }); return }
          const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
          if (history) { await route.fulfill({ json: { ...emptyHistory(), processId: history[1], page: { limit: Number(url.searchParams.get('limit')), offset: 0, total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return }
          const plans = /^\/api\/processes\/([^/]+)\/outcome-plans$/.exec(url.pathname)
          if (plans) { await route.fulfill({ json: { context: await contextFor(plans[1]), currentVersion: 0, current: null, revisions: [], page: { limit: 10, offset: 0, total: 0, hasMore: false } } }); return }
          if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        }
        if (request.method() !== 'GET') writeAttempts.push(`${request.method()} ${url.pathname}`)
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await browserContext.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      await page.goto(`${frontend}/?theme=${surface.colorScheme}&view=home`)
      const summary = page.getByRole('article', { name: `${processRecord.name} outcome`, exact: true })
      await uiExpect(summary).toContainText('Not recorded')
      const open = page.getByRole('button', { name: 'Sample scorecard', exact: true })
      await open.click()
      const modal = page.getByRole('dialog', { name: 'Sample outcome scorecard', exact: true })
      await uiExpect(modal.getByRole('heading', { name: 'Purchase preparation', exact: true })).toBeVisible()
      await uiExpect(modal).toContainText('Ten invented requests')
      await uiExpect(modal).toContainText('Synthetic / not pilot results')
      const charts = modal.locator('section.outcome-visuals')
      await uiExpect(charts).toHaveAttribute('aria-label', 'Synthetic example charts')
      await uiExpect(charts.locator('.outcome-kpi-value')).toHaveText(['10.3 minutes', '4.8 minutes', '3.53 USD', '80%'])
      await uiExpect(charts.locator('.outcome-chart-kpis small').first()).toHaveText('Sample mean / 10 of 10 cases')
      await uiExpect(charts.locator('figure.outcome-comparison')).toHaveAttribute('aria-label', 'Cycle time baseline target and sample comparison')
      await uiExpect(charts.locator('.outcome-chart-legend dd')).toHaveText(['24 minutes', '10 minutes', '10.3 minutes'])
      await uiExpect(charts.locator('figure.outcome-comparison figcaption')).toHaveText('Outside target in this sample / coverage 10 of 10')
      await uiExpect(charts.locator('[data-chart="case-outcomes"] .outcome-donut-total strong')).toHaveText('10')
      await uiExpect(charts.locator('.outcome-distribution-key dd')).toHaveText(['8', '1', '1', '0'])

      const bars = charts.locator('[data-chart="metric-comparison"] svg path')
      const barShapes = await bars.evaluateAll(nodes => nodes.map(node => { const box = (node as SVGGraphicsElement).getBBox(); return { width: box.width, height: box.height } }))
      expect(barShapes).toHaveLength(3)
      expect(barShapes.every(shape => shape.width > 1 && shape.height > 1)).toBe(true)
      expect(barShapes[0].width).toBeGreaterThan(barShapes[1].width)
      expect(await bars.evaluateAll(nodes => nodes.map(node => node.getAttribute('fill')))).toEqual(['var(--pbc-border-strong)', 'var(--pbc-link)', 'var(--pbc-accent)'])
      expect(await bars.first().evaluate(node => getComputedStyle(node).fill)).toMatch(/^rgb/)
      const sectors = await charts.locator('[data-chart="case-outcomes"] svg path').evaluateAll(nodes => nodes.map(node => (node as SVGGraphicsElement).getBBox().width))
      expect(sectors).toHaveLength(3)
      expect(sectors.every(width => width > 1)).toBe(true)
      const trend = modal.locator('[data-chart="sample-cycle-time"] svg')
      await uiExpect(trend).toBeVisible()
      await uiExpect(trend.locator('circle')).toHaveCount(10)
      expect(((await trend.locator('.recharts-line-curve').getAttribute('d')) ?? '').split('L')).toHaveLength(10)
      await uiExpect(modal.locator('.outcome-chart-frame [tabindex="0"]')).toHaveCount(3)
      const chart = (name: RegExp) => modal.getByRole('application', { name })
      const comparisonChart = chart(/Synthetic example .* Cycle time comparison/)
      const distributionChart = chart(/Synthetic example .* Case outcomes .*10 cases/)
      await uiExpect(chart(/Synthetic example .* Cycle time by case/)).toBeVisible()
      await comparisonChart.focus()
      await page.keyboard.press('Tab')
      await uiExpect(distributionChart).toBeFocused()
      await page.keyboard.press('Tab')
      await uiExpect(charts.locator('.outcome-chart-values summary')).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await uiExpect(distributionChart).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await uiExpect(comparisonChart).toBeFocused()
      await charts.scrollIntoViewIfNeeded()
      await charts.screenshot({ path: join(artifacts, `charts-${surface.colorScheme}-${surface.width}.png`) })

      const compare = charts.getByRole('combobox', { name: /^Compare metric/ })
      await compare.selectOption({ label: 'First-pass completion' })
      await uiExpect(chart(/Synthetic example .* First-pass completion comparison/)).toBeVisible()
      await uiExpect(charts.locator('figure.outcome-comparison')).toHaveAttribute('aria-label', 'First-pass completion baseline target and sample comparison')
      await uiExpect(charts.locator('.outcome-chart-legend dd')).toHaveText(['70%', '90%', '80%'])
      await compare.selectOption({ label: 'Cycle time' })
      await charts.locator('.outcome-chart-values summary').click()
      await uiExpect(charts.locator('.outcome-chart-table tbody tr')).toHaveCount(4)
      await uiExpect(charts.locator('.outcome-chart-table tbody tr').nth(2)).toContainText('12 USD')
      await uiExpect(charts.locator('.outcome-chart-table tbody tr').nth(2)).toContainText('3.53 USD')
      await charts.locator('.outcome-chart-values summary').click()
      await uiExpect(modal.locator('.outcome-sample-bottom')).toContainText('35.3 USD')
      await uiExpect(modal.locator('.outcome-sample-bottom')).toContainText('Realized ROI: Not measured')
      await modal.getByText('Sample assumptions', { exact: true }).click()
      await uiExpect(modal.locator('details').filter({ hasText: 'Sample assumptions' }).locator('li')).toHaveCount(5)
      await uiExpect(modal).toContainText('All baseline, target and case values are invented')

      expect(await modal.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      const comparison = (await charts.locator('figure.outcome-comparison').boundingBox())!
      const distribution = (await charts.locator('figure.outcome-distribution').boundingBox())!
      expect(comparison.width).toBeGreaterThan(200)
      expect(distribution.width).toBeGreaterThan(180)
      expect(comparison.y + comparison.height <= distribution.y + 1 || comparison.x + comparison.width <= distribution.x + 1).toBe(true)
      expect(await charts.locator('.outcome-chart-toolbar span').evaluate(element => {
        const figure = element.closest('figure')!.getBoundingClientRect()
        const hint = element.getBoundingClientRect()
        return element.scrollWidth <= element.clientWidth + 1 && hint.right <= figure.right + 1
      })).toBe(true)
      await modal.screenshot({ path: join(artifacts, `sample-${surface.colorScheme}-${surface.width}.png`) })
      await modal.locator('[data-chart="sample-cycle-time"]').scrollIntoViewIfNeeded()
      await modal.screenshot({ path: join(artifacts, `sample-trend-${surface.colorScheme}-${surface.width}.png`) })

      if (surface.width === 1440) {
        const download = page.waitForEvent('download')
        await modal.getByRole('button', { name: 'Download sample JSON', exact: true }).click()
        const file = await download
        expect(file.suggestedFilename()).toBe('synthetic-purchase-outcome-scorecard.json')
        const stream = await file.createReadStream()
        if (!stream) throw new Error('The sample download did not expose its content.')
        const chunks: Buffer[] = []
        for await (const chunk of stream) chunks.push(Buffer.from(chunk))
        const text = Buffer.concat(chunks).toString('utf8')
        const sample = JSON.parse(text)
        expect(sample).toMatchObject({ kind: 'synthetic-outcome-scorecard', status: 'illustrative-only', realizedRoi: null, businessApproval: 'NOT_GRANTED', executionClaim: 'NOT_INFERRED', totalCost: 35.3, currency: 'USD' })
        expect(sample.context).toBeUndefined()
        expect(sample.cases).toHaveLength(10)
        expect(sample.data.coverage).toEqual({ cases: 10, succeeded: 8, failed: 1, denied: 1, unknown: 0 })
        expect(sample.data.metrics.map((metric: { baseline: number; target: number; result: number }) => [metric.baseline, metric.target, metric.result]))
          .toEqual([[24, 10, 10.3], [18, 6, 4.8], [12, 4, 3.53], [70, 90, 80]])
        expect(outcomePlanSchema.safeParse(sample).success).toBe(false)
        expect(text).not.toContain(processRecord.id)
        expect(text).not.toContain(blueprint.id)
      }

      await modal.getByRole('button', { name: 'Close', exact: true }).click()
      await uiExpect(modal).toHaveCount(0)
      await uiExpect(open).toBeFocused()
      await uiExpect(summary).toContainText('Not recorded')
      await uiExpect(summary).not.toContainText('10.3')
      const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))
      expect(storage).not.toContain('synthetic-outcome-scorecard')
      expect(storage).not.toContain('Ten invented requests')

      if (surface.width === 1440) {
        const launcher = page.getByRole('button', { name: `Outcome scorecard for ${processRecord.name}`, exact: true })
        const scorecard = page.getByRole('dialog', { name: 'Outcome scorecard', exact: true })
        await launcher.click()
        await scorecard.locator('#metric-0-baseline').fill('12')
        await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
        await open.click()
        await uiExpect(modal.getByRole('heading', { name: 'Purchase preparation', exact: true })).toBeVisible()
        await modal.getByRole('button', { name: 'Close', exact: true }).click()
        await launcher.click()
        await uiExpect(scorecard.locator('#metric-0-baseline')).toHaveValue('12')
        await uiExpect(scorecard.locator('#metric-0-target')).toHaveValue('')
        await scorecard.getByRole('button', { name: 'Close', exact: true }).click()
      }
      expect(canonicalArtifactJson({ catalog, templates })).toBe(originalSnapshot)
      await browserContext.close()
    }
    expect(pageErrors).toEqual([])
    expect(writeAttempts).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ surfaces: ['1440 light', '390 light', '390 dark'], syntheticOnly: true, downloadedSample: true, businessWrites: 0, writeAttempts, pageErrors, forbiddenRequests }, null, 2))
  } finally { await browser.close(); await frontendServer.close() }
}, 180_000)

