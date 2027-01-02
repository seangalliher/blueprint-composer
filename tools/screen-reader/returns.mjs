import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

// Run after the other checks. The disposable portfolio can already contain an invoice.
export async function returnJourney(page, base, reader) {
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const press = (key) => page.keyboard.press(key)
  let total = 0
  async function checkAfterSkipLink() {
    // The sidebar toggle precedes Home when there is room for it.
    const toggle = page.getByRole('button', { name: /^(Expand|Collapse) navigation$/ })
    const next = (await toggle.isVisible()) ? toggle : button('Home')
    assert(await next.evaluate((el) => el === document.activeElement), 'Unexpected first control')
  }
  async function reach(target, phrase, key = 'Enter') {
    await target.waitFor({ state: 'visible' })
    let count = 0
    const selectControl = reader && (await target.evaluate((el) => el.tagName === 'SELECT'))
    const firstLink = reader && phrase === 'skip to processes'
    if (firstLink) {
      // NVDA may restore its browse cursor after a reload. Start at the document top.
      await reader.press('Control+Home')
      await wait(650)
      await reader.clearSpokenPhraseLog()
      await reader.press('Tab', { capture: 'all', captureOptions: { initialTimeout: 2200 } })
      count++
      await wait(180)
      if (!(await target.evaluate((el) => el === document.activeElement))) {
        // Browse mode may already start on the link. Only allow one reverse Tab.
        await checkAfterSkipLink()
        await reader.clearSpokenPhraseLog()
        await reader.press('Shift+Tab', { capture: 'all', captureOptions: { initialTimeout: 2200 } })
        await wait(180)
        assert(
          await target.evaluate((el) => el === document.activeElement),
          'Reverse Tab missed the skip link',
        )
        console.log('NVDA reached first link by reverse Tab from the adjacent control')
      }
    }
    while (!(await target.evaluate((el) => el === document.activeElement && document.hasFocus()))) {
      if (++count > 90) throw Error('Keyboard did not reach ' + phrase)
      if (selectControl) {
        if (count > 14) throw Error('Could not reach selector ' + phrase + ' with NVDA')
        await reader.clearSpokenPhraseLog()
        await reader.press('Tab', { capture: 'all', captureOptions: { initialTimeout: 1800 } })
        await wait(250)
      } else await press('Tab')
    }
    if (!reader && phrase === 'skip to processes') {
      // Exercise the NVDA fallback with the full sidebar and the narrow layout.
      await press('Tab')
      await checkAfterSkipLink()
      await press('Shift+Tab')
      assert(await target.evaluate((el) => el === document.activeElement), 'Reverse Tab missed the skip link')
    }
    total += count
    console.log('Tab stops', count, phrase)
    if (reader && !firstLink && !selectControl) {
      // Repeat the final Tab with speech capture. No scripted focus moves.
      await press('Shift+Tab')
      await wait(400)
      await reader.clearSpokenPhraseLog()
      await reader.press('Tab', { capture: 'all', captureOptions: { initialTimeout: 2200 } })
      await wait(180)
      assert(await target.evaluate((el) => el === document.activeElement), 'Lost focus on ' + phrase)
    }
    if (reader) {
      const words = (await reader.spokenPhraseLog())
        .join(' ')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
      assert(words.includes(phrase), 'No expected announcement for ' + phrase)
    }
    if (phrase.startsWith('skip to')) {
      assert(
        await target.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return (
            r.top >= 0 &&
            r.left >= 0 &&
            r.bottom <= innerHeight &&
            r.right <= innerWidth &&
            el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
          )
        }),
        'Skip link is covered or clipped',
      )
    }
    if (key) await press(key)
    if (phrase.startsWith('skip to'))
      assert.equal(
        await page.evaluate(() => document.activeElement.id),
        phrase === 'skip to processes' ? 'process-areas' : 'workflow-actions',
      )
    await wait(200)
  }
  const go = async () => {
    await page.goto(base + '/?view=portfolio')
    await page.bringToFront()
    await wait(650)
  }
  await go()
  await reach(button('Blueprint library'), 'blueprint library')
  await reach(button('Start with a procedure'), 'start with a procedure')
  const input = page.getByLabel('Choose procedure', { exact: true })
  await reach(input, 'choose procedure', null)
  await input.setInputFiles({
    name: 'Returns.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('The clerk checks evidence. A manager must approve the return.'),
  })
  await reach(page.getByText('Preview 2 suggested steps', { exact: true }), 'suggested steps')
  await reach(button('Use suggestions for review'), 'use suggestions for review')
  const approval = page.getByRole('combobox', { name: 'Classification' }).last()
  await reach(approval, 'classification', null)
  assert.equal(await approval.inputValue(), 'Approval')
  await reach(page.getByLabel(/I checked the order/), 'checked the order', 'Space')
  await reach(button('Save process'), 'save process')
  await reach(button('Done'), 'done')
  async function review() {
    await go()
    await reach(page.getByRole('link', { name: 'Skip to processes' }), 'skip to processes')
    await reach(page.getByRole('button', { name: /Returns/ }).first(), 'returns')
    await reach(page.getByRole('link', { name: 'Skip to workflow actions' }), 'skip to workflow actions')
    if (await button('Process details').isVisible())
      await reach(button('Process details'), 'process details')
    await reach(button('Create workflow'), 'create workflow')
    await reach(button('Continue'), 'continue')
  }
  await review()
  await reach(page.getByLabel('Review after', { exact: true }), 'review after', 'End')
  const task = page.getByLabel('Agent task', { exact: true })
  await reach(task, 'agent task', 'Home')
  for (let i = 0; i < 8 && (await task.inputValue()) !== 'explain-exceptions'; i++)
    await press('ArrowDown')
  assert.equal(await task.inputValue(), 'explain-exceptions')
  const pending = page.waitForResponse(
    (r) => r.url().endsWith('/api/blueprints') && r.request().method() === 'POST',
    { timeout: 30000 },
  )
  await reach(button('Save revision with agent'), 'save revision with agent')
  const response = await pending
  assert(response.ok())
  const revision = await response.json()
  assert.equal(revision.version, 2)
  assert.equal(revision.nodes.filter((n) => n.kind === 'agent').length, 1)
  assert(
    revision.nodes.some(
      (n) => n.kind === 'approval' && n.lane.toLowerCase() === 'manager' && n.id === 'step-2',
    ),
  )
  assert.deepEqual(
    revision.edges
      .filter((e) => e.from === 'step-2')
      .map((e) => e.to)
      .sort(),
    ['document-approval', 'document-revise'],
  )
  if (!reader) {
    await page.setViewportSize({ width: 640, height: 425 })
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  }
  await review()
  await page.getByText(/1 advisory agent step/).waitFor()
  await page
    .getByRole('dialog')
    .getByText(/Explain declared exception paths/)
    .first()
    .waitFor()
  assert(total < 80, 'Too many stops through the saved Returns process')
  console.log('Returns approval and advisory agent reopened. Total Tab stops', total)
}
