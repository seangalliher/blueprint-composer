// Run after npm run build. Uses disposable local workspaces.
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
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
  await start('first-use')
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
    // A slow database write and a failed navigation need separate diagnostics.
    // The catalog must refresh after this exact import, even on a cold first launch.
    const [response] = await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/api/packs/import') && r.request().method()==='POST',{timeout:15000}),
      button('Add to my library').click(),
    ])
    expect(response.status()).toBe(201)
    const result = await response.json()
    expect(result).toMatchObject({persisted:true,replayed:false,externalCalls:0})
    const process = result.pack.processes[0].process
    // The earlier study build has a document title but no diagram heading.
    await expect(page).toHaveTitle(process.name+' · Composer',{timeout:15000})
    await expect(page.locator('main.drawing-room')).toBeVisible({timeout:15000})
    const matches = (await catalog()).filter(row=>row.id===process.id)
    expect(matches).toHaveLength(1)
    expect(matches[0].blueprintId).toBe(process.blueprintId)
    await button('Process details').click()
    await expect(page.getByText('Open blueprint editor')).toBeVisible()
  }
  const catalog = async () => (await page.request.get('http://127.0.0.1:48977/api/process-catalog')).json()
  const before = await catalog()
  const starter = page.getByRole('button', {name:/Complete collection/})
  await button('Browse blueprints').click()
  if(process.env.PBC_CHECK_LIBRARY_LINKS==='1'){
    const repo='https://github.com/seangalliher/process-blueprints'
    for(const [name,href] of [['Blueprint Explorer','https://composerblueprints.com/#explorer'],
      ['Browse GitHub',repo],['open the invoice collection',repo+'/tree/main/vendor-invoice-exceptions']]){
      const link=page.getByRole('link',{name:new RegExp(name)})
      await expect(link).toHaveAttribute('href',href)
      await expect(link).toHaveAttribute('target','_blank')
    }
  }
  const downloaded=process.env.PBC_PUBLIC_COLLECTION
  if(downloaded){
    const input=page.locator('input[type=file]')
    const changed=Buffer.concat([readFileSync(downloaded),Buffer.from(' ')])
    await input.setInputFiles({name:'collection.json',mimeType:'application/json',buffer:changed})
    await expect(page.getByText(/Source unverified/)).toBeVisible()
    await expect(page.getByText(/Make it yours/)).toHaveCount(0)
    await button('← Back to library').click()
    await input.setInputFiles(downloaded)
    await expect(page.getByText(/Exact match to the public invoice collection/)).toBeVisible()
  }else await starter.click()
  await expect(page.getByText(/2 units more than the receipt confirms/)).toBeVisible()
  const options = page.locator('summary').filter({hasText:'Make it yours'})
  await options.press('Enter')
  await field('Process name').fill('Regional supplier review')
  await field('Reviewer role').fill('Regional controller')
  await field('Measure to reduce').fill('Minutes to resolution')
  await expect(button('Add to my library')).toBeDisabled()
  await button('Update preview').click()
  await expect(options).toContainText('Regional controller')
  await expect(page.getByText('Reviewer · Regional controller',{exact:true})).toBeVisible()
  await page.getByRole('checkbox').check()
  await field('Measure to reduce').fill('Minutes to decision')
  await button('Update preview').click()
  await expect(options).toContainText('Minutes to decision')
  if(downloaded){
    await expect(page.getByText(/checksum verifies the original download only/)).toBeVisible()
    await page.getByText('Check the file checksum').click()
    const digest=page.getByLabel('Expected SHA-256 (optional)')
    await digest.fill('0'.repeat(64))
    await expect(button('Add to my library')).toBeDisabled()
    await digest.fill('9e6e9325e40498b7d308162d19ed01c62cfad9e915dc16cf082338da5dc1545c')
    await page.getByText(/Attribution & history/).click()
    await expect(page.getByText(/Invoice exception triage · v2 · Sean Galliher/)).toBeVisible()
    await expect(page.getByText(/Parent pack · sha256:6686fb74a50916b5bc8b531464a56f91dfa821e0a8f95315f634ada4fb6cbc7e/)).toBeVisible()
  }
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await button('Try a sample case').press('Enter')
  await expect(page.getByRole('combobox',{name:/Try a case/})).toBeFocused()
  const walk = button('Walk through this case')
  await walk.press('Enter')
  const guide = page.getByRole('dialog',{name:'Short delivery'})
  const checkpoint = guide.locator('.lane-card[aria-pressed=true]')
  const next = guide.getByRole('button',{name:/Next checkpoint/})
  await expect(checkpoint).toHaveAttribute('data-kind','read')
  await next.press('Enter')
  await expect(guide).toContainText('2 units more than the receipt')
  await expect(checkpoint).toHaveAttribute('data-kind','rule')
  await next.press('Enter')
  await expect(checkpoint).toHaveAttribute('data-kind','agent')
  await next.press('Enter')
  await expect(checkpoint).toHaveAttribute('data-kind','approval')
  await expect(guide).toContainText('Regional controller reviews')
  await expect(guide).toContainText('Minutes to decision')
  await page.setViewportSize({width:390,height:844})
  await expect.poll(() => checkpoint.evaluate(card => {
    const clip = card.closest('.lane-scroll').getBoundingClientRect()
    const box = card.getBoundingClientRect()
    return box.left >= clip.left && box.right <= clip.right && box.top >= clip.top && box.bottom <= clip.bottom
  })).toBe(true)
  await page.setViewportSize({width:1280,height:840})
  await checkAccess(page,'Invoice case walkthrough')
  await button('Return to case').click()
  await expect(walk).toBeFocused()
  const sample = page.getByRole('combobox',{name:/Try a case/})
  await sample.selectOption('1')
  await walk.click()
  await page.getByRole('dialog',{name:'Complete delivery'}).getByRole('button',{name:/Next checkpoint/}).click()
  await expect(page.getByRole('dialog',{name:'Complete delivery'})).toContainText('All three quantities match')
  await page.keyboard.press('Escape')
  await expect(walk).toBeFocused()
  await sample.selectOption('0')
  await button('Go to save options').press('Enter')
  await expect(field('Local owner role')).toBeFocused()
  await checkAccess(page,'Adapt a starter')
  if(process.argv.includes('--screens')) {
    await options.evaluate(el=>el.scrollIntoView({block:'start'}))
    await page.screenshot({path:'build/first-use-starter.png'})
  }
  if (process.argv.includes('--slow-import')) {
    await page.route('**/api/packs/import',async route=>{
      const response=await route.fetch()
      await new Promise(resolve=>setTimeout(resolve,5000))
      await route.fulfill({response})
    },{times:1})
  }
  await add()
  app.stdin.end()
  await once(app,'exit')
  await start('first-use')
  await page.goto('http://127.0.0.1:48977/?view=portfolio')
  await expect(page.getByText('Regional supplier review').first()).toBeVisible()
  const after = await catalog()
  expect(after).toEqual(expect.arrayContaining(before))
  const saved = after.filter(p=>!before.some(original=>original.id===p.id))
  expect(saved).toHaveLength(1)
  expect(saved[0].outcome.metric).toBe('Minutes to decision')
  expect(saved[0].workflows).toEqual([])
  await button('Open blueprint').click()
  await expect(page.locator('.lane-card').filter({hasText:'Regional controller'})).toBeVisible()
  console.log('First local draft retained reviewer and measure after restart.')
  await button('Process details').click()
  await button('Create workflow').click()
  await button('Continue').click()
  const review=page.getByRole('dialog',{name:'Create workflow'})
  await expect(review).toContainText('Regional supplier review')
  await expect(review).toContainText('Regional controller reviews proposed resolution')
  await expect(review).toContainText('1 approval stays manual')
  await expect(review).toContainText('1 advisory agent step')
  const separate=review.locator('details').filter({hasText:'Work outside the draft · 4 steps'})
  await separate.locator('summary').press('Enter')
  await expect(separate.getByText(/Read invoice, PO, and receipts/)).toBeVisible()
  await expect(separate.getByText(/Proposed AP resolution note/)).toBeVisible()
  await checkAccess(page,'Reviewed collection before Studio')
  await button('Continue').click()
  await expect(review).toContainText('Connect and validate')
  expect((await catalog()).find(p=>p.id===saved[0].id).workflows).toEqual([])
  console.log('Tailored collection reached Studio setup with manual work disclosed and no workflow created.')
  app.stdin.end()
  await once(app,'exit')
  await start('source')
  await page.goto('http://127.0.0.1:48977/?view=portfolio')
  await library()
  if (process.env.PBC_PUBLIC_COLLECTION) {
    await page.locator('input[type=file]').setInputFiles(process.env.PBC_PUBLIC_COLLECTION)
    await expect(page.getByText(/Exact match to the public invoice collection/)).toBeVisible()
  } else {
    await button('Community').click()
    await page.getByRole('button', { name: /Complete collection/ }).click()
  }
  const access = page.getByText('Review access and deployment', { exact: true })
  await access.click()
  await expect(page.getByText(/Exportable · All seven/)).toBeVisible()
  await expect(page.getByText(/Use supplied records only/)).toBeVisible()
  await expect(page.getByText(/Design only · Importing the collection installs nothing/)).toBeVisible()
  await expect(page.getByText(/Neither action posts/)).toBeVisible()
  await access.click()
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
  if(process.env.PBC_CHECK_LIBRARY_LINKS==='1')await expect(page.getByRole('link',{name:/How to contribute/})).toHaveAttribute('href','https://github.com/seangalliher/process-blueprints#contribute')
  await field('Collection name').fill('Regional invoice review')
  await field('App title').fill('Regional workbench')
  await field('App owner role').fill('Finance systems lead')
  await field('Reviewer role').fill('Regional controller')
  await page.getByRole('textbox', { name: /Matching skill prompt/ }).fill('Compare the regional warehouse receipts.')
  await button('Apply to preview').click()
  await expect(page.getByRole('heading', { name: 'Regional workbench' })).toBeVisible()
  await expect(page.locator('dd').filter({hasText:'Finance systems lead'})).toHaveCount(1)
  await page.getByText('Compare a library update').click()
  const original=process.env.PBC_PUBLIC_COLLECTION ?? join(process.cwd(),'../samples/collections/vendor-invoice-exceptions.blueprint.json')
  const update=JSON.parse(readFileSync(original,'utf8'))
  const c=update.extensions['x-pbc-collection-v1']
  c.revision++
  c.assets.skill.prompt='Compare receipts with updated policy.'
  await page.getByLabel('Original collection').setInputFiles(original)
  await page.getByLabel('New library revision').setInputFiles({name:'update.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(update))})
  await button('Compare designs').click()
  await expect(page.getByText('Skill · Conflict',{exact:true})).toBeVisible()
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
  const pick=page.locator('input[type=file]')
  const {createHash}=await import('node:crypto')
  const raw=readFileSync(path)
  const checksum=createHash('sha256').update(raw).digest('hex')
  const writes=[]
  page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname)})
  const select=buffer=>pick.setInputFiles({name:'blueprint.json',mimeType:'application/json',buffer})
  await select(Buffer.alloc(2100000))
  await expect(page.getByText(/Use a single public/)).toBeVisible()
  await select(Buffer.from(JSON.stringify({...JSON.parse(raw),schemaVersion:'unknown'})))
  await expect(page.getByText(/Use a single public/)).toBeVisible()
  await select(Buffer.concat([raw,Buffer.from(' ')]))
  await page.getByText('Check the file checksum').click()
  await page.getByLabel(/Expected SHA-256/).fill(checksum)
  await expect(button('Add to my library')).toBeDisabled()
  await button('← Back to library').click()
  await pick.setInputFiles(path)
  await page.getByText('Check the file checksum').click()
  await page.getByLabel(/Expected SHA-256/).fill(checksum)
  await expect(button('Add to my library')).toBeEnabled()
  expect(writes).toEqual([])
  await add()
  await expect(page.getByText(/Reviewer · Regional controller/)).toBeVisible()
  await page.getByText('Review access and deployment', { exact: true }).click()
  await expect(page.locator('dd').filter({hasText:'Finance systems lead'})).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Regional workbench' })).toBeVisible()
  await expect(page.getByText(/Seven linked designs/)).toBeVisible()
  const support = page.getByRole('region', { name: 'Studio support' })
  let checks = 0
  await page.route('**/api/studio/mcp/collection-support', async route => {
    expect(route.request().postDataJSON()).toEqual({})
    checks++
    if (checks === 1) await route.fulfill({ json: {
      environment: 'Sample sandbox', checkedAt: '2026-12-23T06:00:00.000Z',
      workflow: 'matched', agent: 'unverified', process: 'absent',
      evidence: { app: 'candidate', runtime: 'management', skill: 'unseen', businessSkill: 'unseen' },
    } })
    else await route.fulfill({ status: 502, json: { code: 'STUDIO_CONTRACT_CHANGED' } })
  })
  await button('Check Studio support').click()
  await expect(support.getByText(/Creation schema matches/)).toBeVisible()
  await expect(support.getByText(/Creation schema unverified/)).toBeVisible()
  await expect(support.getByText(/Create action unavailable/)).toBeVisible()
  await expect(support.getByText(/Possible delivery action found/)).toBeVisible()
  await expect(support.getByText(/Management tool found/)).toBeVisible()
  await expect(support.getByText(/No recognized tool or delivery action/)).toHaveCount(2)
  await button('Check again').click()
  await expect(support.getByText(/Possible delivery action found/)).toHaveCount(0)
  await expect(support.getByRole('alert')).toContainText('Verify the updated service contract')
  await expect(support.getByText(/Creation schema matches/)).toHaveCount(0)
  await page.getByText('Review access and deployment', { exact: true }).click()
  await page.locator('summary').filter({hasText:'Skill · Three-way matching'}).click()
  await expect(page.getByText('Compare the regional warehouse receipts.', { exact: true })).toBeVisible()
  await button('Portfolio').click()
  await button('Manage companies').click()
  await button('Company templates').click()
  await field('Template name').fill('Regional finance')
  const templateDialog = page.getByRole('dialog')
  await templateDialog.getByRole('combobox', {name:/Process v/}).first().selectOption('Optional')
  await button('Save template').click()
  const optional = templateDialog.getByRole('checkbox').first()
  await optional.check()
  await templateDialog.getByText(/Review what’s included/).click()
  await expect(templateDialog).toContainText('Business skill · Retrieve invoice evidence')
  await expect(templateDialog).toContainText('Agent · Invoice investigator')
  await expect(templateDialog).toContainText('App · ')
  await checkAccess(page, 'Template collection dependencies')
  const previousSize = page.viewportSize()
  await page.setViewportSize({width:320, height:700})
  await expect.poll(() => templateDialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await checkAccess(page, 'Narrow template collection dependencies')
  await page.setViewportSize(previousSize)
  await optional.uncheck()
  await expect(templateDialog).not.toContainText('Business skill ·')
  await button('Close dialog').click()
  await button('Manage companies').click()
  await page.getByRole('dialog').getByText('Add company').click()
  await field('Company name').fill('Regional')
  await field('Legal entity code (optional)').fill('DEMO')
  await button('Save company').click()
  await button('Use shared process').click()
  await field('Process owner').fill('Regional finance')
  await field('Reviewer role').fill('Regional lead')
  await field('What changes').fill('Review invoices locally')
  await button('Create company draft').click()
  await expect(page.locator('.company-context')).toContainText('Review invoices locally')
  await page.reload()
  await field('Company').selectOption({label:'Regional · DEMO'})
  await button('Company model').click()
  await button('Set company goals').click()
  await field('Company strategy').fill('Protect cash')
  await page.getByRole('textbox',{name:'Capability 1'}).fill('Invoice matching')
  await page.getByRole('checkbox',{name:/invoice/i}).first().check()
  await field('Owner').fill('Finance lead')
  await field('Strategic objective').fill('Meet payment terms')
  await field('Key result metric').fill('Days overdue')
  await field('Baseline').fill('3')
  await field('Target').fill('1')
  await field('Period').fill('Q1')
  await field('Invoice matching').check()
  await button('Save company goals').click()
  await expect(page.locator('.company-result')).toContainText('3 → 1')
  await button('Browse model').click()
  const tree=page.getByRole('region',{name:'Company Model',exact:true})
  for (const asset of ['Invoice review','Regional workbench','Invoice investigator','Three-way matching','Retrieve invoice evidence','Regional finance']) {
    await tree.getByRole('button').filter({hasText:asset}).first().click()
    await tree.getByText('Company targets · 1').click()
    await tree.getByRole('button',{name:/Meet payment terms/}).press('Enter')
    await expect(page.locator('.company-result')).toBeFocused()
    await tree.getByRole('button',{name:'Back to model'}).click()
  }
  console.log('Adopted process owner and five collection assets traced to the company result.')
  if(process.env.PBC_PUBLIC_PACK){
    await library()
    await pick.setInputFiles(process.env.PBC_PUBLIC_PACK)
    await expect(page.getByText(/Exact match to the public invoice/)).toBeVisible()
    await expect(page.getByText(/Process only · No companion/)).toBeVisible()
    await add()
    console.log('Public invoice file imported')
  }
  console.log('Collection preview, import, customization, save, download and reimport passed.')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
