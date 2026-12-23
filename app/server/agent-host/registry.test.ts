import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { classifyHosts, entryFileName, HostEntry, type HostKind, isProcessAlive, parseEntry, pickHost, readRegistry, registryDirectories } from './registry.js'

const TOKEN = 'tok-8f2a91c4-do-not-print'

const valid = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 2,
  type: 'standalone',
  pid: 4242,
  instanceId: 'd436dc8a-f273-4d60-ab45-4101fc1fc6ea',
  protocolVersion: '0.1.0',
  connectionToken: TOKEN,
  endpoint: { type: 'tcp', host: '127.0.0.1', port: 54379 },
  quality: 'stable',
  ...overrides,
})

const parsed = (value: unknown) => {
  const result = parseEntry(value)
  if (!('entry' in result)) throw new Error(`Expected an entry but it was refused: ${result.reason}`)
  return result.entry
}

const reasonOf = (value: unknown) => {
  const result = parseEntry(value)
  return 'reason' in result ? result.reason : 'accepted'
}

describe('canonical entry file name', () => {
  it('is the SHA-256 of kind, pid and instance id as VS Code derives it', () => {
    // Observed: the file name a real standalone host wrote for this identity (VS Code 1.143.0).
    expect(entryFileName('standalone', 10128, 'd436dc8a-f273-4d60-ab45-4101fc1fc6ea')).toBe('f03ea5622c7365d23a8f543260801181dd07de10ce00a2a54a9711e69c45c67a.json')
  })

  it('changes with every part of the identity', () => {
    const base = entryFileName('standalone', 1, 'a')
    expect(entryFileName('editor', 1, 'a')).not.toBe(base)
    expect(entryFileName('standalone', 2, 'a')).not.toBe(base)
    expect(entryFileName('standalone', 1, 'b')).not.toBe(base)
    expect(base).toMatch(/^[0-9a-f]{64}\.json$/)
  })
})

describe('entry parsing', () => {
  it('reads a standalone host on a loopback TCP port', () => {
    const entry = parsed(valid())
    expect(entry).toMatchObject({ kind: 'standalone', pid: 4242, endpoint: { type: 'tcp', host: '127.0.0.1', port: 54379 }, advertisedProtocol: '0.1.0', quality: 'stable', origin: 'entry' })
    expect(entry.tokenPublished).toBe(true)
  })

  it('reads an editor host on a named pipe', () => {
    const entry = parsed(valid({ type: 'editor', endpoint: { type: 'socket', path: '\\\\.\\pipe\\vscode-agent-host-abc-def' }, quality: undefined }))
    expect(entry.kind).toBe('editor')
    expect(entry.endpoint).toEqual({ type: 'socket', path: '\\\\.\\pipe\\vscode-agent-host-abc-def' })
  })

  it('never exposes the token through serialization, logging or enumeration', () => {
    const entry = parsed(valid())
    expect(JSON.stringify(entry)).not.toContain(TOKEN)
    expect(JSON.stringify({ wrapped: [entry] })).not.toContain(TOKEN)
    expect(inspect(entry, { showHidden: true, depth: 6 })).not.toContain(TOKEN)
    expect(`${String(entry)} ${Object.keys(entry).join(',')} ${Object.getOwnPropertyNames(entry).join(',')}`).not.toContain(TOKEN)
    expect(JSON.stringify(entry.summary())).not.toContain(TOKEN)
    expect(entry.withToken(token => token)).toBe(TOKEN)
  })

  it('treats a missing or empty token as no published token', () => {
    expect(parsed(valid({ connectionToken: undefined })).tokenPublished).toBe(false)
    expect(parsed(valid({ connectionToken: '' })).tokenPublished).toBe(false)
  })

  it('ignores an entry rather than guessing when it is not the documented shape', () => {
    expect(reasonOf(null)).toBe('not-an-object')
    expect(reasonOf([valid()])).toBe('not-an-object')
    expect(reasonOf('text')).toBe('not-an-object')
    expect(reasonOf(valid({ schemaVersion: 1 }))).toBe('unsupported-schema')
    expect(reasonOf(valid({ schemaVersion: 3 }))).toBe('unsupported-schema')
    expect(reasonOf(valid({ schemaVersion: undefined }))).toBe('unsupported-schema')
    expect(reasonOf(valid({ type: 'relay' }))).toBe('unknown-kind')
    for (const pid of [0, -4, 1.5, '4242', null, Number.MAX_SAFE_INTEGER + 2, Number.NaN]) expect(reasonOf(valid({ pid })), String(pid)).toBe('invalid-pid')
    for (const instanceId of ['', 'has space', 'x'.repeat(129), 7, 'a/b', 'a\nb']) expect(reasonOf(valid({ instanceId })), String(instanceId)).toBe('invalid-instance')
    for (const endpoint of [
      null,
      { type: 'pipe', path: 'x' },
      { type: 'tcp', host: '127.0.0.1', port: 0 },
      { type: 'tcp', host: '127.0.0.1', port: 70000 },
      { type: 'tcp', host: '127.0.0.1', port: '80' },
      { type: 'tcp', host: '127.0.0.1/evil', port: 80 },
      { type: 'tcp', host: 'a@b', port: 80 },
      { type: 'tcp', host: '', port: 80 },
      { type: 'tcp', host: '[::1', port: 80 },
      { type: 'tcp', host: '\u001b]0;PWNED\u0007\u001b[2J', port: 80 },
      { type: 'tcp', host: 'host\nname', port: 80 },
      { type: 'socket', path: '' },
      { type: 'socket', path: 'x\0y' },
      { type: 'socket', path: 'x'.repeat(1025) },
    ]) {
      expect(reasonOf(valid({ endpoint })), JSON.stringify(endpoint)).toBe('invalid-endpoint')
    }
    for (const connectionToken of [42, {}, 'a\nb', 'x'.repeat(4097)]) expect(reasonOf(valid({ connectionToken })), String(connectionToken)).toBe('invalid-token')
  })

  it('keeps a well-formed host that is not loopback, so it can be listed and refused', () => {
    for (const host of ['10.0.0.9', 'example.com', '127.0.0.08', '[::1]', 'fe80::1']) expect(reasonOf(valid({ endpoint: { type: 'tcp', host, port: 80 } })), host).toBe('accepted')
  })

  it('drops an unusable optional field without refusing the entry', () => {
    const entry = parsed(valid({ protocolVersion: 'not\nsafe', quality: 'x'.repeat(40) }))
    expect(entry.advertisedProtocol).toBeUndefined()
    expect(entry.quality).toBeUndefined()
  })
})

