import { useState } from 'react'
import { financeTables, financeTarget, type FinanceResult, type FinanceTarget } from '../domain/finance-discovery'
import { fetchStudioConnectionStatus } from '../ui/studio-mcp-client'
import { requestJson } from '../ui/workbench'

export function FinanceDiscovery({ environment }: { environment: string }) {
  const [target, choose] = useState<FinanceTarget>()
  const [result, show] = useState<FinanceResult>()
  const [address, edit] = useState('')
  const [message, say] = useState('')
  const [busy, wait] = useState(false)

  async function check() {
    show(undefined)
    wait(true)
    say('Checking Studio selection…')
    try {
      const s = await fetchStudioConnectionStatus()
      const host = address.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '')
      const current = financeTarget.safeParse({ environment, host, account: s.account, signInKey: s.signInKey })
      if (!s.ready || !s.signedIn || s.signingIn || !s.environmentAllowed ||
          s.environment?.type?.toLowerCase() !== 'sandbox' || s.environment.id.toLowerCase() !== environment.toLowerCase() ||
          !current.success) {
        choose(undefined)
        say('Check the Finance URL and connect to the same Studio sandbox in Connections.')
        return
      }
      if (!target || target.signInKey !== current.data.signInKey || target.account !== s.account) {
        choose(current.data)
        say('Confirm the account and Finance address before continuing.')
        return
      }
      say('Reading connector metadata. Large table lists can take a minute…')
      const data = await requestJson<FinanceResult>('/api/finance/discovery', {
        method: 'POST', body: JSON.stringify(target), signal: AbortSignal.timeout(180000),
      })
      if (data.host !== host || data.environment !== environment) throw Error('The target changed. Check your selection.')
      show(data)
      say('')
    } catch (error) {
      choose(undefined)
      say(error instanceof Error ? error.message : 'Could not complete the table check.')
    } finally {
      wait(false)
    }
  }
  return <details>
    <summary>Check Finance tables in a sandbox</summary>
    <p>Confirm the Finance URL for this environment in Power Platform admin center. This reads connector metadata only. No company details are sent.</p>
    <label>Sandbox Finance URL
      <input value={address} disabled={busy} maxLength={110} placeholder="https://example.operations.dynamics.com"
        onChange={e => { edit(e.target.value); choose(undefined); show(undefined); say('') }} />
    </label>
    {target && <p>{target.account} · {target.environment} · {target.host}</p>}
    <button type="button" disabled={busy || !address.trim()} onClick={check}>
      {target ? 'Check setup tables' : 'Review sandbox connection'}
    </button>
    <p role="status">{message}</p>
    {result && <section>
      <h4>{result.listed.length} of {financeTables.length} setup tables listed</h4>
      <p>Finance connector · {new Date(result.checkedAt).toLocaleString()}</p>
      <ul>{financeTables.map(([name,label]) => <li key={name}>
        {label} ({name}) · {result.listed.includes(name) ? 'Listed' : 'Not listed · availability unknown'}
      </li>)}</ul>
      <p>Confirm the environment mapping separately. These results do not verify company records, permissions or deployment readiness.</p>
    </section>}
  </details>
}
