// Run after npm run build. Only a disposable local workspace is used.
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'company-browser-'))
const installed = process.argv.includes('--installed')
const root = join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current')
const app = spawn(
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
app.stderr.pipe(process.stderr)
let browser
try {
  await Promise.race([
    once(app.stdout, 'data'),
    once(app, 'exit').then(() => {
      throw Error('Startup failed')
    }),
  ])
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
  await page.locator('select[name=blueprint]').selectOption('invoice-exception-triage')
  await field('Business area').fill('Source to pay')
  await field('Owner role').fill('Group finance')
  await button('Save process').click()
  await expect(button('Edit process details').or(page.getByText('Edit process details'))).toBeVisible()
  for (const name of ['Parent', 'Joint venture']) {
    await add(name)
    await button('Use shared process').click()
    await field('Process owner').fill(name + ' finance')
    await field('Reviewer role').fill(name + ' lead')
    await field('What changes').fill(name + ' policy')
    await button('Create company draft').click()
    await expect(page.locator('.company-context').getByText(name + ' policy')).toBeVisible()
    await expect(field('Company').locator('option:checked')).toHaveText(name)
  }
  await page.goto('http://127.0.0.1:48966/?view=portfolio')
  await expect(button('Open blueprint')).toBeVisible()

  const dialog = page.getByRole('dialog')
  const select = (name, value) => dialog.getByRole('combobox', { name }).selectOption(value)
  for (const [company, pack] of [
    ['Parent', 'Acquisition'],
    ['Joint venture', 'Joint venture'],
    ['Parent', 'Professional services'],
  ]) {
    await field('Company').selectOption({ label: company })
    await button('Company design').click()
    await select('Starting point', pack)
    await expect(dialog).toContainText('Source to pay')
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
    await expect(dialog.getByRole('combobox', { name: 'Starting point' })).toHaveValue(pack)
    if (pack === 'Professional services') {
      await button('Review').click()
      await dialog.getByText('Previous versions').click()
      await button('Copy to draft').click()
      await button('Capabilities').click()
      await expect(dialog.getByRole('combobox', { name: 'Starting point' })).toHaveValue('Acquisition')
      page.once('dialog', (d) => d.accept())
    }
    await button('Close dialog').click()
  }
  console.log('Three company designs, isolated drafts, ERP gaps and local recovery passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
