import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import type { ProvisioningOperation } from './provisioning-client'
import type { StudioConnectionStatus, StudioEnvironment } from './studio-mcp-client'
import { expectNoAccessibilityViolations } from './test-accessibility'

const sandbox: StudioEnvironment = { id: 'sbx-1', name: 'Finance Demo', type: 'Sandbox', location: 'unitedstates' }
const created: StudioEnvironment = { id: 'new-1', name: 'Composer Sandbox', type: 'Sandbox', location: 'unitedstates' }
const PLAN_ID = '3f1d2c4b-5a6e-4f70-8a91-b2c3d4e5f607'
const PLAN_HASH = 'd'.repeat(64)

let status: StudioConnectionStatus = {
  transport: 'mcp', bridgeVersion: '1.0.4', ring: 'prod', signingIn: false, allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'],
  contractVerified: true, contractCapturedAt: '2026-12-16T20:15:32.631Z', checkedAt: '2026-12-20T07:53:13.337Z',
  signedIn: true, account: 'maker@example.test', environment: sandbox, environmentAllowed: true, onlineToolCount: 7, ready: true,
}
const TENANT = '00000000-0000-4000-8000-000000000001'
const OTHER_TENANT = '00000000-0000-4000-8000-0000000000bb'
// The key of a sign-in as the service makes it: anything that changes with the account and with its tenant, and says neither.
const keyOf = (account: string | undefined, tenant: string | undefined) => (account ? `key:${account}:${tenant ?? ''}` : undefined)
const PROFILE = '00000000-0000-4000-8000-0000000000a1'
const readyTool = { provider: 'pac', installed: true, version: '2.3.2+g3ca74c6', identity: { account: 'maker@example.test', tenantId: TENANT, objectId: PROFILE }, problems: [] as string[] }

// What the service says in the note of each state that the panel shows, as the service words it.
const notes = {
  submitting: 'The request is being sent to the provider.',
  submitted: 'The provider took the request, and the environment is being made. This takes a few minutes. Select Check now to look for it.',
  foundByName: 'An environment named "Composer Sandbox" is in the list of the account that is signed in. Environment names are not unique and the provider did not name this one, so the Composer cannot prove that it is the one that was just made. Check that it is yours before you use it.',
  foundById: 'The environment "Composer Sandbox" is in the list of the account that is signed in, and it is the one that the provider named. Select it in the list.',
  ambiguous: 'The list has an environment named "Composer Sandbox" that the Composer cannot tell from the one that was made: there is more than one, its type is not the requested one, or it is not the one that the provider named. Check them in the list and in the Power Platform admin center.',
  stopped: 'You stopped waiting for "Composer Sandbox". The Composer did not find it and has not sent the request again, and it cannot say whether the environment is being made. Look for it in the Power Platform admin center and in the list before you try again.',
} as const

