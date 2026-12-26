import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium, type Page } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import { createSyntheticProcessDesignFixture, evaluateProcessDesign } from '../domain/process-design'
import { initialProcessCatalog, type ManagedProcess } from '../domain/process-catalog'
import { createQualityRecoveryConfiguration, createRecoveryScenarioInstance, DecisionLab, hashDecisionValue, type CaseEvaluationView, type EvidenceAccess, type EvidenceProvenance } from '../domain/decision-lab'
import { reconciliation } from '../domain/reconciliation'
import { getSeedBlueprints } from '../domain/seeds'
import { seedScenario } from '../domain/recovery'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import { assertReadyDesignResult, DESIGN_JSON_LIMIT, parseMatchedCaseResponse, parseMatchedDesignInput } from '../components/DecisionLabView'
import { navigationSearch } from './navigation'
import { mockBlueprintRevisionHistory, openBlueprintView, workspaceNavigation } from './test-navigation'
import { expectNoAccessibilityViolations } from './test-accessibility'

function scopedDesignFixture() {
  const input = createSyntheticProcessDesignFixture()
  const process: ManagedProcess = {
    id: input.scope.processId, version: input.scope.processRevision, name: input.blueprint.name,
    blueprintId: input.blueprint.id, businessArea: 'Synthetic comparison', ownerRole: 'Declared fixture owner',
    outcome: { description: 'Synthetic design review', metric: 'Safe case dispositions', direction: 'maintain' }, workflows: [],
  }
  return { input, context: { blueprint: input.blueprint, process } }
}

it('accepts only an exact scoped design configuration without assigning proofs', async () => {
  const { input, context } = scopedDesignFixture()
  expect(await parseMatchedDesignInput(JSON.stringify(input), context)).toEqual(input)
  expect(input).toEqual(createSyntheticProcessDesignFixture())
  await expect(parseMatchedDesignInput(JSON.stringify(input), { ...context, process: undefined })).rejects.toThrow('Unbound blueprint')
  await expect(parseMatchedDesignInput(JSON.stringify(input), { ...context, process: { ...context.process, version: 2 } })).rejects.toThrow('exact selected process')
  await expect(parseMatchedDesignInput(JSON.stringify(input), { ...context, blueprint: { ...context.blueprint, summary: 'Different source snapshot at the same version.' } })).rejects.toThrow('snapshot mismatch')
})

it('rejects oversized, malformed and non-strict design JSON', async () => {
  const { input, context } = scopedDesignFixture()
  await expect(parseMatchedDesignInput(' '.repeat(DESIGN_JSON_LIMIT + 1), context)).rejects.toThrow('512 KB')
  await expect(parseMatchedDesignInput('{', context)).rejects.toThrow()
  await expect(parseMatchedDesignInput(JSON.stringify({ ...input, extraProof: true }), context)).rejects.toThrow('Unrecognized key')
})

it('rejects a ready design without a retained baseline before comparison rendering', async () => {
  const result = await evaluateProcessDesign(createSyntheticProcessDesignFixture())
  expect(() => assertReadyDesignResult(result)).not.toThrow()
  expect(() => assertReadyDesignResult({ ...result, baseline: null })).toThrow('missing its retained baseline')
})

it('rejects wrong revisions, changed content and malformed case envelopes without a fallback', async () => {
  const { context } = scopedDesignFixture()
  const response = {
    context: { workspaceId: 'local', processId: context.process.id,
      processRevision: { version: context.process.version, contentHash: await hashDecisionValue(context.process) },
      blueprintRevision: { blueprintId: context.blueprint.id, version: context.blueprint.version, contentHash: await hashDecisionValue(context.blueprint), revisionId: 'revision-fixture' },
    },
    status: 'no-configuration', code: 'NO_CONFIGURATION', message: 'No scenario configured', budget: null,
    selectedPlanId: null, recommendedPlanId: null, result: null, history: [], persistence: 'binding-only', isolated: true,
  }
  expect((await parseMatchedCaseResponse(response, context)).status).toBe('no-configuration')
  await expect(parseMatchedCaseResponse({ ...response, context: { ...response.context, processId: 'unrelated-process' } }, context)).rejects.toThrow('Stale case context')
  await expect(parseMatchedCaseResponse({ ...response, context: { ...response.context, blueprintRevision: { ...response.context.blueprintRevision, version: 2 } } }, context)).rejects.toThrow('Stale case context')
  await expect(parseMatchedCaseResponse(response, { ...context, blueprint: { ...context.blueprint, summary: 'Unsaved edits at the same revision' } })).rejects.toThrow('snapshot content')
  await expect(parseMatchedCaseResponse({ ...response, status: 'evaluated', budget: 0 }, context)).rejects.toThrow('result is missing')
  await expect(parseMatchedCaseResponse({ status: 'ready' }, context)).rejects.toThrow('Invalid Case Evaluation response')
  await expect(parseMatchedCaseResponse({ ...response, status: 'ready' }, context)).rejects.toThrow('available binding data disagree')
})

