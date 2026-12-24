import { useState } from 'react'
import { receiptPattern } from '../domain/receipt-pattern'
import { downloadText } from '../ui/workbench'

export function ReceiptPattern() {
  const [file, show] = useState('')
  const [error, fail] = useState(false)
  return (
    <section aria-label="Reusable receipt check">
      <p>
        Reuse the early receipt check in another company. This draft uses the public invoice starter.
        Local edits, cases, connections and results stay here.
      </p>
      {!file ? (
        <button
          type="button"
          onClick={async () => {
            try {
              show(await receiptPattern())
              fail(false)
            } catch {
              fail(true)
            }
          }}
        >
          Preview reusable design
        </button>
      ) : (
        <>
          <p>
            Compare the order and receipt before invoice review. Hold missing or mismatched receipts.
            Review local controls after importing in Blueprint Library.
          </p>
          <textarea readOnly aria-label="Exact blueprint file" rows={6} value={file} />
          <button type="button" onClick={() => downloadText('early-receipt-check.json', file)}>
            Download receipt blueprint
          </button>
          <button type="button" onClick={() => show('')}>
            Close preview
          </button>
        </>
      )}
      {error && <p role="alert">Could not validate the starter. No file was created.</p>}
    </section>
  )
}
