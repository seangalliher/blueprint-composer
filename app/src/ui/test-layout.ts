import type { Locator, Page } from 'playwright-core'
import { expect } from 'vitest'

/**
 * Fails when a part of a note is narrower than 70% of the note, as it is when the parts sit side by side and not one above the
 * other: a paragraph beside a list is a column of a few letters. A badge keeps the width of its text.
 */
export async function expectStacked(note: Locator, name: string) {
  const width = (await note.boundingBox())!.width
  for (const part of await note.locator(':scope > :not(.badge)').all()) expect((await part.boundingBox())!.width, `${name}: every part of the note is as wide as the note`).toBeGreaterThan(width * 0.7)
}

/**
 * The short words of the page that are broken across two lines, as the `Disconnect` button was when its row was too narrow for the
 * account beside it. The page lets a long string break anywhere, so that it cannot push the page sideways, and that also lets a
 * word break when something squeezes it: a word is whole where there is room for it.
 *
 * A string that is long, or holds an address, a path or an underscore (an identifier, an address) has no place to break and may be broken.
 * A word with a hyphen may break at the hyphen. Text that is not shown is not looked at.
 */
export async function findSplitWords(page: Page, rootSelector = 'body'): Promise<string[]> {
  return page.evaluate(selector => {
    const root = document.querySelector(selector)
    if (!root) throw new Error(`Nothing matches ${selector}.`)
    const found = new Set<string>()
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement
      const text = node.textContent ?? ''
      if (!element || !element.checkVisibility()) continue
      for (const match of text.matchAll(/\S+/g)) {
        const word = match[0]
        if (word.length > 22 || /[@/\\_]/.test(word) || /[-\u2010-\u2015]/.test(word)) continue
        const range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + word.length)
        const lines = new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top / 4)))
        if (lines.size > 1) found.add(`${word} in <${element.tagName.toLowerCase()}${typeof element.className === 'string' && element.className ? `.${element.className.split(' ')[0]}` : ''}>`)
      }
    }
    return [...found]
  }, rootSelector)
}

/** Fails when a short word of the page, or of what `rootSelector` matches, is broken across two lines. */
export async function expectNoSplitWords(page: Page, name: string, rootSelector = 'body') {
  expect(await findSplitWords(page, rootSelector), `${name}: no word is broken across two lines`).toEqual([])
}

/** How many lines the first occurrence of a string takes in the text of the first element that `selector` matches. */
export async function linesOfText(page: Page, selector: string, text: string): Promise<number> {
  return page.locator(selector).first().evaluate((element, wanted) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const index = (node.textContent ?? '').indexOf(wanted)
      if (index < 0) continue
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + wanted.length)
      return new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top / 4))).size
    }
    throw new Error(`"${wanted}" is not in the text of the element.`)
  }, text)
}
