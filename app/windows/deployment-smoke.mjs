// Run after npm run build. Uses a disposable workspace.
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
const root = installed
  ? join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current')
  : ''
const runtime = installed ? join(root, 'runtime', 'node.exe') : process.execPath
const launch = (workspace) =>
  spawn(runtime, ['dist-server/index.js'], {
    cwd: installed ? join(root, 'app') : process.cwd(),
    env: {
      SYSTEMROOT: process.env.SYSTEMROOT,
      USERPROFILE: process.env.USERPROFILE,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      PORT: '48965',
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
  await page.goto('http://127.0.0.1:48965/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()
  const add = async () => {
    await field('Local owner role').fill('Finance')
    await page.getByRole('checkbox').check()
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === 'http://127.0.0.1:48965/api/packs/import' &&
        r.request().method() === 'POST', { timeout: 20000 }),
      button('Add to my library').click(),
    ])
    expect(response.ok(), 'Import returned HTTP ' + response.status()).toBe(true)
    const imported = await response.json()
    expect(imported.pack.processes).toHaveLength(1)
    expect(imported.pack.processes[0].process.ownerRole).toBe('Finance')
    await expect(page.locator('.drawing-room .lane-board')).toBeVisible()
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

  const source = (await (await page.request.get('http://127.0.0.1:48965/api/process-catalog')).json()).find(p=>p.ownerRole==='Finance')
  expect(source).toBeDefined()
  const diagram=await (await page.request.get('http://127.0.0.1:48965/api/blueprints/'+source.blueprintId)).json()
  const agents=diagram.nodes.filter(n=>n.kind==='agent')
  const decisions=diagram.nodes.filter(n=>n.kind==='decision')
  const omitted=diagram.nodes.filter(n=>['approval','action','rule','read'].includes(n.kind))
  const coverage=diagram.nodes.map(n=>({id:n.id,status:({trigger:'Manual start',end:'Goal',agent:'Agent review',decision:'Review check'})[n.kind] ?? 'Missing',
    behavior:'Simulated review coverage for '+n.kind}))
  let incompleteCoverage=false
  const records = [source,{...source,id:'local-two',name:'Regional invoice review'}]
  const envs = ['West','East'].map((name,i)=>({id:'11111111-1111-4111-8111-11111111111'+i, name, type:'Sandbox',canAuthor:true}))
  const maker={...envs[0],name:'Maker',type:'Developer',id:'41111111-1111-4111-8111-111111111111'}
  const twin={...envs[1],id:'31111111-1111-4111-8111-111111111111'}
  let listMissing=false
  let env=envs[0]
  const signInKey='a'.repeat(32)
  const now=new Date().toISOString()
  const status=()=>({transport:'mcp',bridgeVersion:'test',ring:'test',signedIn:true,signingIn:false,account:'owner@example.org',signInKey,
    environment:env,environmentAllowed:true,onlineToolCount:12,ready:true,contractVerified:true,checkedAt:now})
  const writes=[], validations=[], reads=[], support=[], inventoryChecks=[]
  let partialRead=false
  let incompleteHistory = true
  await page.route('**/api/processes/local-two/history*',route=>route.fulfill({json:{
    jobs:[],artifacts:[],entries:[],
    ...(!incompleteHistory && {processId:'local-two',page:{limit:50,offset:0,total:0,hasMore:false}}),
  }}))
  await page.route('**/api/process-catalog',route=>route.fulfill({json:records}))
  const company={id:'55555555-5555-4555-8555-555555555555',name:'North Ltd',version:1,entity:'NTH'}
  let designReads=0
  let financeReads=0
  await page.route('**/api/finance/last-check',route=>{
    const selection=route.request().postDataJSON()
    financeReads++
    if (financeReads===2) selection.version++
    return route.fulfill({json:{receipt:financeReads===3?null:{
      selection,host:'demo.operations.dynamics.com',runId:'run-one',checkedAt:now,revision:'test-3',disabled:true,
      workflow:'https://copilotstudio.microsoft.com/environments/'+envs[0].id+'/flows/22222222-2222-4222-8222-222222222222',
      comparison:{country:true,currency:false,calendar:true,ledger:true},
    }}})
  })
  await page.route('**/api/company-design/'+company.id,route=>{
    designReads++
    const process={id:'local-two',version:records[1].version,blueprint:source.blueprintId,revision:1,
      steps:[{id:'match',label:'Match'}],foundation:[{stepId:'match',requires:['matching'],purpose:'Verify quantity'}]}
    return route.fulfill({json:{current:{company,processes:[process]},duplicate:false,fingerprint:'f'.repeat(64),
      history:[{company:company.id,version:2,fingerprint:'f'.repeat(64),date:now,draft:{
        country:'US',currency:'USD',calendar:'Fiscal',ledger:'Shared',environment:company.entity?'Dynamics 365':'Independent',
        core:{mode:'Existing company',entity:'NTH',environmentId:envs[0].id,structures:'',dimensions:'',matching:'',tolerance:''}}}]}})
  })
  await page.route(/\/api\/companies(?:\?include=groups)?$/,route=>route.fulfill({json:{companies:[company],
    adoptions:[{companyId:company.id,processId:'local-two',blueprintId:source.blueprintId}]}}))
  await page.route('**/api/studio/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname
    const reply=json=>route.fulfill({json})
    if(path.endsWith('/collection-support')){
      support.push(req.postDataJSON())
      return reply({environment:env.name,checkedAt:now,workflow:support.length===1?'absent':'matched',agent:'unverified',process:'absent',
        evidence:{app:'candidate',runtime:'management',skill:'unseen',businessSkill:'unseen'}})
    }
    if(path.endsWith('/connection'))return reply(status())
    if(path.endsWith('/environments'))return reply({environments:listMissing?[]:[maker,...envs,twin]})
    if(path.endsWith('/environment')){
      env=envs.find(e=>e.id===req.postDataJSON().environment)
      return reply(status())
    }
    if(path.endsWith('/inventory')){
      expect(req.headers()['x-composer-sign-in']).toBe(signInKey)
      inventoryChecks.push([req.method(),new URL(req.url()).searchParams.get('environmentId')])
      if(inventoryChecks.length===1)return route.fulfill({status:403,json:{error:'Read denied'}})
      return reply({environmentId:env.id,environmentName:env.name,workflows:[],unregisteredCount:0,
        skippedEntries:1,truncated:true,checkedAt:now})
    }
    if(path.endsWith('/capacity') || path.endsWith('/models')) {
      expect(req.headers()['x-composer-sign-in']).toBe(signInKey)
      expect(new URL(req.url()).searchParams.get('environmentId')).toBe(env.id)
    }
    if(path.endsWith('/capacity'))return reply({status:'known',available:50,entitled:50,used:0,payAsYouGo:false,environmentId:env.id,unit:'credits',checkedAt:now})
    if(path.endsWith('/unresolved'))return reply({attempts:[]})
    if(path.endsWith('/models'))return reply({status:'unavailable'})
    if(path.endsWith('/validate')){
      const input=req.postDataJSON()
      validations.push(input)
      return reply({valid:true,environmentId:env.id,environmentName:env.name,displayName:'Invoice review',ownedFieldsHash:'f'.repeat(64),findings:[],
        plan:{name:'Invoice review',processId:input.processId,processVersion:input.processVersion,blueprintId:source.blueprintId,
          blueprintVersion:input.blueprintVersion,agentCount:agents.length,unconfiguredNodeCount:omitted.length,
          coverage:incompleteCoverage?coverage.slice(1):coverage,
          handoffs:agents.map((n,i)=>({step:n.id,previous:agents[i-1]?.id ?? null,model:'demo',label:'Demo model',
            fields:['reviewBrief','missingFacts','requiresHumanReview','executionState']})),
          decisionCount:decisions.length,includedDecisions:decisions.map(n=>{
            const exits=diagram.edges.filter(e=>e.from===n.id)
            return {sourceNodeId:n.id,label:n.label,trueBranchLabel:exits[0].label,falseBranchLabel:exits[1].label}
          }),
          omittedControls:omitted.map(n=>({nodeId:n.id,label:n.label,kind:n.kind}))}})
    }
    if(path.endsWith('/drift')){
      const input=req.postDataJSON()
      reads.push(input)
      if (input.processId === 'local-two')
        return reply({workflowId:input.workflowId,environmentId:env.id,revision:'rev-2',status:'aligned',
          lifecycle:'draft',checkedAt:now,driftReasons:[]})
      if(partialRead)return reply({workflowId:input.workflowId,environmentId:env.id,status:'aligned',
        lifecycle:'published',checkedAt:now,driftReasons:[]})
      return reply({workflowId:input.workflowId,environmentId:env.id,revision:'rev-2',status:'drifted',
        lifecycle:'published',checkedAt:now,driftReasons:['Name changed']})
    }
    if(path.endsWith('/create')){
      const input=req.postDataJSON()
      writes.push(input)
      if (input.processId==='local-two') return route.abort()
      const workflowId='22222222-2222-4222-8222-222222222222'
      const url='https://copilotstudio.microsoft.com/environments/'+env.id+'/flows/'+workflowId
      const link={name:'Invoice review',url,verification:'service-verified',lifecycle:'draft',ownedFieldsHash:'f'.repeat(64)}
      const updated={...source,version:source.version+1,workflows:[{...link,blueprintVersion:input.blueprintVersion,linkedAt:now,serviceRevision:'rev-1'}]}
      records[0]=updated
      return reply({process:updated,draft:{...link,workflowId,environmentId:env.id,environmentName:env.name,revision:'rev-1',verifiedAt:now}})
    }
    if(req.method()!=='GET')writes.push(path)
    return route.abort()
  })
  await page.goto('http://127.0.0.1:48965/?view=portfolio&section=Processes')
  await button('List').click()
  await page.locator('.pf-row').filter({hasText:'Regional invoice review'}).click()
  await page.locator('.pf-tabs').getByRole('button',{name:'Workflows',exact:true}).click()
  await button('Plan deployment').click()
  const contextPlan=page.getByRole('region',{name:'Blueprint selection'})
  await expect(contextPlan.getByRole('checkbox')).toHaveCount(1)
  await expect(contextPlan.getByRole('checkbox',{name:/Regional invoice review.*North Ltd/})).toBeChecked()
  await expect(contextPlan).toContainText('1 selected')
  await contextPlan.getByRole('checkbox').uncheck()
  await expect(contextPlan.getByRole('checkbox')).not.toBeChecked()
  await page.keyboard.press('Escape')
  await expect(button('Plan deployment')).toBeFocused()
  await expect(page.getByRole('heading',{name:'Regional invoice review'})).toBeVisible()
  expect([...validations,...writes,...reads,...support,...inventoryChecks]).toHaveLength(0)
  console.log('Process planner selected only the current company design and returned without Studio actions')
  await page.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
  await button('Plan deployment').click()
  const plan=page.getByRole('region',{name:'Blueprint selection'})
  await expect(plan).toBeVisible()
  await expect(plan.locator('.deploy-options input:checked')).toHaveCount(0)
  await plan.getByRole('checkbox').first().check()
  await plan.getByRole('checkbox').last().check()
  await expect(plan).toContainText('2 selected')
  const searchBox=plan.getByRole('searchbox',{name:'Find a blueprint or company'})
  await searchBox.fill('INVOICE   nth')
  await expect(plan.locator('.deploy-options label')).toHaveCount(1)
  await expect(plan.locator('.deploy-options')).toContainText('North Ltd')
  await expect(plan).toContainText('1 selected outside these results')
  await searchBox.fill('missing company')
  await expect(plan).toContainText('2 selected outside these results')
  await expect(plan).toContainText('No matching processes')
  await page.setViewportSize({width:320,height:800})
  await checkAccess(page,'Hidden deployment choices')
  await plan.getByRole('button',{name:'Clear search'}).click()
  await expect(searchBox).toBeFocused()
  await expect(plan.locator('.deploy-options input:checked')).toHaveCount(2)
  await page.setViewportSize({width:1280,height:840})
  const attempts=plan.getByRole('region',{name:'Saved draft attempts'})
  let releaseRead
  const held=new Promise(resolve=>{releaseRead=resolve})
  let pendingRead
  const slow=async route=>{
    pendingRead=route.request().method()
    await held
    await route.abort().catch(()=>undefined)
  }
  await page.route('**/api/processes/local-two/history*',slow)
  try {
    await button('Check saved attempts').click()
    // The first history finishes before the second starts. Confirm the
    // second read is actually held before exercising cancellation.
    await expect.poll(()=>pendingRead,{timeout:15000}).toBe('GET')
    await button('Stop local check').click()
    await expect(attempts).toContainText('Find unfinished drafts')
  } finally {
    releaseRead()
    await page.unroute('**/api/processes/local-two/history*',slow)
  }
  await button('Check saved attempts').click()
  await expect(attempts).toContainText('1 of 2 need attention')
  await expect(attempts).toContainText('History unavailable or incomplete')
  incompleteHistory=false
  await button('Check saved attempts').click()
  await expect(attempts).toContainText('0 of 2 need attention')
  await plan.getByRole('checkbox').last().uncheck()
  await expect(attempts).toHaveCount(0)
  await plan.getByRole('checkbox').last().check()
  await expect(attempts).not.toContainText('0 of 2 need attention')
  expect([...validations,...writes,...reads,...support]).toHaveLength(0)
  await expect(plan).toContainText('North Ltd')
  const prerequisites=plan.getByText('Review company prerequisites',{exact:true})
  expect(designReads).toBe(0)
  await prerequisites.click()
  await expect(plan).toContainText('Company design v2')
  await plan.getByText(/Setup order ·/).click()
  await expect(plan.getByText(/Suggested · Match · Verify quantity/)).toBeVisible()
  await expect(plan).toContainText('Payables controls')
  await expect(plan).toContainText('Ledger differences · Accounting currency')
  await plan.getByText('Trace to process steps · 1 affected').click()
  await expect(plan.getByText('Suggested · Accounting currency → Company ledger → Payables controls → Invoice matching policy')).toBeVisible()
  await expect(plan).toContainText('Saved Finance result · Outside this check')
  await expect(plan).toContainText('Saved Finance result · Differed')
  await checkAccess(page,'Company setup inside deployment')
  await button('Refresh company prerequisites').click()
  await expect(plan).toContainText('Company design v2')
  expect(designReads).toBe(2)
  await expect(plan).toContainText('Saved Finance check unavailable or mismatched')
  await expect(plan).not.toContainText('Trace to process steps')
  await expect(plan).not.toContainText('demo.operations.dynamics.com')
  await button('Refresh company prerequisites').click()
  await expect(plan).toContainText('No completed Finance check saved')
  expect(financeReads).toBe(3)
  await expect(plan).toContainText('Dependencies to arrange separately')
  const dependencies=plan.locator('.deploy-item details').filter({hasText:'Dependencies to arrange separately'})
  await dependencies.first().locator('summary').first().click()
  await expect(dependencies.first()).toContainText('App owner ·')
  await expect(dependencies.first()).toContainText('Independent reviewer ·')
  await expect(dependencies.first()).toContainText('Exportable procedure')
  await expect(dependencies.first()).toContainText('Design only')
  expect(support).toEqual([])
  await expect(button('Review in Studio').first()).toBeVisible()
  await button('Check Studio support').click()
  await expect(plan).toContainText('New workflow reviews paused')
  await expect(dependencies.first()).toContainText('This sandbox does not offer workflow creation')
  await expect(button('Review in Studio')).toHaveCount(0)
  await plan.getByRole('region',{name:'Studio support'}).getByRole('button',{name:'Check again'}).click()
  await expect(button('Review in Studio').first()).toBeVisible()
  await expect(dependencies.first()).toContainText('Inline review ·')
  await expect(dependencies.first()).not.toContainText('Review missing step binding')
  await expect(dependencies.first()).toContainText('Creation schema matches')
  await expect(dependencies.first()).toContainText('Possible delivery action found')
  await expect(dependencies.first()).toContainText('Creation schema unverified')
  expect(support).toEqual(Array(2).fill({target:{environmentId:env.id,signInKey}}))
  await checkAccess(page,'Selected collection support')
  await dependencies.first().locator('summary').first().click()
  const files=plan.getByText('Save or resume a selection',{exact:true})
  await files.click()
  const pending=page.waitForEvent('download')
  await button('Save selection').click()
  const saved=await (await pending).path()
  await files.click()
  const regional=plan.getByRole('region',{name:'Regional invoice review'})
  // Another selected design changes at the same version while the owner
  // reviews the regional design. A search filter must not hide this change.
  await searchBox.fill('Regional')
  incompleteHistory=true
  await regional.getByRole('button',{name:'Review in Studio'}).click()
  await expect(regional).toContainText('Could not verify the complete draft history')
  await expect(button('Validate draft (read-only)')).toHaveCount(0)
  expect([...validations,...writes]).toHaveLength(0)
  incompleteHistory=false
  const prior=records[0]
  records[0]={...prior,ownerRole:'Group controller'}
  await button('Check history again').click()
  await expect(plan).toContainText('Changed during review')
  await expect(plan).toContainText('Process details or revision')
  await expect(regional).not.toContainText('Changed during review')
  await expect(plan).toContainText('Group controller')
  await expect(button('Validate draft (read-only)')).toHaveCount(0)
  await button('Clear search').click()
  await button('Select current revision').click()
  records[0]=prior
  company.entity='WST'
  await page.route(/\/api\/companies(?:\?include=groups)?$/,route=>route.abort('failed'),{times:1})
  await regional.getByRole('button',{name:'Review in Studio'}).click()
  await expect(regional).toContainText('Could not check the local design')
  await expect(button('Validate draft (read-only)')).toHaveCount(0)
  await button('Retry local check').press('Enter')
  await expect(regional).toContainText('Changed during review')
  await expect(regional).toContainText('Company profile or legal entity')
  await expect(regional).toContainText('Legal entity WST')
  await expect(regional).toBeFocused()
  await expect(button('Validate draft (read-only)')).toHaveCount(0)
  await expect(plan).toContainText('2 selected')
  await expect(plan.getByText('Changed during review')).toHaveCount(2)
  await checkAccess(page,'Local change before Studio validation')
  await button('Check local designs').press('Enter')
  await expect(plan).toContainText('No further local changes found')
  await expect(plan.getByText('Changed during review')).toHaveCount(2)
  await regional.getByRole('button',{name:'Select current revision'}).click()
  await button('Select current revision').click()
  // A company link disappears between selection and review. Never silently
  // carry this selection into the unassigned pool, even for the same ID.
  await page.route(/\/api\/companies(?:\?include=groups)?$/,route=>route.fulfill({json:{companies:[company],adoptions:[]}}),{times:1})
  await regional.getByRole('button',{name:'Review in Studio'}).click()
  await expect(plan).toContainText('Company assignment changed')
  await expect(plan).toContainText('1 selected')
  await expect(searchBox).toBeFocused()
  await expect(regional).toHaveCount(0)
  await expect(button('Validate draft (read-only)')).toHaveCount(0)
  await plan.getByRole('button',{name:'Dismiss',exact:true}).click()
  await plan.locator('.deploy-options label').filter({hasText:'Regional invoice review'}).getByRole('checkbox').check()
  await regional.getByRole('button',{name:'Review in Studio'}).click()
  await expect(plan).toContainText('Company assignment changed')
  await expect(regional).toHaveCount(0)
  await plan.getByRole('button',{name:'Dismiss',exact:true}).click()
  await plan.locator('.deploy-options label').filter({hasText:'North Ltd'}).getByRole('checkbox').check()
  company.entity='NTH'
  await regional.getByRole('button',{name:'Review in Studio'}).click()
  await expect(regional).toContainText('Legal entity NTH')
  await button('Select current revision').click()
  expect(validations).toEqual([])
  expect(writes).toEqual([])
  let checkChangedConnection=true
  const validate=async()=>{
    await button('Review in Studio').first().click()
    if (checkChangedConnection) {
      checkChangedConnection=false
      for (const endpoint of ['models','capacity']) {
        await page.route('**/api/studio/mcp/'+endpoint+'?*',route=>route.fulfill({status:409,
          json:{code:'STUDIO_ENVIRONMENT_MISMATCH',error:'Connection changed during '+endpoint}}),{times:1})
        await button('Validate draft (read-only)').click()
        await expect(page.getByText('Connection changed during '+endpoint)).toBeVisible()
        await expect(page.getByLabel(/Confirm creating one unpublished/)).toHaveCount(0)
        // Model guidance precedes validation. Capacity follows it, so only that attempt reached validate.
        expect(validations.splice(0).map(v=>v.deployment.environmentId)).toEqual(endpoint==='capacity'?[env.id]:[])
        expect(writes).toEqual([])
      }
      incompleteCoverage=true
      await button('Validate draft (read-only)').click()
      await expect(page.getByText(/Could not verify step coverage/)).toBeVisible()
      await expect(page.getByLabel(/Confirm creating one unpublished/)).toHaveCount(0)
      await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
      expect(validations.splice(0)).toHaveLength(1)
      expect(writes).toEqual([])
      incompleteCoverage=false
    }
    await button('Validate draft (read-only)').click()
    await expect(page.getByText('Approvals outside this draft')).toBeVisible()
    await expect(button('Create draft in Copilot Studio')).toBeDisabled()
    await page.getByLabel(/Confirm creating one unpublished/).check()
  }
  expect(writes).toEqual([])
  await page.locator('.deploy-settings > summary').click()
  const workflowCheck=button('Check environment workflows (read-only)')
  const readiness=page.locator('.studio-readiness')
  await expect(readiness).toContainText('Maker access reported')
  expect(inventoryChecks).toEqual([])
  await workflowCheck.click()
  await expect(readiness).toContainText('The workflows could not be read')
  await expect(button('Review in Studio')).toHaveCount(0)
  await workflowCheck.click()
  await expect(readiness).toContainText('No workflows were found in what could be read of West.')
  await expect(readiness).toContainText('1 entry could not be read')
  expect(inventoryChecks).toEqual([['GET',env.id],['GET',env.id]])
  listMissing=true
  const refreshDirectory=page.locator('.studio-mcp-heading').getByRole('button',{name:'Refresh',exact:true})
  await refreshDirectory.click()
  await expect(readiness).toContainText('Refresh to check the environment list')
  await expect(readiness).not.toContainText('1 entry could not be read')
  await expect(workflowCheck).toHaveCount(0)
  await expect(button('Check capacity')).toHaveCount(0)
  await expect(button('Use environment')).toBeDisabled()
  await checkAccess(page,'Missing Studio target')
  listMissing=false
  await refreshDirectory.click()
  await expect(readiness).toContainText('Maker access reported')
  await expect(readiness).toContainText('The workflows of this environment have not been read')
  expect(inventoryChecks).toEqual([['GET',env.id],['GET',env.id]])
  await workflowCheck.click()
  await expect(readiness).toContainText('what could be read of West')
  expect(inventoryChecks).toEqual([['GET',env.id],['GET',env.id],['GET',env.id]])
  expect(writes).toEqual([])
  await page.locator('.deploy-settings > summary').click()
  await validate()
  const picker=page.locator('#studio-mcp-environment')
  await page.locator('.deploy-settings > summary').click()
  const directory=page.locator('.environment-comparison')
  await directory.locator('summary').click()
  const search=directory.getByRole('searchbox',{name:'Find an environment'})
  await expect(picker.locator('option:checked')).toContainText('suggested')
  await picker.selectOption(maker.id)
  await expect(page.locator('#studio-mcp-environment-note')).toContainText('Choose a sandbox for collection support')
  expect(env.id).toBe(envs[0].id)
  await button('Keep current environment').click()
  await search.fill('missing')
  await expect(directory).toContainText('No matches')
  await search.fill('EAST '+envs[1].id)
  await expect(directory.locator('section')).toHaveCount(1)
  await expect(picker).toHaveValue(envs[0].id)
  await directory.getByRole('button',{name:'Choose target · East · '+envs[1].id}).click()
  await expect(picker).toBeFocused()
  await expect(workflowCheck).toBeDisabled()
  await expect(readiness).toHaveCount(0)
  await expect(button('Check capacity')).toHaveCount(0)
  await button('Keep current environment').press('Enter')
  await expect(picker).toBeFocused()
  await expect(picker).toHaveValue(envs[0].id)
  await expect(readiness).toContainText('what could be read of West')
  await expect(workflowCheck).toBeEnabled()
  await expect(button('Check capacity')).toBeEnabled()
  await picker.selectOption(envs[1].id)
  await expect(picker).toHaveValue(envs[1].id)
  await expect(picker.locator('option:checked')).toContainText(envs[1].id)
  await expect(page.locator('#studio-mcp-environment-id')).toContainText(envs[1].id)
  expect(env.id).toBe(envs[0].id)
  await expect(plan.locator('.deploy-summary')).toContainText('Connected ID · '+envs[0].id)
  await expect(plan.locator('.deploy-summary')).not.toContainText(envs[1].id)
  await checkAccess(page,'Matching environment names before explicit switch')
  await directory.locator('summary').click()
  await expect(plan).not.toContainText('Creation schema matches')
  await expect(button('Check Studio support')).toHaveCount(0)
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  envs[1].canAuthor=false
  await button('Use environment').click()
  await expect(readiness).not.toContainText('what could be read of West')
  await expect(readiness).toContainText('Maker access is unavailable')
  await expect(readiness).toContainText('After access is restored, select Use environment again')
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  await checkAccess(page,'Maker access refused during target switch')
  expect(writes).toEqual([])
  envs[1].canAuthor=true
  await button('Use environment').click()
  await expect(readiness).not.toContainText('Maker access is unavailable')
  await expect(plan).toContainText('Studio · East')
  await expect(plan).not.toContainText('Company design v2')
  await prerequisites.click()
  await expect(plan).toContainText('targets a different environment')
  await expect(plan.getByText(/Setup order ·/)).toHaveCount(0)
  await prerequisites.click()
  await expect(plan.locator('.deploy-summary')).toContainText('Connected ID · '+envs[1].id)
  await expect(plan.locator('.deploy-summary')).not.toContainText(twin.id)
  await validate()
  expect(validations.map(v=>v.deployment.environmentId)).toEqual(envs.map(e=>e.id))
  expect(writes).toEqual([])
  await button('Create draft in Copilot Studio').click()
  await expect(plan).toContainText('1 of 2 linked here')
  await expect(plan).toContainText('Studio revision rev-1')
  expect(writes).toHaveLength(1)
  expect(writes[0].deployment).toEqual({company:null,environmentId:env.id,signInKey,blueprintId:source.blueprintId,ownedFieldsHash:'f'.repeat(64)})
  expect(reads).toEqual([])
  await button('Check Studio version').click()
  await expect(plan).toContainText('Definition changed in Studio')
  await expect(plan).toContainText('Revision changed')
  await expect(plan).toContainText('State differs from saved link')
  expect(reads).toEqual([{processId:source.id,environmentId:env.id,workflowId:'22222222-2222-4222-8222-222222222222',
    deployment:{company:null,environmentId:env.id,signInKey,processVersion:source.version+1,
      blueprintId:source.blueprintId,blueprintVersion:writes[0].blueprintVersion}}])
  await checkAccess(page,'deployment')
  await validate()
  await button('Create draft in Copilot Studio').click()
  await expect(plan.getByRole('alert')).toContainText('Draft creation is unconfirmed')
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  await expect(plan.getByRole('link',{name:'Open process history'})).toHaveAttribute('href',/processId=local-two/)
  await expect(plan).toContainText('1 of 2 linked here')
  await button('Refresh saved link').click()
  await expect(plan).toContainText('No new verified link here yet')
  const partial = plan.getByRole('region',{name:'Linked workflow comparison'})
  await button('Check linked workflows (1)').click()
  await expect(partial).toContainText('Processes with all links matching · 0 of 2')
  await expect(partial).toContainText('No link here. Check process history')
  await partial.getByRole('listitem').filter({hasText:'No link here'}).getByRole('button').click()
  await expect(plan.locator('.deploy-item').nth(1)).toBeFocused()
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  await page.setViewportSize({width:390,height:844})
  expect(await partial.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true)
  await checkAccess(page,'Partial workflow review')
  await page.setViewportSize({width:1280,height:840})
  const original=records[1]
  const receipt={...records[0].workflows[0],name:'Regional review',serviceRevision:'rev-2',
    url:records[0].workflows[0].url.replace('22222222','33333333')}
  records[1]={...original,version:original.version+1,workflows:[{...receipt,url:receipt.url.replace(env.id,envs[0].id)}]}
  await button('Refresh saved link').click()
  await expect(plan).toContainText('No new verified link here yet')
  await expect(plan).toContainText('1 of 2 linked here')
  for(const invalid of [{...receipt,blueprintVersion:receipt.blueprintVersion+1},{...receipt,verification:'manual'}]){
    records[1]={...original,version:original.version+1,workflows:[invalid]}
    await button('Refresh saved link').click()
    await expect(plan).toContainText('No new verified link here yet')
    await expect(plan).toContainText('1 of 2 linked here')
  }
  await page.route('**/api/process-catalog',route=>route.abort(),{times:1})
  await button('Refresh saved link').click()
  await expect(plan).toContainText('Could not confirm this process revision')
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  records[1]={...original,version:original.version+1,workflows:[receipt]}
  await button('Refresh saved link').click()
  await expect(plan).toContainText('2 of 2 linked here')
  await expect(plan).toContainText('Studio revision rev-2')
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  expect(reads).toHaveLength(2)
  await expect(partial).not.toContainText('No link here')
  const group=plan.getByRole('region',{name:'Linked workflow comparison'})
  await button('Check linked workflows (2)').click()
  await expect(group).toContainText('Matches saved link and current blueprint · 1 of 2')
  await expect(group).toContainText('Definition changed')
  await expect(group).toContainText('Matches saved link')
  expect(reads.slice(2).map(r=>r.deployment.company)).toEqual([null,{id:company.id,version:1}])
  expect(reads[3].processId).toBe('local-two')
  const reopen=plan.getByRole('link',{name:'Continue existing draft · Regional review'})
  await expect(group).toContainText('Review all selected uses')
  await expect(reopen).toHaveCount(0)
  await plan.getByRole('region',{name:'Regional invoice review'}).getByRole('button',{name:'Select current revision'}).click()
  await button('Check linked workflows (2)').click()
  await expect(reopen).toHaveAttribute('href',receipt.url)
  await expect(group.getByRole('link')).toHaveCount(1)
  await checkAccess(page,'Compare linked workflows')
  await plan.getByRole('checkbox').first().uncheck()
  await expect(reopen).toHaveCount(0)
  await button('Check Studio version').click()
  await expect(reopen).toHaveAttribute('href',receipt.url)
  await plan.getByRole('checkbox').first().check()
  await expect(reopen).toHaveCount(0)
  // Both processes now point at one workflow. The fixture returns published
  // on the first read and draft on the second for that same workflow.
  records[1]={...original,version:original.version+1,workflows:[{...receipt,url:records[0].workflows[0].url}]}
  await page.reload()
  await button('Plan deployment').click()
  await plan.getByRole('checkbox').first().check()
  await plan.getByRole('checkbox').last().check()
  await button('Check linked workflows (2)').click()
  await expect(group).toContainText('Studio returned different states for the shared workflow')
  await expect(group).toContainText('Processes with all links matching · 0 of 2')
  await expect(group).toContainText('Matches saved link and current blueprint · 0 of 2 links')
  await expect(group).toContainText('Individual check · Matches saved link')
  await expect(group.getByRole('link')).toHaveCount(0)
  await checkAccess(page,'Shared workflow conflict')
  partialRead=true
  await button('Check linked workflows (2)').click()
  await expect(group).toContainText('Individual check · Unverified')
  await expect(group).toContainText('Check Studio revision before relying on this link.')
  await expect(group).toContainText('Studio returned different states for the shared workflow')
  await expect(group).toContainText('Processes with all links matching · 0 of 2')
  await expect(group).toContainText('Matches saved link and current blueprint · 0 of 2 links')
  await checkAccess(page,'Partial shared workflow conflict')
  partialRead=false
  // Restore the incomplete fixture for the separate restart test below.
  records[1]=original
  expect(writes[1].deployment.company).toEqual({id:company.id,version:1})
  await expect(plan).toContainText('Company v1 · Legal entity NTH')
  expect(writes).toHaveLength(2)
  await page.locator('.deploy-settings > summary').click()
  await picker.selectOption(envs[0].id)
  await button('Use environment').click()
  await expect(plan).toContainText('Studio · West')
  await expect(plan).toContainText('0 of 2 linked here')
  await expect(plan).not.toContainText('Definition changed in Studio')
  await expect(group).toHaveCount(0)
  expect(reads).toHaveLength(11)
  expect(writes).toHaveLength(2)
  await page.reload()
  await button('Plan deployment').click()
  await files.click()
  const chooser=plan.getByLabel('Open selection file')
  const selection=JSON.parse(readFileSync(saved,'utf8'))
  const extra={...selection.items[0],identity:'a'.repeat(64),revision:'b'.repeat(64)}
  const loadItems=items=>chooser.setInputFiles({name:'partialReview.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({...selection,items}))})
  await loadItems([extra])
  await expect(plan).toContainText('None of the saved designs are available')
  await expect(plan.locator('.deploy-summary')).toHaveCount(0)
  const partialReview=plan.getByRole('region',{name:'Incomplete selection'})
  for (const cancel of [true,false]) {
    await loadItems([...selection.items,extra])
    await expect(partialReview).toBeFocused()
    await expect(partialReview).toContainText('2 of 3 designs available')
    await expect(partialReview).toContainText('Regional invoice review')
    await expect(partialReview).toContainText('North Ltd')
    await expect(partialReview).toContainText('Changed since saving')
    await expect(partialReview).toContainText('Workflow links')
    await expect(plan.locator('.deploy-options input:checked')).toHaveCount(0)
    await expect(plan.locator('.deploy-summary')).toHaveCount(0)
    await expect(button('Review in Studio')).toHaveCount(0)
    if(cancel) {
      await checkAccess(page,'Incomplete deployment selection')
      await partialReview.getByRole('button',{name:'Cancel'}).press('Enter')
      await expect(chooser).toBeFocused()
    } else {
      await partialReview.getByRole('button',{name:'Use 2 available designs'}).press('Enter')
      await expect(plan.locator('.deploy-item')).toHaveCount(2)
      await expect(button('Select current revision')).toHaveCount(1)
      await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
      await button('Clear selection').click()
    }
    expect(validations).toHaveLength(3)
    expect(writes).toHaveLength(2)
  }
  await chooser.setInputFiles(saved)
  await expect(plan).toContainText('2 selected for fresh review')
  await expect(plan).toContainText('1 changed')
  await expect(plan).toContainText('Review the current revision before continuing.')
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  expect(validations).toHaveLength(3)
  expect(writes).toHaveLength(2)
  await checkAccess(page,'resume selection')
  // The local history could not be retrieved after restart. No retry can be offered.
  await page.route('**/api/processes/local-two/history*',route=>route.abort())
  await button('Check saved attempts').click()
  await expect(attempts).toContainText('2 of 2 need attention')
  await expect(attempts).toContainText('History unavailable or incomplete')
  await expect(attempts).toContainText('Revision changed')
  await button('Review in Studio').click()
  await expect(attempts).toHaveCount(0)
  await expect(plan.getByRole('alert')).toContainText('Could not verify the complete draft history')
  await expect(button('Validate draft (read-only)')).toHaveCount(0)
  expect(validations).toHaveLength(3)
  expect(writes).toHaveLength(2)
  const recoveryLink=await plan.getByRole('link',{name:'Open process history'}).getAttribute('href')
  const changedCard=plan.locator('.deploy-item').filter({hasText:'Select current revision'})
  await expect(changedCard).toHaveCount(1)
  await expect(changedCard.getByText('Process details or revision',{exact:true})).toBeVisible()
  await expect(changedCard.getByText('Workflow links',{exact:true})).toBeVisible()
  const changedName=await changedCard.getAttribute('aria-label')
  await button('Select current revision').press('Enter')
  await expect(plan.getByRole('region',{name:changedName,exact:true})).toBeFocused()
  await expect(plan.getByText('Changed since saving')).toHaveCount(0)
  await expect(plan).toContainText('2 selected')
  await expect(plan).not.toContainText('Review the current revision before continuing.')
  await expect(button('Select current revision')).toHaveCount(0)
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  await expect(plan.getByRole('alert')).toHaveCount(0)
  expect(validations).toHaveLength(3)
  expect(writes).toHaveLength(2)
  await expect(plan.locator('.deploy-item')).toHaveCount(2)
  const revisedFile=page.waitForEvent('download')
  await button('Save selection').click()
  const updatedSelection=await (await revisedFile).path()
  await button('Clear selection').click()
  await plan.getByLabel('Open selection file').setInputFiles(updatedSelection)
  await expect(plan.locator('.deploy-item')).toHaveCount(2)
  await expect(plan).not.toContainText('changed when opened')
  await expect(button('Select current revision')).toHaveCount(0)
  await expect(button('Create draft in Copilot Studio')).toHaveCount(0)
  expect(validations).toHaveLength(3)
  expect(writes).toHaveLength(2)
  await button('Clear selection').click()
  await expect(plan.getByLabel('Open selection file')).toBeVisible()
  await plan.getByLabel('Open selection file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')})
  await expect(plan).toContainText('Could not open')
  await expect(plan.getByRole('checkbox').first()).not.toBeChecked()
  const job={id:'interrupted-review',status:'failed',stage:'Create failed',createdAt:now,updatedAt:now,
    processId:original.id,processVersion:original.version,blueprintId:original.blueprintId,
    blueprintVersion:writes[1].blueprintVersion,sourceNodeIds:[],unconfiguredNodeIds:[]}
  await page.route('**/api/processes/local-two/revisions/*',route=>route.fulfill({json:{
    id:original.id,version:original.version,snapshot:original}}))
  await page.route('**/api/processes/local-two/history*',route=>route.fulfill({json:{
    processId:original.id,page:{limit:50,offset:0,total:1,hasMore:false},jobs:[job],artifacts:[],entries:[{job,manifestId:null,artifactUrl:null,observations:[],
      actions:['review-failure','reconcile-creation'],cancellationSupported:false}]}}))
  const recoveryUrl=new URL(recoveryLink,page.url())
  expect(recoveryUrl.searchParams.getAll('from')).toEqual(['portfolio'])
  expect(recoveryUrl.searchParams.get('processId')).toBe(original.id)
  await plan.locator('.deploy-options label').filter({hasText:'North Ltd'}).getByRole('checkbox').check()
  await plan.getByRole('checkbox').first().check()
  await button('Check saved attempts').click()
  await expect(attempts).toContainText('An attempt needs review')
  await page.setViewportSize({width:320,height:740})
  await checkAccess(page,'Saved attempts after interruption')
  expect(await attempts.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await page.setViewportSize({width:1280,height:800})
  await plan.getByRole('checkbox').first().uncheck()
  await button('Review in Studio').click()
  await expect(plan).toContainText('Draft creation is unconfirmed')
  await plan.getByRole('link',{name:'Open process history'}).click()
  await expect(page).toHaveURL(recoveryUrl.href)
  const history=page.getByRole('region',{name:'Retained generation history'})
  await expect(history).toBeVisible()
  await expect(history).toContainText(job.id)
  await expect(history.getByRole('button',{name:'Review interrupted creation'})).toBeInViewport()
  await expect(history).toBeInViewport()
  await expect(history).toBeFocused()
  await page.setViewportSize({width:390,height:844})
  await page.reload()
  await expect(history).toBeFocused()
  await expect(history).toBeInViewport()
  await button('Review interrupted creation').click()
  await expect(page.getByRole('dialog')).toContainText(job.id)
  await expect(button('Record result')).toBeDisabled()
  await page.keyboard.press('Escape')
  expect(writes).toHaveLength(2)
  company.entity=''
  company.version++
  await page.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
  await button('Plan deployment').click()
  await plan.locator('.deploy-options label').filter({hasText:'North Ltd'}).getByRole('checkbox').check()
  await expect(plan).toContainText('Company v2 · No ERP mapping')
  await prerequisites.click()
  await expect(plan).toContainText('Independent company design')
  expect(financeReads).toBe(3)
  await expect(plan.getByText(/Setup order ·/)).toHaveCount(0)
  expect(writes).toHaveLength(2)
  await page.keyboard.press('Escape')
  const other = {...company,id:'66666666-6666-4666-8666-666666666666',name:'South Ltd'}
  const local = [source,{...source,id:'local-two',name:'Regional invoice review'}].map(p=>({...p,workflows:[]}))
  let processPicker = false
  const linkedId = '99999999-9999-4999-8999-999999999999'
  const localWrites = []
  await page.route(/\/api\/companies(?:\?include=groups)?$/,route=>route.fulfill({json:{companies:[company,other],
    adoptions:local.map((p,i)=>({companyId:i?other.id:company.id,processId:p.id,blueprintId:p.blueprintId}))}}))
  await page.route('**/api/process-catalog',route=>{
    if(route.request().method()==='GET')return route.fulfill({json:local})
    const next=route.request().postDataJSON()
    const index=local.findIndex(p=>p.id===next.id)
    expect(next.version).toBe(local[index].version)
    localWrites.push(next.id)
    local[index]={...next,version:next.version+1}
    return route.fulfill({json:local[index]})
  })
  let changedLifecycle=false
  await page.route('**/api/studio/mcp/inventory*',route=>{
    expect(route.request().method()).toBe('GET')
    return route.fulfill({json:{environmentId:env.id,environmentName:env.name,truncated:false,skippedEntries:0,
      unregisteredCount:localWrites.length?(processPicker?1:0):1,checkedAt:now,workflows:[
        ...(processPicker?[{workflowId:'22222222-2222-4222-8222-222222222222',name:'Prepare receiving brief',lifecycle:'draft',registered:false}]:[]),
        {workflowId:linkedId,name:'Cowork investigation',lifecycle:changedLifecycle?'draft':'published',registered:!!localWrites.length},
      ]}})
  })
  const previewRoute='**/api/studio/mcp/current-state'
  let previews=0
  await page.route(previewRoute,route=>{
    previews++
    expect(route.request().postDataJSON()).toEqual({workflowId:linkedId,environmentId:env.id,signInKey})
    if(previews===3) return route.fulfill({status:403,json:{error:'Denied'}})
    return route.fulfill({json:{workflowId:previews===2?other.id:linkedId,environmentId:env.id,
      start:{checkedAt:now,kind:'manual',agents:0,financeReads:1,erpMcp:0},
      steps:[
        {id:1,label:'Read receipts',role:'Finance read',after:[]},
        {id:2,label:'Check terms',role:'Action',after:[]},
        {id:3,label:'Investigate difference',role:'Decision',after:[{id:1,states:['Succeeded']},{id:2,states:['Succeeded']}]},
        {id:4,label:'Return for correction',role:'Connector',after:[{id:3,states:['Failed','TimedOut']}]},
        {id:5,label:'Review invoice lines',role:'For each',parent:3,branch:'Yes',after:[]},
      ]}})
  })
  await page.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
  await button('Map existing work').click()
  await page.route('**/api/studio/mcp/inventory*',route=>route.fulfill({json:{
    environmentId:env.id,environmentName:env.name,truncated:true,skippedEntries:0,checkedAt:now,
    unregisteredCount:2,workflows:[
      {workflowId:linkedId,name:'Legacy receipt check',lifecycle:'draft',registered:false},
      {workflowId:'44444444-4444-4444-8444-444444444444',name:'Other review',lifecycle:'published',registered:false},
    ]}}),{times:1})
  await button('Find workflows in Studio').click()
  const discovery=page.getByRole('dialog',{name:'Map existing work'})
  await expect(discovery).toContainText('Legacy receipt check')
  const lookup=discovery.getByRole('searchbox')
  await lookup.fill('Other review')
  await button('Refresh workflows').press('Enter')
  await discovery.getByText('Changes since last check · 2').press('Enter')
  await expect(discovery).toContainText('Previously named Legacy receipt check')
  await expect(discovery).toContainText('Status · draft → published')
  await expect(discovery).toContainText('No longer listed')
  await expect(discovery).toContainText('At least one list was incomplete')
  await checkAccess(page,'Workflow refresh comparison')
  await discovery.getByRole('button',{name:/Find in results · Cowork investigation/}).press('Enter')
  await expect(lookup).toBeFocused()
  await expect(lookup).toHaveValue(linkedId)
  await button('Refresh workflows').click()
  await expect(discovery).toContainText('No visible changes')
  await expect(discovery).not.toContainText('Legacy receipt check')
  expect(localWrites).toHaveLength(0)
  await discovery.getByRole('button',{name:/Cowork investigation/}).click()
  expect(previews).toBe(0)
  await button('Generate current-state blueprint').click()
  const map=discovery.getByRole('region',{name:'Current-state blueprint'})
  await expect(map).toContainText('Separate paths')
  await expect(map).toContainText('Yes · #3')
  await map.getByRole('button',{name:/Investigate difference/}).press('Enter')
  await expect(map).toContainText('Requires Check terms')
  await expect(map).toContainText('Return for correction on Failed or TimedOut')
  await checkAccess(page,'Current-state blueprint')
  await button('Refresh blueprint').click()
  await expect(discovery.getByRole('alert')).toBeVisible()
  await expect(map).toHaveCount(0)
  await button('Generate current-state blueprint').click()
  await expect.poll(()=>previews).toBe(3)
  await expect(discovery.getByRole('alert')).toBeVisible()
  await expect(map).toHaveCount(0)
  await button('Generate current-state blueprint').click()
  await button('Propose a new process').click()
  await button('Discard proposal').click()
  await button('Propose a new process').click()
  await discovery.getByLabel('Process name',{exact:true}).fill('Review receipt differences')
  await discovery.getByLabel('Business area',{exact:true}).fill('Source to pay')
  await discovery.getByLabel('Process owner role').fill('Buyer')
  for(const name of [/Read receipts/,/Check terms/])
    await discovery.getByRole('checkbox',{name}).check()
  await button('Group into a business step').click()
  await discovery.getByLabel('Business action 1').fill('Compare quantities')
  await discovery.getByRole('checkbox',{name:/Investigate difference/}).check()
  await button('Group into a business step').click()
  await expect(discovery.getByLabel('Business action 2')).toBeFocused()
  await discovery.getByLabel('Business action 2').fill('Resolve variance')
  await button('Move step 2 up').click()
  await expect(discovery.getByLabel('Business action 1')).toHaveValue('Resolve variance')
  await button('Move step 2 up').click()
  await button('Add a handoff outside Studio').click()
  await expect(discovery.getByLabel('Business action 3')).toBeFocused()
  await discovery.getByLabel('Business action 3').fill('Call supplier')
  await discovery.getByLabel('Responsible role 3').fill('Buyer')
  await button('Move step 3 up').click()
  await expect(discovery.getByLabel('Business action 2')).toHaveValue('Call supplier')
  await button('Add a handoff outside Studio').click()
  await button('Remove step 4').click()
  await checkAccess(page,'Group Studio steps into business actions')
  await button('Review proposed process').click()
  await expect(discovery).toContainText('2 Studio operations left out')
  await expect(discovery).toContainText('Owner-reported handoff · Outside Studio')
  await discovery.getByText('Review the exact source text').click()
  await expect(discovery).not.toContainText('Read receipts')
  await checkAccess(page,'Review a process proposal')
  expect(previews).toBe(4)
  const realDraft=route=>route.continue()
  await page.route('**/api/process-catalog',realDraft)
  const savedDraft=page.waitForResponse(r=>r.url().endsWith('/api/design/local'))
  await button('Save and open draft').click()
  const responseDraft=await savedDraft
  expect(responseDraft.ok()).toBe(true)
  const privateDraft=await responseDraft.json()
  expect(privateDraft.workflows).toEqual([])
  expect(responseDraft.request().postData()).toContain('Owner-reported handoff at step 2 outside Studio')
  await expect(page.locator('.drawing-room')).toContainText('Call supplier')
  for(const text of ['Read receipts','Check terms',linkedId,env.id,signInKey])
    expect(responseDraft.request().postData()).not.toContain(text)
  await expect(page.locator('.drawing-room')).toContainText('Compare quantities')
  await expect(page.locator('.drawing-room')).toContainText('Resolve variance')
  await page.unroute('**/api/process-catalog',realDraft)
  expect(localWrites).toHaveLength(0)
  await page.unroute(previewRoute)
  for (const [i,p] of local.entries()) {
    await page.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
    await button('Link an existing workflow').click()
    await button('Find workflows in Studio').click()
    const modal = page.getByRole('dialog')
    const candidate = modal.getByRole('button',{name:/Cowork investigation/})
    await expect(candidate).toBeVisible()
    await modal.getByRole('button',{name:i?'Linked · 1':'Unlinked · 1',exact:true}).click()
    await expect(candidate).toBeVisible()
    if(i) await expect(candidate).toContainText('North Ltd')
    if(!i) {
      await checkAccess(page,'Select Studio workflow')
      await candidate.click()
      const originalEnv=env
      env=twin
      await modal.getByRole('button',{name:'Back',exact:true}).click()
      await expect(modal.getByRole('alert')).toContainText('Studio access changed')
      await expect(candidate).toHaveCount(0)
      env=originalEnv
      await button('Find workflows in Studio').click()
    }
    await candidate.click()
    await expect(modal.locator('summary')).toContainText(env.name)
    await modal.locator('summary').click()
    await expect(modal.getByText('Workflow · '+linkedId)).toBeVisible()
    await expect(button('Save local link')).toBeDisabled()
    if(i) {
      await expect(modal).toContainText('Already linked · North Ltd')
      await expect(modal.locator('option')).toHaveCount(2)
    }
    await modal.getByLabel('Company and process').selectOption(p.id)
    await expect(modal).toContainText(p.outcome.description)
    await expect(modal).toContainText(i?'South Ltd':'North Ltd')
    if(i) await checkAccess(page,'Review receiving process')
    if(!i) {
      changedLifecycle=true
      await button('Save local link').click()
      await expect(modal.getByRole('alert')).toContainText('workflow could not be confirmed')
      expect(localWrites).toHaveLength(0)
      changedLifecycle=false
      await button('Find workflows in Studio').click()
      await candidate.click()
      await modal.getByLabel('Company and process').selectOption(p.id)
    }
    await button('Save local link').click()
    await expect(modal).toHaveCount(0)
    await expect(page.locator('.pf-main')).toContainText('Cowork investigation')
    if(!i) {
      await button('Link an existing workflow').click()
      await expect(modal).toContainText(p.outcome.description)
      await expect(modal).toContainText('North Ltd')
      processPicker=true
      await button('Find workflows in Studio').click()
      await modal.getByRole('button',{name:/Prepare receiving brief/}).click()
      processPicker=false
      await expect(modal.getByLabel('Company and process')).toHaveCount(0)
      await expect(modal).toContainText(p.outcome.description)
      await expect(modal).toContainText('North Ltd')
      await expect(modal).not.toContainText('South Ltd')
      await expect(button('Save local link')).toBeEnabled()
      await modal.getByRole('button',{name:'Back',exact:true}).click()
      await candidate.click()
      await expect(modal).toContainText('Already linked · North Ltd')
      await expect(modal.getByLabel('Company and process')).toHaveCount(0)
      await expect(button('Save local link')).toHaveCount(0)
      await expect(modal).not.toContainText('South Ltd')
      await checkAccess(page,'Existing link from company process')
      await page.keyboard.press('Escape')
      expect(localWrites).toHaveLength(1)
    }
    expect(local[i].workflows).toHaveLength(1)
    expect(local[i].workflows[0]).toMatchObject({verification:'user-linked',lifecycle:'published',
      url:'https://copilotstudio.microsoft.com/environments/'+env.id+'/flows/'+linkedId})
  }
  const targetLink={processId:'local-two',processVersion:local[1].version,blueprintId:source.blueprintId,blueprintVersion:local[1].workflows[0].blueprintVersion}
  await page.route('**/api/company-model/'+other.id,route=>route.fulfill({json:{
    companyId:other.id,companyVersion:other.version,version:1,strategy:'Protect working capital',
    capabilities:[{id:company.id,name:'Supplier settlement',processes:[targetLink]}],
    objectives:[{id:env.id,name:'Pay suppliers on time',owner:'Finance lead',results:[
      {id:linkedId,metric:'On-time invoices (%)',baseline:85,target:98,period:'Q2',capabilities:[company.id]},
    ]}],
  }}))
  await page.route('**/api/invoice-journal/local-two',route=>route.fulfill({json:{history:[],patterns:[]}}))
  await page.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
  await button('Link an existing workflow').click()
  await button('Find workflows in Studio').click()
  const coverageDialog=page.getByRole('dialog')
  await coverageDialog.getByRole('button',{name:'Shared · 1'}).click()
  const coverageSearch=coverageDialog.getByRole('searchbox')
  await coverageSearch.fill('missing company')
  await expect(coverageDialog.getByText('No workflows found in these results.')).toBeVisible()
  await coverageSearch.fill('Regional invoice')
  const sharedResult=coverageDialog.getByRole('button',{name:/Cowork investigation/})
  await expect(sharedResult).toContainText('North Ltd')
  await expect(sharedResult).toContainText('South Ltd')
  await sharedResult.click()
  await coverageDialog.getByRole('button',{name:'Back',exact:true}).click()
  await expect(coverageSearch).toHaveValue('Regional invoice')
  await expect(coverageDialog.getByRole('button',{name:'Shared · 1'})).toHaveAttribute('aria-pressed','true')
  await sharedResult.click()
  await coverageDialog.getByRole('button',{name:/Open contribution for South Ltd/}).click()
  await expect(coverageDialog).toHaveCount(0)
  expect(localWrites).toHaveLength(2)
  const contribution=page.getByRole('region',{name:'Business contribution'})
  for(const text of ['Protect working capital','Supplier settlement','Pay suppliers on time','Finance lead','Baseline 85 → Target 98','No observed cases linked']) {
    await expect(contribution).toContainText(text)
  }
  await expect(contribution).not.toContainText('North Ltd')
  await checkAccess(page,'Company targets on a workflow')
  // Missing access must preserve the two local paths, even with a same-name replacement.
  await page.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
  await button('Map existing work').click()
  await button('Find workflows in Studio').click()
  await expect(discovery.getByText('Shared · 1')).toBeVisible()
  await page.route('**/api/studio/mcp/inventory*',route=>route.fulfill({json:{
    environmentId:env.id,environmentName:env.name,truncated:true,skippedEntries:0,checkedAt:now,
    unregisteredCount:1,workflows:[{workflowId:'44444444-4444-4444-8444-444444444444',
      name:'Cowork investigation',lifecycle:'published',registered:false}],
  }}),{times:1})
  await button('Refresh workflows').press('Enter')
  await discovery.getByText('Changes since last check · 2').press('Enter')
  const affected=discovery.locator('li').filter({hasText:'No longer listed'})
  await expect(affected).toContainText(linkedId)
  await expect(discovery.locator('li').filter({hasText:'Newly visible'})).toContainText('No local links in this view')
  await affected.getByText('Linked processes in this view · 2').press('Enter')
  await expect(affected.getByRole('button',{name:/Open contribution for North Ltd/})).toBeVisible()
  await expect(affected).toContainText(local[1].outcome.metric)
  await checkAccess(page,'Shared workflow no longer visible')
  await affected.getByRole('button',{name:/Open contribution for South Ltd/}).press('Enter')
  await expect(discovery).toHaveCount(0)
  await expect(contribution).toContainText('Protect working capital')
  await expect(contribution).not.toContainText('North Ltd')
  expect(localWrites).toHaveLength(2)
  const baselineTitle=page.getByText('Current-state blueprints',{exact:true})
  const baselineTicket='81000000-0000-4000-8000-000000000001'
  const baselineRows=[]
  let captured
  let mapReads=0
  const historyUrl='**/api/workflow-baselines/history'
  const previewUrl='**/api/studio/mcp/baseline-preview'
  const saveUrl='**/api/studio/mcp/baseline-save'
  const clearUrl='**/api/workflow-baselines/forget'
  await page.route(historyUrl,r=>{
    expect(r.request().postDataJSON()).toMatchObject({company:other.id,process:local[1].id,workflowId:linkedId,environmentId:env.id})
    return r.fulfill({json:baselineRows})
  })
  await page.route(previewUrl,r=>{
    const {target,previous,signInKey:key}=r.request().postDataJSON()
    expect(key).toBe(signInKey)
    expect(previous).toBe(baselineRows[0]?.id ?? null)
    mapReads++
    const steps=[{id:1,role:'Action',after:[],label:'Compare delivery quantities'}]
    if(mapReads>1)steps.push({id:2,role:'Decision',label:'Escalate short receipt',after:[{id:1,states:['Succeeded']}]})
    captured={target,id:baselineTicket,savedAt:now,map:{start:{kind:'manual',agents:0,erpMcp:0,financeReads:0,checkedAt:now},
      workflowId:linkedId,environmentId:env.id,steps}}
    return r.fulfill({json:{ticket:baselineTicket,map:captured.map}})
  })
  await page.route(saveUrl,r=>{
    expect(r.request().postDataJSON()).toEqual({target:captured.target,ticket:baselineTicket,confirmed:true})
    baselineRows.push(captured)
    return r.fulfill({json:captured})
  })
  const handoffUrl='**/api/workflow-baselines/handoff'
  await page.route(handoffUrl,r=>{
    const {target,latest,revision,step,value}=r.request().postDataJSON()
    expect({target,latest,revision,step}).toEqual({target:captured.target,latest:baselineTicket,revision:baselineRows[0].review?.revision ?? 0,step:1})
    const review={revision:revision+1,items:value?[{...value,step,recordedAt:now}]:[]}
    baselineRows[0]={...baselineRows[0],review}
    return r.fulfill({json:baselineRows[0]})
  })
  await page.route(clearUrl,r=>{
    expect(r.request().postDataJSON()).toEqual({target:captured.target,latest:baselineTicket,revision:3})
    baselineRows.length=0
    return r.fulfill({json:{removed:true}})
  })
  await baselineTitle.click()
  await button('Read current Studio map').click()
  await expect(button('Save reviewed map')).toBeVisible()
  expect(baselineRows.length).toBe(0)
  await button('Save reviewed map').click()
  await expect(page.getByText(/1 saved locally/)).toBeVisible()
  await baselineTitle.click()
  await baselineTitle.click()
  await expect(page.getByText('Compare delivery quantities',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:/Compare delivery quantities/}).click()
  await button('Add a handoff').click()
  await field('Responsible role').fill('Buyer')
  await field('What happens next?').fill('Check the revised date')
  await checkAccess(page,'Record an owner handoff')
  await button('Save local handoff').click()
  await expect(page.getByText('Open question · Buyer')).toBeVisible()
  await button('Edit handoff').click()
  await page.getByRole('combobox',{name:'Review status'}).selectOption('confirmed')
  await button('Save local handoff').click()
  await expect(page.getByText('Owner confirmed · Buyer')).toBeVisible()
  await baselineTitle.click()
  await baselineTitle.click()
  await page.getByRole('button',{name:/Compare delivery quantities/}).click()
  await expect(page.getByText('Owner confirmed · Buyer')).toBeVisible()
  await button('Remove handoff').click()
  await button('Confirm removal of this handoff').click()
  await expect(button('Add a handoff')).toBeVisible()
  expect(mapReads).toBe(1)
  await button('Compare with Studio').click()
  await expect(page.getByText('Added · Escalate short receipt')).toBeVisible()
  await checkAccess(page,'Compare a reviewed local map with Studio')
  await button('Discard preview').click()
  await expect(page.getByText('Escalate short receipt')).toHaveCount(0)
  // Two older saves at the same displayed time. Explore them without a Studio read.
  await baselineTitle.click()
  const priorMap=structuredClone(baselineRows[0])
  priorMap.id='81000000-0000-4000-8000-000000000002'
  priorMap.map.steps[0].role='Inline agent'
  priorMap.map.start.agents=1
  const firstMap=structuredClone(priorMap)
  firstMap.id='81000000-0000-4000-8000-000000000003'
  firstMap.map.start.kind='schedule'
  firstMap.map.start.interval='Every hour'
  baselineRows.push(priorMap,firstMap)
  await baselineTitle.click()
  const earlierMap=page.getByRole('combobox',{name:'Compare with earlier map'})
  await earlierMap.selectOption(priorMap.id)
  const comparison=page.getByRole('region',{name:'Saved map #2 → #3'})
  await comparison.getByText('Operation or dependency changed · Compare delivery quantities').press('Enter')
  await expect(comparison).toContainText('Earlier · Inline agent')
  await expect(comparison).toContainText('Later · Action')
  await checkAccess(page,'Compare two local workflow maps')
  const savedMap=page.getByRole('combobox',{name:'Saved map',exact:true})
  await savedMap.selectOption(priorMap.id)
  await expect(comparison).toHaveCount(0)
  await expect(earlierMap).toHaveValue('')
  await earlierMap.selectOption(firstMap.id)
  const schedule=page.getByRole('region',{name:'Saved map #1 → #2'})
  await schedule.getByText('Start or schedule summary changed').press('Enter')
  await expect(schedule).toContainText('Earlier · Schedule · Every hour')
  await expect(schedule).toContainText('Later · Manual')
  await savedMap.selectOption(firstMap.id)
  await expect(earlierMap).toHaveCount(0)
  expect(mapReads).toBe(2)
  await button('Clear saved maps').click()
  await button('Confirm removal').click()
  await expect(button('Read current Studio map')).toBeVisible()
  expect(baselineRows.length).toBe(0)
  await baselineTitle.click()
  for (const path of [historyUrl,previewUrl,saveUrl,clearUrl,handoffUrl]) await page.unroute(path)
  const checkLink=button('Check link in Studio')
  await checkLink.click()
  await expect(page.getByText(/Name and status match/)).toBeVisible()
  const linkedEnvironment=env
  env=twin
  await checkLink.click()
  await expect(page.getByText(/Select the linked Studio environment/)).toBeVisible()
  env=linkedEnvironment
  let partialList=false
  await page.route('**/api/studio/mcp/inventory*',route=>route.fulfill({json:{
    environmentId:env.id,environmentName:env.name,truncated:partialList,skippedEntries:0,unregisteredCount:0,checkedAt:now,
    workflows:partialList?[]:[{workflowId:linkedId,name:'Renamed task',lifecycle:'draft',registered:true}],
  }}))
  await checkLink.click()
  await expect(page.getByText(/Studio name differs · Renamed task · Studio status · draft/)).toBeVisible()
  partialList=true
  await checkLink.click()
  await expect(page.getByText(/Partial inventory/)).toBeVisible()
  await page.route('**/api/studio/mcp/inventory*',route=>route.fulfill({json:{
    environmentId:env.id,environmentName:env.name,truncated:false,skippedEntries:0,unregisteredCount:0,checkedAt:now,workflows:[],
  }}),{times:1})
  await checkLink.click()
  await expect(page.getByText(/Workflow not visible/)).toBeVisible()
  await page.route('**/api/studio/mcp/inventory*',route=>route.fulfill({status:403,json:{error:'Not allowed'}}),{times:1})
  await checkLink.click()
  await expect(page.getByText(/Could not check this link/)).toBeVisible()
  await expect(page.getByText(/Workflow not visible/)).toHaveCount(0)
  expect(localWrites).toEqual(local.map(p=>p.id))
  await button('Describe workflow').click()
  const purpose=page.getByRole('dialog',{name:'Describe workflow'})
  await purpose.getByLabel('Process step').selectOption({index:2})
  await purpose.getByLabel('What starts it?').selectOption('agent')
  await purpose.getByLabel('Agent that starts the workflow').fill('Procurement supervisor')
  await purpose.getByLabel('What starts it?').selectOption('finance')
  await expect(purpose.getByLabel('Agent that starts the workflow')).toHaveCount(0)
  await purpose.getByLabel('App',{exact:true}).fill('Invoice review desk')
  await purpose.getByLabel('Start details').fill('Invoice submitted')
  await purpose.getByLabel('Cowork task').fill('Prepare a supplier brief')
  await purpose.getByLabel('Agent',{exact:true}).fill('Review agent')
  await purpose.getByLabel('Skill',{exact:true}).fill('Match receipts')
  await checkAccess(page,'Describe a linked workflow')
  await button('Save description').click()
  await expect(purpose).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Workflow role'})).toContainText('F&O business event · Invoice submitted')
  const startRoute = '**/api/studio/mcp/linked-start'
  let inspections=0
  await page.route(startRoute,r=>{
    inspections++
    expect(r.request().postDataJSON()).toEqual({processId:local[1].id,processVersion:local[1].version,
      blueprintVersion:targetLink.blueprintVersion,workflowId:linkedId,environmentId:env.id,signInKey})
    return r.fulfill({json:{checkedAt:now,kind:'schedule',interval:'Every hour',scheduleLimits:['Calendar','Trigger conditions'],agents:1,financeReads:2,erpMcp:0}})
  })
  await page.getByText('Compare workflow starts',{exact:true}).click()
  expect(inspections).toBe(0)
  await button('Inspect Studio definition').click()
  const observed = page.getByRole('region',{name:'Studio definition comparison'})
  await expect(observed).toContainText('Studio · Schedule · Every hour')
  await expect(observed).toContainText('Owner · F&O business event · Different trigger type')
  await expect(observed).toContainText('Finance GetItems 2')
  await expect(observed).toContainText('Review in Studio · Calendar · Trigger conditions')
  await checkAccess(page,'Compare workflow starts')
  await page.route(startRoute,r=>r.fulfill({status:409,json:{code:'VERSION_CONFLICT',error:'Changed'}}),{times:1})
  await button('Inspect Studio definition').click()
  await expect(page.getByText(/Refresh the process before comparing starts again/)).toBeVisible()
  await expect(observed).toHaveCount(0)
  await page.route(startRoute,r=>r.fulfill({status:403,json:{error:'Denied'}}),{times:1})
  await button('Inspect Studio definition').click()
  await expect(observed).toHaveCount(0)
  await expect(page.getByText(/Definition unavailable/)).toBeVisible()
  await page.unroute(startRoute)
  expect(local[1].workflows[0].context).toMatchObject({trigger:'finance',cowork:'Prepare a supplier brief',agent:'Review agent',skill:'Match receipts'})
  expect(local[0].workflows[0].context).toBeUndefined()
  expect(local[1].workflows[0].context.app).toBe('Invoice review desk')
  expect(local[1].workflows[0].context.caller).toBeUndefined()
  await expect(contribution).toContainText('Some links refer to an earlier revision')
  await expect(contribution).not.toContainText('Target 98')
  await contribution.getByRole('button',{name:'Review process outcomes'}).click()
  await expect(button('Open outcome scorecard')).toBeVisible()
  await page.goBack()
  await contribution.getByRole('button',{name:'View company model'}).click()
  await field('Search company model').fill('Prepare a supplier brief')
  await button('Browse model').click()
  const objectView=page.getByRole('region',{name:'Company Model',exact:true})
  await page.route('**/api/workflow-baselines/company/'+other.id,r=>r.fulfill({json:[
    {target:captured.target,checkedAt:now,steps:2},
  ]}))
  const typePicker=objectView.getByLabel('Show in each process')
  await typePicker.selectOption('Apps')
  await objectView.getByRole('button',{name:/Referenced app.*Invoice review desk/}).click()
  await expect(objectView).toContainText('Used by Cowork investigation · Owner description · Unverified')
  await objectView.getByRole('button',{name:'Open Cowork investigation',exact:true}).click()
  await expect(page.getByRole('region',{name:'Workflow role'})).toContainText('App · Invoice review desk')
  await button('Back to company model').click()
  await expect(typePicker).toHaveValue('Apps')
  await expect(button('Back to model')).toBeFocused()
  await button('Back to model').click()
  await typePicker.selectOption('Agents')
  await expect(objectView.getByRole('button',{name:/Referenced agent.*Review agent/})).toBeVisible()
  await typePicker.selectOption('Skills')
  await expect(objectView.getByRole('button',{name:/Referenced skill.*Match receipts/})).toBeVisible()
  await typePicker.selectOption('Workflows')
  await expect(objectView.getByRole('button',{name:/Cowork task.*Prepare a supplier brief/})).toBeVisible()
  const coverageFilter=objectView.getByLabel('Local blueprint maps')
  await coverageFilter.selectOption('Earlier map')
  await expect(objectView).toContainText('Earlier map · 2 steps')
  await coverageFilter.selectOption('Map saved')
  await expect(objectView).toContainText('No matching processes.')
  await coverageFilter.selectOption('All maps')
  const alignment=objectView.getByLabel('Business alignment')
  await alignment.press('End')
  await expect(alignment).toHaveValue('Current target')
  await expect(objectView).toContainText('No matching processes.')
  await alignment.press('ArrowUp')
  await expect(alignment).toHaveValue('Needs review')
  await expect(objectView).toContainText('Review revision')
  await expect(objectView).not.toContainText('North Ltd')
  await checkAccess(page,'Business alignment by company process')
  await objectView.getByRole('button',{name:/Linked workflow.*Cowork investigation/}).first().click()
  await expect(objectView).toContainText('Review revision · Process owner')
  await expect(objectView).not.toContainText('Target 98')
  await expect(objectView).toContainText('Cowork · Prepare a supplier brief')
  await expect(objectView).not.toContainText('North Ltd')
  await button('Show workflow step on map').click()
  await expect(page.locator('.map-preview').getByRole('button',{name:'Locate step 2'})).toBeVisible()
  await expect(page.locator('.map-preview')).toContainText('Regional invoice review')
  await page.goBack()
  await expect(field('Search company model')).toBeVisible()
  await expect(alignment).toHaveValue('Needs review')
  await expect(objectView).toContainText('Review revision · Process owner')
  await expect(button('Back to model')).toBeFocused()
  await button('Back to model').press('Enter')
  await expect(objectView.getByRole('button',{name:/Linked workflow.*Cowork investigation/}).first()).toBeFocused()
  await page.goBack()
  await button('Unlink from process').click()
  const unlink=page.getByRole('dialog',{name:'Unlink from process?'})
  await expect(unlink).toContainText('South Ltd · Regional invoice review')
  await expect(unlink).not.toContainText('North Ltd')
  await unlink.locator('summary').click()
  await expect(unlink.getByText('Workflow · '+linkedId)).toBeVisible()
  await checkAccess(page,'Confirm local unlink')
  await page.keyboard.press('Escape')
  await expect(unlink).toHaveCount(0)
  expect(localWrites).toEqual([source.id,'local-two','local-two'])
  await button('Unlink from process').click()
  await button('Remove local link').click()
  await expect(page.getByText('No workflow linked to this process.')).toBeVisible()
  expect(localWrites).toEqual([source.id,'local-two','local-two','local-two'])
  expect(local[1].workflows).toEqual([])
  expect(local[0].workflows).toHaveLength(1)
  expect(writes).toHaveLength(2)
  console.log('Invoice collection, company context, target switch, partial deployment and fresh review passed')
  console.log('One existing Studio workflow linked locally to two company processes')

  // Use the real local API and a separate page with no Studio or portfolio fixtures.
  const reviewPage=await browser.newPage({viewport:{width:1280,height:840}})
  reviewPage.setDefaultTimeout(6000)
  const base='http://127.0.0.1:48965/api/'
  const readLocal=async path=>(await reviewPage.request.get(base+path,{failOnStatusCode:true})).json()
  const postLocal=async (path,data)=>(await reviewPage.request.post(base+path,{data,failOnStatusCode:true})).json()
  const localSource=(await readLocal('process-catalog')).find(p=>p.id===source.id)
  const design=await readLocal('blueprints/'+localSource.blueprintId)
  const external={name:'Prior supplier automation',url:local[0].workflows[0].url,blueprintVersion:design.version,
    lifecycle:'published',verification:'user-linked',linkedAt:now,context:{stepId:design.nodes[0].id,cowork:'Read invoices'}}
  const linked=await postLocal('process-catalog',{...localSource,workflows:[external]})
  const financePlan={kind:'finance',caseKey:'Invoice',category:'Accounts payable',event:'Invoice submitted',
    instance:'Sample',scope:'One legal entity',company:'NORTH'}
  await postLocal('blueprints',{...design,summary:'Review the updated invoice steps',
    nodes:design.nodes.map(n=>n.kind==='trigger'?{...n,startPlan:financePlan}:n)})
  await reviewPage.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
  await reviewPage.getByRole('button',{name:/Prior supplier automation/}).click()
  const reviewButton=reviewPage.getByRole('button',{name:'Review link for v'+(design.version+1)})
  await reviewButton.click()
  const confirmLink=reviewPage.getByRole('button',{name:'Confirm local mapping'})
  await expect(confirmLink).toBeDisabled()
  const dialogReview=reviewPage.getByRole('dialog',{name:'Review workflow link'})
  await expect(dialogReview.getByLabel('Cowork task')).toHaveValue('Read invoices')
  await dialogReview.getByLabel('Current process step').selectOption({index:3})
  await dialogReview.getByLabel('Cowork task').fill('Prepare updated invoice summary')
  await checkAccess(reviewPage,'Review a workflow on a new blueprint')
  await reviewPage.keyboard.press('Escape')
  expect((await readLocal('process-catalog')).find(p=>p.id===source.id)).toEqual(linked)
  await reviewButton.click()
  await expect(confirmLink).toBeDisabled()
  await dialogReview.getByLabel('Current process step').selectOption({index:3})
  await dialogReview.getByLabel('Cowork task').fill('Prepare updated invoice summary')
  await confirmLink.click()
  await expect(dialogReview).toHaveCount(0)
  await expect(reviewPage.getByRole('region',{name:'Workflow role'})).toContainText(design.nodes[1].label)
  const reviewed=(await readLocal('process-catalog')).find(p=>p.id===source.id)
  expect(reviewed.version).toBe(linked.version+1)
  expect(reviewed.workflows).toEqual([{...linked.workflows[0],blueprintVersion:design.version+1,lifecycle:'unknown',
    context:{stepId:design.nodes[1].id,cowork:'Prepare updated invoice summary'}}])
  console.log('Reviewed a prior workflow on the new blueprint and verified the local process revision')
  await reviewPage.route('**/api/studio/connection',r=>r.fulfill({json:status()}))
  let revision=design.version+1
  await reviewPage.route(startRoute,r=>r.fulfill({json:{checkedAt:now,kind:'finance',agents:0,financeReads:0,erpMcp:0,
    financeComparison:{version:revision,instance:'Same',category:'Same',event:'Review',company:'Different',limits:['Trigger conditions','Batch splitting']}}}))
  await reviewPage.getByRole('button',{name:'Compare workflow starts'}).click()
  const inspectFinance=reviewPage.getByRole('button',{name:'Inspect Studio definition'})
  await inspectFinance.click()
  const financeReview=reviewPage.getByRole('region',{name:'Studio definition comparison'})
  await expect(financeReview).toContainText('Process design · F&O business event · Different legal entity')
  await expect(financeReview).toContainText('Review in Studio · Trigger conditions · Batch splitting')
  await expect(financeReview).toContainText('Legal entity · Different')
  await expect(financeReview).toContainText('Event · Review')
  await checkAccess(reviewPage,'Finance event comparison')
  revision++
  await inspectFinance.click()
  await expect(financeReview).toContainText('Finance settings unavailable')
  await expect(financeReview).not.toContainText('Legal entity · Different')
  await expect(financeReview).not.toContainText('Batch splitting')
  console.log('Finance comparison distinguished a different legal entity and withheld stale settings')
  await reviewPage.goto('http://127.0.0.1:48965/?view=portfolio&section=Workflows')
  await reviewPage.getByRole('button',{name:'Plan deployment'}).click()
  const offlinePlan=reviewPage.getByRole('region',{name:'Blueprint selection'})
  await offlinePlan.getByRole('searchbox',{name:'Find a blueprint or company'}).fill('F&O business event')
  await offlinePlan.getByRole('checkbox',{name:/F&O business event/}).check()
  await expect(offlinePlan).toContainText('Workflow start · F&O business event · Design only')
  await expect(offlinePlan).toContainText('Save a separate manual revision to rehearse')
  await expect(offlinePlan.getByRole('button',{name:'Review in Studio'})).toHaveCount(0)
  await expect(offlinePlan.getByRole('button',{name:'Open process'})).toBeVisible()
  const localCheck=offlinePlan.getByRole('button',{name:'Check local designs'})
  await reviewPage.route(/\/api\/companies(?:\?include=groups)?$/,route=>route.abort('failed'),{times:1})
  await localCheck.press('Enter')
  await expect(offlinePlan).toContainText('Could not check all local designs')
  await localCheck.press('Enter')
  await expect(offlinePlan).toContainText('No further local changes found')
  await expect(offlinePlan).toContainText('Workflow start · F&O business event · Design only')
  await checkAccess(reviewPage,'Proposed start in deployment selection')
  console.log('Offline selection preserved a Finance start and explained the manual rehearsal limit')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
