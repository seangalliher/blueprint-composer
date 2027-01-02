import {expect} from '@playwright/test'

// Keep the real walkthrough database untouched. Only this page sees the large directory.
export async function verifyLargeEnterprise(browser,url){
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  try{
    const companies=Array.from({length:600},(_,i)=>{
      const n=String(i+1).padStart(3,'0')
      return {id:crypto.randomUUID(),name:'Company '+n,entity:'N'+n,version:1}
    })
    const edges=[{owner:companies[598].id,child:companies[599].id,basisPoints:10000}]
    await page.route('**/api/companies?include=groups',route=>route.fulfill({json:{companies,adoptions:[],groups:[]}}))
    await page.route('**/api/company-ownership?*',route=>route.fulfill({json:{edges}}))
    await page.route('**/api/enterprise-scope',route=>route.fulfill({json:{companies:[],direction:null}}))
    await page.goto(url)
    const models=page.getByRole('region',{name:'Company models',exact:true})
    await expect(models.locator('.home-entry')).toHaveCount(600)
    await expect(models.locator('.home-children')).toContainText('Company 600')
    await models.getByLabel('Find a company or process').fill('N600')
    await expect(models.locator('.home-entry')).toHaveCount(1)
    await expect(models).not.toContainText('Company 599')
    await page.getByRole('button',{name:'Enterprise',exact:true}).click()
    const tree=page.locator('.desk-tree')
    const search=tree.getByLabel('Find in enterprise')
    const last=tree.getByRole('button',{name:'Company 600',exact:true})
    const canvas=page.locator('.ownership-canvas')
    const card=canvas.locator('.owner-group button[aria-pressed=true]')
    await expect(canvas).toContainText('Current ownership')
    await search.fill('n600')
    await expect(tree.locator('[data-model-item^="peer:"]')).toHaveCount(2)
    await expect(tree.getByRole('button',{name:'Company 599',exact:true})).toBeVisible()
    await last.press('Space')
    await expect(last).toBeFocused()
    await expect(last).toHaveAttribute('aria-current','true')
    await expect(card).toContainText('N600')
    await expect(card).toBeInViewport({ratio:0.95})
    await expect(page.locator('.desk-overview h2')).toHaveText('Company 600')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const list=canvas.getByRole('button',{name:'List',exact:true})
    await expect(list).toBeInViewport()
    await list.click()
    await expect(card).toBeInViewport({ratio:0.95})
    await canvas.locator('.owner-group button').first().click()
    await expect(tree.locator('[aria-current=true]')).toHaveText('Company 001')
    await expect(tree.locator('[aria-current=true]')).toBeInViewport()
    await last.click()
    await expect(card).toContainText('N600')
    await expect(card).toBeInViewport({ratio:0.95})
    await canvas.locator('.owner-group button').first().scrollIntoViewIfNeeded()
    await expect(card).not.toBeInViewport()
    await last.click()
    await expect(card).toBeInViewport({ratio:0.95})
    await page.setViewportSize({width:820,height:780})
    await canvas.getByRole('button',{name:'Hierarchy'}).click()
    await expect(card).toBeInViewport({ratio:0.95})
    await expect(canvas.getByRole('button',{name:'Hierarchy'})).toBeInViewport()
    await page.setViewportSize({width:390,height:780})
    const fold=tree.getByRole('button',{name:'Collapse Company 599',exact:true})
    await expect(fold.locator('svg')).toBeVisible()
    await fold.click()
    await expect(last).toBeHidden()
    await expect(card).toContainText('N600')
    await tree.getByRole('button',{name:'Expand Company 599',exact:true}).click()
    await expect(last).toHaveAttribute('aria-current','true')
    await expect(page.locator('.desk-overview h2')).toHaveText('Company 600')
    console.log('600-company selection, code search, reverse navigation and view switches passed')
  }finally{
    await page.close()
  }
}

