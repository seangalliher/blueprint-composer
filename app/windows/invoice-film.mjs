// Run from app. Record only a temporary, signed-out Windows workspace.
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'

const root = join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current')
const {commit,version} = JSON.parse(readFileSync(join(root,'composer.build.json'),'utf8'))
const file = join('build','public-collection','390-collection.json')
const digest = createHash('sha256').update(readFileSync(file)).digest('hex')
expect(digest).toBe('9e6e9325e40498b7d308162d19ed01c62cfad9e915dc16cf082338da5dc1545c')
const out = join('build','walkthrough-'+commit.slice(0,7)+'-'+Date.now())
mkdirSync(out)
console.log(out)
const workspace = mkdtempSync(join(tmpdir(),'composer-film-'))
const port = 48986
const base = 'http://127.0.0.1:'+port
const server = spawn(join(root,'runtime','node.exe'),['dist-server/index.js'],{
  cwd:join(root,'app'),env:{
    SYSTEMROOT:process.env.SYSTEMROOT, USERPROFILE:process.env.USERPROFILE,
    LOCALAPPDATA:workspace, PORT:String(port), PBC_DESKTOP:'1', PBC_DEV_ORIGINS:'',
    PBC_DATA_DIR:join(workspace,'data'),
  },
})
let browser
try {
  const startup = AbortSignal.timeout(20000)
  await Promise.race([once(server.stdout,'data',{signal:startup}),once(server,'exit',{signal:startup}).then(()=>{throw Error('Startup failed')})])
  const size = {width:800,height:700}
  browser = await chromium.launch({channel:'msedge'})
  const page = await browser.newPage({viewport:size, colorScheme:'light'})
  const errors = []
  page.on('pageerror',()=>errors.push('page error'))
  await page.route('**/*',route=>route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
  page.setDefaultTimeout(10000)
  const button=name=>page.getByRole('button',{name,exact:true})
  const field=name=>page.getByLabel(name,{exact:true})
  const shot=async(name,action)=>{
    await page.evaluate(async()=>{await document.fonts.ready})
    await pause(300)
    await page.screencast.start({path:join(out,name+'.webm'),size,quality:95,fps:25})
    await pause(450)
    await action()
    await pause(1300)
    await page.screenshot({path:join(out,name+'.png')})
    await page.screencast.stop()
  }
  await page.goto(base+'/?view=portfolio')
  await button('Blueprint library').click()
  await page.locator('input[type=file]').setInputFiles(file)
  await expect(page.getByText(/Exact match to the public invoice collection/)).toBeVisible()
  const options=page.locator('summary').filter({hasText:'Make it yours'})
  await options.click()
  await options.evaluate(el=>el.scrollIntoView({block:'start'}))
  await shot('design',async()=>{
    await field('Reviewer role').fill('')
    await field('Reviewer role').pressSequentially('Regional controller',{delay:65})
    await button('Update preview').click()
    await expect(options).toContainText('Regional controller')
  })
  await button('Try a sample case').click()
  await button('Walk through this case').click()
  const guide=page.getByRole('dialog',{name:'Short delivery'})
  const next=guide.getByRole('button',{name:/Next checkpoint/})
  for(const kind of ['rule','agent','approval']) await shot(kind,async()=>{
    await next.click()
    await expect(guide.locator('.lane-card[aria-pressed=true]')).toHaveAttribute('data-kind',kind)
  })
  await expect(guide).toContainText('Regional controller reviews')
  await page.keyboard.press('Escape')
  await button('Go to save options').click()
  await field('Local owner role').fill('Finance')
  await page.getByRole('checkbox').check()
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/packs/import') && r.request().method()==='POST'),
    button('Add to my library').click(),
  ])
  expect(response.status()).toBe(201)
  expect(await response.json()).toMatchObject({persisted:true,replayed:false,externalCalls:0})
  await expect(page.locator('main.drawing-room')).toBeVisible()
  await shot('map',()=>pause(1000))
  expect(errors).toEqual([])
  writeFileSync(join(out,'evidence.json'),JSON.stringify({version,commit,digest,size,scope:'Local synthetic rehearsal only. No Studio or ERP run.'},null,2))
} finally {
  await browser?.close()
  if(server.exitCode===null) {
    server.stdin.end()
    await once(server,'exit',{signal:AbortSignal.timeout(12000)})
  }
  rmSync(workspace,{recursive:true,force:true})
}
