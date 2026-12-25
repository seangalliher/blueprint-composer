// Run after npm run build. Only a disposable local workspace is used.
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'company-browser-'))
const installed = process.argv.includes('--installed')
const root = join(
  process.env.LOCALAPPDATA,
  'ProcessBlueprintComposer',
  'current',
)
const startServer = () => spawn(
  installed ? join(root, 'runtime', 'node.exe') : process.execPath,
  ['dist-server/index.js'],
  {
    cwd: installed ? join(root, 'app') : process.cwd(),
    env: {
      SYSTEMROOT: process.env.SYSTEMROOT,
      USERPROFILE: process.env.USERPROFILE,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      PORT: '48966',
      PBC_DESKTOP: '1',
      PBC_DATA_DIR: dir,
      PBC_DEV_ORIGINS: '',
    },
  },
)
let app = startServer()
async function ready() {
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
  await ready()
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.getByLabel(name, { exact: true })
  const add = async (name) => {
    await button('Manage companies').click()
    await page.getByRole('dialog').getByText('Add company').click()
    await field('Company name').fill(name)
    await button('Save company').click()
    await expect(field('Company').locator('option:checked')).toHaveText(name)
  }
  await page.goto('http://127.0.0.1:48966/?view=portfolio')
  await button('New process').click()
  await page
    .locator('select[name=blueprint]')
    .selectOption('invoice-exception-triage')
  await field('Business area').fill('Source to pay')
  await field('Owner role').fill('Group finance')
  await button('Save process').click()
  await expect(
    button('Edit process details').or(page.getByText('Edit process details')),
  ).toBeVisible()
  for (const name of ['Parent', 'Joint venture']) {
    await add(name)
    await button('Use shared process').click()
    await field('Process owner').fill(name + ' finance')
    await field('Reviewer role').fill(name + ' lead')
    await field('What changes').fill(name + ' policy')
    await button('Create company draft').click()
    await expect(
      page.locator('.company-context').getByText(name + ' policy'),
    ).toBeVisible()
    await expect(field('Company').locator('option:checked')).toHaveText(name)
  }
  await page.goto('http://127.0.0.1:48966/?view=portfolio')
  await expect(button('Open blueprint')).toBeVisible()

  const dialog = page.getByRole('dialog')
  const select = (name, value) =>
    dialog.getByRole('combobox', { name }).selectOption(value)
  let reusable
  for (const [company, pack] of [
    ['Parent', 'Acquisition'],
    ['Joint venture', 'Joint venture'],
    ['Parent', 'Professional services'],
  ]) {
    await field('Company').selectOption({ label: company })
    await button('Company design').click()
    await select('Starting point', pack)
    await expect(dialog).toContainText('Source to pay')
    await button('Business Core').click()
    await dialog.locator('summary').filter({hasText:'Source to pay'}).first().click()
    await expect(dialog).toContainText('Independent design')
    await expect(dialog).toContainText(company + ' policy')
    if (pack === 'Professional services') {
      await expect(dialog.getByRole('textbox', { name: 'Why this step needs it' })).toHaveValue('Parent account mapping')
      await button('Remove requirement').click()
    }
    await expect(dialog).toContainText('Company requirements · 0')
    if (company === 'Joint venture') {
      await dialog.getByText('Reuse process requirements', { exact: true }).click()
      const uploadRequirements = () => field('Open requirements template').setInputFiles({
        name: 'requirements.json', mimeType: 'application/json', buffer: reusable,
      })
      await uploadRequirements()
      await expect(dialog).toContainText('Suggested match')
      await expect(dialog).toContainText('Company requirements · 0')
      await checkAccess(page, 'Review imported requirements')
      await button('Add reviewed links').click()
      await expect(dialog).toContainText('Imported from Shared accounts · v1')
      await expect(dialog.getByRole('textbox', { name: 'Why this step needs it' })).toHaveValue('Parent account mapping')
      await uploadRequirements()
      await expect(dialog).toContainText('Already linked')
      await expect(button('Add reviewed links')).toBeDisabled()
      await button('Cancel import').click()
    } else {
      await button('Link a core setting').click()
      await select('Required setting', 'Chart of accounts')
    }
    await dialog.getByRole('textbox', { name: 'Why this step needs it' }).fill(company + ' account mapping')
    if (pack === 'Acquisition') {
      await dialog.getByText('Reuse process requirements', { exact: true }).click()
      await dialog.getByText('Save a reusable template · 1').click()
      await field('Requirements template name').fill('Shared accounts')
      const download = page.waitForEvent('download')
      await button('Download requirements template').click()
      reusable = readFileSync(await (await download).path())
      const parsed = JSON.parse(reusable.toString())
      if (Object.keys(parsed.rows[0]).sort().join() !== 'kind,label,reason,setting') throw Error('Unexpected template data')
    }
    await checkAccess(page,'Process requirements')
    await expect(dialog).not.toContainText('Dependent operations blocked')
    await button('Capabilities').click()
    await button('Design target company').click()
    await select('Target system', 'Dynamics 365')
    await field('Design owner').fill('Controller')
    await field('Country code (2 letters)').fill('us')
    await field('Accounting currency (3 letters)').fill('usd')
    await field('Fiscal calendar').fill('Jan to Dec')
    await field('Chart of accounts').fill('Group ledger')
    await button('Check dependencies').click()
    await expect(dialog).toContainText('legal entity code')
    await expect(dialog.getByRole('checkbox')).toBeDisabled()
    await button('Configuration').click()
    await select('Target system', 'Independent')
    await dialog.getByRole('button', { name: 'Review', exact: true }).click()
    await expect(dialog).not.toContainText('legal entity code')
    await button('Save local draft').click()
    await expect(dialog).toContainText('Saved locally')
    await button('Close dialog').click()
    await page.goto('http://127.0.0.1:48966/?view=portfolio')
    await expect(button('Open blueprint')).toBeVisible()
    await field('Company').selectOption({ label: company })
    await button('Company design').click()
    await expect(
      dialog.getByRole('combobox', { name: 'Starting point' }),
    ).toHaveValue(pack)
    await button('Business Core').click()
    await dialog.locator('summary').filter({hasText:'Source to pay'}).first().click()
    await expect(dialog.getByRole('textbox', { name: 'Why this step needs it' })).toHaveValue(company + ' account mapping')
    await expect(dialog.getByRole('combobox', { name: 'Required setting' })).toHaveValue('ledger')
    if (company === 'Joint venture') await expect(dialog).toContainText('Imported from Shared accounts · v1')
    if (pack === 'Professional services') {
      await button('Review').click()
      await dialog.getByText('Previous versions').click()
      await button('Copy to draft').click()
      await button('Capabilities').click()
      await expect(
        dialog.getByRole('combobox', { name: 'Starting point' }),
      ).toHaveValue('Acquisition')
      page.once('dialog', (d) => d.accept())
    }
    await button('Close dialog').click()
  }
  await button('Manage companies').click()
  await page.getByRole('dialog').getByText('Add company').click()
  await field('Company name').fill('Northwind')
  await field('Legal entity code (optional)').fill('NW01')
  await button('Save company').click()
  await button('Use shared process').click()
  await field('Process owner').fill('Northwind finance')
  await field('Reviewer role').fill('Controller')
  await field('What changes').fill('Investigate purchase order variance')
  await button('Create company draft').click()
  await expect(page.locator('.company-context')).toContainText('Investigate purchase order variance')
  await button('Company design').click()
  await button('Configuration').click()
  await select('Target system', 'Dynamics 365')
  await field('Design owner').fill('Controller')
  await field('Country code (2 letters)').fill('us')
  await field('Accounting currency (3 letters)').fill('usd')
  await field('Fiscal calendar').fill('Jan to Dec')
  await field('Chart of accounts').fill('Group ledger')
  await button('Core setup').click()
  await select('Implementation path', 'Existing company')
  const envId = '12345678-1234-e123-8123-123456789abc'
  await page.route('**/api/studio/connection', (route) =>
    route.fulfill({
      json: {
        transport: 'mcp',
        bridgeVersion: 'test',
        ring: 'test',
        signedIn: true,
        signingIn: false,
        onlineToolCount: 0,
        ready: false,
        checkedAt: '2025-11-01',
        environment: { id: envId, name: 'Training', type: 'Sandbox' },
      },
    }),
  )
  await button('Check Studio selection').click()
  await expect(dialog).toContainText('Training · Sandbox')
  await expect(field('Power Platform environment ID')).toHaveValue('')
  await button('Use this ID in the draft').click()
  await expect(field('Power Platform environment ID')).toHaveValue(envId)
  await expect(dialog).toContainText(
    'Check the legal entity in Dynamics separately',
  )
  await dialog.getByText('Compare the Finance ledger · NW01').click()
  const origin = 'https://test.operations.dynamics.com'
  await field('Finance and Operations URL').fill(origin)
  await expect(dialog.getByRole('textbox',{name:'Ledger query'})).toHaveValue(/NW01.*ChartOfAccounts.*top=2/)
  const ledgerResponse = id => JSON.stringify({
    '@odata.context': origin + '/data/$metadata#Ledgers(LegalEntityId,Name,AccountingCurrency,FiscalCalendar,ChartOfAccounts)',
    value: [{LegalEntityId: id, Name: 'Demo', AccountingCurrency: 'USD', FiscalCalendar: 'Jan to Dec', ChartOfAccounts: 'Group ledger'}],
  })
  const responseBox = dialog.getByRole('textbox',{name:'Paste the JSON response only'})
  await responseBox.fill(ledgerResponse('OTHER'))
  await expect(dialog).toContainText('Expected one matching ledger')
  await responseBox.fill(ledgerResponse('NW01'))
  await expect(button('Use ledger in draft')).toBeVisible()
  await checkAccess(page,'Ledger comparison')
  await button('Use ledger in draft').click()
  await expect(dialog).toContainText('Matches import')
  await button('Compare recorded settings').click()
  await field('Source of settings').fill('Manual review')
  await field('Checked on').fill('2025-11-01')
  await field('Recorded country').fill('US')
  await field('Recorded accounting currency').fill('CAD')
  await expect(dialog).toContainText('Conflicting sources')
  await button('Remove imported ledger').click()
  await expect(dialog).not.toContainText('Conflicting sources')
  await expect(field('Recorded accounting currency')).toHaveValue('CAD')
  await field('Financial dimensions').fill('Department')
  await field('Recorded financial dimensions').fill('Department')
  await field('Invoice matching policy').fill('Three-way')
  await field('Invoice tolerance policy').fill('2%')
  await field('Report invoice matching policy absent').check()
  await field('Purchase order policy').fill('Purchase order required')
  await field('Operating unit').fill('Central')
  await field('Company ledger').fill('Private local ledger')
  await field('Account structures').fill('Group structure')
  await dialog.getByText('Reuse finance settings').click()
  await field('Template name').fill('Common accounts')
  const downloading = page.waitForEvent('download')
  await button('Download finance template').click()
  const bytes = readFileSync(await (await downloading).path(), 'utf8')
  expect(JSON.parse(bytes)).toEqual({
    schema:'composer.finance.v1',name:'Common accounts',version:1,
    ledger:'Group ledger',calendar:'Jan to Dec',dimensions:'Department',structures:'Group structure'
  })
  const upload = text => field('Open finance template').setInputFiles({
    name:'group.json',mimeType:'application/json',buffer:Buffer.from(text)
  })
  await upload(JSON.stringify({...JSON.parse(bytes),environmentId:envId}))
  await expect(dialog).toContainText('No fields changed')
  await field('Account structures').fill('Local structure')
  await upload(bytes)
  await expect(dialog).toContainText('Local structure → Group structure')
  await expect(field('Account structures')).toHaveValue('Local structure')
  await button('Apply four settings').click()
  await expect(field('Account structures')).toHaveValue('Group structure')
  await expect(field('Power Platform environment ID')).toHaveValue(envId)
  await expect(field('Recorded accounting currency')).toHaveValue('CAD')
  await expect(field('Company ledger')).toHaveValue('Private local ledger')
  await checkAccess(page,'Finance template')
  await field('Payables controls').fill('Independent review')
  await button('Business Core').click()
  await expect(dialog).toContainText('Plan missing setup')
  await expect(dialog).toContainText('Resolve difference')
  await expect(dialog).toContainText('Depends on Invoice matching policy')
  await expect(dialog.locator('.core-plan li')).toHaveCount(13)
  await dialog.locator('summary').filter({hasText:'Source to pay'}).first().click()
  await expect(dialog).toContainText('Check the variance against policy')
  await expect(dialog).toContainText('Dependent operations blocked')
  await expect(dialog).toContainText('Investigate purchase order variance')
  await expect(dialog).not.toContainText('Parent policy')
  await button('Link a core setting').click()
  await select('Required setting', 'Invoice tolerance policy')
  const requirement = dialog.locator('fieldset').filter({ hasText: 'Why this step needs it' }).last()
  await requirement.locator('summary').filter({ hasText: 'What to check first' }).click()
  await expect(requirement).toContainText('Planned USD · Reported CAD')
  const currencyRow = dialog.locator('.core-plan li').filter({ hasText: 'Accounting currency' }).first()
  await currencyRow.locator('summary').filter({ hasText: 'Indirect requirements' }).click()
  const chain = 'Accounting currency → Company ledger → Payables controls → Invoice matching policy → Invoice tolerance policy'
  await expect(currencyRow.getByText(chain, { exact: false })).toBeVisible()
  await expect(requirement.getByText(chain, { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true)
  await checkAccess(page, 'Business Core dependencies')
  await page.setViewportSize({ width: 1280, height: 840 })
  await button('Remove requirement').click()
  await expect(dialog.getByText('Indirect requirements', { exact: false })).toHaveCount(0)
  await checkAccess(page, 'Business Core')
  await button('Compare core settings').click()
  await expect(dialog).toContainText('Matches entry')
  await checkAccess(page, 'Compare ERP setup')
  if (process.argv.includes('--screens'))
    await page.screenshot({ path: 'build/setup-comparison.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true,
  )
  await page.setViewportSize({ width: 1280, height: 840 })
  await button('Review').click()
  await expect(dialog).toContainText('Accounting currency differs')
  await button('Save local draft').click()
  await expect(dialog).toContainText('Saved locally')
  await page.route('**/api/studio/connection', route=>route.fulfill({json:{
    transport:'mcp',bridgeVersion:'test',ring:'test',signedIn:true,signingIn:false,ready:true,
    signInKey:'private-session',account:'review@example.org',environmentAllowed:true,
    environment:{id:envId,name:'Training',type:'Sandbox'},onlineToolCount:1,checkedAt:'2026-01-01',
  }}))
  const steps = []
  await page.route('**/api/guide/ledger-*', route=>{
    const step=route.request().url().split('ledger-').pop()
    const body=route.request().postDataJSON()
    steps.push(step)
    if(step==='validate'){
      expect(body.selection.entity).toBe('NW01')
      expect(JSON.stringify(body)).not.toContain('Private local ledger')
      return route.fulfill({json:{id:'validate-token',name:'Ledger test'}})
    }
    if(step==='create'){
      expect(body).toEqual({id:'validate-token'})
      return route.fulfill({json:{id:'test-token',url:'https://copilotstudio.microsoft.com/'}})
    }
    expect(body).toEqual({id:'test-token'})
    return route.abort()
  })
  await page.route('**/api/guide/result',route=>{
    expect(route.request().postDataJSON()).toEqual({id:'test-token'})
    return route.fulfill({json:{pending:false,url:'https://copilotstudio.microsoft.com/',result:{
      disabled:true,outcome:'Read only.',comparison:{
      country:true,currency:false,calendar:true,ledger:true},checkedAt:'2026-01-01T12:00:00Z'}}})
  })
  await dialog.getByText('Compare an existing company with Finance').click()
  await button('Review ledger target').click()
  await button('Validate comparison').click()
  await button('Create comparison draft').click()
  await button('Activate, check once and disable').click()
  await expect(dialog).toContainText('Workflow disabled')
  await expect(dialog.locator('.ledger-check')).toContainText('Differs')
  await checkAccess(page,'Ledger comparison')
  const receiptFile=page.waitForEvent('download')
  await button('Download private comparison').click()
  const receiptText=readFileSync(await (await receiptFile).path(),'utf8')
  expect(JSON.parse(receiptText).result.comparison.currency).toBe(false)
  expect(receiptText).not.toMatch(/private-session|review@example|test-token|Private local ledger/)
  expect(steps).toEqual(['validate','create','test'])
  await button('Close dialog').click()
  await button('Company model').click()
  await button('Implementation').click()
  await expect(button('Progress')).toHaveAttribute('aria-pressed','true')
  await dialog.getByText('Process workflows',{exact:true}).click()
  await expect(dialog.locator('.ip-process').first()).toContainText('Northwind finance')
  await dialog.getByText('Recent activity',{exact:true}).click()
  await expect(dialog.locator('.ip-stage time').first()).toBeVisible()
  await checkAccess(page,'Implementation progress')
  await button('Compare companies').click()
  await expect(dialog).toContainText('companies shown')
  await dialog.getByRole('combobox',{name:'Progress'}).selectOption('Needs review')
  await expect(dialog.locator('article')).toHaveCount(1)
  await expect(dialog.locator('article')).toContainText('Northwind')
  await dialog.getByRole('combobox',{name:'Progress'}).selectOption('All')
  await dialog.getByRole('searchbox').fill('Joint venture')
  await expect(dialog.locator('article')).toHaveCount(1)
  await checkAccess(page,'Compare implementation across companies')
  await button('Open progress for Joint venture').click()
  await expect(dialog).toContainText('Company design · Joint venture')
  await button('Close dialog').click()
  await expect(dialog.getByRole('searchbox')).toHaveValue('Joint venture')
  await dialog.getByRole('searchbox').fill('')
  await dialog.getByRole('button',{name:/Open progress for Northwind/}).first().click()
  await expect(dialog).toContainText('Company design · Northwind')
  await dialog.getByText('Process workflows',{exact:true}).click()
  await button('Inspect process dependencies').click()
  await expect(dialog.getByRole('button',{name:'Business Core',exact:true})).toHaveAttribute('aria-pressed','true')
  await button('Close dialog').click()
  await expect(dialog).toContainText('Implementation by company')
  await button('Close dialog').click()
  await button('Change plans').click()
  await button('Operating history').click()
  await expect(dialog).toContainText('Unknown for this date')
  await button('Record manual work').click()
  await field('Site or team').fill('West office')
  await field('First confirmed day (UTC)').fill('2025-03-01')
  await field('Last confirmed day (UTC)').fill('2025-03-31')
  await field('Control in use').fill('Manual review')
  await field('Source reference').fill('March review log')
  await field('Confirm owner role · Northwind finance').fill('Northwind finance')
  const confirmation = dialog.getByRole('checkbox')
  await confirmation.check()
  await field('Control in use').fill('Manual review over 2%')
  await expect(confirmation).not.toBeChecked()
  await confirmation.check()
  await button('Save owner report').click()
  await expect(dialog).toContainText('Owner report saved locally.')
  await button('Back to plans').click()
  await field('Proposed company name').fill('Northwind JV')
  await dialog.getByText('Plan owner and dates (optional)').click()
  await field('Plan owner role').fill('Integration lead')
  await field('Planned start').fill('2025-04-01')
  await field('Planned end').fill('2025-04-30')
  await dialog.getByRole('checkbox').first().check()
  await dialog.getByRole('combobox').selectOption('inherit')
  await button('Create comparison').click()
  await expect(dialog).toContainText('Source · 2%')
  const preview = dialog.locator('.policy-preview')
  await page.context().setOffline(true)
  await button('Customize Invoice tolerance').click()
  await field('Proposed Invoice tolerance').fill('1%')
  await expect(preview).toContainText('5 of 13 cases change route')
  await preview.getByText('Inspect invoice cases').click()
  await preview.getByText('$101.50 invoice · Route changed',{exact:true}).click()
  await expect(preview.getByText(/2% · AP - routine review/).first()).toBeVisible()
  if(process.argv.includes('--screens')) {
    await preview.getByText('Inspect invoice cases').scrollIntoViewIfNeeded()
    await page.screenshot({path:'build/simulation53.png'})
  }
  await checkAccess(page,'Local policy simulation')
  await field('Proposed Invoice tolerance').fill('1.')
  await expect(preview).toContainText('Simulation needs two percentages')
  await expect(preview).not.toContainText('cases change route')
  await button('Undo edits').click()
  await expect(preview).toHaveCount(0)
  await page.context().setOffline(false)
  await button('Customize Process owner').click()
  await field('Proposed Process owner').fill('Acquisition finance lead')
  await button('Customize Invoice tolerance').click()
  await field('Proposed Invoice tolerance').fill('1%')
  await button('Save exceptions').click()
  await expect(dialog).toContainText('Northwind JV · v2')
  await button('Close dialog').click()
  await button('Business Core').click()
  await button('Compare core settings').click()
  await expect(field('Invoice tolerance policy')).toHaveValue('2%')
  await expect(dialog).toContainText('Based on Common accounts · v1')
  await field('Financial dimensions').fill('Cost center')
  await expect(dialog).toContainText('Local changes to Financial dimensions')
  await field('Invoice tolerance policy').fill('3%')
  await expect(preview).toContainText('Local simulation · 2% → 3%')
  await button('Review').click()
  await button('Save local draft').click()
  await expect(dialog).toContainText('Saved locally')
  await button('Close dialog').click()
  await button('Group coverage').click()
  await expect(dialog).toContainText('Baseline changed. Review this proposal in Change plans.')
  await expect(dialog).not.toContainText('Company invoice tolerance · 2% → 1%')
  await button('Close dialog').click()
  await button('Change plans').click()
  await button('Northwind JV · v2 · Source changed').click()
  await dialog.getByRole('checkbox',{name:/Changes and exceptions/}).check()
  await expect(dialog).toContainText('Previous · 2%')
  await expect(preview).toContainText('Simulation paused')
  await expect(dialog).toContainText('Source · 3%')
  await expect(field('Proposed Invoice tolerance')).toHaveValue('1%')
  if(process.argv.includes('--screens')) await page.screenshot({path:'build/variance120.png'})
  await expect(button('Adopt reviewed changes')).toBeDisabled()
  await field('Review owner').fill('Partner controller')
  await dialog.getByRole('checkbox',{name:/owner reviewed/}).check()
  await button('Adopt reviewed changes').click()
  await expect(dialog).toContainText('Northwind JV · v3')
  await expect(preview).toContainText('Local simulation · 3% → 1%')
  await expect(field('Proposed Invoice tolerance')).toHaveValue('1%')
  await button('Close dialog').click()
  const workflowId = '44444444-4444-4444-8444-444444444444'
  let driftReads = 0
  let selected = envId
  const key = 'a'.repeat(32)
  const fixture = async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.current.processes.find(p=>p.area==='Source to pay').workflows=[{
      name:'Invoice review', stage:'draft', environment:envId, workflowId,
      verification:'service-verified', serviceRevision:'initial', version:1, current:false
    }]
    await route.fulfill({response,json})
  }
  await page.route('**/api/company-design/*',fixture)
  await page.route('**/api/studio/connection',route=>route.fulfill({json:{
    transport:'mcp',bridgeVersion:'test',ring:'test',signedIn:true,signingIn:false,
    onlineToolCount:1,ready:true,checkedAt:'2025-11-01',signInKey:key,
    environment:{id:selected,name:'Training',type:'Sandbox'}
  }}))
  await page.route('**/api/studio/mcp/drift',route=>{
    const data=route.request().postDataJSON()
    expect(data.review.signInKey).toBe(key)
    expect(data.review.fingerprint).toHaveLength(64)
    expect(data.workflowId).toBe(workflowId)
    expect(data.environmentId).toBe(envId)
    driftReads++
    return route.fulfill({json:{workflowId,environmentId:envId,status:'drifted',revision:'latest',
      lifecycle:'published',checkedAt:new Date().toISOString(),driftReasons:[]}})
  })
  await button('Business Core').click()
  await expect(dialog).toContainText('Manual source · Manual review')
  await dialog.locator('summary').filter({hasText:'Source to pay'}).first().click()
  expect(driftReads).toBe(0)
  await button('Check Studio version').click()
  await expect(dialog).toContainText('Revision changed')
  await expect(dialog).toContainText('State differs from saved link')
  await expect(dialog).toContainText('Definition changed in Studio')
  await checkAccess(page,'Studio version comparison')
  selected=crypto.randomUUID()
  await button('Check Studio version').click()
  await expect(dialog).toContainText('Select the linked sandbox')
  await expect(dialog).not.toContainText('Revision changed')
  expect(driftReads).toBe(1)
  await page.unroute('**/api/company-design/*',fixture)
  await expect(dialog).toContainText('Plan missing setup')
  await button('Compare core settings').click()
  await expect(field('Invoice tolerance policy')).toHaveValue('3%')
  await expect(field('Report invoice matching policy absent')).toBeChecked()
  await expect(field('Recorded financial dimensions')).toHaveValue('Department')
  await expect(field('Financial dimensions')).toHaveValue('Cost center')
  await expect(field('Recorded accounting currency')).toHaveValue('CAD')
  page.once('dialog', (d) => d.accept())
  await select('Implementation path', 'New company')
  await expect(field('Recorded accounting currency')).toHaveCount(0)
  await expect(field('Financial dimensions')).toHaveValue('Cost center')
  await expect(dialog).toContainText('Local changes to Financial dimensions')
  page.once('dialog', (d) => d.accept())
  await button('Close dialog').click()
  await page.goto('about:blank')
  app.stdin.end()
  await once(app,'exit')
  app=startServer()
  await ready()
  await page.goto('http://127.0.0.1:48966/?view=portfolio')
  await expect(button('Open blueprint')).toBeVisible()
  await field('Company').selectOption({label:'Northwind · NW01'})
  await button('Company model').click()
  await button('Change plans').click()
  await button('Operating history').click()
  await field('Operating date (UTC)').fill('2025-03-15')
  await button('Compare').click()
  await expect(dialog.locator('.operating-process')).toContainText('West office')
  await expect(dialog.locator('.operating-process')).toContainText('Manual review over 2%')
  await expect(dialog).toContainText('Proposed invoice tolerance · 1%')
  await expect(dialog).toContainText('Outside planned period')
  await checkAccess(page,'Compare operating reports and proposals')
  await button('To-be').click()
  await expect(dialog.locator('.operating-process')).not.toContainText('West office')
  await button('As-is').click()
  await expect(field('Operating date (UTC)')).toHaveValue('2025-03-15')
  await field('Operating date (UTC)').fill('2025-04-01')
  await expect(dialog.locator('.operating-process')).toContainText('Unknown for this date')
  await button('Back to plans').click()
  await button('Northwind JV · v3 · Draft').click()
  await expect(field('Proposed Invoice tolerance')).toHaveValue('1%')
  await expect(dialog).toContainText('Source · 3%')
  await expect(dialog).toContainText('Source update reviewed by Partner controller')
  await button('Close dialog').click()
  await button('Group coverage').click()
  await field('Coverage date (UTC)').fill('2025-03-15')
  await expect(dialog).toContainText('1 shared process · 3 local variants · 1 with reports')
  await expect(dialog.locator('article')).toHaveCount(3)
  await expect(button('Design · 1')).toBeVisible()
  await expect(button('Build · 0')).toBeVisible()
  await expect(button('Unknown · 1')).toBeVisible()
  await button('Operate · 1').click()
  await expect(dialog.locator('article')).toHaveCount(1)
  await expect(dialog.locator('article')).toContainText('West office')
  await expect(dialog.locator('article')).toContainText('Northwind JV')
  await expect(dialog.locator('article')).toContainText('Company invoice tolerance · 3% → 1%')
  const rollout=dialog.locator('details').filter({hasText:'Rollout by company'})
  await rollout.locator('summary').click()
  await expect(rollout.locator('li')).toHaveCount(3)
  await expect(rollout.locator('li').filter({hasText:'Current revision'})).toHaveCount(1)
  await expect(rollout.locator('li').filter({hasText:'Unknown'})).toHaveCount(2)
  await dialog.getByText('Filter by capability or component').click()
  await checkAccess(page,'Group operating coverage')
  await button('To-be').click()
  await expect(dialog.locator('article')).not.toContainText('West office')
  await button('Clear filters').click()
  await button('As-is').click()
  await dialog.getByRole('combobox',{name:'Organization scope',exact:true}).selectOption({label:'Northwind'})
  await dialog.getByRole('combobox',{name:'Shared process',exact:true}).selectOption({index:1})
  await dialog.getByRole('combobox',{name:'Process component',exact:true}).selectOption({index:1})
  await expect(dialog.locator('article')).toContainText('West office')
  const comparison=dialog.getByRole('region',{name:'Component comparison'})
  await expect(comparison).toContainText('West office · Northwind finance')
  await expect(comparison).not.toContainText('Acquisition finance lead')
  await button('Compare').click()
  await expect(comparison).toContainText('Northwind finance → Acquisition finance lead')
  await checkAccess(page,'Compare owner evidence and a proposed acquisition')
  await button('To-be').click()
  await expect(comparison).not.toContainText('West office')
  await expect(comparison).toContainText('Acquisition finance lead')
  await button('As-is').click()
  await field('Coverage date (UTC)').fill('2025-04-01')
  await expect(comparison).toContainText('No matching component report for this date.')
  await expect(dialog.locator('article')).toContainText('Unknown for this date')
  await expect(dialog.getByRole('combobox',{name:'Shared process',exact:true})).not.toHaveValue('')
  await expect(dialog.getByRole('combobox',{name:'Process component',exact:true})).not.toHaveValue('')
  await button('Close dialog').click()
  await button('Group coverage').click()
  await expect(field('Coverage date (UTC)')).toHaveValue('2025-04-01')
  await expect(button('As-is')).toHaveAttribute('aria-pressed','true')
  await expect(comparison).toContainText('No matching component report for this date.')
  await field('Coverage date (UTC)').fill('2025-03-15')
  await expect(comparison).toContainText('West office · Northwind finance')
  await button('Open local process').click()
  await expect(dialog).not.toBeVisible()
  // Exercise the real local store and UI after restart, outside the Studio fixture.
  const api='http://127.0.0.1:48966/api/'
  const read=async path=>(await page.request.get(api+path,{failOnStatusCode:true})).json()
  const write=async (path,data)=>(await page.request.post(api+path,{data,failOnStatusCode:true})).json()
  const parent=(await read('companies')).companies.find(c=>c.entity==='NW01')
  const source=(await read('company-design/'+parent.id)).history[0].draft
  const create=async (name,entity)=>write('companies',{name,entity,version:1})
  const map=async (company,environmentId)=>{
    const state=await read('company-design/'+company.id)
    return write('company-design',{company:company.id,previous:state.history.length,reviewed:false,
      fingerprint:state.fingerprint,draft:{...source,core:{entity:company.entity,environmentId,
        mode:'New company',structures:'',dimensions:'',matching:'',tolerance:''}}})
  }
  const central=await create('Central','NW02')
  await map(central,crypto.randomUUID())
  await map(central,envId)
  await page.goto('http://127.0.0.1:48966/?view=portfolio')
  await field('Company').selectOption({label:'Central · NW02'})
  await button('Company model').click()
  await button('Business Core').click()
  await button('Core setup').click()
  await page.route('**/api/studio/connection', route=>route.fulfill({json:{
    transport:'mcp',bridgeVersion:'test',ring:'test',signedIn:true,signingIn:false,ready:true,
    signInKey:'session',account:'review@example.org',environmentAllowed:true,
    environment:{id:envId,name:'Training',type:'Sandbox'},onlineToolCount:1,checkedAt:'2026-01-01',
  }}))
  await page.route('**/api/finance/discovery', route=>{
    expect(route.request().postDataJSON()).toEqual({environment:envId,account:'review@example.org',
      signInKey:'session',host:'test.operations.dynamics.com'})
    return route.fulfill({json:{environment:envId,host:'test.operations.dynamics.com',
      checkedAt:'2026-01-01T12:00:00Z',listed:['LegalEntities','Currencies']}})
  })
  await dialog.getByText('Check Finance tables in a sandbox').click()
  await field('Sandbox Finance URL').fill('https://test.operations.dynamics.com/')
  await button('Review sandbox connection').click()
  await expect(dialog).toContainText('review@example.org')
  await button('Check setup tables').click()
  await expect(dialog).toContainText('2 of 6 setup tables listed')
  await expect(dialog).toContainText('Not listed · availability unknown')
  await checkAccess(page,'Finance connector tables')
  await field('Sandbox Finance URL').fill('https://other.operations.dynamics.com')
  await expect(dialog).not.toContainText('2 of 6 setup tables listed')
  await button('Prepare legal entity').click()
  await expect(field('Legal name')).toHaveValue('Central')
  for (const [label,value] of Object.entries({
    'Language ID':'en-US','Finance time zone':'Mountain','Localization code':'US',
    'Address description':'Headquarters','Street address':'123 Sample Street',City:'Denver',
    'State or province':'CO','Postal code':'80202','Finance address country or region':'USA','Address purpose':'Business',
  })) await field(label).fill(value)
  await checkAccess(page,'Proposed legal entity')
  await button('Review').click()
  await expect(button('Download private proposal')).toHaveCount(0)
  await button('Save local draft').click()
  await expect(dialog).toContainText('Saved locally')
  await button('Close dialog').click()
  await button('Business Core').click()
  await button('Review').click()
  await dialog.getByText('Check a proposed company in Finance',{exact:true}).click()
  await button('Review ledger target').click()
  await expect(button('Validate preflight')).toBeVisible()
  await checkAccess(page,'New company preflight')
  await dialog.getByText('Preview private proposal',{exact:true}).click()
  await dialog.getByText('Read-only prompt',{exact:true}).click()
  await checkAccess(page,'Private proposal')
  const privateFile=page.waitForEvent('download')
  await button('Download private proposal').click()
  const content=JSON.parse(readFileSync(await (await privateFile).path(),'utf8'))
  expect(content).toMatchObject({intent:'read-only',revision:3,environmentId:envId,
    proposed:{entity:'NW02',street:'123 Sample Street'}})
  await map(central,crypto.randomUUID())
  await button('Download private proposal').click()
  await expect(dialog).toContainText('The target or revision changed')
  await button('Close dialog').click()
  await map(central,envId)
  await page.goto('http://127.0.0.1:48966/?view=portfolio')
  await field('Company').selectOption({label:'Northwind · NW01'})
  await button('Company model').click()
  await button('Business Core').click()
  await dialog.locator('summary').filter({hasText:'Potentially shared finance settings'}).click()
  await expect(dialog.getByText('Central · v5 · Chart of accounts, Fiscal calendar')).toBeVisible()
  await checkAccess(page,'Shared finance comparison')
  await button('Close dialog').click()
  await map(await create('East','NW01'),envId)
  await map(await create('West','NW01'),crypto.randomUUID())
  await create('North','NW01')
  await button('Business Core').click()
  await expect(dialog).toContainText('Another company uses this legal entity')
  await expect(dialog).not.toContainText('Review for reuse')
  await expect(dialog).not.toContainText('Potentially shared finance settings')
  await button('Core setup').click()
  for (const label of ['East · same environment','West · different environment','North · environment unknown'])
    await expect(dialog).toContainText(label)
  await checkAccess(page,'Legal entity scope')
  await button('Close dialog').click()
  await add('Template East')
  await button('Manage companies').click()
  await button('Company templates').click()
  await field('Template name').fill('Manufacturing')
  const sharedRow = dialog.getByRole('combobox',{name:/Source to pay.*Process v/}).first()
  await sharedRow.selectOption('Required')
  await button('Save template').click()
  await expect(dialog).toContainText('Template saved')
  await expect(dialog.getByRole('checkbox').first()).toBeDisabled()
  await field('Independent reviewer').fill('Regional controller')
  await checkAccess(page,'Company template preview')
  await button('Add 1 local draft to Template East').click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await add('Template West')
  await button('Manage companies').click()
  await button('Company templates').click()
  await expect(dialog.getByRole('combobox',{name:'Process template'}).locator('option:checked')).toHaveText('Manufacturing')
  await dialog.getByRole('combobox',{name:'Target company'}).selectOption({label:'Template East'})
  await expect(dialog).toContainText('Already adopted')
  await dialog.getByRole('combobox',{name:'Target company'}).selectOption({label:'Template West'})
  await field('Independent reviewer').fill('West lead')
  await button('Add 1 local draft to Template West').click()
  await expect(dialog).toHaveCount(0)
  const adopted = await (await page.request.get('http://127.0.0.1:48966/api/companies')).json()
  const rows = adopted.adoptions.filter(a=>a.template?.name==='Manufacturing')
  expect(rows).toHaveLength(2)
  expect(rows[0].baseId).toBe(rows[1].baseId)
  expect(rows[0].blueprintId).not.toBe(rows[1].blueprintId)
  console.log('Company template saved, reopened and adopted twice with separate local drafts.')
  console.log(
    'Company designs, isolated drafts, ERP gaps and owner-reviewed exceptions after restart passed',
  )
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