// A saved floor is selectable before the company has any process rooms.
export async function verifyPlannedAreas(page,areas){
  const tree=page.locator('.explorer-model')
  const canvas=page.locator('.desk-canvas')
  const details=page.getByRole('region',{name:'Selected design'})
  for(const area of areas){
    const row=tree.locator('[data-model-item="area:'+area+'"]')
    await row.press('Enter')
    await expect(row).toHaveAttribute('aria-current','true')
    await expect(canvas).toHaveAttribute('data-focus-item','area:'+area)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(details.getByRole('heading',{level:2})).toHaveText(area)
    await expect(details.getByRole('button',{name:'Add a process'})).toBeVisible()
    await expect(details.getByRole('button',{name:'Review planned settings'})).toBeVisible()
    await expect(canvas).not.toContainText('Review planned settings')
    await expect(page.getByRole('group',{name:'Business area lifecycle'})).toBeVisible()
  }
  await tree.locator('[data-model-item="company"]').press('Enter')
  await expect(page.getByRole('group',{name:'Company lifecycle'})).toBeVisible()
}

// Compare the rendered interiors to the saved model before the invoice was added.
export async function verifySolidFloors(page,savedAreas){
  const scene=page.locator('.company-cutaway')
  const labels=savedAreas.map((area,i)=>
    'Floor '+(i+1)+' · '+area+(area==='Source to pay'?'':' · No processes yet'))
  await expect(scene.locator('.scene-floors button')).toHaveText(labels)
  await expect(scene.locator('canvas')).toHaveAttribute('data-solid-floors',savedAreas.map((_,i)=>i+1).join(','))
}

