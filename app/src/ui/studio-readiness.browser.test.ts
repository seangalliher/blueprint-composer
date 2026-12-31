import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import type { StudioConnectionStatus, StudioEnvironment } from './studio-mcp-client'
import { expectNoAccessibilityViolations } from './test-accessibility'
import { expectNoSplitWords, expectStacked, linesOfText } from './test-layout'

const sandbox: StudioEnvironment = { id: 'sbx-1', name: 'Finance Demo', type: 'Sandbox', location: 'unitedstates' }
const developer: StudioEnvironment = { id: 'dev-1', name: 'Maker Dev', type: 'Developer', location: 'unitedstates' }
const production: StudioEnvironment = { id: 'prd-1', name: 'Contoso Prod', type: 'Production', location: 'unitedstates' }
const listed = [production, sandbox, developer]
// A long account is what squeezed the Disconnect button at the width of a phone until its word was broken (#121).
const account = 'admin.demo.account@demo-tenant.example.org'

const base = {
  transport: 'mcp' as const, bridgeVersion: '1.0.2', ring: 'prod', signingIn: false, allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'],
  contractVerified: true, contractCapturedAt: '2026-12-16T20:15:32.631Z', checkedAt: '2026-12-19T07:53:13.337Z',
}

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('guides a person from sign-in to a ready environment with a suggestion and a readiness list, on desktop and mobile', async () => {
  const virtualId = '\0studio-readiness-harness'
  const results = fileURLToPath(new URL('../../test-results/studio-readiness/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'run-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), logLevel: 'error', cacheDir: join(artifacts, 'vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [react(), {
      name: 'isolated-studio-readiness-harness',
      resolveId(id) { if (id === 'virtual:studio-readiness-harness') return virtualId },
      load(id) {
        if (id !== virtualId) return
        return `import { createElement } from 'react';
          import { createRoot } from 'react-dom/client';
          import { StudioMcpPanel } from '/src/components/StudioMcpPanel.tsx';
          import '/src/index.css'; import '/src/App.css';
          const root = createRoot(document.getElementById('root'));
          root.render(createElement(StudioMcpPanel, { mode: 'native-mcp' }));
          Reflect.set(window, 'unmountPanel', () => root.unmount());`
      },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] !== '/__studio-readiness.html') { next(); return }
          void server.transformIndexHtml('/__studio-readiness.html', '<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Isolated Copilot Studio panel</title></head><body><main><h1>Company Composer</h1><h2>Workflows</h2><h3>Copilot Studio</h3><div id="root"></div></main><script type="module" src="/@id/virtual:studio-readiness-harness"></script></body></html>')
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
      let status: StudioConnectionStatus = { ...base, signedIn: false, onlineToolCount: 0, ready: false }
      let statusReadable = true
      let directoryUnavailable=false
      let directoryChanged = false
      let tools = 12
      let capacityMode: 'known' | 'exhausted' | 'payg' | 'error' | 'held' = 'known'
      let inventoryMode: 'known' | 'error' | 'incomplete' | 'held' = 'known'
      const inventoryAsked: (string | null)[] = []
      let onlyProduction = true
      let inventoryAnswered = 0
      let inspectionChanged = false
      const heldInventory: (() => void)[] = []
      let capacityRequests = 0
      let abortedCapacityReads = 0
      const held: (() => void)[] = []
      let selectionAnswer: Promise<void> | undefined
      let selectionsAnswered = 0
      // The wide viewport signs out normally. The narrow one meets a bridge that could not remove a sign-in that it remembered.
      const disconnectMode: 'ok' | 'incomplete' = viewport.width === 390 ? 'incomplete' : 'ok'
      const context = await browser.newContext({ viewport, locale: viewport.width < 600 ? 'ar-SA' : 'en-US', colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.routeWebSocket('**/*', socket => socket.close())
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      page.on('requestfailed', request => { if (new URL(request.url()).pathname === '/api/studio/mcp/capacity') abortedCapacityReads += 1 })
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== frontend) { forbidden.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
        if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio/connection') {
          if (!statusReadable) { await route.fulfill({ status: 503, json: { code: 'STUDIO_CALL_TIMEOUT', error: 'The connection could not be read.' } }); return }
          await route.fulfill({ json: status }); return
        }
        if (directoryUnavailable && url.pathname === '/api/studio/connection/environments') {
          await route.fulfill({json:{environments:[sandbox,{...sandbox,id:sandbox.id.toUpperCase()}]}})
          return
        }
        if (request.method() === 'GET' && url.pathname === '/api/studio/connection/environments') { await route.fulfill({ json: { environments: (onlyProduction ? [production] : listed).map(row=>row.id===status.environment?.id ? {...row,id:row.id.toUpperCase(),...(directoryChanged?{type:'Production'}:{})} : row) } }); return }
        if (request.method() === 'POST' && url.pathname === '/api/studio/connection/environment') {
          const chosen = listed.find(environment => environment.id === (request.postDataJSON() as { environment: string }).environment)!
          const allowed = base.allowedEnvironmentTypes.includes(chosen.type!.toLowerCase())
          // The API refuses a type that it does not allow, and changes nothing.
          if (!allowed) { await route.fulfill({ status: 403, json: { code: 'STUDIO_ENVIRONMENT_REFUSED', error: `Environment type ${chosen.type} is not allowed.` } }); return }
          if (selectionAnswer) await selectionAnswer
          status = { ...base, signedIn: true, account, environment: chosen, environmentAllowed: allowed, onlineToolCount: tools, ready: allowed && tools > 0 }
          await route.fulfill({ json: status }).catch(() => undefined)
          selectionsAnswered += 1
          return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio/connection/disconnect') {
          status = { ...base, signedIn: false, onlineToolCount: 0, ready: false }
          if (disconnectMode === 'incomplete') {
            // The sign-out happened, but the bridge could not remove the sign-in that it remembered.
            await route.fulfill({ status: 502, json: { code: 'STUDIO_SIGNOUT_INCOMPLETE', error: 'You are signed out of Copilot Studio, but the bridge could not remove the sign-in that it remembered on this computer. Delete the .copilot-studio-mcp folder in your user folder, or sign in and select Disconnect again.' } })
            return
          }
          await route.fulfill({ json: status }); return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio/mcp/process-inspection') {
          const { agentId, environment, signInKey } = request.postDataJSON()
          expect(signInKey).toBe('a'.repeat(32))
          await route.fulfill({json:{agentId, environmentId:environment, coverage:0, withinTarget:null, complete:false, checkedAt:'2026-12-20T12:00:00Z'}})
          return
        }
        if (request.method() === 'GET' && url.pathname === '/api/studio/mcp/capacity') {
          capacityRequests += 1
          if (capacityMode === 'error') { await route.fulfill({ status: 503, json: { code: 'STUDIO_CALL_TIMEOUT', error: 'The capacity could not be read.' } }); return }
          if (capacityMode === 'held') await new Promise<void>(resolve => { held.push(resolve) })
          const figures = capacityMode === 'exhausted' || capacityMode === 'payg'
            ? { status: 'exhausted', available: 0, entitled: 25000, used: 25000, payAsYouGo: capacityMode === 'payg' }
            : { status: 'known', available: 539624.28, entitled: 375.42, used: 0, payAsYouGo: false }
          // A page that has gone away has nothing to receive the answer, which is what a cancelled read looks like.
          await route.fulfill({ json: { ...figures, environmentId: status.environment?.id ?? 'sbx-1', unit: 'credits', checkedAt: base.checkedAt } }).catch(() => undefined)
          return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio/mcp/import') {
          expect(request.postDataJSON()).toEqual({
            workflowId:'00000000-0000-4000-8000-000000000000',expectedEnvironmentId:sandbox.id,
            signInKey:'a'.repeat(32),expectedRevision:'rev-19',
          })
          if (inspectionChanged) {
            await route.fulfill({status:409,json:{code:'STUDIO_ENVIRONMENT_MISMATCH',error:'The Studio sign-in changed.'}})
            return
          }
          await route.fulfill({status:409,json:{code:'STUDIO_CALL_REFUSED',error:'Refresh the workflow list before inspection.'}})
          return
        }
        if (request.method() === 'GET' && url.pathname === '/api/studio/mcp/inventory') {
          const asked = url.searchParams.get('environmentId')
          inventoryAsked.push(asked)
          // A page that has gone, or that gave the read up, has nothing to receive the answer, which is what an abandoned read looks like.
          const answer = async (reply: Parameters<typeof route.fulfill>[0]) => { await route.fulfill(reply).catch(() => undefined); inventoryAnswered += 1 }
          // The service reads the environment that it has selected, and refuses, reading nothing, when the page asked about another.
          if (asked && asked !== status.environment?.id) {
            await answer({ status: 409, json: { code: 'STUDIO_ENVIRONMENT_MISMATCH', error: `Workflows were asked for in environment ${asked}, but ${status.environment?.id ?? 'none'} is selected, so nothing was read.` } })
            return
          }
          const answering = status.environment ?? sandbox
          if (inventoryMode === 'held') await new Promise<void>(resolve => { heldInventory.push(resolve) })
          if (inventoryMode === 'error') { await answer({ status: 503, json: { code: 'STUDIO_CALL_TIMEOUT', error: 'The workflows could not be listed.' } }); return }
          if (inventoryMode === 'incomplete') {
            // Nothing that could be read, and an entry that could not be, in a list that was cut short.
            await answer({ json: { environmentId: answering.id, environmentName: answering.name, workflows: [], unregisteredCount: 0, skippedEntries: 1, truncated: true, checkedAt: base.checkedAt } })
            return
          }
          const workflows = Array.from({ length: 16 }, (_, index) => ({ workflowId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, name: `Workflow ${index + 1}`, lifecycle: 'published', registered: false, revision:'rev-19' }))
          await answer({ json: { environmentId: answering.id, environmentName: answering.name, workflows, unregisteredCount: workflows.length, skippedEntries: 0, truncated: false, checkedAt: base.checkedAt } })
          return
        }
        forbidden.push(`${request.method()} ${url.pathname}`)
        await route.fulfill({ status: 404, json: { code: 'NOT_MOCKED', error: 'Not mocked.' } })
      })
      await page.goto(`${frontend}/__studio-readiness.html`)
      const readiness = page.getByRole('region', { name: 'Readiness' })
      const note = page.locator('#studio-mcp-environment-note')
      const changedWhileReading = page.getByRole('alert').filter({ hasText: 'changed while the workflows were being read, so no workflows were recorded' })
      const environment = page.getByLabel('Target environment (non-production only)')
      const checks = async () => (await readiness.locator('li').allInnerTexts()).map(text => text.replace(/\s+/g, ' ').trim())
      const noOverflow = async (name: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} does not scroll sideways at ${viewport.width}px`).toBe(true)
      }

      // Signed out: the list says what to do first.
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Select Sign in to Copilot Studio and use your Microsoft work account.')
      expect(await checks()).toEqual([
        'Needs attention: Signed in. Not signed in. Next: Select Sign in to Copilot Studio and use your Microsoft work account.',
        'Not checked yet: Environment selected. Sign in first.',
        'Not checked yet: Environment type allowed. Select an environment first.',
        'Not checked yet: Copilot Studio tools online. Select an allowed environment first.',
        'Not checked yet: Service contract verified. Select an allowed environment first.',
        'Not checked yet: Copilot Credit capacity. Select an allowed environment first.',
        'Not checked yet: Workflows can be read. Select an allowed environment first.',
      ])
      await noOverflow('signed out')
      await expectNoAccessibilityViolations(page, `signed out at ${viewport.width}px`)

      // Signed in with no environment: a developer environment is suggested and chosen, and each choice says why.
      status = { ...base, signedIn: true, account, onlineToolCount: 0, ready: false }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(note).toContainText('No suggested target')
      await uiExpect(environment).toHaveValue('')
      await uiExpect(environment.locator('option:checked')).toHaveText('Choose an environment')
      await uiExpect(page.getByRole('button', { name: 'Use environment', exact: true })).toBeDisabled()
      onlyProduction = false
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(environment).toHaveValue('dev-1')
      await uiExpect(environment.locator('option:checked')).toHaveText('Maker Dev (Developer) — unitedstates — suggested')
      await uiExpect(note).toHaveText('Suggested: a developer environment is for building and testing, apart from production.')
      await uiExpect(environment).toHaveAttribute('aria-describedby', 'studio-mcp-environment-note studio-mcp-environment-id')
      await uiExpect(environment).toHaveAccessibleName('Target environment (non-production only)')
      await uiExpect(environment).toHaveAccessibleDescription(/apart from production\. Target ID · dev-1$/)
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Choose an environment in the list and select Use environment.')
      expect((await checks())[1]).toBe('Needs attention: Environment selected. No environment is selected. Next: Choose an environment in the list and select Use environment.')
      await environment.selectOption('prd-1')
      await uiExpect(environment).toHaveAccessibleDescription(/Target ID · prd-1$/)
      await uiExpect(note).toHaveText('A production environment. The Composer authors only in sandbox, developer or trial environments.')
      // The API refuses it, and the refusal stays on the page when the action is over.
      await page.getByRole('button', { name: 'Use environment' }).click()
      await uiExpect(page.getByRole('alert')).toContainText('Environment type Production is not allowed.')
      await uiExpect(page.getByRole('button', { name: 'Use environment' })).toBeEnabled()
      await uiExpect(page.getByRole('alert')).toContainText('Environment type Production is not allowed.')
      await uiExpect(environment).toHaveValue('prd-1')
      await environment.selectOption('sbx-1')
      await uiExpect(note).toHaveText('Allowed, but Maker Dev is suggested first.')
      const comparison=page.locator('.environment-comparison')
      await comparison.locator('summary').click()
      await uiExpect(comparison.locator('section')).toHaveCount(3)
      await uiExpect(comparison).toContainText('Maker access unverified')
      await uiExpect(comparison).toContainText('Credits · Not checked')
      await noOverflow('environment advice')
      await expectNoAccessibilityViolations(page, `environment advice at ${viewport.width}px`)

      // Using the sandbox makes everything ready, with the capacity that the service reported.
      await page.getByRole('button', { name: 'Use environment' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo.')
      await uiExpect(readiness.locator('li').nth(5)).toContainText('539,624.28 credits available (entitlement 375.42; used 0).')
      await uiExpect(comparison.locator('section').filter({hasText:'Maker Dev · Developer'})).not.toContainText('539,624.28')
      await uiExpect(environment).toHaveValue('sbx-1')
      await uiExpect(comparison.locator('section').filter({hasText:'Finance Demo · Sandbox · Connected'})).toContainText('539,624.28')
      await comparison.locator('summary').click()
      expect(await checks()).toEqual([
        `Ready: Signed in. Signed in as ${account}.`,
        'Ready: Environment selected. Finance Demo (Sandbox).',
        'Ready: Environment type allowed. This environment type is allowed for drafts.',
        'Ready: Copilot Studio tools online. 12 Copilot Studio tools are online.',
        'Ready: Service contract verified. Verified against the contract captured on 2026-12-16.',
        'Ready: Copilot Credit capacity. 539,624.28 credits available (entitlement 375.42; used 0).',
        'Not checked yet: Workflows can be read. The workflows of this environment have not been read, so the Composer has not seen it answer. Next: Select Check environment workflows (read-only).',
        'Not checked yet: Maker access. Maker access unverified. Next: Ask your administrator to confirm the maker role before creating a draft.',
      ])
      await noOverflow('ready')
      // A long account does not squeeze the button beside it until its word is broken: the button goes to a line of its own.
      await expectNoSplitWords(page, `ready at ${viewport.width}px`)
      expect(await linesOfText(page, '.studio-mcp-account', account), `the address of the account stays whole at ${viewport.width}px`).toBe(1)
      // An address that is longer than the panel breaks where it must, and does not push the page sideways.
      const signedInAs = status
      status = { ...signedInAs, account: `${'a'.repeat(100)}@demo-tenant.example.org` }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(page.locator('.studio-mcp-account')).toContainText('a'.repeat(100))
      await uiExpect(readiness.locator('li').nth(5)).not.toContainText('539,624.28')
      await noOverflow('an account that is longer than the panel')
      status = signedInAs
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(page.locator('.studio-mcp-account')).toContainText(account)
      await uiExpect(readiness.getByRole('status')).toContainText('has not been read')
      await page.getByRole('button',{name:'Check capacity'}).click()
      await uiExpect(readiness.locator('li').nth(5)).toContainText('539,624.28')
      await expectNoAccessibilityViolations(page, `ready at ${viewport.width}px`)
      await page.screenshot({ path: join(artifacts, `ready-${viewport.width}.png`) })

      directoryUnavailable=true
      await page.getByRole('button',{name:'Refresh'}).click()
      await uiExpect(readiness.getByRole('status')).toContainText('Refresh to check the environment list')
      await uiExpect(readiness).not.toContainText('539,624.28')
      await uiExpect(page.getByRole('button',{name:'Check capacity'})).toHaveCount(0)
      await noOverflow('unconfirmed target')
      directoryUnavailable=false
      await page.getByRole('button',{name:'Refresh'}).click()
      await uiExpect(readiness).toContainText('Its Copilot Credit capacity has not been read')
      await page.getByRole('button',{name:'Check capacity'}).click()
      await uiExpect(readiness).toContainText('539,624.28')
      // The directory can change before the next status poll. Never present
      // cached sandbox checks as evidence for the conflicting entry.
      directoryChanged = true
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.getByRole('status')).toContainText('Confirm the environment type')
      await uiExpect(readiness.locator('li').nth(5)).not.toContainText('539,624.28')
      await uiExpect(page.getByText('Check environment type',{exact:true})).toBeVisible()
      await uiExpect(page.getByRole('button',{name:'Check capacity'})).toHaveCount(0)
      await noOverflow('conflicting environment types')
      directoryChanged = false
      status = { ...signedInAs, ready:false, environmentAllowed:false, environment:{...sandbox,typeConflict:true} }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(comparison.locator('section').filter({hasText:'Finance Demo'}).first()).toContainText('Finance Demo · Sandbox')
      await uiExpect(readiness.getByRole('status')).toContainText('Confirm the environment type')
      await uiExpect(page.getByText(/is not allowed for authoring/)).toHaveCount(0)
      await page.getByRole('button', { name: 'Use environment' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo.')

      // The workflows of the environment are read only when a person asks. The line says what was seen, and what that does not show, and a
      // read that fails says so, blocks, and says what to do. A read that is answered again takes its place.
      inventoryMode = 'known'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.locator('li').nth(6)).toContainText('16 workflows are in Finance Demo.')
      expect((await checks())[6]).toBe('Ready: Workflows can be read. 16 workflows are in Finance Demo. The list was read, which shows that the environment answers. It does not show that you can create workflows there.')
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo.')
      inventoryMode = 'error'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
      expect((await checks())[6]).toBe('Needs attention: Workflows can be read. The workflows could not be read: The workflows could not be listed. Next: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
      await noOverflow('workflows that could not be read')
      await expectNoAccessibilityViolations(page, `workflows that could not be read at ${viewport.width}px`)
      inventoryMode = 'known'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo.')
      await uiExpect(readiness.locator('li').nth(6)).toContainText('16 workflows are in Finance Demo.')
      await noOverflow('workflows that were read')
      // The summary of the list is above the list and as wide as the note that holds both, and is not a column of a few letters beside it.
      await expectNoSplitWords(page, `workflows that were read at ${viewport.width}px`)
      const inventoryNote = page.locator('.boundary-note', { hasText: 'workflow(s) observed' })
      await expectStacked(inventoryNote, `the summary of the workflows at ${viewport.width}px`)
      await expectNoAccessibilityViolations(page, `workflows that were read at ${viewport.width}px`)

      // A list that is cut short, with an entry that could not be read, does not say that the environment is empty.
      inventoryMode = 'incomplete'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.locator('li').nth(6)).toContainText('No workflows were found in what could be read of Finance Demo. 1 entry could not be read.')
      await uiExpect(readiness.locator('li').nth(6)).not.toContainText('yet.')

      // What was read belongs to the environment and the account that the page showed. When another tab changes the connection and this page
      // reads it again, the read is not the state of the new connection: not a failure that blocks it, and not a list that passes it.
      inventoryMode = 'error'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
      const selected = status
      const unread = 'Not checked yet: Workflows can be read. The workflows of this environment have not been read, so the Composer has not seen it answer. Next: Select Check environment workflows (read-only).'
      status = { ...selected, environment: developer }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Maker Dev (Developer).')
      await uiExpect(environment).toHaveValue(developer.id)
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)
      await uiExpect(readiness.getByRole('status')).not.toContainText('Not ready yet')
      status = { ...selected, account: 'someone.else@example.test' }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(0)).toContainText('someone.else@example.test')
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)
      await uiExpect(readiness.getByRole('status')).not.toContainText('Not ready yet')
      status = selected
      await page.getByRole('button', { name: 'Refresh' }).click()
      inventoryMode = 'known'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo. Its Copilot Credit capacity has not been read.')
      await uiExpect(readiness.locator('li').nth(6)).toContainText('16 workflows are in Finance Demo.')

      // A different sign-in may still use the same sandbox. Discard the previous inventory itself.
      const inspected = page.getByRole('button',{name:'Inspect as blueprint (read-only)'})
      await uiExpect(inspected).toHaveCount(16)
      await uiExpect(inspected.first()).toBeDisabled()
      status = { ...selected, account: 'another.maker@example.test' }
      await page.getByRole('button',{name:'Refresh',exact:true}).click()
      await uiExpect(readiness.locator('li').first()).toContainText('another.maker@example.test')
      await uiExpect(inspected).toHaveCount(0)
      status = selected
      await page.getByRole('button',{name:'Refresh',exact:true}).click()
      await uiExpect(readiness.locator('li').first()).toContainText(account)
      await uiExpect(inspected).toHaveCount(0)

      // The read is for the environment that the page shows, and the service reads nothing when another tab has selected another since.
      // Nothing is then recorded for the environment that the page shows, not the failure that was recorded before and not a list, and
      // the page reads the connection again.
      expect(inventoryAsked.at(-1)).toBe('sbx-1')
      inventoryMode = 'error'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
      status = { ...selected, environment: developer }
      inventoryMode = 'known'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(changedWhileReading).toBeVisible()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Maker Dev (Developer).')
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)
      expect(inventoryAsked.at(-1)).toBe('sbx-1')
      status = selected
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Finance Demo (Sandbox).')
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)

      // What was recorded before is not kept either when the connection cannot be read again after the service refused the read.
      inventoryMode = 'error'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
      status = { ...selected, environment: developer }
      statusReadable = false
      inventoryMode = 'known'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(changedWhileReading).toBeVisible()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'The connection could not be read.' })).toBeVisible()
      await uiExpect(page.getByText('Connection unconfirmed',{exact:true})).toBeVisible()
      await uiExpect(readiness).toHaveCount(0)
      await uiExpect(page.getByRole('button',{name:'Check capacity'})).toHaveCount(0)
      await uiExpect(page.getByRole('button',{name:'Use environment'})).toHaveCount(0)
      await uiExpect(changedWhileReading).toBeVisible()
      statusReadable = true
      status = selected
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Finance Demo (Sandbox).')
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)

      // Another tab selected an environment whose tools are not online. The service says that the read was for another environment, which is
      // not the failure of the one that the page shows, and the page reads the connection again and shows what the new environment lacks.
      inventoryMode = 'error'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
      status = { ...selected, environment: developer, onlineToolCount: 0, ready: false }
      inventoryMode = 'known'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Maker Dev (Developer).')
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make agents in this environment, then select Refresh.')
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)
      expect(inventoryAsked.at(-1)).toBe('sbx-1')
      status = selected
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Finance Demo (Sandbox).')
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)

      status = { ...selected, signInKey: 'a'.repeat(32) }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await page.getByText('Inspect an existing Studio process').click()
      const refreshInventory=page.getByRole('button',{name:'Check environment workflows (read-only)'})
      await refreshInventory.click()
      await inspected.first().click()
      const obsolete=page.getByText('Refresh the workflow list before inspection.')
      await uiExpect(obsolete).toBeVisible()
      await refreshInventory.click()
      await uiExpect(obsolete).toHaveCount(0)
      await uiExpect(inspected.first()).toBeEnabled()
      inspectionChanged = true
      await inspected.first().click()
      await uiExpect(changedWhileReading).toBeVisible()
      await uiExpect(inspected).toHaveCount(0)
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)
      const id = page.getByLabel('Process agent ID')
      const inspect = page.getByRole('button', {name:'Check performance'})
      await id.fill('invalid')
      await uiExpect(inspect).toBeDisabled()
      await id.fill('11111111-1111-4111-8111-111111111111')
      await inspect.click()
      const zero = await page.evaluate(() => (0).toLocaleString())
      const measure = page.getByText(`Evidence coverage · ${zero}%`)
      await uiExpect(measure).toBeVisible()
      await uiExpect(measure).toContainText('Unavailable')
      await noOverflow('inspected')
      await id.fill('22222222-1111-4111-8111-111111111111')
      await uiExpect(measure).toHaveCount(0)
      await inspect.click()
      await uiExpect(measure).toBeVisible()
      status = { ...selected, signInKey: 'b'.repeat(32) }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(measure).toHaveCount(0)
      await uiExpect(id).toHaveValue('')

      // A connection that another tab signs out and signs in again to the same account and environment is a new connection. What was
      // read before it does not come back with it.
      inventoryMode = 'error'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
      status = { ...base, signedIn: false, onlineToolCount: 0, ready: false }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Select Sign in to Copilot Studio and use your Microsoft work account.')
      status = selected
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(0)).toContainText(`Signed in as ${account}.`)
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)
      await uiExpect(readiness.getByRole('status')).not.toContainText('Not ready yet')

      // A read that is still waiting when the page is shown another connection is given up, and what it would have said is not recorded
      // for the one that asked, or for the new one.
      inventoryMode = 'held'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await expect.poll(() => heldInventory.length).toBe(1)
      status = { ...selected, environment: developer }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Maker Dev (Developer).')
      await uiExpect(changedWhileReading).toBeVisible()
      await uiExpect(page.getByRole('button', { name: 'Check environment workflows (read-only)' })).toBeEnabled()
      const answeredAfterSwitch = inventoryAnswered
      inventoryMode = 'known'
      heldInventory.splice(0).forEach(release => release())
      await expect.poll(() => inventoryAnswered).toBe(answeredAfterSwitch + 1)
      await page.evaluate(() => new Promise<void>(resolve => { setTimeout(resolve, 100) }))
      status = selected
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(1)).toContainText('Finance Demo (Sandbox).')
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)

      // The same when the page sees the connection end and begin again as the same account in the same environment: the read that was
      // waiting for the connection that ended does not say anything about the new one when it is answered.
      inventoryMode = 'held'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await expect.poll(() => heldInventory.length).toBe(1)
      status = { ...base, signedIn: false, onlineToolCount: 0, ready: false }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Select Sign in to Copilot Studio and use your Microsoft work account.')
      status = selected
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.locator('li').nth(0)).toContainText(`Signed in as ${account}.`)
      await uiExpect(changedWhileReading).toBeVisible()
      const answeredAfterReconnect = inventoryAnswered
      inventoryMode = 'error'
      heldInventory.splice(0).forEach(release => release())
      await expect.poll(() => inventoryAnswered).toBe(answeredAfterReconnect + 1)
      await page.evaluate(() => new Promise<void>(resolve => { setTimeout(resolve, 100) }))
      await uiExpect(readiness.locator('li').nth(6)).toHaveText(unread)
      await uiExpect(readiness.getByRole('status')).not.toContainText('Not ready yet')
      inventoryMode = 'known'
      await page.getByRole('button', { name: 'Check environment workflows (read-only)' }).click()
      await uiExpect(readiness.locator('li').nth(6)).toContainText('16 workflows are in Finance Demo.')

      // Prepaid capacity that is used up blocks, unless pay-as-you-go is on, as authoring itself does. Check capacity reads it again.
      capacityMode = 'exhausted'
      await page.getByRole('button', { name: 'Check capacity' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Add capacity in the Power Platform admin center, turn on pay-as-you-go, or choose another environment.')
      expect((await checks())[5]).toBe('Needs attention: Copilot Credit capacity. The prepaid capacity is used up and pay-as-you-go is off. Next: Add capacity in the Power Platform admin center, turn on pay-as-you-go, or choose another environment.')
      capacityMode = 'payg'
      await page.getByRole('button', { name: 'Check capacity' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo.')
      expect((await checks())[5]).toBe('Ready: Copilot Credit capacity. The prepaid capacity is used up and pay-as-you-go is on, so billing may apply.')

      // Selecting the environment that is already selected reads its capacity again as the last step of the action, so that the
      // answer is never left unread or stale.
      capacityMode = 'exhausted'
      const readsBeforeReselect = capacityRequests
      await page.getByRole('button', { name: 'Use environment' }).click()
      await expect.poll(() => capacityRequests).toBe(readsBeforeReselect + 1)
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Add capacity in the Power Platform admin center, turn on pay-as-you-go, or choose another environment.')

      // A read that fails leaves no earlier answer behind, says why, and does not block.
      capacityMode = 'error'
      await page.getByRole('button', { name: 'Check capacity' }).click()
      await uiExpect(page.getByRole('alert')).toContainText('The capacity could not be read.')
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo. Its Copilot Credit capacity has not been read.')
      expect((await checks())[5]).toBe('Not checked yet: Copilot Credit capacity. The capacity has not been read, so the service may refuse a run for lack of credits. Next: Select Check capacity.')
      await noOverflow('capacity unread')
      await expectNoAccessibilityViolations(page, `capacity unread at ${viewport.width}px`)

      // A read that is waiting keeps the buttons disabled, so that nothing queues behind it, and ends by itself after ten seconds.
      await page.clock.install()
      capacityMode = 'held'
      const abortedBefore = abortedCapacityReads
      await page.getByRole('button', { name: 'Check capacity' }).click()
      await uiExpect(page.getByRole('button', { name: 'Disconnect' })).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'Refresh' })).toBeDisabled()
      await uiExpect(page.getByRole('button', { name: 'Use environment' })).toBeDisabled()
      await page.clock.fastForward(10_000)
      await expect.poll(() => abortedCapacityReads).toBe(abortedBefore + 1)
      await uiExpect(page.getByRole('alert')).toContainText('The Copilot Credit capacity was not read in time.')
      await uiExpect(page.getByRole('button', { name: 'Disconnect' })).toBeEnabled()
      held.splice(0).forEach(release => release())

      // After a reconnect to the same environment, the answer of the earlier connection is not shown while the new read waits.
      capacityMode = 'exhausted'
      await page.getByRole('button', { name: 'Check capacity' }).click()
      await uiExpect(readiness.getByRole('status')).toContainText('Not ready yet: Add capacity')
      await page.getByRole('button', { name: 'Disconnect' }).click()
      // A sign-out that could not remove what the bridge remembered says so, and the page shows that the person is signed out all the same.
      if (disconnectMode === 'incomplete') await uiExpect(page.getByRole('alert')).toContainText('could not remove the sign-in that it remembered on this computer')
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Select Sign in to Copilot Studio and use your Microsoft work account.')
      if (disconnectMode === 'incomplete') {
        // When the state cannot be read after that sign-out, the page still must not keep showing the connection that is gone.
        status = { ...base, signedIn: true, account, environment: sandbox, environmentAllowed: true, onlineToolCount: tools, ready: true }
        await page.getByRole('button', { name: 'Refresh' }).click()
        await uiExpect(page.getByRole('button', { name: 'Disconnect' })).toBeEnabled()
        await uiExpect(page.getByText('Connected (Finance Demo)')).toBeVisible()
        statusReadable = false
        await page.getByRole('button', { name: 'Disconnect' }).click()
        await uiExpect(page.getByRole('alert')).toContainText('could not remove the sign-in that it remembered on this computer')
        await uiExpect(page.getByRole('button', { name: 'Sign in to Copilot Studio' })).toBeVisible()
        await uiExpect(page.getByText('Signed out', { exact: true })).toBeVisible()
        await uiExpect(page.getByRole('button', { name: 'Disconnect' })).toHaveCount(0)
        await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Select Sign in to Copilot Studio and use your Microsoft work account.')
        await noOverflow('signed out without a readable state')
        await expectNoAccessibilityViolations(page, `signed out without a readable state at ${viewport.width}px`)
        statusReadable = true
      }
      status = { ...base, signedIn: true, account, onlineToolCount: 0, ready: false }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await environment.selectOption('sbx-1')
      capacityMode = 'held'
      await page.getByRole('button', { name: 'Use environment' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo. Its Copilot Credit capacity has not been read.')
      held.splice(0).forEach(release => release())
      await uiExpect(readiness.getByRole('status')).toHaveText('Connected to Finance Demo.')
      capacityMode = 'known'

      // No tools online: the list says what is wrong and what to do.
      tools = 0
      status = { ...status, onlineToolCount: 0, ready: false }
      await page.getByRole('button', { name: 'Refresh' }).click()
      await uiExpect(readiness.getByRole('status')).toHaveText('Not ready yet: Check that you can make agents in this environment, then select Refresh.')
      expect((await checks())[3]).toBe('Needs attention: Copilot Studio tools online. No Copilot Studio tools are online in this environment. Next: Check that you can make agents in this environment, then select Refresh.')
      await noOverflow('no tools')
      await expectNoAccessibilityViolations(page, `no tools at ${viewport.width}px`)
      await page.screenshot({ path: join(artifacts, `needs-attention-${viewport.width}.png`) })

      // A selection whose answer arrives after the panel has gone starts nothing: no read of the capacity, and no change to the page.
      tools = 12
      capacityMode = 'known'
      let answerSelection!: () => void
      selectionAnswer = new Promise<void>(resolve => { answerSelection = resolve })
      const answeredBefore = selectionsAnswered
      const readsBeforeUnmount = capacityRequests
      await page.getByRole('button', { name: 'Use environment' }).click()
      await uiExpect(page.getByRole('button', { name: 'Disconnect' })).toBeDisabled()
      await page.evaluate(() => (window as unknown as { unmountPanel: () => void }).unmountPanel())
      answerSelection()
      selectionAnswer = undefined
      await expect.poll(() => selectionsAnswered).toBe(answeredBefore + 1)
      // Nothing can be waited for that is not going to happen, so give a late request time to show itself.
      await page.waitForTimeout(500)
      expect(capacityRequests).toBe(readsBeforeUnmount)
      await context.close()
    }
    expect(errors).toEqual([])
    expect(forbidden).toEqual([])
  } finally {
    await browser.close()
    await frontendServer.close()
  }
}, 180_000)
