import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, FileText, Upload, ShieldCheck, Workflow, UserRound, Sparkles, LoaderCircle } from 'lucide-react'
import returnsText from '../../../samples/walkthroughs/Returns.txt?raw'
import { suggestStart, type StartAdvice } from '../domain/start-advice'
import { starts } from '../domain/workflow-start'
import { InvoiceRehearsal } from './InvoiceRehearsal'
import { commentNotice, parseRequirementDocument, wrappedActions } from '../domain/blueprint'
import { procedureDefaults, type ProcedureContext } from '../domain/process-catalog'
import {ProcedureReview} from './ProcedureReview'
import { ProcedurePreview } from './ProcedurePreview'
import type { Blueprint } from '../domain/contracts'
import type { StudioEnvironment } from '../ui/studio-mcp-client'
import { environmentDirectory } from '../ui/studio-readiness'
import { approvalCondition, approvalRoutes, modelApprovals } from '../domain/procedure-approvals'
import {incompleteStep,procedureCues,initialPassages,reconcileProcedure,suggestedRoles,type Passage} from '../domain/procedure-review'
import { Modal } from '../ui/Controls'
import './ProcessGuide.css'

const connection = '/api/studio/connection'
const guide = '/api/guide'
const sample = 'Vendor invoice exception resolution'
const stages = ['Procedure', 'Process', 'Sandbox', 'Draft', 'Test', 'Results']
type Sandbox = StudioEnvironment
type Status = { environment?: Sandbox; environmentAllowed?: boolean; signedIn: boolean; signingIn: boolean; account: string; signInKey: string; contractVerified: boolean }
type Preview = { id: string; name: string; dataset: string; marker: string }
type Result = { duplicate: boolean; disabled: boolean; outcome: string }
class SignInChanged extends Error {}
async function request<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
  const json = await res.json().catch(() => { throw new Error('Composer lost its connection. Reopen the guide and check Studio before repeating a cloud action.') })
  if (!res.ok && json.code === 'STUDIO_SIGNIN_REQUIRED') throw new SignInChanged('Reconnect to Studio and choose the sandbox again.')
  if (!res.ok) throw new Error(json.message || 'Check the local Composer connection and your Studio settings.')
  return json
}

const welcome = 'composer.welcome.v1'
const recovery = 'composer.activeCheck'
function firstVisit() {
  try {
    return Boolean(localStorage.getItem(recovery))
  } catch { return false }
}
type Navigation = { destination?:string; areas?:string[]; blueprint?: (processId: string) => (() => void) | undefined }

export function ProcessGuide({ destination, onRefresh, demo, blueprint, areas, onOpenChange }: Navigation & {
  onRefresh: () => void
  demo?: () => void
  onOpenChange?: (open: boolean) => void
}) {
  const [open, show] = useState(firstVisit)
  function close() {
    try { localStorage.setItem(welcome, 'seen') } catch { /* Storage may be disabled. */ }
    show(false)
    onOpenChange?.(false)
  }
  return <>
    <button type="button" className="button button-primary" onClick={() => { show(true); onOpenChange?.(true) }}><Workflow size={17}/>Start with a procedure</button>
    {open && <Walkthrough destination={destination} areas={areas} close={close} refresh={onRefresh} demo={demo} blueprint={blueprint}/>}
  </>
}

