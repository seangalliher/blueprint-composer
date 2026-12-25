// Run after npm run build. Only a disposable local workspace is used.
import { checkAccess } from './accessibility-check.mjs'
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'company-browser-'))
const app=spawn(process.execPath,['dist-server/index.js'],{env:{
  SYSTEMROOT:process.env.SYSTEMROOT,USERPROFILE:process.env.USERPROFILE,LOCALAPPDATA:process.env.LOCALAPPDATA,
  PORT:'48972',PBC_DESKTOP:'1',PBC_DATA_DIR:dir,PBC_DEV_ORIGINS:''
}})
app.stderr.pipe(process.stderr)
let browser
try {
  await Promise.race([once(app.stdout,'data'),once(app,'exit').then(()=>{throw Error('Startup failed')})])
  browser=await chromium.launch({channel:'msedge'})
  const page=await browser.newPage({viewport:{width:1280,height:840}})
  page.setDefaultTimeout(4000)
  page.on('pageerror',e=>console.error(e.message))
  page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url())})
  const button=name=>page.getByRole('button',{name,exact:true})
  const field=name=>page.getByLabel(name,{exact:true})
  const add=async name=>{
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
  for(const name of ['Parent','Joint venture']){
    await add(name)
    await button('Use shared process').click()
    await field('Process owner').fill(name+' finance')
    await field('Reviewer role').fill(name+' lead')
    await field('What changes').fill(name+' policy')
    await button('Create company draft').click()
    await expect(page.locator('.company-context').getByText(name+' policy')).toBeVisible()
    await expect(field('Company').locator('option:checked')).toHaveText(name)
  }
  await button('Customize for company').click()
  await field('Process owner').fill('Partner AP')
  await button('Save changes').click()
  await expect(page.getByText(/Partner AP · 0 workflows/)).toBeVisible()
  await button('View shared process').click()
  await expect(page.getByText('Compare companies (2)')).toBeVisible()
  await page.getByText('Compare designs side by side').click()
  const diff=page.locator('.company-differences')
  await expect(diff.getByRole('combobox',{name:'First design'}).locator('option:checked')).toHaveText('Shared design')
  await diff.getByRole('combobox',{name:'First design'}).selectOption({label:'Parent'})
  await diff.getByRole('combobox',{name:'Second design'}).selectOption({label:'Joint venture'})
  await expect(diff.getByText('Partner AP',{exact:true})).toBeVisible()
  await expect(diff.getByText('Parent finance',{exact:true})).toBeVisible()
  await expect(diff.getByText('Joint venture policy',{exact:true})).toBeVisible()
  await expect(diff.getByText(/matching steps/)).toBeVisible()
  await checkAccess(page,'Compare company variations')
  await diff.getByRole('combobox',{name:'First design'}).selectOption({label:'Joint venture'})
  await expect(diff.getByRole('combobox',{name:'Second design'}).locator('option:checked')).toHaveText('Parent')
  await page.reload()
  await button('Open blueprint').click()
  await field('Switch process').selectOption({index:1})
  await expect(page.locator('.sheet-title small')).toContainText(/Parent|Joint venture|Shared/)
  await button('Portfolio').click()
  await field('Company').selectOption({label:'Parent'})
  await expect(page.getByText(/Parent finance/)).toBeVisible()
  await expect(page.getByText(/Partner AP/)).toHaveCount(0)
  await field('Company').selectOption({label:'Joint venture'})
  await expect(page.getByText(/Partner AP/)).toBeVisible()
  await page.setViewportSize({width:780,height:700})
  await expect(page.locator('body')).toBeVisible()
  expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true)
  console.log('Two companies, adoption, edit, comparison and reload passed.')
} finally {
  await browser?.close()
  if(app.exitCode===null){app.stdin.end();await once(app,'exit')}
  rmSync(dir,{recursive:true,force:true})
}
