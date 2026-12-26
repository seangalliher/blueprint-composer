import { useRef, useState } from 'react'
import { compareProposal, proposalQueries, type Proposal } from '../domain/proposal-comparison'

async function read(file: File) {
  if (!file.size || file.size > 16384) throw Error()
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
}

export function ProposalComparison({ proposal, current }: { proposal: Proposal; current: () => Promise<boolean> }) {
  const [open, expand] = useState(false)
  const [origin, change] = useState('')
  const [confirmed, confirmHost] = useState(false)
  const [pending, lock] = useState(false)
  const [error, say] = useState('')
  const [result, show] = useState<ReturnType<typeof compareProposal>>()
  const company = useRef<HTMLInputElement>(null)
  const ledger = useRef<HTMLInputElement>(null)
  const query = proposalQueries(origin, proposal.proposed.entity)
  const generation = useRef(0)
  function clear() {
    generation.current++
    lock(false)
    show(undefined)
    say('')
  }
  async function check() {
    const first = company.current?.files?.[0]
    const second = ledger.current?.files?.[0]
    if (pending || !confirmed || !query) return
    clear()
    if (!first || !second) return say('Choose both JSON files from this Finance address.')
    const ticket = generation.current
    lock(true)
    try {
      const rows = compareProposal(proposal, origin, await read(first), await read(second))
      if (ticket !== generation.current) return
      if (!rows) return say('Expected one matching company and one matching ledger. Check the host, company code and file fields. An empty response does not prove absence.')
      const matches = await current()
      if (ticket !== generation.current) return
      if (!matches) return say('The saved proposal has changed. Reopen the company before comparing.')
      show(rows)
    } catch {
      if (ticket === generation.current) say('Could not read both files or confirm the saved proposal. Check the file sizes and reopen the company.')
    } finally {
      if (ticket === generation.current) lock(false)
    }
  }
  return <details onToggle={e=>{
    expand(e.currentTarget.open)
    if (!e.currentTarget.open) { clear(); change(''); confirmHost(false) }
  }}>
    <summary>Compare after setup · {proposal.proposed.entity}</summary>
    {open && <>
      <p>Use this after an administrator sets up the company. Check the Finance address against environment {proposal.environmentId} before reading any records.</p>
      <label>Finance address for comparison
        <input value={origin} placeholder="https://example.operations.dynamics.com"
          onChange={e=>{ clear(); change(e.target.value); confirmHost(false) }} />
      </label>
      {!query && origin && <p>Enter a Finance host without a path or query.</p>}
      {query && <>
        <label><input type="checkbox" checked={confirmed} onChange={e=>{ clear(); confirmHost(e.target.checked) }} />
          I confirmed {query.host} belongs to this environment.</label>
        {confirmed && <>
          <p>Open each read-only address in your authorized browser and save the JSON response. Files stay on this device. Limit 16 KiB each.</p>
          {([['Legal entity', query.company, company], ['Ledger', query.ledger, ledger]] as const).map(([label,url,ref])=>
            <div key={label}>
              <label>{label} query for comparison<textarea readOnly rows={3} value={url} onFocus={e=>e.target.select()} /></label>
              <label>{label} response file<input type="file" accept=".json" ref={ref} onChange={clear} /></label>
            </div>)}
          <button type="button" disabled={pending} onClick={check}>{pending?'Comparing…':'Compare with saved proposal'}</button>
          <p role="status">{error || (result && result.filter(row=>row.match).length+' of 4 values match the proposal in the supplied files.')}</p>
          {result && <>
            <dl>{result.map(row=><div key={row.label}>
              <dt>{row.label} · {row.match?'Matches':'Differs'}</dt>
              <dd>Planned · <bdi>{row.target}</bdi> / Recorded · <bdi>{row.observed}</bdi></dd>
            </div>)}</dl>
            <p>File origin and check time are unverified. Confirm differences in Finance. Address details, dimensions and structures still need review. Closing this comparison clears the results.</p>
          </>}
        </>}
      </>}
    </>}
  </details>
}
