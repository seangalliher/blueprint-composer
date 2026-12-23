import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { inspect } from 'node:util'
import { type HostEndpoint, isLoopbackHost, isValidPort, isWellFormedHost } from './endpoint.js'
import { hasControlCharacters } from './text.js'

/**
 * A running agent host publishes one entry file in a per-user registry that VS Code defines
 * (`<user data>/agent-host/local-endpoint/entries/<identity>.json`, schema version 2). Every entry is untrusted input.
 * `standalone` entries come from `code agent host`, which keeps running after every editor exits. `editor` entries come
 * from a VS Code window's own host, which stops with that window.
 */
export type HostKind = 'standalone' | 'editor'

export type IgnoredReason =
  | 'unreadable'
  | 'too-large'
  | 'invalid-json'
  | 'not-an-object'
  | 'unsupported-schema'
  | 'unknown-kind'
  | 'invalid-pid'
  | 'invalid-instance'
  | 'invalid-endpoint'
  | 'invalid-token'
  | 'misnamed'
  | 'stale'

export interface IgnoredEntry {
  readonly source: string
  readonly reason: IgnoredReason
}

export interface HostEntrySummary {
  readonly kind: HostKind
  readonly pid: number
  readonly instanceId: string
  readonly endpoint: HostEndpoint
  readonly tokenPublished: boolean
  readonly advertisedProtocol?: string
  readonly quality?: string
  readonly publishedAt?: string
  readonly origin: 'entry' | 'legacy'
}

const MAX_ENTRY_BYTES = 16 * 1024
const MAX_LEGACY_BYTES = 256 * 1024
const MAX_ENTRY_FILES = 64
const MAX_ENTRY_SCAN = 512
const MAX_TOKEN_LENGTH = 4096

/**
 * One discovered host. The bearer token is a private field, so serializing, logging or inspecting an entry can never
 * reveal it. Only `withToken` hands it to a caller, and only for the duration of that call.
 */
export class HostEntry {
  readonly kind: HostKind
  readonly pid: number
  readonly instanceId: string
  readonly endpoint: HostEndpoint
  readonly advertisedProtocol: string | undefined
  readonly quality: string | undefined
  readonly publishedAt: number | undefined
  readonly origin: 'entry' | 'legacy'
  readonly #token: string | undefined

  constructor(fields: {
    kind: HostKind
    pid: number
    instanceId: string
    endpoint: HostEndpoint
    token?: string
    advertisedProtocol?: string
    quality?: string
    publishedAt?: number
    origin?: 'entry' | 'legacy'
  }) {
    this.kind = fields.kind
    this.pid = fields.pid
    this.instanceId = fields.instanceId
    this.endpoint = fields.endpoint
    this.#token = fields.token || undefined
    this.advertisedProtocol = fields.advertisedProtocol
    this.quality = fields.quality
    this.publishedAt = fields.publishedAt
    this.origin = fields.origin ?? 'entry'
  }

  get tokenPublished(): boolean {
    return this.#token !== undefined
  }

