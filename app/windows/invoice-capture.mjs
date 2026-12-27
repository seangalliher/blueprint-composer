// Local media study for #130. Start in app with the November 2026 catalog and --installed.
import { writeFileSync, readFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Pass --installed to exercise the shipped runtime, API and UI without touching user data.
const installed = process.argv.includes('--installed')
if (!installed) throw Error('Capture requires an installed build')
const dir = mkdtempSync(join(tmpdir(), 'invoice-capture-'))
const root = join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current')
const runtime = join(root, 'runtime', 'node.exe')
const launch = (workspace) =>
  spawn(runtime, ['dist-server/index.js'], {
    cwd: join(root, 'app'),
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
  mkdirSync(join(dir, 'source'))
  copyFileSync(process.env.PBC_CATALOG_WORKBOOK, join(dir, 'source', 'microsoft-bpc-2026-11.xlsx'))
  await start('source')
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1100, height: 860 }, deviceScaleFactor: 2 })
  const errors = []
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === 'http://127.0.0.1:48969') return route.continue()
    errors.push('External request')
    return route.abort()
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', () => errors.push('Page error'))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('http://127.0.0.1:48969/?view=portfolio&section=Business%20Process%20Catalog')
  const field = (name) => page.getByLabel(name, { exact: true })

  const folder = 'build/cut130/'
  mkdirSync(folder, { recursive: true })
  writeFileSync(folder + 'capture.json', '{}')
  const shot = async (name) => {
    await page.waitForTimeout(420)
    await page.screenshot({ path: folder + name + '.png' })
  }
  await page.getByPlaceholder('Process, scenario or ID').fill('75.50.020.000')
  if (await button('Load Microsoft catalog').isVisible()) await button('Load Microsoft catalog').click()
  const row = page.locator('button.pf-row').filter({ hasText: '75.50.020.000' })
  await row.waitFor({ timeout: 60000 })
  await shot('find')
  await row.click()
  await field('Owner role').fill('Regional controller')
  const steps = page.locator('textarea[name=steps]')
  await steps.fill((await steps.inputValue()) + '\nCheck regional invoice reference')
  await shot('tailor')
  await button('Create workflow blueprint').click()
  await expect(
    page.locator('.lane-card').filter({ hasText: 'Check regional invoice reference' }),
  ).toBeVisible()
  await page.locator('.lane-card[data-kind=approval]').first().scrollIntoViewIfNeeded()
  await shot('map')
  await button('What if?').click()
  const sheet = page.getByRole('dialog', { name: 'What if?' })
  const volume = sheet.getByLabel('Monthly cases', { exact: true })
  await expect(volume).toHaveValue('1000')
  await expect(sheet.getByRole('status')).toContainText('without AI costs less')
  console.log(await sheet.getByRole('status').innerText())
  await shot('low')
  await sheet.getByText('Monthly staff hours', { exact: true }).scrollIntoViewIfNeeded()
  await sheet
    .getByText('Monthly staff hours', { exact: true })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await expect(sheet).toContainText('52 h released')
  await shot('hours')
  await volume.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const slider = sheet.getByRole('slider')
  await expect(slider).toHaveValue('0')
  const cash = sheet.getByRole('status')
  await expect(cash).toContainText('-$5,064.00')
  for (let i = 1; i <= 25; i++) {
    await slider.press('ArrowRight')
    await expect(slider).toHaveValue(String(i))
    await page.screenshot({ path: folder + 'change' + i + '.png' })
    if (i === 23) await expect(cash).toContainText('without AI costs less')
    if (i === 24) await expect(cash).toContainText('AI leads')
  }
  await expect(sheet.getByRole('status')).toContainText('AI leads')
  console.log(await sheet.getByRole('status').innerText())
  await expect(cash).toContainText('$264.00')
  await shot('high')
  await page.keyboard.press('Escape')
  await button('Process details').click()
  await button('Create workflow').click()
  await button('Continue').click()
  await expect(page.getByRole('dialog', { name: 'Create workflow' })).toContainText('1 approval stays manual')
  await shot('workflow')
  await page.goto('http://127.0.0.1:48969/?view=portfolio')
  await button('Blueprint library').click()
  await button('Community').click()
  await page.getByRole('button', { name: /Complete collection/ }).click()
  await expect(page.getByText(/2 units more than the receipt confirms/)).toBeVisible()
  await shot('sample')
  expect(errors).toEqual([])
  const { version, commit, runId } = JSON.parse(readFileSync(join(root, 'composer.build.json'), 'utf8'))
  writeFileSync(
    folder + 'capture.json',
    JSON.stringify(
      { version, commit, runId, process: '75.50.020.000', catalog: '2026-11', monthlyCases: 1000 },
      null,
      2,
    ),
  )
} finally {
  await browser?.close()
  if (app?.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
