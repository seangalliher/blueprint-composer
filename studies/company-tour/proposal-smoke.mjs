import { createHash } from 'node:crypto'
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
  async function preview(buffer) {
    await page.goto(base + '/?view=portfolio')
    await button('Blueprint library').click()
    const picker = page.waitForEvent('filechooser')
    await button('Import JSON').click()
    await (await picker).setFiles({ name: 'public.blueprint.json', mimeType: 'application/json', buffer })
  }
  // Optional public reads run outside the browser. No workspace data leaves the device.
  let publicSelection
  if (process.argv.includes('--public-library')) {
    const get = async (url) => {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
      expect(response.status).toBe(200)
      return Buffer.from(await response.arrayBuffer())
    }
    const origin = process.argv.includes('--local-preview') ? 'http://127.0.0.1:49182' : 'https://companycomposer.com'
    const { sha, list, summit } = JSON.parse(await get(origin + '/catalog.json'))
    expect(sha).toMatch(/^[a-f0-9]{40}$/)
    const repo = 'https://raw.githubusercontent.com/seangalliher/process-blueprints/' + sha + '/'
    const slug = 'vendor-invoice-exceptions'
    const entry = list.find((item) => item.slug === slug)
    const sample = await get(repo + 'company-models/summit-pumps.blueprint.json')
    expect(sample.equals(readFileSync('../../samples/company-models/summit-pumps.blueprint.json'))).toBe(true)
    const publicWrites = []
    const trackPublic = (r) => {
      if (r.method() !== 'GET' && r.url().includes('/api/')) publicWrites.push(r.url())
    }
    page.on('request', trackPublic)
    await preview(sample)
    await expect(page.getByRole('heading', { name: 'Summit Pumps', exact: true }).first()).toBeVisible()
    await expect(page.getByText(/Company model · Revision 1 · Illustrative data/)).toBeVisible()
    const example = JSON.parse(sample)
    const model = example.payload.original.manifest
    expect(summit.revision).toBe(model.revision)
    expect(summit.routes.map(r=>r.code)).toEqual(model.routes.map(r=>r.code))
    for (const {code, object} of model.routes) {
      const name = model.objects.find(o=>o.id===object).name
      const file = object === 'summit' ? 'summit-pumps.blueprint.json' : 'summit-pumps-' + code + '.blueprint.json'
      const bytes = await get(origin + '/library/company-models/' + file)
      const payload = {...example.payload, selected:object}
      const digest = 'sha256:' + createHash('sha256').update(JSON.stringify(payload)+'\n').digest('hex')
      expect(summit.routes.find(r=>r.code===code)).toEqual({code,name,file,digest})
      expect(bytes.toString()).toBe(JSON.stringify({...example,digest,payload})+'\n')
      await preview(bytes)
      await expect(page.getByRole('heading',{name:name+' '+code,exact:true})).toBeFocused()
      if (code==='AG-104') {
        await button('Review invoice collection').click()
        await expect(page.getByText('Summit Pumps · Model v1 · AG-104 · Discrepancy analyst')).toBeVisible()
        await button('← Back to company preview').click()
        await expect(page.getByRole('heading',{name:name+' '+code,exact:true})).toBeVisible()
      }
    }
    // Prove the visitor path is independent of the tour bundle and media.
    const offlineTour = await browser.newPage({viewport:{width:390,height:820}})
    await offlineTour.route('**/*',route=>{
      const url = new URL(route.request().url())
      if(url.origin!==origin || /summit\.js$|\.(mp4|glb|wav)$/.test(url.pathname))return route.abort()
      return route.continue()
    })
    await offlineTour.goto(origin+'/#summit-pumps/FL-102')
    await expect(offlineTour.locator('.sum-body h2')).toHaveText('Finance')
    await offlineTour.getByLabel('Inspect a model item').selectOption('AG-104')
    await expect(offlineTour.locator('.sum-body h2')).toHaveText('Discrepancy analyst')
    await offlineTour.getByText('Compare receipt snapshots',{exact:true}).press('Enter')
    await expect(offlineTour.getByText(/Finding slip R2/)).toBeVisible()
    const getFile = offlineTour.waitForEvent('download')
    await offlineTour.getByRole('link',{name:/Download for Composer/}).press('Enter')
    const visitorFile = readFileSync(await (await getFile).path())
    expect(visitorFile.equals(await get(origin+'/library/company-models/summit-pumps-AG-104.blueprint.json'))).toBe(true)
    publicSelection = visitorFile
    await preview(visitorFile)
    await expect(page.getByRole('heading',{name:'Discrepancy analyst AG-104'})).toBeFocused()
    await offlineTour.close()
    console.log('Verified', model.routes.length, 'company selections at', origin)
    for (const file of ['blueprint.json', 'collection.json']) {
      expect(entry.files).toContain(file)
      const path = slug + '/' + file
      const bytes = await get(origin + '/library/' + path)
      expect(bytes.equals(await get(repo + path))).toBe(true)
      if (file === 'collection.json')
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.collection.digest)
      await preview(bytes)
      await expect(button('Add to my library')).toBeVisible()
      const owner = page.getByLabel('Local owner role', { exact: true })
      await button('Add to my library').click()
      await expect(owner).toBeFocused()
      await owner.fill('Finance')
      await button('Add to my library').click()
      await expect(page.getByRole('checkbox')).toBeFocused()
    }
    page.off('request', trackPublic)
    expect(publicWrites).toEqual([])
    console.log('Public files reviewed without saving at', sha)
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
  if(publicSelection)expect(publicSelection.equals(directBytes)).toBe(true)
  await visitor.locator('#review summary').click()
  await visitor.locator('#find').fill('')
  await press('space')
  await expect(visitor.locator('#space')).toBeDisabled()
  await visitor.locator('#stories summary').press('Enter')
  const story = JSON.parse(readFileSync('summit.story.json', 'utf8'))
  story.stops[2].audio = {
    file: 'unavailable.wav',
    author: story.author,
    license: story.license,
    digest: 'sha256:' + '0'.repeat(64),
  }
  await visitor.locator('#storyFiles').setInputFiles({
    name: 'silent.story.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(story)),
  })
  await expect(visitor.locator('#storyStatus')).toContainText('Missing or duplicate recording')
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
  // Copy only the process and required dependencies, without a live connection.
  const model = page.getByRole('article', { name: 'Summit Pumps model' })
  await model.locator('summary').filter({ hasText: 'Add to a company' }).press('Enter')
  const field = (name) =>
    name === 'What to copy' || name === 'Destination'
      ? model.getByRole('combobox', { name, exact: true })
      : model.getByLabel(name, { exact: true })
  await expect(field('What to copy')).toHaveValue('discrepancy-analyst')
  await field('What to copy').selectOption('resolve')
  await expect(field('Include Finance connector reference')).not.toBeChecked()
  await field('Destination').selectOption('')
  await field('New company name').fill('Summit Trial')
  await field('Process owner role').fill('Purchasing')
  await field('Independent reviewer role').fill('Controller')
  await button('Review company copy').press('Enter')
  await expect(model).toContainText('Finance access excluded')
  await button('Cancel review').press('Enter')
  await expect(field('What to copy')).toHaveValue('resolve')
  const unconfirmed = await page.request.get(base + '/api/companies/model-copies')
  expect(await unconfirmed.json()).toEqual([])
  await button('Review company copy').press('Enter')
  const copied = page.waitForResponse(
    (r) => r.url() === base + '/api/companies/model-copies' && r.request().method() === 'POST',
  )
  await button('Confirm local copy').press('Enter')
  const receipt = await (await copied).json()
  expect(receipt).toMatchObject({
    root: 'resolve',
    revision: 1,
    connector: false,
    process: expect.any(String),
  })
  expect(receipt.bindings.some((b) => b.kind === 'connector')).toBe(false)
  expect(receipt.bindings.some((b) => b.object === 'discrepancy-analyst')).toBe(true)
  await expect(model).toContainText('Invoice draft saved')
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
  const copies = await page.request.get(base + '/api/companies/model-copies')
  expect(await copies.json()).toEqual([receipt])
  const source = await page.request.get(base + '/api/companies/model-copies/' + receipt.id + '/source')
  expect((await source.json()).content).toBe(directBytes.toString('utf8'))
  console.log('Selective local copy preserved exact source and excluded Finance after restart')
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
