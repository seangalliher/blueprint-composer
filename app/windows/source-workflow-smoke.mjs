// Run after npm run build. Uses a disposable workspace.
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const sopOnly = process.argv.includes('--sop-only')
const download = process.argv.includes('--download-catalog')
if (sopOnly && download) throw Error('Choose one catalog mode')
if (!sopOnly && !download && !process.env.PBC_CATALOG_WORKBOOK)
  throw Error('Set PBC_CATALOG_WORKBOOK or use --download-catalog or --sop-only')
const dir = mkdtempSync(join(tmpdir(), 'collection-browser-'))
// Pass --installed to exercise the shipped runtime, API and UI without touching user data.
const installed = process.argv.includes('--installed')
const root = installed
  ? join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current')
  : ''
const runtime = installed ? join(root, 'runtime', 'node.exe') : process.execPath
const launch = (workspace) =>
  spawn(runtime, ['dist-server/index.js'], {
    cwd: installed ? join(root, 'app') : process.cwd(),
    env: {
      SYSTEMROOT: process.env.SYSTEMROOT,
      USERPROFILE: process.env.USERPROFILE,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      PORT: '48979',
      PBC_DESKTOP: '1',
      PBC_DATA_DIR: join(dir, workspace),
      PBC_DEV_ORIGINS: '',
    },
  })
