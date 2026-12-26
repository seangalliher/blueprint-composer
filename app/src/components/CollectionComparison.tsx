import { useState } from 'react'
import { compareCollectionFiles, quantityChecks } from '../domain/collection-comparison'
import { PACK_LIMITS, decodeProcessPack, type ProcessPack } from '../domain/process-packs'

const versions = ['Original', 'My copy', 'Library']

function display(encoded: string) {
  if (!encoded) return 'Not set'
  const value = JSON.parse(encoded)
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.every(item => typeof item === 'string')) return value.join(', ') || 'None'
  return <pre tabIndex={0}>{JSON.stringify(value, null, 2)}</pre>
}

export function CollectionComparison({ local }: { local: ProcessPack }) {
  const [result, set] = useState<{
    rows: Awaited<ReturnType<typeof compareCollectionFiles>>
    checks: ReturnType<typeof quantityChecks>[]
  }>()
  const [message, say] = useState('')
  const [busy, lock] = useState(false)
  async function review(data: FormData) {
    lock(true)
    set(undefined)
    say('')
    try {
      const read = async (name: string) => {
        const file = data.get(name)
        if (!(file instanceof File) || file.size > PACK_LIMITS.bytes) throw Error()
        return decodeProcessPack(await file.text())
      }
      const original = await read('original')
      const update = await read('update')
      const rows = await compareCollectionFiles(original, local, update)
      const checks = [original, local, update].map(quantityChecks)
      const mismatches = checks.flat().filter(row => !row.agrees).length
      const conflicts = rows.flatMap(row => row.fields).filter(f => f.state === 'Conflict').length
      set({rows, checks})
      say((rows.length
        ? (conflicts === 1 ? '1 conflicting field.' : conflicts + ' conflicting fields.')
        : 'No changes in the compared fields.') + (mismatches
          ? ' Review unexpected quantity results before using this update.'
          : ' All sample quantities agree with the expected results.'))
    } catch {
      say(
        'Check both public files. Use the exact original and a later revision of that collection, each under 2 MB.',
      )
    } finally {
      lock(false)
    }
  }
  return (
    <details>
      <summary>Compare a library update</summary>
      <p>
        Compare your applied preview with the original download and a newer file. Check the publisher and
        licenses separately. Nothing is merged or uploaded.
      </p>
      <form
        className="pf-form"
        onSubmit={(e) => {
          e.preventDefault()
          void review(new FormData(e.currentTarget))
        }}
        onChange={() => {
          set(undefined)
          say('')
        }}
      >
        <label>
          Original collection
          <input required disabled={busy} type="file" name="original" accept=".json" />
        </label>
        <label>
          New library revision
          <input required disabled={busy} type="file" name="update" accept=".json" />
        </label>
        <button disabled={busy}>Compare designs</button>
      </form>
      <p role="status">{message}</p>
      {result && <details>
        <summary>Check sample invoices · {result.checks.flat().filter(row => !row.agrees).length} unexpected</summary>
        <p>Each file’s own examples use the same local quantity rule. This check does not run prompts, approvals or workflows.</p>
        {result.checks.map((rows,i) => <section key={versions[i]}>
          <strong>{versions[i]}</strong>
          <ul>{rows.map((row,index) => <li key={index}>
            {row.name} · {row.ordered} ordered, {row.received} received, {row.invoiced} invoiced · {row.calculated}
            {!row.agrees && <strong> (expected {row.expected})</strong>}
          </li>)}</ul>
        </section>)}
      </details>}
      {result?.rows.map((r) => (
        <details key={r.part}>
          <summary>
            {r.part} · {r.state}
          </summary>
          {r.fields.map(f => <section key={f.field}>
            <p><strong>{f.field ? f.field.replace(/([A-Z])/g, ' $1').toLowerCase() : r.part} · {f.state}</strong></p>
            <div className="collection-values">
              {[f.original, f.mine, f.theirs].map((value,i) => (
                <div key={versions[i]}><strong>{versions[i]}</strong><div>{display(value)}</div></div>
              ))}
            </div>
          </section>)}
        </details>
      ))}
    </details>
  )
}
