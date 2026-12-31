// Run after npm run build. Uses a disposable workspace.
import { importReviewedProcess } from './import-check.mjs'
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
      PORT: '48979',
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
  await page.goto('http://127.0.0.1:48979/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const add = async () => {
    await field('Local owner role').fill('Finance')
    await page.getByRole('checkbox').check()
    await importReviewedProcess(page, 'Finance')
  }
  await expect(page.getByRole('heading', { name: 'Start your process map' })).toBeVisible()
  const preview = page.locator('details.starter-preview')
  await expect(preview.locator('.lane-card')).toHaveCount(0)
  await preview.locator('summary').press('Enter')
  await expect(preview.locator('.lane-card').first()).toBeVisible()
  await preview.locator('summary').press('Enter')
  await expect(preview.locator('.lane-card')).toHaveCount(0)
  await button('Choose or create a Copilot Studio environment').click()
  await expect(page.getByRole('heading', { name: 'Connections' })).toBeVisible()
  await button('Process map').click()
  await button('Browse blueprints').click()
  await button('Community').click()
  await checkAccess(page, 'Community starters')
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
  const shot = async (name) => {
    if (process.argv.includes('--screens')) {
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'build/' + name + '.png' })
    }
  }
  await button('Process map').click()
  const overlay = page.getByRole('combobox', { name: 'Diagram overlay' })
  await field('Search portfolio').fill('AP owner reviews')
  await expect(page.locator('.diagram-detail strong')).toContainText('AP owner reviews')
  await field('Search portfolio').fill('invoice')
  for (const layer of ['People', 'Agents', 'Apps', 'Workflows']) {
    await overlay.selectOption(layer)
    await expect(page.locator('.lane-layers button[data-layer=' + layer + ']')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.locator('.lane-card[data-dim=false]').first()).toBeVisible()
  }
  await overlay.selectOption('')
  await shot('map13')
  await checkAccess(page, 'Portfolio map')
  const previousSize = page.viewportSize()
  const expandedText = await page.addStyleTag({content:
    '* {line-height:1.5!important;letter-spacing:0.12em!important;word-spacing:0.16em!important} p {margin-bottom:2em!important}'})
  try {
    await page.setViewportSize({width:320,height:640})
    const brand = await page.locator('.pf-brand').boundingBox()
    const cookbook = await page.locator('.pf aside > a').boundingBox()
    expect(brand.x + brand.width).toBeLessThanOrEqual(cookbook.x)
    expect(cookbook.x + cookbook.width).toBeLessThanOrEqual(320)
    const description = page.locator('.map-preview .diagram-detail p').first()
    await expect(description).toBeVisible()
    expect(await description.evaluate(p => p.scrollHeight <= p.clientHeight)).toBe(true)
  } finally {
    await expandedText.evaluate(style => style.remove())
    await page.setViewportSize(previousSize)
  }
  for (const colorScheme of ['light','dark']) {
    await page.emulateMedia({forcedColors:'active', colorScheme})
    const line = page.locator('.map-preview .lane-lines > path').first()
    await expect(line).toBeAttached()
    expect(await line.evaluate(path => {
      const foreground = getComputedStyle(path.closest('.lane-board')).color
      const marker = path.closest('svg').querySelector('marker path')
      return getComputedStyle(path).stroke === foreground && getComputedStyle(marker).fill === foreground
    })).toBe(true)
    await expect(button('Process map')).toHaveCSS('outline-style','solid')
  }
  await page.emulateMedia({forcedColors:'none',colorScheme:null})
  await page.locator('.area-heading').first().click()
  await overlay.selectOption('Controls')
  await expect(page.locator('.lane-caption')).toContainText('Enforcement unverified')
  await page.locator('.lane-card[data-kind=agent]').first().click()
  await expect(page.locator('.lane-caption')).toContainText('delegated permissions')
  await page.locator('.lane-card[data-kind=action]').first().click()
  await expect(page.locator('.lane-caption')).toContainText('reconcile its receipt')
  await page.locator('.lane-card[data-kind=approval]').first().click()
  await expect(page.locator('.lane-caption')).toContainText('approval of the exact requested change')
  const chosen = await page.locator('.diagram-detail strong').innerText()
  const controls = page.getByRole('dialog',{ name:'Invoice controls' })
  await button('Test controls').click()
  await expect(controls).toContainText(chosen)
  await controls.getByLabel('Example case').selectOption('duplicate')
  await expect(controls.getByRole('status')).toContainText('Duplicate')
  await controls.getByLabel('After review').selectOption('company')
  await expect(controls.getByRole('status')).toContainText('Stale evidence')
  await controls.getByLabel('Example case').selectOption('uncertain')
  await expect(controls.getByRole('status')).toContainText('Unknown result')
  const readback=controls.getByLabel('Simulated ERP readback')
  await readback.selectOption('prior')
  await expect(controls.getByRole('status')).toContainText('different request')
  await readback.selectOption('ambiguous')
  await expect(controls.getByRole('status')).toContainText('Do not retry')
  await readback.selectOption('matched')
  await expect(controls.getByRole('status')).toContainText('Original request confirmed')
  await controls.getByLabel('After review').selectOption('company')
  await expect(controls.getByRole('status')).toContainText('Stale evidence')
  await expect(controls.getByRole('status')).toContainText('Original request confirmed')
  await controls.getByLabel('Example case').selectOption('denied')
  await expect(readback).toHaveCount(0)
  await expect(controls).toContainText('AP clerk · USER-12')
  await expect(controls).toContainText('AP owner · USER-12')
  await expect(controls.getByRole('status')).toContainText('Denied')
  await controls.getByLabel('Example case').selectOption('unidentified')
  await expect(controls.getByRole('status')).toContainText('Control unavailable')
  await expect(controls).toContainText('No request sent')
  await controls.getByLabel('Example case').selectOption('uncertain')
  await expect(readback).toHaveValue('pending')
  await readback.selectOption('reviewer')
  await expect(controls.getByRole('status')).toContainText('Reviewer identity')
  await readback.selectOption('account')
  await expect(controls.getByRole('status')).toContainText('Connector identity')
  await expect(controls.getByRole('status')).toContainText('Unknown result')
  await readback.selectOption('edited')
  await expect(controls.getByRole('status')).toContainText('Receipt differs')
  await controls.locator('summary').click()
  await checkAccess(page, 'Invoice controls')
  await shot('controls121')
  await page.setViewportSize({ width:320,height:640 })
  await expect.poll(()=>controls.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width:1280,height:800 })
  await page.keyboard.press('Escape')
  await expect(controls).toHaveCount(0)
  await button('Flow').click()
  await button('Test controls').click()
  await expect(controls).toContainText(chosen)
  await page.keyboard.press('Escape')
  await shot('flow13')
  await checkAccess(page, 'Flow with controls')
  await expect(overlay).toHaveValue('Controls')
  await expect(page.locator('.canvas-count')).toContainText('approval of the exact requested change')
  await overlay.selectOption('Cost')
  await expect(page.locator('.canvas-count')).toContainText('Cost unknown')
  await expect(page.locator('.canvas-count')).toContainText('credits')
  await expect(page.locator('.canvas-count')).toBeVisible()
  await button('Open blueprint').click()
  await expect(overlay).toHaveValue('Cost')
  await button('Swimlanes').click()
  await overlay.selectOption('Readiness')
  await expect(page.locator('.lane-caption')).toContainText('runtime unverified')
  await page.locator('.lane-card[data-kind=approval]').first().click()
  await button('View implementation').click()
  await expect(page.locator('.map-step')).toContainText(chosen)
  await button('Return to step').click()
  await expect(page.locator('.lane-card[aria-pressed=true]')).toContainText(chosen)
  await button('Process map').click()
  await expect(field('Search portfolio')).toHaveValue('invoice')
  await expect(field('Business area')).not.toHaveValue('')
  await expect(overlay).toHaveValue('Readiness')
  await expect(page.locator('.diagram-detail strong')).toHaveText(chosen)
  await button('Hide areas').click()
  await button('Show areas').click()
  await button('Explore Northwind').click()
  await shot('tour13')
  await page.locator('.area-heading[data-focus=true]').click()
  await page.locator('.pf-row[data-focus=true]').click()
  await button('Accounts payable').first().click()
  await button('Blueprint').click()
  // A sticky role column must never hide the focused step, including on reverse Tab.
  const paper = page.locator('.lane-scroll:visible').first()
  const before = paper.locator('.lane-card[aria-pressed=true]')
  const selection = await before.getAttribute('aria-label')
  await expect(paper).toHaveAttribute('data-pinned', 'true')
  await page.setViewportSize({ width: 320, height: 450 })
  await expect(paper).toHaveAttribute('data-pinned', 'false')
  const last = paper.locator('.lane-card').last()
  const prior = paper.locator('.lane-card').nth(-2)
  await prior.focus()
  for (const [key, target] of [['Tab', last], ['Shift+Tab', prior]]) {
    await page.keyboard.press(key)
    await expect(target).toBeFocused()
    await expect.poll(() => target.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const pane = el.closest('.lane-scroll').getBoundingClientRect()
      return rect.left >= pane.left && rect.right <= pane.right &&
        el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })).toBe(true)
  }
  await expect(before).toHaveAttribute('aria-label', selection)
  await page.setViewportSize({ width: 1280, height: 800 })
  await button('Pause').click()
  await button('Process map').click()
  await button('Resume tour').click()
  await expect(page.getByText('Tour · 4 of 8')).toBeVisible()
  await page.locator('.pf-tabs button[data-focus=true]').click()
  await page.locator('.pf-row[data-focus=true]').click()
  await button('Run duplicate check').click()
  await expect(page.getByText('Duplicate note prevented')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Resolution note already exists' }).uncheck()
  await button('Run receipt check').click()
  await expect(page.getByText('AP review needed')).toBeVisible()
  await button('View outcomes').click()
  await button('Finish tour').click()
  await button('Company model').first().click()
  await page.getByRole('group',{name:'Browse company model'}).getByRole('button',{name:'AI agents'}).click()
  await page.getByText('How many agents handle supplier communications?').click()
  await expect(page.getByText('2 of 2 components matched')).toBeVisible()
  await page.getByLabel('Hide outgoing requests in Studio').check()
  await expect(page.getByText('1 of 2 components matched')).toBeVisible()
  const refresh=page.getByLabel('Simulate an inventory refresh')
  await refresh.selectOption('changed')
  await expect(page.getByText('0 of 2 components matched')).toBeVisible()
  await expect(page.getByText(/The incoming agent changed/)).toBeVisible()
  await refresh.selectOption('denied')
  await expect(page.getByText('Registry comparison unavailable')).toBeVisible()
  await expect(page.locator('.supplier-example')).not.toContainText('Northwind partner')
  await expect(page.locator('.supplier-example')).not.toContainText('Identity verified')
  await checkAccess(page,'Denied registry refresh')
  await refresh.selectOption('current')
  await expect(page.getByText('1 of 2 components matched')).toBeVisible()
  await page.getByText('What should the buyer check?').click()
  await checkAccess(page,'Northwind supplier agent review')
  await page.goBack()
  await page.setViewportSize({ width: 640, height: 400 })
  await page.emulateMedia({ forcedColors: 'active' })
  await shot('small13')
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('link', { name: 'Exit sample' }).click()
  await expect(page.getByRole('heading', { name: 'Process portfolio' })).toBeVisible()
  await button('Open blueprint').click()
  await expect(page.locator('.drawing-room .lane-board')).toBeVisible()
  console.log('Portfolio, overlays, implementation, return path and sample tour passed.')
  const journal = join(dir, 'source', 'guided-operation.json')
  const url = 'https://copilotstudio.microsoft.com/environments/00000000-0000-4000-8000-000000000001/flows/00000000-0000-4000-8000-000000000002'
  const marker = { operation: 'test', url, name: 'PBC Finance marker check abcdef12' }
  writeFileSync(journal, JSON.stringify({ ...marker, id: 'first' }))
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('http://127.0.0.1:48979/?view=portfolio')
  await expect(page.getByText(marker.name, { exact: true })).toBeVisible()
  const workflow = page.getByRole('link', { name: /Open workflow in Studio/ })
  await expect(workflow).toHaveAttribute('href', url)
  const acknowledge = button('I verified the workflow is inactive')
  await expect(acknowledge).toBeVisible()
  writeFileSync(journal, JSON.stringify({ ...marker, id: 'second' }))
  const denied = page.waitForResponse(r => r.url().endsWith('/recovery/acknowledge'))
  await acknowledge.click()
  expect((await denied).status()).toBe(409)
  await expect(acknowledge).toHaveCount(0)
  await expect(workflow).toHaveCount(0)
  expect(existsSync(journal)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })
  await button('Refresh').click()
  await expect(workflow).toHaveAttribute('href', url)
  await acknowledge.click()
  await expect(page.getByText('Check Studio before continuing')).toHaveCount(0)
  expect(existsSync(journal)).toBe(false)
  console.log('Stale acknowledgement refused and refreshed recovery confirmed locally.')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
