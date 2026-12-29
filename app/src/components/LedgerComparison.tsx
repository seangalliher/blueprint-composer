import { useState } from 'react'
import { dateLedger, ledgerTime, ledgerQuery, readLedger, type LedgerEvidence } from '../domain/ledger-evidence'
import { setup, type CoreFoundation } from '../domain/core-foundation'

export function LedgerComparison({ core, change }: {
  core: CoreFoundation
  change: (next: CoreFoundation) => void
}) {
  const saved = core.ledgerImport
  const [origin, edit] = useState(saved?.host ?? '')
  const [message, say] = useState('')
  const [pending, preview] = useState<LedgerEvidence>()
  const [stamp, setStamp] = useState('')
  const dated = pending && dateLedger(pending, stamp)
  const query = ledgerQuery(origin, core.entity)
  return (
    <details>
      <summary>Compare the Finance ledger · {core.entity}</summary>
      <p>In Power Platform admin center, check that the Finance and Operations URL belongs to {core.environmentId}. Open Finance in your browser and select {core.entity}.</p>
      <label>
        Finance and Operations URL
        <input type="url" placeholder="https://example.operations.dynamics.com"
          value={origin} onChange={e => {
            edit(e.target.value)
            preview(undefined)
            say('')
          }} />
      </label>
      {origin && !query && <p>Use the root operations.dynamics.com address and a simple legal entity code.</p>}
      {query && (
        <>
          <p>Open this read-only address in the same signed-in browser. If access is denied, check the company and permissions in Finance.</p>
          <label>
            Ledger query
            <textarea readOnly rows={3} value={query.url} onFocus={e => e.target.select()} />
          </label>
          <button type="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(query.url)
              say('Copied the ledger query.')
            } catch {
              say('Select the query above and copy it manually.')
            }
          }}>Copy ledger query</button>
          <label>
            Paste the JSON response only
            <textarea rows={2} autoComplete="off" spellCheck={false} value=""
              onChange={e => {
                const result = readLedger(e.target.value, origin, core.entity, core.environmentId)
                setStamp('')
                preview(result)
                say(result ? '' : 'Expected one matching ledger from this address. Check the company, fields and permissions. No changes made.')
              }} />
          </label>
          <p>The pasted response is discarded after reading the five fields. A paste cannot verify the source or when Finance was checked.</p>
        </>
      )}
      <p role="status">{message}</p>
      {pending && (
        <section>
          <h4>Review {pending.host} · {core.entity}</h4>
          <ul>{setup.map(([key, label]) => {
            if (!(key in pending.values)) return null
            const k = key as keyof LedgerEvidence['values']
            return <li key={key}>{label} · {saved && saved.values[k] + ' → '}{pending.values[k]}</li>
          })}</ul>
          <label>Ledger read time (UTC, optional)
            <input type="datetime-local" step="1" value={stamp} onChange={e=>setStamp(e.target.value)}/>
          </label>
          <p>Use the time Finance was checked. Leave it blank if unknown. Undated imports alone cannot establish drift or count toward peer coverage.</p>
          {!dated && <p role="alert">Enter a valid UTC time no later than now.</p>}
          <button type="button" disabled={!dated} onClick={() => {
            const evidence = dateLedger(pending,stamp)
            if (!evidence) return
            change({ ...core, ledgerImport: evidence })
            preview(undefined)
            say('Added to the draft. Review differences below before saving.')
          }}>{saved ? 'Replace imported ledger' : 'Use ledger in draft'}</button>
          <button type="button" onClick={() => preview(undefined)}>Discard preview</button>
        </section>
      )}
      {saved && (
        <>
          <p>Unverified import · {saved.host} · {saved.importedAt} · {ledgerTime(saved)}</p>
          <button type="button" onClick={() => {
            change({ ...core, ledgerImport: undefined })
            preview(undefined)
            say('Removed the ledger from this draft.')
          }}>Remove imported ledger</button>
        </>
      )}
    </details>
  )
}
