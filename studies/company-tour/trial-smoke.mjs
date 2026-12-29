import { strict as assert } from 'node:assert'
import { createRequire } from 'node:module'
import { checkAccess } from '../../app/windows/accessibility-check.mjs'
import { assignment, decode } from './trial-data.mjs'
const { chromium, expect } = createRequire(new URL('../../app/package.json', import.meta.url))(
  '@playwright/test',
)
const browser = await chromium.launch({
  channel: process.env.TOUR_CHROMIUM === '1' ? undefined : 'msedge',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith('file:')) errors.push(r.url())
  })
  const at = (id) => page.locator('#' + id)
  const start = async (sequence) => {
    await at('sequence').selectOption(sequence)
    await at('access').selectOption('Keyboard')
    await at('assign').locator('button').click()
  }
  const submit = async () => {
    await at('comfort').selectOption('Neutral')
    await at('again').selectOption('Yes')
    await at('feedback').locator('button').click()
  }
  const save = async () => {
    const pending = page.waitForEvent('download')
    await at('save').click()
    const file = await pending
    const chunks = []
    for await (const c of await file.createReadStream()) chunks.push(c)
    return decode(JSON.parse(Buffer.concat(chunks).toString()))
  }
  await page.goto(new URL('dist/Trial.html', import.meta.url).href)
  await checkAccess(page, 'Tour trial introduction')
  await start('A')
  await expect(at('flat')).toBeVisible()
  await expect(at('dates')).toBeHidden()
  await expect(at('trycase')).toBeHidden()
  await at('next').focus()
  await page.keyboard.press('Enter')
  await expect(at('story')).toContainText('10 billed')
  await at('handoff').click()
  await expect(at('answerNow')).toBeFocused()
  await page.keyboard.press('Enter')
  await checkAccess(page, 'Tour trial questions')
  for (const [i, value] of [
    '2 units',
    'AP owner',
    'Review time with human control',
    'No measured outcome',
  ].entries())
    await at('answer' + i).selectOption(value)
  await at('answers').locator('button').first().click()
  await submit()
  await at('second').click()
  await expect(page.locator('canvas')).toBeVisible()
  await expect(at('story')).toContainText('12 units')
  await checkAccess(page, 'Tour trial 3D')
  await page.screenshot({ path: 'dist/trial.png', timeout: 30000 })
  await at('change').click()
  await expect(at('flat')).toBeVisible()
  await at('stopRound').click()
  await at('hint').check()
  await submit()
  const result = await save()
  assert.deepEqual(result.rounds[0].scores, [true, true, true, true])
  assert.ok(result.rounds[0].handoff !== null)
  assert.equal(result.rounds[1].fallback, 'Preferred 2D')
  assert.ok(result.rounds[1].hint && result.rounds[1].stopped)
  await at('discard').click()
  await expect(at('prepare')).toBeVisible()
  await at('prepare').locator('summary').click()
  await at('files').setInputFiles({
    name: 'trial.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(result)),
  })
  await expect(at('report')).toContainText('Unbalanced')
  await expect(at('report')).toContainText('First attempts by sequence A/B/C/D · 1/0/0/0')
  await expect(at('report')).toContainText('Timing sample unbalanced or incomplete')
  await checkAccess(page, 'Tour trial report')
  const reportPending = page.waitForEvent('download')
  await at('report').getByText('Download summary').click()
  const reportFile = await reportPending
  const summary = []
  for await (const c of await reportFile.createReadStream()) summary.push(c)
  assert.match(Buffer.concat(summary).toString(), /Correct in both views · 0/)
  assert.match(Buffer.concat(summary).toString(), /2D first unknown · 3D first unknown/)
  const balanced = ['A','B','C','D'].map((sequence,i) => {
    const copy = structuredClone(result)
    copy.sequence = sequence
    copy.rounds.forEach((round,j) => Object.assign(round,assignment(sequence,j),{
      seconds:j ? 15 : 30, handoff:10, scores:[true,true,true,true],
      fallback:'None', hint:false, interrupted:false, stopped:false,
    }))
    return {name:i+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(copy))}
  })
  await at('files').setInputFiles(balanced)
  await expect(at('report')).toContainText('Timing sample balanced by sequence')
  await expect(at('report')).toContainText('2D first -15 · 3D first 15')
  await expect(at('report')).toContainText('The faster view changes with presentation order')
  await at('files').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await expect(at('report')).toContainText('unedited')
  await expect(at('report').locator('button')).toHaveCount(0)
  await page.reload()
  await page.setViewportSize({ width: 360, height: 740 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await start('B')
  await expect(at('flat')).toBeVisible()
  await expect(at('trialBar')).toContainText('Reduced motion')
  await at('stopRound').click()
  await submit()
  await at('second').click()
  await at('stopRound').click()
  await submit()
  assert.equal((await save()).rounds[0].fallback, 'Reduced motion')
  assert.deepEqual(errors, [])
  console.log('Two-round trial, keyboard, feedback, downgrade, download and anonymous report passed offline.')
} finally {
  await browser.close()
}
