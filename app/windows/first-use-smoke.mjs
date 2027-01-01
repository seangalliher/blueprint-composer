import {chromium,expect} from '@playwright/test'
import {pathToFileURL} from 'node:url'
import {resolve,dirname} from 'node:path'
import {readFile} from 'node:fs/promises'
if(!process.argv[2]||!process.argv[3])throw Error('Expected Session.html and the reviewed installer path')
const setupPath=resolve(process.argv[3])
const meta=JSON.parse(await readFile(resolve(dirname(setupPath),'composer.build.json'),'utf8'))
const buildLabel=(meta.commit==='cae92cb876870be0abb7bf686e6f0335a61fd069'?'Blueprint Composer ':'Company Composer ')+meta.version+' · Windows x64 · Unsigned · GitHub run '+meta.runId+
 ' · Attempt '+meta.attempt+' · Commit '+meta.commit
const records=[];const browser=await chromium.launch({channel:'msedge'})
try {
 for(const action of ['hint','success','stop','timeout']){
  const page=await browser.newPage({viewport:{width:390,height:844}})
  await page.context().setOffline(true)
  await page.clock.install()
  const external=[]
  page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())})
  await page.goto(pathToFileURL(resolve(process.argv[2])).href)
  await expect(page.locator('main')).not.toContainText('{{')
  await expect(page.locator('#audit')).toHaveText(/^Production npm and Cargo audits passed on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\. Recheck before a new session\. This offline page checks the file only\.$/)
  const setup=page.getByLabel('Windows installer')
  const start=page.locator('#start')
  await expect(start).toBeDisabled()
  await setup.setInputFiles(setupPath)
  await expect(start).toBeEnabled({timeout:15000})
  if(action==='hint'){
   await setup.setInputFiles(process.argv[4]?resolve(process.argv[4]):{
    name:'ProcessBlueprintComposer-0.1.0-alpha.34-win-x64.exe',mimeType:'application/octet-stream',buffer:Buffer.from('different build'),
   })
   await expect(page.locator('#identity')).toContainText('Different installer',{timeout:15000})
   await expect(start).toBeDisabled()
   await setup.setInputFiles([])
   await expect(start).toBeDisabled()
   await setup.setInputFiles(setupPath)
   await expect(start).toBeEnabled({timeout:15000})
  }
  await page.locator('#person').selectOption(['A','B','C','A'][records.length]); await page.locator('#start').click()
  await expect(setup).toBeDisabled()
  await expect(page.locator('#followup')).toBeHidden()
  await expect(page.locator('#running')).toBeHidden()
  await page.clock.fastForward(action==='timeout'?601000:32000)
  if(action!=='timeout')await page.locator('#'+action).click()
  await page.locator('#followup > summary').click()
  expect(await page.locator('#followup blockquote').first().getAttribute('id')).toBe(action==='success'?'catalogTask':'sopTask')
  await expect(page.locator('#extra h4').first()).toHaveText(action==='success'?'Catalog':'Procedure')
  await expect(page.locator('#sandboxNote blockquote')).toContainText('Stop before creating or running')
  await expect(page.locator('#followup > blockquote')).toHaveCount(2)
  await page.getByLabel('First route').selectOption('Invoice example')
  await page.locator('#block').selectOption('None')
  if(action==='success'){
   for(const select of await page.locator('#extra select').all()){
    const name=await select.getAttribute('data-field')
    if(/^(Catalog|SOP) · /.test(name))await select.selectOption(name==='Catalog · added the invoice reference check'?'Assisted':'Independent')
   }
   await page.getByLabel('Task order').selectOption('Catalog first')
   await page.getByText('New company and first workflow · offline').press('Enter')
   const core=page.getByRole('group',{name:'Core Finance observations'})
   await expect(core.getByRole('combobox')).toHaveCount(9)
   for(const select of await core.getByRole('combobox').all())await select.selectOption({index:1})
   const company=page.getByText('Two companies · local follow-up',{exact:true})
   await company.focus()
   await page.keyboard.press('Enter')
   const usual=page.getByRole('group',{name:'Usual controls'})
   const zoom=page.getByRole('group',{name:'Keyboard at 200%'})
   for(const select of await usual.getByRole('combobox').all())await select.selectOption({index:1})
   await usual.getByLabel('Wrong company').selectOption('Yes')
   await zoom.getByLabel('Thought the draft was live').selectOption('Yes')
   await zoom.getByLabel('Wrong company').selectOption('Unclear')
  }
  if(action==='timeout'){
   for(const [name,value] of Object.entries({'Setup guide':'Stayed closed','Sandbox readiness':'Blocked',
    'Confirmed work account and sandbox':'Independent','Explained capacity and access limits':'Assisted',
    'First failed or unknown check':'Maker access','First readiness obstacle':'Permissions'})){
    await page.getByRole('combobox',{name,exact:true}).selectOption(value,{timeout:3000})
   }
  }
  for(const select of await page.locator('#checks select').all())await select.selectOption('Independent')
  const details=page.getByLabel('Build details',{exact:true})
  const match=page.getByRole('button',{name:'Check running build'})
  await expect(page.locator('#download')).toBeDisabled()
  await match.click()
  await expect(page.locator('#download')).toBeDisabled()
  await page.getByRole('button',{name:'Unable to confirm'}).click()
  await expect(page.locator('#result')).toContainText('unconfirmed')
  const capture=async()=>{
   const pending=page.waitForEvent('download',{timeout:4000})
   await page.locator('#download').click()
   return JSON.parse(await readFile(await (await pending).path(),'utf8'))
  }
  expect((await capture()).runningBuild).toBe('Unavailable')
  for(const wrong of [buildLabel+' private text',buildLabel.slice(0,-1),buildLabel.replace('Attempt ','Attempt 9'),buildLabel.replace('run ','run 9')]){
   await details.fill(wrong)
   await expect(page.locator('#download')).toBeDisabled()
   await match.click()
   await expect(details).toHaveValue('')
   await expect(page.locator('#result')).toContainText('Different build')
  }
  const mismatch=await capture()
  expect(mismatch.runningBuild).toBe('Mismatch')
  expect(mismatch.independentDesign).toBe(false)
  expect(JSON.stringify(mismatch)).not.toContain('GitHub run')
  await details.fill(buildLabel)
  await expect(page.locator('#download')).toBeDisabled()
  await match.click()
  await expect(details).toHaveValue('')
  await expect(page.locator('#result')).toContainText('details match')
  const download=page.waitForEvent('download',{timeout:4000})
  await page.locator('#download').click()
  const data=JSON.parse(await readFile(await (await download).path(),'utf8'))
  expect(JSON.stringify(data)).not.toContain('.exe')
  expect(data.installer).toBe(await page.locator('code').first().textContent());records.push(data);expect(data.independentDesign).toBe(action==='success')
  expect(external).toEqual([])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  if(action==='timeout')expect(data.seconds).toBe(600)
  console.log(action,data.stop,data.seconds)
  await page.close()
 }
