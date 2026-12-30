import { strict as assert } from 'node:assert'
import { createRequire } from 'node:module'
import { checkAccess } from '../../app/windows/accessibility-check.mjs'
import { operatingStop } from './operating.mjs'
import { timeline } from './history.mjs'
import { campus } from './enterprise.mjs'
import { trace } from './layout.mjs'
import { project } from './model.mjs'
import { fixtures, study } from './dist/fixtures.mjs'
const { chromium, expect } = createRequire(new URL('../../app/package.json', import.meta.url))(
  '@playwright/test',
)
const { current, blueprint, process: p, stops } = fixtures[0]
const first = study.companies[0]
const group = campus(study.companies, study.shared, study.capabilities)
assert.deepEqual(
  campus([...study.companies].reverse(), study.shared, [...study.capabilities].reverse()),
  group,
)
assert.deepEqual(
  group[0].extra,
  campus([{ ...first, nodes: [...first.nodes].reverse() }], study.shared, [study.capabilities[0]])[0].extra,
)
for (const unmapped of [[], [...first.unmapped, first.unmapped[0]], [...first.unmapped, first.route[0].id]]) {
  assert.throws(() => campus([{ ...first, unmapped }], study.shared, [study.capabilities[0]]), /coverage/)
}
const wrongKey = structuredClone(first)
wrongKey.nodes.find((n) => n.id === first.unmapped[0]).key = group[1].extra[0].key
assert.throws(() => campus([wrongKey], study.shared, [study.capabilities[0]]), /coverage/)
assert.equal(group[0].review, first.route[3].key)
assert.notEqual(group[0].review, group[1].review)
assert.equal(group[2].review, undefined)
assert.equal(group[2].outside, group[2].total)
assert.throws(() => campus(study.companies, study.shared, study.capabilities.slice(1)))
assert.throws(() => campus([first, first], study.shared, study.capabilities.slice(0, 2)))
assert.throws(() => campus(study.companies, study.shared, [...study.capabilities, study.capabilities[0]]))
for (const field of ['companyVersion', 'processVersion', 'revision']) {
  const stale = structuredClone(study.capabilities)
  stale[0][field]++
  assert.throws(() => campus(study.companies, study.shared, stale))
}
const models = study.snapshots.map((s) => s.model)
const versions = timeline(models)
assert.throws(() => timeline([models[0], study.companies[1]]), /company/)
assert.throws(() => timeline([models[1], models[0]]), /order/)
assert.deepEqual(versions[2].removed, ['Check the second receipt'])
assert.equal(versions[2].route.filter((s) => s.change === 'Added').length, 1)
assert.equal(versions[2].route.filter((s) => s.change === 'Links changed').length, 3)
for (const version of versions) {
  for (const step of versions[0].route) {
    const current = version.route.find((n) => n.id === step.id)
    assert.deepEqual(current.point, step.point)
    assert.equal(JSON.parse(current.key)[5], version.revision)
  }
  assert.equal(new Set(version.route.map((n) => JSON.stringify(n.point))).size, version.route.length)
  assert.ok(version.route.some((s) => s.kind === 'approval'))
}
assert.equal(first.route[3].shared, study.companies[1].route[3].shared)
assert.equal(first.route[3].key === study.companies[1].route[3].key, false)
assert.ok(first.unmapped.includes('invoice-stop'))
assert.throws(() => project(current, { ...blueprint, version: 22 }, p.id, stops), /revision/)
assert.throws(() => project(fixtures[1].current, blueprint, p.id, stops), /revision/)
assert.throws(() => project(current, blueprint, p.id, [...stops, stops[0]]), /mapping/)
assert.deepEqual(
  project(current, { ...blueprint, nodes: [...blueprint.nodes].reverse() }, p.id, stops).route,
  first.route,
)
for (const company of study.companies) {
  const generated = trace(company)
  const reversed = trace({
    ...company,
    nodes: [...company.nodes].reverse(),
    edges: [...company.edges].reverse(),
  })
  assert.deepEqual(
    generated.route.map((s) => [s.key, s.point]),
    reversed.route.map((s) => [s.key, s.point]),
  )
  assert.equal(new Set(generated.route.map((s) => s.point.join())).size, company.nodes.length)
  assert.equal(
    generated.route.reduce((n, s) => n + s.links.length, 0),
    company.edges.length,
  )
}
const context = { allowed: true, environment: study.operation.environment, at: '2026-01-07T12:00:00Z' }
for (const wrong of [{ allowed: false }, { environment: 'Other' }, { at: '2026-01-01T00:00:00Z' }])
  assert.equal(operatingStop(first, study.operation, { ...context, ...wrong }, 0), undefined)
