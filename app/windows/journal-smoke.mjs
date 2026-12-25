// Run after npm run build. Only a disposable local workspace is used.
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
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
      PORT: '48972',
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
  await page.goto('http://127.0.0.1:48972/?view=portfolio')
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

  const journal = async () => {
    await page.getByText(/Optimize & Reuse/).click()
  }
  const promote = async (name) => {
    await page.getByLabel(/owner reviewed/).check()
    await page.getByLabel(/Confirm owner role/).fill(name + ' finance')
    await button('Promote to local draft').click()
    await expect(page.locator('.lane-card')).toHaveCount(13)
  }
  await button('Open blueprint').click()
  await button('Compare').click()
  const samples=page.locator('.lab-examples')
  await samples.locator('summary').first().click()
  await button('Review company samples').click()
  await expect(samples.getByText(/19 new records/)).toBeVisible()
  await button('Save six cases for Joint venture').click()
  await expect(samples.getByText(/Already saved/)).toBeVisible()
  await samples.getByText('Make or open a sample pack').click()
  await samples.getByLabel('Seed (').fill('872')
  await button('Generate cases').click()
  await button('Review company samples').click()
  await expect(samples.getByText(/19 new records/)).toBeVisible()
  await samples.getByLabel('Open saved samples').selectOption({index:1})
  await button('Review company samples').click()
  await expect(samples.getByText(/Already saved/)).toBeVisible()
  await samples.locator('summary').first().click()
  await button('Monthly economics').click()
  await page.getByText('Compare with case evidence', { exact: true }).click()
  await button('Try synthetic cases').click()
  const evidence = page.getByLabel('Case evidence JSON')
  const sample = JSON.parse(await evidence.inputValue())
  const visits = sample.records[0].events
  visits.pop()
  visits.splice(2, 0, { ...visits[1], minutes: null, credits: 0 })
  await evidence.fill(JSON.stringify(sample))
  await page.getByText('Review cases with different paths or repeated steps', {exact:true}).click()
  await expect(page.getByText(/1 path differs from replay · 2 repeated steps/)).toBeVisible()
  await expect(page.getByText(/the record ended/)).toBeVisible()
  await page.getByLabel(/Offer just this/).check()
  await button('Attach evidence for local storage on approval').click()
  await promote('Joint venture')
  await page.reload()
  await button('Open blueprint').click()
  await button('Compare').click()
  await samples.locator('summary').first().click()
  await button('Review company samples').click()
  await expect(samples.getByText(/Originally saved for blueprint v1/)).toBeVisible()
  await samples.locator('summary').first().click()
  await journal()
  await page.getByText('Review case paths and deployment', {exact:true}).click()
  await expect(page.getByText(/the record ended/)).toBeVisible()
  await expect(page.getByText(/2 repeated visits/)).toBeVisible()
  await button('Try later synthetic cases').click()
  await page.getByLabel(/Save this de-identified/).check()
  await button('Record follow-up').click()
  await expect(page.getByText(/After · Synthetic/)).toBeVisible()
  await expect(page.getByText('Check case outcomes against independent review')).toHaveCount(0)
  // Browser fixture only. Exercise the observed-report controls without installing a machine key.
  const matcher = '**/api/invoice-journal/**'
  await page.route(matcher, async route => {
    if (route.request().url().endsWith('/check')) {
      const body = route.request().postDataJSON()
      if (body.cohort !== 'baseline') throw Error('wrong cohort')
      if (!body.receipt) return route.fulfill({json:{scope:{company:'demo'}}})
      return route.fulfill({json:{issuedAt:'2026-01-31T00:00:00Z',results:[
        {case:'demo-0',status:'matched',verdict:true},
        {case:'demo-1',status:'disputed',verdict:false},
        {case:'demo-2',status:'missing',verdict:null},
      ]}})
    }
    const response = await route.fetch()
    const json = await response.json()
    json.history[0].baseline.trace.source = 'observed'
    json.history[0].baseline.summary.source = 'observed'
    await route.fulfill({response,json})
  })
  await page.reload()
  await button('Open blueprint').click()
  await button('Compare').click()
  await journal()
  await page.getByText('Check case outcomes against independent review').click()
  const download = page.waitForEvent('download')
  await button('Download review scope').click()
  expect((await download).suggestedFilename()).toBe('invoice-baseline-scope.json')
  const report = page.getByLabel('Signed reviewer report (before)')
  const upload = text => report.setInputFiles({name:'review.json',mimeType:'application/json',buffer:Buffer.from(text)})
  await upload('{"message":"fixture"}')
  await expect(page.getByText(/1 of 3 reported outcomes corroborated/)).toBeVisible()
  await expect(page.getByText(/Disagrees with reported result/)).toBeVisible()
  await expect(page.getByText(/Reviewer decision missing/)).toBeVisible()
  await upload('invalid')
  await expect(page.getByText(/Unable to verify/)).toBeVisible()
  await expect(page.getByText(/reported outcomes corroborated/)).toHaveCount(0)
  await page.unroute(matcher)
  await button('Close dialog').click()
  await button('Portfolio').click()
  await field('Company').selectOption({ label: 'Parent' })
  await button('Open blueprint').click()
  await button('Compare').click()
  await journal()
  await button('Review for reuse').click()
  await promote('Parent')
  await page.reload()
  await button('Open blueprint').click()
  await button('Compare').click()
  await journal()
  await expect(page.getByText(/Adopted receipt check/)).toBeVisible()
  await expect(page.locator('.journal')).not.toContainText('Joint venture')
  await page.goto('http://127.0.0.1:48972/?view=portfolio')
  await field('Company').selectOption({ label: 'Joint venture' })
  await button('Company model').click()
  await button('Implementation').click()
  await page.getByText('Local rehearsals',{exact:true}).click()
  await expect(page.locator('.ip-panel')).toContainText('Now v2')
  await button('Close dialog').click()
  await button('Company model').click()
  await button('Set company goals').click()
  await field('Company strategy').fill('Reduce invoice delays')
  await page.getByRole('textbox',{name:'Capability 1'}).fill('Settlements')
  await page.getByRole('checkbox',{name:/Invoice exception/i}).check()
  await field('Owner').fill('Finance director')
  await field('Strategic objective').fill('Protect supplier cash flow')
  await field('Key result metric').fill('Invoices paid on time (%)')
  await field('Baseline').fill('90')
  await field('Target').fill('98')
  await field('Period').fill('FY27')
  await field('Settlements').check()
  await button('Save company goals').click()
  await page.getByText('Company targets · 1').click()
  await page.getByText('Review evidence for these targets').click()
  const panel = page.locator('.goal-evidence')
  await expect(panel.getByText(/Simulation · Blueprint/)).toHaveCount(2)
  await panel.getByText(/Simulation · Blueprint/).last().click()
  await expect(panel.getByText(/Missing effort/)).toBeVisible()
  await expect(panel.getByText(/Process or blueprint changed/)).toBeVisible()
  await expect(panel.getByText(/labor and credits per case · unknown/)).toBeVisible()
  await panel.getByText(/Simulation · Blueprint/).first().click()
  await expect(panel.getByText(/labor and credits per case · USD/)).toBeVisible()
  const review = panel.locator('details').filter({has: page.locator('summary').filter({hasText:'Review against a target'})}).filter({hasNot: page.locator('details')}).first()
  await review.locator('summary').click()
  await review.getByLabel('Sample measure').selectOption('Correct cases (%)')
  await review.getByLabel('Cases covered').fill('Short deliveries')
  await review.getByLabel('Period start').fill('2027-01-01')
  await review.getByLabel('Period end').fill('2027-12-31')
  const aligned = review.getByRole('checkbox')
  await aligned.check()
  await review.getByLabel('Cases covered').fill('Short deliveries only')
  await expect(aligned).not.toBeChecked()
  await review.getByLabel('Qualitative feedback').fill('Reviewers want the receipt earlier.')
  await review.getByLabel('Next step').selectOption('Collect more evidence')
  await review.getByLabel('Reason for decision').fill('Correct disposition cannot establish payment date.')
  const sent = page.waitForRequest(r => r.url().endsWith('/review') && r.method() === 'POST')
  await review.getByRole('button', {name:'Save review'}).click()
  const request = await sent
  await expect(review.getByText(/Saved locally/)).toBeVisible()
  await expect(review.locator('article')).toContainText('Context only')
  await expect(review.locator('article')).toContainText('Events outside the reporting period')
  const data = request.postDataJSON()
  for (const [extra, code] of [[{},409],[{previous:1,revision:data.revision+1},409],
    [{previous:1,result:crypto.randomUUID()},409],[{previous:1,reading:100},422]]) {
    const response = await page.evaluate(async ({url,body}) => (await fetch(url,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    })).status, {url:request.url(),body:{...data,...extra}})
    expect(response).toBe(code)
  }
  await page.getByText('Review evidence for these targets').click()
  await expect(panel.locator('article')).toHaveCount(0)
  await page.getByText('Review evidence for these targets').click()
  await panel.getByText(/Simulation · Blueprint/).first().click()
  await review.locator('summary').click()
  await expect(review.locator('article')).toHaveCount(1)
  await expect(review.locator('article')).toContainText('Reviewers want the receipt earlier.')
  await expect(review.locator('article')).toContainText('Correct disposition cannot establish payment date.')
  await expect(review.getByText('Preview reusable design')).toHaveCount(0)
  await review.getByLabel('Cases covered').fill('Private scope 872')
  await review.getByLabel('Period start').fill('2025-01-01')
  await review.getByLabel('Period end').fill('2027-12-31')
  await review.getByLabel('Next step').selectOption('Keep current design')
  await review.getByLabel('Reason for decision').fill('Local control 179')
  await review.getByRole('button', {name:'Save review'}).click()
  await review.getByText('Preview reusable design').click({timeout:5000})
  const file = await review.getByLabel('Exact blueprint file').inputValue()
  expect(file).not.toMatch(/Private scope|Local control|Reviewers want|demo-0|copilotstudio.microsoft.com/i)
  expect(JSON.parse(file).blueprints[0].nodes.some(n=>n.id==='early-gate')).toBe(true)
  const patternDownload = page.waitForEvent('download')
  await review.getByText('Download receipt blueprint').click()
  expect(readFileSync(await (await patternDownload).path(),'utf8')).toBe(file)
  await expect(review.getByText('Compare quality with signed verdicts')).toHaveCount(0)
  await checkAccess(page,'Saved outcome review')
  await expect(panel).not.toContainText('Parent')
  await page.goto('http://127.0.0.1:48972/?view=portfolio')
  await button('Blueprint library').click()
  await page.locator('input[type=file]').setInputFiles({
    name:'early-receipt-check.json',mimeType:'application/json',buffer:Buffer.from(file),
  })
  await field('Local owner role').fill('Operations')
  await page.getByRole('checkbox').check()
  await button('Add to my library').click()
  await button('Compare').click()
  const lab = page.getByRole('dialog',{name:'Invoice design lab'})
  await expect(lab).toContainText('Reusable receipt check')
  await expect(lab).toContainText('Overview → Use in a company')
  await expect(lab).not.toContainText('Private scope')
  await expect(lab).not.toContainText('Optimize & Reuse')
  await expect(button('Monthly economics')).toHaveCount(0)
  await lab.getByRole('slider').press('End')
  await expect(lab.locator('.lab-controls')).toContainText('Receiving must resolve the hold')
  await lab.getByRole('button',{name:/Assisted/}).click()
  await expect(button('Restore baseline')).toHaveCount(0)
  await expect(button('Promote to local draft')).toHaveCount(0)
  await checkAccess(page, 'Reimported public receipt design')
  await button('Close dialog').click()
  await button('Process details').click()
  await button('Overview').click()
  await button('Use in a company').click()
  await page.getByRole('dialog').getByRole('combobox',{name:'Company',exact:true}).selectOption({label:'Joint venture'})
  await field('Process owner').fill('Regional finance')
  await field('Reviewer role').fill('Regional lead')
  await field('What changes').fill('Review receipts first')
  await button('Create company draft').click()
  await button('Open blueprint').click()
  await button('Compare').click()
  await expect(lab).toContainText('Reusable receipt check')
  await expect(lab).not.toContainText('Overview → Use in a company')
  await expect(lab).not.toContainText('Parent finance')
  await expect(lab).not.toContainText('Optimize & Reuse')
  await expect(button('Promote to local draft')).toHaveCount(0)
  console.log('Optimize, follow-up, company target review, export, import and cross-company replay passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