const page=await browser.newPage({viewport:{width:320,height:720}})
await page.context().setOffline(true)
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
const [a,b,c,timeout]=records
await check([timeout],'First failed or unknown check · Maker access',true)
await expect(page.locator('#review')).toContainText('1 attempted · 0 untested')
await expect(page.locator('#review')).toContainText('Independent readiness with all supporting observations · 0')
await expect(page.locator('#review')).toContainText('Setup guide · Stayed closed')
await check([a,b],'Missing',true)
await page.locator('#files').setInputFiles([])
await expect(page.locator('#export')).toBeDisabled()
await expect(page.locator('#review')).not.toContainText('2 of 3 sessions supplied')
await check([{...a,extra:'unexpected'}],'Unexpected')
await check([{...a,observations:{...a.observations,extra:'unexpected'}}],'Check the observation')
await check([a,b,{...c,firstObstacle:'Unrecorded'}],'Incomplete evidence',true)
await check([a,a],'Duplicate')
await check([{...b,runningBuild:'other'}],'Invalid running build')
const legacy={...b}
delete legacy.runningBuild
for(const row of [legacy,{...b,runningBuild:'Mismatch',independentDesign:false},{...b,runningBuild:'Unavailable',independentDesign:false}]){
 await check([a,row,c],'2 complete local records · 0 independent designs',true)
 await expect(page.locator('#review')).toContainText('Running build matched · 2 of 3')
 await expect(page.locator('#review')).toContainText('B | 32 | Useful design saved | Excluded')
 await expect(page.locator('#review')).toContainText('| SOP | 0 | 0 | 0 | 0 | 2 |')
}
await check([{...b,runningBuild:'Mismatch'}],'conflicts')
await check([legacy],'Not checked in earlier form',true)
await expect(page.locator('#review')).toContainText('Running build matched · 0 of 3')
await check([a,{...b,installer:'other'}],a.build+' study installer')
await check([{...a,independentDesign:true}],'conflicts')
await check([{...b,participant:'D'}],'Check the participant')
await check([a,b,c],'B | 32 | Useful design saved | Yes',true)
const download=page.waitForEvent('download')
await page.locator('#export').click()
const report=await readFile(await(await download).path(),'utf8')
expect(report).toContain('3 of 3 sessions supplied · 3 complete local records · 1 independent design')
expect(report).toContain('A | 32 | First hint | No')
expect(report).toContain('C | 32 | Stopped early | No')
expect(report).toContain('Sandbox readiness · Untested')
expect(report).toContain('No sandbox readiness evidence.')
const ready={...b,additional:{...b.additional,'Sandbox readiness':'Ready without help',
 'Setup guide':'Stayed closed','Confirmed work account and sandbox':'Independent',
 'Explained capacity and access limits':'Independent','First readiness obstacle':'None','First failed or unknown check':'None'}}
