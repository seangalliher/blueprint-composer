import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

export interface FileStamp {
  readonly mtimeMs: number
  readonly size: number
}

/** Returns the stamp of a regular file, or `undefined` when the path is missing or is not a regular file. */
export type StampFile = (path: string) => FileStamp | undefined

/** Lists everything under a folder, recursively, as paths relative to it. A missing path or a file lists nothing. */
export type ListFolder = (folder: string) => string[]

const IGNORED_DIRECTORIES = new Set(['node_modules', '.git'])
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/

function inIgnoredFolder(relativePath: string): boolean {
  return relativePath.split(/[\\/]/).some(segment => IGNORED_DIRECTORIES.has(segment))
}

/** Whether a path relative to a watched folder can change what the API loads. Tests and tool folders cannot. */
export function isWatchedSource(relativePath: string): boolean {
  if (inIgnoredFolder(relativePath)) return false
  return !TEST_FILE.test(relativePath.split(/[\\/]/).at(-1) ?? '')
}

export function stampRegularFile(path: string): FileStamp | undefined {
  try {
    const stats = statSync(path)
    return stats.isFile() ? { mtimeMs: stats.mtimeMs, size: stats.size } : undefined
  } catch {
    return undefined
  }
}

export function listFolder(folder: string): string[] {
  try {
    return readdirSync(folder, { recursive: true, encoding: 'utf8' })
  } catch {
    return []
  }
}

/**
 * Tells real edits from access-only file events. Node's `--watch-path` restarts on every file event, and on Windows
 * volumes that update last-access times a plain read of a source file is one. A file counts as changed only when it
 * appeared, disappeared, or its modification time or size moved. Events that name a folder, or no path at all, are
 * reconciled against what was last seen, because a moved or deleted folder reports nothing for the files inside it.
 */
export class SourceChangeTracker {
  private readonly stamps = new Map<string, FileStamp>()

  constructor(
    private readonly root: string,
    private readonly stamp: StampFile = stampRegularFile,
    private readonly list: ListFolder = listFolder,
  ) {}

  /** Records every file under the root as it is now without reporting a change. */
  seed(): void {
    this.reconcile()
  }

  /** Checks the path an event named: one file, or a folder (or a path that is gone) with everything under it. */
  hasChanged(relativePath: string): boolean {
    const id = key(relativePath)
    return this.stamp(join(this.root, id)) ? this.checkFile(id) : this.reconcile(id)
  }

  /** Compares every file under a folder with what was last seen, including tracked files that are gone. */
  reconcile(folder = ''): boolean {
    if (folder !== '' && inIgnoredFolder(folder)) return false
    const prefix = folder === '' ? '' : `${folder}/`
    const candidates = new Set<string>()
    for (const tracked of this.stamps.keys()) {
      if (tracked === folder || tracked.startsWith(prefix)) candidates.add(tracked)
    }
    for (const entry of this.list(join(this.root, folder))) candidates.add(key(join(folder, entry)))
    // Every candidate is checked so that no stamp goes stale after the first change is found.
    return [...candidates].map(candidate => this.checkFile(candidate)).includes(true)
  }

  private checkFile(id: string): boolean {
    if (!isWatchedSource(id)) return false
    const previous = this.stamps.get(id)
    const current = this.stamp(join(this.root, id))
    if (!current) return this.stamps.delete(id)
    this.stamps.set(id, current)
    return previous === undefined || previous.mtimeMs !== current.mtimeMs || previous.size !== current.size
  }
}

function key(relativePath: string): string {
  return relativePath.replaceAll('\\', '/')
}
