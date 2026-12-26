// Set PBC_A11Y=1 when running the disposable Edge walkthroughs.
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'

export async function checkAccess(page, screen) {
  if (process.env.PBC_A11Y !== '1') return
  const viewport = page.viewportSize()
  const extended = process.env.PBC_A11Y_MATRIX === '1'
  const profiles = extended
    ? [[320,640,'dark'],[640,425,'light'],[860,660,'dark'],[1024,768,'light'],[1366,768,'dark']]
    : [[1280,1300],[320,1300]]
  const previous = extended && await page.evaluate(() => ({
    colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduce' : 'no-preference',
  }))
  const path = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(await readFile(path, 'utf8'))
  try {
    for (const [width,height,colorScheme] of profiles) {
      if (extended) await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(360)
      const report = await page.evaluate(async () => {
        const result = await window.axe.run(document, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
          },
        })
        return {
          width: document.documentElement.scrollWidth,
          failures: result.violations.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target) })),
        }
      })
      const label = [screen, width + 'x' + height, colorScheme].filter(Boolean).join(' · ')
      expect(report, label).toEqual({ width, failures: [] })
      if (extended) console.log('Accessibility passed', label)
    }
  } finally {
    if (previous) await page.emulateMedia(previous)
    await page.setViewportSize(viewport)
  }
}