describe('registry directories', () => {
  it('uses the directory you gave code agent host --user-data-dir when it is set', () => {
    const [directory, ...rest] = registryDirectories({ AGENT_HOST_USER_DATA_DIR: join('x', 'data'), APPDATA: 'ignored' }, 'win32', 'home')
    expect(directory).toBe(join('x', 'data', 'agent-host', 'local-endpoint'))
    expect(rest).toEqual([])
  })

  it('searches the Stable and Insiders locations of each platform', () => {
    const suffix = join('agent-host', 'local-endpoint')
    expect(registryDirectories({ APPDATA: 'roaming' }, 'win32', 'home')).toEqual([join('roaming', 'Code', suffix), join('roaming', 'Code - Insiders', suffix)])
    expect(registryDirectories({}, 'win32', 'home')).toEqual([join('home', 'AppData', 'Roaming', 'Code', suffix), join('home', 'AppData', 'Roaming', 'Code - Insiders', suffix)])
    expect(registryDirectories({}, 'darwin', 'home')[0]).toBe(join('home', 'Library', 'Application Support', 'Code', suffix))
    expect(registryDirectories({ XDG_CONFIG_HOME: 'xdg' }, 'linux', 'home')[0]).toBe(join('xdg', 'Code', suffix))
    expect(registryDirectories({}, 'linux', 'home')[0]).toBe(join('home', '.config', 'Code', suffix))
  })

  it('also looks in the relocated and portable locations when they are set', () => {
    const directories = registryDirectories({ APPDATA: 'roaming', VSCODE_APPDATA: 'moved', VSCODE_PORTABLE: 'portable' }, 'win32', 'home')
    expect(directories).toContain(join('moved', 'Code', 'agent-host', 'local-endpoint'))
    expect(directories).toContain(join('portable', 'user-data', 'agent-host', 'local-endpoint'))
    expect(new Set(directories).size).toBe(directories.length)
  })
})

