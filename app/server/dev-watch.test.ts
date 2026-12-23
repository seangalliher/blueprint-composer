import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isWatchedSource, SourceChangeTracker, type FileStamp } from './dev-watch'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

function temporaryRoot(): string {
  const directory = mkdtempSync(join(tmpdir(), 'pbc-dev-watch-'))
  directories.push(directory)
  return directory
}

/** An in-memory volume of files keyed by path relative to the watched root, with '/' separators on every OS. */
function fakeVolume(files: Map<string, FileStamp>) {
  const relative = (path: string) => path.replaceAll('\\', '/').replace(/^root\/?/, '')
  return {
    stamp: (path: string) => files.get(relative(path)),
    list: (folder: string) => {
      const base = relative(folder)
      return [...files.keys()]
        .filter(name => base === '' || name.startsWith(`${base}/`))
        .map(name => (base === '' ? name : name.slice(base.length + 1)))
    },
  }
}

function trackerFor(files: Map<string, FileStamp>): SourceChangeTracker {
  const volume = fakeVolume(files)
  return new SourceChangeTracker('root', volume.stamp, volume.list)
}

describe('SourceChangeTracker', () => {
  it('ignores an access-time-only event such as the one a plain read produces on Windows (#86)', () => {
    const root = temporaryRoot()
    const file = join(root, 'index.ts')
    writeFileSync(file, 'export const value = 1\n')
    const modified = new Date('2026-01-01T00:00:00.000Z')
    utimesSync(file, modified, modified)
    const tracker = new SourceChangeTracker(root)
    tracker.seed()

    utimesSync(file, new Date('2026-06-01T00:00:00.000Z'), modified)
    readFileSync(file)
    expect(tracker.hasChanged('index.ts')).toBe(false)

    utimesSync(file, modified, new Date('2026-01-01T00:00:06.000Z'))
    expect(tracker.hasChanged('index.ts')).toBe(true)
    expect(tracker.hasChanged('index.ts')).toBe(false)
  })

  it('reports edits, new files and removed files, and nothing for unknown paths', () => {
    const files = new Map<string, FileStamp>([['a.ts', { mtimeMs: 1, size: 10 }]])
    const tracker = trackerFor(files)
    tracker.seed()

    expect(tracker.hasChanged('a.ts')).toBe(false)

    files.set('a.ts', { mtimeMs: 1, size: 11 })
    expect(tracker.hasChanged('a.ts')).toBe(true)

    files.set('b.ts', { mtimeMs: 2, size: 5 })
    expect(tracker.hasChanged('b.ts')).toBe(true)

    files.delete('a.ts')
    expect(tracker.hasChanged('a.ts')).toBe(true)
    expect(tracker.hasChanged('a.ts')).toBe(false)

    expect(tracker.hasChanged('missing')).toBe(false)
  })

  it('reports the files inside a folder that was moved away or moved in, which Windows can announce by folder name only', () => {
    const files = new Map<string, FileStamp>([
      ['old/a.ts', { mtimeMs: 1, size: 10 }],
      ['old/deep/b.ts', { mtimeMs: 1, size: 20 }],
      ['keep.ts', { mtimeMs: 1, size: 30 }],
    ])
    const tracker = trackerFor(files)
    tracker.seed()

    files.set('new/a.ts', { mtimeMs: 1, size: 10 })
    files.set('new/deep/b.ts', { mtimeMs: 1, size: 20 })
    files.delete('old/a.ts')
    files.delete('old/deep/b.ts')

    expect(tracker.hasChanged('old')).toBe(true)
    expect(tracker.hasChanged('old')).toBe(false)
    expect(tracker.hasChanged('new')).toBe(true)
    expect(tracker.hasChanged('new')).toBe(false)
    expect(tracker.hasChanged('keep.ts')).toBe(false)
  })

  it('does not scan a folder it ignores', () => {
    const files = new Map<string, FileStamp>([['node_modules/pkg/index.js', { mtimeMs: 1, size: 1 }]])
    const tracker = trackerFor(files)
    expect(tracker.hasChanged('node_modules')).toBe(false)
    expect(tracker.reconcile()).toBe(false)
  })

  it('still reconciles a folder whose name looks like a test file', () => {
    const files = new Map<string, FileStamp>([['component.test.ts/main.ts', { mtimeMs: 1, size: 5 }]])
    const tracker = trackerFor(files)
    tracker.seed()

    files.delete('component.test.ts/main.ts')
    expect(tracker.hasChanged('component.test.ts')).toBe(true)

    files.set('component.test.ts/main.ts', { mtimeMs: 2, size: 5 })
    expect(tracker.hasChanged('component.test.ts')).toBe(true)
    expect(tracker.hasChanged('component.test.ts')).toBe(false)
  })

  it('reconciles the whole root when an event names no path, including files that were deleted', () => {
    const files = new Map<string, FileStamp>([
      ['a.ts', { mtimeMs: 1, size: 10 }],
      ['dir/b.ts', { mtimeMs: 1, size: 20 }],
    ])
    const tracker = trackerFor(files)
    tracker.seed()

    expect(tracker.reconcile()).toBe(false)

    files.delete('dir/b.ts')
    expect(tracker.reconcile()).toBe(true)
    expect(tracker.reconcile()).toBe(false)
  })
})

describe('isWatchedSource', () => {
  it.each([
    ['index.ts', true],
    ['studio-mcp/author.ts', true],
    ['studio-mcp\\author.ts', true],
    ['config.json', true],
    ['author.test.ts', false],
    ['studio-mcp/author.test.ts', false],
    ['component.test.tsx', false],
    ['node_modules/pkg/index.js', false],
    ['.git/index', false],
  ])('%s -> %s', (path, expected) => {
    expect(isWatchedSource(path)).toBe(expected)
  })
})
