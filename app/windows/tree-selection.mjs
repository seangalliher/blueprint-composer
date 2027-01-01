import {expect} from '@playwright/test'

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
    await expect(canvas.locator('.desk-path > :last-child')).toHaveText(name)
    await expect(canvas).toHaveAttribute('data-focus-item',await row.getAttribute('data-model-item'))
    expect(new URL(page.url()).pathname).toBe(new URL(initial).pathname)
  }
  for(const mode of ['Business area','Object type']){
    await button(mode).click()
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
      const arrow=row.locator('..').locator('.model-arrow')
      if(await arrow.count()){
        if(await arrow.getAttribute('aria-expanded')==='true')await arrow.click()
        await check(row,name)
        await arrow.press('Enter')
        await expect(arrow).toHaveAttribute('aria-expanded','true')
        await check(row,name)
      }
      if(key==='area:Source to pay'){
        await expect(canvas.locator('.scene-floors [data-selected=true]')).toContainText('Source to pay')
        await shot('Tree-floor')
      }
      if(key==='finance')await shot('Tree-system')
      if(key.startsWith('outcome:'))await shot('Tree-outcome')
      const enterprise=key==='enterprise' || key.startsWith('peer:')
      const views=canvas.getByRole('group',{name:enterprise?'Enterprise view':'Process view'})
      if(enterprise)await expect(canvas.locator('.ownership-canvas [aria-pressed=true] strong')).toHaveText(key.startsWith('peer:')?name:'Summit Components')
      for(const view of enterprise?['List','Hierarchy']:['Hierarchy','Process map','3D Explorer']){
        await views.getByRole('button',{name:view,exact:true}).click()
        await check(row,name)
      }
      if(key.startsWith('process:')){
        for(const stage of ['Simulate','Deploy','Operate','Improve','Design']){
          await page.getByRole('group',{name:'Process lifecycle'}).getByRole('button',{name:stage,exact:true}).click()
          await check(row,name)
        }
        await button('Workflow').click()
        await check(row,name)
        await button('3D Explorer').click()
      }
    }
  }
  for(const key of ['enterprise','strategy','goals','capabilities','processes','area:Source to pay','core','finance','performance','type:Agents','setting:ledger','setting:tolerance'])expect(seen.has(key),key).toBe(true)
  for(const prefix of ['process:','object:','outcome:'])expect([...seen].some(k=>k.startsWith(prefix)),prefix).toBe(true)
  await button('Business area').click()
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
  await tree.locator('[data-model-item=enterprise]').click()
  await expect(canvas.locator('.ownership-canvas')).toBeVisible()
  await page.locator('.desk-tree footer').getByRole('button',{name:'Blueprint Library'}).click()
  await withinCompany()
  await expect(tool).toContainText('Blueprint Library')
  await tool.getByRole('button',{name:'Add a shared process to a company'}).click()
  await withinCompany()
  await expect(tool).toContainText('Shared processes')
  await invoice.click()
  await check(invoice,'Invoice exception triage')
  console.log('Tree selection, disclosure, view and stage round trip passed for',seen.size,'distinct items')
}
