import { DiscoveryDraft } from './DiscoveryDraft'
import type { discoveryDraft } from '../domain/discovery-draft'
import { CurrentStateMap } from './CurrentStateMap'
import { currentState, type CurrentState } from '../domain/current-state'
import { useEffect, useMemo, useRef, useState } from 'react'
import { inventoryChanges, type InventoryRead, revisionIssue, workflowCoverage, type WorkflowTarget as Target, type Category } from '../domain/workflow-coverage'
import type { Blueprint } from '../domain/contracts'
import { compareStart, financeVerdict, linkedStart, type LinkedStart } from '../domain/observed-start'
import { starts } from '../domain/workflow-start'
import { companyLabel, type Directory } from '../domain/companies'
import { studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import { fetchStudioConnectionStatus, fetchStudioMcpInventory } from '../ui/studio-mcp-client'
import { addProcessWorkflow, saveManagedProcess } from '../ui/process-links'
import { Modal } from '../ui/Controls'
import './ProcessCatalogView.css'
import { ApiResponseError, requestJson } from '../ui/workbench'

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

export type VerifyWorkflow = (signal:AbortSignal)=>Promise<boolean>

async function processOwner(id:string,signal:AbortSignal) {
  const directory = await requestJson<Directory>('/api/companies',{signal})
  const adoptions = directory.adoptions.filter(a=>a.processId===id)
  const owner = directory.companies.find(c=>c.id===adoptions[0]?.companyId)
  if (adoptions.length>1 || (adoptions.length && !owner)) throw Error()
  const company = owner ? companyLabel(owner) : directory.adoptions.some(a=>a.sourceId===id) ? 'Shared process' : 'Unassigned process'
  return {company,ownerId:owner?.id}
}

type Inspect = (process:ManagedProcess,link:WorkflowLink)=>void

function ProcessLinks({links,inspect}:{links:ReturnType<typeof workflowCoverage>['absent'];inspect?:Inspect}) {
  if (!links.length) return <small>No local links in this view</small>
  return <details className="pc-change-links">
    <summary>Linked processes in this view · {links.length}</summary>
    <ul>{links.map(({target,link})=>{
      const {company,process,revision}=target
      const current=revision===link.blueprintVersion
      const label=company+' / '+process.name
      return <li key={JSON.stringify([process.id,link.url])}>
        {inspect ? <button type="button" className="pf-link" onClick={()=>inspect(process,link)}>
          Open contribution for {label}
        </button> : <strong>{label}</strong>}
        <small>Saved link · {link.name} · {link.lifecycle} · Blueprint v{link.blueprintVersion}</small>
        <small>{current ? process.ownerRole+' · '+process.outcome.metric :
          'Review blueprint revision before using current goals'}</small>
      </li>
    })}</ul>
  </details>
}

export function WorkflowPicker({ process, blueprintVersion, choose, targets, inspect }: { process?: ManagedProcess; blueprintVersion?:number; targets?:Target[]; inspect?:Inspect; choose: (item: Choice, environment: string, signature:string, verify:VerifyWorkflow) => void }) {
  const current = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [category, filter] = useState<Category>('All')
  const [query, setQuery] = useState('')
  const [snapshot, show] = useState<InventoryRead & {comparison?:ReturnType<typeof inventoryChanges>}>()
  const searchField=useRef<HTMLInputElement>(null)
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
          const id=studioWorkflowIdentity(choice.url)?.workflowId
          const original=snapshot.report.workflows.find(w=>w.workflowId.toLowerCase()===id)
          if(!original) throw Error()
          const verify:VerifyWorkflow=async signal=>{
            const active=await scope(signal)
            if(active.signature!==snapshot.signature) return false
            const fresh=await inventory(signal,active)
            const matches=fresh.workflows.filter(w=>w.workflowId.toLowerCase()===id)
            const item=matches[0]
            if(matches.length!==1 || item.name!==original.name || item.lifecycle!==original.lifecycle ||
              item.revision!==original.revision || item.registered!==original.registered) return false
            if(process){
              const owner=await processOwner(process.id,signal)
              if(owner.company!==snapshot.company || owner.ownerId!==snapshot.ownerId) return false
            }
            return !signal.aborted
          }
          choose(choice, snapshot.report.environmentName,snapshot.signature,verify)
          if (process) {
            show(undefined)
            setQuery('')
          }
        }
        return
      }
      const owner = process ? await processOwner(process.id, signal) : {company:''}
      const report = await inventory(signal, before)
      if (!signal.aborted) {
        const next={report,...owner,signature:before.signature}
        const comparison=inventoryChanges(snapshot,next)
        if(!comparison && snapshot){setQuery('');filter('All')}
        show({...next,comparison})
      }
    } catch {
      if (!signal.aborted) {
        show(undefined)
        setQuery('')
        filter('All')
        setError(true)
      }
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  const report = busy ? undefined : snapshot?.report
  const comparison=snapshot?.comparison
  const coverage = useMemo(()=>snapshot && workflowCoverage(snapshot.report,targets ?? (process ? [{
    company:snapshot.company,companyId:snapshot.ownerId ?? 'shared',process,revision:blueprintVersion,
  }] : [])),[snapshot,targets,process,blueprintVersion])
  const rows = coverage?.rows.filter(row=>row.groups.includes(category) && row.search.includes(query.trim().toLowerCase())) ?? []
  return <section className="pc-picker" aria-label="Studio discovery">
    <button type="button" className="button button-secondary" disabled={busy} onClick={() => void read()}>
      {busy ? 'Checking Studio…' : report ? 'Refresh workflows' : 'Find workflows in Studio'}
    </button>
    {error && <p role="alert">Could not confirm the company and Studio connection. Check your account, environment and access, then try again{process && ' or paste a link'}.</p>}
    {report && snapshot && <>
      {process && <p><strong>{snapshot.company}</strong> · {process.outcome.description}</p>}
      <p>Studio · {report.environmentName} <small>{report.environmentId} · Checked {new Date(report.checkedAt).toLocaleString()}</small></p>
      {(report.truncated || report.skippedEntries > 0) && <p>Some workflows may be missing.{process && ' You can still paste a link.'}</p>}
      {comparison && (comparison.changes.length ? <details key={report.checkedAt}>
        <summary>Changes since last check · {comparison.changes.length}</summary>
        <p>Compared with {new Date(comparison.checkedAt).toLocaleString()} across all results.
          {comparison.incomplete && ' At least one list was incomplete or had ambiguous entries.'}
          {' '}Visibility can change with access. These results cannot confirm creation or deletion.</p>
        <ul>{comparison.changes.map(row=><li key={row.id}>
          <strong>{row.name}</strong> · {row.notes.join(' · ')}
          <small>{row.id}</small>
          <ProcessLinks links={coverage?.uses.get(row.id) ?? []} inspect={inspect}/>
          {row.visible && <button type="button" className="pf-link" aria-label={'Find in results · '+row.name+' '+row.id}
            onClick={()=>{filter('All');setQuery(row.id);searchField.current?.focus()}}>Find in results</button>}
        </li>)}</ul>
      </details> : <p role="status">No visible changes in comparable workflow names, statuses or revisions.
        {comparison.incomplete && ' Some results were incomplete or ambiguous.'}</p>)}
      {targets && coverage && <>
        <div className="pc-coverage" role="group" aria-label="Workflow mapping">
          {coverage.counts.map(({category:item,count})=><button type="button" key={item}
            aria-pressed={category===item} onClick={()=>filter(item)}>{item} · {count}</button>)}
        </div>
        <small>Counts cover returned Studio entries. Shared means linked to multiple processes in this view.</small>
      </>}
      {coverage && coverage.absent.length>0 && <details>
          <summary>Local links outside these results · {coverage.absent.length}</summary>
          <p>Check Studio access and inventory coverage. A missing result does not establish deletion.</p>
          {coverage.absent.map(({target:t,link})=>process ? <p key={link.url}>{link.name} · {studioWorkflowIdentity(link.url)?.workflowId}</p> : <button type="button" key={t.process.id+link.url}
            className="button button-secondary" onClick={()=>inspect?.(t.process,link)}>{t.company} / {t.process.name} · {link.name}</button>)}
        </details>}
      <label className="field">{targets?'Search by workflow, ID, company, process or task':'Search by name or ID'}<input ref={searchField} type="search" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}/></label>
      <div className="pc-picker-results">
        {!rows.length && <p role="status">No workflows found in these results.</p>}
        {rows.map(({w,url,links,linked:mapped,selectable,issues}, index) => {
          const identity = studioWorkflowIdentity(url)
          const linked = process?.workflows.some(link => {
            const id = studioWorkflowIdentity(link.url)
            return id && identity && id.environmentId === identity.environmentId && id.workflowId === identity.workflowId
          })
          return <button type="button" key={index} disabled={busy || linked || !selectable}
            onClick={() => void read({ name: w.name.trim(), url, lifecycle: w.lifecycle })}>
            <strong>{w.name}</strong> · {w.lifecycle}
            <small>{linked ? 'Linked here' : !selectable ? 'Check in Studio' : mapped ? process ? 'Linked elsewhere' : links.length ? 'Linked in model' : 'Linked outside this view' : 'Unlinked'} · {w.workflowId}</small>
            {!process && links.slice(0,2).map(({target:t,link})=><small key={t.process.id+link.url}>{t.company} / {t.process.name}</small>)}
            {links.length>2 && <small>+ {links.length-2} more links</small>}
            {!!issues.length && <small>{issues.join(' · ')}</small>}
          </button>
        })}
      </div>
    </>}
    <p>{process ? report ? 'Select a result to fill the fields below.' : 'Or enter a Studio link below.' : 'Select a workflow to review its contribution or link another process.'} Studio stays unchanged.</p>
  </section>
}

