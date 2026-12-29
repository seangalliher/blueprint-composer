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
    // Use the public entry point in Composer and its first-use guide.
    await page.goto(base+'/#explorer')
    await expect(page).toHaveURL(base+'/#explorer')
    await expect(page.locator('.kit input')).toHaveCount(7)
    const kit=page.locator('.kit')
    const selected=kit.locator('input:checked')
    const clear=kit.getByRole('button',{name:'Clear selection'})
    await clear.click()
    await expect(selected).toHaveCount(0)
    const pick=width<500?'app':'agent'
    await kit.locator('input[value="'+pick+'"]').check()
    const required=pick==='app'?['company']:['skill','businessSkill','company']
    await expect(selected).toHaveCount(required.length+1)
    for(const slot of required){
      const field=kit.locator('input[value="'+slot+'"]')
      await expect(field).toBeChecked()
      await expect(field).toBeDisabled()
    }
    const reviewLink=kit.getByRole('link',{name:/Download for review in Composer/})
    await expect(reviewLink).toBeVisible()
    const reviewPending=page.waitForEvent('download')
    await reviewLink.click()
    const review=await reviewPending
    expect(review.suggestedFilename()).toBe('invoice-review.json')
    await clear.click()
    await kit.locator('input[value="process"]').check()
    await expect(selected).toHaveCount(7)
    await expect(kit.locator('input[value="workflow"]')).toBeDisabled()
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
    const envelope=JSON.parse(await readFile(await review.path(),'utf8'))
    expect(envelope).toEqual({format:'composer-review-v1',selected:[pick],collection:bytes.toString('utf8')})
    await file.saveAs(join(folder,width+'-collection.json'))
    await review.saveAs(join(folder,width+'-review.json'))
    console.log(width,pick,required,hash)
    await page.context().close()
  }
}finally{await browser.close()}
