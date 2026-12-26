import { useState } from 'react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess, WorkflowContext, WorkflowLink } from '../domain/process-catalog'
import { starts } from '../domain/workflow-start'
import { saveManagedProcess } from '../ui/process-links'
import { Modal } from '../ui/Controls'

const triggers = { ...starts, manual:'Manual' }
const components = { cowork:'Cowork task', agent:'Agent', skill:'Skill' }

export function WorkflowPurpose({ process, link, blueprint, saved }: {
  process: ManagedProcess
  link: WorkflowLink
  blueprint: Blueprint
  saved: (p: ManagedProcess) => void
}) {
  const [draft, edit] = useState<WorkflowContext>()
  const [saving, busy] = useState(false)
  const [error, fail] = useState(false)
  if (link.verification !== 'user-linked') return null
  const notes = link.context
  const current = link.blueprintVersion === blueprint.version
  const step = current && notes?.stepId ? blueprint.nodes.find(n=>n.id===notes.stepId) : undefined
  const fields = Object.entries(components) as [keyof typeof components, string][]
  async function save() {
    if (!draft || !current || saving || error) return
    const entries = Object.entries(draft).filter(([,v])=>v?.trim()).map(([k,v])=>[k,v.trim()])
    const context = entries.length ? Object.fromEntries(entries) : undefined
    busy(true)
    try {
      const result = await saveManagedProcess({...process, workflows:process.workflows.map(w => w.url===link.url ? {...w,context} : w)}, false)
      const recorded = result.workflows.find(w => w.url===link.url)
      if (!recorded || Object.keys(recorded.context ?? {}).length !== entries.length ||
        entries.some(([k,v]) => recorded.context?.[k as keyof WorkflowContext] !== v)) throw Error()
      edit(undefined)
      saved(result)
    } catch {
      fail(true)
    } finally {
      busy(false)
    }
  }
  const close = () => { if (!saving) edit(undefined) }
  return <section aria-label="Workflow role">
    <h3>How this workflow fits</h3>
    <p>{process.ownerRole} · {process.name}</p>
    {notes ? <>
      <small>Owner description · Not verified by Studio</small>
      <p>Step · {notes.stepId ? step?.label ?? 'Earlier or unavailable step' : 'Whole process'}</p>
      <p>Starts with · {notes.trigger ? triggers[notes.trigger] : 'Unspecified'}{notes.startDetail && ' · '+notes.startDetail}</p>
      {fields.map(([key,label])=>notes[key] && <p key={key}>{label} · {notes[key]}</p>)}
    </> : <p>No trigger or task details recorded.</p>}
    {current && <button className="pf-link" disabled={error} onClick={()=>edit(notes ?? {})}>Describe workflow</button>}
    {draft && <Modal title="Describe workflow" titleId="workflow-purpose" onClose={close}>
      <div className="modal-body pc-picker">
        <strong>{link.name}</strong>
        <label className="field">Process step<select value={draft.stepId ?? ''} onChange={e=>edit({...draft,stepId:e.target.value})}>
          <option value="">Whole process</option>
          {blueprint.nodes.map((node,i)=><option key={node.id} value={node.id}>{i+1} · {node.label}</option>)}
        </select></label>
        <label className="field">What starts it?<select value={draft.trigger ?? ''} onChange={e=>edit({...draft,trigger:e.target.value as WorkflowContext['trigger'] || undefined})}>
          <option value="">Unspecified</option>
          {Object.entries(triggers).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label className="field">Start details<input maxLength={500} value={draft.startDetail ?? ''} onChange={e=>edit({...draft,startDetail:e.target.value})}/></label>
        <strong>What does it call?</strong>
        {fields.map(([key,label])=><label className="field" key={key}>{label}<input maxLength={500} value={draft[key] ?? ''} onChange={e=>edit({...draft,[key]:e.target.value})}/></label>)}
        <p>Use names only. Saving creates a local process revision. Review its goals afterward. Studio stays unchanged.</p>
        {error && <p role="alert">Could not confirm the change. Reload and check this process.</p>}
      </div>
      <footer className="modal-footer">
        <button className="button button-secondary" onClick={close} disabled={saving}>Cancel</button>
        <button className="button button-primary" onClick={()=>void save()} disabled={saving || error}>Save description</button>
      </footer>
    </Modal>}
  </section>
}
