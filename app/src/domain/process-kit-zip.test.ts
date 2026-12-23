import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildProcessKit } from './process-kit'
import { zipProcessKit } from './process-kit-zip'
import { getSeedBlueprints } from './seeds'

const builtAt = '2026-12-18T12:00:00.000Z'

describe('process kit archive', () => {
  it('holds every file of the kit under one folder, and the same kit gives the same bytes', async () => {
    const kit = await buildProcessKit(getSeedBlueprints()[2], { builtAt })
    const bytes = await zipProcessKit(kit)
    expect(Buffer.from(await zipProcessKit(kit)).equals(Buffer.from(bytes))).toBe(true)
    const archive = await JSZip.loadAsync(bytes)
    const paths = Object.keys(archive.files)
    expect(paths.sort()).toEqual(kit.files.map(file => `${kit.folder}/${file.path}`).sort())
    for (const path of paths) {
      expect(path.startsWith(`${kit.folder}/`)).toBe(true)
      expect(path).not.toMatch(/(^|\/)\.\.(\/|$)|^\/|\\/)
      expect(archive.files[path].date.toISOString()).toBe(builtAt)
    }
    for (const file of kit.files) expect(await archive.file(`${kit.folder}/${file.path}`)!.async('string')).toBe(file.content)
  })

  it('puts the bytes that the manifest hashes into the archive, even where a character outside the Basic Multilingual Plane crosses a chunk boundary', async () => {
    const kit = await buildProcessKit(getSeedBlueprints()[2], { builtAt })
    // JSZip encodes a string in chunks of 16 KiB, so an emoji that starts at the last unit of a chunk would be split.
    const files = [...kit.files, { path: 'notes/emoji.md', content: `${'x'.repeat(16383)}😀${'y'.repeat(16383)}😀` }]
    const archive = await JSZip.loadAsync(await zipProcessKit({ ...kit, files }))
    const stored = async (path: string) => archive.file(`${kit.folder}/${path}`)!.async('uint8array')
    for (const file of files) expect(Buffer.from(await stored(file.path)).equals(Buffer.from(file.content, 'utf8')), file.path).toBe(true)
    const manifest = JSON.parse(kit.files.find(file => file.path === 'manifest.json')!.content) as { files: { path: string; bytes: number; sha256: string }[] }
    for (const entry of manifest.files) {
      const content = await stored(entry.path)
      expect(content.length, entry.path).toBe(entry.bytes)
      expect(createHash('sha256').update(content).digest('hex'), entry.path).toBe(entry.sha256)
    }
  })
})