const labels = {...starts,manual:'Manual',unknown:'Unrecognized or multiple triggers'}

export function InspectWorkflowLink({ link,process,blueprint }: { link: WorkflowLink; process:ManagedProcess; blueprint:Blueprint }) {
  const [evidence,display] = useState<LinkedStart>()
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
        const result = linkedStart.parse(await requestJson('/api/studio/mcp/linked-start',{
          method:'POST',signal,body:JSON.stringify({processId:process.id,processVersion:process.version,
            blueprintVersion:blueprint.version,workflowId:identity.workflowId,environmentId:before.id,signInKey:before.key}),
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
          revisionIssue(link,item.revision),
        ].filter(Boolean)
        setFeedback(prefix + (differences.join(' · ') || 'Name and status match.') + ' Definition and results were not checked.')
      }
    } catch (error) {
      if (definition && error instanceof ApiResponseError && error.code==='VERSION_CONFLICT') {
        if (!signal.aborted) setFeedback('The blueprint changed. Refresh the process before comparing starts again.')
        return
      }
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
      <p>Read this saved definition once. Compare trigger settings and recognized step counts. Nothing is imported or run.</p>
      <button type="button" className="pf-link" disabled={busy} onClick={()=>void check(true)}>Inspect Studio definition</button>
      {evidence && <section aria-label="Studio definition comparison" aria-live="polite">
        <p><strong>Studio · {labels[evidence.kind]}</strong>{evidence.interval && ' · '+evidence.interval} · {new Date(evidence.checkedAt).toLocaleString()}</p>
        {evidence.scheduleLimits?.length ? <p>Review in Studio · {evidence.scheduleLimits.join(' · ')}</p> : null}
        <p>Owner · {owner ? labels[owner]+' · '+compareStart(evidence,owner) : 'No start recorded.'}</p>
        <p>Process design · {kind ? labels[kind]+' · '+(kind==='finance' && evidence.kind==='finance'
          ? financeVerdict(evidence.financeComparison,blueprint.version) : compareStart(evidence,kind,plan)) :
          'Review the linked blueprint revision and its start.'}</p>
        {evidence.kind==='finance' && kind==='finance' && evidence.financeComparison?.version===blueprint.version &&
          <div>
            <strong>Finance event compared with revision {blueprint.version}</strong>
            <ul>
              <li>Instance · {evidence.financeComparison.instance}</li>
              <li>Category · {evidence.financeComparison.category}</li>
              <li>Event · {evidence.financeComparison.event}</li>
              <li>Legal entity · {evidence.financeComparison.company}</li>
            </ul>
            {!!evidence.financeComparison.limits?.length && <p>Review in Studio · {evidence.financeComparison.limits.join(' · ')}</p>}
            <p>Confirm the event filters, company scope, payload version and permissions before use.</p>
          </div>}
        {link.context?.stepId && <p>A workflow attached to one step can start differently from the whole process.</p>}
        <p>Recognized steps across branches · Inline agent {evidence.agents} · Finance GetItems {evidence.financeReads} · ERP MCP {evidence.erpMcp}</p>
        <small>Counts describe the definition. Activation, runs, event filters, task names and costs remain unverified.</small>
      </section>}
    </div>}
  </div>
}