async function caseFixture(blueprint: Blueprint, record: ManagedProcess): Promise<CaseEvaluationView & { persistence: 'binding-only'; isolated: true }> {
  return {
    context: { workspaceId: 'local', processId: record.id,
      processRevision: { version: record.version, contentHash: await hashDecisionValue(record) },
      blueprintRevision: { blueprintId: blueprint.id, version: blueprint.version, contentHash: await hashDecisionValue(blueprint), revisionId: `revision-${blueprint.id}` },
    },
    status: 'no-configuration', code: 'NO_CONFIGURATION', message: 'No scenario configured', budget: null,
    selectedPlanId: null, recommendedPlanId: null, result: null, history: [], persistence: 'binding-only', isolated: true,
  }
}

it.skipIf(process.env.PBC_DECISION_LAB_UI_TEST !== '1')('checks Decision Lab with isolated APIs, late-response guards, scoped designs and separate samples on desktop and mobile', async () => {
  const results = fileURLToPath(new URL('../../test-results/decision-lab/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'run-'))
  const frontendServer = await createServer({ configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), cacheDir: join(artifacts, 'vite-cache'), plugins: [react()], server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('The isolated frontend did not open a loopback port.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const errors: string[] = []
  const forbidden: string[] = []
  const writes: { path: string; payload: unknown }[] = []
  const checks: string[] = []

  async function capture(page: Page, name: string) {
    const layout = await page.evaluate(() => {
      const root = document.querySelector('dialog[open]') ?? document.querySelector('.decision-lab')!
      const bounds = root.getBoundingClientRect()
      const overflow = Array.from(root.querySelectorAll('button, input, select, textarea, h2, h3, p, td, th')).filter(element => {
        if (!element.checkVisibility()) return false
        const item = element.getBoundingClientRect()
        return item.width > 0 && item.height > 0 && (item.left < bounds.left - 1 || item.right > bounds.right + 1)
      }).map(element => element.getAttribute('aria-label') ?? element.textContent?.slice(0, 120) ?? element.tagName)
      return { viewport: window.innerWidth, document: document.documentElement.scrollWidth, overflow }
    })
    expect(layout.document).toBeLessThanOrEqual(layout.viewport)
    expect(layout.overflow).toEqual([])
    await page.screenshot({ path: join(artifacts, name) })
  }

  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true })
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.addInitScript(() => {
        Reflect.set(window, '__holdDesignDigest', false)
        Reflect.set(window, '__heldDesignDigests', 0)
        Reflect.set(window, '__designDigestReleases', [])
        const originalDigest = crypto.subtle.digest.bind(crypto.subtle)
        Reflect.set(crypto.subtle, 'digest', (algorithm: AlgorithmIdentifier, data: BufferSource) => {
          if (!Reflect.get(window, '__holdDesignDigest')) return originalDigest(algorithm, data)
          Reflect.set(window, '__heldDesignDigests', Reflect.get(window, '__heldDesignDigests') + 1)
          return new Promise<ArrayBuffer>((resolve, reject) => {
            Reflect.get(window, '__designDigestReleases').push(() => { void originalDigest(algorithm, data).then(resolve, reject) })
          })
        })
        Reflect.set(window, '__decisionLabAborts', 0)
        Reflect.set(window, '__ignoreCaseCancellation', false)
        const originalFetch = window.fetch.bind(window)
        window.fetch = (resource, init) => {
          const url = typeof resource === 'string' ? resource : resource instanceof Request ? resource.url : resource.href
          if (url.includes('/decision-lab') && init?.signal) {
            init.signal.addEventListener('abort', () => Reflect.set(window, '__decisionLabAborts', Reflect.get(window, '__decisionLabAborts') + 1), { once: true })
            if (Reflect.get(window, '__ignoreCaseCancellation')) return originalFetch(resource, { ...init, signal: undefined })
          }
          return originalFetch(resource, init)
        }
      })
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      const design = scopedDesignFixture()
      const templates = [...getSeedBlueprints(), design.input.blueprint]
      if (viewport.width === 390) {
        const start = templates.find(b=>b.id==='invoice-exception-triage')!.nodes.find(n=>n.kind==='trigger')!
        start.startPlan = reconciliation({kind:'finance', category:'Payables',event:'Submitted',caseKey:'Invoice',
          company:'North',scope:'One legal entity',instance:'Training',filter:'Open holds'})
      }
      const catalog = [...initialProcessCatalog(templates), design.context.process]
      const originalSnapshots = JSON.stringify({ templates, catalog, design: design.input })
      const invoice = catalog.find(record => record.blueprintId === 'invoice-exception-triage')!
      const equipment = catalog.find(record => record.blueprintId === 'employee-equipment-request')!
      const quality = catalog.find(record => record.blueprintId === 'quality-hold-recovery')!
      const blueprintFor = (record: ManagedProcess) => templates.find(blueprint => blueprint.id === record.blueprintId)!
      const responses = new Map<string, unknown>()
      for (const record of catalog) responses.set(record.id, await caseFixture(blueprintFor(record), record))
      let authenticated = false
      let caseReads = 0
      let heldReads = 0
      let delayed: { processId: string; response: unknown; gate: Promise<void> } | null = null
      const releaseCallbacks: (() => void)[] = []
      const emptyQuality = await caseFixture(blueprintFor(quality), quality)
      const mockLab = new DecisionLab({ authorize: () => true, clock: () => new Date('2026-09-11T12:00:00Z') })
      const provenance: EvidenceProvenance = { kind: 'synthetic', sourceId: 'isolated-browser-fixture', sourceRevision: '1', contentHash: 'a'.repeat(64), recordedAt: '2026-09-11T12:00:00Z', ownerId: 'fixture-owner' }
      const access: EvidenceAccess = { scopeId: 'isolated-browser-fixture', sourceIds: [provenance.sourceId], requiredRoles: ['reader'] }
      const configuration = await createQualityRecoveryConfiguration({ id: 'test-quality-config', version: 1, context: emptyQuality.context, provenance, access })
      const scenario = await createRecoveryScenarioInstance({ version: 1, configuration, inputs: seedScenario, provenance, access })
      const readyQuality = { ...await mockLab.bind(emptyQuality.context, configuration, scenario), persistence: 'binding-only', isolated: true }
      const evaluatedQuality = { ...await mockLab.evaluate(emptyQuality.context), persistence: 'binding-only', isolated: true }
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== frontend) { forbidden.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
        if (request.method() === 'GET' && url.pathname === '/api/bootstrap') {
          const bootstrap: BootstrapData = { blueprints: templates, scenario: seedScenario, nativeEvidence: [], capabilities: { generatorReady: false, mode: 'not-configured', message: 'Isolated browser fixture; native generation unavailable.' } }
          await route.fulfill({ json: bootstrap }); return
        }
        if (request.method() === 'GET' && url.pathname === '/api/process-catalog') { await route.fulfill({ json: catalog }); return }
        if (request.method() === 'GET' && url.pathname === '/api/workspace/status') { await route.fulfill({ json: { mode: 'isolated-local', status: authenticated ? 'available' : 'unavailable', authenticated, writes: authenticated ? 'test-fixture-only' : 'denied-by-default', organizationAuthentication: 'unconfigured', liveAdapters: false } }); return }
        const caseMatch = /^\/api\/processes\/([^/]+)\/decision-lab$/.exec(url.pathname)
        if (request.method() === 'GET' && caseMatch) {
          caseReads += 1
          if (delayed?.processId === caseMatch[1]) {
            const held = delayed
            delayed = null; heldReads += 1
            await held.gate
            await route.fulfill({ json: held.response }).catch(() => undefined)
          } else await route.fulfill({ json: responses.get(caseMatch[1]) })
          return
        }
        if (request.method() === 'POST' && url.pathname === `/api/processes/${quality.id}/decision-lab/evaluate`) {
          const payload = request.postDataJSON()
          writes.push({ path: url.pathname, payload })
          expect(authenticated).toBe(true)
          expect(payload.context).toEqual(emptyQuality.context)
          expect(Object.keys(payload).sort()).toEqual(['budget', 'context', 'selectedPlanId'])
          await mockLab.setBudget(payload.context, payload.budget)
          await mockLab.evaluate(payload.context)
          const evaluated = await mockLab.selectAlternative(payload.context, payload.selectedPlanId)
          await route.fulfill({ json: { ...evaluated, persistence: 'binding-only', isolated: true } }); return
        }
        const history = /^\/api\/processes\/([^/]+)\/history$/.exec(url.pathname)
        if (request.method() === 'GET' && history) { await route.fulfill({ json: { processId: history[1], jobs: [], artifacts: [], entries: [], page: { limit: Number(url.searchParams.get('limit') ?? '50'), offset: Number(url.searchParams.get('offset') ?? '0'), total: 0, hasMore: false }, executionClaim: 'NOT_INFERRED' } }); return }
        if (await mockBlueprintRevisionHistory(route, templates, catalog)) return
        const revision = /^\/api\/(blueprints|processes)\/([^/]+)\/revisions\/(\d+)$/.exec(url.pathname)
        if (request.method() === 'GET' && revision) {
          const snapshot = (revision[1] === 'blueprints' ? templates : catalog).find(record => record.id === revision[2] && record.version === Number(revision[3]))
          await route.fulfill(snapshot ? { json: { id: snapshot.id, version: snapshot.version, snapshot } } : { status: 404, json: { error: 'Exact revision unavailable.' } }); return
        }
        if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
        forbidden.push(`${request.method()} ${url.pathname}`)
        await route.abort('blockedbyclient')
      })
      const locationFor = (record: ManagedProcess) => navigationSearch({ view: 'decision-lab', process: { id: record.id, version: record.version }, blueprint: { id: record.blueprintId, version: blueprintFor(record).version } }, '?theme=light')
      async function navigate(record: ManagedProcess) {
        await page.evaluate(search => { window.history.pushState({}, '', search); window.dispatchEvent(new PopStateEvent('popstate')) }, locationFor(record))
        await uiExpect(page.locator('.decision-lab > header')).toContainText(blueprintFor(record).name)
      }
      try {
        await page.goto(`${frontend}/${locationFor(invoice)}`)
        const navigation = await workspaceNavigation(page)
        await uiExpect(navigation.getByRole('link', { name: 'Processes', exact: true })).toHaveAttribute('aria-current', 'page')
        if (viewport.width === 390) {
          await page.keyboard.press('Escape')
          await uiExpect(page.getByRole('button', { name: 'Open navigation', exact: true })).toBeFocused()
        }
        await uiExpect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toContainText(`${invoice.name} (v${invoice.version})`)
        await uiExpect(page.getByRole('button', { name: 'New blueprint', exact: true })).toHaveCount(0)
        await openBlueprintView(page, 'Design')
        await openBlueprintView(page, 'Decision Lab')
        await uiExpect(page.getByLabel('Blueprint revision', { exact: true })).toHaveValue(String(blueprintFor(invoice).version))
        const lab = page.getByRole('region', { name: 'Decision Lab', exact: true }).and(page.locator('.decision-lab'))
        await uiExpect(lab.getByRole('heading', { name: 'Design assumptions not configured', exact: true })).toBeVisible()
        await uiExpect(lab).not.toContainText('Quality hold')
        await lab.getByRole('tab', { name: 'Case Evaluation', exact: true }).click()
        await uiExpect(lab.getByRole('heading', { name: 'No scenario configured', exact: true })).toBeVisible()
        await uiExpect(lab.getByLabel('Incremental cost limit (USD)', { exact: true })).toHaveCount(0)
        await uiExpect(lab.getByRole('region', { name: 'Bound case results', exact: true })).toHaveCount(0)
        await capture(page, `${viewport.width}-invoice-unconfigured.png`)
        await expectNoAccessibilityViolations(page, `${viewport.width}: Decision Lab case evaluation`)
        await lab.getByRole('tab', { name: 'Credits & ROI', exact: true }).click()
        await uiExpect(lab.locator('.credit-sim-heading')).toBeVisible()
        const calls = lab.locator('.credit-sim-kpis > div').filter({ hasText: 'Monthly ERP MCP calls' }).locator('dd .mono')
        const load = lab.locator('.credit-sim-load')
        await load.locator('summary').click()
        if (viewport.width === 390) {
          await load.getByLabel('Month to compare').fill('2028-02')
          await uiExpect(load).toContainText('696 planned checks')
          await load.getByLabel('Month to compare').fill('2027-02')
          await uiExpect(load).toContainText('672 planned checks')
        }
        for (const [index, value] of ['20','6','1','3','0.5','1.5','30'].entries())
          await load.locator('.credit-sim-inputs input').nth(index).fill(value)
        if (viewport.width === 390) await uiExpect(load).toContainText('differ from this schedule')
        await uiExpect(load.locator('dd').first()).toContainText('30')
        await uiExpect(load.locator('dd').nth(1)).toContainText('45')
        await load.getByRole('button', {name:'Clear start estimates'}).click()
        await uiExpect(load.locator('dd').first()).toContainText('Unknown')
        await load.locator('summary').click()
        const initialCalls = await calls.innerText()
        expect(initialCalls).not.toBe('0')
        const reads = lab.getByRole('combobox', { name: 'Read steps' })
        const actions = lab.getByRole('combobox', { name: 'Action steps' })
        await reads.selectOption('connector')
        await uiExpect(calls).not.toHaveText(initialCalls)
        await actions.selectOption('connector')
        await uiExpect(calls).toHaveText('0')
        await uiExpect(lab).toContainText('Your selection models')
        await uiExpect(lab.locator('.credit-sim-table')).toContainText('Direct connector')
        await reads.selectOption('mcp')
        await actions.selectOption('mcp')
        await uiExpect(calls).toHaveText(initialCalls)
        await expectNoAccessibilityViolations(page, `${viewport.width}: Decision Lab credits and ROI`)
        await lab.getByRole('tab', { name: 'Case Evaluation', exact: true }).click()
        const writesAtStart = writes.length
        checks.push(`${viewport.width}: invoice uses its exact API context; no quality fallback or invented budget`)

        responses.set(invoice.id, { ...await caseFixture(blueprintFor(invoice), invoice), status: 'access-denied', code: 'ACCESS_DENIED', message: 'Scenario access denied' })
        await lab.getByRole('button', { name: 'Refresh case configuration', exact: true }).click()
        await uiExpect(lab.getByRole('heading', { name: 'Scenario access denied', exact: true })).toBeVisible()
        await uiExpect(lab.getByLabel('Incremental cost limit (USD)', { exact: true })).toHaveCount(0)
        const stale = await caseFixture(blueprintFor(invoice), invoice)
        stale.context.blueprintRevision.version += 1
        responses.set(invoice.id, stale)
        await lab.getByRole('button', { name: 'Refresh case configuration', exact: true }).click()
        await uiExpect(lab.getByRole('alert')).toContainText('Stale case context')
        responses.set(invoice.id, { status: 'ready' })
        await lab.getByRole('button', { name: 'Refresh case configuration', exact: true }).click()
        await uiExpect(lab.getByRole('alert')).toContainText('Invalid Case Evaluation response')
        checks.push(`${viewport.width}: denied, cross-revision and malformed responses expose no results`)

        await page.evaluate(() => Reflect.set(window, '__ignoreCaseCancellation', true))
        const late = { ...await caseFixture(blueprintFor(invoice), invoice), status: 'ready', message: 'OLD RESPONSE MUST NOT DISPLAY', budget: 1234 }
        let releaseLate = () => undefined as void
        const gate = new Promise<void>(resolve => { releaseLate = resolve })
        releaseCallbacks.push(releaseLate)
        delayed = { processId: invoice.id, response: late, gate }
        await lab.getByRole('button', { name: 'Refresh case configuration', exact: true }).click()
        await uiExpect.poll(() => heldReads).toBe(1)
        await navigate(equipment)
        await lab.getByRole('tab', { name: 'Case Evaluation', exact: true }).click()
        await uiExpect(lab.getByRole('heading', { name: 'No scenario configured', exact: true })).toBeVisible()
        releaseLate()
        await uiExpect.poll(() => page.evaluate(() => Reflect.get(window, '__decisionLabAborts'))).toBeGreaterThan(0)
        await uiExpect(lab).not.toContainText('OLD RESPONSE MUST NOT DISPLAY')
        await uiExpect(lab.getByLabel('Incremental cost limit (USD)', { exact: true })).toHaveCount(0)
        checks.push(`${viewport.width}: abort signal observed; late response ignored even when transport ignores cancellation`)

        responses.set(quality.id, readyQuality)
        await navigate(quality)
        await lab.getByRole('tab', { name: 'Case Evaluation', exact: true }).click()
        await uiExpect(lab.getByLabel('Incremental cost limit (USD)', { exact: true })).toHaveValue(String(seedScenario.budget))
        await uiExpect(lab.getByRole('button', { name: 'Evaluate case', exact: true })).toBeDisabled()
        await uiExpect(lab).toContainText('workspace authorizer is unavailable')
        expect(writes).toHaveLength(writesAtStart)
        responses.set(quality.id, evaluatedQuality)
        await lab.getByRole('button', { name: 'Refresh case configuration', exact: true }).click()
        await uiExpect(lab.getByRole('region', { name: 'Bound case results', exact: true })).toBeVisible()
        const transferId = seedScenario.candidates.find(candidate => candidate.mode === 'transfer' && candidate.cleared)!.id
        const transfer = evaluatedQuality.result!.evaluations.find(plan => plan.planId === transferId)!
        await lab.locator('.dl-candidate').filter({ hasText: transfer.label }).click()
        await uiExpect(lab.locator('.dl-candidate[aria-pressed="true"]')).toContainText(transfer.label)
        expect(writes).toHaveLength(writesAtStart)
        await capture(page, `${viewport.width}-bound-case-selection.png`)
        if (viewport.width === 1440) {
          authenticated = true
          await lab.getByRole('button', { name: 'Refresh case configuration', exact: true }).click()
          await uiExpect(lab.getByRole('button', { name: 'Evaluate case', exact: true })).toBeEnabled()
          await lab.locator('.dl-candidate').filter({ hasText: transfer.label }).click()
          await lab.getByLabel('Incremental cost limit (USD)', { exact: true }).fill('7000')
          await uiExpect(lab.getByRole('region', { name: 'Bound case results', exact: true })).toHaveCount(0)
          await lab.getByRole('button', { name: 'Evaluate case', exact: true }).click()
          await uiExpect(lab.getByRole('region', { name: 'Bound case results', exact: true })).toBeVisible()
          expect(writes).toHaveLength(writesAtStart + 1)
          expect(writes.at(-1)!.payload).toEqual({ context: emptyQuality.context, budget: 7000, selectedPlanId: transferId })
          await uiExpect(lab.locator('.dl-candidate[aria-pressed="true"]')).toContainText(transfer.label)
          authenticated = false
        }
        checks.push(`${viewport.width}: selection sends no POST; unavailable authorization explains disabled evaluation; only explicit authorized test evaluation submits`)

        await navigate(design.context.process)
        await lab.getByLabel('Upload design configuration', { exact: true }).setInputFiles({ name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('{}') })
        await uiExpect(lab.getByRole('alert')).toContainText('Only .json')
        await lab.getByLabel('Upload design configuration', { exact: true }).setInputFiles({ name: 'too-large.json', mimeType: 'application/json', buffer: Buffer.alloc(DESIGN_JSON_LIMIT + 1, ' ') })
        await uiExpect(lab.getByRole('alert')).toContainText('512 KB')
        const mismatch = structuredClone(design.input)
        mismatch.blueprint.summary = 'Different snapshot at the same ID and version.'
        await lab.getByLabel('Process design JSON', { exact: true }).fill(JSON.stringify(mismatch))
        await lab.getByRole('button', { name: 'Analyze locally', exact: true }).click()
        await uiExpect(lab.getByRole('alert')).toContainText('snapshot mismatch')
        await lab.getByLabel('Upload design configuration', { exact: true }).setInputFiles({ name: 'assumptions.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(design.input)) })
        await uiExpect(lab.getByLabel('Process design JSON', { exact: true })).toHaveValue(JSON.stringify(design.input))
        const beforeDesign = writes.length
        await page.evaluate(() => Reflect.set(window, '__holdDesignDigest', true))
        await lab.getByRole('button', { name: 'Analyze locally', exact: true }).click()
        await uiExpect.poll(() => page.evaluate(() => Reflect.get(window, '__heldDesignDigests'))).toBeGreaterThan(0)
        const heldDigests = await page.evaluate(() => Reflect.get(window, '__heldDesignDigests'))
        await lab.getByLabel('Process design JSON', { exact: true }).fill(`${JSON.stringify(design.input)} `)
        await uiExpect(lab.getByRole('button', { name: 'Analyze locally', exact: true })).toBeDisabled()
        await uiExpect(lab.getByLabel('Upload design configuration', { exact: true })).toBeDisabled()
        await uiExpect(lab.locator('#design-analysis-state')).toContainText('Validating and analyzing')
        await lab.locator('form').evaluate(element => {
          if (!(element instanceof HTMLFormElement)) throw new Error('Expected the design configuration form.')
          element.requestSubmit()
        })
        expect(await page.evaluate(() => Reflect.get(window, '__heldDesignDigests'))).toBe(heldDigests)
        await page.evaluate(() => {
          Reflect.set(window, '__holdDesignDigest', false)
          Reflect.get(window, '__designDigestReleases').forEach((release: () => void) => release())
        })
        await uiExpect(lab.getByRole('button', { name: 'Analyze locally', exact: true })).toBeEnabled()
        await uiExpect(lab.getByRole('heading', { name: 'Candidate comparison', exact: true })).toHaveCount(0)
        checks.push(`${viewport.width}: editing during local analysis invalidates stale results but keeps the operation busy until settled; a second form submit does not start analysis`)
        await lab.getByRole('button', { name: 'Analyze locally', exact: true }).click()
        await uiExpect(lab.getByRole('heading', { name: 'Candidate comparison', exact: true })).toBeVisible()
        await lab.locator('.dl-candidate').filter({ hasText: 'Same-structure agent' }).first().click()
        await uiExpect(lab.getByRole('heading', { name: 'Before and after', exact: true })).toBeVisible()
        await uiExpect(lab.getByRole('region', { name: 'Selected design changes', exact: true })).toContainText('Selected')
        await capture(page, `${viewport.width}-supplied-design.png`)
        await expectNoAccessibilityViolations(page, `${viewport.width}: Decision Lab process design`)
        await lab.getByRole('region', { name: 'Selected design changes', exact: true }).getByRole('heading', { name: 'Before and after', exact: true }).scrollIntoViewIfNeeded()
        await capture(page, `${viewport.width}-design-diff.png`)
        const downloadPromise = page.waitForEvent('download')
        await lab.getByRole('button', { name: 'Export proposed analysis', exact: true }).click()
        const download = await downloadPromise
        const bundle = JSON.parse(await readFile((await download.path())!, 'utf8'))
        expect(bundle.authority).toBe('analysis-only')
        expect(bundle.nativeGenerationAllowed).toBe(false)
        expect(bundle.businessApproval).toBe('NOT_GRANTED')
        expect(bundle.selection.purpose).toBe('inspection-only')
        expect(bundle.input.blueprint).toEqual(design.input.blueprint)
        expect(bundle.proposedBlueprint.id).toBe(design.input.blueprint.id)
        expect(writes).toHaveLength(beforeDesign)
        checks.push(`${viewport.width}: file size/type, exact snapshot rejection, local design comparison/diff and real proposal download; no writes or generation`)

        await navigate(invoice)
        const sampleButton = lab.getByRole('button', { name: 'Open synthetic comparison', exact: true })
        await sampleButton.click()
        const modal = page.getByRole('dialog', { name: 'Synthetic comparison, not this process', exact: true })
        await uiExpect(modal).toBeVisible()
        expect(await modal.evaluate(element => element.matches(':modal'))).toBe(true)
        await uiExpect(modal).toContainText('No process binding')
        await uiExpect(modal).not.toContainText(invoice.name)
        await modal.locator('.dl-candidate').filter({ hasText: 'Hybrid with residual review' }).click()
        await uiExpect(modal.getByTestId('economic-net-benefit')).toHaveText('-$650')
        await uiExpect(modal.getByTestId('economic-roi')).toHaveText('-65%')
        await uiExpect(modal.getByTestId('economic-capacity')).toHaveText('400 min')
        await uiExpect(modal.getByTestId('economic-cash-savings')).toHaveText('$0')
        await capture(page, `${viewport.width}-synthetic-economics.png`)
        await modal.getByTestId('economic-net-benefit').scrollIntoViewIfNeeded()
        await capture(page, `${viewport.width}-synthetic-delta.png`)
        await modal.getByLabel('Cases / month', { exact: true }).fill('200')
        await uiExpect(modal.getByTestId('economic-net-benefit')).toHaveCount(0)
        await modal.getByRole('button', { name: 'Recalculate comparison', exact: true }).click()
        await modal.locator('.dl-candidate').filter({ hasText: 'Hybrid with residual review' }).click()
        await uiExpect(modal.getByTestId('economic-net-benefit')).toHaveText('-$300')
        await uiExpect(modal.getByTestId('economic-capacity')).toHaveText('800 min')
        await modal.getByText('Models / separate fixed synthetic benchmark', { exact: true }).click()
        await modal.getByRole('button', { name: 'Compare synthetic models', exact: true }).click()
        await uiExpect(modal.getByRole('row').filter({ hasText: 'plan / cheap' })).toContainText('$2.51')
        await uiExpect(modal.getByRole('row').filter({ hasText: 'plan / capable' })).toContainText('$0.15')
        for (let move = 0; move < 6; move += 1) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[open]'))).toBe(true) }
        await page.keyboard.press('Escape')
        await uiExpect(modal).toHaveCount(0)
        await uiExpect(sampleButton).toBeFocused()
        await uiExpect(lab.getByRole('heading', { name: 'Design assumptions not configured', exact: true })).toBeVisible()
        checks.push(`${viewport.width}: explicit isolated sample, correct net/capacity/cash math, changed-assumption invalidation, fixed model evidence, modal keyboard containment and return`)

        const beforeUnbound = caseReads
        const unboundSearch = navigationSearch({ view: 'decision-lab', blueprint: { id: invoice.blueprintId, version: blueprintFor(invoice).version } }, '?theme=light')
        await page.evaluate(search => { window.history.pushState({}, '', search); window.dispatchEvent(new PopStateEvent('popstate')) }, unboundSearch)
        await uiExpect(lab.locator('.dl-context')).toContainText('Unbound blueprint')
        await lab.getByRole('tab', { name: 'Case Evaluation', exact: true }).click()
        await uiExpect(lab.getByRole('heading', { name: 'Unbound blueprint', exact: true })).toBeVisible()
        expect(caseReads).toBe(beforeUnbound)
        expect(JSON.stringify({ templates, catalog, design: design.input })).toBe(originalSnapshots)
        checks.push(`${viewport.width}: unbound blueprint makes no case request; all source and process fixtures unchanged`)
      } finally {
        releaseCallbacks.forEach(release => release())
        await context.close()
      }
    }
    expect(errors).toEqual([])
    expect(forbidden).toEqual([])
    expect(writes).toHaveLength(1)
    expect(writes[0].path.endsWith('/decision-lab/evaluate')).toBe(true)
  } finally {
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ checks, errors, forbidden, writes, frontend: 'isolated temporary Vite; all APIs mocked' }, null, 2))
    await browser.close()
    await frontendServer.close()
  }
}, 180_000)