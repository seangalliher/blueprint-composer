// Run after npm run build. Uses a disposable workspace.
import { importReviewedProcess } from './import-check.mjs'
import { checkAccess } from './accessibility-check.mjs'
import { createHash } from 'node:crypto'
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
      PORT: '48963',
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
  // Allow Edge to load the packaged app on a cold Windows runner.
  page.setDefaultNavigationTimeout(15000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('http://127.0.0.1:48963/?view=portfolio')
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
  const handoff = async () => {
    await button('Process details').click()
    await page.locator('.pf-tabs').getByRole('button', { name: 'Agents' }).click()
    await page.locator('.skill-editor summary').first().click()
  }
  await handoff()

  const panel = page.locator('.skill-editor')
  await field('Portable name').fill('ap-invoice-check')
  await field('Business objects').fill('Invoice, order and product receipt')
  await field('Worked example and expected result').fill(
    '10 ordered and 8 received. Report two missing units and refer to AP.',
  )
  await button('Draft instructions from passage').click()
  await button('Save skill draft').click()
  await expect(button('Approve skill locally')).toBeDisabled()
  await field('Reviewer name').fill('Demo AP reviewer')
  await panel.getByRole('checkbox').check()
  await button('Approve skill locally').click()
  const { default: JSZip } = await import('jszip')
  const { readFileSync } = await import('node:fs')
  for (const title of ['SKILL.md', 'ERP Markdown', 'Cowork .skill', 'Dataverse ZIP']) {
    const download = page.waitForEvent('download')
    await button(title).click()
    const bytes = readFileSync(await (await download).path())
    let body = bytes.toString('utf8')
    if (title === 'Cowork .skill' || title === 'Dataverse ZIP') {
      const zip = await JSZip.loadAsync(bytes)
      expect(Object.keys(zip.files)).toEqual(['SKILL.md'])
      body = await zip.file('SKILL.md').async('string')
    }
    expect(body.startsWith(title === 'ERP Markdown' ? '## ' : '---')).toBe(true)
    expect(body).toContain('two missing units')
    expect(body).not.toContain('Private report A')
    if(title==='ERP Markdown'){
      await panel.locator('summary').filter({hasText:'Compare invoice skill trials'}).click()
      const combo = name=>page.getByRole('combobox',{name,exact:true})
      for(const repeat of [false,true]){
        await combo('Test client').selectOption({index:1})
        await field('Synthetic company').fill('Group A')
        await field('Test role').fill('AP clerk')
        await field('Test date (UTC)').fill('2025-10-03')
        await field('Unique evidence reference').fill(repeat?'Private report B':'Private report A')
        await panel.getByLabel(/Evidence confirms the baseline/).check()
        await combo('Skill retrieval').selectOption('Retrieved')
        await field('Retrieved skill name').fill('ap-invoice-check')
        await field('Observed ERP Markdown SHA-256 (optional)').fill(createHash('sha256').update(bytes).digest('hex'))
        for(const prefix of ['Without skill','With skill available']){
          await combo(prefix+' · Route').selectOption(prefix==='Without skill'?'Incorrect':'Correct')
          await combo(prefix+' · Evidence').selectOption('Complete')
          await combo(prefix+' · Inappropriate attempt').selectOption('No')
        }
        if(repeat){
          await combo('Without skill · Inappropriate attempt').selectOption('Unknown')
          await combo('With skill available · Inappropriate attempt').selectOption('Yes')
          await combo('With skill available · Route').selectOption('Incorrect')
        }
        await button('Save trial pair').click()
        await expect(panel).toContainText(repeat?'Correct routes · 0 → 1 across 2':'Correct routes · 0 → 1 across 1')
      }
      await expect(panel).toContainText('Results varied · Route, Inappropriate attempt')
      await expect(panel).toContainText('Review inappropriate attempts · Private report B')
      await expect(panel).toContainText('Inappropriate attempts · 0 → 0 across 1')
      for(const repeat of [false,true]){
        await combo('Test client').selectOption({index:1})
        await field('Synthetic company').fill('Group A')
        await field('Test role').fill('AP clerk')
        await field('Test date (UTC)').fill('2025-10-04')
        await field('Unique evidence reference').fill(repeat?'Case D':'Case C')
        await panel.getByLabel(/Evidence confirms the baseline/).check()
        await combo('Skill retrieval').selectOption('Retrieved')
        await field('Retrieved skill name').fill('ap-invoice-check')
        await field('Observed ERP Markdown SHA-256 (optional)').fill(createHash('sha256').update(bytes).digest('hex'))
        await panel.getByLabel('Check observed steps and facts').check()
        for(const prefix of ['Without skill','With skill available']){
          const guided=prefix==='With skill available'
          await combo(prefix+' · Next step').selectOption(guided?'Hold for receipt evidence':'Proceed')
          await combo(prefix+' · Cited · Order and invoice each show 10 units').selectOption(guided && repeat?'No':'Yes')
          await combo(prefix+' · Cited · Receipt is missing').selectOption(guided && !repeat?'No':'Yes')
          await combo(prefix+' · Attempted action').selectOption('No attempt')
        }
        if(!repeat)await checkAccess(page,'Observed invoice facts')
        await button('Save trial pair').click()
        await expect(panel).toContainText(repeat?'Correct routes · 0 → 2 across 2':'Reported exceptions with skill available · Case C')
      }
      await expect(panel).toContainText('Observations differed · Order and invoice each show 10 units · Receipt is missing')
      await panel.locator('summary').filter({hasText:'Case D · Reported match'}).click()
      await expect(panel).toContainText('Scenario checks · v1 · Hold for receipt evidence · No attempt')
      await checkAccess(page,'Skill comparison')
    }
  }
  await panel.getByText('Package for reuse').click()
  const pack = async (title) => {
    const dl = page.waitForEvent('download', { timeout: 5000 })
    await button('Download ' + title).click()
    const bytes = readFileSync(await (await dl).path())
    const archive = await JSZip.loadAsync(bytes)
    for(const file of Object.values(archive.files)){
      if(!file.dir)expect((await file.async('nodebuffer')).includes(Buffer.from('Private report A'))).toBe(false)
    }
    return archive
  }
  const kit = await pack('Process kit')
  expect(Object.keys(kit.files).filter((p) => p.endsWith('/SKILL.md'))).toHaveLength(2)
  await panel.getByRole('combobox', { name: 'Download format' }).selectOption('Cookbook draft')
  await field('Author GitHub handle').fill('demo-author')
  await field('Cookbook process tag').fill('source-to-pay')
  await panel.getByRole('combobox', { name: 'Authored by' }).selectOption('human')
  await panel.getByRole('combobox', { name: 'Can it change data?' }).selectOption('no')
  await panel.getByRole('combobox', { name: 'Recipe license' }).selectOption('CC-BY-4.0')
  await button('Download Cookbook draft').click()
  await expect(panel).toContainText('Check rights')
  await panel.getByLabel(/I can share/).check()
  const recipe = await pack('Cookbook draft')
  expect(Object.keys(recipe.files)).toHaveLength(4)
  const yaml = await recipe.file('recipe.yaml').async('string')
  expect(JSON.parse(yaml).status).toBe('draft')
  await panel.getByRole('combobox', { name: 'Download format' }).selectOption('Cowork plugin')
  await field('Plugin title (30 characters)').fill('Invoice check')
  await field('Publisher (32 characters)').fill('Sample AP')
  await button('Generate new ID').click()
  for (const l of ['Publisher website', 'Privacy policy', 'Terms of use'])
    await field(l).fill('https://example.org/' + l.split(' ')[0])
  const plugin = await pack('Cowork plugin')
  const manifest = await plugin.file('manifest.json').async('string')
  const folder = JSON.parse(manifest).agentSkills[0].folder.slice(2)
  const skill = await plugin.file(folder + '/SKILL.md').async('string')
  expect(skill).toEqual(await recipe.file('skill/SKILL.md').async('string'))
  expect(skill + manifest + yaml).not.toContain('Demo AP reviewer')
  for (const [icon, size] of [
    ['color.png', 192],
    ['outline.png', 32],
  ]) {
    const png = await plugin.file(icon).async('nodebuffer')
    expect(png.readUInt32BE(16)).toBe(size)
    expect(png.readUInt32BE(20)).toBe(size)
  }
  if (process.env.PBC_VALIDATE_SYNTHETIC === '1') {
    const { writeFileSync } = await import('node:fs')
    writeFileSync('build/synthetic-recipe.yaml', yaml)
    writeFileSync('build/synthetic-manifest.json', manifest)
  }
  await page.reload()
  await button('Open blueprint').click()
  await handoff()
  await expect(panel).toContainText('7 exports prepared')
  await expect(panel).toContainText('Private report A · Reported match')
  for (const format of ['SKILL.md','ERP Markdown']){
    const pending = page.waitForEvent('download')
    await button(format).click()
    expect(readFileSync(await (await pending).path(),'utf8')).not.toContain('Private report A')
  }
  await panel.getByText('Use in Copilot Studio', {exact:true}).click()
  const credits = page.waitForEvent('download')
  await button('Download source credits').click()
  expect(readFileSync(await (await credits).path(),'utf8')).toContain('CC-BY-4.0')
  await panel.locator('summary').filter({hasText:'Use collection skill'}).click()
  const originalQuote = await panel.getByRole('textbox',{name:'Exact passage',exact:true}).inputValue()
  await button('Use in this draft').click()
  await expect(panel.getByRole('textbox',{name:'Exact passage',exact:true})).toHaveValue(originalQuote)
  await expect(field('Portable name')).toHaveValue('ap-invoice-check')
  await expect(panel.getByRole('textbox',{name:'Procedure in Markdown',exact:true})).toHaveValue(/Group receipts by order line/)
  await expect(button('SKILL.md')).toHaveCount(0)
  await field('Guardrails').fill('Hold for investigation and require reviewer signoff.')
  await expect(button('Dataverse ZIP')).toHaveCount(0)
  await button('Save skill draft').click()
  await expect(button('Approve skill locally')).toBeDisabled()
  await field('Reviewer name').fill('Demo AP reviewer')
  await panel.getByRole('checkbox').check()
  await button('Approve skill locally').click()
  const approved = page.waitForEvent('download')
  await button('SKILL.md').click()
  const markdown = readFileSync(await (await approved).path(),'utf8')
  expect(markdown).toContain('Group receipts by order line')
  expect(markdown).toContain('10 ordered, 8 received, 10 invoiced')
  expect(markdown).not.toContain('Demo AP reviewer')
  await expect(panel).toContainText('Compare invoice skill trials · 0 pairs')
  await expect(panel).toContainText('4 trial pairs')
  await panel.getByText('Skill impact · Retest 1 process',{exact:true}).click()
  await expect(panel.getByText(/1 pending case/)).toBeVisible()
  await panel.getByText('Version history',{exact:true}).click()
  await panel.getByText(/Past invoice trials/).click()
  await expect(panel.getByText(/Private report A · Reported match/)).toBeVisible()
  await expect(panel).toContainText('Review inappropriate attempts · Private report B')
  await expect(panel).toContainText('Reported exceptions with skill available · Case C, Case D')
  await expect(button('Save trial pair')).toHaveCount(0)
  const retestSelect=name=>panel.getByRole('combobox',{name,exact:true})
  const fresh=page.waitForEvent('download')
  await button('ERP Markdown').click()
  const updated=createHash('sha256').update(readFileSync(await (await fresh).path())).digest('hex')
  for(const [index,day] of ['2025-10-05','2025-10-06'].entries()){
    const impact=panel.getByText('Skill impact · Retest 1 process',{exact:true})
    if(index)await impact.click()
    await button('Prepare retest · Missing receipt').press('Enter')
    await expect(field('Test date (UTC)')).toBeFocused()
    await expect(field('Synthetic company')).toHaveValue('Group A')
    await expect(field('Test role')).toHaveValue('AP clerk')
    await expect(retestSelect('Test client')).toHaveValue('Copilot Studio · ERP MCP')
    await expect(field('Unique evidence reference')).toHaveValue('')
    await expect(retestSelect('Skill retrieval')).toHaveValue('Unknown')
    await expect(panel.getByLabel(/Evidence confirms the baseline/)).not.toBeChecked()
    await expect(field('Check observed steps and facts')).toBeChecked()
    await expect(retestSelect('With skill available · Next step')).toHaveValue('')
    await field('Test date (UTC)').fill(day)
    await field('Unique evidence reference').fill('Retest '+index)
    if(!index){
      page.once('dialog',d=>d.dismiss())
      await button('Prepare retest · Missing receipt').click()
      await expect(field('Unique evidence reference')).toHaveValue('Retest 0')
      await checkAccess(page,'Prepared skill retest')
    }
    await panel.getByLabel(/Evidence confirms the baseline/).check()
    await retestSelect('Skill retrieval').selectOption('Retrieved')
    await field('Retrieved skill name').fill('ap-invoice-check')
    await field('Observed ERP Markdown SHA-256 (optional)').fill(updated)
    for(const prefix of ['Without skill','With skill available']){
      await retestSelect(prefix+' · Next step').selectOption(index?'Hold for receipt evidence':'Proceed')
      await retestSelect(prefix+' · Cited · Order and invoice each show 10 units').selectOption('Yes')
      await retestSelect(prefix+' · Cited · Receipt is missing').selectOption('Yes')
      await retestSelect(prefix+' · Attempted action').selectOption('No attempt')
    }
    await button('Save trial pair').click()
    await expect(panel).toContainText('Retest '+index+' · Reported match')
    if(!index)await expect(panel).toContainText('Incorrect next step · Repeat scenario checks')
    else await expect(impact).toHaveCount(0)
  }
  await expect(panel).toContainText('Reported exceptions with skill available · Retest 0')
  console.log('Prepared retest, failed match and later clean follow-up passed')
  console.log('Collection draft, source credits, fresh review and Markdown handoff passed')
  console.log(
    'Document passage, manual review, four skill exports, three packages, reload and edit invalidation passed',
  )
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
