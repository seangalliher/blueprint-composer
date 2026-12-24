import { useState } from 'react'
import { GitCompare } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'
import { Modal } from '../ui/Controls'
import { InvoiceRehearsal } from './InvoiceRehearsal'

const standard = 'procure-to-pay-invoice-review'
const tighter = standard + '-strict'
type Pair = { process: ManagedProcess; blueprint: Blueprint }

export function InvoiceAlternative({
  process,
  blueprint,
  records,
  visit,
}: Pair & { records: ManagedProcess[]; visit: (pair: Pair) => void }) {
  const strict = process.id === tighter
  const other = records.find((r) => r.id === (strict ? standard : tighter))
  const [open, show] = useState(false)
  const [selected, select] = useState(!strict)
  const [busy, lock] = useState(false)
  const [error, warn] = useState(false)
  if (!strict && process.id !== standard) return null
  async function change() {
    lock(true)
    try {
      const pair = await requestJson<Pair>('/api/guide/invoice-alternative', {
        method: 'POST',
        body: JSON.stringify({
          strict,
          version: process.version,
          blueprintVersion: blueprint.version,
          targetVersion: other?.version ?? 0,
        }),
      })
      show(false)
      visit(pair)
    } catch {
      warn(true)
    } finally {
      lock(false)
    }
  }
  return (
    <>
      <button
        onClick={() => {
          show(true)
          select(!strict)
          warn(false)
        }}
      >
        <GitCompare />
        Compare price rules
      </button>
      {open && (
        <Modal
          title="Compare invoice policies"
          className="guide"
          titleId="price-policy-title"
          onClose={() => {
            if (!busy) show(false)
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="guide-body">
            <small>AP-SOP-014 · Current rule {strict ? '1%' : '2%'}</small>
            <h3>Which invoices need a buyer?</h3>
            <p>
              Compare the two supplied-data workflows. Both check prior postings and receipts first. AP
              retains the final review. Neither workflow posts or pays.
            </p>
            <InvoiceRehearsal strict={selected} select={select} busy={busy} expanded />
            <p>
              {selected === strict
                ? 'This is your current policy.'
                : other
                  ? 'Open the existing alternative with its own workflow links.'
                  : 'Save a separate process and blueprint. Your current design and workflow links stay unchanged.'}{' '}
              Use Create workflow in the chosen blueprint to review the Studio draft. The Finance sandbox
              check stays separate.
            </p>
            {error && (
              <p role="alert">
                Could not confirm both reviewed mappings. Refresh the portfolio and check the saved
                designs before continuing.
              </p>
            )}
            <button
              className="button button-primary"
              disabled={busy || error}
              onClick={() => (selected === strict ? show(false) : void change())}
            >
              {selected === strict
                ? 'Keep current policy'
                : (other ? 'Open' : 'Save and open') + ' ' + (selected ? '1%' : '2%') + ' blueprint'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
