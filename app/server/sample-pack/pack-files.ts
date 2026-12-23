import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { REPO_ROOT } from '../paths.js'
import { buildSamplePack, PACK_DIRECTORY_NAME, type SamplePack } from './pack.js'

export const PACK_DIRECTORY = join(REPO_ROOT, 'samples', PACK_DIRECTORY_NAME)

export interface PackDifference {
  readonly missing: readonly string[]
  readonly changed: readonly string[]
  /** Files in the pack directory that the specifications no longer produce. */
  readonly extra: readonly string[]
}

async function filesOnDisk(directory: string): Promise<string[]> {
  const found: string[] = []
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) found.push(...await filesOnDisk(full))
    else found.push(relative(PACK_DIRECTORY, full).split(sep).join('/'))
  }
  return found
}

const absolute = (path: string): string => join(PACK_DIRECTORY, ...path.split('/'))

export async function comparePack(pack?: SamplePack): Promise<PackDifference> {
  const built = pack ?? await buildSamplePack()
  const expected = new Set(built.files.map(file => file.path))
  const missing: string[] = []
  const changed: string[] = []
  for (const file of built.files) {
    const current = await readFile(absolute(file.path)).catch(() => null)
    if (!current) missing.push(file.path)
    else if (!current.equals(file.content)) changed.push(file.path)
  }
  const extra = (await filesOnDisk(PACK_DIRECTORY)).filter(path => !expected.has(path))
  return { missing, changed, extra }
}

export async function writePack(pack?: SamplePack): Promise<void> {
  const built = pack ?? await buildSamplePack()
  const { extra } = await comparePack(built)
  for (const path of extra) await rm(absolute(path), { force: true })
  for (const file of built.files) {
    await mkdir(dirname(absolute(file.path)), { recursive: true })
    await writeFile(absolute(file.path), file.content)
  }
}
