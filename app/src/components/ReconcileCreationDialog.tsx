import { fetchStudioConnectionStatus, fetchStudioMcpInventory, type StudioInventoryReport } from '../ui/studio-mcp-client'
import { useEffect, useState, type FormEvent } from 'react'
import { CircleAlert, ClipboardCheck, LoaderCircle } from 'lucide-react'
import { studioDraftJobSchema, studioDraftReconcileRequestSchema, type StudioDraftJob } from '../domain/studio-draft'
import { managedProcessSchema, studioWorkflowIdentity, type ManagedProcess } from '../domain/process-catalog'
import { Modal } from '../ui/Controls'
import { dateTime, errorMessage, requestJson } from '../ui/workbench'

export type ReconcileTarget = { job: StudioDraftJob; draftName?: string; environmentId?: string }

/**
 * Lets a person record that they checked Copilot Studio and found no draft left by a failed attempt. A name search helps
 * locate candidates. Only the reviewer can attest to the result. Nothing is retried or created here.
 */
export function ReconcileCreationDialog({ target, onClose, onReconciled, onRestore }: { onRestore?: (p: ManagedProcess) => void; target: ReconcileTarget; onClose: () => void; onReconciled: (job: StudioDraftJob) => void }) {
  const [note, setNote] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [checking, check] = useState(false)
  const [result, show] = useState<StudioInventoryReport | 'unavailable' | null>(null)
  const [session, remember] = useState('')
  const [candidate, compare] = useState('')
  const [link, paste] = useState('')
  const direct = studioWorkflowIdentity(link.trim())
  const validLink = direct && direct.environmentId === target.environmentId?.toLowerCase()
  const pendingLink = link.trim().length > 0
  const [comparison, report] = useState<{ id: string; message: string; ticket?: string; key?: string }>()
  const [identity, identify] = useState('')
  const { environmentId, draftName } = target
  useEffect(() => {
    if (!candidate || !environmentId) return
    const controller = new AbortController()
    const { signal } = controller
    async function inspect(id: string) {
      const before = await fetchStudioConnectionStatus(fetch, signal)
      if (!before.signedIn || !before.ready || !before.contractVerified || !before.account ||
          !before.signInKey || before.environment?.id.toLowerCase() !== id.toLowerCase() ||
          (session && before.signInKey !== session)) throw Error()
      const response = await requestJson<{
        workflowId: string; jobId: string; environmentId: string; status: string
        lifecycle: string; checkedAt: string; ticket?: string
      }>('/api/studio/mcp/compare-candidate', {
        method: 'POST', signal,
        body: JSON.stringify({ jobId: target.job.id, workflowId: candidate, environmentId: id, signInKey: before.signInKey }),
      })
      const current = await fetchStudioConnectionStatus(fetch, signal)
      if (!current.signedIn || !current.ready || !current.contractVerified || current.signInKey !== before.signInKey ||
          current.account !== before.account || current.contractCapturedAt !== before.contractCapturedAt ||
          current.environment?.id.toLowerCase() !== id.toLowerCase() ||
          response.jobId !== target.job.id || response.workflowId !== candidate || response.environmentId !== id)
        throw Error()
      const message = response.status === 'missing' ? 'Studio could not find this workflow.'
        : response.status === 'drifted' ? 'The definition differs from the saved attempt.'
          : response.status === 'aligned' ? 'The definition matches. This does not prove which attempt created it.'
            : 'Could not compare the definition.'
      if (!signal.aborted) report({ id: candidate, key: before.signInKey, ticket: response.status === 'aligned' && response.lifecycle === 'draft' ? response.ticket : undefined, message: message + ' · ' + response.lifecycle + ' · ' + dateTime(response.checkedAt) })
    }
    void inspect(environmentId).catch(() => {
      if (!signal.aborted) report({ id: candidate, message: 'Could not verify this candidate. Check Studio, then search again.' })
    }).finally(() => { if (!signal.aborted) compare('') })
    return () => controller.abort()
  }, [candidate, environmentId, session, target.job.id])
  useEffect(() => {
    if (!checking || !environmentId || !draftName) return
    const controller = new AbortController()
    const { signal } = controller
    async function scope() {
      const status = await fetchStudioConnectionStatus(fetch, signal)
      if (!status.signedIn || !status.ready || !status.contractVerified || !status.signInKey ||
          !status.account || status.environment?.id.toLowerCase() !== environmentId?.toLowerCase()) {
        throw Error('Check the selected Studio environment')
      }
      return { key: status.signInKey, signature: JSON.stringify([status.signInKey, status.account, status.contractCapturedAt]) }
    }
    async function search(name:string, id:string) {
      const before = await scope()
      const report = await fetchStudioMcpInventory(fetch, signal, id, before.key)
      if (report.environmentId.toLowerCase() !== id.toLowerCase() || before.signature !== (await scope()).signature) {
        throw Error('Studio selection changed')
      }
      if (!signal.aborted) remember(before.key)
      if (!signal.aborted) show({...report, workflows:report.workflows.filter(
        item=>item.name.trim().toLowerCase() === name.trim().toLowerCase())})
    }
    void search(draftName,environmentId)
      .catch(()=>{ if (!signal.aborted) show('unavailable') })
      .finally(()=>{ if (!signal.aborted) check(false) })
    return () => controller.abort()
  }, [checking, environmentId, draftName])

  const reviewing = !!comparison?.ticket
  const pasted = studioWorkflowIdentity(identity.trim())
  const confirmedId = pasted
    ? pasted.environmentId === environmentId?.toLowerCase() ? pasted.workflowId : ''
    : identity.trim().toLowerCase()
  const canRestore = reviewing && !!onRestore && !!confirmedId && confirmedId === comparison?.id.toLowerCase()

  async function restore() {
    if (!canRestore || !onRestore || saving || !comparison?.ticket) return
    setSaving(true)
    setError(null)
    try {
      const result = await requestJson<{ process: unknown; job: unknown }>('/api/studio/mcp/restore-link', {
        method: 'POST', body: JSON.stringify({
          jobId: target.job.id, workflowId: comparison.id, environmentId, signInKey: comparison.key,
          ticket: comparison.ticket, confirmedWorkflowId: confirmedId,
        }),
      })
      const job = studioDraftJobSchema.parse(result.job)
      const process = managedProcessSchema.parse(result.process)
      const workflow = job.workflowUrl && studioWorkflowIdentity(job.workflowUrl)
      const links = process.workflows.filter(w=>w.url===job.workflowUrl)
      if (!job.recovery || job.status!=='succeeded' || job.id!==target.job.id ||
          job.processId!==target.job.processId || process.id!==job.processId ||
          job.processVersion!==target.job.processVersion || process.version!==job.processVersion+1 ||
          job.blueprintId!==target.job.blueprintId || process.blueprintId!==job.blueprintId ||
          job.blueprintVersion!==target.job.blueprintVersion ||
          !workflow || workflow.environmentId!==environmentId?.toLowerCase() || workflow.workflowId!==confirmedId ||
          links.length!==1 || links[0].blueprintVersion!==job.blueprintVersion ||
          links[0].verification!=='service-verified' || links[0].lifecycle!=='draft' || !links[0].serviceRevision)
        throw Error()
      onRestore(process)
    } catch {
      setError('Could not confirm the restored link. Close and refresh history before comparing again. Check the saved revision and Studio connection.')
      identify('')
      setSaving(false)
      report(undefined)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pendingLink || reviewing || !confirmed || saving || checking || candidate) return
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

  function resetChoice() {
    identify('')
    setError(null)
    setConfirmed(false)
    setNote('')
    report(undefined)
  }

  return <Modal title="Review interrupted creation" titleId="studio-reconcile-title" onClose={() => { if (!saving) onClose() }}>
    <form onSubmit={event => void submit(event)}>
      <div className="modal-body">
        <p>Composer received no link. Check Studio for an existing workflow before trying again. Compare a candidate and verify its identity with the owner before restoring a link.</p>
        <dl className="compact-facts">
          <div><dt>Attempt</dt><dd className="mono">{target.job.id}</dd></div>
          <div><dt>Last observed</dt><dd>{dateTime(target.job.updatedAt)}</dd></div>
          {target.draftName && <div><dt>Draft name to look for</dt><dd>{target.draftName}</dd></div>}
          {target.environmentId && <div><dt>Environment</dt><dd className="mono">{target.environmentId}</dd></div>}
        </dl>
        {environmentId && draftName && <>
          <button type="button" className="button button-secondary" disabled={saving || checking || !!candidate}
            onClick={()=>{ resetChoice(); paste(''); remember(''); show(null); check(true) }}>Find matching workflows</button>
          <div role="status">
            {checking && <p>Checking the recorded environment…</p>}
            {result === 'unavailable' && <p>Could not check the recorded environment. Verify the Studio connection and selection or search manually.</p>}
            {result && result !== 'unavailable' && <>
              <p>{result.environmentName} · {dateTime(result.checkedAt)} · {result.workflows.length} exact name {result.workflows.length === 1 ? 'match' : 'matches'}</p>
              {(result.truncated || result.skippedEntries > 0) && <p>Incomplete inventory. Some workflows were omitted.</p>}
              {result.workflows.length > 0 && <ul>{result.workflows.map((item,index)=>
                <li key={index}>{item.lifecycle} · <span className="mono">{item.workflowId}</span>
                  {item.registered && ' · Linked in Composer'}
                  {!item.registered && <button className="button button-secondary" type="button"
                    disabled={saving || !!candidate} onClick={() => {
                      resetChoice()
                      paste('')
                      compare(item.workflowId)
                    }}>{candidate === item.workflowId ? 'Comparing…' : 'Compare with saved attempt'}</button>}
                  {!pendingLink && comparison?.id === item.workflowId && <p>{comparison.message}</p>}
                </li>)}</ul>}
              <p>Check IDs and details in Studio. Names can repeat or change. Only record a result after confirming no draft from this attempt remains.</p>
            </>}
          </div>
        </>}
        {environmentId && <details>
          <summary>Already have the Studio link?</summary>
          <p>Use the original draft link if the list is incomplete. Composer checks the recorded environment, name and definition.</p>
          <label className="field">Original Studio workflow URL
            <input autoComplete="off" maxLength={500} value={link} disabled={saving || checking || !!candidate}
              onChange={e=>{ resetChoice(); paste(e.target.value) }}
              onKeyDown={e=>{ if(e.key==='Enter') e.preventDefault() }}/>
          </label>
          {pendingLink && !validLink && <p role="alert">Use a Copilot Studio workflow URL for the recorded environment without query parameters or a fragment.</p>}
          <button type="button" className="button button-secondary"
            disabled={!validLink || saving || checking || !!candidate}
            onClick={()=>{ if(validLink){ resetChoice(); compare(direct.workflowId) }}}>
            {candidate && pendingLink ? 'Comparing…' : 'Compare linked workflow'}
          </button>
          {pendingLink && <button type="button" className="button button-secondary" disabled={saving || !!candidate}
            onClick={()=>{ resetChoice(); paste('') }}>Clear link</button>}
        </details>}
        {pendingLink && comparison && <p role="status">{comparison.id} · {comparison.message}</p>}
        {reviewing ? <>
          <h3>Restore the local link</h3>
          {onRestore ? <>
            <p>Confirm this is the original draft in Studio. Composer will recheck it and update only the local process history. Nothing will be created, published or run.</p>
            <label className="field">Workflow ID or URL from Studio
              <input autoComplete="off" maxLength={500} value={identity} disabled={saving}
                onChange={event => identify(event.target.value)} />
            </label>
            {!!identity && !canRestore && <p role="alert">Check the workflow ID and environment against the selected draft.</p>}
          </> : <p>Save or discard edits and return to the original process and blueprint revision before restoring.</p>}
        </> : pendingLink ? <p>Clear the link before recording that no draft remains.</p> : <>
        <p>If no draft remains, your note permanently records that finding and allows a fresh creation attempt.</p>
        <label className="field">What did you check?<input required autoFocus maxLength={500} autoComplete="off" value={note} placeholder="For example: searched the workflow list in this environment for the draft name" onChange={event => setNote(event.target.value)} /></label>
        <label className="review-acknowledgement"><input type="checkbox" checked={confirmed} disabled={saving || checking || !!candidate} onChange={event => setConfirmed(event.target.checked)} /><span>I searched Copilot Studio for a workflow this attempt may have created and found none.</span></label>
        </>}
        {error && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
      </div>
      <footer className="modal-footer">
        <button type="button" className="button button-secondary" disabled={saving} onClick={onClose}>Cancel</button>
        {reviewing ? <button type="button" className="button button-primary" disabled={saving || !canRestore}
          onClick={() => void restore()}>{saving ? 'Verifying…' : 'Verify and restore link'}</button> :
        <button type="submit" className="button button-primary" disabled={pendingLink || checking || !!candidate || !confirmed || !note.trim() || saving}>{saving ? <LoaderCircle size={15} className="spin" /> : <ClipboardCheck size={15} />}Record result</button>}
      </footer>
    </form>
  </Modal>
}
