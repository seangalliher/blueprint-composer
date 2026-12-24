import { useEffect, useRef, useState } from 'react'
import { checkLinks, type LinkedCheck } from '../ui/linked-checks'

export function LinkedChecks({ rows, scope, disabled }: {
  rows: LinkedCheck[]
  scope: string
  disabled: boolean
}) {
  const controller = useRef<AbortController | undefined>(undefined)
  const [count, setCount] = useState<number>()
  const [failed, fail] = useState(false)
  const [results, set] = useState<Awaited<ReturnType<typeof checkLinks>>>()
  useEffect(() => () => controller.current?.abort(), [])
  async function check() {
    if (controller.current || disabled) return
    const current = new AbortController()
    controller.current = current
    setCount(0)
    set(undefined)
    fail(false)
    try {
      const data = await checkLinks(rows, scope, current.signal, setCount)
      if (!current.signal.aborted) set(data)
    } catch {
      if (!current.signal.aborted) fail(true)
    } finally {
      controller.current = undefined
      setCount(undefined)
    }
  }
  const eligible = rows.filter(row => row.request).length
  const matched = results?.filter(r => r.outcome === 'Matches saved link').length ?? 0
  return <section className="deploy-check" aria-label="Linked workflow comparison">
    <button className="button button-secondary" type="button" disabled={disabled || !eligible || count !== undefined}
      onClick={() => void check()}>Check linked workflows ({eligible})</button>
    {count !== undefined && <button className="button button-secondary" type="button"
      onClick={() => controller.current?.abort()}>Stop checking</button>}
    <p role="status">
      {failed ? 'Could not confirm the same sandbox and sign-in. Refresh the connection and check again.'
        : count !== undefined ? 'Comparing saved links · ' + count + ' of ' + rows.length
        : results ? 'Matches saved link and current blueprint · ' + matched + ' of ' + rows.length +
          ' · Needs review · ' + (results.length - matched)
        : 'Read-only comparison with Studio. Only previously service-verified links can be checked.'}
    </p>
    {results && <>
      <ul>{results.map((result,i) => {
        const { design, link } = rows[i]
        return <li key={i}>
          <strong>{result.outcome}</strong> · {design.company} · {design.process.name} · {link.name}
          {result.checkedAt && <small>{new Date(result.checkedAt).toLocaleString()}</small>}
        </li>
      })}</ul>
      <small>Snapshot only. An unverified or missing link may still have a draft. Inspect it before retrying.
        Matching a draft does not confirm execution.</small>
    </>}
  </section>
}
