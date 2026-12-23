// Run after npm run build. Uses two disposable local workspaces.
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
      PORT: '48977',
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
  await page.goto('http://127.0.0.1:48977/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()
  const add = async () => {
    await field('Local owner role').fill('Finance')
    await page.getByRole('checkbox').check()
    await button('Add to my library').click()
    await button('Process details').click()
    await expect(page.getByText('Open blueprint editor')).toBeVisible()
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
  await add()
  await library()
  await button('My library').click()
  await button('Customize & export Invoice exception triage').click()
  await field('Collection name').fill('Regional invoice review')
  await field('App title').fill('Regional workbench')
  await field('Reviewer role').fill('Regional controller')
  await page.getByRole('textbox', { name: /Matching skill prompt/ }).fill('Compare the regional warehouse receipts.')
  await button('Apply to preview').click()
  await expect(page.getByRole('heading', { name: 'Regional workbench' })).toBeVisible()
  await page.getByRole('checkbox').check()
  const download = page.waitForEvent('download')
  await button('Download collection').click()
  const path = join(dir, 'blueprint.json')
  await (await download).saveAs(path)
  await field('Local owner role').fill('Controller')
  await button('Save as new local collection').click()
  await button('Process details').click()
  await expect(page.getByText('Open blueprint editor')).toBeVisible()
  app.stdin.end()
  await once(app, 'exit')
  await start('destination')
  await page.goto('http://127.0.0.1:48977/?view=portfolio')
  await library()
  await expect(page.getByText('Regional invoice review')).toHaveCount(0)
  await page.locator('input[type=file]').setInputFiles(path)
  await add()
  await expect(page.getByText(/Reviewer · Regional controller/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Regional workbench' })).toBeVisible()
  await expect(page.getByText(/Seven linked designs/)).toBeVisible()
  await page.getByText('Skill · Three-way matching', { exact: true }).click()
  await expect(page.getByText('Compare the regional warehouse receipts.', { exact: true })).toBeVisible()
  console.log('Collection preview, import, customization, save, download and reimport passed.')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