export function MapExistingWorkflow({ targets, saved, inspect, fromProcess,created }: { created?:(p:ManagedProcess)=>void; fromProcess?: boolean; targets: Target[]; inspect:Inspect; saved: (p: ManagedProcess) => void }) {
  const [open, setOpen] = useState(false)
  const [discovery,discover]=useState(false)
  const [map,displayMap]=useState<CurrentState>()
  const [draft,propose]=useState(false)
  const [draftError,warn]=useState(false)
  const [mapError,refused]=useState(false)
  const [choice, select] = useState<Choice>()
  const verifyLink=useRef<VerifyWorkflow | undefined>(undefined)
  const [environment, setEnvironment] = useState('')
  const [signature, remember] = useState('')
  const [generation, refresh] = useState(0)
  const [expired, expire] = useState(false)
  const current=useRef<AbortController|null>(null)
  useEffect(()=>()=>current.current?.abort(),[])
  const [id, setId] = useState('')
  const [saving, setSaving] = useState(false)
  const [failure, fail] = useState(false)
  const identity = choice && studioWorkflowIdentity(choice.url)
  const linked = targets.filter(t => t.process.workflows.some(w => {
    const existing = studioWorkflowIdentity(w.url)
    return existing && identity && existing.workflowId === identity.workflowId && existing.environmentId === identity.environmentId
  }))
  const eligible = targets.filter(t => t.revision && !linked.includes(t) && t.process.workflows.length < 30)
  const fixed = fromProcess && targets.length === 1 ? targets[0] : undefined
  const target = fixed ? eligible.find(t => t === fixed) : eligible.find(t => t.process.id === id)
  async function createLocal(value:ReturnType<typeof discoveryDraft>) {
    if(saving || !draft || !map || !created || draftError)return
    setSaving(true)
    try {
      if(!await sameSession()){reset();return}
      const result=await requestJson<ManagedProcess>('/api/design/local',{method:'POST',body:JSON.stringify(value)})
      reset()
      setOpen(false)
      created(result)
    } catch {warn(true)}
    finally {setSaving(false)}
  }
  async function preview() {
    if (!identity || saving) return
    setSaving(true)
    refused(false)
    displayMap(undefined)
    const controller=new AbortController()
    current.current=controller
    const {signal}=controller
    try {
      const before=await scope(signal)
      if (before.signature!==signature || before.id.toLowerCase()!==identity.environmentId) throw Error()
      const result=currentState.parse(await requestJson('/api/studio/mcp/current-state',{
        method:'POST',signal,body:JSON.stringify({...identity,signInKey:before.key}),
      },60_000))
      if (result.environmentId.toLowerCase()!==identity.environmentId || result.workflowId.toLowerCase()!==identity.workflowId ||
        (await scope(signal)).signature!==signature) throw Error()
      if (!signal.aborted) displayMap(result)
    } catch {
      if (!signal.aborted) refused(true)
    } finally {
      if (!signal.aborted) setSaving(false)
    }
  }
  function reset() {
    propose(false)
    warn(false)
    displayMap(undefined)
    refused(false)
    select(undefined)
    verifyLink.current=undefined
    remember('')
    setId('')
    fail(false)
  }
  function close() {
    if (saving) return
    reset()
    expire(false)
    setOpen(false)
  }
  async function sameSession() {
    const controller=new AbortController()
    current.current=controller
    try {
      if ((await scope(controller.signal)).signature===signature && !controller.signal.aborted) return true
    } catch {
      // Never restore the previous inventory for an unknown account.
    }
    if (!controller.signal.aborted) {
      refresh(n=>n+1)
      expire(true)
    }
    return false
  }
  async function back() {
    setSaving(true)
    await sameSession()
    reset()
    setSaving(false)
  }
  async function save() {
    if (!target?.revision || !choice || !eligible.includes(target) || saving || failure) return
    setSaving(true)
    try {
      const controller=new AbortController()
      current.current=controller
      const valid=await verifyLink.current?.(controller.signal).catch(()=>false)
      if(controller.signal.aborted) return
      if (!valid) {
        refresh(n=>n+1)
        expire(true)
        reset()
        return
      }
      const owner = await processOwner(target.process.id,controller.signal)
      if(controller.signal.aborted) return
      if ((owner.ownerId ?? 'shared') !== target.companyId) throw Error()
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
    <button className="pf-link" onClick={() => {discover(false);setOpen(true)}}>Link an existing workflow</button>
    {!fromProcess && <button className="pf-link" onClick={()=>{discover(true);setOpen(true)}}>Map existing work</button>}
    {open && <Modal title={discovery?'Map existing work':'Link an existing workflow'} titleId="pf-existing-title" onClose={close} className="process-link-modal">
      <div className="modal-body">
        {fixed && !choice && <p><strong>{fixed.company} · {fixed.process.name}</strong><br/>{fixed.process.outcome.description}</p>}
        {expired && <p role="alert">Studio access changed or the workflow could not be confirmed. Find workflows again to check the account and current entry.</p>}
        {discovery && !choice && <p>Choose one Studio workflow to see how it is configured. No SOP or event log required.</p>}
        <div hidden={!!choice}>
          <WorkflowPicker key={generation} targets={targets} inspect={(p,w)=>{close();inspect(p,w)}}
            choose={(item,name,session,verify)=>{verifyLink.current=verify;expire(false);select(item);setEnvironment(name);remember(session)}}/>
        </div>
        {choice && <div className="pc-picker">
          <strong>{choice.name} · {choice.lifecycle}</strong>
          <details>
            <summary>Studio · {environment} · Show IDs</summary>
            <small>Environment · {identity?.environmentId}</small>
            <small>Workflow · {identity?.workflowId}</small>
          </details>
          {draft && map && <DiscoveryDraft map={map} busy={saving || draftError}
            save={value=>void createLocal(value)} discard={()=>propose(false)}/>}
          {draftError && <p role="alert">Could not confirm the draft. Close this window and check the portfolio before trying again.</p>}
          {!draft && <>
          {discovery && <>
            <p>Read this workflow once. Only step names, operation types and paths appear here. Nothing runs or changes in Studio.</p>
            <button type="button" className="button button-secondary" disabled={saving || failure} onClick={()=>void preview()}>
              {map?'Refresh blueprint':'Generate current-state blueprint'}
            </button>
            {mapError && <p role="alert">Could not verify the definition. Check Studio access and the selected workflow. Some structures are unsupported.</p>}
            {map && <CurrentStateMap map={map}/>}
            {map && created && <button className="button button-primary" disabled={saving || failure} onClick={()=>propose(true)}>Propose a new process</button>}
          </>}
          {linked.map(t => {
            const link=t.process.workflows.find(w=>studioWorkflowIdentity(w.url)?.workflowId===identity?.workflowId &&
              studioWorkflowIdentity(w.url)?.environmentId===identity?.environmentId)!
            return <div key={t.process.id}>
              <strong>Already linked · {t.company} / {t.process.name}</strong>
              {link.blueprintVersion===t.revision ? <>
                <small>{t.process.ownerRole} · {t.process.outcome.description}</small>
                {link.context?.cowork && <small>Cowork · {link.context.cowork}</small>}
              </> : <small>Linked to blueprint v{link.blueprintVersion}. Review before using current outcomes.</small>}
              <button className="button button-secondary" disabled={saving} onClick={()=>{close();inspect(t.process,link)}}>Open contribution for {t.company} / {t.process.name}</button>
            </div>
          })}
          {discovery && !targets.length ? <p>You can inspect this workflow before creating a process. Propose a new process after reviewing the map.</p> : fixed ? (!target && !linked.length && <p>Check the current blueprint and the limit of 30 workflows per process.</p>) : eligible.length ? <label className="field">Company and process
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
          {eligible.length>0 && <p>Save a local reference. The preview is temporary. This leaves Studio unchanged and does not verify the workflow or its results.</p>}
          {failure && <p role="alert">Could not confirm the saved link. Reload the portfolio and check the process before trying again.</p>}
          </>}
        </div>}
      </div>
      <footer className="modal-footer">
        {choice && !draft && !failure && <button className="button button-secondary" disabled={saving} onClick={back}>Back</button>}
        <button className="button button-secondary" disabled={saving} onClick={close}>Cancel</button>
        {choice && !draft && eligible.length>0 && <button className="button button-primary" disabled={!target || saving || failure} onClick={() => void save()}>Save local link</button>}
      </footer>
    </Modal>}
  </>
}
