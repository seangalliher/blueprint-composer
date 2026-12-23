import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import type { AxeResults } from 'axe-core'
import type { Page } from 'playwright-core'
import { expect } from 'vitest'

const axeSource = readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const RULE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

type AxeApi = { run(context: string | Document, options: object): Promise<AxeResults> }

/**
 * Fails when axe-core finds a WCAG 2.2 A or AA violation, or a best-practice one, in the page. A rule decides only what it
 * can measure, so this does not replace a pass with a screen reader.
 *
 * The desktop layout scrolls inside a shell that clips with `overflow: hidden`, and axe treats whatever the shell clips as
 * hidden and skips it. The check therefore grows the viewport until the tallest scroll area fits, and restores it afterwards.
 * The process map reframes itself when its container resizes, as it does for any window resize, so scan before panning or
 * zooming the map.
 */
export async function expectNoAccessibilityViolations(page: Page, name: string) {
  const viewport = page.viewportSize()
  if (!viewport) throw new Error('The accessibility check needs a fixed viewport.')
  if (!await page.evaluate(() => 'axe' in window)) await page.addScriptTag({ content: await axeSource })
  const hidden = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - innerHeight, ...[...document.querySelectorAll('*')]
    .filter(element => ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
    .map(element => element.scrollHeight - element.clientHeight)))
  await page.setViewportSize({ width: viewport.width, height: viewport.height + Math.min(hidden, 8000) + 32 })
  try {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const violations = await page.evaluate(async tags => {
      const { axe } = window as unknown as { axe: AxeApi }
      const results = await axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
      return results.violations.map(violation => `${violation.id} (${violation.impact}): ${violation.nodes.map(node => node.target.join(' ')).join(' | ')}`)
    }, RULE_TAGS)
    expect(violations, name).toEqual([])
  } finally {
    await page.setViewportSize(viewport)
  }
}
