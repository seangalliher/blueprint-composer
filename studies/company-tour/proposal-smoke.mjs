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
  await visitor.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await visitor.goto(new URL('dist/Explorer.html', import.meta.url).href)
  const press = (id) => visitor.locator('#' + id).press('Enter')
  await press('guideExit')
  // Check the ordinary inspection path first, with no story open.
  await visitor.locator('#find').fill('AG-104')
  await press('find')
  await visitor.locator('#review summary').click()
  const ordinary = visitor.waitForEvent('download')
  await press('save')
  const directBytes = readFileSync(await (await ordinary).path())
  await visitor.locator('#review summary').click()
  await visitor.locator('#find').fill('')
  await press('space')
  await expect(visitor.locator('#space')).toBeDisabled()
  await visitor.locator('#stories summary').press('Enter')
  await press('exampleStory')
  await press('nextStop')
  await press('nextStop')
  await press('narrate')
  await press('reviewStop')
  await expect(visitor.locator('#scope')).toBeFocused()
  await expect(visitor.locator('#scope')).toContainText(
    'Summit Pumps · revision 1 · Discrepancy analyst · AG-104',
  )
  await expect(visitor.locator('#narrate')).toHaveText('Resume story')
  await expect(visitor.locator('#metric')).toHaveText('10 of 10 pumps recorded')
  await expect(visitor.locator('#time')).toHaveValue('3')
  const stamp = visitor.url()
  const caption = await visitor.locator('#caption').textContent()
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
  const selectedFile = await (await download).path()
  expect(readFileSync(selectedFile).equals(directBytes)).toBe(true)
  await (await pending).setFiles(selectedFile)
  await expect(page.getByRole('heading', { name: 'Discrepancy analyst AG-104' })).toBeFocused()
  await expect(page.getByText(/Company model · Revision 1 · Illustrative data/)).toBeVisible()
  await button('Review invoice collection').click()
  await expect(page.getByText('Summit Pumps · Model v1 · AG-104 · Discrepancy analyst')).toBeVisible()
  await button('← Back to company preview').click()
  await expect(page.getByRole('heading', { name: 'Discrepancy analyst AG-104' })).toBeVisible()
  page.off('request', track)
  expect(writes).toEqual([])
  await press('next')
  await expect(visitor.locator('#name')).not.toHaveText('Discrepancy analyst')
  await press('returnStop')
  await expect(visitor.locator('#narrate')).toBeFocused()
  await expect(visitor.locator('#narrate')).toHaveText('Resume story')
  await expect(visitor.locator('#caption')).toHaveText(caption)
  await expect(visitor.locator('#kind')).toContainText('AG-104')
  await expect(visitor.locator('#stamp')).toContainText('Summit Pumps · revision 1')
  await expect(visitor.locator('#stopNumber')).toContainText('Stop 3 of 4')
  for (const key of ['source', 'revision', 'process', 'object', 'digest', 'moment']) {
    const original = new URLSearchParams(new URL(stamp).hash.slice(1)).get(key)
    expect(original).toBeTruthy()
    expect(new URLSearchParams(new URL(visitor.url()).hash.slice(1)).get(key)).toBe(original)
  }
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
