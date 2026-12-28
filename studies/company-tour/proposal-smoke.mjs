import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { study } from './dist/fixtures.mjs'
const { chromium, expect } = createRequire(new URL('../../app/package.json', import.meta.url))(
  '@playwright/test',
)
const installed = process.argv.includes('--installed')
const root = installed
  ? join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current')
  : fileURLToPath(new URL('../../', import.meta.url))
const runtime = installed ? join(root, 'runtime', 'node.exe') : process.execPath
const workspace = mkdtempSync(join(tmpdir(), 'receipt-proposal-'))
const base = 'http://127.0.0.1:48973'
let app, browser
async function stop() {
  if (app && app.exitCode === null && app.signalCode === null) {
    const ended = once(app, 'exit')
    app.stdin.end()
    await ended
  }
}
async function start() {
  app = spawn(runtime, ['dist-server/index.js'], {
    cwd: join(root, 'app'),
    env: {
      SYSTEMROOT: process.env.SYSTEMROOT,
      PORT: '48973',
      PBC_DATA_DIR: workspace,
      PBC_DESKTOP: '1',
      PBC_DEV_ORIGINS: '',
    },
  })
  app.stderr.pipe(process.stderr)
  await Promise.race([
    once(app.stdout, 'data'),
    once(app, 'exit').then(() => {
      throw Error('Local server failed')
    }),
  ])
}
try {
  const proposal = readFileSync('dist/proposal.json')
  expect(proposal.toString()).toBe(study.proposal)
  const baseline = readFileSync('../../samples/collections/vendor-invoice-exceptions.blueprint.json')
  const original = JSON.parse(baseline).blueprints[0]
  const variant = JSON.parse(proposal).blueprints[0]
  expect(variant.nodes.map((n) => n.kind)).toEqual(original.nodes.map((n) => n.kind))
  expect(variant.nodes.map((n) => n.label).filter((label, i) => original.nodes[i].label !== label)).toEqual([
    'Review prior lookup and refresh receipts',
  ])
  await start()
  browser = await chromium.launch({ channel: process.env.TOUR_CHROMIUM === '1' ? undefined : 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  page.setDefaultTimeout(12000)
  const external = []
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === base) return route.continue()
    external.push(url.origin)
    return route.abort()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const read = async (id) => {
    const result = await page.request.get(base + '/api/blueprints/' + id)
    expect(result.status()).toBe(200)
    return result.json()
  }
  async function add(buffer) {
    await page.goto(base + '/?view=portfolio')
    await button('Blueprint library').click()
    const pending = page.waitForEvent('filechooser')
    await button('Import JSON').click()
    await (await pending).setFiles({ name: 'sample.blueprint.json', mimeType: 'application/json', buffer })
    if (buffer === proposal) await expect(page.getByText(/Source unverified/)).toBeVisible()
    await page.getByLabel('Local owner role', { exact: true }).fill('Finance')
    await page.getByRole('checkbox').check()
    const saved = page.waitForResponse(
      (r) => r.url() === base + '/api/packs/import' && r.request().method() === 'POST',
    )
    await button('Add to my library').click()
    const result = await (await saved).json()
    expect(result).toMatchObject({ persisted: true, externalCalls: 0, replayed: false })
    await expect(page.locator('main.drawing-room')).toBeVisible()
    return result.pack.blueprints[0].id
  }
  // Exercise the actual file picker with the selection downloaded by a visitor.
  const visitor = await browser.newPage()
  await visitor.goto(new URL('dist/Explorer.html', import.meta.url).href)
  await visitor.locator('#find').fill('AG-104')
  await visitor.locator('#find').press('Enter')
  await visitor.locator('#review summary').click()
  const download = visitor.waitForEvent('download')
  await visitor.locator('#save').click()
  await page.goto(base + '/?view=portfolio')
  await button('Blueprint library').click()
  const writes = []
  const track = (r) => {
    if (r.method() !== 'GET' && r.url().includes('/api/')) writes.push(r.url())
  }
  page.on('request', track)
  const pending = page.waitForEvent('filechooser')
  await button('Import JSON').click()
  await (await pending).setFiles(await (await download).path())
  await expect(page.getByRole('heading', { name: 'Discrepancy analyst AG-104' })).toBeFocused()
  await expect(page.getByText(/Company model · Revision 1 · Illustrative data/)).toBeVisible()
  await button('Review invoice collection').click()
  await expect(page.getByText('Summit Pumps · Model v1 · AG-104 · Discrepancy analyst')).toBeVisible()
  await button('← Back to company preview').click()
  await expect(page.getByRole('heading', { name: 'Discrepancy analyst AG-104' })).toBeVisible()
  page.off('request', track)
  expect(writes).toEqual([])
  await visitor.close()
  console.log('Company review preserved revision and selection without saving')
  const originalId = await add(baseline)
  const before = await read(originalId)
  const draftId = await add(proposal)
  expect(draftId).not.toBe(originalId)
  await button('Edit diagram').click()
  await page.locator('.studio .lane-card[data-kind=read]').click()
  const props = page.locator('.studio-actions button[aria-expanded=false]')
  if (await props.count()) await props.click()
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
    /Show the prior lookup time/,
  )
  await page.getByRole('textbox', { name: 'Step name', exact: true }).fill('Refresh the receipt evidence')
  await button('Save revision').click()
  await expect(page.locator('.lane-card[data-kind=read]')).toContainText('Refresh the receipt')
  await page.goto('about:blank')
  await stop()
  await start()
  expect(await read(originalId)).toEqual(before)
  const saved = await read(draftId)
  expect(saved.reviewStatus).toBe('draft')
  expect(saved.nodes[1].label).toBe('Refresh the receipt evidence')
  expect(external).toEqual([])
  console.log('Receipt proposal imported, edited and reopened with original intact.')
} finally {
  await browser?.close()
  await stop()
  rmSync(workspace, { recursive: true, force: true })
}
