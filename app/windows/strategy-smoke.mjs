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
      PORT: '48974',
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
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.getByLabel(name, { exact: true })
  const add = async (name) => {
    await button('Manage companies').click()
    await page.getByRole('dialog').getByText('Add company').click()
    await field('Company name').fill(name)
    await button('Save company').click()
    await expect(field('Company').locator('option:checked')).toHaveText(name)
  }
  await page.goto('http://127.0.0.1:48974/?view=portfolio')
  await button('New process').click()
  await page.locator('select[name=blueprint]').selectOption('invoice-exception-triage')
  await field('Business area').fill('Source to pay')
  await field('Owner role').fill('Group finance')
  await button('Save process').click()
  await expect(button('Edit process details').or(page.getByText('Edit process details'))).toBeVisible()
  for (const name of ['Parent', 'Joint venture']) {
    await add(name)
    await button('Use shared process').click()
    await field('Process owner').fill(name + ' finance')
    await field('Reviewer role').fill(name + ' lead')
    await field('What changes').fill(name + ' policy')
    await button('Create company draft').click()
    await expect(page.locator('.company-context').getByText(name + ' policy')).toBeVisible()
    await expect(field('Company').locator('option:checked')).toHaveText(name)
  }
  await page.goto('http://127.0.0.1:48974/?view=portfolio')
  await expect(button('Open blueprint')).toBeVisible()
  for (const [company, target] of [
    ['Parent', '8'],
    ['Joint venture', '12'],
  ]) {
    await field('Company').selectOption({ label: company })
    await page.locator('.lane-card[data-kind=agent]').first().click()
    await page.getByRole('button',{name:/^Strategy( ·|$)/}).click()
    await expect(field('KPI target')).toHaveValue('')
    await field('Company objective').fill('Pay suppliers on time')
    await field('KPI target').fill(target)
    await field('Review period').fill('Q1')
    await field('Accountable person or role').fill(company + ' controller')
    await field('Agent objective').fill('Explain variances')
    await field('Authority limits').fill('Read only')
    await field('Credits per case').fill('0')
    await field('Quality target').fill('98% evidence coverage')
    await field('Escalation to a human').fill('Controller investigates any missing receipt')
    if (company === 'Joint venture') {
      await expect(page.getByText(/KPI target conflict/)).toBeVisible()
      if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/strategy.png' })
    }
    await button('Save strategy').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await page.reload()
  await expect(button('Open blueprint')).toBeVisible()
  await field('Company').selectOption({ label: 'Parent' })
  await button('Company model').click()
  await button('Company structure').click()
  const directory=page.getByRole('group',{name:'Company directory'})
  const chooseOrg=async name=>directory.getByRole('button',{name}).press('Enter')
  await directory.getByRole('button',{name:/^Joint venture/}).dragTo(directory.getByRole('button',{name:/^Parent/}))
  await expect(field('Parent (%)')).toHaveValue('100')
  await button('Discard').click()
  await chooseOrg(/^Joint venture/)
  await field('Add owner').selectOption({label:'Parent'})
  await field('Parent (%)').fill('50')
  await button('Save structure').click()
  await expect(button('Undo last save')).toBeVisible()
  await button('List').click()
  await expect(directory).toContainText('Parent 50%')
  await button('Hierarchy').click()
  await chooseOrg(/^Parent/)
  await field('Add owner').selectOption({label:'Joint venture'})
  await expect(button('Save structure')).toBeDisabled()
  await expect(page.getByText(/circular ownership/)).toBeVisible()
  await button('Discard').click()
  await button('Close dialog').click()
  await button('Company structure').click()
  await expect(directory).toContainText('50% owned by Parent')
  await chooseOrg(/^Joint venture/)
  await field('Parent (%)').fill('80')
  await button('Save structure').click()
  await button('Undo last save').click()
  await expect(field('Parent (%)')).toHaveValue('50')
  await checkAccess(page,'Ownership')
  await page.setViewportSize({width:390,height:844})
  const structure=page.getByRole('dialog',{name:'Company structure'})
  if(await structure.evaluate(el=>el.scrollWidth>el.clientWidth))throw Error('ownership overflow')
  await page.setViewportSize({width:1280,height:840})
  await field('Find company').fill('Joint venture')
  await expect(directory.getByRole('button')).toHaveCount(1)
  await button('Close dialog').click()
  const model = page.getByRole('region', { name: 'Strategy and process' })
  await expect(model).toContainText('Parent controller')
  await expect(model).toContainText('reduce to 8')
  await expect(model).toContainText('Read only')
  await button('Set company goals').click()
  await field('Company strategy').fill('Keep suppliers paid reliably')
  await page.getByRole('textbox',{name:'Capability 1'}).fill('Supplier settlements')
  await page.getByRole('checkbox',{name:/Invoice exception/i}).check()
  await field('Owner').fill('Finance director')
  await field('Strategic objective').fill('Protect supplier cash flow')
  await field('Key result metric').fill('Invoices paid on time (%)')
  await field('Baseline').fill('90')
  await field('Target').fill('98')
  await field('Period').fill('FY27')
  await field('Supplier settlements').check()
  await checkAccess(page,'Edit company goals')
  await button('Save company goals').click()
  const goals=page.getByRole('region',{name:'Company goals'})
  await expect(goals).toContainText('90 → 98')
  await page.reload()
  await field('Company').selectOption({label:'Parent'})
  await button('Company model').click()
  await expect(goals).toContainText('Protect supplier cash flow')
  await button('Edit company goals').click()
  await expect(field('Supplier settlements')).toBeChecked()
  await field('Target').fill('99')
  await button('Save company goals').click()
  await expect(goals).toContainText('Revision 2')
  await button('Review history').click()
  const historyView=page.getByRole('dialog',{name:/Goal history/})
  await expect(historyView).toContainText('90 → 98')
  await expect(historyView).toContainText('90 → 99')
  await checkAccess(page,'Goal history')
  await button('Close dialog').click()
  await expect(goals).toContainText('90 → 99')
  await page.setViewportSize({width:390,height:844})
  expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true)
  await page.setViewportSize({width:1280,height:840})
  await field('Search company model').fill('no matches')
  await goals.getByRole('button',{name:/Invoice exception/i}).click()
  await expect(model).toContainText('Parent controller')
  await button('Review workflows').click()
  await expect(page.getByRole('heading',{name:'Linked workflows'})).toBeVisible()
  await page.goBack()
  await expect(goals).toContainText('90 → 99')
  await button('View outcomes').click()
  await expect(button('Open outcome scorecard')).toBeVisible()
  await expect(field('Company').locator('option:checked')).toHaveText('Parent')
  await page.goBack()
  await expect(goals).toContainText('90 → 99')
  await checkAccess(page, 'Company model')
  if (process.argv.includes('--screens')) await page.screenshot({ path: 'build/company-model.png' })
  await model.getByRole('button',{name:/Joint venture/}).click()
  await expect(field('Company').locator('option:checked')).toHaveText('Joint venture')
  await expect(button('Set company goals')).toBeVisible()
  await expect(model).toContainText('Joint venture controller')
  await expect(model).toContainText('reduce to 12')
  await page.setViewportSize({ width:390, height:844 })
  expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true)
  await page.setViewportSize({ width:1280, height:840 })
  await model.getByRole('button',{name:/Parent/}).click()
  await field('Search company model').fill('Parent controller')
  await model.getByRole('button',{name:/Explain variances/}).press('Enter')
  await expect(page.locator('.lane-card[aria-pressed=true]')).toHaveAttribute('data-kind','agent')
  await expect(field('Company').locator('option:checked')).toHaveText('Parent')
  await button('Company model').click()
  await expect(field('Search company model')).toHaveValue('Parent controller')
  await button('Portfolio').click()
  await field('Search portfolio').fill('Pay suppliers on time')
  await page.getByRole('button',{name:/^Strategy( ·|$)/}).click()
  await expect(field('KPI target')).toHaveValue('8')
  await expect(field('Credits per case')).toHaveValue('0')
  await expect(field('Accountable person or role')).toHaveValue('Parent controller')
  await button('Show on map').click()
  await expect(page.locator('.lane-card[aria-pressed=true]')).toHaveAttribute('data-kind', 'agent')
  await button('Open blueprint').click()
  await page.getByRole('button',{name:/^Strategy( ·|$)/}).click()
  await expect(page.getByRole('textbox', { name: 'Agent objective' })).toHaveValue('Explain variances')
  await button('Close dialog').click()
  await button('Portfolio').click()
  await button('Explore Northwind').click()
  await page.getByRole('button',{name:/^Strategy( ·|$)/}).click()
  await expect(field('Company objective')).toHaveValue(/Pay suppliers/)
  await field('KPI target').fill('4')
  await button('Save sample plan').click()
  await page.reload()
  await page.getByRole('button',{name:/^Strategy( ·|$)/}).click()
  await expect(field('KPI target')).toHaveValue('8')
  await button('Close dialog').click()
  await button('Company model').click()
  for(const [category,asset,kind] of [
    ['Workflows','Invoice review','approval'],
    ['Apps','Invoice Exception Workbench','approval'],
    ['AI agents','Invoice investigator','agent'],
    ['Skills','Three-way matching','rule'],
    ['Skills','Retrieve invoice evidence',null],
  ]){
    await page.getByRole('group',{name:'Browse company model'}).getByRole('button',{name:category,exact:true}).click()
    const list=page.getByRole('group',{name:category+' in company model'})
    await list.getByRole('button').filter({hasText:asset}).first().press('Enter')
    const selected=page.locator('.lane-card[aria-pressed=true]')
    if(kind) await expect(selected).toHaveAttribute('data-kind',kind)
    else await expect(selected).toContainText(/evidence|invoice|receipt/i)
    await button('Company model').click()
  }
  await field('Search company model').fill('Three-way matching')
  await page.getByRole('button',{name:/Skill Three-way matching/}).click()
  await expect(page.locator('.lane-card[aria-pressed=true]')).toHaveAttribute('data-kind','rule')
  await button('Company model').click()
  await field('Search company model').fill('Invoice Exception Workbench')
  await page.getByRole('button',{name:/App Invoice Exception Workbench/}).click()
  await expect(page.locator('.lane-card[aria-pressed=true]')).toHaveAttribute('data-kind','approval')
  console.log(
    'Verified strategy persistence, two companies, conflicting targets, navigation and sample isolation',
  )
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
