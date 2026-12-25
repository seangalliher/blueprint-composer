// Explicit signed-out check. Keep network access out of normal installer tests.
import { chromium, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const browser=await chromium.launch({channel:'msedge'})
const base='https://composerblueprints.com'
const folder=join('build','public-collection')
await mkdir(folder,{recursive:true})
try{
  for(const width of [1280,390]){
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<500,isMobile:width<500})
    await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort())
    await page.goto(base+'/')
    const explorer=page.locator('a[href="#explorer"]:visible').first()
    await explorer.click({timeout:10000})
    await expect(page).toHaveURL(base+'/#explorer')
    await expect(page.locator('.kit input')).toHaveCount(7)
    const app=page.locator('.kit input[value="app"]')
    if(!await app.isChecked())await app.check()
    await expect(page.locator('.kit input[value="process"]')).toBeChecked()
    await expect(page.locator('.kit input[value="workflow"]')).toBeChecked()
    const link=page.getByRole('link',{name:/Download complete collection/})
    await expect(link).toHaveAttribute('href','/library/vendor-invoice-exceptions/collection.json')
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    const pending=page.waitForEvent('download')
    await link.click()
    const file=await pending
    expect(file.suggestedFilename()).toBe('collection.json')
    const bytes=await readFile(await file.path())
    const hash=createHash('sha256').update(bytes).digest('hex')
    expect(hash).toBe('9e6e9325e40498b7d308162d19ed01c62cfad9e915dc16cf082338da5dc1545c')
    await file.saveAs(join(folder,width+'-collection.json'))
    console.log(width,hash)
    await page.context().close()
  }
}finally{await browser.close()}
