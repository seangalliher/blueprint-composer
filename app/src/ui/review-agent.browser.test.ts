import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import { parseRequirementDocument, validateBlueprint } from '../domain/blueprint'
import type { Blueprint } from '../domain/contracts'
import { MAX_JSON_BYTES } from '../domain/generation-limits'
import { reviewAgentGuidance } from '../domain/review-agents'
import { bootstrapFixture } from './browser-test-harness'
import { navigationSearch } from './navigation'
import { expectNoAccessibilityViolations } from './test-accessibility'
import { mockBlueprintRevisionHistory } from './test-navigation'

// What the offline parser makes of a document: a rule step for each line and no agent step, so it cannot become a Copilot Studio draft.
const fromDocument = (): Blueprint => parseRequirementDocument('Invoice exceptions', [
  '1. AP Clerk reads the purchase order and the product receipt',
  '2. AP Clerk compares the invoice with the posted invoices',
  '3. AP Clerk prepares the correction draft',
].join('\n'))

// The most steps that a blueprint can have when it is saved, which is fewer than the canonical blueprint allows.
const atTheSavingLimit = (): Blueprint => parseRequirementDocument('Long procedure', Array.from({ length: 116 }, (_, index) => `${index + 1}. AP Clerk completes check ${index + 1}`).join('\n'))

