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
      PORT: '48978',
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
  const desktop = process.argv.includes('--desktop-dark')
  const viewport = desktop ? { width: 1600, height: 900 } : { width: 1280, height: 800 }
  const page = await browser.newPage({ viewport, colorScheme: desktop ? 'dark' : 'light' })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('http://127.0.0.1:48978/?view=portfolio')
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
  await expect(page.locator('html')).toHaveAttribute('data-theme', desktop ? 'dark' : 'light')
  const lane = page.locator('.lane-scroll')
  await expect(page.locator('.lane-card')).toHaveCount(10)
  const agent = page.locator('.lane-card[data-kind=agent]').first()
  await page.setViewportSize({ width: 640, height: 400 })
  await agent.dblclick()
  await expect(field('Rename selected step')).toBeVisible()
  await field('Rename selected step').press('Escape')
  await button('Close editor').click()
  await page.setViewportSize(viewport)
  await agent.dblclick()
  const inline = field('Rename selected step')
  await inline.fill('Review the invoice discrepancy')
  await inline.press('Enter')
  await expect(agent).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Step name', exact: true })).toHaveValue(
    'Review the invoice discrepancy',
  )
  expect(await lane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await button('Zoom in lanes').click()
  const zoom = await page.getByRole('button',{name:/^Fit .*swimlanes$/}).innerText()
  await button('Flow').click()
  await button('Diagram view').click()
  await expect(page.locator('.react-flow__node.selected')).toContainText('Review the invoice discrepancy')
  await button('Undo edit').click()
  await expect(page.getByRole('textbox', { name: 'Step name', exact: true })).not.toHaveValue(
    'Review the invoice discrepancy',
  )
  await button('Redo edit').click()
  await button('Swimlanes').click()
  await expect(page.locator('.react-flow__node:visible')).toHaveCount(0)
  expect(await page.getByRole('button',{name:/^Fit .*swimlanes$/}).innerText()).toBe(zoom)
  await expect(agent).toHaveAttribute('aria-pressed', 'true')
  await button('Close inspector').click()
  await agent.focus()
  const beforeRename = await lane.evaluate(el => [el.scrollLeft, el.scrollTop])
  await page.keyboard.press('F2')
  await inline.fill('Temporary')
  await inline.press('Escape')
  await expect(agent).toBeFocused()
  expect(await lane.evaluate(el => [el.scrollLeft, el.scrollTop])).toEqual(beforeRename)
  await expect(page.getByRole('textbox', { name: 'Step name', exact: true })).toHaveValue(
    'Review the invoice discrepancy',
  )
  await page.setViewportSize({ width: 640, height: 400 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await expect(button('Save revision')).toBeInViewport()
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  await page.emulateMedia({ forcedColors: 'none' })
  await page.setViewportSize(viewport)
  page.once('dialog', (d) => d.accept())
  await page.reload()
  await button('Open blueprint').click()
  await button('Restore draft').click()
  await expect(agent).toContainText('Review the invoice discrepancy')
  page.once('dialog', (d) => d.accept())
  await button('Close editor').click()
  await expect(agent).not.toContainText('Review the invoice discrepancy')
  await button('Edit diagram').click()
  const dlg = page.locator('.studio')
  await dlg.getByRole('button', { name: /^Fit .*swimlanes$/ }).click()

  const card = dlg.locator('.lane-card').first()
  const target = dlg.locator('.lane-band').nth(1).locator('div')
  const a = await card.boundingBox(),
    t = await target.boundingBox()
  await page.mouse.move(a.x + 30, a.y + 12)
  await page.mouse.down()
  await page.mouse.move(t.x + t.width + 35, t.y + 20, { steps: 12 })
  await page.mouse.up()
  await expect(dlg.getByLabel('Responsible role')).toHaveValue('Read-only systems')
  await button('Undo edit').click()
  for (const layer of ['People', 'Agents', 'Workflows', 'Apps']) {
    await dlg.locator('.lane-layers button[data-layer=' + layer + ']').click()
    await expect(dlg.locator('.lane-card[data-dim=true]').first()).toBeVisible()
  }
  await expect(dlg.getByLabel('Step name')).toHaveValue(/AP owner/)
  await dlg.getByLabel('Step name').fill('Finance reviews the proposal')
  await button('Undo edit').click()
  await expect(dlg.getByLabel('Step name')).toHaveValue(/AP owner/)
  await button('Redo edit').click()
  const impact = dlg.locator('.studio-control-changes')
  await dlg.getByLabel('Responsible role').fill('Unassigned')
  await expect(impact.locator('summary')).toContainText('Needs attention')
  await impact.locator('summary').click()
  await expect(impact).toContainText('Assign a control owner')
  await dlg.getByLabel('Responsible role').fill('Finance reviewer')
  await expect(impact).toContainText('Draft · Finance reviewer')
  await expect(impact).not.toContainText('Needs attention')
  await button('Undo edit').click()
  await expect(impact).toContainText('Assign a control owner')
  await button('Redo edit').click()
  await button('Flow').click()
  await expect(impact).toContainText('Draft · Finance reviewer')
  await button('Swimlanes').click()
  await page.locator('.studio-actions button[aria-expanded]').click()
  const branch = dlg.getByRole('textbox', { name: /Route to Proposed AP resolution/ })
  await branch.fill('')
  await button('Save revision').click()
  await expect(dlg.getByRole('alert')).toContainText('distinct, labeled outcome branches')
  await branch.fill('Approved')
  await branch.locator('../..').getByRole('button', { name: 'Insert on this route' }).click()
  await expect(page.locator('select[name=edge] option:checked')).toContainText('Approved')
  await dlg.getByLabel('New task').fill('Verify review record')
  await dlg.getByLabel('Task instructions').fill('Check the review reference.')
  await dlg.locator('select[name=source]').selectOption({ index: 1 })
  await button('Add to diagram').click()
  await expect(dlg.getByLabel('Step name')).toHaveValue('Verify review record')
  await expect(dlg.locator('.lane-card')).toHaveCount(11)
  await impact.locator('summary').click()
  await expect(impact).toContainText('Approved → Verify review record')
  await checkAccess(page,'Review control edits')
  await impact.getByRole('button', {name:'Edit Finance reviews the proposal'}).click()
  await expect(dlg.getByLabel('Step name')).toBeFocused()
  await expect(dlg.getByLabel('Responsible role')).toHaveValue('Finance reviewer')
  await button('Save revision').click()
  await expect(button('Edit diagram')).toBeVisible()
  await button('Portfolio').click()
  await page.reload()
  await button('Open blueprint').click()
  await expect(page.locator('.lane-card').getByText('Finance reviews the proposal')).toBeVisible()
  await expect(page.locator('.lane-card')).toHaveCount(11)
  await expect(page.locator('.lane-band').getByText('Finance reviewer')).toBeVisible()
  const comparison=page.getByRole('dialog',{name:'Trace changes'})
  await page.locator('.lane-card').getByText('Verify review record').click()
  await button('Trace changes').click()
  await expect(comparison).toContainText('Later steps without a source · 1')
  const checks=comparison.getByRole('checkbox')
  await checks.first().check()
  await checks.nth(1).check()
  await button('Undo link').click()
  await expect(checks.nth(1)).not.toBeChecked()
  await button('Redo link').click()
  await expect(checks.nth(1)).toBeChecked()
  await button('Trace from earlier design').click()
  await expect(comparison.getByRole('checkbox',{name:'Verify review record'})).toBeChecked()
  await comparison.getByLabel('Why did the work change?').fill('Trace both inputs to the extra review.')
  const request=page.waitForRequest(r=>r.url().includes('/api/step-maps/') && r.method()==='POST')
  await button('Save step links').click()
  await expect(comparison.getByText(/Step links saved locally/)).toBeVisible()
  const sent=await request
  const payload=sent.postDataJSON()
  for(const [patch,code] of [[{},409],[{previous:1,company:'other'},409],[{previous:1,links:[...payload.links,payload.links[0]]},422]]){
    const actual=await page.evaluate(async ({url,body})=>(await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).status,
      {url:sent.url(),body:{...payload,...patch}})
    expect(actual).toBe(code)
  }
  await checkAccess(page,'Trace saved revisions')
  await button('Close dialog').click()
  await button('Portfolio').click()
  await page.reload()
  await button('Open blueprint').click()
  await page.locator('.lane-card').getByText('Verify review record').click()
  await button('Trace changes').click()
  await expect(comparison).toContainText('Saved mapping v1')
  await expect(checks.first()).toBeChecked()
  await expect(checks.nth(1)).toBeChecked()
  await comparison.getByText(/Earlier steps to check/).click()
  await expect(comparison.getByText(/Control owner changed/).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(comparison).not.toBeVisible()
  await button('Edit diagram').click()
  await dlg.getByLabel('Step name').fill('Discard this change')
  page.once('dialog', (d) => d.accept())
  await button('Close editor').click()
  await expect(button('Edit diagram')).toBeVisible()
  await expect(page.getByText('Discard this change')).toHaveCount(0)
  await expect(page.locator('.studio-info')).toHaveCount(0)
  await page.locator('.lane-card').first().click()
  await button('Close step details').click()
  expect(await page.locator('.lane-scroll').evaluate((el) => el.clientWidth)).toBeGreaterThan(1200)
  await button('Portfolio').click()
  await button('Open blueprint').click()
  await button('Flow').click()
  await button('Diagram view').click()
  await expect(page.locator('.react-flow__node')).toHaveCount(11)
  await button('Swimlanes').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.lane-board')).toBeVisible()
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  console.log('Saved swimlanes passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