  withToken<T>(reveal: (token: string | undefined) => T): T {
    return reveal(this.#token)
  }

  summary(): HostEntrySummary {
    return {
      kind: this.kind,
      pid: this.pid,
      instanceId: this.instanceId,
      endpoint: this.endpoint,
      tokenPublished: this.tokenPublished,
      ...(this.advertisedProtocol ? { advertisedProtocol: this.advertisedProtocol } : {}),
      ...(this.quality ? { quality: this.quality } : {}),
      ...(this.publishedAt === undefined ? {} : { publishedAt: new Date(this.publishedAt).toISOString() }),
      origin: this.origin,
    }
  }

  toJSON(): HostEntrySummary {
    return this.summary()
  }

  [inspect.custom](): HostEntrySummary {
    return this.summary()
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseEndpoint(value: unknown): HostEndpoint | undefined {
  if (!isRecord(value)) return undefined
  if (value.type === 'tcp') {
    const { host, port } = value
    // Only an address or a hostname is accepted, so what is stored, listed and printed can never carry other characters.
    if (typeof host !== 'string' || !isWellFormedHost(host) || !isValidPort(port)) return undefined
    return { type: 'tcp', host, port }
  }
  if (value.type === 'socket') {
    const { path } = value
    if (typeof path !== 'string' || !path || path.length > 1024 || path.includes('\0')) return undefined
    return { type: 'socket', path }
  }
  return undefined
}

function optionalText(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= max && /^[\w.+~:-]+$/.test(value) ? value : undefined
}

/** Reads one entry and says why it was refused. Entries with a schema version this reader does not know are ignored. */
export function parseEntry(value: unknown, origin: 'entry' | 'legacy' = 'entry', publishedAt?: number): { entry: HostEntry } | { reason: IgnoredReason } {
  if (!isRecord(value)) return { reason: 'not-an-object' }
  if (value.schemaVersion !== 2) return { reason: 'unsupported-schema' }
  if (value.type !== 'standalone' && value.type !== 'editor') return { reason: 'unknown-kind' }
  const pid = value.pid
  if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) return { reason: 'invalid-pid' }
  const instanceId = optionalText(value.instanceId, 128)
  if (!instanceId) return { reason: 'invalid-instance' }
  const endpoint = parseEndpoint(value.endpoint)
  if (!endpoint) return { reason: 'invalid-endpoint' }
  const token = value.connectionToken
  if (token !== undefined && (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH || hasControlCharacters(token))) return { reason: 'invalid-token' }
  return {
    entry: new HostEntry({
      kind: value.type,
      pid,
      instanceId,
      endpoint,
      token: typeof token === 'string' ? token : undefined,
      advertisedProtocol: optionalText(value.protocolVersion, 32),
      quality: optionalText(value.quality, 32),
      publishedAt,
      origin,
    }),
  }
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Where VS Code keeps the registry. `AGENT_HOST_USER_DATA_DIR` is the same directory you pass to
 * `code agent host --user-data-dir`. Otherwise the standard Stable and Insiders locations are searched.
 */
export function registryDirectories(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home: string = homedir()): string[] {
  const suffix = ['agent-host', 'local-endpoint']
  const override = env.AGENT_HOST_USER_DATA_DIR?.trim()
  if (override) return [join(override, ...suffix)]
  const roots = platform === 'win32'
    ? [env.VSCODE_APPDATA, env.APPDATA ?? join(home, 'AppData', 'Roaming')]
    : platform === 'darwin'
      ? [join(home, 'Library', 'Application Support')]
      : [env.XDG_CONFIG_HOME || join(home, '.config')]
  const directories = roots.filter((root): root is string => Boolean(root)).flatMap(root => ['Code', 'Code - Insiders'].map(product => join(root, product, ...suffix)))
  if (env.VSCODE_PORTABLE) directories.push(join(env.VSCODE_PORTABLE, 'user-data', ...suffix))
  return [...new Set(directories)]
}

export interface RegistryOptions {
  /** Registry directories, each ending in agent-host/local-endpoint. Defaults to the standard locations. */
  directories?: readonly string[]
  /** Confirms a process still exists. A dead owner means a stale entry. */
  isAlive?: (pid: number) => boolean
}

export interface RegistrySnapshot {
  readonly directories: readonly string[]
  readonly entries: readonly HostEntry[]
  readonly ignored: readonly IgnoredEntry[]
}

async function readJson(path: string, limit: number, known?: { size: number; mtime: number }): Promise<{ value: unknown; mtime: number } | { reason: IgnoredReason }> {
  let size: number
  let mtime: number
  if (known) {
    size = known.size
    mtime = known.mtime
  } else {
    try {
      const info = await stat(path)
      size = info.size
      mtime = info.mtimeMs
    } catch {
      return { reason: 'unreadable' }
    }
  }
  if (size > limit) return { reason: 'too-large' }
  try {
    return { value: JSON.parse(await readFile(path, 'utf8')) as unknown, mtime }
  } catch (error) {
    return { reason: error instanceof SyntaxError ? 'invalid-json' : 'unreadable' }
  }
}

/** The newest entry files first, so a pile of stale files can never hide a live host. */
async function entryFiles(directory: string): Promise<{ path: string; size: number; mtime: number }[]> {
  let names: string[]
  try {
    names = (await readdir(join(directory, 'entries'))).filter(name => name.endsWith('.json')).slice(0, MAX_ENTRY_SCAN)
  } catch {
    return []
  }
  const files: { path: string; size: number; mtime: number }[] = []
  for (const name of names) {
    const path = join(directory, 'entries', name)
    try {
      const info = await stat(path)
      if (info.isFile()) files.push({ path, size: info.size, mtime: info.mtimeMs })
    } catch {
      // The host removed its entry while it was being listed.
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime).slice(0, MAX_ENTRY_FILES)
}

/**
 * The only file name a valid entry may have: the lowercase SHA-256 of `kind NUL pid NUL instanceId`, as VS Code derives it.
 * A host removes only its own file by this name, and a reader ignores any other name so a copy can never shadow it.
 */
export function entryFileName(kind: HostKind, pid: number, instanceId: string): string {
  return `${createHash('sha256').update(`${kind}\0${pid}\0${instanceId}`, 'utf8').digest('hex')}.json`
}

/**
 * Enumerates every live host the registry lists. Entry files win over the legacy shared metadata.json, which is read
 * only. Entries whose owner process is gone are reported as stale and never returned. Newest first.
 */
export async function readRegistry(options: RegistryOptions = {}): Promise<RegistrySnapshot> {
  const directories = options.directories ?? registryDirectories()
  const isAlive = options.isAlive ?? isProcessAlive
  const seen = new Map<string, HostEntry>()
  const ignored: IgnoredEntry[] = []

  const accept = (value: unknown, source: string, origin: 'entry' | 'legacy', publishedAt: number | undefined) => {
    const parsed = parseEntry(value, origin, publishedAt)
    if ('reason' in parsed) {
      ignored.push({ source, reason: parsed.reason })
      return
    }
    const { entry } = parsed
    if (origin === 'entry' && basename(source) !== entryFileName(entry.kind, entry.pid, entry.instanceId)) {
      ignored.push({ source, reason: 'misnamed' })
      return
    }
    const key = `${entry.kind}\0${entry.pid}\0${entry.instanceId}`
    if (!seen.has(key)) seen.set(key, entry)
  }

  for (const directory of directories) {
    for (const file of await entryFiles(directory)) {
      const result = await readJson(file.path, MAX_ENTRY_BYTES, file)
      if ('reason' in result) ignored.push({ source: file.path, reason: result.reason })
      else accept(result.value, file.path, 'entry', result.mtime)
    }
  }
  // Read after every entry file, so a per-instance entry always wins a collision with the legacy shared file.
  for (const directory of directories) {
    const legacyPath = join(directory, 'metadata.json')
    const legacy = await readJson(legacyPath, MAX_LEGACY_BYTES)
    if ('reason' in legacy) {
      if (legacy.reason !== 'unreadable') ignored.push({ source: legacyPath, reason: legacy.reason })
    } else if (Array.isArray(legacy.value)) {
      for (const value of legacy.value.slice(0, MAX_ENTRY_FILES)) accept(value, legacyPath, 'legacy', legacy.mtime)
    } else {
      ignored.push({ source: legacyPath, reason: 'not-an-object' })
    }
  }

  const entries: HostEntry[] = []
  for (const entry of seen.values()) {
    if (isAlive(entry.pid)) entries.push(entry)
    else ignored.push({ source: `pid ${entry.pid}`, reason: 'stale' })
  }
  entries.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
  return { directories, entries, ignored }
}

export type UnusableReason = 'editor-managed' | 'socket-endpoint' | 'non-loopback'

export interface HostCandidate {
  readonly entry: HostEntry
  readonly usable: boolean
  readonly reason?: UnusableReason
}

export const unusableReasons: Readonly<Record<UnusableReason, string>> = {
  'editor-managed': 'It belongs to a VS Code window and stops when that window closes, so it is not a persistent host.',
  'socket-endpoint': 'It listens on a named pipe or Unix socket, which this release does not use.',
  'non-loopback': 'Its address is not a loopback address, so the Composer will not send a token to it.',
}

/**
 * The Composer uses only a standalone host on a loopback TCP port. An editor host is listed but never chosen: the point
 * of a persistent host is that it keeps running when VS Code or the Agents app is closed.
 */
export function classifyHosts(entries: readonly HostEntry[]): HostCandidate[] {
  return entries.map(entry => {
    if (entry.kind !== 'standalone') return { entry, usable: false, reason: 'editor-managed' }
    if (entry.endpoint.type !== 'tcp') return { entry, usable: false, reason: 'socket-endpoint' }
    if (!isLoopbackHost(entry.endpoint.host)) return { entry, usable: false, reason: 'non-loopback' }
    return { entry, usable: true }
  })
}

/** The newest usable host, or the usable host with this process id. */
export function pickHost(candidates: readonly HostCandidate[], pid?: number): HostCandidate | undefined {
  return candidates.find(candidate => candidate.usable && (pid === undefined || candidate.entry.pid === pid))
}
