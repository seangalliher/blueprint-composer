// Run after npm run build. Uses a disposable workspace.
import { importReviewedProcess } from './import-check.mjs'
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
      PORT: '48965',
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
  await start('source')
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('http://127.0.0.1:48965/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()
  const add = async () => {
    await field('Local owner role').fill('Finance')
    await page.getByRole('checkbox').check()
    await importReviewedProcess(page, 'Finance')
  }
  await library()
  await button('Community').click()
  await page.getByRole('button', { name: /Complete collection/ }).click()
  const cases = page.getByRole('combobox', { name: /Try a case/ })
  await expect(page.getByText(/Quantities differ/)).toBeVisible()
  await button('Return for investigation').click()
  await expect(page.getByText(/Returned to the investigator/)).toBeVisible()
  await cases.selectOption('2')
  await expect(page.getByText(/Quantities differ/)).toBeVisible()
  await cases.selectOption('1')
  await expect(page.getByText(/Quantities match/)).toBeVisible()
  await button('Keep draft').click()
  await expect(page.getByText(/Simulation only/)).toBeVisible()
  await expect(button('Edit diagram')).toHaveCount(0)

  await add()

  async function open() {
    await button('Process details').click()
    await page
      .locator('.pf-tabs')
      .getByRole('button', { name: 'Overview', exact: true })
      .click()
    await page.getByText('Step assignments', { exact: true }).click()
    const recipe = page.locator('.allocation a[href$="/vendor-invoice-three-way-match-status"]')
    await expect(recipe).toHaveCount(1)
    await expect(page.locator('.allocation')).toContainText('approved routing table')
    const example = page.locator('.receipt-example')
    await expect(example).toHaveCount(1)
    await page.locator('.allocation summary').filter({hasText:'Python option'}).click()
    await example.getByText('Compare split receipts with Python',{exact:true}).press('Enter')
    await expect(example).toContainText('two missing units')
    await example.getByText('Review the Code node setup and source',{exact:true}).press('Enter')
    await expect(example).toContainText('Manual Studio preview · v1.0.1')
    await expect(example).toContainText('receipts from another line and repeated receipt IDs')
    const code = await example.getByRole('textbox',{name:'Python source'}).inputValue()
    const {readFileSync:readSource} = await import('node:fs')
    expect(code).toBe(readSource('src/domain/split-receipts.py','utf8').replaceAll('\r\n','\n'))
    const savedSource=example.getByRole('textbox',{name:'Saved example source'})
    const compareSource=example.getByRole('button',{name:'Compare source',exact:true})
    await example.getByText('Compare saved source',{exact:true}).press('Enter')
    await savedSource.fill(code.replace('v1.0.1','v0.9'))
    await compareSource.press('Enter')
    await expect(example).toContainText('First difference at line 1.')
    await savedSource.fill(code)
    await expect(example).not.toContainText('First difference')
    await compareSource.click()
    await expect(example).toContainText('Source text matches this example')
    const samples = JSON.parse(readSource('src/domain/split-receipts.json','utf8'))
    for(const [i,c] of samples.entries()){
      await example.getByRole('combobox',{name:'Example case'}).selectOption(String(i))
      expect(JSON.parse(await example.getByRole('textbox',{name:'Sample evidence'}).inputValue())).toEqual(c.evidence)
      expect(JSON.parse(await example.getByRole('textbox',{name:'Expected JSON response'}).inputValue())).toEqual(c.expected)
    }
    await example.getByRole('combobox',{name:'Example case'}).selectOption({label:'Two orders · Compare policies'})
    await expect(example).not.toContainText('Source text matches')
    await example.getByText('Compare saved source',{exact:true}).press('Enter')
    await expect(savedSource).toHaveValue('')
    await savedSource.fill(code)
    await compareSource.click()
    await expect(example).toContainText('First difference at line 1.')
    await expect(example).toContainText('duplicate order lines, unmatched receipts and repeated receipt IDs')
    await expect(example).toContainText('Invalid evidence returns no lines.')
    const multi = JSON.parse(readSource('src/domain/invoice-lines.json','utf8'))
    expect(await example.getByRole('textbox',{name:'Python source'}).inputValue()).toBe(readSource('src/domain/invoice-lines.py','utf8').replaceAll('\r\n','\n'))
    for (const [i,c] of multi.cases.entries()) {
      await example.getByRole('combobox',{name:'Price tolerance'}).selectOption({label:c.policy})
      await expect(example).toContainText(i===0?'Both lines are within':'Investigate PO1')
      expect(JSON.parse(await example.getByRole('textbox',{name:'Sample evidence'}).inputValue())).toEqual(multi.evidence)
      expect(JSON.parse(await example.getByRole('textbox',{name:'Expected JSON response'}).inputValue())).toEqual(c.expected)
    }
    await example.getByText('Check a sample response',{exact:true}).click()
    const response = example.getByRole('textbox',{name:'Code response JSON'})
    const check = example.getByRole('button',{name:'Check result',exact:true})
    await check.click()
    await expect(example).toContainText('If the run timed out')
    await response.fill(JSON.stringify({...multi.cases[1].expected,requiresReview:false}))
    await check.click()
    await expect(example).toContainText('must require human review')
    await response.fill(JSON.stringify(multi.cases[1].expected))
    await expect(example).not.toContainText('must require human review')
    await check.click()
    await expect(example).toContainText('Matches this sample')
    const repeat=example.getByRole('textbox',{name:/Second response JSON/})
    const compareAgain=example.getByRole('button',{name:'Compare second result'})
    await repeat.fill(JSON.stringify(multi.cases[0].expected))
    await compareAgain.press('Enter')
    await expect(example).toContainText('Second result · Result · reason differs')
    await repeat.fill(JSON.stringify(multi.cases[1].expected))
    await expect(example).not.toContainText('Second result ·')
    await compareAgain.click()
    await expect(example).toContainText('Both responses match')
    await response.fill('{}')
    await expect(repeat).toHaveCount(0)
    await expect(example).not.toContainText('Both responses match')
    await response.fill(JSON.stringify(multi.cases[1].expected))
    await check.click()
    await expect(repeat).toHaveValue('')
    await example.getByRole('combobox',{name:'Price tolerance'}).selectOption({label:'2%'})
    await expect(example).not.toContainText('Matches this sample')
    await example.getByText('Check a sample response',{exact:true}).click()
    await expect(response).toHaveValue('')
    await response.fill(JSON.stringify(multi.cases[1].expected))
    await check.click()
    await expect(example).toContainText('reason differs')
    await example.getByRole('button',{name:'Clear result'}).click()
    await expect(response).toHaveValue('')
    await checkAccess(page,'Split receipt handoff')
    await button('One case').click()
    await expect(example).toHaveCount(0)
    await expect(recipe).toHaveCount(1)
    await button('Recurring').click()
    await button('Review step assignments').click()
    await expect(button('Export saved decisions')).toBeEnabled()
  }
  await open()
  await checkAccess(page, 'Step assignments')
  const row = page
    .locator('.allocation details.pf-step')
    .filter({ hasText: 'Execution method' })
    .nth(1)
  await row.locator('summary').first().click()
  await row
    .getByRole('combobox', { name: 'Execution method' })
    .selectOption('App')
  await row.getByLabel('Accountable role').fill('AP clerk')
  await row
    .getByLabel('Recipe, skill, app or agent reference')
    .fill('Exception inbox')
  await row
    .getByLabel('Decision and approval conditions')
    .fill('Check receipts before sending for approval.')
  await row.getByRole('checkbox').check()
  await button('Save choice').first().click()
  await expect(page.getByText(/Saved to this process/)).toBeVisible()
  await page.reload()
  await button('Open blueprint').click()
  await open()
  await expect(row.locator('summary').first()).toContainText('Reviewed · App')
  await row.locator('summary').first().click()
  await row.getByText('Design assistant · Preview suggestion').click()
  await checkAccess(page, 'Assistant preview')
  await row.getByLabel('Monthly cases').fill('100')
  await row.getByLabel(/Estimated model cost/).fill('0.02')
  await expect(row.getByText(/2\.00 per month/)).toBeVisible()
  await row.getByLabel(/Assignment ·/).check()
  await row.getByRole('button', { name: 'Apply to form' }).click()
  await expect(row.getByLabel('Decision and approval conditions')).toHaveValue(
    'Check receipts before sending for approval.',
  )
  await expect(row.getByLabel(/I checked this allocation/)).not.toBeChecked()
  await row.getByRole('button', { name: 'Undo suggestion' }).click()
  await expect(row.getByLabel(/I checked this allocation/)).toBeChecked()
  await expect(
    row.getByLabel('Recipe, skill, app or agent reference'),
  ).toHaveValue('Exception inbox')
  const download = page.waitForEvent('download')
  await button('Export saved decisions').click()
  const { readFileSync } = await import('node:fs')
  const plan = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  expect(plan.steps[1].choice.reference).toBe('Exception inbox')
  expect(plan.steps[1].choice.node).toBe(plan.steps[1].id)
  await button('One case').click()
  await expect(row.locator('summary').first()).not.toContainText(
    'Reviewed · App',
  )
  await button('Recurring').click()
  await expect(row.locator('summary').first()).toContainText('Reviewed · App')
  const agent = page
    .locator('.allocation details.pf-step')
    .filter({ hasText: 'Execution method' })
    .filter({ hasText: /Explain the invoice exception/ })
    .first()
  await agent.locator('summary').first().click()
  const method = agent.getByRole('combobox', { name: 'Execution method' })
  await method.selectOption('Workflow + reusable agent')
  await agent
    .getByLabel('Recipe, skill, app or agent reference')
    .fill('Invoice investigator')
  await agent.getByLabel('Accountable role').fill('AP lead')
  await agent
    .getByLabel('Decision and approval conditions')
    .fill('Escalate missing evidence.')
  await agent.getByLabel(/Let the agent call/).check()
  await expect(agent.getByText('Save choice')).toBeDisabled()
  await agent.getByLabel('Lookup workflow').fill('Read receipt')
  await agent.getByLabel('Workflow revision').fill('v2')
  await agent.getByLabel('Inputs to the lookup').fill('Order number')
  await agent.getByLabel('Evidence returned to the agent').fill('Receipt lines')
  await expect(
    agent.getByText('Agent calls Read receipt for Receipt lines'),
  ).toBeVisible()
  await checkAccess(page, 'Agent handoffs')
  await agent.getByLabel(/I checked this allocation/).check()
  await agent.getByText('Save choice').click()
  await expect(agent.locator('summary').first()).toContainText(
    'Reviewed · Workflow + reusable agent → Read receipt',
  )
  await page.reload()
  await button('Open blueprint').click()
  await open()
  await expect(agent.locator('summary').first()).toContainText('Read receipt')
  await agent.locator('summary').first().click()
  await expect(agent.getByLabel('Workflow revision')).toHaveValue('v2')
  await method.selectOption('Workflow + inline agent')
  await expect(agent.getByLabel('Lookup workflow')).toHaveCount(0)
  await expect(agent.getByLabel(/I checked this allocation/)).not.toBeChecked()
  console.log(
    'Company choices, cadence isolation, nested handoffs, reload and JSON passed',
  )
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
