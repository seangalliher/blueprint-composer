import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'
import { checkAccess } from './accessibility-check.mjs'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(4000)
  await page.goto(server.resolvedUrls.local[0] + 'study.html')
  for (const letter of 'ABCD') {
    await page.getByRole('button', { name: 'Start ' + letter }).press('Enter')
    for (let round = 0; round < 2; round++) {
      const agent = 'AB'.includes(letter) === (round === 0)
      const layered = 'BD'.includes(letter) === (round === 0)
      await expect(page.locator('h1')).toContainText(agent ? 'Matching agent' : 'Workbench')
      await expect(page.locator('.draft')).toHaveAttribute('data-depth', String(layered))
      await page
        .locator('.planes button')
        .nth(agent ? 0 : 1)
        .press('Enter')
      await expect(page.locator('[data-hit=true]')).toHaveCount(2)
      if (letter === 'A') await checkAccess(page, layered ? 'Layered' : 'Flat')
      if (letter === 'D' && layered)
        await page.getByRole('button', { name: 'Switch to flat view' }).press('Enter')
      const answers = agent
        ? ['Northwind + Lakeside', 'Shorter reviews', 'AP owner signs off', '$100']
        : ['Northwind + Summit', 'Fewer reopened cases', 'Hold incomplete cases', '$120']
      for (const [i, answer] of answers.entries())
        await page.getByRole('combobox').nth(i).selectOption(answer)
      await page.locator('form button').press('Enter')
    }
    await expect(page.getByText(/4\/4 correct/)).toHaveCount(2)
    if (letter === 'D') await expect(page.getByText(/Switched to flat view/)).toBeVisible()
    await page.getByRole('button', { name: 'Clear results and restart' }).press('Enter')
  }
  console.log('Both tasks, four sequences, flat fallback, keyboard controls, scoring and reset passed')
} finally {
  await browser?.close()
  await server.close()
}
