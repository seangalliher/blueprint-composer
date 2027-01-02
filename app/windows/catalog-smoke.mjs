// Run after npm run build. Uses a disposable workspace.
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
  mkdirSync(join(dir, 'source'))
  copyFileSync(process.env.PBC_CATALOG_WORKBOOK, join(dir, 'source', 'microsoft-bpc-2026-11.xlsx'))
  await start('source')
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('http://127.0.0.1:48979/?view=portfolio&section=Business%20Process%20Catalog')
  const field = (name) => page.getByLabel(name, { exact: true })

  const open = () => page.goto('http://127.0.0.1:48979/?view=portfolio&section=Business%20Process%20Catalog')
  let downloads=0
  page.on('request',request=>{if(request.url().endsWith('/api/bpc/load')) downloads++})
  await button('Blueprint library').click()
  await expect(button('Browse processes')).toBeVisible({timeout:30000})
  await field('Find a blueprint').fill('75.50.020.000')
  const invoice=page.getByRole('button',{name:/75.50.020.000.*Review process/})
  await expect(invoice).toHaveCount(1)
  await expect(page.getByRole('button',{name:/Complete collection/})).toBeVisible()
  await checkAccess(page,'Catalog and community matches')
  if(process.argv.includes('--screens')) await page.screenshot({path:'build/library-catalog.png'})
  const {default:ExcelJS}=await import('exceljs')
  const book=new ExcelJS.Workbook()
  const sheet=book.addWorksheet('Local updates')
  sheet.addRow(['Process Sequence ID','Title','Catalog status'])
  sheet.addRow(['75.50.020.000','Local invoice revision','Active'])
  sheet.addRow(['99.90.010.000','Local invoice revision','Active'])
  sheet.addRow(['99.90.020.000','Historical process','Retired'])
  sheet.addRow(['99.90.030.000','Unresolved process','Active'])
  sheet.addRow(['99.90.030.000','Conflicting reference','Active'])
  await page.getByText('Compare a local workbook',{exact:true}).press('Enter')
  await field('Comparison workbook').setInputFiles({name:'local-update.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())})
  const changes=page.getByRole('region',{name:'Workbook comparison'})
  await expect(changes).toBeVisible()
  await field('Search comparison').fill('Local invoice revision')
  await expect(changes.getByRole('status')).toContainText('2 references')
  await changes.getByText(/Revised · 75.50.020.000/).click()
  await expect(changes).toContainText('Local row 2')
  await expect(changes).toContainText('New · 99.90.010.000')
  await checkAccess(page,'Compare local reference workbook')
  if(process.argv.includes('--screens')) await page.screenshot({path:'build/library-comparison.png'})
  await field('Search comparison').fill('99.90.')
  await expect(changes).toContainText('Conflict · 99.90.030.000')
  await expect(changes).toContainText('Inactive · 99.90.020.000')
  await button('Clear comparison').click()
  await expect(changes).toHaveCount(0)
  await expect(field('Find a blueprint')).toHaveValue('75.50.020.000')
  await invoice.press('Enter')
  await expect(button('Use Vendor invoice exceptions starter')).toBeVisible()
  await button('← Back to library').click()
  await expect(invoice).toBeFocused()
  expect(downloads).toBe(0)
  await open()
  if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/catalog-home.png' })
  for (const title of ['Vendor invoice exceptions', 'Quality hold recovery']) {
    await page.locator('.catalog-starts').getByText(title, { exact: true }).click()
    await expect(button('Use ' + title + ' starter')).toBeVisible({ timeout: 30000 })
    if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/catalog-design.png' })
    await button('Use ' + title + ' starter').click()
    await expect(page.locator('.lane-card').first()).toBeVisible()
    await open()
  }
  await expect(page.locator('h1')).toHaveText('Blueprint library')
  await expect(button('Process catalog')).toHaveCount(0)
  await expect(field('Coverage')).toBeVisible({timeout:30000})
  const tiles=page.locator('.library-node')
  const area=name=>tiles.filter({hasText:name})
  const capture=async name=>{if(process.argv.includes('--screens'))await page.screenshot({path:'build/library-'+name+'.png'})}
  await capture('map')
  await checkAccess(page,'Library process map')
  await area('Record to report').press('Enter')
  await expect(page.locator('#map-level')).toBeFocused()
  await expect(tiles.first()).toBeVisible()
  await capture('record')
  await tiles.first().click()
  await expect(page.locator('[data-library-entry^="catalog:"]').first()).toBeVisible()
  await button('All processes').click()
  await area('Source to pay').click()
  await expect(page.locator('[data-library-entry="starter"]')).toBeVisible()
  await tiles.filter({hasText:/[1-9] blueprint/}).first().click()
  await expect(page.locator('[data-library-entry="starter"]')).toBeVisible()
  await capture('area')
  await checkAccess(page,'Library area results')
  await button('All processes').click()
  expect(downloads).toBe(0)
  await field('Coverage').selectOption('draft', { timeout: 30000 })
  await expect(page.locator('button.pf-row').filter({ hasText: '1 draft' })).toHaveCount(2)
  await page.locator('button.pf-row').filter({ hasText: '75.50.020.000' }).click()
  async function compare(){
    await button('What if?').click()
    const sheet=page.getByRole('dialog',{name:'What if?'})
    const volume=sheet.getByLabel('Monthly cases',{exact:true})
    await expect(volume).toHaveValue('1000')
    if(process.argv.includes('--screens')) await page.screenshot({path:'build/what-if.png'})
    await checkAccess(page,'What if comparison')
    await expect(sheet.getByRole('status')).toContainText('without AI costs less')
    await volume.fill('')
    await expect(sheet.getByRole('alert')).toBeVisible()
    await volume.fill('10000')
    await sheet.getByRole('slider').press('End')
    await expect(sheet.getByRole('status')).toContainText('AI leads')
    await sheet.locator('summary').filter({hasText:'Explore this blueprint'}).click()
    await expect(sheet.locator('.wi-source')).toContainText('Check earlier')
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  }
  await button('Create workflow blueprint').click()
  await expect(page.locator('.lane-card').first()).toBeVisible()
  await compare()
  for (const mode of ['Start from scratch', 'Paste a procedure']) {
    await open()
    await button(mode).click()
    await field('Process name').fill('Supplier inquiry')
    await field('Business area').fill('Procurement')
    await field('Process owner').fill('Buyer')
    await page
      .locator('.catalog-starts textarea')
      .fill(
        mode === 'Start from scratch'
          ? 'Read inquiry\nCheck reference'
          : '1. Read inquiry\n2. Check reference',
      )
    await button('Draw process').click()
    await compare()
    await expect(page.locator('.lane-card').filter({ hasText: 'Read inquiry' })).toBeVisible()
  }
  const legacy='http://127.0.0.1:48979/?from=portfolio&view=processes'
  const map=async()=>{
    await expect(page.locator('.pf-map')).toBeVisible()
    await expect(page.locator('.process-catalog-view')).toHaveCount(0)
    await expect(button('Process catalog')).toHaveCount(0)
  }
  await page.goto(legacy)
  await map()
  const [record]=await (await page.request.get('http://127.0.0.1:48979/api/process-catalog')).json()
  await page.goto(legacy+'&processId='+encodeURIComponent(record.id)+'&processVersion='+record.version)
  await expect(page.locator('.pc-detail-back')).toBeVisible()
  await expect(page.getByRole('link',{name:'Process catalog'})).toHaveCount(0)
  await page.locator('.pc-detail-back').click()
  await map()
  console.log('Legacy portfolio map and pinned editor return passed')
  console.log(
    'Two catalog starters, exact draft coverage, generated steps and independent process creation passed',
  )
} finally {
  await browser?.close()
  if (app?.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
