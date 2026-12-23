import { useState, type FormEvent } from 'react'
import { CircleAlert, ClipboardCheck, LoaderCircle } from 'lucide-react'
import { studioDraftJobSchema, studioDraftReconcileRequestSchema, type StudioDraftJob } from '../domain/studio-draft'
import { Modal } from '../ui/Controls'
import { dateTime, errorMessage, requestJson } from '../ui/workbench'

export type ReconcileTarget = { job: StudioDraftJob; draftName?: string; environmentId?: string }

/**
 * Lets a person record that they checked Copilot Studio and found no draft left by a failed attempt. The Composer cannot
 * look for one itself, so this is an attestation that stays with the job. Nothing is retried or created here.
 */
export function ReconcileCreationDialog({ target, onClose, onReconciled }: { target: ReconcileTarget; onClose: () => void; onReconciled: (job: StudioDraftJob) => void }) {
  const [note, setNote] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!confirmed || saving) return
    const body = studioDraftReconcileRequestSchema.safeParse({ outcome: 'no-draft-found', note })
    if (!body.success) {
      setError('Describe what you checked in one line of up to 500 characters.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const job = studioDraftJobSchema.parse(await requestJson<unknown>(`/api/studio-drafts/${encodeURIComponent(target.job.id)}/reconcile`, { method: 'POST', body: JSON.stringify(body.data) }))
      onReconciled(job)
    } catch (caught) {
      setError(errorMessage(caught))
      setSaving(false)
    }
  }

  return <Modal title="Record that no draft was found" titleId="studio-reconcile-title" onClose={() => { if (!saving) onClose() }}>
    <form onSubmit={event => void submit(event)}>
      <div className="modal-body">
        <p>This attempt failed before the Composer received a workflow link, so it cannot tell whether Copilot Studio kept a partial draft. Check Copilot Studio yourself, then record what you found. The record is permanent, and it lets you create another draft for this process.</p>
        <dl className="compact-facts">
          <div><dt>Attempt</dt><dd className="mono">{target.job.id}</dd></div>
          <div><dt>Last observed</dt><dd>{dateTime(target.job.updatedAt)}</dd></div>
          {target.draftName && <div><dt>Draft name to look for</dt><dd>{target.draftName}</dd></div>}
          {target.environmentId && <div><dt>Environment</dt><dd className="mono">{target.environmentId}</dd></div>}
        </dl>
        <label className="field">What did you check?<input required autoFocus maxLength={500} autoComplete="off" value={note} placeholder="For example: searched the workflow list in this environment for the draft name" onChange={event => setNote(event.target.value)} /></label>
        <label className="review-acknowledgement"><input type="checkbox" checked={confirmed} disabled={saving} onChange={event => setConfirmed(event.target.checked)} /><span>I searched Copilot Studio for a workflow this attempt may have created and found none.</span></label>
        {error && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
      </div>
      <footer className="modal-footer">
        <button type="button" className="button button-secondary" disabled={saving} onClick={onClose}>Cancel</button>
        <button type="submit" className="button button-primary" disabled={!confirmed || !note.trim() || saving}>{saving ? <LoaderCircle size={15} className="spin" /> : <ClipboardCheck size={15} />}Record result</button>
      </footer>
    </form>
  </Modal>
}
