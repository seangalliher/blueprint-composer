import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import { expectNoAccessibilityViolations } from './test-accessibility'
import { expectNoSplitWords, expectStacked } from './test-layout'

const environmentId = '11111111-1111-4111-8111-111111111111'
const workflowId = '22222222-2222-4222-8222-222222222222'
const runIds = ['08584040308256490337856939319CU19', '08584040308256490337856939320CU19']
const checkedAt = '2026-12-19T07:53:13.337Z'
const workflow = {
  name: 'Invoice exception triage', url: `https://copilotstudio.preview.microsoft.com/environments/${environmentId}/flows/${workflowId}`,
  blueprintVersion: 2, linkedAt: checkedAt, lifecycle: 'published', verification: 'service-verified',
}

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('keeps the notes of the workflow observation section as wide as the section, on desktop and mobile', async () => {
  const virtualId = '\0workflow-observation-harness'
  const results = fileURLToPath(new URL('../../test-results/workflow-observation/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'run-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), logLevel: 'error', cacheDir: join(artifacts, 'vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [react(), {
      name: 'isolated-workflow-observation-harness',
      resolveId(id) { if (id === 'virtual:workflow-observation-harness') return virtualId },
      load(id) {
        if (id !== virtualId) return
        return `import { createElement } from 'react';
          import { createRoot } from 'react-dom/client';
          import { WorkflowMcpObservationSection } from '/src/components/WorkflowMcpObservationSection.tsx';
          import '/src/index.css'; import '/src/App.css'; import '/src/components/ProcessCatalogView.css';
          const section = createElement(WorkflowMcpObservationSection, { processId: 'process-invoice-exception-triage', workflow: ${JSON.stringify(workflow)}, blueprint: undefined });
          createRoot(document.getElementById('root')).render(createElement('section', { className: 'process-catalog-view', 'data-presentation': 'workflows', 'aria-label': 'Workflow' },
            createElement('div', { className: 'pc-detail' }, section)));`
      },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] !== '/__workflow-observation.html') { next(); return }
          void server.transformIndexHtml('/__workflow-observation.html', '<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Isolated workflow observation</title></head><body><main><h1>Process Blueprint Composer</h1><h2>Workflow</h2><div id="root" style="max-width: 992px; margin: 0 auto; padding: 0 16px"></div></main><script type="module" src="/@id/virtual:workflow-observation-harness"></script></body></html>')
            .then(html => { response.setHeader('Content-Type', 'text/html'); response.end(html) })
            .catch(next)
        })
      },
    }],
  })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('No isolated loopback port was opened.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const errors: string[] = []
  const forbidden: string[] = []

  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.routeWebSocket('**/*', socket => socket.close())
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== frontend) { forbidden.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
        if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        const runs = `/api/studio/mcp/workflows/${workflowId}/runs`
        if (request.method() === 'POST' && url.pathname === '/api/studio/mcp/drift') {
          await route.fulfill({ json: { workflowId, environmentId, status: 'drifted', revision: 'W/"42299339"', driftReasons: ['The service revision is not the revision that was recorded when this workflow was linked.', 'The fields that the Composer owns no longer match the hash that was recorded for them.'], checkedAt } })
          return
        }
        if (request.method() === 'GET' && url.pathname === runs) {
          const items = runIds.map(runId => ({ runId, status: 'succeeded', durationSeconds: 44.61 }))
          await route.fulfill({ json: { workflowId, environmentId, runs: items, counts: { total: 2, succeeded: 2, failed: 0, cancelled: 0, running: 0, unknown: 0 }, skippedEntries: 0, truncated: false, note: 'Read from the service.', checkedAt } })
          return
        }
        if (request.method() === 'GET' && url.pathname === `${runs}/${runIds[0]}/diagnostics`) {
          const diagnostics = { environmentId, workflowId, runId: runIds[0], status: 'succeeded', durationSeconds: 44.61, actionCount: 4, succeededActionCount: 3, failedActionCount: 0, actionsTruncated: false, contentAccessConfirmed: false, checkedAt }
          await route.fulfill({ json: { status: 'measured', diagnostics, evidence: { id: 'evidence-1', title: 'Measured run', kind: 'native-node-test', observedAt: checkedAt, details: {} } } })
          return
        }
        forbidden.push(`${request.method()} ${url.pathname}`)
        await route.fulfill({ status: 404, json: { code: 'NOT_MOCKED', error: 'Not mocked.' } })
      })
      await page.goto(`${frontend}/__workflow-observation.html`)
      const section = page.getByRole('region', { name: 'Copilot Studio MCP usage and drift' })
      const noOverflow = async (name: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} does not scroll sideways at ${viewport.width}px`).toBe(true)
      }

      // The text of a note is below its badge and as wide as the note, so that the words of the badge are not wrapped to make room for the text,
      // a run ID of 33 characters is not broken in two, and the facts of a run are not squeezed into a column beside the badge.
      await section.getByRole('button', { name: /Check service drift/ }).click()
      const drift = section.locator('.boundary-note', { hasText: 'Drift detected' })
      await uiExpect(drift).toContainText('no longer match the hash')
      await expectStacked(drift, `the drift at ${viewport.width}px`)
      expect((await drift.locator('.badge').boundingBox())!.height, `the badge of the drift is on one line at ${viewport.width}px`).toBeLessThan(30)
      await section.getByRole('button', { name: /Load recent runs/ }).click()
      const runsNote = section.locator('.boundary-note', { hasText: 'Recent observed runs' })
      await uiExpect(runsNote).toContainText(runIds[0])
      await expectStacked(runsNote, `the recent runs at ${viewport.width}px`)
      await section.getByRole('button', { name: /Import measured diagnostics/ }).first().click()
      const measured = section.locator('.boundary-note', { hasText: 'Measured (native-node-test)' })
      await uiExpect(measured).toContainText('4 (3 succeeded / 0 failed)')
      await expectStacked(measured, `the measured diagnostics at ${viewport.width}px`)
      expect((await measured.locator('dd', { hasText: runIds[0] }).boundingBox())!.height, `the run ID is on one line at ${viewport.width}px`).toBeLessThan(30)
      await expectNoSplitWords(page, `the observation notes at ${viewport.width}px`)
      await noOverflow('the observation notes')
      await expectNoAccessibilityViolations(page, `the observation notes at ${viewport.width}px`)
      await page.screenshot({ path: join(artifacts, `notes-${viewport.width}.png`), fullPage: true })
      await context.close()
    }
    expect(errors).toEqual([])
    expect(forbidden).toEqual([])
  } finally {
    await browser.close()
    await frontendServer.close()
  }
}, 120_000)
