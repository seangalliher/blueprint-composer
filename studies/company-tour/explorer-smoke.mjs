import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { checkAccess } from '../../app/windows/accessibility-check.mjs'
import { assemble, supportsReview } from './assembly.mjs'
import { orderCase } from './case-track.mjs'
import { projection } from './projection.mjs'
import { examples, readExample, review } from './dist/projection-fixtures.mjs'
const { chromium, expect } = createRequire(new URL('../../app/package.json', import.meta.url))(
  '@playwright/test',
)
const [first, second] = examples
assert.deepEqual(orderCase(first, [...first.frames].reverse()), first.frames)
assert.equal(first.frames[1].at, first.frames[2].at)
assert.equal(first.frames[1].event, 'slip')
assert.equal(first.frames[2].event, 'recorded')
assert.equal(first.frames[3].kind, 'Agent advice')
assert.equal(first.frames[4].kind, 'Human action')
assert.throws(() => orderCase(first, [first.frames[0], first.frames[0]]))
assert.throws(() => orderCase(first, []))
assert.throws(
  () =>
    orderCase(
      first,
      first.frames.filter((f) => f.event !== 'decision'),
    ),
  /Incomplete/,
)
assert.throws(
  () =>
    orderCase(
      first,
      first.frames.map((f) => (f.event === 'recorded' ? { ...f, order: 1 } : f)),
    ),
  /ambiguous/,
)
for (const change of [{ actor: 'unknown' }, { step: 'unknown' }, { evidence: [] }]) {
  assert.throws(() => orderCase(first, [{ ...first.frames[0], ...change }]))
}
assert.ok(supportsReview(first, review))
assert.ok(!supportsReview(first, {}))
for (const key of ['source', 'revision', 'process', 'digest'])
  assert.ok(!supportsReview({ ...first, [key]: 'stale' }, review))