// Run in the disposable Core Finance company after adopting its invoice process.
export async function verifyTree(page,shot){
  const tree=page.locator('.explorer-model')
  const canvas=page.locator('.desk-canvas')
  const selected=tree.locator('[aria-current=true]')
  const title=page.locator('.desk-body > section:not(.desk-tree) > h2').first()
  const button=name=>page.getByRole('button',{name,exact:true})
  const seen=new Set()
  const initial=page.url()
  async function check(row,name){
    await expect(tree).toBeVisible()
    await expect(page.locator('dialog[open],[aria-modal=true]:visible')).toHaveCount(0)
    await expect(selected).toHaveCount(1)
    await expect(row).toHaveAttribute('aria-current','true')
    await expect(title).toHaveText(name)
    const details=page.locator('.desk-body > section:not(.desk-tree)')
    await expect(details.locator('button:visible:enabled, [role=status]:visible').first(),name+' needs an action or an explanation').toBeVisible()
    if((await row.getAttribute('data-model-item')).startsWith('process:')){
      await expect(details.getByRole('button',{name:/^(Full model|Finance configuration)$/})).toHaveCount(0)
    }
    await expect(canvas.locator('.desk-path > :last-child')).toHaveText(name)
    await expect(canvas).toHaveAttribute('data-focus-item',await row.getAttribute('data-model-item'))
    expect(new URL(page.url()).pathname).toBe(new URL(initial).pathname)
  }
  const roots=tree.locator(':scope > .model-branch > div[id] > .model-branch > .model-line [data-model-item] span')
  await expect(roots).toHaveText(['Strategy','Objectives and OKRs','Business capabilities','Business processes','People and agents','Workflows, apps and skills','Core business systems','Performance and outcomes'])
  await expect(tree.getByRole('group',{name:'Group company tree by'})).toHaveCount(0)
  const rows=tree.locator('[data-model-item]')
  const count=await rows.count()
  for(let i=0;i<count;i++){
    const row=rows.nth(i)
    const name=await row.locator('span').textContent()
    const key=await row.getAttribute('data-model-item')
    expect(key).toBeTruthy()
    await expect(row).toBeVisible()
    await row.click()
    await check(row,name)
    seen.add(key)
    if(key==='strategy'||key==='goals'){
      const goals=canvas.getByRole('region',{name:'Company goals'})
      await expect(goals).toContainText(key==='strategy'?'What should Summit Components achieve?':'No objectives yet')
      await expect(goals.getByRole('button',{name:'Set company goals'})).toBeVisible()
      await shot('Tree-'+key)
    }
    if(key==='performance'){
      await expect(canvas).toContainText('No results yet')
      await shot('Tree-performance')
    }
    if(key==='processes'){
      await expect(canvas.locator('.company-map')).toContainText('Invoice exception triage')
      await shot('Tree-process-map')
    }
    if(key==='capabilities')await expect(canvas).toContainText('No capabilities defined yet')
    if(key==='core'||key==='finance'){
      await expect(canvas.locator('.scene-floors [data-selected=true]')).toHaveText([
        'Floor 1 · Record to report · No processes yet','Floor 2 · Source to pay'])
    }
    if(key==='area:Record to report'){
      await expect(canvas.locator('.scene-floors button')).toHaveText(['Floor 1 · Record to report · No processes yet'])
      await expect(canvas.locator('.room-grid')).toHaveCount(0)
      if(process.argv.includes('--require-3d'))await expect(canvas.locator('.company-cutaway canvas')).toHaveAttribute('data-solid-floors','1',{timeout:15000})
      await expect(button('Add a process')).toBeInViewport()
      await expect(page.getByRole('region',{name:'Selected design'}).getByRole('button',{name:'Review planned settings'})).toBeVisible()
      await expect(canvas).not.toContainText('Review planned settings')
      await shot('Tree-empty-area')
      await button('Add a process').click()
      await expect(page.getByLabel('Find a blueprint')).toHaveValue('Record to report')
      await expect(page.locator('.desk-bar h1')).toHaveText('Summit Components')
      await expect(page.locator('.desk-tool')).toContainText('review it for Summit Components')
      await expect(row).toHaveAttribute('data-model-item',key)
      await expect(row).toHaveAttribute('aria-current','true')
      await row.click()
      await check(row,name)
    }
    const arrow=row.locator('..').locator('.model-arrow')
    if(await arrow.count()){
      if(await arrow.getAttribute('aria-expanded')==='true')await arrow.click()
      await check(row,name)
      await arrow.press('Enter')
      await expect(arrow).toHaveAttribute('aria-expanded','true')
      await check(row,name)
    }
    if(key==='type:Workflows')await expect(row.locator('small')).toHaveText('1 design')
    if(key==='type:People'){
      const people=row.locator('../..')
      await expect(people).toContainText('AP lead')
      await expect(people).not.toContainText('AP owner reviews proposed resolution')
      await shot('Tree-people')
    }
    if(key==='area:Source to pay'){
      await expect(canvas.locator('.scene-floors [data-selected=true]')).toContainText('Source to pay')
      await shot('Tree-floor')
    }
    if(key==='finance'){
      await expect(page.locator('.desk-overview')).toContainText('GL · Chart of accounts')
      await expect(page.locator('.desk-overview')).toContainText('Invoice tolerance')
      await shot('Tree-system')
    }
    if(key.startsWith('outcome:'))await shot('Tree-outcome')
    const views=canvas.getByRole('group',{name:'Process view'})
    for(const view of ['Hierarchy','Process map','3D Explorer']){
      await views.getByRole('button',{name:view,exact:true}).click()
      await check(row,name)
      if(key==='area:Source to pay' && view!=='Process map'){
        await expect(canvas.getByRole('heading',{level:2,name:'Business areas and processes'})).toHaveCount(1)
        await expect(canvas.locator('.desk-plan h3, .company-cutaway h3')).toContainText('Source to pay')
      }
    }
    if(key.startsWith('process:') || key==='company' || key.startsWith('area:')){
      const headings={
        Simulate:key.startsWith('process:')?'What changes each month?':'Choose a process to compare',
        Deploy:'Deployment scope',
        Operate:'No results yet',
        Improve:key.startsWith('process:')?'Where could this process improve?':'Choose a process to review',
      }
      const scope=key==='company'?'Company':key.startsWith('area:')?'Business area':'Process'
      for(const stage of ['Simulate','Deploy','Operate','Improve','Design']){
        await page.getByRole('group',{name:scope+' lifecycle'}).getByRole('button',{name:stage,exact:true}).click()
        await check(row,name)
        const content=canvas.locator('[data-stage-content]')
        if(stage==='Design'){
          await expect(content).toHaveCount(0)
          continue
        }
        await expect(content.locator('h2').first()).toHaveText(headings[stage])
        if(key==='area:Record to report'){
          await expect(content).toContainText('No processes yet')
          await expect(content).not.toContainText('Invoice exception triage')
        }else await expect(content).toContainText('Invoice exception triage')
      }
    }
    if(key.startsWith('process:')){
      await button('Workflow').click()
      await check(row,name)
      await button('3D Explorer').click()
    }
  }
  for(const key of ['company','strategy','goals','capabilities','processes','area:Source to pay','core','finance','performance','type:Agents','participants','tools'])expect(seen.has(key),key).toBe(true)
  for(const prefix of ['process:','object:','outcome:'])expect([...seen].some(k=>k.startsWith(prefix)),prefix).toBe(true)
  await tree.locator('[data-model-item="area:Source to pay"]').click()
  await page.getByRole('group',{name:'Business area lifecycle'}).getByRole('button',{name:'Simulate'}).click()
  await canvas.getByRole('button',{name:'Invoice exception triage',exact:true}).click()
  await expect(canvas.getByRole('region',{name:'Process simulation'})).toBeVisible()
  await expect(page.getByRole('group',{name:'Process lifecycle'}).getByRole('button',{name:'Simulate'})).toHaveAttribute('aria-pressed','true')
  await check(tree.locator('[data-model-item^="process:"]').first(),'Invoice exception triage')
  await tree.locator('[data-model-item=company]').click()
  await canvas.locator('.room-grid button').filter({hasText:'Invoice exception triage'}).first().click()
  const invoice=tree.locator('[data-model-item^="process:"]').first()
  await check(invoice,'Invoice exception triage')
  await expect(invoice).toBeVisible()
  await button('Collapse Source to pay').click()
  await expect(invoice).toBeHidden()
  await canvas.locator('.room-grid button').filter({hasText:'Invoice exception triage'}).first().click()
  await check(invoice,'Invoice exception triage')
  await expect(invoice).toBeVisible()
  await shot('Tree-room')

  const search=page.getByRole('searchbox',{name:'Find a process in this model'})
  await search.fill('absent-from-this-company')
  await expect(canvas).toContainText('No matches in this view')
  const outcome=tree.locator('[data-model-item^="outcome:"]').first()
  await outcome.click()
  await check(outcome,'Invoice exception triage')
  await expect(search).toHaveValue('')
  await expect(canvas.locator('.room-grid [aria-pressed=true]')).toContainText('Invoice exception triage')
  await shot('Tree-outcome')
  const tool=page.locator('.desk-tool')
  const company=page.locator('.desk-bar h1')
  const withinCompany=async()=>{
    await expect(tree).toBeVisible()
    await expect(company).toHaveText('Summit Components')
    await expect(page.locator('.pf > aside')).toBeHidden()
    await expect(tool).toBeVisible()
  }
  await button('View outcomes').click()
  await withinCompany()
  await expect(tool).toContainText('Minutes per review')
  await button('Back to model').click()
  await check(outcome,'Invoice exception triage')
  await page.locator('.desk-tree footer').getByRole('button',{name:'Settings'}).click()
  await withinCompany()
  await expect(tool.getByRole('button',{name:'Appearance'})).toBeVisible()
  await tool.getByRole('button',{name:'Diagnostics'}).click()
  await withinCompany()
  await expect(tool).toContainText('Workspace diagnostics')
  await button('Up to enterprise').click()
  await expect(canvas.locator('.ownership-canvas [aria-pressed=true] strong')).toHaveText('Summit Components')
  await expect(company).toHaveText('Entire enterprise')
  await button('Open company').click()
  await expect(company).toHaveText('Summit Components')
  await page.locator('.desk-tree footer').getByRole('button',{name:'Blueprint Library'}).click()
  await withinCompany()
  await expect(tool).toContainText('Blueprint Library')
  await expect(tool.getByRole('button',{name:'Blueprint process map'})).toBeVisible()
  await withinCompany()
  await tool.getByRole('button',{name:'Add a shared process to a company'}).click()
  await withinCompany()
  await expect(tool).toContainText('Shared processes')
  await invoice.click()
  await check(invoice,'Invoice exception triage')
  const workflows=tree.locator('[data-model-item="type:Workflows"]')
  if(!await workflows.isVisible())await button('Expand Workflows, apps and skills').click()
  await workflows.click()
  await button('Review workflows').click()
  await withinCompany()
  await expect(tool).toContainText('Workflow inventory')
  await expect(tool).toContainText('0 workflow links')
  await invoice.click()
  await check(invoice,'Invoice exception triage')
  console.log('Tree selection, disclosure, view and stage round trip passed for',seen.size,'distinct items')
}