const blocked={...a,additional:{...a.additional,'Sandbox readiness':'Blocked','First failed or unknown check':'Capacity','Profile recovery':'Recovered'}}
const independent='Independent readiness with all supporting observations · '
await check([ready,blocked,c],independent+'1',true)
await expect(page.locator('#review')).toContainText('2 attempted · 1 untested')
await expect(page.locator('#review')).toContainText('1 recovered · 0 blocked')
for(const change of [{'Setup guide':'Consulted'},{'Confirmed work account and sandbox':'Assisted'},
 {'Explained capacity and access limits':'Incomplete'},{'First failed or unknown check':'Tools'},
 {'First readiness obstacle':'Profile'},{'Sandbox readiness':'Ready with help'}]){
 await check([{...ready,additional:{...ready.additional,...change}}],independent+'0',true)
}
expect(report).toContain('| SOP | 1 | 0 | 0 | 0 | 2 |')
expect(report).toContain('| Catalog | 0 | 1 | 0 | 0 | 2 |')
expect(report).toContain('Task order · Catalog first')
expect(report).toContain('Catalog · added the invoice reference check · Assisted')
const revised=(k,v)=>({...b,additional:{...b.additional,[k]:v}})
await check([revised('SOP · traced the rejection path','Incomplete')],'| SOP | 0 | 0 | 1 | 0 | 0 |',true)
await check([revised('SOP · traced the rejection path','Untested')],'| SOP | 0 | 0 | 0 | 1 | 0 |',true)
await check([revised('SOP · traced the rejection path','Ready without help')],'Check the observation')
expect(report).toContain('1 of 6 attempts fully recorded')
expect(report).toContain('B | Usual controls | Recorded | Create company | None | None | Yes | No')
expect(report).toContain('B | Keyboard at 200% | Partial')
expect(report).toContain('Release blockers observed')
expect(report.indexOf('Release blockers observed')).toBeLessThan(report.indexOf('| Participant | Seconds |'))
expect(report).toContain('B · Usual controls · Wrong company')
expect(report).toContain('B · Keyboard at 200% · Thought the draft was live')
await check([revised('Usual controls · Wrong company','Maybe')],'Check the observation')
await check([a,c],'0 of 6 attempts fully recorded',true)
await expect(page.locator('#review')).not.toContainText('Release blockers observed')
await expect(page.locator('#review')).toContainText('Company evidence incomplete')
const completeCompany=structuredClone(b)
for(const name of Object.keys(completeCompany.additional)){
 if(name.startsWith('Keyboard at 200% · '))completeCompany.additional[name]=b.additional[name.replace('Keyboard at 200%','Usual controls')]
 if(name.endsWith(' · Wrong company'))completeCompany.additional[name]='No'
}
await check(['C','A','B'].map(participant=>({...completeCompany,participant})),'6 of 6 attempts fully recorded',true)
await expect(page.locator('#review')).toContainText('No company or deployment mistakes reported')
const reviewText=page.locator('#review')
await expect(reviewText).not.toContainText('Company tasks to revisit')
const companyAttempt=(participant,changes)=>({...completeCompany,participant,additional:{...completeCompany.additional,...changes}})
const retry=[
 companyAttempt('B',{'Usual controls · Verified separate reviewers':'Incomplete'}),
 companyAttempt('A',{'Usual controls · Verified separate reviewers':'Incomplete','Keyboard at 200% · Hints given':'One'}),
 companyAttempt('C',{'Keyboard at 200% · Returned to the same process':'Assisted'})
]
await check(retry,'6 of 6 attempts fully recorded',true)
await expect(reviewText).not.toContainText('No company or deployment mistakes reported')
await expect(reviewText).toContainText('2 of 6 company attempts completed independently')
await expect(reviewText).toContainText('- [ ] Incomplete · Assign West a different reviewer and check North · Usual controls · A, B')
await expect(reviewText).toContainText('Assisted · Return from the diagram to the same company and process · Keyboard at 200% · C')
await expect(reviewText).toContainText('Needed hints · Repeat the company exercise without prompts · Keyboard at 200% · A')
await check([companyAttempt('A',{'Usual controls · Wrong company':'Unclear','Keyboard at 200% · Explained the next step':'Untested'})],
 'Clarify · Wrong company · Usual controls · A',true)
