import { compare } from '../../studies/impact-review.mjs'
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'
import { checkAccess } from './accessibility-check.mjs'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce' })
  await page.goto(server.resolvedUrls.local[0] + 'study.html')
  await page.getByRole('button', { name: 'Start A' }).waitFor()
  page.setDefaultTimeout(4000)
  const records = []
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
      if (letter === 'C' && round === 0) answers[2] = 'AP owner signs off'
      for (const [i, answer] of answers.entries())
        await page.getByRole('combobox').nth(i).selectOption(answer)
      await page.locator('form button').press('Enter')
    }
    await expect(page.getByText(/4\/4 correct/)).toHaveCount(letter === 'C' ? 1 : 2)
    if (letter === 'C') await expect(page.getByText('Missed · Control')).toBeVisible()
    const downloadEvent = page.waitForEvent('download')
    await page.getByRole('link', { name: /Download anonymous/ }).press('Enter')
    const download = await downloadEvent
    expect(download.suggestedFilename()).toBe('impact-' + letter + '.csv')
    const csv = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8')
    records.push(csv)
    const lines = csv.split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe(
      'Sequence,Round,Task,Assigned,Finished,Fallback,Seconds,Companies,Goal,Control,Monthly increase',
    )
    if (letter === 'C') expect(lines[1]).toMatch(/^C,1,App,Flat,Flat,false,[\d.]+,1,1,0,1$/)
    if (letter === 'D') expect(lines[1]).toMatch(/^D,1,App,Layered,Flat,true,[\d.]+,1,1,1,1$/)
    await download.delete()
    if (letter === 'D') await expect(page.getByText(/Switched to flat view/)).toBeVisible()
    await page.getByRole('button', { name: 'Clear results and restart' }).press('Enter')
    await expect(page.locator('[download]')).toHaveCount(0)
  }
  const summary = compare(records)
  // The accessibility matrix also narrows A during its layered App round.
  const narrowed = process.env.PBC_A11Y === '1'
  expect(summary.counts).toEqual({ A: narrowed ? 0 : 1, B: 1, C: 1, D: 0 })
  expect(summary.switchedToFlat[1].rounds).toBe(narrowed ? 2 : 1)
  expect(summary.completedByTask[2].missed.control).toBe(1)
  expect(summary.balanced).toBe(false)
  console.log('Both tasks, four sequences, flat fallback, keyboard controls, scoring and reset passed')
} finally {
  await browser?.close()
  await server.close()
}