let app
async function start(workspace) {
  app = launch(workspace)
  app.stderr.pipe(process.stderr)
  await Promise.race([
    once(app.stdout, 'data'),
    once(app, 'exit').then(() => {
      throw Error('Startup failed')
    }),
  ])
}
let browser
try {
  mkdirSync(join(dir, 'source'))
  if (!sopOnly && !download) {
    copyFileSync(
      process.env.PBC_CATALOG_WORKBOOK,
      join(dir, 'source', 'microsoft-bpc-2026-11.xlsx'),
    )
  }
  await start('source')
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.getByLabel(name, { exact: true })

  if (process.argv.includes('--check-setup')) {
    const setupPage = await browser.newPage({ viewport: { width: 640, height: 425 } })
    await setupPage.addInitScript(() => {
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})
    })
    await setupPage.goto('http://127.0.0.1:48979/?view=portfolio&section=Settings')
    await setupPage.getByRole('button',{name:'Diagnostics',exact:true}).click()
    const panel=setupPage.locator('.setup-check-panel')
    await expect(panel).toContainText('Composer is using the built-in settings.',{timeout:30000})
    await expect(panel).not.toContainText('npm run')
    await expect(panel).not.toContainText('.env.example')
    if (installed) {
      const meta=JSON.parse(readFileSync(join(root,'composer.build.json'),'utf8'))
      const copy=setupPage.getByRole('button',{name:'Copy build details'})
      await copy.click()
      await expect(panel).toContainText('Build details copied')
      const label=(meta.commit==='cae92cb876870be0abb7bf686e6f0335a61fd069'?'Blueprint Composer ':'Company Composer ')+meta.version+' · Windows x64 · Unsigned · '+
        (meta.source==='local'?'Local build':(meta.tag?'Verification build · ':'')+
        'GitHub run '+meta.runId+' · Attempt '+meta.attempt+' · Commit '+meta.commit)
      expect(await setupPage.evaluate(()=>window.copied)).toBe(label)
    } else await expect(panel).toContainText('Build details unavailable')
    if (process.argv.includes('--without-connector')) {
      await expect(panel).toContainText('Include Copilot Studio for sandbox testing')
      await setupPage.getByRole('button',{name:'Connections',exact:true}).click()
      await expect(setupPage.getByText(/Include Copilot Studio for sandbox testing/).first()).toBeVisible()
      await expect(setupPage.locator('body')).not.toContainText('npm run')
    }
    await setupPage.close()
    console.log('Desktop setup guidance and build details passed')
  }
  const next = async () => {
    if (await button('Process details').isVisible())
      await button('Process details').click()
    await button('Create workflow').click()
    await button('Continue').click()
  }
  if (!sopOnly) {
    await page.goto(
      'http://127.0.0.1:48979/?view=portfolio&section=Business%20Process%20Catalog',
    )
    await page.getByPlaceholder('Process, scenario or ID').fill('75.50.020.000')
    if (await button('Load Microsoft catalog').isVisible())
      await button('Load Microsoft catalog').click()
    await page
      .locator('button.pf-row')
      .filter({ hasText: '75.50.020.000' })
      .click({ timeout: 75000 })
    await field('Owner role').fill('Regional controller')
    const steps = page.locator('textarea[name=steps]')
    await steps.fill(
      (await steps.inputValue()) + '\nCheck regional invoice reference',
    )
    await button('Create workflow blueprint').click()
    await expect(page.locator('.lane-card').first()).toBeVisible()
    await expect(
      page
        .locator('.lane-card')
        .filter({ hasText: 'Check regional invoice reference' }),
    ).toBeVisible()
    await page.reload()
    await button('Process map').click()
    await page
      .getByRole('button', { name: /Process supplier invoices/ })
      .first()
      .click()
    await expect(
      page
        .locator('.lane-card')
        .filter({ hasText: 'Check regional invoice reference' }),
    ).toBeVisible()
    await button('Open process').click()
    if (await button('Process details').isVisible())
      await button('Process details').click()
    await expect(
      page.getByRole('button', { name: /Catalog 2026-11.*75.50.020.000/ }),
    ).toBeVisible()
    await next()
    await expect(page.getByRole('dialog')).toContainText('Regional controller')
    await expect(page.getByText(/advisory agent step/)).toBeVisible()
    await button('Continue').click()
    await expect(page.getByText('Connect and validate')).toBeVisible()
    console.log('Catalog source, generated agent and Studio handoff passed')
  }
  await page.goto('http://127.0.0.1:48979/?view=portfolio')
  // The first save changes an empty portfolio into a process map. The
  // welcome guide must survive that refresh until the saved design opens.
  if (!sopOnly) await button('Blueprint library').click()
  else await expect(page.getByText('Start your process map')).toBeVisible()
  await button('Start with a procedure').click()
  const returnsFile=fileURLToPath(new URL('../../samples/walkthroughs/Returns.txt', import.meta.url))
  if (process.argv.includes('--bundled-procedure')) {
    await button('Try a short returns procedure').click()
    await expect(page.getByRole('textbox',{name:'Original procedure'})).toHaveValue(readFileSync(returnsFile,'utf8').replaceAll('\r\n','\n'))
  } else {
    await field('Choose procedure').setInputFiles(returnsFile)
  }
  const original = page.getByRole('textbox', { name: 'Original procedure' })
  await expect(original).toBeVisible()
  const previewSteps = page.getByText('Preview 2 suggested steps')
  await expect(previewSteps).toBeInViewport()
  expect((await previewSteps.boundingBox()).x).toBeGreaterThan((await original.boundingBox()).x + (await original.boundingBox()).width)
  for (const width of [320, 640]) {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 425 })
    await previewSteps.scrollIntoViewIfNeeded()
    await expect(previewSteps).toBeInViewport({ ratio: 1 })
    expect(await page.locator('.guide-body').evaluate(body => body.scrollWidth <= body.clientWidth + 1)).toBe(true)
  }
  await page.setViewportSize({ width: 1280, height: 840 })
  await checkAccess(page,'Original procedure and suggestions')
  await expect(button('Save process')).toBeDisabled()
  await page.getByText('Preview 2 suggested steps').click()
  await button('Use suggestions for review').click()

  await expect(field('Responsible role').first()).toBeFocused()
  await expect(field('Responsible role').first()).toHaveValue('clerk')
  await expect(
    page.getByRole('combobox', { name: 'Classification' }).last(),
  ).toHaveValue('Approval')
  await expect(button('Save process')).toBeDisabled()
  if (sopOnly) {
    await expect(field('Responsible role').nth(1)).toHaveValue('manager')
    await field('Responsible role').first().fill('Clerk')
    await field('Responsible role').nth(1).fill('Manager')
  } else {
    await button('Remove').last().click()
    await button('Remove').first().click()
    for (const [index, role] of ['Clerk', 'Manager'].entries()) {
      if (index) await page.getByText('Choose a sentence or line').click()
      await button(
        index
          ? 'A manager must approve the return.'
          : 'The clerk checks evidence.',
      ).click()
      await button('Add selected passage').click()
      await field('Responsible role').nth(index).fill(role)
    }
    await page
      .getByRole('combobox', { name: 'Classification' })
      .nth(1)
      .selectOption('Approval')
  }
  const routesPanel=page.getByRole('region', { name: 'Approval routes' })
  await expect(routesPanel).toContainText('Step 2 · Manager → Process owner review if approved')
  await field('Action').nth(1).fill('Approve only if the credit exceeds $2,500.')
  await expect(routesPanel).toContainText('Check when approval applies.')
  await routesPanel.getByRole('button',{name:'Review step 2'}).click()
  await expect(field('Action').nth(1)).toBeFocused()
  await field('Action').nth(1).fill('A manager must approve the return.')
  await expect(routesPanel).not.toContainText('Check when approval applies.')
  await page.getByLabel(/I checked the order/).check()
  await button('Move up').last().click()
  await expect(button('Save process')).toBeDisabled()
  await button('Move down').first().click()
  await page.getByLabel(/I checked the order/).check()
  await field('Responsible role').nth(1).fill('')
  await button('Preview blueprint').click()
  await expect(field('Responsible role').nth(1)).toBeFocused()
  await field('Responsible role').nth(1).fill('Manager')
  await page.getByLabel(/I checked the order/).check()
  const preview = page.getByRole('dialog',{name:'Preview blueprint'})
  const current = preview.locator('.lane-card[aria-pressed=true]')
  const listProcesses = async () => {
    // A pooled socket can expire while the walkthrough edits a revision.
    // Retry only ECONNRESET on this idempotent read. HTTP errors still fail.
    const response = await page.request.get('http://127.0.0.1:48979/api/process-catalog', {
      maxRetries: 1,
      failOnStatusCode: true,
    })
    expect(response.status()).toBe(200)
    return response.json()
  }
  const beforePreview=await listProcesses()
  await button('Preview blueprint').click()
  await expect(current).toHaveAttribute('data-kind','trigger')
  await preview.getByRole('button',{name:/^Next →/}).click()
  await preview.getByRole('button',{name:/^Next →/}).click()
  await expect(current).toHaveAttribute('data-kind','approval')
  await preview.getByRole('button',{name:/^Rejected or timed out →/}).click()
  await expect(current).toContainText('Revision required')
  await button('Back one step').click()
  await preview.getByRole('button',{name:/^Approved →/}).click()
  await expect(preview).toContainText('final design check')
  await button('Back one step').click()
  await checkAccess(page,'Approval paths before saving')
  await button('Edit step 2').click()
  await expect(field('Action').nth(1)).toBeFocused()
  await expect(button('Save process')).toBeDisabled()
  await page.getByLabel(/I checked the order/).check()
  expect(await listProcesses()).toEqual(beforePreview)
  const portfolio=page.getByRole('group',{name:'Process and outcome'})
  await page.getByText(/^Portfolio details ·/).click()
  await portfolio.getByLabel('Business area').fill('Order to cash')
  await portfolio.getByLabel('Owner role').fill('Returns lead')
  await portfolio.getByLabel('Business goal').fill('Resolve returns earlier')
  await portfolio.getByLabel('Measure').fill(' ')
  await page.getByText(/^Portfolio details ·/).click()
  await button('Save process').click()
  await expect(portfolio.getByLabel('Measure')).toBeFocused()
  await portfolio.getByLabel('Measure').fill('First review resolution rate')
  await portfolio.getByLabel('Desired change').selectOption('increase')
  await checkAccess(page,'SOP business purpose')
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/guide/save'),
    { timeout: 6000 },
  )
  await button('Save process').click()
  const r = await response
  expect(r.ok()).toBe(true)
  const imported = await r.json()
  expect(imported.pilot).toBe(false)
  expect(r.request().postDataJSON().source).toContain(
    '| 2 | Approval | A manager must approve the return. | Manager |',
  )
  await expect(page.getByText('Process saved', { exact: true })).toBeVisible()

  await expect(page.getByText('Order to cash · Returns lead',{exact:true})).toBeVisible()
  await expect(button('Open saved blueprint')).toBeEnabled()
  await button('Open saved blueprint').click()
  await expect(page.getByText('Start your process map')).toHaveCount(0)
  await expect(button('Process details')).toBeVisible()
  await button('What if?').click()
  const analysis=page.getByRole('dialog',{name:'What if?'})
  const budget=analysis.locator('.wi-budget')
  await budget.locator('summary').click()
  await expect(budget).toContainText('$350.00 more per month')
  const cash=analysis.locator('input[type=range]').first()
  await cash.press('End')
  await expect(budget).toContainText('First-year break-even against Earlier checks')
  await expect(budget).toContainText('144 attempts per month')
  await checkAccess(page,'First-year attempt budget')
  await button('Reset examples').click()
  await budget.locator('summary').click()
  const scenarios=analysis.locator('.wi-history > summary')
  await scenarios.click()
  const cases=analysis.getByLabel('Monthly cases',{exact:true})
  await cases.fill('2345')
  await analysis.getByLabel('Scenario name').fill('Quarter end')
  await button('Save scenario').click()
  await expect(analysis.getByText('Saved Quarter end in this workspace.')).toBeVisible()
  await button('Reset examples').click()
  await expect(cases).toHaveValue('1000')
  const changes=analysis.getByText('Compare with current estimates · 1 change',{exact:true})
  await changes.click()
  await expect(analysis.getByText('Monthly cases · 2345 → 1000')).toBeVisible()
  await expect(analysis.getByText(/Monthly volume changed/)).toBeVisible()
  await checkAccess(page,'Compare current and saved estimates')
  await button('Load estimates from Quarter end').click()
  await expect(changes).toHaveCount(0)
  await expect(analysis.getByText('Matches your current estimates.')).toBeVisible()
  await expect(cases).toHaveValue('2345')
  await checkAccess(page,'Saved monthly scenario')
  await scenarios.click()
  await analysis.locator('.wi-source summary').click()
  await expect(analysis.locator('.wi-source')).toContainText('Keep human review · A manager must approve the return.')
  await button('Trace a case').click()
  const route=analysis.getByLabel('Route after A manager must approve the return.')
  await expect(route).toBeVisible()
  await route.selectOption({index:2})
  const tasks=analysis.locator('.wi-task')
  for(let i=0;i<await tasks.count();i++){
    await tasks.nth(i).locator('input').first().fill(i===0?'30':'5')
    await tasks.nth(i).locator('input').last().fill(i===1?'480':'0')
  }
  if(process.argv.includes('--screens'))await page.screenshot({path:'build/route109.png'})
  await checkAccess(page,'SOP route costs')
  await expect(analysis.getByText(/Longest wait · A manager/)).toBeVisible()
  const ai=analysis.getByLabel('Test an AI brief for one investigation')
  await expect(ai.locator('option').filter({hasText:'A manager must approve'})).toHaveCount(0)
  await expect(ai.locator('option')).toHaveCount(1)
  await expect(analysis.getByText(/Current · 515 min/)).toBeVisible()
  await button('Monthly comparison').click()
  await button('Trace a case').click()
  await expect(analysis.getByText(/Current · 515 min/)).toBeVisible()
  await route.selectOption({index:1})
  await expect(analysis.getByText(/With AI ·/)).toHaveCount(0)
  await analysis.getByRole('button',{name:'Close dialog'}).click()
  await next()
  await expect(button('Save revision with agent')).toBeDisabled()
  await expect(field('Review after').locator('option')).toHaveCount(2)
  await field('Review after').selectOption({
    label: 'The clerk checks evidence.',
  })
  await field('Agent task').selectOption('explain-exceptions')
  const saving = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/blueprints') && r.request().method() === 'POST',
  )
  await button('Save revision with agent').click()
  const saved = await saving
  expect(saved.ok()).toBe(true)
  const revision = await saved.json()
  expect(revision.id).toBe(imported.processId)
  expect(revision.version).toBe(2)
  expect(revision.nodes.filter((n) => n.kind === 'agent')).toHaveLength(1)
  expect(revision.nodes).toContainEqual(expect.objectContaining({id:'step-2', lane:'Manager', kind:'approval'}))
  expect(revision.edges.filter(e => e.from === 'step-2')).toEqual([
    expect.objectContaining({to:'document-approval', label:'Approved'}),
    expect.objectContaining({to:'document-revise', label:'Rejected or timed out'}),
  ])
  await page.reload()
  const portfolioRows=await listProcesses()
  expect(portfolioRows.find(p=>p.id===imported.processId)).toMatchObject({
    businessArea:'Order to cash',ownerRole:'Returns lead',
    outcome:{description:'Resolve returns earlier',metric:'First review resolution rate',direction:'increase'},
  })
  await button('Process map').click()
  await page
    .getByRole('button', { name: /Returns/ })
    .first()
    .click()
  await button('What if?').click()
  await scenarios.click()
  await expect(analysis.getByText('Earlier revision · Read only')).toBeVisible()
  await expect(button('Load estimates from Quarter end')).toHaveCount(0)
  await button('Trace a case').click()
  await route.selectOption({index:2})
  for(let i=0;i<await tasks.count();i++){
    await tasks.nth(i).locator('input').first().fill('30')
    await tasks.nth(i).locator('input').last().fill('0')
  }
  await analysis.getByLabel('Wait at A manager must approve the return.').fill('480')
  await ai.selectOption({index:1})
  await expect(analysis.getByText(/Longest wait · A manager.*480 min/)).toBeVisible()
  await expect(analysis.getByText(/With AI · 548.5 min expected total · 21.5 min saved/)).toBeVisible()
  await expect(analysis.getByText(/Keep the approval in place.*5% would save/)).toBeVisible()
  const queue=analysis.getByRole('slider',{name:'Reduce longest wait'})
  await queue.press('End')
  for(let i=0;i<10;i++)await queue.press('ArrowLeft')
  await expect(analysis.getByText(/Faster routing · 330 min total · 240 min less waiting/)).toBeVisible()
  await expect(analysis.getByText(/Both changes · 308.5 min expected total/)).toBeVisible()
  await checkAccess(page,'Routing and AI comparison')
  await button('Monthly comparison').click()
  await analysis.getByText('AI assistance',{exact:true}).click()
  await analysis.getByLabel('AI briefs accepted after review (%)').fill('0')
  await button('Trace a case').click()
  await expect(analysis.getByText(/With AI · .*4 min added/)).toBeVisible()
  await expect(analysis.getByText(/Both changes · 334 min/)).toBeVisible()
  await button('Pin route to compare').click()
  await expect(analysis.getByText(/First route pinned/)).toBeVisible()
  await route.selectOption({index:1})
  await expect(analysis.getByText(/Both changes ·/)).toHaveCount(0)
  await analysis.getByLabel('Route after Human process review').selectOption({index:1})
  await analysis.getByLabel('Work at Human process review').fill('10')
  await analysis.getByLabel('Wait at Human process review').fill('0')
  const mix=analysis.getByRole('slider',{name:'Share of cases on the first route'})
  await expect(analysis.getByText('Average per case · 575 min')).toBeVisible()
  await mix.press('End')
  await expect(analysis.getByText('Average per case · 570 min')).toBeVisible()
  await queue.press('End')
  await expect(analysis.getByText('With changes · 90 min per case')).toBeVisible()
  await checkAccess(page,'Two route comparison')
  await button('Clear comparison').click()
  await expect(mix).toHaveCount(0)
  await analysis.getByRole('button',{name:'Close dialog'}).click()
  await next()
  await expect(page.getByText(/1 advisory agent step/)).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText(
    'Explain declared exception paths',
  )
  await button('Continue').click()
  await expect(page.getByText('Connect and validate')).toBeVisible()
  await button('Back').click()
  const approvals = page.getByRole('region', { name: 'Approval handoff' })
  await expect(approvals).toContainText('2 approvals stay manual')
  const manager = approvals.locator('summary').filter({hasText:'Manager'})
  await manager.focus()
  await manager.press('Enter')
  await expect(approvals.getByText('Approved → Human process review')).toBeVisible()
  await expect(approvals.getByText('Rejected or timed out → Revision required').first()).toBeVisible()
  await checkAccess(page,'Approval handoff')
  await button('Continue').click()
  await expect(page.getByText('Connect and validate')).toBeVisible()
  console.log(
    'SOP file, source review, new agent, retained approval, reopen and Studio handoff passed',
  )
} finally {
  await browser?.close()
  if (app?.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