function Walkthrough({ destination, close, refresh, demo, blueprint, areas }: Navigation & { close: () => void; refresh: () => void; demo?: () => void }) {
  const details=useRef<HTMLDetailsElement>(null)
  const [context, describe] = useState<ProcedureContext>(procedureDefaults)
  const [savedId, setSavedId] = useState('')
  const visit = savedId && blueprint?.(savedId)
  const [missing, setMissing] = useState(false)
  const [previous, setPrevious] = useState('')
  useEffect(() => {
    const id = localStorage.getItem(recovery)
    if (!id) return
    let stopped = false
    async function read() {
      try {
        const report = await request<{ pending: boolean; result?: Result; message?: string }>(guide + '/result', { id })
        if (stopped) return
        if (report.pending) {
          setPrevious('Your previous check is still running. Keep Composer open.')
          setTimeout(() => { if (!stopped) void read() }, 3000)
          return
        }
        setPrevious(report.result?.disabled ? report.result.outcome + ' Workflow disabled.' : report.message || 'Verify the workflow in Studio.')
      } catch {
        if (!stopped) setPrevious('The previous check was interrupted. Open the linked workflow in Processes and verify its state and history in Studio before testing again.')
      }
    }
    void read()
    return () => { stopped = true }
  }, [])
  const [step, go] = useState(0)
  const [busy, wait] = useState('')
  const [error, warn] = useState('')
  const [rows,assign]=useState<Passage[]>([])
  const [editing,correct]=useState(false)
  const [confirmed,confirmReview]=useState(false)
  const [diagram, displayDiagram]=useState<Blueprint>()
  const editor=useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState({ advice:undefined as StartAdvice | undefined, title: '', source: '', commentOpen: false, structure: undefined as import('../domain/source-structure').SourceStructure | undefined, pilot: false, enabled: false, steps: [] as string[], approvalCount:0, restrictionCount:0, joined: [] as number[] })
  const [strictPrice, setStrictPrice] = useState(false)
  const [signInKey, identify] = useState('')
  const [account, setAccount] = useState('')
  const [options, list] = useState<Sandbox[]>([])
  const [fields, fill] = useState({ environment: '', company: '', invoice: '', order: '' })
  const [preview, review] = useState<Preview>()
  const [draft, link] = useState<{ id: string; url: string }>()
  const [result, finish] = useState<Result>()
  const [locked, lock] = useState(false)
  const directory = environmentDirectory(options, '')
  const env = options.find(x => x.id === fields.environment)
  async function work(label: string, action: () => Promise<void>) {
    wait(label)
    warn('')
    try { await action() }
    catch (err) {
      if (step === 2 && err instanceof SignInChanged) clearTarget()
      warn(err instanceof Error ? err.message : 'Unable to finish this step.')
    }
    finally { wait('') }
  }
  function load(file?: File) {
    void work('Reading procedure locally…', async () => {
      const config = await request<{ source: string; enabled: boolean; bridge?: string }>(guide)
      setMissing(!!config.bridge && config.bridge !== 'ready')
      const binary = file && /\.(docx|pdf)$/i.test(file.name)
        ? await (await import('./SourcesDrawer')).extractBinaryRequirementFile(file) : undefined
      const source = binary?.text ?? (file ? await file.text() : config.source)
      const structure = binary?.structure
      const pilot = source.replaceAll('\r\n', '\n').trim() === config.source.replaceAll('\r\n', '\n').trim()
      const title = pilot ? sample : file!.name.replace(/\.[^.]+$/, '')
      const parsed = parseRequirementDocument(title,source,structure)
      const extracted=initialPassages(parsed)
      const steps=extracted.map(s=>s.action)
      describe(procedureDefaults)
      assign(extracted)
      correct(!pilot&&!steps.length)
      confirmReview(false)
      setStrictPrice(false)
      const joined = extracted.flatMap((row, i) => wrappedActions(row.quote).length ? [i + 1] : [])
      const cues=procedureCues(source,extracted)
      setDoc({ source, structure, advice:pilot?undefined:suggestStart(parsed), commentOpen: parsed.summary.endsWith(commentNotice), pilot, title, steps, joined, approvalCount:cues.approvals.length, restrictionCount:cues.restrictions.length, enabled: config.enabled })
      go(1)
    })
  }
  function procedureInput() {
    const approvals=editing?approvalRoutes(rows):[]
    return {
      title:doc.title,
      source:editing?reconcileProcedure(doc.title,doc.source,rows):doc.source,
      structure:editing?undefined:doc.structure,
      approvals:approvals.length?approvals:undefined,
    }
  }
  function inspectDiagram(){
    warn('')
    const incomplete=editing?rows.findIndex(incompleteStep):-1
    if(incomplete>=0){
      const field=rows[incomplete].action.trim()?'[data-procedure-role]':'[data-procedure-action]'
      editor.current?.querySelectorAll<HTMLInputElement>(field)[incomplete]?.focus()
      warn('Complete the action and role for step '+(incomplete+1)+' to preview the blueprint.')
      return
    }
    try{
      const input=procedureInput()
      const parsed=parseRequirementDocument(input.title,input.source,input.structure)
      const model=input.approvals?modelApprovals(parsed,input.approvals):parsed
      if(!model)throw Error('Check the approval steps and roles against the procedure table.')
      displayDiagram(model)
    }catch(e){warn(e instanceof Error?e.message:'Check the procedure steps and roles.')}
  }
  function editStep(index:number){
    displayDiagram(undefined)
    confirmReview(false)
    requestAnimationFrame(()=>editor.current?.querySelectorAll<HTMLInputElement>('[data-procedure-action]')[index]?.focus())
  }
  function clearTarget() {
    setAccount('')
    identify('')
    list([])
    fill({ environment: '', company: '', invoice: '', order: '' })
    review(undefined)
  }
  function connect() {
    clearTarget()
    void work('Waiting for Microsoft sign-in in your browser…', async () => {
      let s = await request<Status>(connection)
      if (!s.signedIn && !s.signingIn) s = await request<Status>(connection + '/sign-in', {})
      const until = Date.now() + 180000
      while (s.signingIn) {
        if (Date.now() > until) {
          await request(connection + '/sign-in/cancel', {})
          throw new Error('Sign-in timed out. Reconnect and choose the account that owns your sandbox.')
        }
        await new Promise(resolve => setTimeout(resolve, 1600))
        s = await request<Status>(connection)
      }
      if (!s.signedIn) throw new Error('Sign-in did not finish. Try connecting again.')
      if (!s.account || !s.signInKey) throw new Error('Composer could not verify the account. Disconnect in Connections and sign in again.')
      setAccount(s.account)
      identify(s.signInKey)
      const result = await request<{ environments: Sandbox[]; signInKey: string; complete: boolean }>(connection + '/environments?checked=true')
      if (result.signInKey !== s.signInKey) {
        clearTarget()
        throw new Error('The account changed. Reconnect to load its sandboxes.')
      }
      const sandboxes = result.environments.filter(x => x.type?.toLowerCase() === 'sandbox')
      const available = sandboxes.filter(x => !x.isDefault && x.canAuthor !== false)
      const notices = []
      if (!result.complete) notices.push('Studio returned a partial list. If your sandbox is missing, check Connections or switch accounts.')
      if (available.length !== sandboxes.length) notices.push('Shared defaults and sandboxes reporting no maker access are excluded.')
      if (result.complete && !available.length) notices.push('No eligible sandbox found. Check Studio access or switch accounts.')
      if (notices.length) warn(notices.join(' '))
      list(available)
    })
  }
  const next = (label: string, action: () => void, disabled = false) =>
    <button type="button" className="button button-primary" disabled={Boolean(busy) || disabled} onClick={action}>{label}<ArrowRight size={16}/></button>
  const leave = () => { if (!busy || step < 3) close() }
  return <Modal title="Process guide" titleId="guide-title" onClose={leave} className="guide">
    <ol className="guide-rail">{(doc.source && !doc.pilot ? ['Procedure', 'Process', 'Results'] : stages).map((s, i) => <li key={s} aria-current={i === (doc.source && !doc.pilot && step === 5 ? 2 : step) ? 'step' : undefined}>
      <span>{i < step ? <Check size={14}/> : i + 1}</span>{s}</li>)}</ol>
    <section className="guide-body" key={step}>
      {step === 0 && <>
        {previous && <div className="guide-callout" role="status">{previous}
          {!previous.includes('still running') && <button className="button button-secondary" onClick={() => { localStorage.removeItem(recovery); setPrevious('') }}>Dismiss</button>}</div>}
        <small>Blueprint Composer · Alpha</small><h3>What process are you improving?</h3>
        <p>Choose an example or bring your own steps. You can explore locally without signing in.</p>
        <button className="guide-choice" disabled={!!busy} onClick={() => load()}><FileText/><span><strong>Try vendor invoice exceptions</strong>
          Source to pay · Accounts payable · Optional sandbox test</span><ArrowRight/></button>
        {demo && <button className="guide-choice" disabled={!!busy} onClick={() => { close(); demo() }}><Workflow/><span><strong>Take the guided tour</strong>Follow a sample process from requirements to results · No account needed</span><ArrowRight/></button>}
        <label className="guide-choice"><Upload/><span><strong>Use my own procedure</strong>Word, PDF, Markdown or plain text · Local draft</span>
          <input type="file" aria-label="Choose procedure" disabled={!!busy} accept=".pdf,.docx,.txt,.md" onChange={e => {
            const file = e.target.files?.[0]
            if (file) load(file)
            e.target.value = ''
          }}/></label>
        <p>No document handy? <button type="button" className="text-button" disabled={!!busy}
          onClick={()=>load(new File([returnsText], 'Returns.txt', {type:'text/plain'}))}>Try a short returns procedure</button></p>
        <button className="button button-secondary" style={{ marginTop: 16 }} onClick={close}>Go to my workspace</button>
      </>}
      {step > 0 && <><small>{doc.pilot ? 'Source to pay  /  Accounts payable' : 'Local process'}</small>
        <h3>{step === 5 ? result?.duplicate ? 'Existing note confirmed' : result ? 'Review the run' : 'Process saved' : doc.title}</h3></>}
      {step === 1 && <>
        {doc.pilot ? <><p>Give AP a documented next step when invoice lines and receipts are missing. Track minutes to a review-ready brief.</p>
          <div className="guide-map">{[
            [FileText, 'Finance', 'Read the invoice, PO, receipts and prior notes.'],
            [Sparkles, 'Review agent', 'Suggest a question for the AP reviewer.'],
            [UserRound, 'AP reviewer', 'Decide whether to add an internal note.'],
          ].map(([Icon, title, text]) => <div key={String(title)}><Icon size={21}/><strong>{String(title)}</strong>{String(text)}</div>)}</div>
          <p>AP still owns matching, posting and payment.</p>
          <InvoiceRehearsal strict={strictPrice} select={setStrictPrice} busy={!!busy}/>
          {strictPrice && <p>Save a separate 1% process for supplied invoice data. The standard process and Finance sandbox check stay unchanged.</p>}</>
          : editing ? <p>Check the sequence, roles and approvals. Saving creates a local design. Nothing runs.</p>
          : <p>Check the steps and roles. After saving, open your blueprint to review decisions and prepare a workflow. The guided Finance check is available only for the sample invoice.</p>}
        {!doc.pilot && <details ref={details}>
          <summary>Portfolio details · {context.businessArea || 'Choose a business area'} · {context.outcome.metric || 'Set a measure'}</summary>
          <p>Choose where to find this process and how to judge its results. The owner is accountable for the process. Assign step reviewers separately.</p>
          <fieldset className="guide-fields guide-context" disabled={!!busy}>
            <legend>Process and outcome</legend>
            <label>Business area<input list="guide-areas" maxLength={500} value={context.businessArea}
              onChange={e=>describe({...context,businessArea:e.target.value})}/></label>
            <datalist id="guide-areas">{areas?.map(area=><option key={area} value={area}/>)}</datalist>
            <label>Owner role<input maxLength={500} value={context.ownerRole}
              onChange={e=>describe({...context,ownerRole:e.target.value})}/></label>
            <label>Business goal<input maxLength={500} value={context.outcome.description}
              onChange={e=>describe({...context,outcome:{...context.outcome,description:e.target.value}})}/></label>
            <label>Measure<input maxLength={500} value={context.outcome.metric}
              onChange={e=>describe({...context,outcome:{...context.outcome,metric:e.target.value}})}/></label>
            <label>Desired change<select value={context.outcome.direction}
              onChange={e=>describe({...context,outcome:{...context.outcome,direction:e.target.value as ProcedureContext['outcome']['direction']}})}>
              <option value="reduce">Reduce</option><option value="increase">Increase</option><option value="maintain">Maintain</option>
            </select></label>
          </fieldset>
        </details>}
        {doc.commentOpen && <p role="alert" className="guide-callout">{commentNotice}</p>}
        {!doc.pilot && !editing && doc.joined.length > 0 && <p className="guide-callout">
          <strong>Check joined lines in {doc.joined.length === 1 ? 'step' : 'steps'} {doc.joined.join(', ')}</strong>
          A heading can look like part of a sentence. Choose Correct steps and roles to check where each action ends.
        </p>}
        {!editing && !doc.pilot && doc.approvalCount>0 && <p className="guide-callout">
          <strong>Check approval wording ({doc.approvalCount})</strong>
          The original extraction does not create approval decisions. Choose Correct steps and roles to check the source and classify any required approvals.
        </p>}
        {!editing && !doc.pilot && doc.restrictionCount>0 && <p className="guide-callout">
          <strong>Check restrictions ({doc.restrictionCount})</strong>
          Choose Correct steps and roles to review possible exceptions and limits before saving.
        </p>}
        {!!doc.advice?.references.length && <section aria-label="Start in original procedure" className="guide-callout">
          <strong>Suggested start · {starts[doc.advice.kind]}</strong>
          <p>{doc.advice.reason}</p>
          {editing && <p>Corrections save only your table and excerpts. Check Workflow start in the diagram editor after saving. The original start instructions may be left out.</p>}
          <details><summary>Check original start instructions</summary>
            {doc.advice.references.map((ref,i)=><p key={ref} style={{overflowWrap:'anywhere'}}><bdi>{ref}</bdi>
              {doc.advice?.excerpts?.[i] && <><br/><q><bdi>{doc.advice.excerpts[i]}</bdi></q></>}
            </p>)}
          </details>
        </section>}
        {!editing && !doc.pilot && suggestedRoles(rows).length>0 &&
          <p>Some steps name a responsible role. Choose <strong>Correct steps and roles</strong> to review suggestions.</p>}
        {!doc.pilot&&!!doc.steps.length&&<button type="button" className="button button-secondary" onClick={()=>{correct(!editing);confirmReview(false);warn('')}}>{editing?'Use original extraction':'Correct steps and roles'}</button>}
        {editing?<><div ref={editor}><ProcedureReview source={doc.source} rows={rows} change={r=>{assign(r);confirmReview(false);warn('')}}/></div>
        {approvalRoutes(rows).length > 0 && <section aria-label="Approval routes">
          <strong>Human approvals</strong>
          <ul>{approvalRoutes(rows).map(({step,role,action}) => <li key={step}>
            Step {step} · {role || 'Choose a role'} → {step === rows.length ? 'Process owner review' : 'Step ' + (step + 1)} if approved
            {approvalCondition(action,rows[step-1].quote) && <div className="guide-callout">
              <strong>Check when approval applies.</strong> This diagram sends every case reaching this step for review. It cannot evaluate a condition or skip the step.
              <blockquote>{rows[step-1].quote}</blockquote>
              <button type="button" className="button button-secondary" onClick={()=>editStep(step-1)}>Review step {step}</button>
            </div>}
          </li>)}</ul>
          <p>Rejection or timeout stops the process for revision. Saving draws these paths. No request will be sent.</p>
        </section>}
        <label><input type="checkbox" checked={confirmed} onChange={e=>confirmReview(e.target.checked)}/> I checked the order, roles and controls. Save my table and excerpts as the source for this local draft. The full document stays in my original file.</label></>:<>
        <details open={!doc.pilot}><summary>Review {doc.steps.length} procedure steps</summary><ol>{doc.steps.map((s, i) => <li key={i}>{s}</li>)}</ol></details>
        <details><summary>Original procedure</summary><pre>{doc.source}</pre></details></>}
      </>}
      {step === 2 && <>
        <p>Your blueprint is saved. For an optional Finance check, choose a sandbox and a pending invoice with an existing Composer test note.</p>
        {missing && doc.enabled ? <p>To connect, run Setup again and select the Studio connector. Your local processes will be preserved.</p> : !doc.enabled ? <p>For connected testing, start Composer with <code>npm run guided</code> from the app folder using Studio MCP.</p>
          : !account ? <>
            <p>Use the work account that owns your Finance connection. Check the browser profile before signing in.</p>
            <details><summary>Edge opened the wrong profile?</summary>
              <p>Before signing in, right-click the Microsoft sign-in tab, choose <strong>Move tab to</strong> and select your work profile. If unavailable, cancel sign-in and retry from the correct profile. Keep the sign-in URL private.</p>
            </details>
          </>
            : <><p>Signed in as <strong>{account}</strong></p>
              <button disabled={!!busy} onClick={()=>void work('Disconnecting…', async()=>{
                await request(connection + '/disconnect', {})
                clearTarget()
              })}>Switch account</button>
              {!busy && !options.length && <button type="button" onClick={connect}>Reload sandboxes</button>}
              {!!options.length && <div className="guide-fields">
              <label>Sandbox<select aria-label="Sandbox" value={fields.environment} disabled={!!busy} onChange={e => {
                  fill({ environment: e.target.value, company: '', invoice: '', order: '' })
                  review(undefined)
                }}>
                <option value="">Choose a sandbox</option>{options.map(x => <option key={x.id} value={x.id}>{directory.label(x)}{x.location ? ' · ' + x.location : ''}</option>)}</select></label>
              {(['company', 'invoice', 'order'] as const).map((k, i) => <label key={k}>{['Legal entity', 'Invoice number', 'Purchase order'][i]}
                <input value={fields[k]} disabled={!!busy || !env} autoComplete="off" onChange={e => fill({ ...fields, [k]: k === 'company' ? e.target.value.toUpperCase() : e.target.value })}/></label>)}
            </div>}
            {env && <p role="status">Sandbox ID · {env.id} · {env.canAuthor ? 'Maker access reported' : 'Maker access unverified'}</p>}
            <p>Validation checks the workflow and connections. It creates nothing in Studio.</p></>}
      </>}
      {step >= 3 && preview && <>
        {env && <small>Sandbox ID · {env.id}{env.location ? ' · ' + env.location : ''}</small>}
        <p><strong>{env?.name} · {fields.company}</strong> / {fields.invoice} / PO {fields.order}</p>
        {result ? <div className="guide-callout" role="status"><ShieldCheck/>{result.outcome}<strong>{result.disabled ? 'Workflow disabled · Draft' : 'Verify deactivation immediately in Studio.'}</strong></div>
          : <><div className="guide-callout"><ShieldCheck/><strong>{draft ? 'Manual draft verified' : 'Validated with Studio'}</strong>{preview.name}<br/>{preview.dataset}</div>
            <p>Read-only Finance check · Look for the internal note named <strong>{preview.marker}</strong>.</p>
            <details><summary>What will the workflow read?</summary>
              <p>Invoice header, processing status, purchase order line and matching attachment in the selected legal entity.
                This workflow has no agent, approval or write action. It cannot determine whether the vendor billed twice.</p></details>
            {draft && <p>Activation and one test may use Copilot credits. Composer will then disable the workflow. Keep this window open.</p>}</>}
        {draft && <a href={draft.url} target="_blank" rel="noreferrer">Open workflow in Studio ↗</a>}
      </>}
      {step === 5 && !result && !strictPrice && !doc.pilot && <div className="guide-callout">
        <strong>{context.businessArea} · {context.ownerRole}</strong>
        <span>{context.outcome.description}</span>
        <span>Goal · {context.outcome.direction} {context.outcome.metric}</span>
      </div>}
      {destination && (step===0 || step===1) && <p>Save a shared process first. You can then review a separate draft for {destination}.</p>}
      {step === 5 && !result && (destination ? <p>Review the saved process before adding it to {destination}.</p> : blueprint
        ? <p>Review <strong>{doc.title}</strong> and check who owns each step. Choose Process details, then Create workflow when you’re ready.</p>
        : <p>Find {doc.title} in Processes to review the blueprint and map responsibilities.</p>)}
      {blueprint && savedId && ((step === 5 && !result) || (step === 2 && !account)) &&
        <button type="button" className="button button-primary" disabled={!visit || !!busy}
          onClick={() => { if (visit) { close(); visit() } }}>{destination?'Review saved blueprint for '+destination:'Open saved blueprint'}</button>}
      {busy && <p role="status"><LoaderCircle className="spin" size={16}/> {busy}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
    {step === 2 && busy.startsWith('Waiting for Microsoft') && <button onClick={()=>void request(connection+'/sign-in/cancel',{}).catch(()=>warn('Sign-in could not be cancelled.'))}>Cancel sign-in</button>}
    {diagram && <ProcedurePreview blueprint={diagram} close={()=>displayDiagram(undefined)} correct={editing?editStep:undefined}/>}
    {step > 0 && <footer>
      {step <= 3 && !locked ? <button className="button button-secondary" disabled={!!busy} onClick={() => { warn(''); go(step - 1) }}>Back</button> : <span/>}
      {step === 1 && !doc.pilot && <button type="button" className="button button-secondary"
        disabled={!!busy || (editing && !rows.length)} onClick={inspectDiagram}>Preview blueprint</button>}
      {step === 1 && <button type="button" className="button button-primary" disabled={!!busy || (editing && (!confirmed || !rows.length || rows.some(incompleteStep)))}
        onClick={() => void work('Saving locally…', async () => {
        if (!doc.pilot && [context.businessArea,context.ownerRole,context.outcome.description,context.outcome.metric].some(value=>!value.trim())) {
          requestAnimationFrame(()=>{
            if(!details.current)return
            details.current.open=true
            Array.from(details.current.querySelectorAll('input')).find(field=>!field.value.trim())?.focus()
          })
          throw Error('Complete the business area, owner role, goal and measure in Portfolio details.')
        }
        const saved = await request<{ pilot: boolean; name: string; processId: string }>(guide + '/save', { ...procedureInput(),context:doc.pilot?undefined:context,strictPrice })
        if (strictPrice) setDoc(previous => ({ ...previous, title: saved.name, pilot: false }))
        setSavedId(saved.processId)
        go(saved.pilot ? 2 : 5)
        refresh()
      })}>{strictPrice ? 'Save 1% process' : doc.pilot ? 'Save and continue' : 'Save process'}<ArrowRight size={16}/></button>}
      {step === 2 && !missing && doc.enabled && !busy && <button className="button button-secondary" onClick={close}>Finish locally</button>}
      {step === 2 && (missing || !doc.enabled ? next('Done', close) : !account ? next('Connect to Studio', connect)
        : next('Validate workflow', () => void work('Checking your sandbox and workflow…', async () => {
          const s = await request<Status>(connection + '/environment', { environment: fields.environment, signInKey })
          if (!s.signedIn || s.signInKey !== signInKey || s.account !== account) {
            clearTarget()
            throw new Error('The account changed. Reconnect and choose the sandbox again.')
          }
          if (s.environment?.id !== fields.environment || s.environment.type?.toLowerCase() !== 'sandbox' ||
              s.environmentAllowed === false || s.environment.isDefault || s.environment.canAuthor === false) {
            clearTarget()
            throw new Error('Studio did not confirm the selected sandbox and access. Reconnect to check the available targets.')
          }
          if (!s.contractVerified) await request(connection + '/probe', {})
          review(await request<Preview>(guide + '/validate', { account, signInKey, ...fields }))
          go(3)
        }), !env || Object.values(fields).some(x => !x.trim())))}
      {step === 3 && !locked && next('Create unpublished draft', () => void work('Creating and checking the draft…', async () => {
        lock(true)
        link(await request(guide + '/create', { id: preview!.id }))
        lock(false)
        go(4)
        refresh()
      }))}
      {step === 4 && !locked && next('Activate, check once and disable', () => void work('Checking Finance and verifying deactivation…', async () => {
        lock(true)
        localStorage.setItem(recovery, draft!.id)
        finish(await request(guide + '/test', { id: draft!.id }))
        localStorage.removeItem(recovery)
        go(5)
        refresh()
      }))}
      {(step === 5 || (locked && error)) && next('Done', () => {refresh();close()})}
    </footer>}
  </Modal>
}
