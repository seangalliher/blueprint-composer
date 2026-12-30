import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import { initialProcessCatalog, type ManagedProcess } from '../domain/process-catalog'
import { parseRequirementDocument } from '../domain/blueprint'
import type { Blueprint } from '../domain/contracts'
import { studioCoverage } from '../domain/studio-coverage'
import { buildStudioDraftPlan } from '../domain/studio-draft'
import { getSeedBlueprints } from '../domain/seeds'
import type { StudioConnectionStatus } from './studio-mcp-client'
import { expectNoAccessibilityViolations } from './test-accessibility'

const ENV_ID = '11111111-1111-4111-8111-111111111111'
const FLOW_ID = '22222222-2222-4222-8222-222222222222'
const NAME = 'PBC Quality hold recovery v1'

const blueprint = getSeedBlueprints()[0]
// What the offline parser makes of a document has no agent step.
const agentless = parseRequirementDocument('Invoice exceptions', '1. AP Clerk reads the purchase order\n2. AP Clerk compares the invoice with posted invoices\n3. AP Clerk prepares the correction')
const draft = (revision: string) => ({
  name: NAME,
  url: `https://copilotstudio.microsoft.com/environments/${ENV_ID}/flows/${FLOW_ID}`,
  blueprintVersion: blueprint.version,
  linkedAt: '2026-12-16T00:00:00.000Z',
  lifecycle: 'draft' as const,
  verification: 'service-verified' as const,
  serviceRevision: revision,
  ownedFieldsHash: 'a'.repeat(64),
})
const process0: ManagedProcess = { ...initialProcessCatalog([blueprint])[0], version: 4, workflows: [draft('rev-1')] }
const savedRows=studioCoverage(blueprint,buildStudioDraftPlan(process0,blueprint,{includeDecisions:true,pinModels:false}))
const moved: ManagedProcess = { ...process0, version: 5, workflows: [draft('rev-2')] }
const published: ManagedProcess = { ...moved, version: 6, workflows: [{ ...draft('rev-2'), lifecycle: 'published' }] }

