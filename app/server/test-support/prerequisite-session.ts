import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { ledgerScope, type LedgerScope } from '../../src/domain/ledger-check.js'
import { registration, type Registration, type ErpResult } from '../../src/domain/erp-mcp.js'
import { erpSession, signIn } from '../erp-mcp.js'
import { readPrerequisites } from '../erp-read.js'

const allowed = z.object({ action: z.enum(['prepare', 'connect', 'status', 'prerequisites', 'cancel']) })
const closed = { state: 'stopped', reason: 'Finance test session closed. Start a new isolated test.' } as const

// Imported only by the test launcher. The installed server has no switch for this.
export function prerequisiteSession(
  select: Parameters<typeof erpSession>[0], load: () => Registration, shutdown: AbortSignal,
  login = signIn, read = readPrerequisites,
) {
  if (process.env.NODE_ENV !== 'test') throw Error('Requires the isolated test runner.')
  const lifetime = new AbortController()
  let binding: { scope: LedgerScope, target: Registration } | undefined
  let account: Awaited<ReturnType<typeof signIn>> | undefined
  let expires = Infinity
  let timer: NodeJS.Timeout | undefined
  function close() {
    clearTimeout(timer)
    account = undefined
    lifetime.abort()
    return closed
  }
  shutdown.addEventListener('abort', close, { once: true })

  function current() {
    try {
      return !shutdown.aborted && !lifetime.signal.aborted && Date.now() < expires && !!binding &&
        isDeepStrictEqual(binding.scope, select(binding.scope.id)) && isDeepStrictEqual(binding.target, load())
    } catch { return false }
  }

  // Each connect creates a separate five-minute job and one-use confirmation.
  // No creation, invoice, comparison or receipt providers are installed.
  const authenticate: typeof signIn = async (target, show, signal) => {
    if (!current() || !isDeepStrictEqual(target, binding?.target)) throw Error()
    if (account) return account
    try {
      const auth = await login(target, show, signal)
      const now = Date.now()
      if (signal.aborted || !current() || !auth.token || !auth.username.trim() ||
        auth.tenant.toLowerCase() !== target.tenantId.toLowerCase() ||
        !auth.expiresAt || !Number.isFinite(auth.expiresAt) || auth.expiresAt <= now) throw Error()
      expires = Math.min(now + 15 * 60_000, auth.expiresAt)
      timer = setTimeout(close, expires - now)
      timer.unref()
      account = auth
      return auth
    } catch {
      close()
      throw Error()
    }
  }
  const check = erpSession(select, load, authenticate, undefined, lifetime.signal,
    undefined, undefined, undefined, (target, scope, token, signal, valid) =>
      read(target, scope, token, signal, () => current() && valid()))

  return async (input: unknown): Promise<ErpResult> => {
    const action = allowed.safeParse(input)
    if (!action.success || action.data.action === 'cancel') return close()
    try {
      if (!binding) {
        const first = z.strictObject({action: z.literal('prepare'), scope: ledgerScope}).parse(input)
        if (!first.scope.preflight || first.scope.afterSetup) return close()
        binding = {scope: first.scope, target: registration.parse(load())}
      }
      if (!current()) return close()
      if (action.data.action === 'prepare' || action.data.action === 'connect') {
        const { scope } = z.object({scope: ledgerScope}).parse(input)
        if (!isDeepStrictEqual(binding.scope, scope)) return close()
      }
      const result = await check(input)
      if (!current()) return close()
      return result
    } catch { return close() }
  }
}
