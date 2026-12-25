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
      PORT: '48975',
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
  const field = (name) => page.getByLabel(name, { exact: true })
  const violations = []
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text())) violations.push(message.text())
  })
  for (const [system, explicit] of [
    ['dark', ''],
    ['light', ''],
    ['dark', 'light'],
    ['light', 'dark'],
  ]) {
    await page.emulateMedia({ colorScheme: system })
    await page.goto('http://127.0.0.1:48975/?view=portfolio&org=sample&theme=' + explicit)
    for (let i = 0; i < 2; i++) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', explicit || system, { timeout: 2000 })
      await expect(page.locator('.lane-card').first()).toBeVisible()
      if (!i) await page.reload()
    }
  }
  const button=name=>page.getByRole('button',{name,exact:true})
  await button('Settings').click()
  await button('Light').click()
  await button('Forest').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  await expect(page.locator('html')).toHaveAttribute('data-palette','forest')
  await page.goto('http://127.0.0.1:48975/?view=portfolio&org=sample&section=Settings')
  await page.reload()
  await expect(button('Forest')).toHaveAttribute('aria-pressed','true')
  await expect(button('Light')).toHaveAttribute('aria-pressed','true')
  await button('System').click()
  await page.emulateMedia({colorScheme:'dark'})
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await button('Appearance').focus()
  await page.keyboard.press('Tab')
  await expect(button('Connections')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Connections are disabled in the sample organization.')).toBeVisible()
  await button('Diagnostics').click()
  await expect(page.getByRole('heading',{name:'Workspace diagnostics'})).toBeVisible()
  await page.goBack()
  await expect(button('Connections')).toHaveAttribute('aria-pressed','true')
  await button('Appearance').click()
  await page.setViewportSize({width:320,height:720})
  for (const name of ['Blueprint','Forest','Graphite']) {
    await button(name).click()
    await expect(page.locator('html')).toHaveAttribute('data-palette',name.toLowerCase())
    expect(await page.locator('.pf-main').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  }
  await page.setViewportSize({width:1280,height:840})
  await button('Portfolio').click()
  await page.emulateMedia({ forcedColors: 'active' })
  await page.getByRole('button',{name:/^Strategy( ·|$)/}).click()
  await expect(field('Company objective')).toBeVisible()
  expect(violations).toEqual([])
  console.log('Compiled-server theme startup, reload, overrides and forced colors passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
