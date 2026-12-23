import { useState } from 'react'
import { compareCollectionFiles } from '../domain/collection-comparison'
import { PACK_LIMITS, decodeProcessPack, type ProcessPack } from '../domain/process-packs'

export function CollectionComparison({ local }: { local: ProcessPack }) {
  const [result, set] = useState<Awaited<ReturnType<typeof compareCollectionFiles>>>()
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
      const rows = await compareCollectionFiles(await read('original'), local, await read('update'))
      set(rows)
      say(
        rows.length
          ? rows.filter((r) => r.state === 'Conflict').length + ' conflicts to review.'
          : 'No changes in the compared fields.',
      )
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
      {result?.map((r) => (
        <details key={r.part}>
          <summary>
            {r.part} · {r.state}
          </summary>
          {[
            ['Original', r.original],
            ['My copy', r.mine],
            ['Library', r.theirs],
          ].map(([name, value]) => (
            <label key={name}>
              {name}
              <textarea readOnly rows={4} value={JSON.stringify(JSON.parse(value), null, 2)} />
            </label>
          ))}
        </details>
      ))}
    </details>
  )
}