await expect(reviewText).toContainText('Missing observation · Explain the current company, deployment status and next step · Keyboard at 200% · A')
await check([{...b,runningBuild:'Mismatch',independentDesign:false}],'Excluded attempt B reported a company or deployment mistake',true)
await expect(reviewText).not.toContainText('Release blockers observed')
await expect(reviewText).not.toContainText('Company tasks to revisit')
await expect(reviewText).toContainText('0 of 6 attempts fully recorded')
const previous=structuredClone(ready)
const scopeKeys=Object.keys(previous.additional).filter(k=>k.startsWith('Core Finance · '))
expect(scopeKeys).toHaveLength(9)
expect(report).toContain('1 of 3 fully observed · Independent company walkthroughs · 1')
for(const [key,value,reason] of [[scopeKeys[2],'Assisted','Assisted'],[scopeKeys[5],'Incomplete','Incomplete'],
 [scopeKeys[7],'Yes','Release blocker'],[scopeKeys[8],'Unclear','Unclear'],[scopeKeys[4],'Untested','Untested']]){
 await check([revised(key,value)],'Independent company walkthroughs · 0',true)
 await expect(reviewText).toContainText('B · '+reason+' · '+key.split(' · ')[1])
}
await check([revised(scopeKeys[8],'Independent')],'Check the observation')
await check([{...b,runningBuild:'Unavailable',independentDesign:false}],'0 of 3 fully observed · Independent company walkthroughs · 0',true)
for(const key of scopeKeys){
 delete previous.additional[key]
 if(key===scopeKeys[0])await check([previous],'Check the observation')
}
await check([previous],'0 of 3 fully observed · Independent company walkthroughs · 0',true)
const companyKeys=Object.keys(previous.additional).filter(k=>/^(Usual controls|Keyboard at 200%) · /.test(k))
expect(companyKeys).toHaveLength(20)
for(const key of companyKeys){
 delete previous.additional[key]
 if(key===companyKeys[0])await check([previous],'Check the observation')
}
await check([previous],'0 of 6 attempts fully recorded',true)
await expect(page.locator('#review')).toContainText('B | Usual controls | Untested')
await expect(page.locator('#review')).not.toContainText('Release blockers observed')
for(const key of ['SOP · identified the source of the approval','SOP · added advice before the human decision',
 'SOP · traced the rejection path','SOP · explained whether the draft waits for approval',
 'Catalog · assigned the regional controller','Catalog · added the invoice reference check']){
 delete previous.additional[key]
 if(key==='SOP · traced the rejection path')await check([previous],'Check the observation')
}
await check([previous],'| Catalog | 0 | 0 | 0 | 1 | 0 |',true)
await expect(page.locator('#review')).toContainText(independent+'1')
for(const name of ['Setup guide','Confirmed work account and sandbox','Explained capacity and access limits','First failed or unknown check']){
 delete previous.additional[name]
 if(name==='Setup guide')await check([previous],'Check the observation')
}
await check([previous],independent+'0',true)
await expect(page.locator('#review')).toContainText('Not recorded in earlier form')
await check([{...ready,build:'another'}],'study installer')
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