for (const wrong of [study.companies[1], models[2]])
  assert.equal(operatingStop(wrong, study.operation, context, 0), undefined)
const sample = study.operation
const receipt = operatingStop(first, sample, context, 0)
assert.equal(receipt.timeline.filter((e) => e.selected).length, 2)
assert.equal(receipt.canPropose, true)
for (const changes of [
  { population: NaN },
  { count: 0 },
  { timeline: [] },
  { timeline: sample.timeline.slice(1).reverse() },
  { timeline: [{ step: 'unmapped', at: sample.recorded }] },
  { timeline: [sample.timeline[3], ...sample.timeline] },
])
  assert.equal(operatingStop(first, { ...sample, ...changes }, context, 0), undefined)
const single = operatingStop(
  first,
  {
    ...sample,
    timeline: sample.timeline.filter((_, i) => i !== 1),
    quality: null,
    correct: null,
    difference: 'Different route.',
  },
  context,
  0,
)
assert.equal(single.canPropose, false)
assert.match(single.result, /Quality unknown. Different route/)
assert.match(single.coverage, /quality incomplete/)
const browser = await chromium.launch({
  channel: process.env.TOUR_CHROMIUM === '1' ? undefined : 'msedge',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const errors = []
try {
  for (const small of [false, true]) {
    const page = await browser.newPage({
      viewport: small ? { width: 360, height: 740 } : { width: 1440, height: 900 },
      reducedMotion: small ? 'reduce' : 'no-preference',
    })
    // Software-rendered frames can delay both screenshots and click completion on CI.
    page.setDefaultTimeout(process.env.TOUR_CHROMIUM === '1' ? 30000 : 4000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    await page.goto(new URL('dist/Tour.html', import.meta.url).href)
    const at = (s) => page.locator('#' + s)
    await expect(at('change')).toHaveText(small ? 'Show 3D' : 'Show 2D')
    if (!small) await expect(page.locator('#pins button:visible')).toHaveCount(5)
    await checkAccess(page, 'Tour overview')
    await at('enterprise').click()
    await expect(at('group-list').locator('h3')).toHaveCount(3)
    await expect(at('group-list').getByText('Visit shared review')).toHaveCount(2)
    if (!small) {
      await expect(at('group-scene')).toBeVisible()
      await page.screenshot({ path: 'dist/enterprise.png' })
    }
    await checkAccess(page, 'Enterprise')
    assert.ok(await at('campus').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
    for (const [i, entry] of group.entries()) {
      const details = at('group-list').locator('details').nth(i)
      await details.locator('summary').press('Enter')
      await expect(details.locator('button')).toHaveCount(entry.outside)
      const step = entry.extra.at(-1)
      await expect(details.locator('button').last()).toContainText(step.title)
      await checkAccess(page, 'Find a step')
      await details.locator('button').last().press('Enter')
      await expect(at('company')).toHaveValue(entry.id)
      await expect(at('rev')).toContainText('Blueprint v' + entry.revision)
      await expect(at('story')).toBeFocused()
      await expect(at('story')).toContainText(step.title)
      await at('open').click()
      await expect(page.locator('li.active')).toContainText(step.title)
      await page.keyboard.press('Escape')
      await at('enterprise').click()
    }
    await page.getByRole('button', { name: 'Visit shared review · West Advisory' }).click()
    await expect(at('story')).toContainText('Independent manager')
    await at('enterprise').click()
    await page.getByRole('button', { name: 'Trace all steps · Peak Supply' }).click()
    await expect(at('area')).toHaveText('Plan to produce')
    await at('company').selectOption({ index: 0 })
    if (!small) {
      await at('visit').click()
      await expect(page.locator('#pins button:visible')).toHaveCount(0)
      await checkAccess(page, 'Close view')
      for (let i = 0; i < 5; i++) {
        if (i) await at('next').click()
        await page.waitForTimeout(300)
        await page.screenshot({ timeout: 30000, path: 'dist/visit' + i + '.png' })
      }
      await at('reset').click()
      await expect(at('visit')).toHaveAttribute('aria-pressed', 'false')
      await at('stations').locator('button').first().click()
      await expect(page.locator('#pins button:visible')).toHaveCount(5)
    }
    await at('next').focus()
    await page.keyboard.press('Enter')
    await expect(at('story')).toContainText('10 billed · 8 received')
    if (!small) await page.screenshot({ timeout: 30000, path: 'dist/receiving.png' })
    await at('open').click()
    await expect(page.locator('li.active')).toContainText('Check matching facts')
    await checkAccess(page, 'Exact step')
    await page.keyboard.press('Escape')
    await expect(at('open')).toBeFocused()
    // No audio output or reliance on installed voices in an unattended check.
    await page.evaluate(() => {
      window.sampleLines = []
      window.sampleVoice = false
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          getVoices: () => [
            { lang: 'en-US', localService: false },
            ...(window.sampleVoice ? [{ lang: 'en-US', localService: true }] : []),
          ],
          speak: (u) => {
            if (!u.voice.localService) throw Error('Network voice selected')
            window.sampleLines.push(u.text)
            window.utterance = u
          },
          cancel: () => {
            window.utterance = null
          },
        },
      })
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true,
        value: class {
          constructor(text) {
            this.text = text
          }
        },
      })
    })
    await at('operate').click()
    await at('listen').click()
    await expect(at('voiceState')).toContainText('No local English voice')
    await page.evaluate(() => {
      window.sampleVoice = true
    })
    await at('listen').click()
    await page.evaluate(() => {
      for (let step = 0; step < 5; step++) window.utterance.onend()
    })
    await expect(at('story')).toContainText('outcome is unknown')
    assert.equal(await page.evaluate(() => window.sampleLines.length), 5)
    await at('listen').click()
    await expect(at('listen')).toHaveText('Stop reading')
    await at('listen').click()
    assert.equal(await page.evaluate(() => window.utterance), null)
    await expect(at('evidence')).toContainText('2 recorded visits')
    await expect(at('evidence')).toContainText('6 of 20 cases')
    await expect(at('evidence')).toContainText('5 of 6 marked correct')
    await expect(at('story')).toContainText('duplicate logging')
    const history = page.getByText('Inspect case history')
    await history.focus()
    await page.keyboard.press('Enter')
    const log = at('evidence').locator('ol')
    await expect(log).toBeVisible()
    await expect(log.locator('li')).toHaveCount(7)
    await expect(log.locator('strong')).toHaveText([/12:01:00.*Read invoice/, /12:01:00.*Read invoice/])
    await expect(log.locator('li').last()).toContainText('Escalate unresolved exception')
    await expect(at('evidence')).toContainText('Marked incorrect')
    await checkAccess(page, 'Invoice event history')
    await history.click()
    const proposal = page.getByText('Try a design change')
    await proposal.click()
    const pending = page.waitForEvent('download')
    await page.getByText('Download proposed blueprint').click()
    const file = await pending
    const bytes = []
    for await (const c of await file.createReadStream()) bytes.push(c)
    assert.equal(Buffer.concat(bytes).toString(), study.proposal)
    await file.saveAs('dist/proposal.json')
    await proposal.click()
    await at('next').click()
    await at('next').click()
    await expect(at('evidence')).toContainText('Partial deployment')
    await at('next').click()
    await expect(at('story')).toContainText('held the invoice')
    await at('next').click()
    await expect(at('story')).toContainText('outcome is unknown')
    await expect(at('evidence')).toContainText('Missing binding')
    await expect(at('story')).toContainText('Marked incorrect')
    await history.click()
    await expect(log.locator('strong')).toHaveCount(0)
    await at('evidence').locator('button').click()
    await at('asof').selectOption({ index: 1 })
    await expect(at('evidence')).toContainText('Stale')
    await expect(proposal).toHaveCount(0)
    await checkAccess(page, 'Synthetic operating evidence')
    if (!small) await page.screenshot({ timeout: 30000, path: 'dist/operation.png', fullPage: true })
    await at('listen').click()
    await at('asof').selectOption('')
    await expect(at('listen')).toBeDisabled()
    assert.equal(await page.evaluate(() => window.utterance), null)
    await expect(at('evidence')).toBeEmpty()
    await expect(at('story')).toContainText('Evidence unavailable')
    await at('company').selectOption({ index: 1 })
    await expect(at('operations')).toBeHidden()
    await expect(at('evidence')).toBeEmpty()
    await at('company').selectOption({ index: 0 })
    await at('next').click()
    await at('dates').click()
    await expect(at('when')).toBeFocused()
    if (!small) await at('rotate').click()
    const spot = () =>
      at(small ? 'route' : 'pins')
        .locator('button')
        .filter({ hasText: small ? 'AP owner reviews' : 'Approval' })
        .evaluate((el) => [el.offsetLeft, el.offsetTop])
    await page.waitForTimeout(240)
    const initialSpot = await spot()
    await at('when').press('ArrowRight')
    await expect(at('summary')).toContainText('Added Check the second receipt')
    await expect(at('story')).toContainText('Links changed')
    await at('when').press('ArrowRight')
    await expect(at('summary')).toContainText('Removed Check the second receipt')
    await expect(at('story')).toContainText('Check for reversed receipts')
    await page.waitForTimeout(240)
    const finalSpot = await spot()
    assert.ok(
      finalSpot.every((p, i) => Math.abs(p - initialSpot[i]) < 6),
      JSON.stringify({ initialSpot, finalSpot }),
    )
    await at('scope').selectOption('Enterprise')
    await expect(at('summary')).toContainText('Peak Supply (added)')
    await at('open').click()
    await expect(at('title')).toContainText('Blueprint v3')
    await expect(page.locator('li.active')).toContainText('Check matching facts')
    await at('close').click()
    await checkAccess(page, 'Revision comparison')
    if (!small) await page.screenshot({ timeout: 30000, path: 'dist/history.png', fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await at('scope').selectOption('Company')
    await expect(at('summary')).not.toContainText('Peak Supply')
    await at('dates').click()
    await expect(at('story')).toContainText('10 billed · 8 received')
    await at('trycase').click()
    await expect(at('story')).toContainText('8 + 2 units received')
    await at('next').click()
    await expect(at('story')).toContainText('10 billed · 10 received')
    await at('receipts').selectOption('reversal')
    await expect(at('story')).toContainText('8 + 2 − 2')
    for (const variant of ['manual', 'assisted']) {
      await at('approach').selectOption(variant)
      if (variant === 'manual') {
        for (let step = 0; step < 2; step++) await at('next').click()
        await at('approach').selectOption('assisted')
        await expect(at('story')).toContainText('Proposed · Agent drafts')
        await expect(at('story')).toContainText('Current · AP analyst')
        await at('approach').selectOption('manual')
      } else {
        await expect(at('story')).toContainText('Waiting for independent review')
        await at('prev').click()
      }
      await expect(at('story')).toContainText(variant === 'manual' ? 'Analyst prepares' : 'Agent drafts')
      if (!small && variant === 'assisted')
        await page.screenshot({ timeout: 30000, path: 'dist/rehearsal.png' })
      await at(small ? 'route' : 'stations')
        .locator('button')
        .last()
        .click()
      await expect(at('story')).toContainText('Waiting for independent review')
      await expect(at('next')).toBeHidden()
      await checkAccess(page, 'Rehearsal decision')
      await at(variant === 'manual' ? 'retain' : 'reject').click()
      await expect(at('story')).toContainText(variant === 'manual' ? 'Draft retained' : 'Sent back')
    }
    if (!small) {
      await at('change').click()
      await expect(at('story')).toContainText('Sent back')
      await at('change').click()
      await expect(at('story')).toContainText('Sent back')
    }
    await at('receipts').selectOption('short')
    await expect(at('story')).toContainText('8 units received')
    await at(small ? 'route' : 'stations')
      .locator('button')
      .last()
      .click()
    await expect(at('story')).toContainText('Waiting for independent review')
    await at('reject').click()
    await at('lens').selectOption('combined')
    await expect(at('estimate')).toContainText('$2.50 less')
    await at('comparison').locator('summary').click()
    if (!small) await page.screenshot({ timeout: 30000, path: 'dist/cost.png', fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await at('volume').fill('0')
    await expect(at('estimate')).toContainText('unavailable')
    await at('volume').fill('100')
    await expect(at('estimate')).toContainText('$1.50 more')
    await at('usage').fill('')
    await expect(at('estimate')).toContainText('unavailable')
    await at('usage').fill('0.50')
    await checkAccess(page, 'Sample invoice costs')
    await at('lens').selectOption('both')
    await expect(at('story')).toContainText('Check the recorded decision')
    for (const receipt of ['short', 'split', 'reversal']) {
      await at('receipts').selectOption(receipt)
      for (const method of ['assisted', 'manual']) {
        await at('approach').selectOption(method)
        await at(small ? 'route' : 'stations')
          .locator('button')
          .last()
          .click()
        await expect(at('story')).toContainText('Waiting for independent review')
        await at('reject').click()
        await expect(at('story')).toContainText('Sent back')
      }
    }
    await at('original').click()
    await at('next').click()
    await expect(at('story')).toContainText('10 billed · 8 received')
    await at('trace').click()
    await expect(at('story')).toContainText('Check matching facts')
    await at('branches').locator('button').click()
    await expect(at('story')).toContainText('Evidence complete')
    await at('branches').getByText('Otherwise').click()
    await expect(at('story')).toContainText('Escalate unresolved')
    await at('prev').click()
    await expect(at('story')).toContainText('Evidence complete')
    await at('company').selectOption({ index: 2 })
    await expect(at('rev')).toContainText('14 steps')
    await expect(at('trace')).toBeHidden()
    const selector = small ? 'route' : 'stations'
    await at(selector).getByText('Quality and finance approval').click()
    await expect(at('story')).toContainText('Quality and finance approval')
    if (!small) {
      await expect(at('change')).toHaveText('Show 2D')
      await page.waitForTimeout(250)
      await page.screenshot({ timeout: 30000, path: 'dist/trace.png' })
    }
    await checkAccess(page, 'Generated approval paths')
    await expect(at('branches')).toContainText('Rejected or timed out → 14')
    await at('branches').getByText('Rejected or timed out').click()
    await expect(at('story')).toContainText('Stop and escalate')
    await at('prev').click()
    await at('branches').getByText('Approved').click()
    await expect(at('story')).toContainText('Proposed draft transfer request')
    await at('open').click()
    await expect(page.locator('li.active')).toContainText('Proposed draft transfer request')
    await at('close').click()
    await at('company').selectOption({ index: 1 })
    await expect(at('story')).toContainText('remote hire')
    await expect(page.locator('body')).not.toContainText('10 billed')
    await at('next').click()
    await expect(at('story')).toContainText('AI agent')
    if (!small) {
      await expect(page.locator('#pins button:visible')).toHaveCount(5)
      await page.screenshot({ timeout: 30000, path: 'dist/service.png' })
      await at('shared').click()
    } else {
      await at('next').click()
      await at('next').click()
    }
    await expect(at('story')).toContainText('Independent manager')
    await at('open').click()
    await expect(page.locator('li.active')).toContainText('Independent manager approval')
    await at('close').click()
    if (!small) {
      await at('rotate').click()
      await at('reset').click()
      await page.evaluate(() =>
        document
          .querySelector('canvas')
          .getContext('webgl2')
          .getExtension('WEBGL_lose_context')
          .loseContext(),
      )
      await expect(at('notice')).toContainText('preserved')
      await expect(at('story')).toContainText('Independent manager')
    } else {
      await page.screenshot({ timeout: 30000, path: 'dist/phone.png' })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    await checkAccess(page, 'Service company in 2D')
    await at('play').click()
    await at('play').click()
    await expect(at('play')).toHaveText('Resume tour')
    await at('play').click()
    await expect(at('story')).toContainText('AI agent', { timeout: 9000 })
    await at('play').click()
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log(
    'Three companies, branch tracing, revision checks, keyboard, tour, 2D fallback, narrow screen and offline checks passed',
  )
} finally {
  await browser.close()
}
