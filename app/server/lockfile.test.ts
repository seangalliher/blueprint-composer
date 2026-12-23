import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

interface LockEntry {
  integrity?: string
  resolved?: string
  link?: boolean
  inBundle?: boolean
}

interface Lockfile {
  lockfileVersion: number
  packages: Record<string, LockEntry>
}

const lockfiles: [string, URL][] = [
  ['app/package-lock.json', new URL('../package-lock.json', import.meta.url)],
  ['tools/studio-bridge/package-lock.json', new URL('../../tools/studio-bridge/package-lock.json', import.meta.url)],
]

describe.each(lockfiles)('%s', (_name, url) => {
  const lock = JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as Lockfile
  // The root project has no integrity, a link points at a local folder, and a bundled package travels inside its parent.
  const entries = Object.entries(lock.packages).filter(([location, entry]) => location !== '' && !entry.link && !entry.inBundle)

  it('is in the current lockfile format', () => {
    expect(lock.lockfileVersion).toBe(3)
  })

  it('locks every package with a sha512 integrity hash', () => {
    const weak = entries.filter(([, entry]) => !entry.integrity?.startsWith('sha512-')).map(([location]) => location)
    expect(weak, 'A package mirror that strips sha512 leaves sha1-only entries behind. Add or update dependencies with --registry=https://registry.npmjs.org/, or ask a maintainer to regenerate the lockfile.').toEqual([])
  })

  it('records no registry address, so the lock never names a private package feed', () => {
    const named = entries.filter(([, entry]) => entry.resolved !== undefined).map(([location]) => location)
    expect(named, 'Keep omit-lockfile-registry-resolved=true in the .npmrc beside this lockfile.').toEqual([])
  })
})
