import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import JSZip from 'jszip'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import { canonicalArtifactJson } from '../domain/capabilities'
import { validateAgentSkill } from '../domain/business-skill'
import { getSeedBlueprints } from '../domain/seeds'
import { recommendAgentModel } from '../domain/agent-models'
import type { AgentModelSelection, Blueprint, ProcessNode } from '../domain/contracts'
import { navigationSearch } from './navigation'
import { mockBlueprintRevisionHistory } from './test-navigation'
import { bootstrapFixture } from './browser-test-harness'

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('keeps agent model selection, recommendation, and read-only state exact for the selected step', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'agent-model-ui-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'),
    plugins: [react(), {
      name: 'agent-model-ui-fixture',
      resolveId: id => id === '\0agent-model-ui-fixture' ? id : undefined,
      load: id => id === '\0agent-model-ui-fixture' ? `
        import { createElement } from 'react';
        import { createRoot } from 'react-dom/client';
        import App from '/src/App.tsx';
        import '/src/index.css';
        createRoot(document.getElementById('root')).render(createElement(App));
      ` : undefined,
      transformIndexHtml: html => html.replace('/src/main.tsx', '/@id/__x00__agent-model-ui-fixture'),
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
  const blueprintWrites: Blueprint[] = []
  const checks: string[] = []
  const graphs: Record<string, number | boolean>[] = []
  const unknownModelId = 'retired-model-9'
  const agentNodeId = 'explain-plan'
  const otherAgentNodeId = 'draft-brief'
  const unknownModelNodeId = 'trace-impact'
  const nonAgentNodeId = 'read-incident'
  const nodeOf = (blueprint: Blueprint, id: string): ProcessNode => blueprint.nodes.find(node => node.id === id)!
  const recommendationFor = (blueprint: Blueprint, id: string, selection?: AgentModelSelection, description?: string) => {
    const node = nodeOf(blueprint, id)
    const target = description === undefined ? node : { ...node, description }
    return recommendAgentModel(blueprint, target, selection ?? node.agentModel ?? { mode: 'recommended', complexity: 'auto' })
  }
  const authoringShape = (blueprint: Blueprint) => canonicalArtifactJson({
    sources: blueprint.sources, edges: blueprint.edges,
    steps: blueprint.nodes.map(node => ({ id: node.id, kind: node.kind, evidenceIds: node.evidenceIds, instructions: node.instructions ?? null })),
  })
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const mobile = viewport.width === 390
      const seeds = getSeedBlueprints()
      const retained = structuredClone(seeds[0])
      const neutralAgentStep = {
        description: 'Inline agent 3 explains the deterministic result without recomputing it.',
        instructions: 'Explain the deterministic result for the finance reviewer using only supplied values. Do not restate numbers that were not provided.',
      }
      const current: Blueprint = {
        ...structuredClone(seeds[0]), version: retained.version + 1, reviewStatus: 'reviewed',
        nodes: structuredClone(seeds[0]).nodes.map(node => node.id === unknownModelNodeId
          ? { ...node, agentModel: { mode: 'selected' as const, complexity: 'auto' as const, modelId: unknownModelId } }
          : node.id === agentNodeId ? { ...node, ...neutralAgentStep } : node),
      }
      const blueprints = [current, ...seeds.slice(1).map(blueprint => structuredClone(blueprint))]
      const snapshots = [retained, current]
      const shapeBefore = authoringShape(current)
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
            blueprintWrites.push(structuredClone(payload))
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
      const modelFields = page.locator('.agent-model-fields')
      const modelSelect = page.getByRole('combobox', { name: 'Model', exact: true })
      const complexitySelect = page.getByRole('combobox', { name: 'Task complexity', exact: true })
      const recommendationPanel = page.locator('.agent-model-recommendation')
      const modelWarnings = page.locator('.agent-model-warning')
      const applyEdits = page.getByRole('button', { name: 'Apply edits', exact: true })
      const description = inspector.locator('textarea')
      const saveState = page.locator('.save-state')
      const showPane = async (pane: 'Process map' | 'Step inspector') => {
        if (!mobile) return
        await page.getByRole('button', { name: pane, exact: true }).click()
      }
      const openNode = async (blueprint: { id: string; version: number }, nodeId: string) => {
        await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint, nodeId }, '?theme=light')}`)
        await uiExpect(page.locator('.model-heading h2')).toHaveText(current.name)
        await showPane('Step inspector')
        await uiExpect(inspector).toBeVisible()
      }
      const showStepList = async () => {
        await showPane('Process map')
        if (!await page.locator('.step-list').count()) await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
        await uiExpect(page.locator('.step-list')).toBeVisible()
      }
      const selectStep = async (nodeId: string) => {
        await showStepList()
        await page.locator('.step-list li').nth(current.nodes.findIndex(node => node.id === nodeId)).getByRole('button').click()
        await showPane('Step inspector')
        await uiExpect(inspector.locator('h3')).toHaveText(nodeOf(current, nodeId).label)
      }
      const noOverflow = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await modelFields.evaluate(root => [root, ...root.querySelectorAll<HTMLElement>('*')]
          .filter(element => element.scrollWidth - element.clientWidth > 1 && !(element instanceof HTMLSelectElement))
          .map(element => `${element.tagName}.${element.className}:${element.scrollWidth - element.clientWidth}`))).toEqual([])
        for (const control of [modelSelect, complexitySelect]) {
          expect(await control.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
        }
      }

      await openNode(current, nonAgentNodeId)
      await uiExpect(inspector.locator('h3')).toHaveText(nodeOf(current, nonAgentNodeId).label)
      await uiExpect(modelFields).toHaveCount(0)
      await uiExpect(modelSelect).toHaveCount(0)
      await uiExpect(complexitySelect).toHaveCount(0)
      checks.push(`${viewport.width}: a non-agent step exposes no model or task complexity control`)

      await openNode(current, agentNodeId)
      const automatic = recommendationFor(current, agentNodeId)
      await uiExpect(modelFields.locator('legend')).toHaveText('Agent model')
      await uiExpect(modelSelect).toHaveValue('recommended')
      await uiExpect(complexitySelect).toHaveValue('auto')
      await uiExpect(complexitySelect.locator('option[value="auto"]')).toHaveText(`Automatic (${automatic.assessedComplexity})`)
      await uiExpect(recommendationPanel).toContainText(automatic.recommendedModel.label)
      await uiExpect(recommendationPanel).toContainText(`${automatic.complexity} complexity`)
      await uiExpect(applyEdits).toBeDisabled()
      await uiExpect(modelWarnings).toHaveCount(automatic.warnings.length)
      await inspector.screenshot({ path: join(artifacts, `agent-model-automatic-${viewport.width}.png`) })
      await noOverflow()
      checks.push(`${viewport.width}: an agent step without a stored model starts on the automatic recommendation without a pending edit`)

      const chosenModelId = 'claude-sonnet-4.6'
      await modelSelect.selectOption(chosenModelId)
      const selectedAuto = recommendationFor(current, agentNodeId, { mode: 'selected', complexity: 'auto', modelId: chosenModelId })
      await uiExpect(recommendationPanel).toContainText(selectedAuto.recommendedModel.label)
      await uiExpect(modelSelect).toHaveValue(chosenModelId)
      const describedNode = nodeOf(current, agentNodeId)
      const widenedDescription = `${describedNode.description} Reconcile conflicting exceptions across connectors and return JSON.`
      await description.fill(widenedDescription)
      const widened = recommendationFor(current, agentNodeId, { mode: 'selected', complexity: 'auto', modelId: chosenModelId }, widenedDescription)
      expect(widened.recommendedModel.id).not.toBe(selectedAuto.recommendedModel.id)
      await uiExpect(recommendationPanel).toContainText(widened.recommendedModel.label)
      await uiExpect(complexitySelect.locator('option[value="auto"]')).toHaveText(`Automatic (${widened.assessedComplexity})`)
      await uiExpect(modelSelect).toHaveValue(chosenModelId)
      checks.push(`${viewport.width}: a description change moves the recommendation without replacing the explicitly selected model`)

      await complexitySelect.selectOption('high')
      await uiExpect(recommendationPanel).toContainText('Claude Opus 5')
      await uiExpect(recommendationPanel).toContainText('high complexity')
      await uiExpect(modelSelect).toHaveValue(chosenModelId)
      await uiExpect(saveState).toHaveText('Saved')
      await uiExpect(page.locator('.model-metadata')).toContainText('Blueprint reviewed')
      await inspector.screenshot({ path: join(artifacts, `agent-model-selected-${viewport.width}.png`) })
      await noOverflow()
      checks.push(`${viewport.width}: a high-complexity override recommends Claude Opus 5 while the selected model and saved state are unchanged`)

      await selectStep(otherAgentNodeId)
      await uiExpect(modelSelect).toHaveValue('recommended')
      await uiExpect(complexitySelect).toHaveValue('auto')
      await selectStep(agentNodeId)
      await uiExpect(modelSelect).toHaveValue(chosenModelId)
      await uiExpect(complexitySelect).toHaveValue('high')
      await page.getByRole('button', { name: 'Reset unapplied edits', exact: true }).click()
      await uiExpect(modelSelect).toHaveValue('recommended')
      await uiExpect(complexitySelect).toHaveValue('auto')
      await uiExpect(description).toHaveValue(describedNode.description)
      await uiExpect(applyEdits).toBeDisabled()
      checks.push(`${viewport.width}: unapplied model drafts stay per step and Reset restores the stored step exactly`)

      await modelSelect.selectOption(chosenModelId)
      await complexitySelect.selectOption('high')
      await applyEdits.click()
      await uiExpect(page.locator('.notice')).toContainText('This draft has unsaved edits. Previous blueprint review no longer applies.')
      await uiExpect(saveState).toHaveText('Unsaved edits')
      await uiExpect(page.locator('.model-metadata')).toContainText('Draft')
      await uiExpect(applyEdits).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'Mark reviewed', exact: true })).toBeDisabled()
      await showStepList()
      await uiExpect(page.locator('.step-list li').nth(current.nodes.findIndex(node => node.id === agentNodeId))).toContainText('Selected: Claude Sonnet 4.6')
      await showPane('Step inspector')
      checks.push(`${viewport.width}: applying a model edit clears the retained review, marks the draft dirty, and shows the selection in the step list`)

      const writesBeforeSave = blueprintWrites.length
      const savedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/blueprints' && response.request().method() === 'POST')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await savedResponse
      await uiExpect(page.locator('.notice')).toContainText(`Version ${current.version + 1} saved to the server.`)
      await uiExpect(page.locator('.model-metadata')).toContainText(`v${current.version + 1}`)
      await uiExpect(saveState).toHaveText('Saved')
      expect(blueprintWrites).toHaveLength(writesBeforeSave + 1)
      const written = blueprintWrites[writesBeforeSave]
      expect(authoringShape(written)).toBe(shapeBefore)
      expect(nodeOf(written, agentNodeId).agentModel).toEqual({ mode: 'selected', complexity: 'high', modelId: chosenModelId })
      expect(nodeOf(written, unknownModelNodeId).agentModel).toEqual({ mode: 'selected', complexity: 'auto', modelId: unknownModelId })
      expect(nodeOf(written, otherAgentNodeId).agentModel).toBeUndefined()
      checks.push(`${viewport.width}: saving increments the version and writes only the model change, preserving sources, edges, instructions, and other stored models`)

      const savedLocation = page.url()
      expect(new URL(savedLocation).searchParams.get('blueprintVersion')).toBe(String(current.version + 1))
      await page.goto(savedLocation)
      await showPane('Step inspector')
      await uiExpect(inspector.locator('h3')).toHaveText(describedNode.label)
      await uiExpect(modelSelect).toHaveValue(chosenModelId)
      await uiExpect(complexitySelect).toHaveValue('high')
      checks.push(`${viewport.width}: a reload of the exact saved revision retains the stored model and complexity`)

      await page.getByLabel('Blueprint revision', { exact: true }).selectOption(String(current.version))
      await uiExpect(page.locator('.model-heading')).toContainText('Retained revision / read only')
      expect(new URL(page.url()).searchParams.has('nodeId')).toBe(false)
      await selectStep(agentNodeId)
      await uiExpect(modelSelect).toBeDisabled()
      await uiExpect(complexitySelect).toBeDisabled()
      await uiExpect(applyEdits).toBeDisabled()
      await inspector.screenshot({ path: join(artifacts, `agent-model-retained-${viewport.width}.png`) })
      await noOverflow()
      checks.push(`${viewport.width}: a retained revision disables the model and task complexity controls`)

      await openNode({ id: current.id, version: current.version + 1 }, unknownModelNodeId)
      await uiExpect(modelSelect).toHaveValue(unknownModelId)
      await uiExpect(modelSelect.locator(`option[value="${unknownModelId}"]`)).toHaveText(`${unknownModelId} (not in catalog)`)
      await uiExpect(modelWarnings.filter({ hasText: 'The saved model is not in this catalog. Native authoring is blocked; no substitute is selected.' })).toHaveCount(1)
      await showStepList()
      await uiExpect(page.locator('.step-list li').nth(current.nodes.findIndex(node => node.id === unknownModelNodeId))).toContainText(`Selected: ${unknownModelId}`)
      await showPane('Step inspector')
      await noOverflow()
      await inspector.screenshot({ path: join(artifacts, `agent-model-unknown-${viewport.width}.png`) })
      checks.push(`${viewport.width}: an unknown stored model is retained and reported as blocked without a silent catalog fallback`)

      await modelSelect.selectOption('mistral-medium-3.5')
      await uiExpect(modelSelect.locator('option[value="mistral-medium-3.5"]')).toHaveText('Mistral Medium 3.5 (Experimental)')
      await uiExpect(modelSelect.locator('option[value="gpt-5.5-chat"]')).toHaveText('GPT-5.5 Chat (Retired 2026-10-31)')
      // Playwright retargets state checks inside a label to its control, so assert the attribute itself.
      await uiExpect(modelSelect.locator('option[value="gpt-5.5-chat"]')).toHaveAttribute('disabled', '')
      await uiExpect(modelWarnings.filter({ hasText: 'Experimental model selected. Confirm target policy and non-production suitability before authoring.' })).toHaveCount(1)
      await uiExpect(modelWarnings.filter({ hasText: 'not in this catalog' })).toHaveCount(0)
      await modelSelect.selectOption('recommended')
      await uiExpect(modelSelect.locator('option[value="recommended"]')).toHaveText('Use recommendation')
      await uiExpect(modelWarnings.filter({ hasText: 'Experimental model selected' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Reset unapplied edits', exact: true }).click()
      await uiExpect(modelSelect).toHaveValue(unknownModelId)
      checks.push(`${viewport.width}: experimental selections warn, Use recommendation is selectable, and Reset restores the unknown stored model`)

      await showPane('Process map')
      await page.getByRole('button', { name: 'Diagram view', exact: true }).click()
      await uiExpect(page.locator('.blueprint-canvas')).toHaveAttribute('data-viewport-ready', 'true')
      const graphNode = page.locator(`.react-flow__node[data-id="${unknownModelNodeId}"]`)
      await uiExpect(graphNode).toContainText(`Selected: ${unknownModelId}`)
      const graphMetrics = await graphNode.evaluate(element => {
        const summary = element.querySelector('.node-model') as HTMLElement
        const footer = element.querySelector('.node-footer') as HTMLElement
        const box = element.getBoundingClientRect()
        const inner = summary.getBoundingClientRect()
        return {
          offsetHeight: (element as HTMLElement).offsetHeight,
          summaryTruncation: summary.scrollWidth - summary.clientWidth,
          summaryBelow: Math.round(inner.bottom - box.bottom),
          summaryBeyond: Math.round(inner.right - box.right),
          footerBelow: Math.round(footer.getBoundingClientRect().bottom - box.bottom),
        }
      })
      graphs.push({ viewport: viewport.width, ...graphMetrics })
      expect(graphMetrics.offsetHeight).toBe(148)
      expect(graphMetrics.summaryTruncation).toBeLessThanOrEqual(1)
      expect(graphMetrics.summaryBeyond).toBeLessThanOrEqual(1)
      expect(graphMetrics.summaryBelow).toBeLessThanOrEqual(1)
      expect(graphMetrics.footerBelow).toBeLessThanOrEqual(1)
      await page.locator('.blueprint-canvas').screenshot({ path: join(artifacts, `agent-model-graph-${viewport.width}.png`) })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      checks.push(`${viewport.width}: the diagram keeps the 148px step height and shows the model summary without clipping`)

      expect(authoringShape(blueprints.find(blueprint => blueprint.id === current.id)!)).toBe(shapeBefore)
      await context.close()
    }
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
  } finally {
    await browser.close()
    await frontendServer.close()
    await writeFile(join(artifacts, 'results.json'), JSON.stringify({ artifacts, checks, graphs, blueprintWrites: blueprintWrites.length, pageErrors, forbiddenRequests }, null, 2))
  }
  console.log(JSON.stringify({ artifacts, checks, graphs, blueprintWrites: blueprintWrites.length, pageErrors, forbiddenRequests }, null, 2))
}, 180_000)

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('downloads a self-contained HTML report and a process kit for the open blueprint without sending anything to the API', async () => {
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'blueprint-report-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'),
    plugins: [react(), {
      name: 'blueprint-report-fixture',
      resolveId: id => id === '\0blueprint-report-fixture' ? id : undefined,
      load: id => id === '\0blueprint-report-fixture' ? `
        import { createElement } from 'react';
        import { createRoot } from 'react-dom/client';
        import App from '/src/App.tsx';
        import '/src/index.css';
        createRoot(document.getElementById('root')).render(createElement(App));
      ` : undefined,
      transformIndexHtml: html => html.replace('/src/main.tsx', '/@id/__x00__blueprint-report-fixture'),
    }],
    server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error',
  })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated Vite server did not expose a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const blueprints = getSeedBlueprints()
  const target = blueprints[1]
  const forbiddenRequests: string[] = []
  const writes: string[] = []
  const pageErrors: string[] = []
  const escape = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true })
    await context.routeWebSocket('**/*', socket => socket.close())
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === frontend) {
        if (request.method() !== 'GET' && request.method() !== 'HEAD') writes.push(`${request.method()} ${url.pathname}`)
        if (request.method() === 'GET' && url.pathname === '/api/bootstrap') { await route.fulfill({ json: bootstrapFixture(blueprints) }); return }
        if (request.method() === 'GET' && url.pathname === '/api/process-catalog') { await route.fulfill({ json: [] }); return }
        if (await mockBlueprintRevisionHistory(route, blueprints)) return
        if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
      }
      forbiddenRequests.push(`${request.method()} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
    })
    const page = await context.newPage()
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.goto(`${frontend}/${navigationSearch({ view: 'blueprint', blueprint: { id: target.id, version: target.version } }, '?theme=light')}`)
    await uiExpect(page.locator('.model-heading h2')).toHaveText(target.name)
    const button = page.getByRole('button', { name: 'Download HTML report (print to PDF)', exact: true })
    await uiExpect(button).toBeEnabled()
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
    expect(download.suggestedFilename()).toMatch(/-v1-report\.html$/)
    const html = await readFile(await download.path() ?? '', 'utf8')
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain(`<h1>${escape(target.name)}</h1>`)
    for (const node of target.nodes) expect(html, node.id).toContain(escape(node.label))
    expect(html).toContain('This blueprint has not been reviewed.')
    expect(html).not.toMatch(/<script|<link|<img/i)
    await uiExpect(page.getByRole('status').filter({ hasText: 'HTML report downloaded' })).toBeVisible()
    await page.screenshot({ path: join(artifacts, 'report-download.png') })
    const kitButton = page.getByRole('button', { name: 'Download process kit (.zip)', exact: true })
    await uiExpect(kitButton).toBeEnabled()
    const [kitDownload] = await Promise.all([page.waitForEvent('download'), kitButton.click()])
    expect(kitDownload.suggestedFilename()).toMatch(/-v1-process-kit\.zip$/)
    const archive = await JSZip.loadAsync(await readFile(await kitDownload.path() ?? ''))
    const entries = Object.keys(archive.files)
    const folder = entries[0].split('/')[0]
    expect(folder).toMatch(/-kit$/)
    expect(entries.every(entry => entry.startsWith(`${folder}/`))).toBe(true)
    const inKit = entries.map(entry => entry.slice(folder.length + 1)).sort()
    expect(inKit.filter(path => !path.startsWith('skills/'))).toEqual(['README.md', 'evidence.json', 'kit.yaml', 'manifest.json', 'prompts/review-before-approval.md', 'prompts/run-the-process.md', 'references/business-value.md', 'references/cost-estimate.md'])
    const skillPath = inKit.find(path => /^skills\/[a-z0-9-]+\/SKILL\.md$/.test(path))
    expect(skillPath).toBeDefined()
    const skillText = await archive.file(`${folder}/${skillPath}`)!.async('string')
    expect(validateAgentSkill(skillText).valid).toBe(true)
    expect(await archive.file(`${folder}/README.md`)!.async('string')).toContain('**Status: draft.**')
    expect(await archive.file(`${folder}/kit.yaml`)!.async('string')).toContain('status: draft')
    expect(await archive.file(`${folder}/references/cost-estimate.md`)!.async('string')).toContain('**Modeled, not measured.**')
    const manifest = JSON.parse(await archive.file(`${folder}/manifest.json`)!.async('string')) as { files: { path: string; bytes: number; sha256: string }[] }
    expect(manifest.files.map(entry => entry.path).sort()).toEqual(inKit.filter(path => path !== 'manifest.json'))
    for (const entry of manifest.files) {
      const stored = await archive.file(`${folder}/${entry.path}`)!.async('uint8array')
      expect(stored.length, entry.path).toBe(entry.bytes)
      expect(createHash('sha256').update(stored).digest('hex'), entry.path).toBe(entry.sha256)
    }
    await uiExpect(page.getByRole('status').filter({ hasText: 'Process kit (.zip) downloaded' })).toBeVisible()
    // The skill alone is a file that Copilot Cowork takes, and it is the skill that the kit holds.
    const skillButton = page.getByRole('button', { name: 'Download business skill (.skill)', exact: true })
    await uiExpect(skillButton).toBeEnabled()
    const [skillDownload] = await Promise.all([page.waitForEvent('download'), skillButton.click()])
    const skillName = skillPath!.split('/')[1]
    expect(skillDownload.suggestedFilename()).toBe(`${skillName}.skill`)
    const skillArchive = await JSZip.loadAsync(await readFile(await skillDownload.path() ?? ''))
    expect(Object.keys(skillArchive.files)).toEqual([`${skillName}/SKILL.md`])
    expect(await skillArchive.file(`${skillName}/SKILL.md`)!.async('string')).toBe(skillText)
    await uiExpect(page.getByRole('status').filter({ hasText: 'Business skill (.skill) downloaded' })).toBeVisible()
    // A kit records the revision it was built from, so it cannot be built from edits that are not saved.
    await page.getByLabel('Step label', { exact: true }).fill('A step that is not saved yet')
    await page.getByRole('button', { name: 'Apply edits', exact: true }).click()
    await uiExpect(page.locator('.save-state')).toHaveText('Unsaved edits')
    await uiExpect(kitButton).toBeDisabled()
    await uiExpect(kitButton).toHaveAttribute('title', 'Save this version before building a process kit')
    await uiExpect(skillButton).toBeDisabled()
    await uiExpect(skillButton).toHaveAttribute('title', 'Save this version before building a business skill')
    expect(writes).toEqual([])
    expect(pageErrors).toEqual([])
    expect(forbiddenRequests).toEqual([])
    await context.close()
  } finally {
    await browser.close()
    await frontendServer.close()
  }
}, 60_000)

