import {chromium,expect} from '@playwright/test'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
if(!process.argv[2])throw Error('Expected the generated Session.html path')
const records=[];const browser=await chromium.launch({channel:'msedge'})
try {
 for(const action of ['hint','success','stop','timeout']){
  const page=await browser.newPage({viewport:{width:390,height:844}})
  await page.clock.install()
  const external=[]
  page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())})
  await page.goto(pathToFileURL(resolve(process.argv[2])).href)
  await expect(page.locator('main')).not.toContainText('{{')
  await page.locator('#person').selectOption(['A','B','C','A'][records.length]); await page.locator('#start').click()
  await expect(page.locator('#followup')).toBeHidden()
  await page.clock.fastForward(action==='timeout'?601000:32000)
  if(action!=='timeout')await page.locator('#'+action).click()
  await page.locator('#followup summary').click()
  expect(await page.locator('#followup blockquote').first().getAttribute('id')).toBe(action==='success'?'catalogTask':'sopTask')
  await page.getByLabel('First route').selectOption('Invoice example')
  await page.locator('#block').selectOption('None')
  for(const select of await page.locator('#checks select').all())await select.selectOption('Independent')
  const download=page.waitForEvent('download',{timeout:4000})
  await page.locator('#download').click()
  const data=JSON.parse(await readFile(await (await download).path(),'utf8'))
  expect(data.installer).toMatch(/^[a-f0-9]{64}$/);records.push(data);expect(data.independentDesign).toBe(action==='success')
  expect(external).toEqual([])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  if(action==='timeout')expect(data.seconds).toBe(600)
  console.log(action,data.stop,data.seconds)
  await page.close()
 }
const page=await browser.newPage({viewport:{width:320,height:720}})
page.setDefaultTimeout(3500)
const network=[]
page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())})
await page.goto(pathToFileURL(resolve(process.argv[2])).href)

async function check(rs,match,ok=false){
 await page.locator('#files').setInputFiles(rs.map((r,i)=>({name:i+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(r))})))
 await page.locator('#summarize').click()
 await expect(page.locator('#review')).toContainText(match,{timeout:3000})
 expect(await page.locator('#export').isEnabled()).toBe(ok)
}
const [a,b,c]=records
await check([a,b],'Missing',true)
await page.locator('#files').setInputFiles([])
await expect(page.locator('#export')).toBeDisabled()
await expect(page.locator('#review')).not.toContainText('2 of 3 sessions supplied')
await check([{...a,extra:'unexpected'}],'Unexpected')
await check([{...a,observations:{...a.observations,extra:'unexpected'}}],'Check the observation')
await check([a,b,{...c,firstObstacle:'Unrecorded'}],'Incomplete evidence',true)
await check([a,a],'Duplicate')
await check([a,{...b,installer:'other'}],a.build+' study installer')
await check([{...a,independentDesign:true}],'conflicts')
await check([{...b,participant:'D'}],'Check the participant')
await check([a,b,c],'B | 32 | Useful design saved | Yes',true)
const download=page.waitForEvent('download')
await page.locator('#export').click()
const report=await readFile(await(await download).path(),'utf8')
expect(report).toContain('3 of 3 sessions supplied · 3 fully recorded · 1 independent design')
expect(report).toContain('A | 32 | First hint | No')
expect(report).toContain('C | 32 | Stopped early | No')
expect(report).toContain('Sandbox readiness · Untested')
expect(report).toContain('First route · Invoice example')
expect(report).toContain('Task observations')
expect(report).toContain('First obstacles')
expect(report).toContain('- None · 3')
expect(report).toContain('| Measure identified | 3 | 0 | 0 | 0 |')
const partial={...a,observations:{...a.observations,'Measure identified':'Assisted','Saved local copy':'Unrecorded'}}
await check([partial,{...b,observations:{...b.observations,'Measure identified':'Incomplete'}}],
  '| Measure identified | 0 | 1 | 1 | 0 |',true)
await expect(page.locator('#review')).toContainText('| Saved local copy | 1 | 0 | 0 | 1 |')
expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
expect(network).toEqual([])
console.log('Anonymous review, missing sessions, invalid data, export, narrow viewport and no external requests passed')
}finally{await browser.close()}
