import { useEffect, useState } from 'react'
import { collectionKey } from '../domain/collections'
import { encodeProcessPack, portableHash, type ProcessPack } from '../domain/process-packs'
import { prepareReceiptCopy } from '../domain/receipt-adoption'

type Decision = 'Deferred' | 'Declined' | ''
type Offer = NonNullable<Awaited<ReturnType<typeof prepareReceiptCopy>>>

export function ReceiptOffer({ local, localId, busy, preview }: {
  local: ProcessPack
  localId: string
  busy: boolean
  preview: (pack: ProcessPack, content: string, hash: string) => void
}) {
  const [offer, set] = useState<(Offer & { content: string; hash: string })>()
  const [decision, choose] = useState<Decision>('')
  const [notice, say] = useState('')
  const [trial, select] = useState(0)
  useEffect(() => {
    let current = true
    async function load() {
      const { default: raw } = await import('../../../samples/company-models/invoice-collection-r2.json?raw')
      const option = await prepareReceiptCopy(local, localId, raw)
      if (!option) return
      const content = encodeProcessPack(option.draft)
      const hash = await portableHash(content)
      if (!current) return
      set({ ...option, content, hash })
      try {
        const stored = localStorage.getItem(option.key)
        if (stored === 'Deferred' || stored === 'Declined') choose(stored)
      } catch { say('This device cannot read saved decisions.') }
    }
    void load().catch(() => { if (current) say('Could not prepare the receipt example. Your copy is unchanged.') })
    return () => { current = false }
  }, [local, localId])
  if (!offer) return notice ? <p role="status">{notice}</p> : null
  const { draft, key, rehearsal } = offer
  const { workflow, app, skill } = draft.extensions[collectionKey]!.assets
  const example = rehearsal.trials[trial]
  function remember(value: Decision) {
    try {
      if (value) localStorage.setItem(key, value)
      else localStorage.removeItem(key)
      choose(value)
      say(value ? value + ' on this device. Your process is unchanged.' : 'Ready to review again.')
    } catch { say('Could not save this decision on the device.') }
  }
  return <details>
    <summary>Try an earlier receipt check{decision && ' · ' + decision}</summary>
    <p>Unpublished example · Check the order when Receiving records a delivery, before the invoice arrives. Hold incomplete receipts for investigation.</p>
    {decision ? <button type="button" onClick={() => remember('')}>Reconsider example</button> : <>
      <p><strong>Keep your settings</strong> · {workflow.reviewer} reviews in {app.name}. Your measure stays {draft.processes[0].process.outcome.metric}.</p>
      <details><summary>Retained matching instructions</summary><p>{skill.prompt}</p></details>
      <p>{rehearsal.first} This simulation uses fictional deliveries and the public review rules. Check your own policies separately.</p>
      <label>Try a delivery
        <select value={trial} onChange={event => select(Number(event.target.value))}>
          {rehearsal.trials.map((item, i) => <option key={item.name} value={i}>{item.name}</option>)}
        </select>
      </label>
      <p role="status">{example.finding} {example.route}</p>
      <p>Preview a separate draft before adding it. Evidence, private model settings and live connections stay behind. Deferring or declining saves a preference on this device only.</p>
      <div className="pf-tools">
        <button type="button" disabled={busy} onClick={() => preview(draft, offer.content, offer.hash)}>Preview separate draft</button>
        <button type="button" onClick={() => remember('Deferred')}>Defer</button>
        <button type="button" onClick={() => remember('Declined')}>Decline</button>
      </div>
    </>}
    <p role="status">{notice}</p>
  </details>
}
