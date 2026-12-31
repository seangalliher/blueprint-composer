import { returnJourney } from './returns.mjs'
import { nvda } from '@guidepup/guidepup'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const rehearsal = process.argv.includes('--rehearse')
if (
  !rehearsal &&
  (process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.platform !== 'win32')
) {
  throw Error('NVDA checks require a disposable Windows Actions runner')
}
const requireApp = createRequire(new URL('../../app/package.json', import.meta.url))
const { chromium } = requireApp('playwright-core')
const workspace = mkdtempSync(join(tmpdir(), 'composer-speech-'))
process.env.PBC_DESKTOP = '1'
process.env.PBC_DATA_DIR = workspace
process.env.PORT = '48952'
const { startServer } = await import('../../app/dist-server/index.js')
const { server, runtime } = await startServer()
let browser
let started = false
let failures = 0
try {
  if (!rehearsal) {
    await nvda.start()
    started = true
  }
  browser = await chromium.launch({
    channel: 'msedge',
    headless: rehearsal,
    args: ['--force-renderer-accessibility'],
  })
  console.log('Edge', browser.version(), rehearsal ? 'keyboard rehearsal only' : 'with NVDA')
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(6000)
  const base = 'http://127.0.0.1:48952'
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  )
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  async function checkpoint(target, phrase, key = 'Enter') {
    await target.waitFor({ state: 'visible' })
    // Start immediately before the target, then reach it with a keyboard event.
    await target.focus()
    await page.keyboard.press('Shift+Tab')
    await wait(300)
    if (started) await nvda.clearSpokenPhraseLog()
    if (started) await nvda.press('Tab', { capture: 'all', captureOptions: { initialTimeout: 1800 } })
    else await page.keyboard.press('Tab')
    await wait(150)
    if (!(await target.evaluate((el) => el === document.activeElement && document.hasFocus())))
      throw Error('Tab missed ' + phrase)
    if (started) {
      const words = (await nvda.spokenPhraseLog())
        .join(' ')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
      const matched = words.includes(phrase)
      console.log(phrase, matched ? 'announced' : words.trim() ? 'unexpected announcement' : 'missing')
      if (!matched) failures++
    } else console.log('Focused', phrase)
    if (key) await page.keyboard.press(key)
    await wait(420)
  }
  const open = async (query) => {
    await page.goto(base + '/?view=portfolio&' + query)
    await page.bringToFront()
    await wait(850)
  }
  await open('')
  await checkpoint(button('Browse blueprints'), 'browse blueprints')
  const starter = page.getByRole('button', { name: /Complete collection/ })
  await checkpoint(starter, 'vendor invoice exceptions')
  await page.getByRole('heading', { name: 'Invoice exception triage', exact: true }).and(page.locator(':focus')).waitFor()
  await checkpoint(page.locator('.starter-options summary'), 'make it yours')
  await checkpoint(page.getByLabel('Reviewer role', { exact: true }), 'reviewer role', null)
  await checkpoint(button('Go to save options'), 'go to save options')
  await checkpoint(page.getByLabel('Local owner role', { exact: true }), 'local owner role', null)
  await checkpoint(button('← Back to library'), 'back to library')
  await starter.and(page.locator(':focus')).waitFor()
  await open('org=sample&tour=1')
  await checkpoint(page.locator('.area-heading[data-focus=true]'), 'source to pay')
  await checkpoint(page.locator('.pf-row[data-focus=true]'), 'vendor invoice')
  await checkpoint(button('Accounts payable'), 'accounts payable')
  await checkpoint(button('Blueprint'), 'blueprint')
  await checkpoint(page.locator('.pf-tabs button[data-focus=true]'), 'workflows')
  await checkpoint(page.locator('.pf-row[data-focus=true]'), 'review invoice')
  await checkpoint(button('Run duplicate check'), 'run duplicate check')
  await checkpoint(button('View outcomes'), 'view outcomes')
  await checkpoint(button('Finish tour'), 'finish tour')
  await open('section=Business%20Process%20Catalog')
  await checkpoint(page.locator('.catalog-starts button').first(), 'vendor invoice')
  await open('')
  await checkpoint(button('New process'), 'new process')
  await page.locator('select[name=blueprint]').selectOption('invoice-exception-triage')
  await page.getByLabel('Business area', { exact: true }).fill('Source to pay')
  await page.getByLabel('Owner role', { exact: true }).fill('Group finance')
  await checkpoint(button('Save process'), 'save process')
  await checkpoint(button('Outcomes'), 'outcomes')
  await checkpoint(button('Open outcome scorecard'), 'open outcome scorecard')
  await checkpoint(button('Sample scorecard'), 'sample scorecard')
  await checkpoint(page.getByRole('combobox', { name: /Compare metric/ }), 'compare metric', null)
  await checkpoint(
    page.getByRole('application', { name: /Cycle time comparison/ }),
    'cycle time comparison',
    null,
  )
  await checkpoint(page.getByRole('application', { name: /Case outcomes/ }), 'case outcomes', null)
  await checkpoint(page.getByText('All metric values', { exact: true }), 'all metric values')
  await checkpoint(
    page.getByRole('application', { name: /Cycle time by case/ }),
    'cycle time by case',
    null,
  )
  await page.keyboard.press('Escape')
  await checkpoint(page.getByRole('link', { name: 'Estimate costs and value' }), 'estimate costs')
  await checkpoint(page.getByRole('tab', { name: 'Process Design' }), 'process design')
  for (const tab of ['Case Evaluation', 'Credits & ROI']) {
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await checkpoint(
      page.getByRole('tab', { name: tab, selected: true }),
      tab === 'Case Evaluation' ? 'case evaluation' : 'credits',
      null,
    )
  }
  await returnJourney(page, base, started ? nvda : null)
  // Serve the packaged study from memory. No site, account or WebGL required.
  const study = 'https://example.test/Explorer.html'
  await page.route(study, route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: readFileSync(new URL('../../studies/company-tour/dist/Explorer.html', import.meta.url)),
  }))
  await page.goto(study)
  await page.bringToFront()
  await wait(850)
  await checkpoint(button('Trace the invoice'), 'trace the invoice')
  await checkpoint(button('Find Finance'), 'supplier billed ten pumps')
  await checkpoint(page.locator('#drawing [data-object="finance"]'), 'finance')
  await checkpoint(button('Go to search'), 'go to search')
  await checkpoint(page.locator('#find'), 'accounts payable is in finance', null)
  await page.keyboard.type('invoice exceptions')
  await page.keyboard.press('Enter')
  await button('Find workflow').and(page.locator(':focus')).waitFor()
  for (const phrase of ['invoice review', 'discrepancy analyst', 'moment 4', 'next moment', 'ap owner']) {
    await page.keyboard.press('Enter')
    await checkpoint(page.locator('[data-guided=true]'), phrase)
    await page.locator('#guideAction:focus').waitFor()
  }
  await checkpoint(button('Keep exploring'), 'payment stays on hold', null)
  await checkpoint(button('Return to my view'), 'return to my view')
  await button('Replay guide').and(page.locator(':focus')).waitFor()
  const timeline = page.locator('#time')
  await checkpoint(button('Next moment'), 'next moment')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
  await checkpoint(timeline, 'ap owner reviews proposed resolution', null)
  await checkpoint(button('Next moment'), 'next moment')
  await checkpoint(timeline, 'payment remains on hold', null)
  await page.keyboard.press('Tab')
  await button('Next moment').and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Enter')
  await timeline.and(page.locator(':focus')).waitFor()
  await checkpoint(timeline, 'the second receipt was reversed', null)
  if (failures) throw Error(failures + ' expected NVDA announcements missing')
} finally {
  try {
    await browser?.close()
  } finally {
    if (started) await nvda.stop()
    server.close()
    await runtime.close()
    rmSync(workspace, { recursive: true, force: true })
  }
}
