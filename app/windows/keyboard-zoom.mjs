import { chromium } from '@playwright/test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const tmp = mkdtempSync(join(tmpdir(), 'pbc-zoom-'))
writeFileSync(
  join(tmp, 'manifest.json'),
  JSON.stringify({
    manifest_version: 3,
    name: 'Local zoom check',
    version: '1.0',
    background: { service_worker: 'worker.js' },
  }),
)
writeFileSync(join(tmp, 'worker.js'), 'chrome.runtime.onInstalled.addListener(()=>{})')
const workspace = mkdtempSync(join(tmpdir(), 'pbc-zoom-data-'))
process.env.PBC_DESKTOP = '1'
process.env.PBC_DATA_DIR = workspace
process.env.PORT = '4191'
const { startServer } = await import('../dist-server/index.js')
const { server, runtime } = await startServer()
let browser
try {
  browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    viewport: { width: 640, height: 900 },
    args: ['--disable-extensions-except=' + tmp, '--load-extension=' + tmp],
  })
  const page = browser.pages()[0]
  await page.emulateMedia({
    reducedMotion: 'reduce',
    forcedColors: process.argv.includes('--forced') ? 'active' : 'none',
  })
  let count = 0
  async function focus() {
    await page.waitForTimeout(60)
    const issue = await page.evaluate(() => {
      const e = document.activeElement
      if (!e || e === document.body) return ''
      const r = e.getBoundingClientRect(),
        s = getComputedStyle(e)
      const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2
      const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2
      const center = document.elementFromPoint(x, y)
      if (!e.contains(center) || s.outlineStyle === 'none' || s.outlineWidth === '0px')
        return [
          e.tagName,
          e.className,
          e.getAttribute('aria-label') || e.textContent.slice(0, 29),
          s.outlineStyle,
          center?.tagName,
          center?.className,
        ]
      return ''
    })
    if (issue) throw Error('Check visible keyboard focus: ' + JSON.stringify(issue))
    count++
  }
  console.log(browser.browser().version())
  const worker =
    browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker', { timeout: 5000 }))
  const inspect = async () => {
    await page.waitForTimeout(600)
    if (
      !(await page.evaluate(() => innerWidth === 320 && document.documentElement.scrollWidth <= innerWidth))
    )
      throw Error('Expected 320 CSS pixels without page overflow')
  }
  for (const route of ['org=sample&tour=1', 'section=Business%20Process%20Catalog', '']) {
    await page.goto('http://127.0.0.1:4191/?view=portfolio&' + route)
    await worker.evaluate(async () => {
      const [{ id }] = await chrome.tabs.query({ active: true })
      await chrome.tabs.setZoom(id, 2)
      if ((await chrome.tabs.getZoom(id)) !== 2) throw Error('zoom')
    })
    await inspect()
    page.setDefaultTimeout(3000)
    const button = (name) => page.getByRole('button', { name, exact: true }).first()
    async function enter(l, key = 'Enter') {
      await l.waitFor({ state: 'visible' })
      for (let i = 0; i < 170; i++) {
        if (await l.evaluate((x) => document.activeElement === x)) {
          if (key) await page.keyboard.press(key)
          await inspect()
          return
        }
        await page.keyboard.press('Tab')
        await focus()
      }
      throw Error('cannot tab to ' + l)
    }
    if (route.startsWith('org')) {
      for (const l of [
        page.locator('.area-heading[data-focus=true]'),
        page.locator('.pf-row[data-focus=true]'),
        button('Accounts payable'),
        button('Blueprint'),
        page.locator('.pf-tabs button[data-focus=true]'),
        page.locator('.pf-row[data-focus=true]'),
        button('Run duplicate check'),
        button('View outcomes'),
        button('Finish tour'),
      ])
        await enter(l)
    }
    if (route.startsWith('section')) {
      await enter(page.locator('.catalog-starts button').first())
    }
    if (!route) {
      await enter(button('New process'))
      const selector = page.locator('select[name=blueprint]')
      await enter(selector, null)
      await page.keyboard.press('Home')
      for (let n = 0; n < 60 && (await selector.inputValue()) !== 'invoice-exception-triage'; n++)
        await page.keyboard.press('ArrowDown')
      if ((await selector.inputValue()) !== 'invoice-exception-triage') throw Error('select')
      for (const [label, value] of [
        ['Business area', 'Source to pay'],
        ['Owner role', 'Group finance'],
      ]) {
        await enter(page.getByLabel(label, { exact: true }), null)
        await page.keyboard.press('Control+a')
        await page.keyboard.type(value)
      }
      await enter(button('Save process'))
      await enter(button('Outcomes'))
      await enter(button('Open outcome scorecard'))
      await enter(button('Sample scorecard'))
      await enter(page.getByText('All metric values', { exact: true }))
      await enter(page.getByText('Sample assumptions', { exact: true }))
      for (let n = 0; n < 8; n++) {
        await page.keyboard.press('Shift+Tab')
        await focus()
      }
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
      if (!(await button('Open outcome scorecard').evaluate((e) => document.activeElement === e)))
        throw Error('focus return')
      await enter(page.getByRole('link', { name: 'Estimate costs and value' }))
      await page.locator('.decision-lab').waitFor()

      await enter(page.getByRole('tab', { name: 'Process Design' }))
      for (const tab of ['Case Evaluation', 'Credits & ROI']) {
        await page.keyboard.press('ArrowRight')
        await page.keyboard.press('Enter')
        await page.getByRole('tab', { name: tab, selected: true }).waitFor()
        await focus()
        await inspect()
      }
      console.log('Completed', count)
    }
  }
} finally {
  await browser?.close()
  server.close()
  await runtime.close()
  for (const dir of [workspace, tmp]) rmSync(dir, { recursive: true, force: true })
}