// A blueprint that can be saved and is within 100 bytes of the size of the one request that saves it, so that one more step is too much.
const nearTheSizeLimit = (): Blueprint => {
  const base = parseRequirementDocument('Large evidence', '1. AP Clerk files the evidence\n2. AP Clerk checks the evidence\n3. AP Clerk records the evidence')
  const padded = (length: number): Blueprint => ({
    ...base,
    sources: [
      ...base.sources,
      ...Array.from({ length: 10 }, (_, index) => ({ id: `evidence-${index + 1}`, title: `Evidence ${index + 1}`, text: 'x'.repeat(50_000), kind: 'requirement' as const, provenance: 'user' as const })),
      { id: 'evidence-11', title: 'Evidence 11', text: 'x'.repeat(length), kind: 'requirement' as const, provenance: 'user' as const },
    ],
  })
  const bytes = (blueprint: Blueprint) => new TextEncoder().encode(JSON.stringify({ ...blueprint, reviewStatus: 'reviewed' })).length
  return padded(1 + MAX_JSON_BYTES - 100 - bytes(padded(1)))
}

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('adds a review agent after a step of a blueprint from a document, selects it, and saves it as a draft that a Copilot Studio draft can be built from, on desktop and mobile', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'review-agent-ui-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'),
    plugins: [react(), {
      name: 'review-agent-ui-fixture',
      resolveId: id => id === '\0review-agent-ui-fixture' ? id : undefined,
      load: id => id === '\0review-agent-ui-fixture' ? `
        import { createElement } from 'react';
        import { createRoot } from 'react-dom/client';
        import App from '/src/App.tsx';
        import '/src/index.css';
        createRoot(document.getElementById('root')).render(createElement(App));
      ` : undefined,
      transformIndexHtml: html => html.replace('/src/main.tsx', '/@id/__x00__review-agent-ui-fixture'),
    }],
    server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error',
  })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const forbiddenRequests: string[] = []
  const pageErrors: string[] = []

  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const mobile = viewport.width === 390
      const original = fromDocument()
      const long = atTheSavingLimit()
      expect(long.nodes).toHaveLength(120)
      const large = nearTheSizeLimit()
      expect(validateBlueprint(large).valid).toBe(true)
      expect(new TextEncoder().encode(JSON.stringify({ ...large, reviewStatus: 'reviewed' })).length).toBe(MAX_JSON_BYTES - 100)
      const blueprints = [structuredClone(original), structuredClone(long), structuredClone(large)]
      const snapshots = [structuredClone(original), structuredClone(long), structuredClone(large)]
      const writes: Blueprint[] = []
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin === frontend) {
          if (request.method() === 'GET' && url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(blueprints) }); return }
          if (request.method() === 'GET' && url.pathname === '/api/process-catalog') { await route.fulfill({ json: [] }); return }
          if (request.method() === 'POST' && url.pathname === '/api/blueprints') {
            const payload = request.postDataJSON() as Blueprint
            writes.push(structuredClone(payload))
            const saved: Blueprint = { ...payload, version: payload.version + 1 }
            blueprints[blueprints.findIndex(blueprint => blueprint.id === saved.id)] = saved
            snapshots.push(structuredClone(saved))
            await route.fulfill({ json: saved }); return
          }
          if (await mockBlueprintRevisionHistory(route, snapshots)) return
          const revision = /^\/api\/blueprints\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
          if (request.method() === 'GET' && revision) {
            const snapshot = snapshots.find(record => record.id === revision[1] && record.version === Number(revision[2]))
            await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'Exact revision unavailable.' } }); return
          }
          if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
        }
        forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const page = await context.newPage()
      page.on('pageerror', error => pageErrors.push(error.message))
      const inspector = page.locator('.node-inspector')
      const reviewSection = page.locator('.review-agent-section')
      const addButton = page.getByRole('button', { name: 'Add a review agent after this step', exact: true })
      const saveState = page.locator('.save-state')
      const showPane = async (pane: 'Process map' | 'Step inspector') => {
        if (mobile) await page.getByRole('button', { name: pane, exact: true }).click()
      }
      const noOverflow = async (name: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} does not scroll sideways at ${viewport.width}px`).toBe(true)
        expect(await reviewSection.evaluate(root => [root, ...root.querySelectorAll<HTMLElement>('*')]
          .filter(element => element.scrollWidth - element.clientWidth > 1 && !(element instanceof HTMLSelectElement))
          .map(element => `${element.tagName}.${element.className}:${element.scrollWidth - element.clientWidth}`)), `${name} fits its section at ${viewport.width}px`).toEqual([])
      }

      // A step with one continuation offers a review agent, and says what it does and what it does not do.
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: original.id, version: original.version }, nodeId: 'step-2' }, '?theme=light')}`)
      await uiExpect(page.locator('.model-heading h2')).toHaveText(original.name)
      await showPane('Step inspector')
      await uiExpect(inspector.locator('h3')).toHaveText(original.nodes.find(node => node.id === 'step-2')!.label)
      await uiExpect(reviewSection.getByRole('heading', { name: 'Add a review agent' })).toBeVisible()
      await uiExpect(reviewSection).toContainText('It takes no action, and no other step changes.')
      await uiExpect(reviewSection.getByLabel('What it prepares')).toHaveValue('summarize-evidence')
      await noOverflow('the offer')
      await expectNoAccessibilityViolations(page, `the offer at ${viewport.width}px`)
      await inspector.screenshot({ path: join(artifacts, `offer-${viewport.width}.png`) })

      // Unapplied edits come first: adding an agent selects it, so the edits would be hidden and then lost when the blueprint is saved.
      await inspector.getByLabel('Step label', { exact: true }).fill('A label that is not applied yet')
      await uiExpect(addButton).toBeDisabled()
      await uiExpect(reviewSection).toContainText('Apply or reset your unapplied edits first, so that adding the agent does not hide them.')
      await uiExpect(addButton).toHaveAccessibleDescription('Apply or reset your unapplied edits first, so that adding the agent does not hide them.')
      await noOverflow('the offer with unapplied edits')
      await expectNoAccessibilityViolations(page, `the offer with unapplied edits at ${viewport.width}px`)
      await page.getByRole('button', { name: 'Reset unapplied edits', exact: true }).click()
      await uiExpect(addButton).toBeEnabled()
      await uiExpect(reviewSection).not.toContainText('Apply or reset your unapplied edits first')

      // A trigger, a human review and an end step offer nothing.
      for (const nodeId of ['document-start', 'document-approval', 'document-end']) {
        await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: original.id, version: original.version }, nodeId }, '?theme=light')}`)
        await showPane('Step inspector')
        await uiExpect(inspector).toBeVisible()
        await uiExpect(reviewSection, nodeId).toHaveCount(0)
      }

      // Adding one selects it, marks the draft unsaved and says that an earlier review no longer applies.
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: original.id, version: original.version }, nodeId: 'step-2' }, '?theme=light')}`)
      await showPane('Step inspector')
      await reviewSection.getByLabel('What it prepares').selectOption('explain-exceptions')
      await addButton.click()
      await uiExpect(page.locator('.notice')).toContainText('A review agent was added after that step and is selected. This draft has unsaved edits. Previous blueprint review no longer applies.')
      await uiExpect(saveState).toHaveText('Unsaved edits')
      await uiExpect(inspector.locator('h3')).toHaveText('Explain declared exception paths')
      await uiExpect(inspector.locator('.eyebrow')).toHaveText('Agent')
      await uiExpect(inspector.getByRole('heading', { name: 'Agent instructions' })).toBeVisible()
      // An agent step offers no further agent, but the model it will run on can be chosen.
      await uiExpect(reviewSection).toHaveCount(0)
      await uiExpect(page.locator('.agent-model-fields')).toBeVisible()
      await expectNoAccessibilityViolations(page, `the new agent step at ${viewport.width}px`)
      await inspector.screenshot({ path: join(artifacts, `agent-${viewport.width}.png`) })

      // It sits right after the step in the list of steps, which is how the map and the numbering read.
      await showPane('Process map')
      if (!await page.locator('.step-list').count()) await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      const steps = page.locator('.step-list li')
      await uiExpect(steps).toHaveCount(original.nodes.length + 1)
      await uiExpect(steps.nth(original.nodes.findIndex(node => node.id === 'step-2') + 1)).toContainText('Explain declared exception paths')
      await page.screenshot({ path: join(artifacts, `steps-${viewport.width}.png`) })

      // Saving writes one new agent step and one rewired edge, as a draft.
      const saved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/blueprints' && response.request().method() === 'POST')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await saved
      await uiExpect(page.locator('.notice')).toContainText(`Version ${original.version + 1} saved to the server.`)
      await uiExpect(saveState).toHaveText('Saved')
      expect(writes).toHaveLength(1)
      const written = writes[0]!
      expect(validateBlueprint(written)).toEqual({ valid: true, errors: [] })
      expect(written).toMatchObject({ id: original.id, version: original.version, reviewStatus: 'draft' })
      expect(written.nodes.filter(node => node.kind === 'agent')).toHaveLength(1)
      expect(reviewAgentGuidance(written)).toMatchObject({ usable: true, count: 1 })
      expect(written.nodes.map(node => node.id)).toEqual(['document-start', 'step-1', 'step-2', 'review-agent', 'step-3', 'document-approval', 'document-end', 'document-revise'])
      expect(written.edges.filter(edge => edge.from === 'step-2').map(edge => edge.to)).toEqual(['review-agent'])
      expect(written.edges.filter(edge => edge.from === 'review-agent').map(edge => edge.to)).toEqual(['step-3'])
      expect(written.edges.filter(edge => edge.from === 'document-approval')).toEqual(original.edges.filter(edge => edge.from === 'document-approval'))

      // A blueprint that is at the limit that saving enforces is not made one that cannot be saved: nothing is added, and the person is told.
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: long.id, version: long.version }, nodeId: 'step-1' }, '?theme=light')}`)
      await showPane('Step inspector')
      await uiExpect(inspector.locator('h3')).toHaveText(long.nodes.find(node => node.id === 'step-1')!.label)
      await addButton.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'No review agent was added.' })).toContainText('<=120')
      await uiExpect(saveState).toHaveText('Saved')
      await uiExpect(inspector.locator('h3')).toHaveText(long.nodes.find(node => node.id === 'step-1')!.label)
      await showPane('Process map')
      if (!await page.locator('.step-list').count()) await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      await uiExpect(page.locator('.step-list li')).toHaveCount(long.nodes.length)
      expect(writes).toHaveLength(1)

      // The same holds for the size of the one request that saves a blueprint: a blueprint just under it is not made too large to save.
      await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: large.id, version: large.version }, nodeId: 'step-1' }, '?theme=light')}`)
      await showPane('Step inspector')
      await uiExpect(inspector.locator('h3')).toHaveText(large.nodes.find(node => node.id === 'step-1')!.label)
      await addButton.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'No review agent was added.' })).toContainText('The blueprint would be larger than the 512 KiB that can be saved in one request.')
      await uiExpect(saveState).toHaveText('Saved')
      await showPane('Process map')
      if (!await page.locator('.step-list').count()) await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
      await uiExpect(page.locator('.step-list li')).toHaveCount(large.nodes.length)
      expect(writes).toHaveLength(1)

      await context.close()
    }
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
  } finally {
    await browser.close()
    await frontendServer.close()
  }
}, 180_000)
