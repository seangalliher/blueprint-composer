import { useEffect, useRef, useState } from 'react'
import type { WorkflowLink } from '../domain/process-catalog'
import { reuseOptions, confirmedMatch, checkLinks, processCoverage, type SelectedProcess, type LinkedCheck } from '../ui/linked-checks'

export function ExistingWorkflow({link,uses=1}:{link:WorkflowLink;uses?:number}) {
  return <div>
    <a href={link.url} target="_blank" rel="noopener noreferrer">
      {link.lifecycle==='draft'?'Continue existing draft':'Review published workflow'} · {link.name}
    </a>
    <small>Studio revision {link.serviceRevision} · {uses===1?'One selected process':uses+' selected processes share this workflow'}.
      Confirm permissions and dependencies in Studio before making changes.</small>
  </div>
}

export function LinkedChecks({ rows, scope, disabled, selected, locate }: {
  selected: SelectedProcess[]
  locate: (id: string) => void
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
  const matched = results?.filter(confirmedMatch).length ?? 0
  const options=results && reuseOptions(selected,rows,results)
  const coverage = results && processCoverage(selected, rows, results)
  const attention = coverage?.filter(result => result.reason) ?? []
  return <section className="deploy-check" aria-label="Linked workflow comparison">
    <button className="button button-secondary" type="button" disabled={disabled || !eligible || count !== undefined}
      onClick={() => void check()}>Check linked workflows ({eligible})</button>
    {count !== undefined && <button className="button button-secondary" type="button"
      onClick={() => controller.current?.abort()}>Stop checking</button>}
    <p role="status">
      {failed ? 'Could not confirm the same sandbox and sign-in. Refresh the connection and check again.'
        : count !== undefined ? 'Comparing saved links · ' + count + ' of ' + rows.length
        : results ? 'Processes with all links matching · ' + (selected.length - attention.length) + ' of ' + selected.length +
          ' · Needs review · ' + attention.length
        : 'Read-only comparison with Studio. Only previously service-verified links can be checked.'}
    </p>
    {results && <>
      {!!attention.length && <ul aria-label="Processes needing review">
        {attention.map(({ item, reason }) => <li key={item.id}>
          <strong>{item.company && item.company + ' · '}{item.name}</strong> · {reason}
          {item.state !== 'unavailable' && <button type="button" className="button button-secondary"
            aria-label={'Show process · ' + [item.company, item.name].filter(Boolean).join(' · ')}
            onClick={() => locate(item.id)}>Show process</button>}
        </li>)}
      </ul>}
      <strong>Matches saved link and current blueprint · {matched} of {rows.length} links</strong>
      <ul>{results.map((result,i) => {
        const { design, link } = rows[i]
        return <li key={i}>
          {result.conflict && <strong>{result.conflict} </strong>}
          {result.conflict ? 'Individual check · '+result.outcome : <strong>{result.outcome}</strong>} · {design.company} · {design.process.name} · {link.name}
          {result.reason && <small>{result.reason}</small>}
          {result.checkedAt && <small>{new Date(result.checkedAt).toLocaleString()}</small>}
          {!disabled && !!options?.get(i) && <ExistingWorkflow link={link} uses={options.get(i)}/>}
          {confirmedMatch(result) && !options?.has(i) &&
            <small>Review all selected uses of this workflow before reuse.</small>}
        </li>
      })}</ul>
      <small>Snapshot only. An unverified or missing link may still have a draft. Inspect it before retrying.
        Matching a draft does not confirm execution.</small>
    </>}
  </section>
}