describe('registry on disk', () => {
  let root: string
  let directory: string

  const setTime = (file: string, when?: number) => {
    if (when !== undefined) utimesSync(file, when / 1000, when / 1000)
  }

  /** Publishes an entry under the one file name a host would use for it. */
  const publish = (value: ReturnType<typeof valid>, when?: number, into: string = directory) => {
    const file = join(into, 'entries', entryFileName(value.type as HostKind, value.pid, value.instanceId))
    writeFileSync(file, JSON.stringify(value))
    setTime(file, when)
    return file
  }

  /** Writes a file under any name, as a stray, damaged or hostile file would be. */
  const writeRaw = (name: string, text: string, when?: number) => {
    const file = join(directory, 'entries', name)
    writeFileSync(file, text)
    setTime(file, when)
    return file
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'pbc-registry-'))
    directory = join(root, 'agent-host', 'local-endpoint')
    mkdirSync(join(directory, 'entries'), { recursive: true })
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const read = (isAlive: (pid: number) => boolean = () => true) => readRegistry({ directories: [directory], isAlive })

  it('returns live hosts newest first and never returns the token', async () => {
    publish(valid({ pid: 1, instanceId: 'old' }), Date.now() - 60_000)
    publish(valid({ pid: 2, instanceId: 'new' }), Date.now())
    const snapshot = await read()
    expect(snapshot.entries.map(entry => entry.pid)).toEqual([2, 1])
    expect(JSON.stringify(snapshot)).not.toContain(TOKEN)
    expect(snapshot.ignored).toEqual([])
  })

  it('reports an entry whose owner is gone as stale and does not return it', async () => {
    publish(valid({ pid: 10, instanceId: 'live' }))
    publish(valid({ pid: 11, instanceId: 'dead' }))
    const snapshot = await read(pid => pid !== 11)
    expect(snapshot.entries.map(entry => entry.pid)).toEqual([10])
    expect(snapshot.ignored).toEqual([{ source: 'pid 11', reason: 'stale' }])
  })

  it('ignores a copy stored under another name, so it can never shadow the real entry', async () => {
    const real = valid({ pid: 20, instanceId: 'real', endpoint: { type: 'tcp', host: '127.0.0.1', port: 41001 } })
    publish(real, Date.now() - 60_000)
    const copy = writeRaw('newer-copy.json', JSON.stringify({ ...real, endpoint: { type: 'tcp', host: '127.0.0.1', port: 41999 }, connectionToken: 'attacker-token' }), Date.now())
    const snapshot = await read()
    expect(snapshot.entries).toHaveLength(1)
    expect(snapshot.entries[0]?.endpoint).toEqual({ type: 'tcp', host: '127.0.0.1', port: 41001 })
    expect(snapshot.entries[0]?.withToken(token => token)).toBe(TOKEN)
    expect(snapshot.ignored).toEqual([{ source: copy, reason: 'misnamed' }])
  })

  it('ignores an entry stored under the name of a different identity', async () => {
    const entry = valid({ pid: 21, instanceId: 'mine' })
    const other = entryFileName('standalone', 99, 'someone-else')
    const file = writeRaw(other, JSON.stringify(entry))
    const snapshot = await read()
    expect(snapshot.entries).toEqual([])
    expect(snapshot.ignored).toEqual([{ source: file, reason: 'misnamed' }])
  })

  it('treats unreadable, oversized and malformed files as untrusted and keeps going', async () => {
    publish(valid())
    writeRaw('broken.json', '{ not json')
    writeRaw('huge.json', `{"schemaVersion":2,"pad":"${'x'.repeat(20_000)}"}`)
    writeRaw('array.json', '[1,2,3]')
    writeRaw('old-schema.json', JSON.stringify(valid({ schemaVersion: 1 })))
    writeRaw('notes.txt', 'ignored by extension')
    mkdirSync(join(directory, 'entries', 'folder.json'))
    const snapshot = await read()
    expect(snapshot.entries).toHaveLength(1)
    const reasons = snapshot.ignored.map(item => item.reason).sort()
    expect(reasons).toEqual(['invalid-json', 'not-an-object', 'too-large', 'unsupported-schema'])
  })

  it('ignores a hostile host name instead of listing it', async () => {
    publish(valid({ pid: 30, instanceId: 'hostile', endpoint: { type: 'tcp', host: '\u001b]0;PWNED\u0007', port: 80 } }))
    const snapshot = await read()
    expect(snapshot.entries).toEqual([])
    expect(snapshot.ignored.map(item => item.reason)).toEqual(['invalid-endpoint'])
  })

  it('merges the legacy shared file read-only, and an entry file wins a collision', async () => {
    publish(valid({ pid: 7, instanceId: 'same', quality: 'insider' }))
    writeFileSync(join(directory, 'metadata.json'), JSON.stringify([valid({ pid: 7, instanceId: 'same', quality: 'stable' }), valid({ pid: 8, instanceId: 'legacy-only' }), { schemaVersion: 1 }]))
    const snapshot = await read()
    expect(snapshot.entries.map(entry => `${entry.pid}:${entry.origin}`).sort()).toEqual(['7:entry', '8:legacy'])
    expect(snapshot.entries.find(entry => entry.pid === 7)?.quality).toBe('insider')
    expect(snapshot.ignored.map(item => item.reason)).toEqual(['unsupported-schema'])
  })

  it('lets an entry file in a later directory win over the legacy file of an earlier one', async () => {
    const other = join(root, 'second', 'agent-host', 'local-endpoint')
    mkdirSync(join(other, 'entries'), { recursive: true })
    writeFileSync(join(directory, 'metadata.json'), JSON.stringify([valid({ pid: 40, instanceId: 'x', quality: 'stable' })]))
    publish(valid({ pid: 40, instanceId: 'x', quality: 'insider' }), undefined, other)
    const snapshot = await readRegistry({ directories: [directory, other], isAlive: () => true })
    expect(snapshot.entries).toHaveLength(1)
    expect(snapshot.entries[0]).toMatchObject({ origin: 'entry', quality: 'insider' })
  })

  it('ignores a legacy file that is not an array', async () => {
    writeFileSync(join(directory, 'metadata.json'), JSON.stringify({ schemaVersion: 2 }))
    expect((await read()).ignored.map(item => item.reason)).toEqual(['not-an-object'])
  })

  it('reads nothing, without failing, when the registry does not exist', async () => {
    const snapshot = await readRegistry({ directories: [join(root, 'missing')], isAlive: () => true })
    expect(snapshot.entries).toEqual([])
    expect(snapshot.ignored).toEqual([])
  })

  it('keeps the newest entry files so a pile of stale ones cannot hide a live host', async () => {
    for (let index = 0; index < 80; index += 1) publish(valid({ pid: 1000 + index, instanceId: `stale-${index}` }), Date.now() - 600_000 - index * 1000)
    publish(valid({ pid: 9, instanceId: 'live' }), Date.now())
    const snapshot = await read(pid => pid === 9)
    expect(snapshot.entries.map(entry => entry.pid)).toEqual([9])
    expect(snapshot.ignored.length).toBeLessThanOrEqual(63)
  })

  it('collapses the same host seen in two registry directories', async () => {
    const other = join(root, 'second', 'agent-host', 'local-endpoint')
    mkdirSync(join(other, 'entries'), { recursive: true })
    const entry = valid({ pid: 5, instanceId: 'dup' })
    publish(entry)
    publish(entry, undefined, other)
    const snapshot = await readRegistry({ directories: [directory, other], isAlive: () => true })
    expect(snapshot.entries).toHaveLength(1)
  })
})

