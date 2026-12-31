import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { examples, readExample } from './dist/projection-fixtures.mjs'
import { checkAudio, readStory } from './story.mjs'
import { checkAccess } from '../../app/windows/accessibility-check.mjs'
const { chromium, expect } = createRequire(new URL('../../app/package.json', import.meta.url))(
  '@playwright/test',
)
const docs = ['summit', 'west'].map((name) => JSON.parse(readFileSync(name + '.story.json', 'utf8')))
for (const [n, doc] of docs.entries()) {
  assert.deepEqual(readStory(JSON.stringify(doc), examples[n]).doc, doc)
  assert.throws(() => readStory(JSON.stringify(doc), examples[1 - n]))
}
const doc = docs[0],
  first = doc.stops[0]
for (const patch of [
  { format: 'v2' },
  { revision: 9 },
  { digest: 'wrong' },
  { author: '' },
  { license: 'unknown' },
  { evidence: 'private' },
]) {
  assert.throws(() => readStory(JSON.stringify({ ...doc, ...patch }), examples[0]))
}
for (const patch of [
  { seconds: 0 },
  { moment: 0 },
  { moment: 2.5 },
  { moment: 8 },
  { caption: '<script>' },
  { text: 'https://example.test' },
  { object: 'missing' },
  { camera: 'execute' },
  { command: 'open' },
  { audio: { file: 'remote.wav' } },
]) {
  assert.throws(() => readStory(JSON.stringify({ ...doc, stops: [{ ...first, ...patch }] }), examples[0]))
}
// Silent PCM fixture checks the local media path without publishing a voice recording.
const bytes = Buffer.alloc(44 + 16000 * 6)
bytes.write('RIFF')
bytes.write('WAVEfmt ', 8)
bytes.write('data', 36)
for (const [offset, value] of [
  [4, bytes.length - 8],
  [16, 16],
  [24, 8000],
  [28, 16000],
  [40, bytes.length - 44],
])
  bytes.writeUInt32LE(value, offset)
for (const [offset, value] of [
  [20, 1],
  [22, 1],
  [32, 2],
  [34, 16],
])
  bytes.writeUInt16LE(value, offset)
