// Run after npm run build. Uses a disposable workspace.
import JSZip from 'jszip'
import { checkAccess } from './accessibility-check.mjs'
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
      PORT: '48968',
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
  await page.goto('http://127.0.0.1:48968/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()

  await library()
  await button('Start with a procedure').click()
  await page.getByRole('button', { name: /Try vendor invoice exceptions/ }).click()
  await page.getByText('Compare price rules for step 4').click()
  await expect(page.getByRole('status').getByText(/AP continues routine review/)).toBeVisible()
  await page.getByLabel(/Review price differences above/).selectOption('1')
  await expect(page.getByRole('status').getByText(/The buyer checks the price/)).toBeVisible()
  await expect(page.locator('.policy-preview')).toContainText('5 of 13 cases change route')
  await page.getByText('Use this example in Studio').click()
  const payload = field('Case details JSON')
  expect(JSON.parse(await payload.inputValue())).toMatchObject({ invoiceCents:10150,poCents:10000,billed:1 })
  await field('Invoice price per unit ($)').fill('101.001')
  await expect(payload).toHaveCount(0)
  await expect(page.getByText(/Correct the highlighted values/)).toBeVisible()
  await field('Invoice price per unit ($)').fill('101.00')
  await expect(page.getByText('AP - routine review',{exact:true})).toHaveCount(2)
  await field('Units received').fill('0')
  await expect(page.getByText('Receiving - reconcile quantities',{exact:true})).toHaveCount(2)
  await field('Units posted previously').fill('1')
  await expect(page.getByText('AP - check prior posting',{exact:true})).toHaveCount(2)
  await button('Reset example').click()
  await expect(page.getByRole('status').getByText(/The buyer checks the price/)).toBeVisible()
  await checkAccess(page, 'Stricter invoice policy')
  await button('Save 1% process').click()
  await expect(page.getByText('Process saved', { exact: true })).toBeVisible()
  await expect(page.getByText(/1% price review/).first()).toBeVisible()
  await button('Done').click()
  // Simulate locally retained workflow links. The HTTP service test covers live-read refusals.
  const environment = '11111111-1111-4111-8111-111111111111'
  const id = '22222222-2222-4222-8222-222222222222'
  const other = '33333333-3333-4333-8333-333333333333'
  await page.route('**/api/process-catalog', async route => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    const json = await response.json()
    const process = json.find(p => p.id === 'procure-to-pay-invoice-review-strict')
    const verified = {name:'Invoice brief', url:'https://copilotstudio.microsoft.com/environments/'+environment+'/flows/'+id,
      blueprintVersion:1, linkedAt:new Date().toISOString(), lifecycle:'draft',verification:'service-verified',serviceRevision:'rev1',ownedFieldsHash:'a'.repeat(64)}
    process.workflows=[verified,{...verified,name:'Elsewhere',url:verified.url.replace(environment,other)},
      {...verified,name:'Link only',url:verified.url.replace(id,other),verification:'user-linked'}]
    await route.fulfill({response,json})
  })
  let checks = 0
  let drafts = 0
  const agentId = '44444444-4444-4444-8444-444444444444'
  let agentReview
  const reviewId='77777777-7777-4777-8777-777777777777'
  await page.route('**/api/studio/mcp/process-create',async route=>{
    const input=route.request().postDataJSON()
    expect(agentReview).toBeDefined()
    expect(input).toEqual({id:reviewId,confirmed:true,environment,displayName:'Invoice draft',agents:[agentReview],workflows:[{id,revision:'rev1'}]})
    drafts++
    await route.fulfill({json:{verified:true,agentId:other}})
  })
  await page.route('**/api/studio/mcp/process-preview', async route=>{
    const input = route.request().postDataJSON()
    expect(input.workflowIds).toEqual([id])
    expect(input.environment).toBe(environment)
    if (input.prepareDraft) {
      expect(input.agentId).toBeUndefined()
      if (input.agents) {
        expect(input.agents).toEqual([{agentId,sourceNodeId:expect.any(String)}])
        agentReview={...input.agents[0],fingerprint:'c'.repeat(64)}
      }
      return route.fulfill({json:{...(agentReview?{agents:[agentReview],sourceIds:[agentReview.sourceNodeId]}:{}),review:{id:reviewId,environment,sandbox:'Practice sandbox'},
        links:[{id,name:'Invoice brief',revision:'rev1'}],
        draft:{displayName:input.displayName,definition:{goal:'Review invoices',steps:[
          {id:'step-1',label:'Prepare brief',mode:'assisted',assets:[{id}]},
        ]}}}})
    }
    if (input.reconcile) {
      expect(input.reconcile).toBe('b'.repeat(64))
      expect(checks).toBe(2)
    } else checks++
    expect(input.inspectPerformance).toBe(checks > 1 ? true : undefined)
    expect(input.includeAssetStates).toBe(checks === 3 ? true : undefined)
    if (checks === 1) expect(input.agentId).toBeUndefined()
    else expect(input.agentId).toBe(other)
    const comparison = input.agentId ? {
      displayName:true,name:true,goal:checks===2,references:checks===2,structure:true,
      ...(checks===2 ? {} : {standalone:{unresolved:false, agents:[
        {number:1,positions:[{saved:1,local:2},{saved:3}]}, {number:2,positions:[]},
      ]}}),
      changedSteps:checks===2 ? [] : [1,2],extraSteps:checks===2 ? 0 : 1,checkedAt:new Date().toISOString(),
    } : undefined
    await route.fulfill({json:{comparison,
      ...(checks===2?{recovery:input.reconcile ? {state:'verified',sameScope:true,currentMatch:true} :
        {state:'pending',sameScope:true,challenge:'b'.repeat(64)},performance:{checkedAt:new Date().toISOString(),complete:false,coverage:92,withinTarget:null}}:{}),
      ...(checks===3?{availability:{agents:['draft','unknown'],workflows:['ok']}}:{}),links:[{id,name:'Invoice brief',revision:'rev1'}],
      draft:{displayName:input.displayName,definition:{steps:[
        {id:'step-1',label:'Prepare brief',mode:'assisted',assets:[{id}]},
        {id:'step-2',label:'Human decision',mode:'manual'},
      ]}}}})
  })
  await page.goto('http://127.0.0.1:48968/?view=portfolio')
  await expect(page.getByText('Vendor invoice exception resolution (1% price review)', { exact: true }).first()).toBeVisible()
  await button('Open blueprint').click()
  await expect(button('Edit diagram')).toBeVisible()
  await button('Compare price rules').click()
  await expect(page.getByText('2% standard · Selected')).toBeVisible()
  await page.getByText('Estimate buyer workload across invoices').click()
  await button('Try seven invoices').click()
  const batch=page.locator('.buyer-load')
  await expect(batch).toContainText('2 buyer reviews')
  await expect(batch).toContainText('4 buyer reviews')
  await expect(batch).toContainText('Cost unknown')
  await field('Minutes per buyer review').fill('15')
  await field('Buyer cost per hour ($)').fill('60')
  await expect(batch).toContainText('$30.00 extra labor')
  await button('Add current line').click()
  await expect(batch).toContainText('8 invoices')
  await expect(batch).toContainText('$45.00 extra labor')
  await page.getByText('Inspect the routes and remove examples').click()
  await button('Remove invoice 8').click()
  await expect(batch).toContainText('7 invoices')
  await expect(batch).toContainText('Both rules · Receiving - reconcile quantities')
  await checkAccess(page, 'Invoice alternative')
  await button('Clear invoices').click()
  await expect(batch).not.toContainText('extra labor')
  await button('Save and open 2% blueprint').click()
  await button('Compare price rules').click()
  await expect(page.getByText('1% stricter · Selected')).toBeVisible()
  await button('Open 1% blueprint').click()
  await page.reload()
  await expect(button('Compare price rules')).toBeVisible()
  console.log('Saved 2% alternative, returned to original 1% policy and reopened')
  await page.locator('.lane-card[data-kind=approval]').first().click()
  await button('View implementation').click()
  await page.getByText('Preview a Studio process').click()
  const grouping = page.locator('.process-grouping')
  await expect(grouping.getByLabel(/Link only/)).toBeDisabled()
  await grouping.getByLabel(/Invoice brief/).check()
  await expect(grouping.getByLabel(/Elsewhere/)).toBeDisabled()
  await button('Check workflow coverage').click()
  await expect(grouping.getByText(/Inline agent · Invoice brief/)).toBeVisible()
  await expect(grouping.getByText('No verified automation')).toBeVisible()
  const kit = button('Download process kit with Studio setup')
  await expect(kit).toHaveCount(0)
  await checkAccess(page,'Workflow coverage')
  const processId = grouping.getByLabel(/Saved process agent ID/)
  await button('Review draft creation').click()
  await expect(button('Create sandbox draft')).toBeDisabled()
  await grouping.getByLabel(/I approve creating/).check()
  await grouping.getByLabel('Studio name').fill('Invoice draft')
  await expect(button('Create sandbox draft')).toHaveCount(0)
  await grouping.getByText(/Reference standalone agents/).click()
  const agentInput=grouping.getByLabel(/Standalone agent ID/).first()
  await agentInput.fill('invalid')
  await expect(button('Check workflow coverage')).toBeDisabled()
  await agentInput.fill(agentId)
  checks=0
  await button('Check workflow coverage').click()
  await button('Review draft creation').click()
  await expect(grouping.getByText('Practice sandbox · '+environment)).toBeVisible()
  await expect(button('Create sandbox draft')).toBeDisabled()
  await expect(grouping.getByText(/Standalone reference .*cccccccccccc/)).toBeVisible()
  await checkAccess(page,'Sandbox process review')
  expect(drafts).toBe(0)
  await grouping.getByLabel(/I approve creating/).check()
  await button('Create sandbox draft').click()
  await expect(grouping.getByText(/Studio returned a matching process definition/)).toBeVisible()
  await expect(processId).toHaveValue(other)
  expect(drafts).toBe(1)
  await agentInput.clear()
  console.log('Simulated process approval, invalidation and returned ID passed')
  await processId.fill('invalid')
  await expect(button('Compare with Studio')).toBeDisabled()
  await expect(grouping.getByText('No verified automation')).toHaveCount(0)
  await processId.fill(other)
  await grouping.getByLabel(/Check performance if/).check()
  await button('Compare with Studio').click()
  await expect(grouping.getByText('Saved definition matches the preview')).toBeVisible()
  const snapshot = grouping.getByRole('region',{name:'Studio performance'})
  await expect(snapshot).toContainText('Evidence coverage · 92%')
  await expect(snapshot).toContainText('Within the time target · Unavailable')
  await expect(snapshot).toContainText('Partial or unconfirmed coverage')
  await expect(grouping.getByText('Check the earlier creation attempt')).toBeVisible()
  await grouping.getByRole('button',{name:'Recheck and record match'}).click()
  await expect(grouping.getByText('This comparison confirms the recorded process and revision.')).toBeVisible()
  await expect(grouping.getByRole('button',{name:'Recheck and record match'})).toHaveCount(0)
  await checkAccess(page,'Process kit handoff')
  const downloading = page.waitForEvent('download', {timeout:10000})
  await kit.click()
  const zip = await JSZip.loadAsync((await import('node:fs')).readFileSync(await (await downloading).path()))
  const setup = zip.file(/\/references\/studio-setup\.md$/)
  expect(setup).toHaveLength(1)
  expect(await setup[0].async('string')).toContain('Workflow references checked — 1')
  const yaml = await zip.file(/\/kit\.yaml$/)[0].async('string')
  expect(yaml).toContain('studioComparison:')
  for (const key of [id, environment, other]) expect(yaml).not.toContain(key)
  console.log('Downloaded matched process kit with Studio setup and no remote IDs in kit metadata')
  await grouping.getByLabel('Studio name').fill('Changed')
  await expect(kit).toHaveCount(0)
  await expect(snapshot).toHaveCount(0)
  await expect(grouping.getByRole('region',{name:'Process recovery'})).toHaveCount(0)
  await expect(grouping.getByText('Saved definition matches the preview')).toHaveCount(0)
  await grouping.getByLabel(/Check linked assets/).check()
  await button('Compare with Studio').click()
  await expect(grouping.getByText(/Performance check skipped/)).toBeVisible()
  await grouping.getByText('Linked assets · 1 of 3 confirmed available').click()
  await expect(grouping.getByText('Agent 1 · Draft')).toBeVisible()
  await expect(grouping.getByText('Agent 2 · Unknown')).toBeVisible()
  await expect(grouping.getByText('Business goal',{exact:true})).toBeVisible()
  await expect(grouping.getByText('Changed or missing steps at positions 1, 2')).toBeVisible()
  await expect(grouping.getByText('Different or missing in Studio')).toHaveCount(2)
  await expect(kit).toHaveCount(0)
  await grouping.getByText(/Standalone agent references in Studio/).click()
  await expect(grouping.getByText('Studio step 1 · Preview step 2')).toBeVisible()
  await expect(grouping.getByText('Studio step 3 · No reliable local match')).toBeVisible()
  await expect(grouping.getByText('Linked to the process without a step')).toBeVisible()
  await expect(grouping.locator('ol li').nth(1).getByText('Studio references standalone agent 1')).toBeVisible()
  await expect(grouping.locator('ol li').first().getByText(/standalone agent/)).toHaveCount(0)
  await checkAccess(page,'Studio comparison')
  console.log('Saved standalone references, moved steps and missing matches passed')
  await processId.clear()
  await expect(grouping.getByText(/confirmed available/)).toHaveCount(0)
  await expect(grouping.getByText(/Standalone agent references in Studio/)).toHaveCount(0)
  await expect(grouping.getByText('Studio differs from the preview')).toHaveCount(0)
  await expect(grouping.getByText('No verified automation')).toHaveCount(0)
  expect(checks).toBe(3)
  await button('Portfolio').click()
  await library()
  await button('Start with a procedure').click()
  await field('Choose procedure').setInputFiles({
    name:'Mixed.txt',mimeType:'text/plain',
    buffer:Buffer.from('1. Log the return.\n\nA manager must approve the return.\n\n2. File the decision.'),
  })
  await expect(page.getByText('Check approval wording (1)')).toBeVisible()
  await button('Correct steps and roles').click()
  await page.getByText('Check approval wording (1)').click()
  await checkAccess(page,'Mixed procedure with approval outside numbered steps')
  await button('Select source passage').click()
  await button('Add selected passage').click()
  await expect(field('Action').last()).toHaveValue('A manager must approve the return.')
  await button('Move up').last().click()
  await button('Review classification for step 2').click()
  await page.getByRole('combobox',{name:'Classification'}).nth(1).selectOption('Approval')
  await expect(page.getByText('Check approval wording (1)')).toHaveCount(0)
  await button('Use original extraction').click()
  await expect(page.getByText('Check approval wording (1)')).toBeVisible()
  await page.goto('http://127.0.0.1:48968/?view=portfolio')
  await library()
  await button('Start with a procedure').click()
  await field('Choose procedure').setInputFiles({
    name:'Limits.txt',mimeType:'text/plain',
    buffer:Buffer.from('Payment is not permitted. A controller must approve any exception.'),
  })
  await expect(page.getByText('Check approval wording (1)')).toBeVisible()
  await page.getByText('Check restrictions (1)').click()
  await button('Select source passage').click()
  await expect(button('Add selected passage')).toBeFocused()
  await button('Add selected passage').click()
  await expect(field('Responsible role').first()).toHaveValue('')
  await expect(button('Save process')).toBeDisabled()
  await page.goto('http://127.0.0.1:48968/?view=portfolio')
  await library()
  await button('Start with a procedure').click()
  const text = 'The clerk checks evidence. A manager must approve the return.'
  await field('Choose procedure').setInputFiles({
    name: 'Returns.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(text),
  })
  const original = page.getByRole('textbox', { name: 'Original procedure' })
  await expect(original).toBeVisible()
  await expect(button('Save process')).toBeDisabled()
  await page.getByText('Preview 2 suggested steps').click()
  await button('Use suggestions for review').click()
  await checkAccess(page, 'Procedure review')
  await expect(field('Responsible role').first()).toHaveValue('clerk')
  await expect(page.getByRole('combobox', { name: 'Classification' }).last()).toHaveValue('Approval')
  await expect(button('Save process')).toBeDisabled()
  await button('Remove').last().click()
  await page.getByText('Check approval wording (1)').click()
  await button('Select source passage').click()
  await expect(button('Add selected passage')).toBeFocused()
  await button('Add selected passage').press('Enter')
  await button('Review classification for step 2').click()
  const classification=page.getByRole('combobox',{name:'Classification'}).last()
  await expect(classification).toBeFocused()
  await classification.selectOption('Approval')
  await expect(page.getByText('Check approval wording (1)')).toHaveCount(0)
  await button('Remove').last().click()
  await button('Remove').first().click()
  for (const [index, role] of ['Clerk', 'Manager'].entries()) {
    if (index) await page.getByText('Choose a sentence or line').click()
    await button(index ? 'A manager must approve the return.' : 'The clerk checks evidence.').click()
    await button('Add selected passage').click()
    await field('Responsible role').nth(index).fill(role)
  }
  await page.getByRole('combobox', { name: 'Classification' }).nth(1).selectOption('Approval')
  await page.getByLabel(/I checked the order/).check()
  await button('Move up').last().click()
  await expect(button('Save process')).toBeDisabled()
  await button('Move down').first().click()
  await page.getByLabel(/I checked the order/).check()
  const response = page.waitForResponse((r) => r.url().endsWith('/api/guide/save'), { timeout: 6000 })
  await button('Save process').click()
  const r = await response
  expect(r.ok()).toBe(true)
  expect((await r.json()).pilot).toBe(false)
  expect(r.request().postDataJSON().source).toContain(
    '| 2 | Approval | A manager must approve the return. | Manager |',
  )
  await expect(page.getByText('Process saved', { exact: true })).toBeVisible()
  console.log('Narrative selection, roles, classification, reorder, confirmation and local save passed')

  await button('Done').click()
  await library()
  await button('Start with a procedure').click()
  const action = 'Verify the price and quantity against the original purchase order'
  const wrapped = '1. ' + action + '\ncontrols\n2. Confirm receipt.'
  await field('Choose procedure').setInputFiles({
    name: 'Joined lines.txt', mimeType: 'text/plain', buffer: Buffer.from(wrapped),
  })
  await expect(page.getByText('Check joined lines in step 1')).toBeVisible()
  await button('Correct steps and roles').click()
  await expect(original).toHaveValue(wrapped)
  const boundary = page.getByRole('combobox', {name: /Where does the action end/})
  const first = field('Action').first()
  await expect(first).toHaveValue(action + ' controls')
  await field('Responsible role').first().fill('Buyer')
  await field('Responsible role').last().fill('Clerk')
  await page.getByLabel(/I checked the order/).check()
  await boundary.selectOption('0')
  await expect(button('Save process')).toBeDisabled()
  await expect(first).toHaveValue(action)
  await boundary.selectOption('1')
  await expect(first).toHaveValue(action + ' controls')
  await boundary.selectOption('0')
  await checkAccess(page, 'Joined lines review')
  await page.getByLabel(/I checked the order/).check()
  const saving = page.waitForResponse(r => r.url().endsWith('/api/guide/save'))
  await button('Save process').click()
  const saved = await saving
  expect(saved.ok()).toBe(true)
  expect(saved.request().postDataJSON().source).toContain('| ' + action + ' | Buyer | 1. ' + action + ' controls |')
  await expect(page.getByText('Process saved', { exact: true })).toBeVisible()
  console.log('Line boundary correction, confirmation reset and complete evidence passed')

  await button('Done').click()
  await library()
  await button('Start with a procedure').click()
  const limit='Never release payment without a receipt.'
  const numbered=limit+'\n\n1. AP Clerk checks the invoice.\n2. Buyer reviews the receipt.\n3. Finance Manager approves the adjustment.'
  await field('Choose procedure').setInputFiles({
    name:'Invoice adjustment.txt',mimeType:'text/plain',buffer:Buffer.from(numbered),
  })
  await expect(page.getByText(/Some steps name a responsible role/)).toBeVisible()
  await button('Correct steps and roles').click()
  await field('Responsible role').first().fill('Regional clerk')
  await page.getByText('Review suggested roles (2)').click()
  await page.getByLabel(/I checked the order/).check()
  await button('Fill suggested roles').click()
  await expect(field('Responsible role').nth(1)).toBeFocused()
  await expect(button('Save process')).toBeDisabled()
  await expect(field('Responsible role').first()).toHaveValue('Regional clerk')
  await expect(field('Responsible role').nth(1)).toHaveValue('Buyer')
  await expect(field('Responsible role').last()).toHaveValue('Finance Manager')
  await expect(page.getByRole('region',{name:'Approval routes'})).toHaveCount(0)
  await page.getByLabel(/I checked the order/).check()
  await button('Mark as human approval').click()
  await expect(page.getByRole('combobox',{name:'Classification'}).last()).toBeFocused()
  await expect(button('Save process')).toBeDisabled()
  await expect(page.getByRole('region',{name:'Approval routes'})).toContainText('Step 3 · Finance Manager')
  await page.getByText('Check restrictions (1)').click()
  await button('Select source passage').click()
  await button('Add selected passage').press('Enter')
  await button('Review classification for step 4').click()
  const limitKind=page.getByRole('combobox',{name:'Classification'}).last()
  await expect(limitKind).toBeFocused()
  await limitKind.selectOption('Rule')
  await expect(page.getByText('Check restrictions (1)')).toHaveCount(0)
  await field('Responsible role').last().fill('AP lead')
  await checkAccess(page,'Suggested list roles and separate approval')
  await page.getByLabel(/I checked the order/).check()
  const submitted=page.waitForResponse(r=>r.url().endsWith('/api/guide/save'))
  await button('Save process').click()
  const accepted=await submitted
  expect(accepted.ok()).toBe(true)
  expect(accepted.request().postDataJSON().source).toContain('| Rule | '+limit+' | AP lead | '+limit+' |')
  expect(accepted.request().postDataJSON().approvals).toEqual([{step:3,role:'Finance Manager',action:'Finance Manager approves the adjustment.'}])
  await expect(page.getByText('Process saved',{exact:true})).toBeVisible()
  console.log('Structured role suggestions and explicit approval passed')

  // Stub Studio at the browser boundary. No account, remote tool or tenant here.
  await button('Done').click()
  await page.unrouteAll({behavior:'wait'})
  await page.route('**/api/guide',async route=>{
    const response=await route.fetch()
    await route.fulfill({response,json:{...await response.json(),enabled:true,bridge:'ready'}})
  })
  let profile = 'first'
  let disconnects = 0
  let mismatched = true
  let wrongSandbox = true
  await page.route('**/api/studio/connection**',route=>{
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/disconnect')) {
      disconnects++
      profile = 'second'
      return route.fulfill({json:{signedIn:false}})
    }
    if (url.pathname.endsWith('/environments')) {
      expect(url.searchParams.get('checked')).toBe('true')
      const key = mismatched ? 'changed' : profile
      mismatched = false
      return route.fulfill({json:{complete:true,signInKey:key,environments:[
        {id:environment,name:'Demo',type:'Sandbox',location:'West'}, {id:other,name:'Demo',type:'Sandbox',location:'East'},
        {id:'prod',name:'Live',type:'Production'}, {id:'denied',name:'Restricted',type:'Sandbox',canAuthor:false},
        {id:'default',name:'Shared',type:'Sandbox',isDefault:true},
      ]}})
    }
    if (url.pathname.endsWith('/environment')) {
      expect(route.request().postDataJSON()).toEqual({environment,signInKey:'second'})
      const id=wrongSandbox ? other : environment
      wrongSandbox=false
      return route.fulfill({json:{signedIn:true,account:profile+'@example.org',signInKey:profile,contractVerified:true,
        environment:{id,name:'Demo',type:'Sandbox'}}})
    }
    return route.fulfill({json:{
      signedIn:true,account:profile+'@example.org',signInKey:profile,contractVerified:true,
    }})
  })
  const steps=[]
  await page.route('**/api/guide/validate',route=>{
    steps.push('validate')
    expect(route.request().postDataJSON()).toMatchObject({company:'DEMO',invoice:'INV-1',order:'PO-2',environment})
    return route.fulfill({json:{id:'preview',name:'Demo check',dataset:'demo.operations.dynamics.com',marker:'PBC TEST INV-1'}})
  })
  await page.route('**/api/guide/create',route=>{
    steps.push('create')
    expect(route.request().postDataJSON()).toEqual({id:'preview'})
    return route.fulfill({json:{id:'draft',url:'https://example.org/draft'}})
  })
  await page.route('**/api/guide/test',route=>{
    steps.push('test')
    expect(route.request().postDataJSON()).toEqual({id:'draft'})
    return route.fulfill({json:{duplicate:true,disabled:true,outcome:'Existing internal note confirmed. Finance was read only.'}})
  })
  await button('Start with a procedure').click()
  await page.getByRole('button',{name:/Try vendor invoice exceptions/}).click()
  await button('Save and continue').click()
  await page.getByText('Edge opened the wrong profile?').click()
  await expect(page.getByText('Move tab to')).toBeVisible()
  await button('Connect to Studio').click()
  await expect(page.getByText(/The account changed/)).toBeVisible()
  await expect(field('Sandbox')).toHaveCount(0)
  await button('Connect to Studio').click()
  await expect(field('Sandbox').locator('option')).toHaveCount(3)
  await expect(field('Sandbox').locator('option').nth(1)).toHaveText('Demo · '+environment+' · West')
  await expect(field('Sandbox').locator('option').nth(2)).toHaveText('Demo · '+other+' · East')
  await expect(page.getByText(/sandboxes reporting no maker access/)).toBeVisible()
  await field('Sandbox').selectOption(environment)
  await field('Legal entity').fill('old')
  await field('Invoice number').fill('old-invoice')
  await field('Purchase order').fill('old-order')
  await field('Sandbox').selectOption(other)
  for (const label of ['Legal entity','Invoice number','Purchase order']) await expect(field(label)).toHaveValue('')
  await field('Invoice number').fill('private-invoice')
  await button('Switch account').click()
  await button('Connect to Studio').click()
  await expect(page.getByText('second@example.org')).toBeVisible()
  expect(disconnects).toBe(1)
  expect(steps).toEqual([])
  await expect(field('Sandbox')).toHaveValue('')
  await field('Sandbox').selectOption(environment)
  for (const label of ['Legal entity','Invoice number','Purchase order']) await expect(field(label)).toHaveValue('')
  await checkAccess(page, 'Sandbox account recovery')
  console.log('Profile mismatch refused and stale invoice details cleared on sandbox and account switches')
  await field('Legal entity').fill('demo')
  await field('Invoice number').fill('INV-1')
  await field('Purchase order').fill('PO-2')
  await button('Validate workflow').click()
  await expect(page.getByText(/Studio did not confirm the selected sandbox/)).toBeVisible()
  expect(steps).toEqual([])
  await button('Connect to Studio').click()
  await field('Sandbox').selectOption(environment)
  for(const label of ['Legal entity','Invoice number','Purchase order']) await expect(field(label)).toHaveValue('')
  await field('Legal entity').fill('demo')
  await field('Invoice number').fill('INV-1')
  await field('Purchase order').fill('PO-2')
  await button('Validate workflow').click()
  await expect(page.getByText('PBC TEST INV-1')).toBeVisible()
  await expect(page.getByText('Sandbox ID · '+environment+' · West')).toBeVisible()
  await page.getByText('What will the workflow read?').click()
  await expect(page.getByText(/no agent, approval or write action/)).toBeVisible()
  await checkAccess(page,'Read-only guided review')
  expect(steps).toEqual(['validate'])
  await button('Create unpublished draft').click()
  await expect(page.getByText('Manual draft verified')).toBeVisible()
  expect(steps).toEqual(['validate','create'])
  await button('Activate, check once and disable').click()
  await expect(page.getByText('Existing note confirmed')).toBeVisible()
  await expect(page.getByText('Workflow disabled · Draft')).toBeVisible()
  expect(steps).toEqual(['validate','create','test'])
  console.log('Simulated Finance check and explicit confirmation boundaries passed')

  await page.unrouteAll({behavior:'wait'})
  const apiRoot='http://127.0.0.1:48968/api/'
  const readLocal=async path=>(await page.request.get(apiRoot+path,{failOnStatusCode:true})).json()
  const saveLocal=async (path,data)=>(await page.request.post(apiRoot+path,{data,failOnStatusCode:true})).json()
  const shared=(await readLocal('process-catalog')).find(item=>item.id==='procure-to-pay-invoice-review-strict')
  const unit=await saveLocal('companies',{name:'West operations',entity:'WEST',version:1})
  const adopted=await saveLocal('companies/adopt',{companyId:unit.id,companyVersion:1,processId:shared.id,
    processVersion:shared.version,blueprintVersion:1,owner:'AP',reviewer:'Controller',metric:'Minutes',
    direction:'reduce',goal:'Review promptly',today:'Manual',changes:'Price check'})
  const peer=await saveLocal('companies',{name:'East operations',entity:'EAST',version:1})
  await saveLocal('companies/adopt',{companyId:peer.id,companyVersion:1,processId:shared.id,
    processVersion:shared.version,blueprintVersion:1,owner:'AP',reviewer:'Controller',metric:'Minutes',
    direction:'reduce',goal:'Review promptly',today:'Manual',changes:'Keep current limits'})
  const peerBefore=await readLocal('company-design/'+peer.id)
  const companyPlan=await readLocal('company-design/'+unit.id)
  const local=companyPlan.current.processes.find(p=>p.id===adopted.id)
  const rule=local.steps.find(step=>step.id==='step-4')
  const design={pack:'Acquisition',environment:'Dynamics 365',owner:'AP',calendar:'Fiscal',ledger:'Shared',
    country:'US',currency:'USD',policy:'Separate duties',foundation:'Map suppliers',application:'Payables',technology:'Isolate data',
    core:{entity:'WEST',environmentId:environment,mode:'Existing company',structures:'',dimensions:'',matching:'',tolerance:'2%'},
    requirements:[{process:local.id,blueprint:local.blueprint,revision:local.revision,step:rule.id,label:rule.label,
      setting:'tolerance',reason:'Match the company price rule'}]}
  await saveLocal('company-design',{company:unit.id,previous:0,reviewed:false,fingerprint:companyPlan.fingerprint,draft:design})
  await page.goto('http://127.0.0.1:48968/?view=portfolio')
  await field('Company').selectOption({label:'West operations · WEST'})
  await button('Company model').click()
  await button('Group coverage').click()
  const group=page.locator('.change-plans')
  await group.getByRole('combobox',{name:'Shared process',exact:true}).selectOption(shared.id)
  await group.getByText('Check approvals across companies').click()
  await button('Check all adopters').click()
  const report=group.locator('.adoption-checks')
  const resultFilter=report.getByRole('combobox',{name:'Filter check results'})
  await resultFilter.selectOption({label:'Different limits (1)'})
  await expect(report.getByText(/East operations/)).toHaveCount(0)
  const west=report.locator('summary').filter({hasText:/West operations.*Different limits/})
  await west.click()
  const comparison=report.getByRole('region',{name:/Invoice policy for West operations/})
  await expect(comparison).toContainText('Company design 2% and adopted workflow 1% differ.')
  await expect(comparison).toContainText('5 of 13 cases change route')
  await comparison.getByText('Inspect invoice cases').click()
  await comparison.getByText('$101.50 invoice · Route changed').click()
  const changedCase=comparison.locator('.policy-case').filter({hasText:'$101.50 invoice · Route changed'})
  await expect(changedCase.getByText(/1% · Buyer - verify price/)).toContainText('2% · AP - routine review')
  await checkAccess(page,'Different invoice limits and sample routes')
  await resultFilter.selectOption({label:'No policy link (1)'})
  await expect(west).toHaveCount(0)
  await report.locator('summary').filter({hasText:/East operations/}).click()
  const east=report.getByRole('region',{name:/Invoice policy for East operations/})
  await expect(east).toContainText('No linked company tolerance')
  await expect(east.locator('.policy-preview')).toHaveCount(0)
  await checkAccess(page,'Company invoice comparisons')
  await button('Run checks again').click()
  await expect(resultFilter).toHaveValue('All designs')
  await expect(west).toBeVisible()
  await group.getByRole('button',{name:'Close dialog'}).click()
  // Presentation fixture only. Real revision matching is covered by goal-evidence.test.
  const reports=apiRoot+'group-coverage?*'
  await page.route(reports,async route=>{
    const response=await route.fetch()
    const data=await response.json()
    data.rows.find(row=>row.id===adopted.id).cases=[{current:true,count:2,version:1,revision:1,
      service:'sample',environmentId:'Demo',workflowId:'Review',visits:[],
      outcomes:[{strategy:'Reduce unpaid invoices',objective:'Improve accuracy',owner:'AP lead',
        capabilities:['Match receipts'],goalRevision:3,metric:'Quality',target:99,period:'January',
        start:'2026-01-01',end:'2026-01-31',unit:'Correct cases (%)',reading:95,
        context:'Context only',decision:'Collect more evidence',recorded:'2026-02-04'}]}]
    await route.fulfill({response,json:data})
  })
  await button('Group coverage').click()
  await field('Coverage date (UTC)').fill('2026-01-15')
  await group.getByText(/Operator report · 2 cases/).click()
  await expect(group).toContainText('Improve accuracy · AP lead')
  await expect(group).toContainText('Full sample · 2026-01-01 to 2026-01-31 · Correct cases (%) · 95')
  await expect(group).toContainText('Context only · Collect more evidence · Reviewed 2026-02-04')
  await checkAccess(page,'Whole sample outcome in daily coverage')
  await button('To-be').click()
  await expect(group).not.toContainText('Improve accuracy · AP lead')
  await group.getByRole('button',{name:'Close dialog'}).click()
  await page.unroute(reports)
  await button('Implementation').click()
  const details=page.getByRole('dialog')
  await expect(details.locator('.ip-next')).toContainText('Company design 2% and adopted workflow 1% differ.')
  await button('Review invoice rule').click()
  await details.locator('summary').filter({hasText:local.name}).first().click()
  await expect(details.getByText(/Resolve the linked requirement/)).toBeVisible()
  await expect(details.locator('.policy-preview')).toContainText('5 of 13 cases change route')
  await details.locator('.policy-preview').evaluate(d=>d.scrollIntoView({block:'center'}))
  if(process.argv.includes('--screens')) await page.screenshot({path:'build/policy54.png'})
  await checkAccess(page,'Adopted invoice policy comparison')
  const trial=details.locator('.invoice-trial')
  const startTrial=()=>trial.getByText('Rehearse a $1.50 price difference').click()
  await startTrial()
  await expect(trial.locator('legend')).toBeVisible()
  const routeField=trial.getByRole('combobox',{name:'Expected reviewer'})
  await routeField.selectOption('AP - routine review')
  await expect(trial).toContainText('Different route · Buyer - verify price')
  await field('Feedback owner role').fill('Controller')
  await trial.getByText('Review questions · 0 selected').click()
  const question='Who can review independently of the preparer?'
  await trial.getByRole('checkbox',{name:question}).check()
  await field('Trial feedback').fill('Retain routine review for this difference.')
  await trial.getByRole('combobox',{name:'Next action'}).selectOption('Request a revision')
  await button('Save trial feedback').click()
  await trial.getByText('Trial 1 · 1% · Request a revision').click()
  const checklist=page.waitForEvent('download')
  await button('Export review checklist').click()
  const questionsFile=await (await checklist).path()
  await trial.getByText('Share a feedback request').click()
  const requestDownload=page.waitForEvent('download')
  await button('Export feedback request').click()
  const sharedFile=await (await requestDownload).path()
  await field('Import expectation').setInputFiles(sharedFile)
  const requestPreview=trial.getByRole('region',{name:'Review imported suggestion'})
  await expect(requestPreview).toContainText('Shared request · Request a revision')
  await expect(requestPreview).not.toContainText('Retain routine review')
  await expect(routeField).toHaveValue('')
  await button('Dismiss suggestion').click()
  await expect(requestPreview).toHaveCount(0)
  await field('Import expectation').setInputFiles(sharedFile)
  await button('Attach request for local review').click()
  await expect(routeField).toBeDisabled()
  await expect(trial.getByRole('combobox',{name:'Next action'})).toHaveValue('')
  await expect(button('Save trial feedback')).toBeDisabled()
  await checkAccess(page,'Review imported invoice feedback')
  await button('Detach request').click()
  await expect(routeField).toBeEnabled()
  await trial.getByText('Review questions · 1 selected').click()
  await trial.getByRole('checkbox',{name:question}).uncheck()
  await routeField.selectOption('')
  const exported=page.waitForEvent('download')
  await button('Export expectation only').click()
  const suggestion=await (await exported).path()
  await field('Import expectation').setInputFiles(suggestion)
  await expect(button('Use suggested route')).toBeVisible()
  await expect(routeField).toHaveValue('')
  await button('Use suggested route').click()
  await expect(routeField).toHaveValue('AP - routine review')
  await field('Trial feedback').fill('Unsaved local review')
  await field('Import expectation').setInputFiles(questionsFile)
  await expect(button('Use route and questions')).toBeDisabled()
  const localFeedback=trial.getByRole('textbox',{name:'Trial feedback'})
  await expect(localFeedback).toHaveValue('Unsaved local review')
  await localFeedback.fill('')
  await routeField.selectOption('')
  const importedReview=trial.getByRole('region',{name:'Review imported suggestion'})
  await expect(importedReview).toContainText(question)
  await expect(importedReview).not.toContainText('Retain routine review')
  await expect(routeField).toHaveValue('')
  await button('Use route and questions').click()
  await expect(routeField).toHaveValue('AP - routine review')
  await expect(trial.getByRole('combobox',{name:'Next action'})).toHaveValue('')
  await expect(trial).toContainText('Review questions · 1 selected')
  await expect(trial).not.toContainText('Trial 2 ·')
  await checkAccess(page,'Rehearse invoice and review suggestion')
  await details.getByRole('button',{name:'Progress',exact:true}).click()
  await details.getByText('Local rehearsals',{exact:true}).click()
  await details.locator('summary').filter({hasText:/^Open follow-ups · 1$/}).click()
  await expect(details.getByText(/Trial 1 · Blueprint v1 · Request a revision/)).toBeVisible()
  await checkAccess(page,'Open price follow-up')
  await details.getByRole('button',{name:'Business Core',exact:true}).click()
  await details.locator('summary').filter({hasText:local.name}).first().click()
  await details.getByText('Review switch to 2%').click()
  await expect(button('Save 2% company revision')).toBeVisible()
  await button('Core setup').click()
  await field('Invoice tolerance policy').fill('1%')
  await details.getByRole('button',{name:'Business Core',exact:true}).click()
  await details.locator('summary').filter({hasText:local.name}).first().click()
  await expect(details.getByText(/company and workflow percentages match/)).toBeVisible()
  await expect(details.locator('.policy-preview')).toHaveCount(0)
  await button('Core setup').click()
  await field('Invoice tolerance policy').fill('2%')
  await details.getByRole('button',{name:'Business Core',exact:true}).click()
  await details.locator('summary').filter({hasText:local.name}).first().click()
  await expect(details.getByText('Review switch to 2%')).toHaveCount(0)
  page.once('dialog',d=>d.accept())
  await button('Close dialog').click()
  await button('Business Core').click()
  await details.locator('summary').filter({hasText:local.name}).first().click()
  await details.getByText('Review switch to 2%').click()
  await button('Save 2% company revision').click()
  await expect(details.getByText(/Saved the 2% rule locally/)).toBeVisible()
  await expect(details.getByText(/company and workflow percentages match/)).toBeVisible()
  await details.getByText('Local checks at save · 5 of 13 routes changed').click()
  await expect(details).toContainText('East operations · Blueprint v1 · 1% unchanged')
  expect((await readLocal('company-design/'+peer.id)).current).toEqual(peerBefore.current)
  await checkAccess(page,'Updated company invoice rule')
  await page.reload()
  await field('Company').selectOption({label:'West operations · WEST'})
  await button('Company model').click()
  await button('Business Core').click()
  await details.locator('summary').filter({hasText:'Vendor invoice exception resolution'}).first().click()
  await expect(details.getByText(/Invoice routing · 2%/)).toBeVisible()
  await expect(details.getByText(/Company blueprint v2/)).toBeVisible()
  await button('Show saved rule checks').click()
  const ruleHistory=details.getByRole('region',{name:'Saved rule checks'})
  await ruleHistory.getByText('Blueprint v1 → v2 · 1% → 2% · 5 routes changed').click()
  await ruleHistory.getByText('$101.50 invoice · Changed · AP - routine review').click()
  const selectedCase=ruleHistory.locator('details[open] > details[open]')
  await expect(selectedCase.getByText(/Expected Buyer - verify price/)).toBeVisible()
  await expect(selectedCase.getByText(/Observed AP - routine review/)).toBeVisible()
  await expect(ruleHistory).not.toContainText('East operations')
  await checkAccess(page,'Saved local checks')
  await button('Hide saved rule checks').click()
  await startTrial()
  await trial.getByText('Trial 1 · 1% · Request a revision').click()
  await expect(trial).toContainText('Retain routine review for this difference.')
  await expect(trial.getByText(/First local review of this process since saving design/).first()).toBeVisible()
  await button('Retest this case').click()
  await expect(routeField).toBeDisabled()
  await expect(trial).toContainText('Review questions · 1 selected')
  await expect(trial).toContainText('Matches expectation · AP - routine review')
  await field('Feedback owner role').fill('Controller')
  await field('Trial feedback').fill('The expected route is restored.')
  await trial.getByRole('combobox',{name:'Next action'}).selectOption('Accept local result')
  await button('Save trial feedback').click()
  await trial.getByText('Trial 2 · 2% · Accept local result').click()
  await expect(trial.locator('details[open]').filter({hasText:'Trial 2 ·'}).first()).toContainText(question)
  await expect(trial).toContainText('Retest of trial 1 · 1% → 2% · Buyer - verify price → AP - routine review')
  await expect(trial).toContainText('Open follow-ups · 0')
  await checkAccess(page,'Replayed invoice history')
  await details.getByRole('button',{name:'Progress',exact:true}).click()
  await details.getByText('Local rehearsals',{exact:true}).click()
  await expect(details.getByText(/Expected AP - routine review. Observed AP - routine review/)).toBeVisible()
  await expect(details.getByText(/Open follow-ups/)).toHaveCount(0)
  await details.getByRole('button',{name:'Business Core',exact:true}).click()
  await details.locator('summary').filter({hasText:'Vendor invoice exception resolution'}).first().click()
  await button('Open process').click()
  await button('Review workflows').click()
  await button('Overview').click()
  const processTrial=page.locator('.invoice-trial')
  await processTrial.getByText('Rehearse a $1.50 price difference').click()
  await expect(processTrial).toContainText('Trial 2 · 2% · Accept local result')
  await expect(processTrial).toContainText('Trial 1 · 1% · Request a revision')
  await processTrial.getByLabel('Import expectation').setInputFiles(sharedFile)
  const importedFeedback=processTrial.getByRole('region',{name:'Review imported suggestion'})
  await expect(importedFeedback).toContainText('Their simulation routed to Buyer - verify price. Your current simulation routes to AP - routine review.')
  await importedFeedback.getByRole('button',{name:'Attach request for local review'}).click()
  await expect(processTrial.getByLabel('Feedback owner role')).toHaveValue('')
  await processTrial.getByLabel('Feedback owner role').fill('Regional controller')
  await processTrial.getByLabel('Trial feedback').fill('Check the independent reviewer with this team.')
  await processTrial.getByLabel('Next action').selectOption('Investigate')
  await processTrial.getByRole('button',{name:'Save trial feedback'}).click()
  await processTrial.getByText('Trial 3 · 2% · Investigate').click()
  await processTrial.getByText('Imported feedback · Request a revision').click()
  await expect(processTrial.getByText(/Shared simulation · Buyer - verify price/)).toBeVisible()
  await expect(processTrial.getByText(/Regional controller · Check the independent reviewer/)).toBeVisible()
  await expect(processTrial).toContainText('Open follow-ups · 1')
  await checkAccess(page,'Trial history in the company process')
  console.log('Company setup compared and adopted Studio price rule revised locally')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
