// Run after npm run build. Uses a disposable workspace.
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
const root = installed ? join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current') : ''
const runtime = installed ? join(root, 'runtime', 'node.exe') : process.execPath
const launch = (workspace) =>
  spawn(runtime, ['dist-server/index.js'], {
    cwd: installed ? join(root, 'app') : process.cwd(),
    env: {
      SYSTEMROOT: process.env.SYSTEMROOT,
      USERPROFILE: process.env.USERPROFILE,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      PORT: '48976',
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
  await page.goto('http://127.0.0.1:48976/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()
  const add = async () => {
    await field('Local owner role').fill('Finance')
    await page.getByRole('checkbox').check()
    await button('Add to my library').click()
    await expect(page.locator('.drawing-room .lane-board')).toBeVisible()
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
  await page.setViewportSize({ width: 1280, height: 800 })
  const dialog = page.getByRole('dialog', { name: 'Invoice design lab' })
  const compare = async () => {
    await button('Compare').click()
    await expect(dialog).toBeVisible()
  }
  const review = async (name) => {
    await expect(button(name)).toBeDisabled()
    await dialog.getByRole('checkbox').check()
    await expect(button(name)).toBeDisabled()
    await dialog.getByRole('textbox', { name: /Confirm owner/ }).fill('Finance')
    await button(name).click()
    await expect(dialog).toHaveCount(0)
  }
  await compare()
  if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/lab.png' })
  const card = dialog.locator('.lane-card').first()
  await expect(card).toBeInViewport()
  await expect(card).toHaveCSS('position', 'absolute')
  await button('Monthly economics').click()
  await button('Pin estimate').click()
  await dialog.getByText('Volume, quality and rates').click()
  await dialog.getByLabel('Per credit').fill('0.5')
  await button('Pin estimate').click()
  await dialog.getByText('Saved estimates (2)').click()
  await button('Copy v1').click()
  await expect(dialog.getByLabel('Per credit')).toHaveValue('0.01')
  await dialog.getByText('Volume, quality and rates').click()
  await dialog
    .locator('.modal-inner > header')
    .first()
    .evaluate((el) => (el.closest('.modal').scrollTop = 0))
  if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/econ.png' })
  await dialog.getByText('Compare with case evidence').click()
  await button('Try synthetic cases').click()
  await expect(dialog.getByText(/240 credits vs 220 modeled/)).toBeVisible()
  await dialog.getByLabel('Case evidence JSON').fill('{}')
  await expect(dialog.getByText(/Check the JSON/)).toBeVisible()
  await button('Case replay').click()
  const scrub = dialog.getByRole('slider')
  await dialog.getByRole('button', { name: /Manual/ }).click()
  await dialog.getByText('Redesign steps and control review').click()
  await expect(dialog.getByText(/Required collection bindings/)).toBeVisible()
  await dialog.getByRole('button', { name: /Assisted/ }).click()
  const trace = dialog.locator('.redesign-trace')
  await trace.getByRole('button',{name:/Trace back from/}).click()
  await expect(trace.getByRole('combobox')).toBeFocused()
  await expect(trace).toContainText('Manual · 2 linked steps')
  await expect(trace).toContainText('Re-enter the same facts')
  await dialog.getByRole('combobox', { name: 'Case', exact: true }).selectOption('Matched')
  await trace.locator('summary').click()
  await expect(trace).toContainText('1% · Escalate the price variance')
  await button('Play replay').click()
  await expect(scrub).toHaveValue('1')
  await button('Pause replay').click()
  await button('Reset replay').click()
  await expect(scrub).toHaveValue('0')
  await dialog.getByRole('combobox', { name: 'Case', exact: true }).selectOption('Timed out')
  await scrub.press('End')
  await expect(dialog.locator('.lab-controls')).toContainText('timed out')
  await dialog.getByRole('button', { name: /Prevention/ }).click()
  await dialog.getByRole('combobox', { name: 'Case', exact: true }).selectOption('Short receipt')
  await trace.getByRole('combobox').selectOption({index:1})
  await expect(trace).toContainText('Prevention · 3 linked steps')
  await trace.locator('summary').click()
  await expect(trace).toContainText('1% · Hold for Receiving')
  await checkAccess(page,'Redesign controls')
  await page.setViewportSize({width:390,height:844})
  expect(await trace.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true)
  await page.setViewportSize({width:1280,height:800})
  await dialog.getByText('Change assumptions').click()
  await dialog.getByLabel('Precheck minutes').fill('30')
  await scrub.press('End')
  await expect(dialog.locator('.lab-controls')).toContainText('$33.00')
  await review('Promote to local draft')
  await page.reload()
  await button('Open blueprint').click()
  await expect(page.locator('.lane-card')).toHaveCount(13)
  await compare()
  await dialog.getByRole('button', { name: /Assisted/ }).click()
  await review('Restore baseline')
  await expect(page.locator('.lane-card')).toHaveCount(10)
  console.log('Invoice comparison, replay, owner review, promotion, restart and restoration passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
