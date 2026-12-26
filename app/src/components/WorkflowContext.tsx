import { useState } from 'react'
import type { Blueprint } from '../domain/contracts'
import { managedProcessSchema, studioWorkflowIdentity, type ManagedProcess, type WorkflowContext, type WorkflowLink } from '../domain/process-catalog'
import { starts } from '../domain/workflow-start'
import { saveManagedProcess } from '../ui/process-links'
import type { Directory } from '../domain/companies'
import { requestJson } from '../ui/workbench'
import { Modal } from '../ui/Controls'

const triggers = { ...starts, manual:'Manual' }
const components = { cowork:'Cowork task', agent:'Agent', skill:'Skill', app:'App' }

export function WorkflowPurpose({ process, link, blueprint, saved, company, companyId }: {
  company: string
  companyId: string
  process: ManagedProcess
  link: WorkflowLink
  blueprint: Blueprint
  saved: (p: ManagedProcess) => void
}) {
  const [removing, confirm] = useState(false)
  const [draft, edit] = useState<WorkflowContext>()
  const [placement, place] = useState<string | null>()
  const [saving, busy] = useState(false)
  const [error, fail] = useState(false)
  if (link.verification !== 'user-linked') return null
  const notes = link.context
  const current = link.blueprintVersion === blueprint.version
  const step = current && notes?.stepId ? blueprint.nodes.find(n=>n.id===notes.stepId) : undefined
  const fields = Object.entries(components) as [keyof typeof components, string][]
  const reviewing = link.blueprintVersion < blueprint.version
  async function save() {
    if (!draft || (!current && (!reviewing || placement===undefined)) || saving || error) return
    const entries = Object.entries(draft).filter(([,v])=>v?.trim()).map(([k,v])=>[k,v.trim()])
    const context = entries.length ? Object.fromEntries(entries) : undefined
    busy(true)
    try {
      const result = reviewing ? managedProcessSchema.parse(await requestJson('/api/process-catalog/review-link',{
        method:'POST',body:JSON.stringify({
          company:companyId,process:process.id,processVersion:process.version,blueprint:blueprint.id,
          previous:link.blueprintVersion,current:blueprint.version,url:link.url,step:placement,description:context ?? {},
        }),
      })) : await saveManagedProcess({...process, workflows:process.workflows.map(w => w.url===link.url ? {...w,context} : w)}, false)
      const recorded = result.workflows.find(w => w.url===link.url)
      if (reviewing && placement) entries.push(['stepId',placement])
      if (result.id!==process.id || result.version!==process.version+1 || result.blueprintId!==blueprint.id ||
          recorded?.blueprintVersion!==blueprint.version || recorded.verification!=='user-linked' ||
          (reviewing && recorded.lifecycle!=='unknown') || Object.keys(recorded.context ?? {}).length !== entries.length ||
        entries.some(([k,v]) => recorded.context?.[k as keyof WorkflowContext] !== v)) throw Error()
      edit(undefined)
      saved(result)
    } catch {
      fail(true)
    } finally {
      busy(false)
    }
  }
  async function unlink() {
    if (!removing || saving || error || link.verification !== 'user-linked') return
    busy(true)
    try {
      const directory = await requestJson<Directory>('/api/companies')
      const adoption = directory.adoptions.find(a => a.processId === process.id)
      if ((adoption?.companyId ?? 'shared') !== companyId) throw Error()
      const remaining = process.workflows.filter(w => w.url !== link.url)
      if (remaining.length !== process.workflows.length - 1) throw Error()
      const result = await saveManagedProcess({...process, workflows:remaining}, false)
      if (result.workflows.length !== remaining.length ||
          remaining.some(w => !result.workflows.some(other => other.url === w.url))) throw Error()
      confirm(false)
      saved(result)
    } catch {
      fail(true)
    } finally {
      busy(false)
    }
  }
  const identity = studioWorkflowIdentity(link.url)
  function close() {
    if (saving) return
    edit(undefined)
    confirm(false)
  }
  return <section aria-label="Workflow role">
    <h3>How this workflow fits</h3>
    <p>{process.ownerRole} · {process.name}</p>
    {notes ? <>
      <small>Owner description · Not verified by Studio</small>
      <p>Step · {notes.stepId ? step?.label ?? 'Earlier or unavailable step' : 'Whole process'}</p>
      <p>Starts with · {notes.trigger ? triggers[notes.trigger] : 'Unspecified'}{notes.startDetail && ' · '+notes.startDetail}</p>
      {notes.trigger==='agent' && notes.caller && <p>Started by agent · {notes.caller}</p>}
      {fields.map(([key,label])=>notes[key] && <p key={key}>{label} · {notes[key]}</p>)}
    </> : <p>No trigger or task details recorded.</p>}
    <div className="pf-tools">
      {reviewing && <button className="pf-link" disabled={error} onClick={()=>{
        place(undefined)
        edit({...notes,stepId:undefined})
      }}>Review link for v{blueprint.version}</button>}
      {current && <button className="pf-link" disabled={error} onClick={()=>edit(notes ?? {})}>Describe workflow</button>}
      <button className="pf-link" disabled={error} onClick={()=>confirm(true)}>Unlink from process</button>
    </div>
    {error && !removing && !draft && <p role="alert">Reload the portfolio to check this process before editing again.</p>}
    {removing && <Modal title="Unlink from process?" titleId="unlink-workflow" onClose={close}>
      <div className="modal-body pc-picker">
        <strong>{company} · {process.name}</strong>
        <div>{link.name} · Blueprint v{link.blueprintVersion}</div>
        <details>
          <summary>Check Studio IDs</summary>
          <small>Environment · {identity?.environmentId}</small>
          <small>Workflow · {identity?.workflowId}</small>
        </details>
        <p>This saves a new process revision without this link and its local description. This also removes its saved current-state maps from the workspace. Review the goals after saving.</p>
        <p>The workflow stays in Studio. Other processes keep their links.</p>
        {error && <p role="alert">Could not confirm removal. Reload and check the process before trying again.</p>}
      </div>
      <footer className="modal-footer">
        <button className="button button-secondary" onClick={close} disabled={saving}>Cancel</button>
        <button className="button button-primary" disabled={saving || error} onClick={()=>void unlink()}>Remove local link</button>
      </footer>
    </Modal>}
    {draft && <Modal title={reviewing ? "Review workflow link" : "Describe workflow"} titleId="workflow-purpose" onClose={close}>
      <div className="modal-body pc-picker">
        <strong>{link.name}</strong>
        {reviewing ? <>
          <p>{company} · {process.name} · Blueprint v{link.blueprintVersion} → v{blueprint.version}</p>
          <p>{process.outcome.description}</p>
          <small>Environment · {identity?.environmentId} · Workflow · {identity?.workflowId}</small>
          <p>Choose where this workflow belongs now. Review the earlier description below. The saved Studio status will reset to unknown.</p>
          <label className="field">Current process step<select value={placement===undefined ? '' : placement===null ? 'whole' : 'step:'+placement}
            onChange={e=>place(!e.target.value ? undefined : e.target.value==='whole' ? null : e.target.value.slice(5))}>
            <option value="">Choose a step or the whole process</option>
            <option value="whole">Whole process</option>
            {blueprint.nodes.map((node,i)=><option key={node.id} value={'step:'+node.id}>{i+1} · {node.label}</option>)}
          </select></label>
        </> : <label className="field">Process step<select value={draft.stepId ?? ''} onChange={e=>edit({...draft,stepId:e.target.value})}>
          <option value="">Whole process</option>
          {blueprint.nodes.map((node,i)=><option key={node.id} value={node.id}>{i+1} · {node.label}</option>)}
        </select></label>}
        <label className="field">What starts it?<select value={draft.trigger ?? ''} onChange={e=>edit({...draft,trigger:e.target.value as WorkflowContext['trigger'] || undefined,caller:e.target.value==='agent'?draft.caller:undefined})}>
          <option value="">Unspecified</option>
          {Object.entries(triggers).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label className="field">Start details<input maxLength={500} value={draft.startDetail ?? ''} onChange={e=>edit({...draft,startDetail:e.target.value})}/></label>
        {draft.trigger==='agent' && <label className="field">Agent that starts the workflow<input maxLength={500} value={draft.caller ?? ''} onChange={e=>edit({...draft,caller:e.target.value})}/></label>}
        <strong>What does the workflow use?</strong>
        {fields.map(([key,label])=><label className="field" key={key}>{label}<input maxLength={500} value={draft[key] ?? ''} onChange={e=>edit({...draft,[key]:e.target.value})}/></label>)}
        <p>Use names only. Saving creates a local process revision. Review its goals afterward. Studio stays unchanged.</p>
        {error && <p role="alert">Could not confirm the change. Reload and check this process.</p>}
      </div>
      <footer className="modal-footer">
        <button className="button button-secondary" onClick={close} disabled={saving}>Cancel</button>
        <button className="button button-primary" onClick={()=>void save()} disabled={saving || error || (reviewing && placement===undefined)}>{reviewing ? 'Confirm local mapping' : 'Save description'}</button>
      </footer>
    </Modal>}
  </section>
}
