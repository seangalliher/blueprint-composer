// Run after npm run build. Only a disposable local workspace is used.
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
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
  const button=name=>['Graphite','Forest','Blueprint'].includes(name)
    ? page.getByRole('group',{name:'Diagram canvas'}).getByRole('button',{name})
    : page.getByRole('button',{name,exact:true})
  const record = installed ? JSON.parse(readFileSync(join(root,'composer.build.json'),'utf8')) :
    {version:'0.1.0-alpha.34',commit:'c'.repeat(40)}
  if (!installed) await page.route('**/api/build-reference',route=>route.fulfill({json:{
    packaged:true,build:{...record,label:'Company Composer '+record.version+' · Commit '+record.commit},
  }}))
  const buildText = 'Version '+record.version+' · '+(record.commit?'Build '+record.commit.slice(0,7):'Local build')
  const version = page.getByText(buildText,{exact:true})
  await button('Settings').click()
  const about=page.getByText('About Company Composer',{exact:true})
  await about.press('Enter')
  await expect(page.getByRole('link',{name:'Company Composer ↗',exact:true})).toHaveAttribute('href','https://companycomposer.com/')
  await expect(page.getByRole('link',{name:'Composer Blueprints ↗',exact:true})).toHaveAttribute('href','https://composerblueprints.com/#explorer')
  await about.press('Enter')
  await expect(version).toBeVisible()
  await version.press('Enter')
  await expect(page.locator('.settings-heading .boundary-note')).toContainText(record.commit ?? 'Local build')
  await expect(button('Copy build details')).toBeVisible()
  await checkAccess(page,'Installed version and build details')
  await version.press('Enter')
  await button('Light').click()
  await button('Forest').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','light')
  await expect(page.locator('html')).toHaveAttribute('data-palette','forest')
  await page.goto('http://127.0.0.1:48975/?view=portfolio&org=sample&section=Settings')
  await page.reload()
  await expect(version).toBeVisible()
  await expect(button('Forest')).toHaveAttribute('aria-pressed','true')
  await expect(button('Light')).toHaveAttribute('aria-pressed','true')
  const colors=page.getByRole('combobox',{name:'App colors',exact:true})
  const rootStyle=name=>page.locator('html').evaluate((el,key)=>getComputedStyle(el).getPropertyValue(key),name)
  await expect(colors).toHaveValue('match')
  const forest=await rootStyle('--pbc-drawing')
  const accent=await rootStyle('--pbc-accent')
  await colors.focus()
  await page.keyboard.press('ArrowDown')
  await expect(colors).toHaveValue('graphite')
  const graphite=await rootStyle('--pbc-accent')
  expect(graphite).not.toBe(accent)
  expect(await rootStyle('--pbc-drawing')).toBe(forest)
  await button('Blueprint').click()
  await page.reload()
  await expect(colors).toHaveValue('graphite')
  await expect(button('Blueprint')).toHaveAttribute('aria-pressed','true')
  expect(await rootStyle('--pbc-accent')).toBe(graphite)
  expect(await rootStyle('--pbc-drawing')).not.toBe(forest)
  await checkAccess(page,'Independent canvas and app colors')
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
  await expect(version).toBeVisible()
  await page.goBack()
  await expect(button('Connections')).toHaveAttribute('aria-pressed','true')
  await button('Appearance').click()
  await page.setViewportSize({width:320,height:720})
  await version.click()
  await expect(button('Copy build details')).toBeVisible()
  console.log('Settings verified · '+buildText)
  for (const name of ['Blueprint','Forest','Graphite']) {
    await button(name).click()
    await expect(page.locator('html')).toHaveAttribute('data-palette',name.toLowerCase())
    expect(await page.locator('.pf-main').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  }
  await expect(page.locator('html')).toHaveAttribute('data-interface','graphite')
  await colors.selectOption('match')
  await button('Forest').click()
  await expect(page.locator('html')).toHaveAttribute('data-interface','forest')
  await checkAccess(page,'Matched dark canvas and app colors')
  await page.setViewportSize({width:1280,height:840})
  await button('Process map').click()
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
