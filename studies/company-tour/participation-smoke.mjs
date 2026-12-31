import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { checkAccess } from '../../app/windows/accessibility-check.mjs'
const { chromium, expect } = createRequire(new URL('../../app/package.json', import.meta.url))(
  '@playwright/test',
)
const browser = await chromium.launch({ channel: process.env.TOUR_CHROMIUM === '1' ? undefined : 'msedge' })
try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    reducedMotion: 'reduce',
    offline: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith('file:')) errors.push('external request')
  })
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.goto(pathToFileURL('dist/Explorer.html').href)
  const at = (id) => page.locator('#' + id)
  const press = (id) => at(id).press('Enter')
  const report = at('countReport')
  const has = (label) => expect(report).toContainText(label)
  await press('guideExit')
  await press('build')
  await press('skipBuild')
  await expect(report).toBeEmpty()
  await at('participation').locator('summary').press('Enter')
  await at('countTest').check()
  await press('countStart')
  await has('Test sessions 1 · Participant sessions 0')
  await has('Build started · 0 / 1')
  await has('Full build · 0 / 0')
  await press('build')
  await press('skipBuild')
  await has('Build skipped · 1 / 1')
  await has('Full build · 0 / 1')
  await has('Explored independently · 0 / 1')
  await press('build')
  await press('nextBuild')
  await press('prevBuild')
  for (let i = 0; i < 8; i++) await press('nextBuild')
  await has('Full build · 1 / 1')
  await has('Build retried · 1 / 1')
  await has('1 · 1 · 1 · 1 · 1 · 1 · 1 · 1 / 1')
  await press('guideLaunch')
  await press('guideExit')
  await press('guideLaunch')
  await press('guideAction')
  await page.keyboard.press('Enter')
  await press('guideAction')
  await at('find').fill('invoice exceptions')
  await press('find')
  for (let i = 0; i < 5; i++) {
    await press('guideAction')
    await page.keyboard.press('Enter')
  }
  await has('Guide completed · 1 / 1')
  await has('Guide retried · 1 / 1')
  await has('Guide left early · 1 / 1')
  await has('Explored independently · 0 / 1')
  await press('guideAction')
  await press('previous')
  await press('next')
  await has('Explored independently · 1 / 1')
  await at('stories').locator('summary').press('Enter')
  await press('exampleStory')
  await press('narrate')
  await press('endStory')
  await has('Muted playback · 1 / 1')
  await press('space')
  await has('Technical fallback · 1 / 1')
  assert.doesNotMatch(await report.textContent(), /invoice exceptions|summit|https?:|file:|AP owner|AG-104/i)
  await checkAccess(page, 'Opt-in offline counts')
  await press('countStop')
  await press('next')
  await expect(report).toBeEmpty()
  await press('countStart')
  await has('Participant sessions 1 · Test sessions 0')
  await has('Story played · 0 / 1')
  await has('Guide completed · 0 / 0')
  await at('company').selectOption({ index: 1 })
  await press('build')
  for (let i = 0; i < 6; i++) await press('nextBuild')
  await has('Full build · 1 / 1')
  await has('1 · 1 · 1 · 1 · 1 · 1 · — · — / 1')
  await page.reload()
  await expect(report).toBeEmpty()
  await expect(at('countStop')).toHaveAttribute('hidden', '')
  assert.deepEqual(errors, [])
  console.log(
    'Offline counts passed default off, consent, two build lengths, retry, guide, mute, fallback, withdrawal and reload',
  )
} finally {
  await browser.close()
}
