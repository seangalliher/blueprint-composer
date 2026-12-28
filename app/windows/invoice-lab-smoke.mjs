// Run after npm run build. Uses a disposable workspace.
import { importReviewedProcess } from './import-check.mjs'
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import JSZip from 'jszip'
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
      PORT: '48976',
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
  await page.goto('http://127.0.0.1:48976/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()
  const add = async () => {
    await field('Local owner role').fill('Finance')
    await page.getByRole('checkbox').check()
    await importReviewedProcess(page, 'Finance')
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
  await page.setViewportSize({ width: 1280, height: 800 })
  const dialog = page.getByRole('dialog', { name: 'Invoice design lab' })
  const compare = async () => {
    await button('Compare').click()
    await expect(dialog).toBeVisible()
  }
  const review = async (name) => {
    await expect(button(name)).toBeDisabled()
    await dialog.getByRole('checkbox').check()
    await expect(button(name)).toBeDisabled()
    await dialog.getByRole('textbox', { name: /Confirm owner/ }).fill('Finance')
    await button(name).click()
    await expect(dialog).toHaveCount(0)
  }
  await compare()
  if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/lab.png' })
  const card = dialog.locator('.lane-card').first()
  await expect(card).toBeInViewport()
  await expect(card).toHaveCSS('position', 'absolute')
  const examples = dialog.locator('.lab-examples')
  await examples.getByText(/Sample records/).click()
  await expect(examples).toContainText('Billed above received value by USD 50.00')
  const caseChoice=dialog.getByRole('combobox',{name:'Case',exact:true})
  await caseChoice.selectOption('Matched')
  await examples.getByText('Do we have enough for assembly?').click()
  await button('Simulate a supply request').click()
  await expect(examples).toContainText('2 reserved for repairs')
  await expect(examples).toContainText('1 requested, none received')
  await examples.getByText('Make or open a sample pack').click()
  for (const [industry,item] of [['Process manufacturing','Flour sacks'],['Wholesale distribution','Bearing cases']]) {
    await examples.getByLabel('Industry').selectOption(industry)
    await button('Generate cases').click()
    await expect(examples.locator('summary').first()).toContainText(item)
    if (industry==='Process manufacturing') {
      await examples.getByText('Can the batch start?').click()
      await expect(examples).toContainText('2 on quality hold')
      await button('Simulate quality release').click()
      await expect(examples).toContainText('Material requirement covered')
      await caseChoice.selectOption('Short receipt')
      await expect(button('Reset production trial')).toHaveCount(0)
    }
  }
  await examples.getByText('Can we fill the customer order?').click()
  const stock=examples.getByRole('status').filter({hasText:'short for delivery'})
  await expect(stock).toContainText('2 outstanding')
  await examples.getByText('What if another company has stock here?').click()
  await button('Preview a separate intercompany purchase').click()
  await expect(examples).toContainText('A would have 10 and B would retain 2')
  await expect(stock).toContainText('2 short for delivery')
  await button('Receive remaining 2 units').click()
  await expect(button('Preview a separate intercompany purchase')).toHaveCount(0)
  await expect(stock).toContainText('2 short for delivery')
  await expect(stock).toContainText('Invoice quantity matches')
  await expect(stock).toContainText('2 in inspection')
  await page.setViewportSize({width:320,height:700})
  await checkAccess(page,'Warehouse inspection')
  expect(await stock.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await button('Release inspected stock').click()
  await expect(stock).toContainText('0 short for delivery')
  await expect(examples.locator('summary').first()).toContainText('8 received')
  await button('Reset warehouse trial').click()
  await expect(stock).toContainText('2 outstanding')
  await page.setViewportSize({width:1280,height:800})
  await examples.getByLabel('Industry').selectOption('Construction')
  await examples.getByLabel('Specialty').selectOption('Residential')
  await examples.getByLabel('Region').selectOption('UK')
  await examples.getByLabel('Order size').selectOption('Medium')
  await examples.getByLabel(/Seed/).fill('0')
  await expect(button('Generate cases')).toBeDisabled()
  await examples.getByLabel(/Seed/).fill('2')
  await button('Generate cases').click()
  await expect(examples).toContainText('Window frames · 80 received · 100 billed')
  await expect(examples).toContainText('GBP 527.40')
  const downloading=page.waitForEvent('download')
  await button('Download current pack').click()
  const packPath=await (await downloading).path()
  const skillDownload=page.waitForEvent('download')
  await button('Download generator skill').click()
  const zip=await JSZip.loadAsync(readFileSync(await (await skillDownload).path()))
  const skillRoot='composer-invoice-samples/'
  expect(Object.keys(zip.files).sort()).toEqual(['LICENSE','NOTICE','SKILL.md','agents/openai.yaml','scripts/examples.ts','scripts/generate.mjs'].map(f=>skillRoot+f))
  for (const file of ['scripts/examples.ts','scripts/generate.mjs','SKILL.md','agents/openai.yaml']) {
    expect(await zip.file(skillRoot+file).async('string')).toBe(readFileSync('skills/'+skillRoot+file,'utf8').replaceAll('\r\n','\n'))
  }
  const fromSkill=join(dir,'skill-sample.json')
  const args=['skills/'+skillRoot+'scripts/generate.mjs','Construction','Residential','UK','Medium','2',fromSkill]
  execFileSync(process.execPath,args)
  expect(JSON.parse(readFileSync(fromSkill,'utf8'))).toEqual(JSON.parse(readFileSync(packPath,'utf8')))
  expect(()=>execFileSync(process.execPath,args,{stdio:'pipe'})).toThrow()
  await button('Restore example').click()
  await expect(examples).toContainText('USD 50.00')
  for(const [file,item,exercise] of [
    ['assembly-reservation','Circuit boards','Do we have enough for assembly?'],
    ['ingredient-hold','Flour sacks','Can the batch start?'],
    ['warehouse-shortage','Bearing cases','Can we fill the customer order?'],
  ]) {
    const name=file+'.json'
    const buffer=readFileSync(new URL('../../samples/invoice-packs/'+name,import.meta.url))
    await examples.getByLabel('Open sample pack').setInputFiles({name,mimeType:'application/json',buffer})
    await expect(examples.locator('summary').first()).toContainText(item)
    await caseChoice.selectOption(file==='warehouse-shortage'?'Short receipt':'Matched')
    await expect(examples.getByText(exercise)).toBeVisible()
  }
  await examples.getByLabel('Open sample pack').setInputFiles(fromSkill)
  await expect(examples).toContainText('GBP 527.40')
  await examples.getByLabel('Open sample pack').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')})
  await expect(examples).toContainText('Could not verify')
  await expect(examples).toContainText('GBP 527.40')
  await page.setViewportSize({width:320,height:700})
  await checkAccess(page,'Sample records')
  expect(await examples.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true)
  await page.setViewportSize({width:1280,height:800})
  await examples.getByText(/Sample records/).click()
  const sampleSlider=dialog.getByRole('slider')
  await sampleSlider.press('Home')
  for(let i=0;i<3;i++) await sampleSlider.press('ArrowRight')
  await expect(dialog.locator('.lab-controls')).toContainText('80 received against 100 ordered')
  await button('Reset replay').click()
  await button('Monthly economics').click()
  const bench=dialog.locator('details').filter({has:page.locator('summary',{hasText:'Compare Python with another receipt check'})}).last()
  await bench.locator('summary').first().click()
  for(const [label,value] of [['Invoices in each batch','10'],['Invoices using this check per month','200'],
    ['Alternative · total seconds','30'],['Python · total seconds','20']]) await bench.getByLabel(label).fill(value)
  const equivalent=bench.getByRole('checkbox')
  await equivalent.check()
  await expect(bench).toContainText('Credit usage and cost unknown')
  await bench.getByLabel('Alternative · total credits').fill('20')
  await expect(equivalent).not.toBeChecked()
  await bench.getByLabel('Python · total credits').fill('0')
  await expect(bench).not.toContainText('Projected monthly difference')
  await equivalent.check()
  await expect(bench).toContainText('1 second less per invoice')
  await expect(bench).toContainText('4 USD less')
  await checkAccess(page,'Receipt comparison')
  await button('Pin estimate').click()
  await dialog.getByText('Volume, quality and rates',{exact:true}).click()
  await dialog.getByLabel('Per credit').fill('0.5')
  await expect(bench).toContainText('200 USD less')
  await bench.getByLabel('Alternative to Python').selectOption({label:'Agent-assisted workflow'})
  await expect(bench.getByLabel('Python · total credits')).toHaveValue('')
  await expect(bench).not.toContainText('Projected monthly difference')
  await bench.locator('summary').first().click()
  await button('Pin estimate').click()
  await dialog.getByText('Saved estimates (2)').click()
  await button('Copy v1').click()
  await expect(dialog.getByLabel('Per credit')).toHaveValue('0.01')
  await dialog.getByText('Volume, quality and rates',{exact:true}).click()
  await dialog
    .locator('.modal-inner > header')
    .first()
    .evaluate((el) => (el.closest('.modal').scrollTop = 0))
  if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/econ.png' })
  await dialog.getByText('Compare with case evidence').click()
  await dialog.getByText('Trace invoices across ERP and Studio').click()
  await button('Try a shared batch').click()
  await expect(dialog.getByText(/Duplicate deliveries ignored · 1/)).toContainText('Other company events excluded · 1')
  await expect(dialog.getByText(/Retries · 1/)).toBeVisible()
  await expect(dialog.getByText(/Check missing steps or a different route/)).toBeVisible()
  await button('Include the owner’s account').click()
  await expect(dialog.getByText(/Distinct paths without detected gaps across this sample · 1/)).toBeVisible()
  await expect(dialog.getByText(/Check missing steps or a different route/)).toHaveCount(0)
  await button('Hide the owner’s account').click()
  await expect(dialog.getByText(/Check missing steps or a different route/)).toBeVisible()
  await dialog.getByRole('combobox',{name:'Invoice alias'}).selectOption('1')
  await expect(dialog.getByText(/Limited access leaves B unresolved/)).toBeVisible()
  await expect(dialog.getByText('Missing start',{exact:true})).toBeVisible()
  const originalSize = page.viewportSize()
  await page.setViewportSize({width:320,height:640})
  const explanation = dialog.getByText(/Limited access leaves B unresolved/)
  expect(await explanation.evaluate(text => {
    const aside = text.closest('aside')
    return aside && aside.scrollWidth <= aside.clientWidth && text.scrollWidth <= text.clientWidth
  })).toBe(true)
  await page.setViewportSize(originalSize)
  await checkAccess(page,'Shared batch evidence')
  await dialog.getByText('Trace invoices across ERP and Studio').click()
  await expect(dialog.getByLabel('Invoice event JSON')).toHaveValue('')
  await button('Try synthetic cases').click()
  await expect(dialog.getByText(/240 credits vs 220 modeled/)).toBeVisible()
  await dialog.getByLabel('Case evidence JSON').fill('{}')
  await expect(dialog.getByText(/Check the JSON/)).toBeVisible()
  await button('Case replay').click()
  const scrub = dialog.getByRole('slider')
  await dialog.getByRole('button', { name: /Manual/ }).click()
  await dialog.getByText('Redesign steps and control review').click()
  await expect(dialog.getByText(/Required collection bindings/)).toBeVisible()
  await dialog.getByRole('button', { name: /Assisted/ }).click()
  const trace = dialog.locator('.redesign-trace')
  await trace.getByRole('button',{name:/Trace back from/}).click()
  await expect(trace.getByRole('combobox')).toBeFocused()
  await expect(trace).toContainText('Manual · 2 linked steps')
  await expect(trace).toContainText('Re-enter the same facts')
  await dialog.getByRole('combobox', { name: 'Case', exact: true }).selectOption('Matched')
  await trace.locator('summary').click()
  await expect(trace).toContainText('1% · Escalate the price variance')
  await button('Play replay').click()
  await expect(scrub).toHaveValue('1')
  await button('Pause replay').click()
  await button('Reset replay').click()
  await expect(scrub).toHaveValue('0')
  await dialog.getByRole('combobox', { name: 'Case', exact: true }).selectOption('Timed out')
  await scrub.press('End')
  await expect(dialog.locator('.lab-controls')).toContainText('timed out')
  await dialog.getByRole('button', { name: /Prevention/ }).click()
  await dialog.getByRole('combobox', { name: 'Case', exact: true }).selectOption('Short receipt')
  await trace.getByRole('combobox').selectOption({index:1})
  await expect(trace).toContainText('Prevention · 3 linked steps')
  await trace.locator('summary').click()
  await expect(trace).toContainText('1% · Hold for Receiving')
  await checkAccess(page,'Redesign controls')
  await page.setViewportSize({width:390,height:844})
  expect(await trace.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true)
  await page.setViewportSize({width:1280,height:800})
  await dialog.getByText('Change assumptions').click()
  await dialog.getByLabel('Precheck minutes').fill('30')
  await scrub.press('End')
  await expect(dialog.locator('.lab-controls')).toContainText('$33.00')
  await review('Promote to local draft')
  await page.reload()
  await button('Open blueprint').click()
  await expect(page.locator('.lane-card')).toHaveCount(13)
  await compare()
  await dialog.getByRole('button', { name: /Assisted/ }).click()
  await review('Restore baseline')
  await expect(page.locator('.lane-card')).toHaveCount(10)
  console.log('Invoice comparison, replay, owner review, promotion, restart and restoration passed')
  await page.locator('.lane-card[data-kind=decision]').click()
  await button('Edit diagram').click()
  await page.locator('.studio .lane-card[data-kind=decision]').click()
  const properties=page.locator('.studio-actions button[aria-expanded=false]')
  if(await properties.count())await properties.click()
  await page.getByLabel(/Route to Escalate unresolved exception/).fill('Escalate to buyer')
  await button('Save revision').click()
  await expect(page.getByText(/Invoice simulation unavailable/)).toBeVisible()
  await expect(button('Compare')).toHaveCount(0)
  await page.reload()
  await button('Open blueprint').click()
  await expect(page.getByText(/Invoice simulation unavailable/)).toBeVisible()
  console.log('Custom routing stays editable without replaying the original invoice simulation.')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
