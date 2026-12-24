// Run after npm run build. Uses a disposable workspace.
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
  await button('Save revision').click()
  await expect(button('Edit diagram')).toBeVisible()
  await button('Portfolio').click()
  await page.reload()
  await button('Open blueprint').click()
  await page.locator('.lane-card').filter({ hasText: 'Check invoice' }).first().click()
  await button('Compare SOP').click()
  await field('Revised procedure').setInputFiles(textFile('1. Check invoice.\n2. Ask the buyer.'))
  const review = page.getByRole('dialog', { name: 'Compare SOP' })
  await expect(review.getByText(/1 of 2 original steps/)).toBeVisible()
  await expect(review.getByText('Local edit')).toBeVisible()
  await review.getByLabel('Compare with').selectOption('step-2')
  await review.getByLabel('Recommendation').last().selectOption('Keep local exception')
  await review.getByLabel('Reason').last().fill('Retain independent approval')
  await checkAccess(page, 'SOP comparison')
  const downloading = page.waitForEvent('download')
  await button('Download review').click()
  const report = JSON.parse(readFileSync(await (await downloading).path(), 'utf8'))
  expect(report.rows[1]).toMatchObject({
    decision: 'Keep local exception',
    incoming: { action: 'Ask the buyer.' },
    old: { action: 'Require approval.' },
  })
  page.once('dialog', (d) => d.accept())
  await page.keyboard.press('Escape')
  await expect(review).toHaveCount(0)
  await expect(page.locator('.lane-card').filter({ hasText: 'Require approval' }).first()).toBeVisible()
  console.log('SOP comparison and private notes passed')
} finally {
  await browser?.close()
  if (app?.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
