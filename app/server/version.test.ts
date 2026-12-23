import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { APP_VERSION } from './version.js'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('project version', () => {
  it('is a semantic version taken from the one place it is kept', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/)
    expect((JSON.parse(read('../package.json')) as { version: string }).version).toBe(APP_VERSION)
  })

  it('matches both places npm records it', () => {
    const lock = JSON.parse(read('../package-lock.json')) as { version: string; packages: Record<string, { version: string }> }
    expect(lock.version).toBe(APP_VERSION)
    expect(lock.packages['']?.version).toBe(APP_VERSION)
  })

  it('has a changelog entry, so a version is never bumped without saying what it holds', () => {
    expect(existsSync(fileURLToPath(new URL('../../CHANGELOG.md', import.meta.url)))).toBe(true)
    expect(read('../../CHANGELOG.md')).toMatch(new RegExp(`^## \\[${APP_VERSION.replaceAll('.', '\\.')}\\]`, 'm'))
  })
})
