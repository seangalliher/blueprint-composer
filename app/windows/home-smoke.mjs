// Run after npm run build. Only a disposable local workspace is used.
import { checkAccess } from './accessibility-check.mjs'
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
      PBC_CATALOG_WORKBOOK: process.env.PBC_CATALOG_WORKBOOK,
      PORT: '48995',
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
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
  const button=name=>page.getByRole('button',{name,exact:true})
  const nav=name=>page.getByRole('navigation',{name:'Workspace'}).getByRole('button',{name,exact:true}).click()
  const shot=async name=>{
    if(process.argv.includes('--screens'))await page.screenshot({path:'build/'+name+'.png'})
    await checkAccess(page,name)
  }
  await page.goto('http://127.0.0.1:48995/?view=portfolio&section=Home')
  await expect(button('Create company')).toBeVisible()
  await shot('Home-new')
  for(const name of ['North Manufacturing','West Advisory']){
    await button('Create company').press('Enter')
    await field('Company name').fill(name)
    await button('Save company').click()
    await expect(button('Add from library')).toBeVisible()
    await nav('Home')
  }
  await nav('Portfolio')
  await button('New process').click()
  await page.locator('select[name=blueprint]').selectOption('invoice-exception-triage')
  await field('Business area').fill('Source to pay')
  await field('Owner role').fill('Group finance')
  await button('Save process').click()
  await expect(page.getByText('Edit process details')).toBeVisible()
  await nav('Home')
  await expect(button('Explore blueprints')).toBeVisible()
  await shot('Home-company')
  const company=name=>page.locator('.studio-company').filter({hasText:name}).click()
  await company('North Manufacturing')
  await button('Add from library').click()
  const choose=()=>page.locator('.studio-split section').first().getByRole('button').first().press('Enter')
  await choose()
  await shot('Library-review')
  await button('View shared process').click()
  await button('Back to model').click()
  await button('Review for North Manufacturing').click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const adopt=async name=>{
    await button('Review for '+name).click()
    await field('Process owner').fill(name+' finance')
    await field('Reviewer role').fill(name+' lead')
    await field('What changes').fill(name+' policy')
    await button('Create company draft').click()
    await expect(page.getByRole('region',{name:'Selected design'}).getByText(name+' finance',{exact:true})).toBeVisible()
    await expect(page.getByText(/No linked workflows/)).toBeVisible()
  }
  await adopt('North Manufacturing')
  await shot('Company-model')
  await button('Open blueprint').click()
  await expect(page.locator('.drawing-room')).toBeVisible()
  await button('Back to model').click()
  await expect(page.getByRole('region',{name:'Selected design'}).getByText('North Manufacturing finance',{exact:true})).toBeVisible()
  await nav('Home')
  await button('Explore blueprints').click()
  await choose()
  const target=page.getByRole('combobox',{name:'Destination company'})
  await target.selectOption({index:1})
  await expect(button('Open company version')).toBeVisible()
  await target.selectOption({index:2})
  await adopt('West Advisory')
  await page.setViewportSize({width:820,height:720})
  await shot('Company-narrow')
  await page.reload()
  await nav('Home')
  await company('North Manufacturing')
  await choose()
  await expect(page.getByRole('region',{name:'Selected design'}).getByText('North Manufacturing finance',{exact:true})).toBeVisible()
  await page.setViewportSize({width:1280,height:840})
  await button('Add from library').click()
  await button('All library designs').click()
  await button('Community').click()
  await page.locator('[data-library-entry=starter]').click()
  await field('Local owner role').fill('Finance')
  await page.getByRole('checkbox').check()
  await button('Add to my library').click()
  await expect(button('Review for North Manufacturing')).toBeVisible({timeout:15000})
  const requirements=page.locator('.studio-requirements')
  await expect(page.getByRole('region',{name:'Model explorer'}).getByRole('button',{name:/Vendor invoice exceptions · v1/})).toHaveCount(1)
  await requirements.locator(':scope > summary').click()
  await expect(requirements).toContainText('Invoice Exception Workbench')
  await requirements.getByText('What if a dependency is unavailable?').click()
  await requirements.getByLabel('Unavailable item').selectOption('businessSkill')
  await expect(requirements.getByRole('status')).toContainText('Workflow')
  await shot('Company-requirements')
  await button('Review for North Manufacturing').click()
  await page.keyboard.press('Escape')
  await button('Start with a procedure').click()
  await button('Try a short returns procedure').click()
  await page.getByText('Preview 2 suggested steps').click()
  await button('Use suggestions for review').click()
  await page.getByLabel(/I checked the order/).check()
  await page.getByText(/^Portfolio details ·/).click()
  const portfolio=page.getByRole('dialog')
  await portfolio.getByLabel('Business area').fill('Order to cash')
  await portfolio.getByLabel('Owner role').fill('Returns lead')
  await portfolio.getByLabel('Business goal').fill('Resolve returns earlier')
  await portfolio.getByLabel('Measure').fill('First review resolution rate')
  await button('Save process').click()
  await button('Review saved blueprint for North Manufacturing').click()
  await expect(button('Review for North Manufacturing')).toBeVisible()
  await expect(page.locator('.studio-split')).toContainText('First review resolution rate')
  await button('Browse catalog').click()
  await expect(page.getByText(/review it for North Manufacturing/)).toBeVisible()
  if(process.env.PBC_CATALOG_WORKBOOK){
    await page.locator('.catalog-starts').getByText('Quality hold recovery',{exact:true}).click()
    await button('Use Quality hold recovery starter').click({timeout:30000})
    await expect(button('Review for North Manufacturing')).toBeVisible()
    await expect(page.locator('.studio-split')).toContainText('Quality hold to customer promise recovery')
    console.log('Scoped catalog starter retained its destination')
  }
  await nav('Home')
  await expect(page.locator('.studio-company').filter({hasText:'North Manufacturing'})).toContainText('1 process')
  await button('Explore blueprints').click()
  await page.getByRole('region',{name:'Model explorer'}).getByRole('button',{name:/Vendor invoice exceptions · v1/}).click()
  await button('Create company').click()
  await field('Company name').fill('Zenith')
  await button('Save company').click()
  await expect(button('Review for Zenith')).toBeVisible()
  await expect(page.locator('.studio-requirements')).toContainText('Vendor invoice exceptions')
  expect(violations).toEqual([])
  console.log('Two independent local drafts, company and library entry, cancel, duplicate, drawing and reload passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
