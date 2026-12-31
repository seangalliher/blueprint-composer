// Run after npm run build. Uses a disposable workspace.
import { returnJourney } from '../../tools/screen-reader/returns.mjs'
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'sop-review-'))
// Pass --installed to exercise the shipped runtime, API and UI without touching user data.
const installed = process.argv.includes('--installed')
const root = installed ? join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current') : ''
const runtime = installed ? join(root, 'runtime', 'node.exe') : process.execPath
const launch = (workspace) =>
  spawn(runtime, ['dist-server/index.js'], {
    cwd: installed ? join(root, 'app') : process.cwd(),
    env: {
      SYSTEMROOT: process.env.SYSTEMROOT,
      USERPROFILE: process.env.USERPROFILE,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      PORT: '48969',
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
  await page.goto('http://127.0.0.1:48969/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()

  await library()
  await button('Start with a procedure').click()
  const textFile = (text) => ({
    name: 'Purchasing.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(text),
  })
  await field('Choose procedure').setInputFiles(textFile('1. Check invoice.\n2. Require approval.'))
  await button('Save process').click()
  await button('Done').click()
  await page.goto('http://127.0.0.1:48969/?view=portfolio')
  await button('Open blueprint').click()
  await page.locator('.lane-card').filter({ hasText: 'Check invoice' }).first().click()
  await button('Edit diagram').click()
  await field('Responsible role').fill('Buyer')
  await button('Insert step').click()
  await page.getByRole('combobox',{name:'Task type'}).selectOption('agent')
  await field('New task').fill('Summarize missing receipts')
  await field('Task instructions').fill('Private reviewer guidance for the pilot.')
  await page.locator('select[name=source]').selectOption({index:1})
  await button('Add to diagram').click()
  await expect(page.getByRole('textbox',{name:'Step name'})).toHaveValue('Summarize missing receipts')
  await button('Save revision').click()
  await expect(button('Edit diagram')).toBeVisible()
  await button('Process map').click()
  await page.reload()
  await button('Open blueprint').click()
  await page.locator('.lane-card').filter({ hasText: 'Check invoice' }).first().click()
  await button('Compare SOP').click()
  await button('Review saved SOP against cases').click()
  const practice = page.getByText('Compare with actual practice', { exact: true })
  await practice.click()
  await button('Try sample cases').click()
  await expect(page.getByText(/1 recorded · 1 missing/)).toBeVisible()
  const template = page.waitForEvent('download')
  await button('Download example log').click()
  const log = JSON.parse(readFileSync(await (await template).path(), 'utf8'))
  const loadLog = async (obj) =>
    field('Case log (JSON)').setInputFiles({
      name: 'cases.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(obj)),
    })
  await loadLog({ ...log, version: 99 })
  await expect(page.getByText(/Select a log for this company/)).toBeVisible()
  await expect(page.getByText(/1 recorded · 1 missing/)).toHaveCount(0)
  await loadLog(log)
  await expect(page.getByText(/1 recorded · 1 missing/)).toBeVisible()
  await field('Revised procedure').setInputFiles(textFile('1. Check invoice.\n2. Ask the buyer.'))
  const review = page.getByRole('dialog', { name: 'Compare SOP' })
  await expect(review.getByText(/1 of 2 original steps/)).toBeVisible()
  await expect(review.getByText('Local edit')).toBeVisible()
  await expect(page.getByText(/Synthetic cases · Practice sample/)).toHaveCount(0)
  await practice.click()
  await loadLog(log)
  await expect(review.getByText(/2 of 10 cases/)).toBeVisible()
  const added=review.getByRole('group',{name:'Review Summarize missing receipts'})
  await expect(review.getByText('After Check invoice.')).toBeVisible()
  await expect(review.getByText('Before Require approval.')).toBeVisible()
  await added.getByLabel('Recommendation').selectOption('Correct the procedure')
  await added.getByLabel('Reason').fill('Include the new investigation step')
  await review.getByLabel('Compare with').selectOption('step-2')
  await review.getByLabel('Recommendation').last().selectOption('Keep local exception')
  await review.getByLabel('Reason').last().fill('Retain independent approval')
  await expect(field('Case log (JSON)')).toBeDisabled()
  await checkAccess(page, 'SOP comparison')
  const downloading = page.waitForEvent('download')
  await button('Download review').click()
  const report = JSON.parse(readFileSync(await (await downloading).path(), 'utf8'))
  expect(report.unmatchedDesignSteps).toMatchObject([{action:'Summarize missing receipts',role:'Buyer',
    kind:'agent',decision:'Correct the procedure',note:'Include the new investigation step'}])
  expect(JSON.stringify(report)).not.toContain('Private reviewer guidance')
  expect(report.caseSummary.counts[1]).toMatchObject({ seen: 1, missing: 1 })
  expect(JSON.stringify(report)).not.toContain('example-1')
  expect(report.rows[1]).toMatchObject({
    decision: 'Keep local exception',
    incoming: { action: 'Ask the buyer.' },
    old: { action: 'Require approval.' },
  })
  page.once('dialog', (d) => d.accept())
  await page.keyboard.press('Escape')
  await expect(review).toHaveCount(0)
  await expect(page.locator('.lane-card').filter({ hasText: 'Require approval' }).first()).toBeVisible()
  await button('Process map').click()
  await button('Manage companies').click()
  await page.getByRole('dialog').getByText('Add company').click()
  await field('Company name').fill('Northwind')
  await button('Save company').click()
  await button('Use shared process').click()
  await field('Process owner').fill('Northwind finance')
  await field('Reviewer role').fill('Controller')
  await field('What changes').fill('Keep independent approval')
  await button('Create company draft').click()
  await expect(page.locator('.company-context')).toContainText('Keep independent approval')
  await button('Process map').click()
  await field('Company').selectOption({ label: 'Northwind' })
  await button('Open blueprint').click()
  await page.locator('.lane-card').filter({ hasText: 'Check invoice' }).first().click()
  await button('Compare SOP').click()
  await expect(button('Review saved SOP against cases')).toHaveCount(0)
  await field('Company procedure').setInputFiles(textFile('1. Check invoice.\n2. Require approval.'))
  await expect(review.getByText('Design steps without a matching SOP instruction (1)')).toBeVisible()
  await expect(added.getByLabel('Recommendation')).toHaveValue('')
  await expect(added.getByLabel('Reason')).toHaveValue('')
  await expect(review).not.toContainText('Private reviewer guidance')
  await practice.click()
  await loadLog(log)
  await expect(page.getByText(/Select a log for this company/)).toBeVisible()
  const companyDownload = page.waitForEvent('download')
  await button('Download example log').click()
  const companyLog = JSON.parse(readFileSync(await (await companyDownload).path(), 'utf8'))
  await loadLog({ ...companyLog, procedureDigest: '0'.repeat(64) })
  await expect(page.getByText(/Select a log for this company/)).toBeVisible()
  expect(companyLog.company).not.toBe('shared')
  // Synthetic fixture exercises the unverified report label in a disposable company.
  await loadLog({ ...companyLog, source: 'reported', origin: 'Synthetic legacy export' })
  await expect(review.getByText(/Reported cases · unverified/)).toBeVisible()
  await expect(review.getByText(/1 recorded · 1 missing/)).toBeVisible()
  console.log('SOP comparison, company isolation and private notes passed')
  await returnJourney(page, 'http://127.0.0.1:48969', null)
} finally {
  await browser?.close()
  if (app?.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
