// Set PBC_A11Y=1 when running the disposable Edge walkthroughs.
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'

export async function checkAccess(page, screen) {
  if (process.env.PBC_A11Y !== '1') return
  const viewport = page.viewportSize()
  const path = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(await readFile(path, 'utf8'))
  try {
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 1300 })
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
      expect(report, screen + ' at ' + width).toEqual({ width, failures: [] })
    }
  } finally {
    await page.setViewportSize(viewport)
  }
}