assert.ok(!supportsReview(second, review))
assert.equal(first.rows.length, 29)
assert.equal(first.floors.length, 4)
assert.equal(second.floors.length, 3)
assert.ok(first.links.some((l) => l.cross && l.type === 'uses'))
assert.ok(second.links.some((l) => l.cross && l.type === 'approves'))
assert.ok(!JSON.stringify(first).includes('agentStep'))
const partial = {
  source: 'test',
  revision: 1,
  process: 'p',
  objects: [
    { id: 'c', kind: 'company', name: 'Example' },
    { id: 'p', kind: 'process', parent: 'c', name: 'Remote requests', private: 'omit' },
  ],
  relations: [],
  events: [{ id: 'p', text: 'Example', metric: 'Unobserved' }],
}
assert.equal(projection(partial).floors.length, 1)
assert.ok(!JSON.stringify(projection(partial)).includes('omit'))
assert.throws(() => projection({ ...partial, relations: [{ from: 'unknown', to: 'p' }] }))
assert.throws(() => projection({ ...partial, objects: [...partial.objects, partial.objects[1]] }))
assert.equal(assemble(first).length, 8)
assert.ok(!assemble(second).some((step) => step.title === 'Core records'))
for (const sample of [...examples, projection(partial)]) {
  const stages = assemble(sample)
  let prior = []
  for (const { display, selected } of stages) {
    const keys = display.rows.map((o) => o.id)
    assert.equal(new Set(keys).size, keys.length)
    assert.ok(keys.includes(selected))
    assert.ok(prior.every((id) => keys.includes(id)))
    assert.ok(display.links.every((edge) => keys.includes(edge.from) && keys.includes(edge.to)))
    assert.ok(display.rows.every((o) => o.path.every((id) => keys.includes(id))))
    assert.equal(display.revision, sample.revision)
    assert.equal(display.digest, sample.digest)
    prior = keys
  }
  assert.equal(stages.at(-1).display, sample)
}
const browser = await chromium.launch({
  channel: process.env.TOUR_CHROMIUM === '1' ? undefined : 'msedge',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  for (const web of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1370, height: 840 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const url = web ? 'https://example.test/Explorer.web.html' : pathToFileURL('dist/Explorer.html').href
    await page.route('**/*', (route) => {
      const key = route.request().url().split('/').pop().split('#')[0]
      if (web && ['Explorer.web.html', 'Explorer.js'].includes(key))
        return route.fulfill({
          body: readFileSync('dist/' + key),
          contentType: key.endsWith('js') ? 'text/javascript' : 'text/html',
        })
      if (!web && route.request().url().startsWith('file:')) return route.continue()
      errors.push('External request')
      return route.abort()
    })
    const loc = (id) => page.locator('#' + id)
    await page.goto(url + '#source=summit-pumps&revision=1&process=resolve&object=AG-104')
    await expect(loc('guide')).toBeHidden()
    await expect(loc('name')).toHaveText('Discrepancy analyst')
    await page.goto('about:blank')
    await page.goto(url)
    await expect(loc('metric')).toHaveText('8 of 10 pumps recorded')
    await expect(loc('name')).toHaveText('Summit Pumps')
    const enter = (id) => loc(id).press('Enter')
    await expect(loc('guideAction')).toHaveText('Trace the invoice')
    await enter('guideExit')
    await expect(loc('guideLaunch')).toBeFocused()
    await page.goto('about:blank')
    await page.goto(url)
    await expect(loc('guide')).toBeHidden()
    await loc('time').press('End')
    await loc('find').fill('AG-104')
    await loc('find').press('Enter')
    await loc('snapshots').locator('summary').press('Enter')
    await loc('earlier').selectOption('2')
    const savedURL = page.url()
    await enter('guideLaunch')
    await enter('guideAction')
    await expect(page.locator(':focus')).toContainText('Finance')
    await page.keyboard.press('Enter')
    await expect(loc('guideAction')).toBeFocused()
    await enter('guideAction')
    await expect(loc('find')).toBeFocused()
    await expect(loc('find')).toHaveAccessibleDescription(/Accounts payable is in Finance/)
    if (!web) await checkAccess(page, 'Invoice guide and search')
    await loc('find').fill('invoice exceptions')
    await loc('find').press('Enter')
    await expect(loc('name')).toHaveText('Resolve invoice exceptions')
    await expect(loc('guideCount')).toContainText('3 / 7')
    await expect(loc('guideAction')).toBeFocused()
    // Leave the guided sequence, then locate the same workflow again.
    await loc('drawing').locator('[data-object="operations"]').click()
    await expect(loc('name')).toHaveText('Operations')
    await expect(loc('guideCount')).toContainText('3 / 7')
    for (const [i, label] of [
      'Invoice review',
      'Discrepancy analyst',
      'Moment 4',
      'Next moment',
      'AP owner',
    ].entries()) {
      await enter('guideAction')
      const control = page.locator(':focus')
      await expect(control).toHaveAccessibleName(new RegExp(label))
      await expect(control).toHaveAttribute('aria-describedby', 'guideText')
      await page.keyboard.press('Enter')
      await expect(loc('guideAction')).toBeFocused()
      if (i === 2) await expect(loc('story')).toContainText('both receipts')
    }
    await expect(loc('name')).toHaveText('AP owner')
    await expect(loc('guideText')).toContainText('Payment stays on hold')
    await enter('guideExit')
    await expect(loc('guideLaunch')).toBeFocused()
    await expect(loc('find')).toHaveValue('AG-104')
    await expect(loc('earlier')).toHaveValue('2')
    await expect(page).toHaveURL(savedURL)
    await enter('space')
    await enter('guideLaunch')
    await enter('guideAction')
    await expect(loc('pins').getByRole('button', { name: 'Finance' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(loc('guideCount')).toContainText('2 / 7')
    await page.keyboard.press('Escape')
    await expect(loc('guideLaunch')).toBeFocused()
    await expect(loc('space')).toHaveAttribute('aria-pressed', 'true')
    await page.goto('about:blank')
    await page.goto(url)
    await enter('build')
    await expect(loc('runBuild')).toBeFocused()
    await expect(loc('tree').locator('button')).toHaveCount(1)
    await enter('runBuild')
    await expect(loc('runBuild')).toHaveText('Pause build')
    await enter('runBuild')
    await enter('nextBuild')
    await expect(loc('name')).toHaveText('Purchasing and receiving records')
    if (!web) await checkAccess(page, 'Core records in assembly')
    await enter('space')
    await expect(loc('scene')).toBeVisible()
    await enter('prevBuild')
    await expect(loc('progress')).toContainText('Company plan')
    await enter('plan')
    for (let i = 1; i < 8; i++) {
      await enter('nextBuild')
      if (i === 4) {
        await expect(loc('explain')).toContainText('AP owner')
        await expect(loc('links')).toContainText('Later in the build')
        await expect(loc('links')).toContainText('AP owner reviews proposed resolution')
      }
    }
    await expect(loc('explain')).toContainText('billed 10 pumps. Receipts cover only 8.')
    await enter('runBuild')
    await expect(loc('progress')).toContainText('1 / 8')
    await enter('skipBuild')
    await expect(loc('play')).toBeFocused()
    await expect(loc('name')).toHaveText('Summit Pumps')
    await enter('build')
    await enter('nextBuild')
    await enter('build')
    await expect(loc('name')).toHaveText('Summit Pumps')
    await loc('next').press('Enter')
    await loc('previous').press('Enter')
    await expect(loc('time')).toBeFocused({ timeout: 1000 })
    for (const [i, frame] of first.frames.entries()) {
      if (i) await loc('next').press('Enter')
      for (const part of ['actor', 'step']) {
        await expect(page.locator('#drawing [data-work="' + part + '"]')).toHaveAttribute(
          'data-object',
          frame[part],
        )
      }
      await expect(loc('proof')).toContainText(frame.kind)
      await expect(loc('proof')).toContainText(frame.evidence.join(' / '))
      const step = first.rows.find((row) => row.id === frame.id)
      await expect(loc('time')).toHaveAttribute(
        'aria-valuetext',
        'Moment ' +
          (i + 1) +
          ' of ' +
          first.frames.length +
          ' · ' +
          step.name +
          ' · ' +
          frame.metric +
          '. ' +
          frame.text,
      )
    }
    await expect(loc('time')).toBeFocused()
    await expect(loc('story')).toContainText('reversed')
    await expect(loc('proof')).toContainText('R2')
    for (const view of ['plan', 'space']) {
      await enter(view)
      const timings = await page.evaluate(async () => {
        const seek = document.getElementById('time')
        const times = []
        for (let n = 0; n < 14; n++) {
          const start = performance.now()
          seek.value = String(n % 7)
          seek.dispatchEvent(new Event('input'))
          await new Promise(requestAnimationFrame)
          times.push(performance.now() - start)
        }
        return times.sort((a, b) => a - b)
      })
      console.log(view, 'seek to frame median/max ms', Math.round(timings[7]), Math.round(timings[13]))
    }
    await loc('time').press('Home')
    await enter('next')
    await expect(loc('handoff')).toBeVisible()
    await expect(loc('handoff').locator('path')).toHaveCount(1)
    await enter('play')
    await expect(loc('handoff').locator('path')).toHaveCSS('animation-name', 'none')
    await enter('plan')
    await expect(loc('play')).toHaveText('Play case')
    await expect(loc('actor')).toHaveText('Dock supervisor')
    await expect(loc('time')).toHaveValue('1')
    for (const variant of ['missing', 'offline']) {
      await loc('caseChoice').selectOption(variant)
      await loc('time').press('End')
      const end = first.alternatives[variant].at(-1)
      await expect(loc('story')).toContainText(variant === 'offline' ? 'analyst is offline' : 'unverified')
      await expect(loc('metric')).toHaveText(
        variant === 'offline' ? '10 of 10 pumps recorded' : '8 of 10 pumps recorded',
      )
      await expect(loc('proof')).toContainText('Human action')
      await expect(loc('snapshots')).toBeHidden()
      await expect(loc('propose')).toBeHidden()
      await enter('space')
      await page.reload()
      await expect(loc('caseChoice')).toHaveValue(variant)
      await expect(loc('name')).toHaveText(first.rows.find((r) => r.id === end.id).name)
      await expect(loc('time')).toHaveValue(String(end.order))
      await expect(loc('play')).toHaveText('Replay case')
      await enter('play')
      await expect(loc('time')).toHaveValue('0')
      await enter('play')
      await enter('plan')
    }
    await loc('caseChoice').selectOption('original')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await enter('space')
    // Trace the cross-floor handoff. Close endpoints can hide the overlay.
    await enter('next')
    await expect(loc('handoff')).toBeVisible()
    await enter('play')
    await expect(loc('handoff').locator('path')).toHaveCSS('animation-name', 'travel')
    const facts = () =>
      page.evaluate(() =>
        ['clock', 'metric', 'story', 'actor', 'workStep', 'proof'].map(
          (key) => document.getElementById(key).textContent,
        ),
      )
    const beforeMotion = await facts()
    await loc('handoff')
      .locator('path')
      .evaluate((node) => {
        node.getAnimations()[0].currentTime = 2750
      })
    assert.deepEqual(await facts(), beforeMotion)
    await enter('play')
    await expect(loc('handoff').locator('path')).toHaveCSS('animation-name', 'none')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const mode of ['2d', '3d']) {
      const entry = new URLSearchParams({
        source: first.source,
        revision: String(first.revision),
        digest: first.digest,
        process: first.process,
        object: 'AG-104',
        view: mode,
        moment: '5',
        from: '2',
      })
      await page.goto(url + '#' + entry)
      await expect(loc('name')).toHaveText('Discrepancy analyst')
      await expect(loc('time')).toHaveValue('4')
      await enter('build')
      await enter('nextBuild')
      await enter('skipBuild')
      await expect(loc('clock')).toContainText('Simulated')
      await expect(loc('name')).toHaveText('Discrepancy analyst')
      await expect(loc('earlier')).toHaveValue('1')
      await expect(loc('build')).toHaveText('Return to build')
      await page.reload()
      await expect(loc('assembly')).toBeHidden()
      await expect(loc('guide')).toBeHidden()
      await expect(loc('time')).toHaveValue('4')
      await expect(loc(mode === '3d' ? 'space' : 'plan')).toHaveAttribute('aria-pressed', 'true')
      await enter('build')
      await expect(loc('progress')).toContainText('2 / 8')
      for (let i = 2; i < 8; i++) await enter('nextBuild')
      await loc('tree').locator('[data-object="ap-owner"]').press('Enter')
      await enter('nextBuild')
      await expect(loc('name')).toHaveText('AP owner')
      await expect(loc('story')).toContainText('As AP owner')
      await expect(loc('actor')).toHaveText('AP owner')
      await expect(loc('workStep')).toHaveText('AP owner reviews proposed resolution')
      await enter('play')
      await enter('play')
      await expect(loc('story')).toContainText('As AP owner')
      await enter('propose')
      await expect(loc('proposal')).toBeFocused()
      if (!web && mode === '2d') await checkAccess(page, 'Simulated improvement proposal')
      await loc('demand').selectOption('150')
      await expect(loc('projection')).toContainText('60 of 360')
      await expect(loc('projection')).toContainText('15 of 315')
      await enter('toCase')
      await expect(loc('propose')).toBeFocused()
      await expect(loc('name')).toHaveText('AP owner')
      await expect(loc('time')).toHaveValue('4')
      const downloadEvent = page.waitForEvent('download')
      await loc('review').locator('summary').press('Enter')
      await enter('save')
      const file = await downloadEvent
      const design = await readExample(readFileSync(await file.path(), 'utf8'))
      assert.equal(design.source.digest, first.digest)
      assert.equal(design.selected, 'ap-owner')
      assert.deepEqual(design.values, design.defaults)
      await enter('build')
      await expect(loc('progress')).toContainText('8 / 8')
      await expect(loc('name')).toHaveText('AP owner')
      await enter('runBuild')
      await enter('runBuild')
      await expect(loc('progress')).toContainText('1 / 8')
      await loc('company').selectOption({ index: 1 })
      await expect(loc('assembly')).toBeHidden()
      await expect(loc('name')).toHaveText(second.company)
      await expect(loc('guideLaunch')).toBeHidden()
      await expect(loc('guide')).toBeHidden()
      for (const key of ['projection', 'earlier', 'impact', 'before', 'after', 'terms'])
        await expect(loc(key)).toHaveText('')
      await expect(loc('propose')).toBeHidden()
      await expect(loc('build')).toHaveText('Build the model')
      await page.goto(url + '#' + entry + '&returnLayer=99&returnObject=ap-owner')
      await expect(loc('missing')).toBeVisible()
      await expect(loc('timeline')).toBeHidden()
      entry.delete('object')
      await page.goto(url + '#' + entry)
      await expect(loc('name')).toHaveText('Summit Pumps')
      entry.set('revision', '12345')
      await page.goto(url + '#' + entry)
      await expect(loc('missing')).toBeVisible()
    }
    await page.goto('about:blank')
    await page.goto(url)
    await loc('review').locator('summary').press('Enter')
    const original = page.waitForEvent('download')
    await loc('save').press('Enter')
    assert.deepEqual(
      readFileSync(await (await original).path()),
      readFileSync('../../samples/company-models/summit-pumps.blueprint.json'),
    )
    await loc('review').locator('summary').press('Enter')
    await loc('compare').locator('summary').press('Enter')
    await loc('demand').selectOption('150')
    await expect(loc('projection')).toContainText('60 of 360')
    await expect(loc('projection')).toContainText('15 of 315')
    await loc('outage').check()
    await expect(loc('projection')).toContainText('240 of 360')
    await loc('compare').locator('summary').press('Enter')
    await loc('next').press('Enter')
    await expect(loc('name')).toHaveText('Dock supervisor')
    await loc('previous').press('Enter')
    await expect(loc('metric')).toHaveText('8 of 10 pumps recorded')
    await loc('find').fill('AG-104')
    await expect(loc('tree').locator('button:visible')).toHaveCount(1)
    await loc('find').press('Enter')
    await expect(loc('name')).toHaveText('Discrepancy analyst')
    await loc('review').locator('summary').press('Enter')
    await expect(loc('scope')).toContainText('AG-104')
    const pending = page.waitForEvent('download')
    await loc('save').press('Enter')
    const download = await pending
    const copy = await readExample(readFileSync(await download.path(), 'utf8'))
    assert.equal(copy.selected, 'discrepancy-analyst')
    assert.equal(copy.source.model.revision, first.revision)
    assert.equal(copy.source.digest, first.digest)
    assert.equal(copy.values.current, 240)
    await loc('review').locator('summary').press('Enter')
    await loc('evidence').locator('button').click()
    await expect(loc('time')).toHaveValue('3')
    await loc('space').press('Enter')
    await expect(loc('space')).toHaveAttribute('aria-pressed', 'true')
    await expect(loc('pins').locator('button')).toHaveCount(4)
    await expect(loc('find')).toHaveValue('AG-104')
    if (!web) await checkAccess(page, 'Company model 3D')
    await page.reload()
    await expect(loc('name')).toHaveText('Discrepancy analyst')
    await expect(loc('time')).toHaveValue('3')
    for (const view of ['plan', 'space']) {
      await loc(view).press('Enter')
      await loc('time').press('Home')
      await loc('time').press('ArrowRight')
      await expect(loc('name')).toHaveText('Dock supervisor')
      await loc('links')
        .getByRole('button', { name: /Read invoice/ })
        .press('Enter')
      await expect(loc('path')).toContainText('Finance')
      await loc('time').press('ArrowRight')
      await loc('time').press('ArrowRight')
      await loc('time').press('ArrowRight')
      await loc('links')
        .getByRole('button', { name: /AP owner/ })
        .first()
        .press('Enter')
      await expect(loc('name')).toHaveText('AP owner')
      await loc('time').press('End')
      await expect(loc('story')).toContainText('reversed')
      await expect(loc('metric')).toHaveText('8 of 10 pumps recorded')
    }
    await loc('snapshots').locator('summary').press('Enter')
    await expect(loc('impact')).toContainText('Gap increased by 2')
    await expect(loc('after')).toContainText('retained draft relied')
    await loc('earlier').selectOption('3')
    await loc('inspect').press('Enter')
    await expect(loc('name')).toHaveText('Discrepancy analyst')
    await page.reload()
    await expect(loc('earlier')).toHaveValue('3')
    await expect(loc('time')).toHaveValue('6')
    await expect(loc('name')).toHaveText('Discrepancy analyst')
    await loc('earlier').selectOption('0')
    await expect(loc('impact')).toContainText('Same gap')
    await loc('snapshots').locator('summary').press('Enter')
    await loc('play').click()
    await expect(loc('play')).toHaveText('Pause case')
    await loc('play').click()
    await expect(loc('play')).toHaveText('Play case')
    await loc('play').click()
    await expect(loc('time')).toHaveValue('1', { timeout: 9000 })
    await loc('plan').press('Enter')
    await expect(loc('plan')).toBeFocused()
    await expect(loc('play')).toHaveText('Play case')
    await expect(loc('name')).toHaveText('Dock supervisor')
    await loc('period').locator('summary').press('Enter')
    await loc('when').selectOption('2')
    await expect(loc('package')).toBeHidden()
    await expect(loc('tree')).not.toContainText('Discrepancy analyst')
    await loc('trace').click()
    await expect(loc('links')).toContainText('AP specialist')
    await loc('space').click()
    await loc('when').selectOption('3')
    await expect(loc('space')).toHaveAttribute('aria-pressed', 'true')
    await expect(loc('name')).toHaveText('Draft an explanation')
    await expect(loc('links')).toContainText('Discrepancy analyst')
    await loc('time').press('End')
    await expect(loc('metric')).toHaveText('Time unavailable')
    await page.reload()
    await expect(loc('when')).toHaveValue('3')
    await expect(loc('metric')).toHaveText('Time unavailable')
    await loc('trace').click()
    await loc('links')
      .getByText(/Discrepancy analyst/)
      .click()
    await loc('when').selectOption('2')
    await expect(loc('change')).toContainText('Selection unavailable')
    await expect(loc('name')).toHaveText('Resolve invoice exceptions')
    await expect(loc('pins')).not.toContainText('Discrepancy analyst')
    await loc('plan').click()
    if (!web) await checkAccess(page, 'January company design')
    await loc('company').selectOption({ index: 1 })
    await expect(loc('period')).toBeHidden()
    await expect(loc('package')).toBeHidden()
    for (const view of ['plan', 'space']) {
      await loc(view).press('Enter')
      await loc('time').press('End')
      await loc('time').press('ArrowLeft')
      await loc('links')
        .getByRole('button', { name: /Independent manager/ })
        .press('Enter')
      await expect(loc('name')).toHaveText('Independent manager')
    }
    await loc('plan').click()
    if (!web) await checkAccess(page, 'Remote company plan')
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null
    })
    await page.reload()
    await loc('space').click()
    await expect(loc('plan')).toBeFocused()
    await expect(loc('notice')).toContainText('3D unavailable')
    await expect(loc('name')).toHaveText('Independent manager')
    await enter('build')
    await expect(loc('progress')).toContainText('1 / ' + assemble(second).length)
    await enter('nextBuild')
    await expect(loc('progress')).toContainText('Business areas')
    await enter('nextBuild')
    await enter('nextBuild')
    await expect(loc('explain')).toContainText('Independent manager')
    await enter('build')
    await expect(loc('name')).toHaveText('Independent manager')
    const legacy = '#source=summit-pumps&revision=1&process=resolve&object=AG-104'
    await page.goto(url + legacy)
    await expect(loc('name')).toHaveText('Discrepancy analyst')
    await page.reload()
    await expect(loc('name')).toHaveText('Discrepancy analyst')
    const pin = new URLSearchParams(new URL(page.url()).hash.slice(1))
    assert.equal(pin.get('digest'), first.digest)
    for (const bad of [
      '#source=wrong&revision=5',
      legacy + '&case=missing&moment=6',
      legacy + '&case=invalid',
      legacy + '&case=offline&moment=4&from=1',
      legacy + '&digest=wrong',
      legacy + '&digest=',
      legacy + '&digest=' + encodeURIComponent(first.digest) + '&digest=wrong',
      legacy + '&object=FL-102',
      legacy.replace('revision=1', 'revision=2'),
      legacy.replace('AG-104', 'AG-404'),
    ]) {
      await page.goto(url + bad)
      await expect(loc('missing')).toBeVisible()
      await expect(loc('save')).toBeHidden()
      assert.equal(new URL(page.url()).hash, bad)
      await page.reload()
      await expect(loc('missing')).toBeVisible()
      if (bad === legacy + '&digest=wrong') await checkAccess(page, 'Unavailable company link')
      await loc('restart').press('Enter')
      await expect(loc('name')).toHaveText('Summit Pumps')
      await expect(loc('name')).toBeFocused()
      await page.goto(url + '#' + pin)
      await expect(loc('name')).toHaveText('Discrepancy analyst')
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log(web ? 'Web adapter passed' : 'Offline adapter passed')
  }
} finally {
  await browser.close()
}
