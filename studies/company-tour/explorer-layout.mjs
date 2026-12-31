import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium, expect } = createRequire(new URL('../../app/package.json', import.meta.url))(
  '@playwright/test',
)
const browser = await chromium.launch({
  channel: process.env.TOUR_CHROMIUM === '1' ? undefined : 'msedge',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce' })
  const at = (id) => page.locator('#' + id)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('unexpected network request')
    return route.abort()
  })
  await page.goto(pathToFileURL('dist/Explorer.html').href)
  await page.setViewportSize({ width: 320, height: 568 })
  await at('guideAction').tap()
  for (let n = 1; n <= 7; n++) {
    await expect(at('guideCount')).toContainText(n + ' / 7')
    await expect(at('guideAction')).toBeInViewport()
    await at('guideAction').tap()
    const target = page.locator('[data-guided=true]')
    await expect(target).toBeInViewport()
    if (n === 2) {
      await expect(target).toHaveAttribute('placeholder', 'Search for invoice exceptions')
      await target.fill('invoice exceptions')
      await at('tree').locator('button:visible').first().tap()
    } else await target.tap()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await expect(at('guideCount')).toHaveText('Review traced')
  await at('guideAction').tap()
  await expect(at('guideLaunch')).toBeFocused()
  await expect(at('name')).toHaveText('AP owner')
  await expect(at('find')).toHaveAttribute('placeholder', 'Find a role, step or code')
  await at('space').tap()
  const colors = new Map()
  for (const [width, height, scheme] of [
    [320, 568, 'dark'],
    [568, 320, 'light'],
    [768, 1024, 'dark'],
    [1024, 768, 'light'],
    [1440, 900, 'dark'],
  ]) {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await at('fit').tap()
    const color = await page.evaluate(() => {
      const style = getComputedStyle(document.body)
      return { theme: style.colorScheme, background: style.backgroundColor }
    })
    assert.equal(color.theme, scheme)
    colors.set(scheme, color.background)
    const layout = () =>
      page.evaluate(() => {
        const errors = []
        const canvas = document.querySelector('#scene').getBoundingClientRect()
        const pins = [...document.querySelectorAll('#pins button')]
          .map((b) => b.getBoundingClientRect())
          .sort((a, b) => a.top - b.top)
        if (pins.length !== 4) errors.push('missing labels')
        for (const [i, pin] of pins.entries()) {
          if (
            pin.top < canvas.top ||
            pin.bottom > canvas.bottom ||
            pin.left < canvas.left ||
            pin.right > canvas.right
          )
            errors.push('clipped label')
          if (i && pins[i - 1].bottom > pin.top) errors.push('overlap')
        }
        if (document.documentElement.scrollWidth > innerWidth) errors.push('horizontal scroll')
        for (const item of document.querySelectorAll('button,summary,select,input')) {
          const target = item.type === 'checkbox' ? item.closest('label') : item
          const { height, width } = target.getBoundingClientRect()
          if (height && (height < 44 || width < 44)) errors.push(item.id || item.textContent)
        }
        return errors
      })
    await expect.poll(layout).toEqual([])
    await at('build').tap()
    if ((await at('runBuild').textContent()) === 'Replay build') {
      await at('runBuild').tap()
      await at('runBuild').tap()
    }
    for (let n = 0; n < 8; n++) {
      if (n) await at('nextBuild').tap()
      await expect(at('progress')).toContainText(n + 1 + ' / 8')
      await expect(at('pins').locator('button')).toHaveCount(n === 0 ? 0 : n === 1 ? 1 : 4)
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true)
    }
    await at('nextBuild').tap()
    await expect(at('play')).toBeFocused()
    await at('pins').getByRole('button', { name: 'Finance' }).tap()
    await expect(at('name')).toHaveText('Finance')
    if (width <= 980) {
      await at('details').tap()
      await expect(at('name')).toBeFocused()
      await at('back').press('Enter')
      await expect(at('details')).toBeFocused()
    }
    await at('scene').scrollIntoViewIfNeeded()
    const rect = await at('scene').boundingBox()
    await page.mouse.move(rect.x + rect.width * 0.73, rect.y + rect.height / 2)
    await page.mouse.wheel(0, 2100)
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width * 0.72, rect.y + rect.height / 2 + 110, { steps: 4 })
    await page.mouse.up()
    await expect.poll(layout).toEqual([])
    if (width === 320) {
      await at('fit').tap()
      await at('time').press('Home')
      for (let i = 0; i < 7; i++) {
        if (i) await at('next').tap()
        await expect(at('time')).toHaveValue(String(i))
        await expect(at('clock')).toContainText(i + 1 + ' / 7')
        await expect.poll(layout).toEqual([])
      }
      await expect(at('story')).toContainText('reversed')
      await at('snapshots').locator('summary').tap()
      await at('earlier').selectOption('3')
      await at('inspect').tap()
      await expect(at('name')).toHaveText('Discrepancy analyst')
      await at('plan').tap()
      await expect(at('name')).toHaveText('Discrepancy analyst')
      await at('space').tap()
    }
    console.log('Explorer layout passed', width, height, scheme)
  }
  assert.notEqual(colors.get('dark'), colors.get('light'))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