const operationOf = (state: ProvisioningOperation['state'], note: string, extra: Partial<ProvisioningOperation> = {}): ProvisioningOperation => ({
  id: 'operation-1', planHash: PLAN_HASH, provider: 'pac', request: { name: 'Composer Sandbox', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' },
  providerIdentity: { account: 'maker@example.test', tenantId: TENANT }, composerIdentity: { account: 'maker@example.test', tenantId: TENANT }, hintEnvironmentIds: [],
  state, startedAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-20T12:00:05.000Z', note,
  ...extra,
})
const planOf = (blockers: string[] = [], requestedName = 'Composer Sandbox') => ({
  planId: PLAN_ID, planHash: PLAN_HASH,
  plan: {
    provider: 'pac', providerIdentity: { account: blockers.length ? 'someone.else@example.test' : 'maker@example.test', tenantId: TENANT, objectId: PROFILE },
    composerIdentity: { account: 'maker@example.test', tenantId: TENANT },
    request: { name: requestedName, type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' }, blockers,
    notes: ['A Sandbox environment with a Dataverse database needs a license that allows it, at least 1 GB of free database capacity in the tenant, and a tenant policy that allows it. The service checks these, and a refusal is shown as it is.', 'The request is sent once. It is never sent again on its own, and nothing is deleted or changed in any other environment.'],
    cost: 'Not known. The provider does not say what an environment costs. A Sandbox or Developer environment uses Dataverse database capacity of the tenant.',
    issuedAt: '2026-12-20T12:00:00.000Z', expiresAt: '2026-12-20T12:10:00.000Z',
  },
})

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('creates an environment only from a reviewed plan that is confirmed by typing its name, finds it when asked, and keeps the person\'s place, on desktop and mobile', async () => {
  const virtualId = '\0provisioning-harness'
  const results = fileURLToPath(new URL('../../test-results/provisioning/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'run-'))
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), logLevel: 'error', cacheDir: join(artifacts, 'vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [react(), {
      name: 'isolated-provisioning-harness',
      resolveId(id) { if (id === 'virtual:provisioning-harness') return virtualId },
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
          if (request.url?.split('?')[0] !== '/__provisioning.html') { next(); return }
          void server.transformIndexHtml('/__provisioning.html', '<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Isolated Copilot Studio panel</title></head><body><main><h1>Process Blueprint Composer</h1><h2>Workflows</h2><h3>Copilot Studio</h3><div id="root"></div></main><script type="module" src="/@id/virtual:provisioning-harness"></script></body></html>')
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
      let tool: typeof readyTool = { ...readyTool, installed: false, version: undefined as never, identity: undefined as never, problems: ['The Power Platform CLI (pac) is not installed, or it is not on the PATH. Install it with "dotnet tool install --global Microsoft.PowerApps.CLI.Tool", then restart the API.'] }
      let enabled = true
      let composerAccount: string | undefined = 'maker@example.test'
      let composerTenant: string | undefined = TENANT
      // The key of the sign-in that the status of the connection shows. It follows the sign-in that the service reads unless a test sets what the page was told.
      let shownKeyOverride: { key: string | undefined } | undefined
      const shownKey = () => (shownKeyOverride ? shownKeyOverride.key : keyOf(composerAccount, composerTenant))
      let listedOperations: ProvisioningOperation[] = []
      let environments: StudioEnvironment[] = [sandbox]
      let overviewReads = 0
      let environmentReads = 0
      let planAnswer: { status: number; json: unknown } = { status: 200, json: planOf() }
      // While it is set the answer to a request for a plan waits for it, so that a test can act while the plan is being made.
      let planGate: Promise<void> | undefined
      let createAnswer: { status: number; json: unknown } = { status: 202, json: operationOf('submitted', notes.submitted) }
      let operationAnswer: ProvisioningOperation = operationOf('submitted', notes.submitted)
      let stopAnswer: { status: number; json: unknown } = { status: 200, json: operationOf('uncertain', notes.stopped) }
      // While it is set the answer to a request to stop waiting waits for it, so that a test can act while the request is sent.
      let stopGate: Promise<void> | undefined
      // While it is set the status of the connection that the page asks for waits for it, as a status that is slow to be read does.
      let statusGate: Promise<void> | undefined
      // While it is set a look for the environment is answered with it, as a service that fails would answer.
      let operationFailure: { status: number; json: unknown } | undefined
      // While it is set the service cannot be read, as when it is busy or its connection has dropped.
      let overviewFailure: { status: number; json: unknown } | undefined
      // While it is set the answer to a request that confirms a plan waits for it, as the service does while it sends the request, and then does not arrive.
      let createGate: Promise<void> | undefined
      let createFailure: 'lost' | undefined
      let abortedCreates = 0
      const stopBodies: unknown[] = []
      const planBodies: unknown[] = []
      const createBodies: unknown[] = []
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.routeWebSocket('**/*', socket => socket.close())
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      // A page that ends a request itself, which is not the same as a connection that fails.
      page.on('requestfailed', request => { if (new URL(request.url()).pathname === '/api/studio/provisioning/create' && request.failure()?.errorText === 'net::ERR_ABORTED') abortedCreates += 1 })
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== frontend) { forbidden.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
        if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio/connection') { await statusGate; await route.fulfill({ json: { ...status, ...(shownKey() ? { signInKey: shownKey() } : {}) } }); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio/connection/environments') { environmentReads += 1; await route.fulfill({ json: { environments } }); return }
        if (request.method() === 'GET' && url.pathname === '/api/studio/provisioning') {
          overviewReads += 1
          if (overviewFailure) { await route.fulfill(overviewFailure); return }
          await route.fulfill({
            json: {
              enabled, provider: 'pac', types: enabled ? ['Sandbox', 'Developer'] : [], regions: ['unitedstates', 'canada', 'europe'], defaults: { type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' },
              readiness: tool, ...(composerAccount ? { composerAccount, composerSignInKey: keyOf(composerAccount, composerTenant) } : {}), ...(composerTenant ? { composerTenantId: composerTenant } : {}), operations: listedOperations,
            },
          })
          return
        }
        if (request.method() === 'POST' && url.pathname === '/api/studio/provisioning/plan') { planBodies.push(request.postDataJSON()); await planGate; await route.fulfill(planAnswer); return }
        if (request.method() === 'POST' && url.pathname === '/api/studio/provisioning/create') {
          createBodies.push(request.postDataJSON())
          await createGate
          if (createFailure === 'lost') { await route.abort('failed'); return }
          // A page that has gone, or that ended the request, has nothing to receive the answer.
          await route.fulfill(createAnswer).catch(() => undefined)
          return
        }
        if (request.method() === 'GET' && url.pathname === '/api/studio/provisioning/operations/operation-1') { await route.fulfill(operationFailure ?? { json: operationAnswer }); return }
        if (request.method() === 'POST' && url.pathname === '/api/studio/provisioning/operations/operation-1/stop') { stopBodies.push(request.postDataJSON()); await stopGate; await route.fulfill(stopAnswer); return }
        forbidden.push(`${request.method()} ${url.pathname}`)
        await route.fulfill({ status: 404, json: { code: 'NOT_MOCKED', error: 'Not mocked.' } })
      })
      await page.goto(`${frontend}/__provisioning.html`)
      const summary = page.locator('summary', { hasText: 'Create a new Sandbox or Developer environment' })
      const name = page.getByLabel('Name', { exact: true })
      const review = page.getByRole('button', { name: 'Review the plan', exact: true })
      const confirm = page.getByLabel(/^Type .* to confirm$/)
      const createButton = page.getByRole('button', { name: 'Create the environment', exact: true })
      const checkAgain = page.getByRole('button', { name: 'Check again', exact: true })
      const checkNow = page.getByRole('button', { name: 'Check now', exact: true })
      const stopWaiting = page.getByRole('button', { name: 'Stop waiting', exact: true })
      const planHeading = page.getByRole('heading', { name: 'Review this plan' })
      const requestHeading = page.getByRole('heading', { name: 'Composer Sandbox' })
      const section = page.locator('.studio-provisioning')
      // Copilot Studio is signed in as another account or in another tenant, and the page is told by the Refresh of its own connection, as it is
      // when a person selects it.
      const signInBecomes = async (account: string | undefined, tenant: string | undefined) => {
        composerAccount = account
        composerTenant = tenant
        const told = page.waitForResponse(response => new URL(response.url()).pathname === '/api/studio/connection' && response.request().method() === 'GET')
        await page.getByRole('button', { name: 'Refresh', exact: true }).click()
        await told
      }
      const noOverflow = async (label: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} does not scroll sideways at ${viewport.width}px`).toBe(true)
        expect(await section.evaluate(root => [root, ...root.querySelectorAll<HTMLElement>('*')]
          .filter(element => element.scrollWidth - element.clientWidth > 1 && !(element instanceof HTMLSelectElement) && !element.classList.contains('studio-provisioning-output'))
          .map(element => `${element.tagName}.${element.className}:${element.scrollWidth - element.clientWidth}`)), `${label} fits its section at ${viewport.width}px`).toEqual([])
      }

      // Nothing reads the Power Platform CLI until a person opens the section.
      await uiExpect(summary).toBeVisible()
      expect(overviewReads).toBe(0)
      await summary.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'is not installed' })).toBeVisible()
      expect(overviewReads).toBe(1)
      await uiExpect(name).toHaveCount(0)
      // Opening the section did not take the focus from the control that opened it.
      await uiExpect(summary).toBeFocused()
      await noOverflow('a tool that is not installed')
      await expectNoAccessibilityViolations(page, `a tool that is not installed at ${viewport.width}px`)

      // A tool that acts as another account is said to, in words that say what to do, and the plan then cannot be confirmed.
      tool = { ...readyTool, identity: { account: 'someone.else@example.test', tenantId: TENANT, objectId: PROFILE } }
      await checkAgain.click()
      await uiExpect(page.getByText('An environment made as one account may not be visible to the other')).toContainText('sign the CLI in as maker@example.test')
      // The button that was used is disabled while the tool is read, and the focus is where it was when it ends.
      await uiExpect(checkAgain).toBeFocused()
      await noOverflow('a tool that acts as another account')
      // The same account name in another tenant, as a guest account has, is not the account that is signed in either.
      tool = { ...readyTool, identity: { account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-0000000000bb', objectId: PROFILE } }
      await checkAgain.click()
      await uiExpect(page.locator('.studio-provisioning-tool')).toContainText(`You are signed in to Copilot Studio in tenant ${TENANT}`)
      await uiExpect(page.getByText('That is the account that you signed in to Copilot Studio with.')).toHaveCount(0)
      await noOverflow('a tool that acts in another tenant')

      // The panel does not say that the CLI acts as the account of the Copilot Studio sign-in when it does not know which account that is.
      tool = readyTool
      composerAccount = undefined
      await checkAgain.click()
      await uiExpect(page.locator('.studio-provisioning-tool')).toContainText('could not read which account you are signed in to Copilot Studio with')
      await uiExpect(page.locator('.studio-provisioning-tool')).toContainText(`acts as maker@example.test in tenant ${TENANT}`)
      await uiExpect(page.getByText('That is the account that you signed in to Copilot Studio with.')).toHaveCount(0)
      await uiExpect(page.getByText('You are signed in to Copilot Studio as')).toHaveCount(0)
      await noOverflow('an account of the sign-in that is not known')
      await expectNoAccessibilityViolations(page, `an account of the sign-in that is not known at ${viewport.width}px`)

      // Once it is installed and signed in as the same account, the form is offered.
      composerAccount = 'maker@example.test'
      await checkAgain.click()
      await uiExpect(page.getByText('That is the account that you signed in to Copilot Studio with.')).toBeVisible()
      await uiExpect(page.locator('.studio-provisioning-tool')).toContainText(`acts as maker@example.test in tenant ${TENANT}`)
      await uiExpect(name).toBeVisible()
      await uiExpect(page.getByLabel('Type', { exact: true })).toHaveValue('Sandbox')
      await uiExpect(page.getByLabel('Region', { exact: true })).toHaveValue('unitedstates')
      await uiExpect(page.getByLabel('Currency', { exact: true })).toHaveValue('USD')
      await uiExpect(page.getByLabel('Language', { exact: true })).toHaveValue('English')
      await noOverflow('the form')
      await expectNoAccessibilityViolations(page, `the form at ${viewport.width}px`)
      await page.screenshot({ path: join(artifacts, `form-${viewport.width}.png`), fullPage: true })

      // A request that does not pass its schema says what is wrong with each field, and sends nothing.
      await name.fill('ab')
      await review.click()
      await uiExpect(page.locator('#provisioning-name-problem')).toBeVisible()
      await uiExpect(name).toHaveAttribute('aria-invalid', 'true')
      await uiExpect(name).toHaveAccessibleDescription(/.+/)
      expect(planBodies).toEqual([])

      // A plan that cannot be made says why, and the focus returns to the button that asked for it, which was disabled while it was asked for.
      planAnswer = { status: 409, json: { code: 'STUDIO_SIGNIN_REQUIRED', error: 'Sign in to Copilot Studio, then review the plan again.' } }
      await name.fill('Composer Sandbox')
      await review.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Sign in to Copilot Studio, then review the plan again.' })).toBeVisible()
      await uiExpect(review).toBeFocused()
      await uiExpect(planHeading).toHaveCount(0)
      planAnswer = { status: 200, json: planOf() }

      // A plan is reviewed, and cannot be confirmed with anything but the exact name. The form is replaced by the plan, so the focus is put on
      // the plan's heading, which tells a person who cannot see the page that the plan is there and where it starts.
      await name.fill('Composer Sandbox')
      await review.click()
      await uiExpect(planHeading).toBeVisible()
      await uiExpect(planHeading).toBeFocused()
      // The focus moved to the plan, which says that it is there, so the words are not said as well.
      await uiExpect(page.getByRole('status').filter({ hasText: 'The plan is ready to review.' })).toHaveCount(0)
      const requested = { name: 'Composer Sandbox', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' }
      // The request that could not be made, and the one that was.
      expect(planBodies).toEqual([requested, requested])
      await uiExpect(page.locator('.studio-provisioning-facts')).toContainText('Made asmaker@example.test')
      await uiExpect(page.locator('.studio-provisioning-facts')).toContainText(`Made in tenant${TENANT}`)
      await uiExpect(page.locator('.studio-provisioning-facts')).toContainText(`Copilot Studio tenant${TENANT}`)
      await uiExpect(page.locator('.studio-provisioning-facts')).toContainText('Not known. The provider does not say what an environment costs.')
      await uiExpect(page.locator('.studio-provisioning-notes')).toContainText('1 GB of free database capacity')
      await uiExpect(createButton).toBeDisabled()
      await confirm.fill('composer sandbox')
      await uiExpect(createButton).toBeDisabled()
      await confirm.fill('Composer Sandbox ')
      await uiExpect(createButton).toBeDisabled()
      await noOverflow('the plan')
      await expectNoAccessibilityViolations(page, `the plan at ${viewport.width}px`)
      await page.screenshot({ path: join(artifacts, `plan-${viewport.width}.png`), fullPage: true })

      // A person who moved on while the plan was being made keeps the focus where they put it, and a plan with a blocker offers no confirmation.
      await page.getByRole('button', { name: 'Change the request', exact: true }).click()
      await uiExpect(name).toBeFocused()
      planAnswer = { status: 200, json: planOf(['The tool that creates environments acts as someone.else@example.test, and the Composer is signed in to Copilot Studio as maker@example.test.']) }
      let releasePlan: () => void = () => undefined
      planGate = new Promise<void>(resolve => { releasePlan = resolve })
      await review.click()
      await uiExpect(review).toBeDisabled()
      await page.evaluate(() => {
        const elsewhere = document.createElement('input')
        elsewhere.id = 'elsewhere'
        elsewhere.setAttribute('aria-label', 'Elsewhere')
        document.body.append(elsewhere)
        elsewhere.focus()
      })
      planGate = undefined
      releasePlan()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'This plan cannot be confirmed yet.' })).toContainText('acts as someone.else@example.test')
      await uiExpect(page.locator('#elsewhere')).toBeFocused()
      await page.evaluate(() => document.getElementById('elsewhere')?.remove())
      await uiExpect(confirm).toHaveCount(0)
      await uiExpect(createButton).toHaveCount(0)
      await expectNoAccessibilityViolations(page, `a plan with a blocker at ${viewport.width}px`)
      // Asked for again with the focus on the page, the plan's heading gets it, whether the plan has a blocker or not.
      await page.getByRole('button', { name: 'Change the request', exact: true }).click()
      await uiExpect(name).toBeFocused()
      await review.click()
      await uiExpect(planHeading).toBeFocused()
      await page.getByRole('button', { name: 'Change the request', exact: true }).click()
      await uiExpect(name).toBeFocused()

      // The same for a plan that can be confirmed: the focus stays where the person put it, and since nothing on the page speaks for the plan, a
      // region that was on the page before it says that the plan is there.
      planAnswer = { status: 200, json: planOf() }
      planGate = new Promise<void>(resolve => { releasePlan = resolve })
      await review.click()
      await uiExpect(review).toBeDisabled()
      await page.evaluate(() => {
        const elsewhere = document.createElement('input')
        elsewhere.id = 'elsewhere'
        elsewhere.setAttribute('aria-label', 'Elsewhere')
        document.body.append(elsewhere)
        elsewhere.focus()
      })
      planGate = undefined
      releasePlan()
      await uiExpect(planHeading).toBeVisible()
      await uiExpect(page.locator('#elsewhere')).toBeFocused()
      await uiExpect(page.getByRole('status').filter({ hasText: 'The plan is ready to review.' })).toHaveText('The plan is ready to review.')
      await page.evaluate(() => document.getElementById('elsewhere')?.remove())
      // The words do not stay behind when the person goes on, so that they are said again the next time.
      await page.getByRole('button', { name: 'Change the request', exact: true }).click()
      await uiExpect(name).toBeFocused()
      await uiExpect(page.getByRole('status').filter({ hasText: 'The plan is ready to review.' })).toHaveCount(0)

      // A request that the service turns away while another is handled keeps the plan, which was not spent, and the focus returns to the button.
      planAnswer = { status: 200, json: planOf() }
      createAnswer = { status: 409, json: { code: 'PROVISIONING_BUSY', error: 'An environment is already being created. Wait for it to finish, then try again.' } }
      await review.click()
      await confirm.fill('Composer Sandbox')
      await createButton.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'An environment is already being created.' })).toBeVisible()
      await uiExpect(planHeading).toBeVisible()
      await uiExpect(createButton).toBeFocused()
      // The same when what is waited for is a request that this page was not told of: it is read and shown, and the plan, which was not spent, waits.
      listedOperations = [operationOf('submitted', notes.submitted)]
      await createButton.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()
      await uiExpect(planHeading).toBeVisible()
      await uiExpect(createButton).toBeDisabled()
      await uiExpect(requestHeading).toBeFocused()
      listedOperations = []
      await checkAgain.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toHaveCount(0)
      await uiExpect(createButton).toBeEnabled()
      // A plan that has expired by the time it is confirmed is dropped, and a new one has to be reviewed. The message is where the focus goes, so that it is read.
      createAnswer = { status: 409, json: { code: 'PROVISIONING_PLAN_EXPIRED', error: 'This plan has expired, or it was used already. Review a new plan before creating.' } }
      await createButton.click()
      const expired = page.getByRole('alert').filter({ hasText: 'This plan has expired' })
      await uiExpect(expired).toBeVisible()
      await uiExpect(expired).toBeFocused()
      await uiExpect(planHeading).toHaveCount(0)
      await uiExpect(name).toBeVisible()
      const confirmation = { planId: PLAN_ID, planHash: PLAN_HASH, confirmName: 'Composer Sandbox' }
      // The ones that were turned away while another request was handled, and the one that was too late.
      expect(createBodies).toEqual([confirmation, confirmation, confirmation])

      // A plan that was reviewed cannot be confirmed while a request is waited for, which another page may have sent. The plan is kept, the button
      // says why it waits through the notice that is on the page, and nothing is sent. It can be confirmed again when that request is settled.
      await review.click()
      await confirm.fill('Composer Sandbox')
      await uiExpect(createButton).toBeEnabled()
      listedOperations = [operationOf('submitted', notes.submitted)]
      await checkAgain.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()
      await uiExpect(planHeading).toBeVisible()
      await uiExpect(createButton).toBeDisabled()
      await uiExpect(createButton).toHaveAccessibleDescription(/A request to create an environment is open/)
      expect(createBodies).toHaveLength(3)
      listedOperations = [operationOf('uncertain', notes.stopped)]
      await checkAgain.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Outcome not known' })).toBeVisible()
      await uiExpect(createButton).toBeEnabled()
      listedOperations = []
      await checkAgain.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Outcome not known' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Change the request', exact: true }).click()
      await uiExpect(name).toBeFocused()

      // A plan that was reviewed is dropped when reading the service again shows that it can no longer be confirmed, and what was typed in the
      // form is kept. Here the tool acts as another account, as it does when a person switches its profile, and the message is where the focus goes.
      await review.click()
      await confirm.fill('Composer Sandbox')
      await uiExpect(createButton).toBeEnabled()
      tool = { ...readyTool, identity: { account: 'someone.else@example.test', tenantId: TENANT, objectId: PROFILE } }
      await checkAgain.click()
      const dropped = page.getByRole('alert').filter({ hasText: 'The plan was dropped' })
      await uiExpect(dropped).toBeVisible()
      await uiExpect(dropped).toBeFocused()
      await uiExpect(planHeading).toHaveCount(0)
      await uiExpect(createButton).toHaveCount(0)
      await uiExpect(name).toHaveValue('Composer Sandbox')
      await expectNoAccessibilityViolations(page, `a plan that was dropped at ${viewport.width}px`)
      tool = readyTool
      await checkAgain.click()
      await uiExpect(dropped).toHaveCount(0)
      // Another profile of the same account in the same tenant is another identity too: the service tells them apart, and so does the reading.
      await review.click()
      await confirm.fill('Composer Sandbox')
      await uiExpect(createButton).toBeEnabled()
      tool = { ...readyTool, identity: { ...readyTool.identity, objectId: '00000000-0000-4000-8000-0000000000a2' } }
      await checkAgain.click()
      await uiExpect(dropped).toBeVisible()
      await uiExpect(planHeading).toHaveCount(0)
      tool = readyTool
      await checkAgain.click()
      await uiExpect(dropped).toHaveCount(0)
      // The same when creating is turned off meanwhile, and then there is nothing to ask for either.
      await review.click()
      await confirm.fill('Composer Sandbox')
      enabled = false
      await checkAgain.click()
      await uiExpect(dropped).toBeVisible()
      await uiExpect(page.locator('p.studio-mcp-hint', { hasText: 'is turned off' })).toBeVisible()
      await uiExpect(planHeading).toHaveCount(0)
      await uiExpect(createButton).toHaveCount(0)
      await uiExpect(name).toHaveCount(0)
      // When the service only says so with the confirmation, the plan is not kept to be sent again, and the section turns to what it says.
      enabled = true
      await page.reload()
      await summary.click()
      await name.fill('Composer Sandbox')
      await review.click()
      await confirm.fill('Composer Sandbox')
      createAnswer = { status: 403, json: { code: 'PROVISIONING_DISABLED', error: 'Creating environments from the Composer is turned off. An administrator can turn it on with PBC_PROVISIONING_TYPES.' } }
      await createButton.click()
      const switchedOff = page.getByRole('alert').filter({ hasText: 'An administrator can turn it on' })
      await uiExpect(switchedOff).toBeVisible()
      await uiExpect(switchedOff).toBeFocused()
      await uiExpect(page.locator('p.studio-mcp-hint', { hasText: 'is turned off' })).toBeVisible()
      await uiExpect(planHeading).toHaveCount(0)
      await uiExpect(createButton).toHaveCount(0)
      await uiExpect(name).toHaveCount(0)
      // The same when it is the plan that the service turns away.
      await page.reload()
      await summary.click()
      await name.fill('Composer Sandbox')
      planAnswer = { status: 403, json: { code: 'PROVISIONING_DISABLED', error: 'Creating environments from the Composer is turned off. An administrator can turn it on with PBC_PROVISIONING_TYPES.' } }
      await review.click()
      await uiExpect(switchedOff).toBeFocused()
      await uiExpect(page.locator('p.studio-mcp-hint', { hasText: 'is turned off' })).toBeVisible()
      await uiExpect(name).toHaveCount(0)
      planAnswer = { status: 200, json: planOf() }
      await page.reload()
      await summary.click()
      await name.fill('Composer Sandbox')

      // Confirmed with the exact name, it is sent once, and the request is waited for. Nothing looks for the environment on its own, and the
      // focus is on the request, which is announced as a status.
      createAnswer = { status: 202, json: operationOf('submitted', notes.submitted) }
      await review.click()
      await confirm.fill('Composer Sandbox')
      await uiExpect(createButton).toBeEnabled()
      await createButton.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toContainText('Select Check now to look for it.')
      await uiExpect(requestHeading).toBeFocused()
      await uiExpect(page.locator('.studio-provisioning-state')).toHaveAttribute('role', 'status')
      expect(createBodies).toHaveLength(5)
      await uiExpect(planHeading).toHaveCount(0)
      await uiExpect(name).toHaveCount(0)
      await uiExpect(page.getByText(/^A request to create an environment is open/)).toBeVisible()
      await noOverflow('a request that is waited for')
      await expectNoAccessibilityViolations(page, `a request that is waited for at ${viewport.width}px`)

      // A check that fails says so, and the focus returns to the button, with no time for a check that was not made. A request to stop
      // waiting that fails says so as well, and the request is still waited for.
      operationFailure = { status: 502, json: { code: 'STUDIO_CALL_FAILED', error: 'The list of environments could not be read.' } }
      await checkNow.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'The list of environments could not be read.' })).toBeVisible()
      await uiExpect(checkNow).toBeFocused()
      await uiExpect(page.getByText(/^You last asked at /)).toHaveCount(0)
      operationFailure = undefined
      stopAnswer = { status: 409, json: { code: 'INTERNAL_ERROR', error: 'Waiting could not be stopped.' } }
      await stopWaiting.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Waiting could not be stopped.' })).toBeVisible()
      await uiExpect(stopWaiting).toBeFocused()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()

      // A request that is waited for can be stopped. That says that the outcome is not known, sends nothing, and lets another request be made.
      stopAnswer = { status: 200, json: operationOf('uncertain', notes.stopped) }
      await stopWaiting.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Outcome not known' })).toContainText('You stopped waiting')
      // The buttons are gone, and the focus is on the request that they were about.
      await uiExpect(requestHeading).toBeFocused()
      // The one that failed, and the one that was served. Both were empty requests.
      expect(stopBodies).toEqual([{}, {}])
      await uiExpect(checkNow).toHaveCount(0)
      await uiExpect(stopWaiting).toHaveCount(0)
      await uiExpect(name).toBeVisible()
      await noOverflow('a request that was stopped')
      await expectNoAccessibilityViolations(page, `a request that was stopped at ${viewport.width}px`)
      createAnswer = { status: 202, json: operationOf('submitted', notes.submitted) }
      await review.click()
      await confirm.fill('Composer Sandbox')
      await createButton.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()
      expect(createBodies).toHaveLength(6)

      // Checking reads the list when asked, and nothing else does. When it finds nothing new the focus stays on the button, and the time that
      // it was asked is said, so that a check that changed nothing is still a check that a person can tell was made. It does not say that the
      // list was read then, because the service reads it at most every few seconds and answers from what it has read when it is asked sooner.
      const readsBefore = environmentReads
      await checkNow.click()
      await uiExpect(page.getByText(/^You last asked at /)).toBeVisible()
      await uiExpect(page.getByText('Waiting for the environment', { exact: true })).toBeVisible()
      await uiExpect(checkNow).toBeFocused()
      expect(environmentReads).toBe(readsBefore)

      // An answer that cannot tell which environment is the new one does not say that there are several: it may be one that does not fit.
      operationAnswer = operationOf('ambiguous', notes.ambiguous)
      await checkNow.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Could not identify the environment' })).toContainText('cannot tell from the one that was made')
      await uiExpect(page.getByText('More than one found')).toHaveCount(0)
      await uiExpect(requestHeading).toBeFocused()
      await uiExpect(name).toBeVisible()
      await noOverflow('an answer that cannot identify the environment')
      await expectNoAccessibilityViolations(page, `an answer that cannot identify the environment at ${viewport.width}px`)
      createAnswer = { status: 202, json: operationOf('submitted', notes.submitted) }
      await review.click()
      await confirm.fill('Composer Sandbox')
      await createButton.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()
      expect(createBodies).toHaveLength(7)

      // When the environment is there the list of environments is read again, so it can be selected. An environment that was only found by its
      // name is not shown as available, and the card says why. The check button is gone, and the focus is on the request.
      operationAnswer = operationOf('available', notes.foundByName, { environmentId: created.id, correlation: 'name' })
      environments = [sandbox, created]
      await checkNow.click()
      await uiExpect(page.getByText('Found by name', { exact: true })).toBeVisible()
      await uiExpect(page.getByText('Available', { exact: true })).toHaveCount(0)
      await uiExpect(page.getByRole('status').filter({ hasText: 'the Composer cannot prove that it is the one that was just made' })).toBeVisible()
      await uiExpect(requestHeading).toBeFocused()
      await expect.poll(() => environmentReads).toBeGreaterThan(readsBefore)
      await uiExpect(page.getByLabel('Target environment (non-production only)').locator('option', { hasText: 'Composer Sandbox' })).toHaveCount(1)
      await uiExpect(name).toBeVisible()
      await noOverflow('an environment that was found by its name')
      await expectNoAccessibilityViolations(page, `an environment that was found by its name at ${viewport.width}px`)
      await page.screenshot({ path: join(artifacts, `available-${viewport.width}.png`), fullPage: true })

      // An environment that the provider named is available, with nothing in its note to doubt.
      listedOperations = [operationOf('available', notes.foundById, { environmentId: created.id, correlation: 'id' })]
      await page.reload()
      await summary.click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()
      await uiExpect(page.getByText('Found by name')).toHaveCount(0)
      await uiExpect(page.getByRole('status').filter({ hasText: 'it is the one that the provider named' })).toBeVisible()

      // A request that was still being sent when the section was opened is not hidden behind that answer: the form stays away, because the
      // service does not take another request, and its state can be read again, which is cheap and reads nothing from Copilot Studio.
      listedOperations = [operationOf('submitting', notes.submitting)]
      await page.reload()
      await summary.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Sending the request' })).toContainText('The request is being sent to the provider.')
      await uiExpect(name).toHaveCount(0)
      const refreshState = page.getByRole('button', { name: 'Refresh the state', exact: true })
      await uiExpect(refreshState).toBeVisible()
      await uiExpect(checkNow).toHaveCount(0)
      await uiExpect(stopWaiting).toHaveCount(0)
      await noOverflow('a request that is being sent')
      await expectNoAccessibilityViolations(page, `a request that is being sent at ${viewport.width}px`)
      // The service has finished sending it, so it can be waited for, checked and stopped.
      operationAnswer = operationOf('submitted', notes.submitted)
      await refreshState.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()
      await uiExpect(checkNow).toBeFocused()
      await uiExpect(stopWaiting).toBeVisible()
      await uiExpect(refreshState).toHaveCount(0)
      await uiExpect(page.getByText(/^You last asked at /)).toBeVisible()
      // The overview can move a request on as well, without asking for the request itself: it said that it was being sent when this page was
      // opened, and it says that it has been sent now.
      listedOperations = [operationOf('submitting', notes.submitting)]
      await page.reload()
      await summary.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Sending the request' })).toBeVisible()
      listedOperations = [operationOf('submitted', notes.submitted)]
      await checkAgain.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()
      await uiExpect(checkNow).toBeVisible()
      await uiExpect(stopWaiting).toBeVisible()
      await uiExpect(refreshState).toHaveCount(0)
      await uiExpect(checkAgain).toBeFocused()
      // Another page stopped waiting for it. Reading the service again brings the request that is shown up to date, by its id, and offers the form.
      listedOperations = [operationOf('uncertain', notes.stopped)]
      await checkAgain.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Outcome not known' })).toContainText('You stopped waiting')
      await uiExpect(name).toBeVisible()
      await uiExpect(checkNow).toHaveCount(0)
      await uiExpect(checkAgain).toBeFocused()

      // The overview can also be what says that the environment is there, for a request that another page found, and the list of environments
      // is read again then as well, so that the environment can be selected.
      const readsBeforeOverview = environmentReads
      listedOperations = [operationOf('available', notes.foundById, { environmentId: created.id, correlation: 'id' })]
      await checkAgain.click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()
      await expect.poll(() => environmentReads).toBeGreaterThan(readsBeforeOverview)

      // The sign-in that Copilot Studio has now is not the one that the request was made under, so the environment that was found is not offered:
      // it is probably not in the list. The card says under which sign-in the request was made, and the sign-in that it has now.
      await uiExpect(page.getByText(`while Copilot Studio was signed in as maker@example.test in tenant ${TENANT}`)).toBeVisible()
      composerAccount = 'someone.else@example.test'
      await page.reload()
      await summary.click()
      await uiExpect(page.getByText('Found under another sign-in', { exact: true })).toBeVisible()
      await uiExpect(page.getByText('Available', { exact: true })).toHaveCount(0)
      await uiExpect(page.getByRole('status').filter({ hasText: 'probably not in your list' })).toContainText('Copilot Studio is signed in as someone.else@example.test')
      await uiExpect(page.getByRole('button', { name: 'Refresh the environment list', exact: true })).toHaveCount(0)
      await uiExpect(page.getByText('Select it in the list.')).toHaveCount(0)
      await noOverflow('a request that was found under another sign-in')
      await expectNoAccessibilityViolations(page, `a request that was found under another sign-in at ${viewport.width}px`)
      // Back under the sign-in that made it, the request is found as it was, and the list is read again so that the environment can be selected.
      // It would have been read when the page was opened, if the sign-in had not mattered. Another tenant is as much another sign-in as another account.
      const readsBeforeBack = environmentReads
      await signInBecomes('maker@example.test', TENANT)
      await checkAgain.click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()
      await expect.poll(() => environmentReads).toBeGreaterThan(readsBeforeBack)
      await signInBecomes('maker@example.test', '00000000-0000-4000-8000-000000000002')
      await checkAgain.click()
      await uiExpect(page.getByText('Found under another sign-in', { exact: true })).toBeVisible()
      await uiExpect(page.getByRole('status').filter({ hasText: 'probably not in your list' })).toContainText('in tenant 00000000-0000-4000-8000-000000000002')
      // Back under the sign-in that made it once more, without the page being opened again: the list is read again, as it was not offered meanwhile.
      const readsBeforeReturn = environmentReads
      await signInBecomes('maker@example.test', TENANT)
      await checkAgain.click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()
      await expect.poll(() => environmentReads).toBeGreaterThan(readsBeforeReturn)
      // A sign-in that cannot be read is not called the one that made the request: the environment is shown as found earlier, with what is not
      // known, and it is not offered, because it is not known to be in the list. The same when only its tenant cannot be read.
      composerAccount = undefined
      await checkAgain.click()
      await uiExpect(page.getByText('Found earlier', { exact: true })).toBeVisible()
      await uiExpect(page.getByText('Available', { exact: true })).toHaveCount(0)
      await uiExpect(page.getByText('Found under another sign-in')).toHaveCount(0)
      await uiExpect(page.getByRole('status').filter({ hasText: 'cannot confirm that it is in the list' })).toContainText('could not read the sign-in that Copilot Studio has now')
      await uiExpect(page.getByRole('button', { name: 'Refresh the environment list', exact: true })).toHaveCount(0)
      await uiExpect(page.getByText('Select it in the list.')).toHaveCount(0)
      await noOverflow('a request found when the sign-in cannot be read')
      await expectNoAccessibilityViolations(page, `a request found when the sign-in cannot be read at ${viewport.width}px`)
      await signInBecomes('maker@example.test', undefined)
      await checkAgain.click()
      await uiExpect(page.getByText('Found earlier', { exact: true })).toBeVisible()
      await uiExpect(page.locator('.studio-provisioning-tool')).toContainText('could not read the tenant of that sign-in')
      await uiExpect(page.getByText('That is the account that you signed in to Copilot Studio with.')).toHaveCount(0)
      // When the sign-in can be read again, and is the one that made the request, the list is read.
      await signInBecomes('maker@example.test', TENANT)
      const readsBeforeKnown = environmentReads
      await checkAgain.click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()
      await expect.poll(() => environmentReads).toBeGreaterThan(readsBeforeKnown)

      // The sign-in that Copilot Studio shows changed in another tab, and this page was told by its own Refresh, but what the section read is
      // from before. It does not go on saying that the environment is available or that the tool acts as the account that is signed in, and it
      // takes no request until it has read again.
      shownKeyOverride = { key: keyOf('someone.else@example.test', TENANT) }
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await uiExpect(page.getByText('Found earlier', { exact: true })).toBeVisible()
      await uiExpect(page.getByText('Available', { exact: true })).toHaveCount(0)
      await uiExpect(page.locator('.studio-provisioning-tool')).toContainText('is not the one that this was read under')
      await uiExpect(page.getByText('That is the account that you signed in to Copilot Studio with.')).toHaveCount(0)
      await uiExpect(page.getByRole('button', { name: 'Refresh the environment list', exact: true })).toHaveCount(0)
      await uiExpect(name).toHaveCount(0)
      await noOverflow('what was read before the sign-in changed')
      await expectNoAccessibilityViolations(page, `what was read before the sign-in changed at ${viewport.width}px`)
      composerAccount = 'someone.else@example.test'
      await checkAgain.click()
      await uiExpect(page.getByText('Found under another sign-in', { exact: true })).toBeVisible()
      shownKeyOverride = undefined
      await signInBecomes('maker@example.test', TENANT)
      await checkAgain.click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()

      // The same account name is signed in to another tenant, as a guest account is. The account that the status shows is the same, so only the
      // key of the sign-in tells that it is another sign-in, and what the section read is not claimed. When the page shows the sign-in that was
      // read again, it is claimed again, without reading it a second time.
      shownKeyOverride = { key: keyOf('maker@example.test', OTHER_TENANT) }
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await uiExpect(page.getByText('Found earlier', { exact: true })).toBeVisible()
      await uiExpect(page.getByText('Available', { exact: true })).toHaveCount(0)
      await uiExpect(page.locator('.studio-provisioning-tool')).toContainText('is not the one that this was read under')
      await uiExpect(name).toHaveCount(0)
      shownKeyOverride = undefined
      const readsWhileChanged = overviewReads
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()
      await uiExpect(page.locator('.studio-provisioning-tool')).not.toContainText('is not the one that this was read under')
      expect(overviewReads).toBe(readsWhileChanged)

      // The longest name that is valid has no place to break, and is neither pushed out of its card nor pushes the page wider than the screen: in
      // the plan, in the words that ask for it to be typed, and in the card of the request.
      const longName = `${'Sandbox'.repeat(14)}ab`
      listedOperations = []
      composerTenant = TENANT
      await page.reload()
      await summary.click()
      await name.fill(longName)
      planAnswer = { status: 200, json: planOf([], longName) }
      await review.click()
      await uiExpect(planHeading).toBeFocused()
      await uiExpect(page.getByLabel(/^Type .* to confirm$/)).toBeVisible()
      await noOverflow('a plan for a name of 100 characters')
      await page.getByLabel(/^Type .* to confirm$/).fill(longName)
      createAnswer = { status: 202, json: operationOf('submitted', notes.submitted, { request: { name: longName, type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' } }) }
      await createButton.click()
      await uiExpect(page.getByRole('heading', { name: longName })).toBeVisible()
      await noOverflow('a request for a name of 100 characters')
      await expectNoAccessibilityViolations(page, `a request for a name of 100 characters at ${viewport.width}px`)
      planAnswer = { status: 200, json: planOf() }

      // The answer to the request that confirms a plan is lost, as when the connection drops. The service may have sent the request, so the plan
      // is not offered again, what the service recorded is read and shown, and nothing else is taken until that has been read.
      const lostAnswer = page.getByRole('alert').filter({ hasText: 'The answer to the request did not arrive' })
      const startOver = async () => {
        await page.reload()
        await summary.click()
        await name.fill('Composer Sandbox')
        await review.click()
        await confirm.fill('Composer Sandbox')
      }
      listedOperations = []
      await startOver()
      const sentBefore = createBodies.length
      createFailure = 'lost'
      listedOperations = [operationOf('submitted', notes.submitted)]
      await createButton.click()
      await uiExpect(lostAnswer).toBeVisible()
      await uiExpect(lostAnswer).not.toContainText('could not read what it has recorded')
      await uiExpect(lostAnswer).toBeFocused()
      // The alert is on the page and the focus is on it, so nothing says it a second time.
      await uiExpect(page.getByRole('status').filter({ hasText: 'The answer to the request did not arrive' })).toHaveCount(0)
      await uiExpect(planHeading).toHaveCount(0)
      await uiExpect(page.getByRole('status').filter({ hasText: 'Waiting for the environment' })).toBeVisible()
      await uiExpect(name).toHaveCount(0)
      expect(createBodies).toHaveLength(sentBefore + 1)
      await noOverflow('a request whose answer was lost')
      await expectNoAccessibilityViolations(page, `a request whose answer was lost at ${viewport.width}px`)
      // When nothing was recorded, that is read, and a request can be made again by a person who has been told what was not known.
      listedOperations = []
      await startOver()
      await createButton.click()
      await uiExpect(lostAnswer).toBeVisible()
      await uiExpect(name).toBeVisible()
      expect(createBodies).toHaveLength(sentBefore + 2)
      // When what was recorded cannot be read either, no request is taken until it can be.
      await startOver()
      overviewFailure = { status: 503, json: { code: 'STUDIO_CALL_TIMEOUT', error: 'The Power Platform CLI did not answer in time.' } }
      await createButton.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'could not read what it has recorded either' })).toBeVisible()
      await uiExpect(name).toHaveCount(0)
      await uiExpect(page.getByText('The Composer has to read what it recorded before it takes another request.')).toBeVisible()
      await noOverflow('what was recorded could not be read')
      await expectNoAccessibilityViolations(page, `what was recorded could not be read at ${viewport.width}px`)
      overviewFailure = undefined
      createFailure = undefined
      await checkAgain.click()
      await uiExpect(name).toBeVisible()
      await uiExpect(page.getByText('The Composer has to read what it recorded')).toHaveCount(0)

      // A request that another page made after the one that is shown, and whose outcome is not known, is not hidden behind it.
      const listedAt = (id: string, state: ProvisioningOperation['state'], note: string, startedAt: string, extra: Partial<ProvisioningOperation> = {}) => operationOf(state, note, { id, startedAt, ...extra })
      const earlier = listedAt('earlier', 'available', notes.foundById, '2026-12-20T12:00:00.000Z', { environmentId: created.id, correlation: 'id' })
      listedOperations = [earlier]
      await page.reload()
      await summary.click()
      await uiExpect(page.getByText('Available', { exact: true })).toBeVisible()
      listedOperations = [listedAt('later', 'uncertain', notes.stopped, '2026-12-20T12:30:00.000Z'), earlier]
      await checkAgain.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Outcome not known' })).toContainText('You stopped waiting')
      await uiExpect(page.getByText('Available', { exact: true })).toHaveCount(0)
      listedOperations = []

      // What happens is said in a region that is not in the section, so it is still said when the section is closed. The start of a request is
      // said too, since a button that becomes disabled says nothing, and the section closed meanwhile is not where the answer is.
      await startOver()
      let releaseCreate: () => void = () => undefined
      createGate = new Promise<void>(resolve => { releaseCreate = resolve })
      createAnswer = { status: 202, json: operationOf('submitted', notes.submitted) }
      await createButton.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Sending the request to create the environment…' })).toHaveCount(1)
      // The rest of the panel waits for it, so that nothing changes the sign-in or the environment while the request is sent.
      for (const waiting of ['Disconnect', 'Refresh', 'Use environment']) await uiExpect(page.getByRole('button', { name: waiting, exact: true }), waiting).toBeDisabled()
      await summary.click()
      await uiExpect(requestHeading).toBeHidden()
      createGate = undefined
      releaseCreate()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Composer Sandbox: Waiting for the environment.' })).toHaveCount(1)
      await uiExpect(page.getByRole('button', { name: 'Disconnect', exact: true })).toBeEnabled()
      await summary.click()
      await uiExpect(requestHeading).toBeVisible()

      // What is said when waiting is stopped is said for the sign-in that Copilot Studio has now, as the card says it, and not as if it were the
      // one that made the request: the service answers with a request that was found while another tenant was signed in, and with the section closed
      // that is all that is heard of it.
      listedOperations = [operationOf('submitted', notes.submitted)]
      await page.reload()
      await summary.click()
      await uiExpect(stopWaiting).toBeVisible()
      let releaseStop: () => void = () => undefined
      stopGate = new Promise<void>(resolve => { releaseStop = resolve })
      stopAnswer = { status: 200, json: operationOf('available', notes.foundById, { environmentId: created.id, correlation: 'id', composerIdentity: { account: 'maker@example.test', tenantId: OTHER_TENANT } }) }
      await stopWaiting.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Stopping the wait…' })).toHaveCount(1)
      await summary.click()
      await uiExpect(requestHeading).toBeHidden()
      stopGate = undefined
      releaseStop()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Composer Sandbox: Found under another sign-in.' })).toHaveCount(1)
      await uiExpect(page.getByRole('status').filter({ hasText: 'Composer Sandbox: Available.' })).toHaveCount(0)
      stopAnswer = { status: 200, json: operationOf('uncertain', notes.stopped) }

      // A refresh of the connection and a request to stop waiting are both in flight, and both answers arrive together, so that the page is
      // drawn once for the two. What is said of the request is what the card shows, which is for the sign-in that the page shows after both,
      // and not the one that it showed when the action began: the request was made under the tenant that was signed in then, and the page is
      // told by the refresh that another is signed in now.
      await page.reload()
      await summary.click()
      await uiExpect(stopWaiting).toBeVisible()
      let releaseBoth: () => void = () => undefined
      const both = new Promise<void>(resolve => { releaseBoth = resolve })
      statusGate = both
      stopGate = both
      stopAnswer = { status: 200, json: operationOf('available', notes.foundById, { environmentId: created.id, correlation: 'id' }) }
      shownKeyOverride = { key: keyOf('maker@example.test', OTHER_TENANT) }
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await stopWaiting.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Stopping the wait…' })).toHaveCount(1)
      await summary.click()
      statusGate = undefined
      stopGate = undefined
      releaseBoth()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Composer Sandbox: Found earlier.' })).toHaveCount(1)
      await uiExpect(page.getByRole('status').filter({ hasText: 'Composer Sandbox: Available.' })).toHaveCount(0)
      shownKeyOverride = undefined
      stopAnswer = { status: 200, json: operationOf('uncertain', notes.stopped) }
      listedOperations = []

      // A failure is said when the section is closed, because the alert that shows it is not on the page then: a plan that is refused, and an
      // answer to the request that confirms a plan that is lost. It is not said twice when the section is open and the alert is on the page.
      await page.reload()
      await summary.click()
      await name.fill('Composer Sandbox')
      planGate = new Promise<void>(resolve => { releasePlan = resolve })
      planAnswer = { status: 409, json: { code: 'STUDIO_SIGNIN_REQUIRED', error: 'Sign in to Copilot Studio, then review the plan again.' } }
      await review.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Reviewing the plan…' })).toHaveCount(1)
      // Closed by something other than a click on its heading, so that the focus that was inside it falls to the page, where the section cannot take it.
      await page.evaluate(() => { document.querySelector<HTMLDetailsElement>('details.studio-provisioning')!.open = false })
      // Edge can defer the focus update until the next layout. Keep the request gated until it settles.
      await uiExpect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true)
      planGate = undefined
      releasePlan()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Sign in to Copilot Studio, then review the plan again.' })).toHaveCount(1)
      await summary.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Sign in to Copilot Studio, then review the plan again.' })).toBeVisible()
      // With the section open and the focus moved elsewhere by the person, the alert is on the page and says itself, so nothing says it again.
      planGate = new Promise<void>(resolve => { releasePlan = resolve })
      await review.click()
      await uiExpect(review).toBeDisabled()
      await page.evaluate(() => {
        const elsewhere = document.createElement('input')
        elsewhere.id = 'elsewhere'
        elsewhere.setAttribute('aria-label', 'Elsewhere')
        document.body.append(elsewhere)
        elsewhere.focus()
      })
      planGate = undefined
      releasePlan()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'Sign in to Copilot Studio, then review the plan again.' })).toBeVisible()
      await uiExpect(page.locator('#elsewhere')).toBeFocused()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Sign in to Copilot Studio, then review the plan again.' })).toHaveCount(0)
      await page.evaluate(() => document.getElementById('elsewhere')?.remove())
      planAnswer = { status: 200, json: planOf() }
      await startOver()
      createGate = new Promise<void>(resolve => { releaseCreate = resolve })
      createFailure = 'lost'
      listedOperations = [operationOf('submitted', notes.submitted)]
      await createButton.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Sending the request to create the environment…' })).toHaveCount(1)
      await summary.click()
      createGate = undefined
      releaseCreate()
      await uiExpect(page.getByRole('status').filter({ hasText: 'The answer to the request did not arrive' })).toHaveCount(1)
      createFailure = undefined
      listedOperations = []

      // A panel that goes while the request has not been answered ends it, so that the service does not act on it for a page that has gone.
      listedOperations = []
      await startOver()
      createGate = new Promise<void>(resolve => { releaseCreate = resolve })
      const abortedBefore = abortedCreates
      await createButton.click()
      await uiExpect(page.getByRole('status').filter({ hasText: 'Sending the request to create the environment…' })).toHaveCount(1)
      await page.evaluate(() => (window as unknown as { unmountPanel: () => void }).unmountPanel())
      await expect.poll(() => abortedCreates).toBe(abortedBefore + 1)
      createGate = undefined
      releaseCreate()

      // The first read of what the tool offers can fail, and the section has a way to try again that does not need it to be closed and opened.
      await page.reload()
      overviewFailure = { status: 503, json: { code: 'STUDIO_CALL_TIMEOUT', error: 'The Power Platform CLI did not answer in time.' } }
      await summary.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'The Power Platform CLI did not answer in time.' })).toBeVisible()
      await uiExpect(summary).toBeFocused()
      await uiExpect(checkAgain).toBeVisible()
      await noOverflow('a first read that failed')
      overviewFailure = undefined
      await checkAgain.click()
      await uiExpect(name).toBeVisible()

      // A problem that the tool reports and a blocker can be one long word, and neither pushes its alert wider than the section nor the page
      // wider than the screen.
      const longWord = 'x'.repeat(300)
      tool = { ...readyTool, problems: [`The Power Platform CLI said: ${longWord}`] }
      await checkAgain.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: longWord })).toBeVisible()
      await noOverflow('a problem of 300 characters')
      await expectNoAccessibilityViolations(page, `a problem of 300 characters at ${viewport.width}px`)
      tool = readyTool
      await checkAgain.click()
      planAnswer = { status: 200, json: planOf([`An environment named "${'z'.repeat(100)}" already exists, and the Composer could not tell a new one from it. Choose another name.`]) }
      await name.fill('Composer Sandbox')
      await review.click()
      await uiExpect(page.getByRole('alert').filter({ hasText: 'This plan cannot be confirmed yet.' })).toContainText('z'.repeat(100))
      await noOverflow('a blocker of 100 characters')
      await expectNoAccessibilityViolations(page, `a blocker of 100 characters at ${viewport.width}px`)
      planAnswer = { status: 200, json: planOf() }

      // When creating is turned off, the section says so and offers nothing.
      enabled = false
      listedOperations = []
      await page.reload()
      await summary.click()
      await uiExpect(page.getByText('Creating environments from the Composer is turned off.')).toBeVisible()
      await uiExpect(name).toHaveCount(0)
      await context.close()
    }
    expect(errors).toEqual([])
    expect(forbidden).toEqual([])
  } finally {
    await browser.close()
    await frontendServer.close()
  }
}, 240_000)
