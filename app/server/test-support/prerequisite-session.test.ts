import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prerequisiteSession } from './prerequisite-session.js'

const scope = {
  id: randomUUID(), version: 1, fingerprint: 'b'.repeat(64), environment: randomUUID(),
  preflight: true as const, entity: 'NW02', country: 'US', currency: 'USD', calendar: 'Fiscal', ledger: 'Shared',
}
const target = {
  host: 'sandbox.operations.dynamics.com', companyId: 'DAT', environment: scope.environment,
  sandbox: true as const, tenantId: randomUUID(), clientId: randomUUID(),
}
const example = { companyVisible: false, ledgerVisible: false, currency: true, calendar: true, ledger: true }
function fixture() {
  const stop = new AbortController()
  const select = vi.fn(() => ({ ...scope }))
  const load = vi.fn(() => ({ ...target }))
  const auth = {
    username: 'tester@example.invalid', tenant: target.tenantId,
    token: 'fake-secret', expiresAt: Date.now() + 3_600_000,
  }
  const login = vi.fn(async () => auth)
  const read = vi.fn(async () => example)
  const run = prerequisiteSession(select, load, stop.signal, login, read)
  const prepare = () => run({ action: 'prepare', scope })
  async function connect() {
    const review = await prepare()
    if (review.state !== 'review') throw Error()
    const wait = await run({ action: 'connect', scope, key: review.key })
    if (wait.state !== 'waiting') throw Error()
    await Promise.resolve()
    const ready = await run({ action: 'status', id: wait.id })
    if (ready.state !== 'confirm') throw Error()
    expect(ready.username).toBe(auth.username)
    expect(JSON.stringify([review, wait, ready])).not.toContain(auth.token)
    return { action: 'prerequisites', id: wait.id, confirmation: ready.confirmation }
  }
  return { run, prepare, connect, login, auth, read, stop, select, load }
}

describe('isolated Finance prerequisite tests', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('reuses only the sign-in, including after a failed read', async () => {
    const { run, connect, login, read } = fixture()
    read.mockRejectedValueOnce(Error('fake-secret'))
    const first = await connect()
    expect(read).not.toHaveBeenCalled()
    const failed = await run(first)
    expect(failed.state).toBe('stopped')
    expect(JSON.stringify(failed)).not.toContain('fake-secret')
    expect((await run(first)).state).toBe('stopped')
    const second = await connect()
    expect(second.id).not.toBe(first.id)
    expect(second.confirmation).not.toBe(first.confirmation)
    expect(read).toHaveBeenCalledTimes(1)
    expect(await run(second)).toMatchObject({state: 'references', observed: example})
    expect((await run(second)).state).toBe('stopped')
    expect(login).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('cannot use the first confirmation for the next job', async () => {
    const { run, connect, read } = fixture()
    const first = await connect()
    await run(first)
    expect((await run({ ...await connect(), confirmation: first.confirmation })).state).toBe('stopped')
    expect(read).toHaveBeenCalledOnce()
  })

  it.each(['create', 'ledger', 'inspect', 'inspectLedger', 'compare', 'check', 'invoiceRecords',
    'invoiceCollisions', 'latest', 'cancel'])('ends reuse on %s', async action => {
    const { run, connect, prepare, read } = fixture()
    const request = await connect()
    expect((await run({ ...request, action })).state).toBe('stopped')
    expect((await run(request)).state).toBe('stopped')
    expect((await prepare()).state).toBe('stopped')
    expect(read).not.toHaveBeenCalled()
  })

  it.each(['scope', 'revision', 'mapping', 'shutdown', 'expiry', 'token expiry'])('ends on %s', async change => {
    const { run, connect, prepare, auth, stop, select, load, read, login } = fixture()
    if (change === 'token expiry') auth.expiresAt = Date.now() + 20_000
    await run(await connect())
    if (change === 'scope') await run({ action: 'prepare', scope: { ...scope, id: randomUUID() } })
    if (change === 'revision') select.mockReturnValueOnce({ ...scope, version: 2 })
    if (change === 'mapping') load.mockReturnValueOnce({ ...target, clientId: randomUUID() })
    if (change === 'shutdown') stop.abort()
    if (change === 'expiry') {
      vi.advanceTimersByTime(899_999)
      await connect()
      vi.advanceTimersByTime(1)
    }
    if (change === 'token expiry') vi.advanceTimersByTime(20_000)
    expect((await prepare()).state).toBe('stopped')
    expect((await prepare()).state).toBe('stopped')
    expect(read).toHaveBeenCalledOnce()
    expect(login).toHaveBeenCalledOnce()
  })

  it('drops in-flight evidence when the session ends', async () => {
    const { run, connect, read, stop } = fixture()
    read.mockImplementationOnce(async () => { stop.abort(); return example })
    const result = await run(await connect())
    expect(result.state).toBe('stopped')
    expect(result).not.toHaveProperty('observed')
  })

  it.each(['expired', 'missing expiry', 'wrong tenant', 'blank account'])('discards %s credentials', async issue => {
    const { auth, connect, prepare, read } = fixture()
    if (issue === 'expired') auth.expiresAt = Date.now()
    if (issue === 'missing expiry') auth.expiresAt = NaN
    if (issue === 'wrong tenant') auth.tenant = randomUUID()
    if (issue === 'blank account') auth.username = ' '
    await expect(connect()).rejects.toThrow()
    expect((await prepare()).state).toBe('stopped')
    expect(read).not.toHaveBeenCalled()
  })

  it('does not allow access outside the test runtime', () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(() => fixture()).toThrow('Requires the isolated test runner')
    } finally { vi.unstubAllEnvs() }
  })

  it('requires a fresh sign-in for a new process', async () => {
    const first = fixture()
    await first.run(await first.connect())
    const second = fixture()
    expect((await second.prepare()).state).toBe('review')
    expect(second.login).not.toHaveBeenCalled()
    await second.connect()
    expect(second.login).toHaveBeenCalledOnce()
  })

  it('refuses post-setup review before sign-in', async () => {
    const { run, login } = fixture()
    const { preflight: _, ...rest } = scope
    expect((await run({ action: 'prepare', scope: { ...rest, afterSetup: true } })).state).toBe('stopped')
    expect(login).not.toHaveBeenCalled()
  })
})
