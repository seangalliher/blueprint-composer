// Run after npm run build. Uses a disposable workspace.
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
      PORT: '48962',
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
  await page.goto('http://127.0.0.1:48962/?view=portfolio')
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
  const handoff = async () => {
    await button('Process details').click()
    await page.locator('.pf-tabs').getByRole('button', { name: 'Agents' }).click()
    await page.locator('.invoice-task summary').first().click()
  }
  await handoff()
  const panel = page.locator('.invoice-task')
  const check = panel.getByRole('checkbox')
  const download = button('Download handoff')
  await expect(download).toBeDisabled()
  await expect(panel.getByRole('textbox', { name: 'Task instructions' })).toHaveValue(/Trigger.Company/)
  await button('Try missing receipt').click()
  await expect(panel).toContainText('Stop and ask Receiving')
  await button('Restore receipt').click()
  await field('Company token').fill('Trigger.LegalEntity')
  await check.check()
  await button('Save handoff version').click()
  await field('Planned attempts').fill('2')
  await expect(download).toBeDisabled()
  await expect(panel).toContainText('USD 1.00')
  await check.check()
  const file = page.waitForEvent('download')
  await download.click()
  const body = (await import('node:fs')).readFileSync(await (await file).path(), 'utf8')
  expect(body).toContain('Trigger.LegalEntity')
  expect(body).toContain('Sean Galliher')
  expect(body).toContain('CC BY 4.0')
  await button('Save handoff version').click()
  await page.reload()
  await button('Open blueprint').click()
  await handoff()
  await page.getByText('Earlier handoffs').click()
  await button('Restore copy 1').click()
  await expect(field('Planned attempts')).toHaveValue('1')
  await expect(download).toBeDisabled()
  await field('Company token').fill('Trigger.Invoice')
  await expect(panel.getByRole('alert')).toBeVisible()
  console.log('Imported invoice, mapping, review reset, rehearsal, download and version recovery passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