const audio = {
  file: 'voice.wav',
  digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
  author: 'Synthetic test',
  license: 'CC0-1.0',
}
const stop = { ...first, audio }
const wav = new File([bytes], audio.file)
await checkAudio(wav, stop)
await assert.rejects(checkAudio(wav, { ...stop, seconds: 4 }))
const wrong = Buffer.from(bytes)
wrong[49] = 1
await assert.rejects(checkAudio(new File([wrong], audio.file), stop), /checksum/)
const extra = Buffer.from(bytes)
extra.write('LIST', 36)
await assert.rejects(checkAudio(new File([extra], audio.file), stop), /Unsupported/)
const browser = await chromium.launch({ channel: process.env.TOUR_CHROMIUM === '1' ? undefined : 'msedge' })
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected request')
    return route.abort()
  })
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [
          { lang: 'en-US', localService: false, name: 'Remote' },
          { lang: 'en-US', localService: true, name: 'Offline' },
        ],
        speak: (u) => {
          window.activeLine = u
        },
        pause() {},
        resume() {},
        cancel() {},
      },
    })
    window.SpeechSynthesisUtterance = class {}
    const Base = window.Audio
    window.Audio = class extends Base {
      constructor(url) {
        super(url)
        window.recording = this
      }
    }
  })
  const at = (id) => page.locator('#' + id)
  const press = (id) => at(id).press('Enter')
  const json = (data) => ({
    name: 'sample.story.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  await page.goto(pathToFileURL('dist/Explorer.html').href)
  await press('guideExit')
  await press('space')
  await expect(at('space')).toBeDisabled()
  for (const [n, source] of docs.entries()) {
    if (n) await at('company').selectOption({ index: n })
    await at('stories').locator('summary').press('Enter')
    await press('exampleStory')
    await expect(at('storyTitle')).toHaveText(source.title)
    const pending = page.waitForEvent('download')
    await press('storyExport')
    const saved = JSON.parse(readFileSync(await (await pending).path(), 'utf8'))
    assert.deepEqual(saved, source)
    await at('storyFiles').setInputFiles(json(saved))
    await expect(at('reader')).toBeVisible()
    await press('narrate')
    await expect(at('name')).toHaveText(examples[n].rows.find((o) => o.id === source.stops[0].object).name)
    await press('narrate')
    await expect(at('narrate')).toHaveText('Resume story')
    await press('nextStop')
    await expect(at('caption')).toHaveText(source.stops[1].caption)
    await expect(at('plan')).toHaveAttribute('aria-pressed', 'true')
    if (n) {
      await expect(at('reviewStop')).toBeHidden()
      await expect(at('returnStop')).toBeHidden()
      break
    }
    await checkAccess(page, 'Narrated story in the 2D plan')
    await at('storyFiles').setInputFiles(json({ ...source, revision: 99 }))
    await expect(at('storyStatus')).toContainText('matching company')
    await expect(at('reader')).toBeHidden()
    const withAudio = json({ ...source, stops: [{ ...first, object: 'unknown' }, stop, source.stops[1]] })
    await at('storyFiles').setInputFiles(withAudio)
    await expect(at('storyStatus')).toContainText('Skipped stop 1')
    await expect(at('storyStatus')).toContainText('Missing or duplicate recording')
    await expect(at('caption')).toHaveText(first.caption)
    await press('reviewStop')
    await expect(at('scope')).toBeFocused()
    await checkAccess(page,'Review stop without a recording')
    const degraded = page.waitForEvent('download')
    await press('save')
    const checked = await readExample(readFileSync(await (await degraded).path(), 'utf8'))
    assert.equal(checked.selected, first.object)
    assert.equal(checked.source.digest, doc.digest)
    await press('returnStop')
    await expect(at('narrate')).toBeFocused()
    await expect(at('time')).toHaveValue('0')
    await at('storyFiles').setInputFiles([
      withAudio,
      { name: audio.file, mimeType: 'audio/wav', buffer: wrong },
    ])
    await expect(at('storyStatus')).toContainText('checksum')
    await at('storyFiles').setInputFiles([
      withAudio,
      { name: audio.file, mimeType: 'audio/wav', buffer: bytes },
    ])
    await expect(at('audioNote')).toContainText('Local recording available')
    await at('silent').uncheck()
    await press('narrate')
    await expect.poll(() => page.evaluate(() => window.recording.currentTime)).toBeGreaterThan(0)
    await at('storyRate').selectOption('2')
    await expect.poll(() => page.evaluate(() => window.recording.playbackRate)).toBe(2)
    await press('narrate')
    assert.equal(await page.evaluate(() => window.recording.paused), true)
    await press('narrate')
    await expect.poll(() => page.evaluate(() => window.recording.paused)).toBe(false)
    await at('silent').check()
    await expect(at('audioNote')).toContainText('Muted')
    await expect(at('caption')).toHaveText(source.stops[1].caption, { timeout: 8000 })
    await press('endStory')
    await expect(at('reader')).toBeHidden()
    await at('review').locator('summary').press('Enter')
    await at('tree').locator('[data-object="summit"]').click()
    const download = page.waitForEvent('download')
    await press('save')
    assert.deepEqual(
      readFileSync(await (await download).path()),
      readFileSync('../../samples/company-models/summit-pumps.blueprint.json'),
    )
  }
  const intro = { ...docs[1].stops[0], seconds: 3 }
  await at('storyFiles').setInputFiles(json({ ...docs[1], stops: [intro, docs[1].stops[1]] }))
  await expect(at('caption')).toHaveText(intro.caption)
  await at('storyRate').selectOption('2')
  await at('silent').uncheck()
  await press('narrate')
  await expect(at('audioNote')).toContainText('Device voice · Offline')
  await page.waitForTimeout(1900)
  await expect(at('caption')).toHaveText(intro.caption)
  await page.evaluate(() => window.activeLine.onend())
  await expect(at('caption')).toHaveText(docs[1].stops[1].caption)
  await press('endStory')
  assert.deepEqual(errors, [])
  console.log(
    'Two offline story round trips, media controls, stale references, missing audio, text fallback and original blueprint passed',
  )
} finally {
  await browser.close()
}