describe('process liveness', () => {
  it('sees this process and not an impossible one', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
    expect(isProcessAlive(2_147_483_646)).toBe(false)
  })
})

describe('choosing a host', () => {
  const entry = (fields: Partial<ConstructorParameters<typeof HostEntry>[0]>) => new HostEntry({ kind: 'standalone', pid: 1, instanceId: 'i', endpoint: { type: 'tcp', host: '127.0.0.1', port: 5 }, ...fields })

  it('uses only a standalone host on a loopback TCP port', () => {
    const candidates = classifyHosts([
      entry({ pid: 1 }),
      entry({ pid: 2, kind: 'editor' }),
      entry({ pid: 3, endpoint: { type: 'socket', path: '/tmp/x.sock' } }),
      entry({ pid: 4, endpoint: { type: 'tcp', host: '10.0.0.9', port: 5 } }),
      entry({ pid: 5, endpoint: { type: 'tcp', host: '127.0.0.08', port: 5 } }),
    ])
    expect(candidates.map(item => [item.entry.pid, item.usable, item.reason])).toEqual([
      [1, true, undefined],
      [2, false, 'editor-managed'],
      [3, false, 'socket-endpoint'],
      [4, false, 'non-loopback'],
      [5, false, 'non-loopback'],
    ])
  })

  it('never picks an editor host, because it stops with its window', () => {
    expect(pickHost(classifyHosts([entry({ kind: 'editor', pid: 9 })]))).toBeUndefined()
  })

  it('picks the first usable host, or the one with the requested process id', () => {
    const candidates = classifyHosts([entry({ pid: 7 }), entry({ pid: 8 })])
    expect(pickHost(candidates)?.entry.pid).toBe(7)
    expect(pickHost(candidates, 8)?.entry.pid).toBe(8)
    expect(pickHost(candidates, 99)).toBeUndefined()
  })
})
