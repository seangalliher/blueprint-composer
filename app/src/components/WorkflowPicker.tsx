import { useEffect, useRef, useState } from 'react'
import type { Blueprint } from '../domain/contracts'
import { compareStart, observedStart, type ObservedStart } from '../domain/observed-start'
import { starts } from '../domain/workflow-start'
import { companyLabel, type Directory } from '../domain/companies'
import { studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import { fetchStudioConnectionStatus, fetchStudioMcpInventory, type StudioInventoryReport } from '../ui/studio-mcp-client'
import { addProcessWorkflow, saveManagedProcess } from '../ui/process-links'
import { Modal } from '../ui/Controls'
import './ProcessCatalogView.css'
import { requestJson } from '../ui/workbench'

type Choice = Pick<WorkflowLink, 'name' | 'url' | 'lifecycle'>

async function scope(signal: AbortSignal) {
  const s = await fetchStudioConnectionStatus(fetch, signal)
  if (!s.signedIn || !s.ready || !s.contractVerified || !s.account || !s.signInKey || !s.environment) throw Error()
  return { id: s.environment.id, key: s.signInKey, signature: JSON.stringify([s.environment.id, s.account, s.signInKey, s.contractCapturedAt]) }
}

async function inventory(signal: AbortSignal, before: Awaited<ReturnType<typeof scope>>) {
  const report = await fetchStudioMcpInventory(fetch, signal, before.id, before.key)
  if (report.environmentId.toLowerCase() !== before.id.toLowerCase() || (await scope(signal)).signature !== before.signature) throw Error()
  return report
}

export function WorkflowPicker({ process, choose }: { process?: ManagedProcess; choose: (item: Choice, environment: string) => void }) {
  const current = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')
  const [snapshot, show] = useState<{ report: StudioInventoryReport; company: string; signature: string }>()
  useEffect(() => () => current.current?.abort(), [])

  async function read(choice?: Choice) {
    if (busy) return
    const controller = new AbortController()
    current.current = controller
    const { signal } = controller
    setBusy(true)
    setError(false)
    try {
      const before = await scope(signal)
      if (choice) {
        if (!snapshot || before.signature !== snapshot.signature) throw Error()
        if (!signal.aborted) {
          choose(choice, snapshot.report.environmentName)
          show(undefined)
          setQuery('')
        }
        return
      }
      const directory = process ? await requestJson<Directory>('/api/companies') : undefined
      const adoption = directory?.adoptions.find(a => a.processId === process?.id)
      const owner = directory?.companies.find(c => c.id === adoption?.companyId)
      if (adoption && !owner) throw Error()
      const company = owner ? companyLabel(owner) : directory?.adoptions.some(a => a.sourceId === process?.id) ? 'Shared process' : 'Unassigned process'
      const report = await inventory(signal, before)
      if (!signal.aborted) show({ report, company, signature: before.signature })
    } catch {
      if (!signal.aborted) {
        show(undefined)
        setError(true)
      }
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  const report = snapshot?.report
  const rows = report?.workflows.filter(w => (w.name + ' ' + w.workflowId).toLowerCase().includes(query.trim().toLowerCase())) ?? []
  return <section className="pc-picker" aria-label="Studio discovery">
    <button type="button" className="button button-secondary" disabled={busy} onClick={() => void read()}>
      {busy ? 'Checking Studio…' : report ? 'Refresh workflows' : 'Find workflows in Studio'}
    </button>
    {error && <p role="alert">Could not confirm the company and Studio connection. Check your account, environment and access, then try again{process && ' or paste a link'}.</p>}
    {report && <>
      {process && <p><strong>{snapshot.company}</strong> · {process.outcome.description}</p>}
      <p>Studio · {report.environmentName} <small>{report.environmentId}</small></p>
      {(report.truncated || report.skippedEntries > 0) && <p>Some workflows may be missing.{process && ' You can still paste a link.'}</p>}
      <label className="field">Search by name or ID<input type="search" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}/></label>
      <div className="pc-picker-results">
        {!rows.length && <p role="status">No workflows found in these results.</p>}
        {rows.map((w, index) => {
          const url = 'https://copilotstudio.microsoft.com/environments/' + report.environmentId + '/flows/' + w.workflowId
          const identity = studioWorkflowIdentity(url)
          const linked = process?.workflows.some(link => {
            const id = studioWorkflowIdentity(link.url)
            return id && identity && id.environmentId === identity.environmentId && id.workflowId === identity.workflowId
          })
          const valid = identity && w.name.trim() && w.name.trim().length <= 500
          return <button type="button" key={index} disabled={busy || linked || !valid}
            onClick={() => void read({ name: w.name.trim(), url, lifecycle: w.lifecycle })}>
            <strong>{w.name}</strong> · {w.lifecycle}
            <small>{linked ? 'Linked here' : !valid ? 'Check in Studio' : w.registered ? process ? 'Linked elsewhere' : 'Linked in model' : 'Unlinked'} · {w.workflowId}</small>
          </button>
        })}
      </div>
    </>}
    <p>{process ? report ? 'Select a result to fill the fields below.' : 'Or enter a Studio link below.' : 'Choose a workflow, then select a process.'} This only changes your local model.</p>
  </section>
}

const labels = {...starts,manual:'Manual',unknown:'Unrecognized or multiple triggers'}

export function InspectWorkflowLink({ link,process,blueprint }: { link: WorkflowLink; process:ManagedProcess; blueprint:Blueprint }) {
  const [evidence,display] = useState<ObservedStart>()
  const [expanded,expand] = useState(false)
  const triggers = blueprint.nodes.filter(n=>n.kind==='trigger')
  const plan = triggers[0]?.startPlan
  const kind = triggers.length===1 && link.blueprintVersion===blueprint.version ? plan?.kind ?? 'manual' : undefined
  const owner = link.context?.trigger
  const current = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  useEffect(() => () => current.current?.abort(), [])

  async function check(definition = false) {
    display(undefined)
    const identity = studioWorkflowIdentity(link.url)
    if (!identity || busy) return
    const controller = new AbortController()
    current.current = controller
    const { signal } = controller
    setBusy(true)
    setFeedback('')
    try {
      const before = await scope(signal)
      if (before.id.toLowerCase() !== identity.environmentId) {
        if (!signal.aborted) setFeedback('Select the linked Studio environment before checking this workflow.')
        return
      }
      if (definition) {
        const result = observedStart.parse(await requestJson('/api/studio/mcp/linked-start',{
          method:'POST',signal,body:JSON.stringify({processId:process.id,processVersion:process.version,
            workflowId:identity.workflowId,environmentId:before.id,signInKey:before.key}),
        },60_000))
        if ((await scope(signal)).signature!==before.signature) throw Error()
        if (!signal.aborted) display(result)
        return
      }
      const report = await inventory(signal, before)
      if (signal.aborted) return
      const matches = report.workflows.filter(w => w.workflowId.toLowerCase() === identity.workflowId)
      const prefix = report.environmentName + ' · ' + new Date(report.checkedAt).toLocaleString() + ' · '
      if (!matches.length) {
        setFeedback(prefix + (report.truncated || report.skippedEntries
          ? 'Partial inventory. This workflow was not in the returned results.'
          : 'Workflow not visible. Check access and the original Studio link.'))
      } else if (matches.length > 1) {
        setFeedback(prefix + 'Multiple entries for the same ID. Check Studio.')
      } else {
        const item = matches[0]
        const differences = [
          item.name !== link.name && 'Studio name differs · ' + item.name,
          item.lifecycle !== link.lifecycle && 'Studio status · ' + item.lifecycle,
          link.serviceRevision && item.revision && item.revision !== link.serviceRevision && 'Service revision differs',
        ].filter(Boolean)
        setFeedback(prefix + (differences.join(' · ') || 'Name and status match.') + ' Definition and results were not checked.')
      }
    } catch {
      if (!signal.aborted) setFeedback(definition ? 'Definition unavailable. Check the saved link, permissions and Studio sign-in.' :
        'Could not check this link. Confirm your Studio account and environment.')
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  return <div>
    <button className="pf-link" disabled={busy} onClick={() => void check()}>{busy ? 'Checking Studio…' : 'Check link in Studio'}</button>
    <p role="status">{feedback}</p>
    <button type="button" className="pf-link" aria-expanded={expanded} disabled={busy}
      onClick={()=>{display(undefined);expand(!expanded)}}>Compare workflow starts</button>
    {expanded && <div>
      <p>Read this saved definition once. Only the trigger and recognized operation counts appear here. Nothing is imported or run.</p>
      <button type="button" className="pf-link" disabled={busy} onClick={()=>void check(true)}>Inspect Studio definition</button>
      {evidence && <section aria-label="Studio definition comparison" aria-live="polite">
        <p><strong>Studio · {labels[evidence.kind]}</strong>{evidence.interval && ' · '+evidence.interval} · {new Date(evidence.checkedAt).toLocaleString()}</p>
        <p>Owner · {owner ? labels[owner]+' · '+compareStart(evidence,owner) : 'No start recorded.'}</p>
        <p>Process design · {kind ? labels[kind]+' · '+compareStart(evidence,kind,plan) :
          'Review the linked blueprint revision and its start.'}</p>
        {link.context?.stepId && <p>A workflow attached to one step can start differently from the whole process.</p>}
        <p>Recognized steps across branches · Inline agent {evidence.agents} · Finance GetItems {evidence.financeReads} · ERP MCP {evidence.erpMcp}</p>
        <small>Counts describe the definition. Activation, runs, event filters, task names and costs remain unverified.</small>
      </section>}
    </div>}
  </div>
}

type Target = { process: ManagedProcess; company: string; companyId: string; revision?: number }

export function MapExistingWorkflow({ targets, saved }: { targets: Target[]; saved: (p: ManagedProcess) => void }) {
  const [open, setOpen] = useState(false)
  const [choice, select] = useState<Choice>()
  const [environment, setEnvironment] = useState('')
  const [id, setId] = useState('')
  const [saving, setSaving] = useState(false)
  const [failure, fail] = useState(false)
  const target = targets.find(t => t.process.id === id)
  const identity = choice && studioWorkflowIdentity(choice.url)
  const linked = targets.filter(t => t.process.workflows.some(w => {
    const existing = studioWorkflowIdentity(w.url)
    return existing && identity && existing.workflowId === identity.workflowId && existing.environmentId === identity.environmentId
  }))
  const eligible = targets.filter(t => t.revision && !linked.includes(t) && t.process.workflows.length < 30)
  function reset() {
    select(undefined)
    setId('')
    fail(false)
  }
  function close() {
    if (saving) return
    reset()
    setOpen(false)
  }
  async function save() {
    if (!target?.revision || !choice || !eligible.includes(target) || saving || failure) return
    setSaving(true)
    try {
      const directory = await requestJson<Directory>('/api/companies')
      const adoption = directory.adoptions.find(a => a.processId === target.process.id)
      if ((adoption?.companyId ?? 'shared') !== target.companyId) throw Error()
      const draft = addProcessWorkflow(target.process, { ...choice, blueprintVersion:target.revision })
      const result = await saveManagedProcess(draft, false)
      if (!result.workflows.some(w => w.url === choice.url && w.verification === 'user-linked')) throw Error()
      reset()
      setOpen(false)
      saved(result)
    } catch {
      fail(true)
    } finally {
      setSaving(false)
    }
  }

  return <>
    <button className="pf-link" onClick={() => setOpen(true)}>Link an existing workflow</button>
    {open && <Modal title="Link an existing workflow" titleId="pf-existing-title" onClose={close} className="process-link-modal">
      <div className="modal-body">
        {!choice ? <WorkflowPicker choose={(item, name) => { select(item); setEnvironment(name) }}/> : <div className="pc-picker">
          <strong>{choice.name} · {choice.lifecycle}</strong>
          <details>
            <summary>Studio · {environment} · Show IDs</summary>
            <small>Environment · {identity?.environmentId}</small>
            <small>Workflow · {identity?.workflowId}</small>
          </details>
          {linked.map(t => <p key={t.process.id}>Already linked · {t.company} / {t.process.name}</p>)}
          {eligible.length ? <label className="field">Company and process
            <select value={id} onChange={e => setId(e.target.value)} disabled={saving || failure}>
              <option value="">Select a process</option>
              {eligible.map(t => <option key={t.process.id} value={t.process.id}>{t.company} / {t.process.businessArea} / {t.process.name}</option>)}
            </select>
          </label> : <p>No eligible processes in this view. Check your company filter or create a process first.</p>}
          {target && <>
            <strong>{target.company} · {target.process.name}</strong>
            <p>{target.process.ownerRole} · Blueprint v{target.revision}</p>
            <div>{target.process.outcome.description}</div>
            <div>Measure · {target.process.outcome.metric}</div>
          </>}
          <p>Save a local reference. This leaves Studio unchanged and does not verify the workflow or its results.</p>
          {failure && <p role="alert">Could not confirm the saved link. Reload the portfolio and check the process before trying again.</p>}
        </div>}
      </div>
      <footer className="modal-footer">
        {choice && !failure && <button className="button button-secondary" disabled={saving} onClick={reset}>Back</button>}
        <button className="button button-secondary" disabled={saving} onClick={close}>Cancel</button>
        {choice && <button className="button button-primary" disabled={!target || saving || failure} onClick={() => void save()}>Save local link</button>}
      </footer>
    </Modal>}
  </>
}