const status: StudioConnectionStatus = {
  transport: 'mcp', bridgeVersion: '1.0.2', ring: 'prod', signedIn: true, signingIn: false, account: 'maker@example.test',
  environment: { id: ENV_ID, name: 'Contoso Sandbox A', type: 'Sandbox', location: 'unitedstates' }, environmentAllowed: true,
  allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'], onlineToolCount: 7, ready: true,
  contractVerified: true, contractCapturedAt: '2026-12-16T20:15:32.631Z', checkedAt: '2026-12-19T22:31:17.201Z',
}

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('verifies a draft again after its revision moved, resets the confirmation, and publishes at the revision it is at now, on desktop and mobile', async () => {
  const virtualId = '\0studio-reverify-harness'
  const results = fileURLToPath(new URL('../../test-results/studio-reverify/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'run-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), logLevel: 'error', cacheDir: join(artifacts, 'vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [react(), {
      name: 'isolated-studio-reverify-harness',
      resolveId(id) { if (id === 'virtual:studio-reverify-harness') return virtualId },
      load(id) {
        if (id !== virtualId) return
        return `import { createElement, useState } from 'react';
          import { createRoot } from 'react-dom/client';
          import { StudioMcpPanel } from '/src/components/StudioMcpPanel.tsx';
          import '/src/index.css'; import '/src/App.css';
          const fixture = ${JSON.stringify({ process: process0, blueprint })};
          function Harness() {
            const [process, setProcess] = useState(fixture.process);
            const [blueprint, setBlueprint] = useState(fixture.blueprint);
            Reflect.set(window, 'replaceProcess', setProcess);
            Reflect.set(window, 'replaceBlueprint', setBlueprint);
            return createElement(StudioMcpPanel, { mode: 'native-mcp', process, blueprint, dirty: false, canMutate: true, retainedJobs: [], onProcessUpdated: updated => setProcess(updated) });
          }
          createRoot(document.getElementById('root')).render(createElement(Harness));`
      },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] !== '/__studio-reverify.html') { next(); return }
          void server.transformIndexHtml('/__studio-reverify.html', '<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Isolated Copilot Studio panel</title></head><body><main><h1>Blueprint Composer</h1><h2>Workflows</h2><h3>Copilot Studio</h3><div id="root"></div></main><script type="module" src="/@id/virtual:studio-reverify-harness"></script></body></html>')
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
      type Answer = { status: number; json: unknown }
      let reverifyAnswer: Answer = { status: 200, json: { draft: { environmentId: ENV_ID, workflowId: FLOW_ID, previousRevision: 'rev-1', revision: 'rev-2', changed: true, checkedAt: '2026-12-19T22:40:00.000Z' }, process: moved } }
      let hold: Promise<void> | undefined
      let publishAnswer: Answer | undefined
      let session = 'a'.repeat(32)
      let denied = false
      let conflict = false
      let waitForList: Promise<void> | undefined
      let missingCoverage = true
      let inconsistentCoverage = true
      const reverifyBodies: unknown[] = []
      const publishBodies: unknown[] = []
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.routeWebSocket('**/*', socket => socket.close())
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== frontend) { forbidden.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
        if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio/connection') { await route.fulfill({ json: { ...status, signInKey: session } }); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio/connection/environments') { await waitForList; await route.fulfill({ json: { environments: [
          { ...status.environment, canAuthor: !denied, typeConflict: conflict || undefined },
          { id: 'second', name: 'Contoso Sandbox B', type: 'Sandbox' },
        ] } }); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio/mcp/publish/unresolved') { await route.fulfill({ json: { attempts: [] } }); return }
        if (request.method() === 'POST' && url.pathname === '/api/studio/mcp/draft-coverage') {
          if (missingCoverage) { await route.fulfill({json:[]}); return }
          await route.fulfill({json:inconsistentCoverage ? savedRows.map(row=>({...row,status:'Missing'})) : savedRows})
          return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio/mcp/reverify') {
          reverifyBodies.push(request.postDataJSON())
          if (hold) await hold
          await route.fulfill({ status: reverifyAnswer.status, json: reverifyAnswer.json })
          return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio/mcp/publish') {
          publishBodies.push(request.postDataJSON())
          if (publishAnswer) { await route.fulfill({ status: publishAnswer.status, json: publishAnswer.json }); return }
          await route.fulfill({ json: { result: { status: 'published', environmentId: ENV_ID, workflowId: FLOW_ID, state: 'Activated', revision: 'rev-2', note: 'Copilot Studio published the workflow and it reads back as Activated. It has not been run.', checkedAt: '2026-12-19T22:41:00.000Z' }, process: published } })
          return
        }
        forbidden.push(`${request.method()} ${url.pathname}`)
        await route.fulfill({ status: 404, json: { code: 'NOT_MOCKED', error: 'Not mocked.' } })
      })
      await page.goto(`${frontend}/__studio-reverify.html`)
      const confirm = page.getByRole('checkbox', { name: /Confirm publishing/ })
      const publish = page.getByRole('button', { name: `Publish ${NAME}` })
      const verifyAgain = page.getByRole('button', { name: `Verify ${NAME} again` })
      // The text of a successful check, which starts the same way whatever it found.
      const verified = page.getByText(/^Verified again/)
      const noOverflow = async (name: string) => {
        const offenders = await overflowingElements(page)
        expect(offenders, `${name} does not scroll sideways at ${viewport.width}px`).toEqual([])
      }

      // The draft is offered for publishing at the revision on record, with a way to verify it again beside Publish.
      const retryCoverage = page.getByRole('button', {name:'Check saved steps again'})
      await uiExpect(retryCoverage).toBeVisible()
      await uiExpect(confirm).toHaveCount(0)
      await uiExpect(publish).toHaveCount(0)
      await uiExpect(verifyAgain).toBeEnabled()
      missingCoverage = false
      await retryCoverage.click()
      // Every ID is present, but even the start and agents claim to be omitted.
      await uiExpect(retryCoverage).toBeVisible()
      await uiExpect(confirm).toHaveCount(0)
      await uiExpect(publish).toHaveCount(0)
      inconsistentCoverage = false
      await retryCoverage.click()
      await uiExpect(confirm).toBeVisible()
      await uiExpect(page.getByText('What will run in Studio')).toBeVisible()
      await uiExpect(page.getByText(/at revision rev-1 in/)).toBeVisible()
      await uiExpect(publish).toBeDisabled()
      await uiExpect(verifyAgain).toBeEnabled()
      await noOverflow('the publish area')
      await expectNoAccessibilityViolations(page, `the publish area at ${viewport.width}px`)

      // An uncommitted pick must not leave a publish confirmation for the previous target.
      const picker = page.locator('#studio-mcp-environment')
      await confirm.check()
      await picker.selectOption('second')
      await uiExpect(page.getByText(/Still connected to Contoso Sandbox A/)).toBeVisible()
      await uiExpect(publish).toHaveCount(0)
      await uiExpect(page.getByRole('button',{name:'Check capacity'})).toHaveCount(0)
      await uiExpect(page.getByRole('button',{name:/verify service contract/i})).toHaveCount(0)
      await uiExpect(page.getByRole('button',{name:/Check environment workflows/})).toHaveCount(0)
      await uiExpect(page.locator('.studio-readiness')).toHaveCount(0)
      await noOverflow('pending environment switch')
      await expectNoAccessibilityViolations(page, 'pending environment switch')
      await page.getByRole('button',{name:'Keep current environment'}).press('Enter')
      await uiExpect(picker).toBeFocused()
      await uiExpect(picker).toHaveValue(ENV_ID)
      await uiExpect(page.getByRole('button',{name:'Check capacity'})).toBeEnabled()
      await uiExpect(page.getByRole('button',{name:/Check environment workflows/})).toBeEnabled()
      await uiExpect(confirm).not.toBeChecked()
      await confirm.check()
      session = 'b'.repeat(32)
      let releaseList!: () => void
      waitForList = new Promise<void>(resolve => { releaseList = resolve })
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await uiExpect(picker).toBeDisabled()
      await uiExpect(picker.locator('option')).toHaveText(['No environments loaded'])
      await uiExpect(confirm).not.toBeChecked()
      await uiExpect(confirm).toBeDisabled()
      await uiExpect(publish).toBeDisabled()
      releaseList()
      await uiExpect(picker).toBeEnabled()
      await uiExpect(confirm).toBeEnabled()
      await confirm.check()
      denied = true
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await uiExpect(page.locator('.studio-readiness-summary')).toContainText('check the maker role')
      await uiExpect(publish).toBeDisabled()
      await uiExpect(verifyAgain).toBeEnabled()
      denied = false
      conflict = true
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await uiExpect(page.locator('.studio-readiness-summary')).toContainText('Confirm the environment type')
      await uiExpect(publish).toBeDisabled()
      conflict = false
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await uiExpect(page.locator('.studio-readiness-summary')).toContainText('Connected to')
      await uiExpect(confirm).not.toBeChecked()
      expect(publishBodies).toEqual([])

      // A blueprint without an agent step cannot become a draft, so the panel says so and why, and offers no Validate until it has one.
      const validate = page.getByRole('button', { name: 'Validate draft (read-only)' })
      const replaceBlueprint = (next: Blueprint) => page.evaluate(value => (window as unknown as { replaceBlueprint: (blueprint: unknown) => void }).replaceBlueprint(value), next)
      await uiExpect(validate).toBeEnabled()
      await uiExpect(page.getByText(/This blueprint has no agent steps/)).toHaveCount(0)
      await replaceBlueprint({...blueprint,nodes:blueprint.nodes.map(n=>n.kind==='trigger'
        ? {...n,startPlan:{kind:'agent',caseKey:'Case',caller:'Reviewer',inputs:'ID',response:'Status'}}:n)})
      await uiExpect(validate).toBeDisabled()
      await uiExpect(validate).toHaveAccessibleDescription(/Agent call.*manual rehearsal/)
      await uiExpect(verifyAgain).toBeEnabled()
      await noOverflow('design-only start')
      await replaceBlueprint(agentless)
      await uiExpect(validate).toBeDisabled()
      await uiExpect(page.getByText('This blueprint has no agent steps, and a Copilot Studio draft is built from one to four of them. Select a read or rule step on the process map, choose Add a review agent, and save the blueprint.')).toBeVisible()
      await uiExpect(validate).toHaveAccessibleDescription(/This blueprint has no agent steps/)
      await noOverflow('a blueprint without an agent step')
      await expectNoAccessibilityViolations(page, `a blueprint without an agent step at ${viewport.width}px`)
      await replaceBlueprint(blueprint)
      await uiExpect(validate).toBeEnabled()
      await uiExpect(page.getByText(/This blueprint has no agent steps/)).toHaveCount(0)

      // A process that changes under the panel, as another tab's verification and a refresh of the catalog do, takes the confirmation
      // with it, so rev-2 is never published on a confirmation that was given for rev-1. The same holds for a saved edit of the process.
      const replaceProcess = (next: ManagedProcess) => page.evaluate(value => (window as unknown as { replaceProcess: (process: unknown) => void }).replaceProcess(value), next)
      await confirm.check()
      await uiExpect(publish).toBeEnabled()
      await replaceProcess(moved)
      await uiExpect(page.getByText(/at revision rev-2 in/)).toBeVisible()
      await uiExpect(confirm).not.toBeChecked()
      await uiExpect(publish).toBeDisabled()
      await replaceProcess(process0)
      await uiExpect(page.getByText(/at revision rev-1 in/)).toBeVisible()
      await confirm.check()
      await replaceProcess({ ...process0, version: 5, ownerRole: 'Changed in another tab' })
      await uiExpect(confirm).not.toBeChecked()
      await uiExpect(publish).toBeDisabled()
      expect(publishBodies).toEqual([])
      // Start the rest of the walk-through from a fresh page.
      await page.reload()
      await uiExpect(confirm).toBeVisible()
      await uiExpect(confirm).not.toBeChecked()

      // Verifying again always clears a ticked confirmation, whatever the answer is, so the person confirms after seeing the result. An answer
      // that changes nothing is one of those: the revision and the process are as they were, so only the handler can clear the box.
      const changedAnswer = reverifyAnswer
      reverifyAnswer = { status: 200, json: { draft: { environmentId: ENV_ID, workflowId: FLOW_ID, previousRevision: 'rev-1', revision: 'rev-1', changed: false, checkedAt: '2026-12-19T22:39:00.000Z' }, process: process0 } }
      await confirm.check()
      await uiExpect(publish).toBeEnabled()
      await verifyAgain.click()
      await uiExpect(page.getByText(/Verified again at .+\. The draft was still at revision rev-1 and still matched what the Composer created\./)).toBeVisible()
      await uiExpect(page.getByText(/at revision rev-1 in/)).toBeVisible()
      await uiExpect(confirm).not.toBeChecked()
      await uiExpect(publish).toBeDisabled()

      // A refusal that follows a successful check: the earlier text goes as soon as the new request starts and does not come back, the
      // refusal says what happened in plain words, and it clears the confirmation too, so the person looks at the draft again before confirming.
      reverifyAnswer = { status: 403, json: { code: 'STUDIO_CALL_REFUSED', error: 'The Composer refused this Copilot Studio call because it is not on the permitted list.' } }
      await confirm.check()
      let releaseRefusal!: () => void
      hold = new Promise<void>(resolve => { releaseRefusal = resolve })
      await verifyAgain.click()
      await uiExpect(verifyAgain).toBeDisabled()
      await uiExpect(verified).toHaveCount(0)
      await uiExpect(confirm).not.toBeChecked()
      releaseRefusal()
      hold = undefined
      const refusal = page.getByRole('alert').filter({ hasText: 'did not record a new revision' })
      await uiExpect(refusal).toHaveText('The Composer did not record a new revision. The draft may no longer match what it created, may no longer be a draft that it created and verified, or its revision could not be read. Review it in Copilot Studio.')
      await uiExpect(verified).toHaveCount(0)
      await uiExpect(page.getByText(/at revision rev-1 in/)).toBeVisible()
      await uiExpect(confirm).not.toBeChecked()
      await uiExpect(publish).toBeDisabled()
      await noOverflow('after a refused check')
      await expectNoAccessibilityViolations(page, `after a refused check at ${viewport.width}px`)
      reverifyAnswer = changedAnswer

      // A confirmation given for rev-1 does not carry over to rev-2: it is cleared as soon as the request starts, while the answer is held,
      // and the person confirms rev-2 afterwards.
      await confirm.check()
      await uiExpect(publish).toBeEnabled()
      let release!: () => void
      hold = new Promise<void>(resolve => { release = resolve })
      await verifyAgain.click()
      await uiExpect(verifyAgain).toBeDisabled()
      await uiExpect(publish).toBeDisabled()
      await uiExpect(confirm).toBeDisabled()
      await uiExpect(confirm).not.toBeChecked()
      release()
      hold = undefined
      await uiExpect(page.getByText(/Verified again at .+\. The draft was at revision rev-2, not rev-1, and it matched what the Composer created, so the Composer has recorded the new one\./)).toBeVisible()
      await uiExpect(page.getByText(/at revision rev-2 in/)).toBeVisible()
      await uiExpect(confirm).not.toBeChecked()
      await uiExpect(publish).toBeDisabled()
      const asked = { processId: process0.id, workflowId: FLOW_ID, environmentId: ENV_ID, recordedRevision: 'rev-1' }
      expect(reverifyBodies).toEqual([asked, asked, asked])
      expect(publishBodies).toEqual([])
      await noOverflow('after verifying again')
      await expectNoAccessibilityViolations(page, `after verifying again at ${viewport.width}px`)
      await page.screenshot({ path: join(artifacts, `verified-again-${viewport.width}.png`) })

      // What the check found describes that read only. When the draft is edited again in Copilot Studio and a publish is refused, the
      // refusal is the newer word, and the earlier "matched" does not stay beside it.
      await confirm.check()
      publishAnswer = { status: 403, json: { code: 'STUDIO_CALL_REFUSED', error: 'The Composer refused this Copilot Studio call because it is not on the permitted list.' } }
      await publish.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'The Composer did not publish this workflow.' })).toBeVisible()
      await uiExpect(verified).toHaveCount(0)
      publishAnswer = undefined

      // Publishing names the revision that was verified and the process version that records it.
      await uiExpect(confirm).toBeChecked()
      await publish.click()
      await uiExpect(page.getByText('Published', { exact: true })).toBeVisible()
      const expectedPublish = {
        processId: process0.id, processVersion: 5, blueprintVersion: blueprint.version, workflowId: FLOW_ID,
        confirmEnvironmentId: ENV_ID, confirmWorkflowName: NAME, confirmRevision: 'rev-2', confirmScope: 'review-only',
      }
      expect(publishBodies).toEqual([expectedPublish, expectedPublish])
      await uiExpect(confirm).toHaveCount(0)
      await context.close()
    }
    expect(errors).toEqual([])
    expect(forbidden).toEqual([])
  } finally {
    await browser.close()
    await frontendServer.close()
  }
}, 180_000)

/** What reaches past the right edge of the window, so that a page that scrolls sideways says which element does it. */
async function overflowingElements(page: import('playwright-core').Page): Promise<string[]> {
  return page.evaluate(() => {
    const offenders = [...document.querySelectorAll('body *')].filter(element => element.getBoundingClientRect().right > innerWidth + 1)
    return document.documentElement.scrollWidth <= innerWidth && offenders.length === 0
      ? []
      : offenders.slice(0, 6).map(element => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 40)} "${(element.textContent ?? '').trim().slice(0, 50)}" right=${Math.round(element.getBoundingClientRect().right)}`)
  })
}
