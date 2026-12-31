import { useRef, useState } from 'react'
import { checkPriceRule, currentStep, type CompanyView } from '../domain/company-design'
import { reconcileFeedback, compareRetest, firstReviewTimes, openTrials, trialSummary, trialPolicy, type TrialSummary, portableTrial, inspectSuggestion, questions, shareQuestions, shareRequest, type ReviewRequest, topics, type Topic, type TrialSuggestion, trialActions, trialResult, trialRoutes, type Trial } from '../domain/invoice-trial'
import { downloadText, requestJson } from '../ui/workbench'
import './InvoiceTrials.css'

type Scope = {onTrial?:(summary:TrialSummary)=>void; company:string; process:string; fingerprint?:string; version?:number}
type State = { view:CompanyView; history:Trial[] }
export function InvoiceTrials(scope:Scope) {
  const [state,set] = useState<State>()
  const [busy,wait] = useState(false)
  const [error,warn] = useState('')
  async function load() {
    if (busy || state) return
    wait(true)
    warn('')
    try {
      const [view,history] = await Promise.all([
        requestJson<CompanyView>('/api/company-design/'+encodeURIComponent(scope.company)),
        requestJson<Trial[]>('/api/invoice-trials/'+encodeURIComponent(scope.company)+'/'+encodeURIComponent(scope.process)),
      ])
      set({view,history})
    } catch { warn('Could not load saved revisions. Close and reopen the rehearsal.') }
    finally { wait(false) }
  }
  return <details className="invoice-trial" onToggle={e=>{if(e.currentTarget.open) void load()}}>
    <summary>Rehearse a $1.50 price difference</summary>
    {busy && <p role="status">Loading the saved company design…</p>}
    {error && <p role="alert">{error}</p>}
    {state && <Rehearsal scope={scope} {...state} saved={history=>set({...state,history})}/>}
  </details>
}

function PolicyComparison({companyPercent,percent,result}:Pick<Trial,'companyPercent'|'percent'|'result'>) {
  const {target,matches}=trialPolicy({companyPercent,percent,result})
  return <div className="trial-policy">
    <strong>{matches?'Workflow matches company policy':'Workflow differs from company policy'}</strong>
    <p>Company target · {companyPercent}% · {target}</p>
    {!matches && <p>Workflow simulation · {percent}% · {result}</p>}
  </div>
}

function RetestComparison({before,after}:{before:Trial; after:Parameters<typeof compareRetest>[1]}) {
  const change=compareRetest(before,after)
  return <section className="trial-policy" aria-label="Retest comparison">
    <strong>{change.verdict}</strong>
    <p>Reviewer · {change.route}</p>
    <p>Company limit · {change.target}<br/>Workflow limit · {change.rule}<br/>Policy alignment · {change.policy}</p>
    <details>
      <summary>Compare versions and original feedback</summary>
      <p>Company design · {change.design}<br/>Process · {change.process}<br/>Blueprint · {change.blueprint}</p>
      <p>{before.action} · {before.owner} · {before.feedback}</p>
    </details>
  </section>
}

function focusCancelChoice(button:HTMLButtonElement|null) {
  button?.focus()
}

function FollowUp({pending,current,start,disabled}:{
  pending:ReturnType<typeof openTrials>
  current:Parameters<typeof compareRetest>[1]
  start:(trial:Trial)=>void
  disabled:boolean
}) {
  const [selected,select]=useState('')
  const {trial,number}=pending.find(row=>row.trial.id===selected) ?? pending[0]
  const preview=compareRetest(trial,current)
  return <section className="trial-policy" aria-label="Open invoice feedback">
    {pending.length>1 ? <label>Open follow-ups · {pending.length}
      <select value={trial.id} onChange={e=>select(e.target.value)}>
        {pending.map(row=><option key={row.trial.id} value={row.trial.id}>
          Trial {row.number} · {row.trial.owner} · {row.trial.action}
        </option>)}
      </select>
    </label> : <strong>Follow-up from trial {number}</strong>}
    <p>{trial.owner} · {trial.action}<br/>Expected · {trial.expected}</p>
    <p role="status">Simulation with blueprint v{current.revision} · {preview.verdict}<br/>
      Reviewer · {preview.route}<br/>Policy alignment · {preview.policy}</p>
    <button type="button" disabled={disabled} onClick={()=>start(trial)}>Retest trial {number}</button>
    <p>Only a saved retest updates this follow-up.</p>
  </section>
}

function Rehearsal({scope,view,history,saved}:State & {scope:Scope; saved:(items:Trial[])=>void}) {
  const heading=useRef<HTMLParagraphElement>(null)
  const [expected,choose]=useState('')
  const [retry,retest]=useState<Trial>()
  const notes=useRef<HTMLTextAreaElement>(null)
  const [canceling,askCancel]=useState(false)
  const [owner,assign]=useState('')
  const [feedback,note]=useState('')
  const [action,decide]=useState('')
  const [busy,wait]=useState(false)
  const [message,say]=useState('')
  const [pendingSave,hold]=useState('')
  const [imported,preview]=useState<TrialSuggestion>()
  const [selected,pick]=useState<Topic[]>([])
  const [reference,attach]=useState<ReviewRequest>()
  const unsaved=!!reference || !!owner.trim() || !!feedback.trim() || !!action || selected.length>0
  const changedRetest=!!owner.trim() || !!feedback.trim() || !!action ||
    JSON.stringify(selected)!==JSON.stringify(retry?.topics ?? [])
  const p=view.current.processes.find(item=>item.id===scope.process)
  const pending=openTrials(history)
  const elapsed=firstReviewTimes(history,view.history)
  const latest=view.history[0]
  const price=p && latest && checkPriceRule(p,latest.draft)
  const links=latest?.draft.requirements?.filter(r=>r.process===scope.process && r.setting==='tolerance')
  const ready=latest && latest.fingerprint===view.fingerprint && p?.priceRule && !p.drift &&
    (!scope.fingerprint || (scope.fingerprint===view.fingerprint && scope.version===latest.version)) &&
    price && (price.points===100 || price.points===200) && links?.length===1 && links[0].step==='step-4' && currentStep([p],links[0])
  const result=ready ? trialResult(p.priceRule!) : undefined
  const current=ready && result ? {version:latest.version,processVersion:p.version,
    blueprint:p.blueprint,revision:p.revision,percent:p.priceRule!,companyPercent:price.points!/100,result:result.route} : undefined
  function reset(next:string,base?:Trial,items:Topic[]=base?.topics ?? []) {
    askCancel(false)
    assign('')
    attach(undefined)
    pick(items)
    retest(base)
    choose(next)
    note('')
    decide('')
    preview(undefined)
    say('')
  }
  function startRetest(item:Trial) {
    reset(item.expected,item)
    heading.current?.focus()
  }
  function confirm(items:Trial[],message:string) {
    scope.onTrial?.(trialSummary(items))
    saved(items)
    reset('')
    hold('')
    say(message)
  }
  async function checkHistory(body:string) {
    wait(true)
    hold(body)
    say('Checking saved feedback…')
    try {
      const items=await requestJson<Trial[]>('/api/invoice-trials/'+encodeURIComponent(scope.company)+'/'+encodeURIComponent(scope.process))
      const outcome=reconcileFeedback(JSON.parse(body),history,items)
      if(outcome==='found') confirm(items,'Found matching feedback in local history. No second review was sent.')
      else if(outcome==='missing'){
        hold('')
        say('No new review found. Your notes are here. Check the current design and try saving again.')
      } else say('The trial history changed. Copy your notes and reopen the company to review the latest decisions before saving.')
    } catch { say('Could not check local history. Your notes are here. Check again before saving.') }
    finally { wait(false) }
  }
  async function save() {
    if(pendingSave || busy) return
    wait(true)
    const body=JSON.stringify({
      company:scope.company,process:scope.process,version:latest.version,fingerprint:view.fingerprint,
      topics:selected.length ? selected : undefined,
      previous:history[0]?.id ?? null,retry:retry?.id ?? null,owner,feedback,action,expected,reference,
    })
    try {
      const items=await requestJson<Trial[]>('/api/invoice-trials',{method:'POST',body})
      confirm(items,'Feedback saved to this company. The design and services stayed unchanged.')
      wait(false)
    } catch { await checkHistory(body) }
  }
  async function inspect(file:File) {
    wait(true)
    preview(undefined)
    say('')
    try {
      if(file.size>1024) throw Error()
      preview(inspectSuggestion(await file.text()))
    } catch { say('Choose an exported invoice expectation, checklist or feedback request. No entry was added.') }
    finally { wait(false) }
  }
  return <>
    <p>Local simulation · Order and receive one unit at $100. The supplier bills $101.50. Nothing was posted. Who should check the price?</p>
    {ready && result && current ? <fieldset disabled={busy || !!pendingSave}>
      <legend>{p.owner} · {links[0].label}</legend>
      <p ref={heading} tabIndex={-1}>Saved company design v{latest.version} · Target {price.points===100?1:2}% · Adopted blueprint v{p.revision} · {p.priceRule}%</p>
      {!!pending.length && !retry && !expected && !imported &&
        <FollowUp pending={pending} current={current} disabled={unsaved} start={startRetest}/>}
      {retry ? <>
        <RetestComparison before={retry} after={current}/>
        <p>Retesting trial {history.length-history.indexOf(retry)} with the original expectation.</p>
        {canceling ? <div role="group" aria-label="Cancel this retest">
          <p role="alert">Discard your unsaved retest notes and selections?</p>
          <button type="button" ref={focusCancelChoice} onClick={()=>{askCancel(false);notes.current?.focus()}}>Keep editing</button>
          <button type="button" onClick={()=>{reset('');heading.current?.focus()}}>Discard retest</button>
        </div> : <button type="button" onClick={()=>{
          if(changedRetest) askCancel(true)
          else {reset('');heading.current?.focus()}
        }}>Cancel retest</button>}
      </> : <>
        <label>Import expectation<input type="file" accept=".json" onChange={e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if(file) void inspect(file)
        }}/></label>
        {imported && <section aria-label="Review imported suggestion">
          <p>Suggestion · {imported.expected}. Review against this company’s policy. Nothing has been saved.</p>
          {'topics' in imported && <ul>{imported.topics.map(t=><li key={t}>{questions[t]}</li>)}</ul>}
          {'request' in imported && <>
            <p>Shared request · {imported.request}. Their simulation routed to {imported.simulated}. Your current simulation routes to {result.route}.</p>
            <p>Attaching keeps the original request alongside your review. Choose your own action before saving.</p>
          </>}
          {unsaved && <p>Save or clear your current feedback and questions first.</p>}
          <button type="button" disabled={unsaved} onClick={()=>{
            reset(imported.expected,undefined,'topics' in imported ? imported.topics : [])
            if ('request' in imported) attach(imported)
          }}>
            {'request' in imported ? 'Attach request for local review' : 'topics' in imported ? 'Use route and questions' : 'Use suggested route'}
          </button>
          <button type="button" onClick={()=>preview(undefined)}>Dismiss suggestion</button>
        </section>}
      </>}
      {reference && <p>Attached · {reference.request} · Shared simulation · {reference.simulated}
        <button type="button" onClick={()=>attach(undefined)}>Detach request</button>
      </p>}
      <label>Expected reviewer<select disabled={!!retry || !!reference} value={expected} onChange={e=>{choose(e.target.value);decide('');say('')}}>
        <option value="" disabled={unsaved}>Choose a route</option>{trialRoutes.map(route=><option key={route}>{route}</option>)}
      </select></label>
      {expected && <>
        <p role="status"><strong>{expected===result.route?'Matches expectation':'Different route'} · {result.route}</strong><br/>{result.reason}</p>
        {p.priceRule!==price.points!/100 && <>
          <PolicyComparison companyPercent={price.points!/100} percent={p.priceRule!} result={result.route}/>
          <p>Accepting a simulated route leaves the policy difference in place. Review the invoice rule in Business Core before deployment.</p>
        </>}
        <details>
          <summary>Review questions · {selected.length} selected</summary>
          <p>Optional. You can share these questions and the expected route separately from your private notes.</p>
          {topics.map(topic=><label key={topic} className="trial-question">
            <input type="checkbox" checked={selected.includes(topic)} onChange={e=>
              pick(e.target.checked ? [...selected,topic] : selected.filter(t=>t!==topic))}/>
            {questions[topic]}
          </label>)}
        </details>
        <label>Feedback owner role<input value={owner} maxLength={100} onChange={e=>assign(e.target.value)}/></label>
        <label>Trial feedback<textarea ref={notes} value={feedback} maxLength={600} onChange={e=>note(e.target.value)}/></label>
        <label>Next action<select value={action} onChange={e=>decide(e.target.value)}>
          <option value="">Choose a next action</option>{trialActions.map(a=><option key={a} disabled={a==='Accept local result' && expected!==result.route}>{a}</option>)}
        </select></label>
        <p>Save before leaving. Keep private data out of notes. A local decision cannot authorize a deployment.</p>
        <button type="button" disabled={canceling || !feedback.trim() || !owner.trim() || !action} onClick={save}>Save trial feedback</button>
      </>}
    </fieldset> : <p>Save a current Dynamics 365 company design with a 1% or 2% tolerance linked to the invoice price decision. Reopen the process to rehearse it.</p>}
    {message && <p role="status">{message}</p>}
    {pendingSave && !busy && <>
      <label>Notes to copy<textarea readOnly value={feedback} onFocus={e=>e.target.select()}/></label>
      <button type="button" onClick={()=>void checkHistory(pendingSave)}>Check saved feedback</button>
    </>}
    {history.length>0 && <p><strong>Local rehearsal history</strong> · Open follow-ups · {pending.length}</p>}
    {pending.length>0 && <p>A separate passing trial leaves earlier feedback open.</p>}
    {history.map((item,index)=>{
      const prior=history.find(h=>h.id===item.retry)
      return <details key={item.id}>
        <summary>Trial {history.length-index} · {item.percent}% · {item.action}</summary>
        {pending.some(x=>x.trial.id===item.id) && <p><strong>Follow-up needed</strong> · {item.expected===item.result?'Review requested':'Different route'}</p>}
        <p>Design v{item.version} · Process v{item.processVersion} · Blueprint v{item.revision} · {item.step} · {new Date(item.time).toLocaleString()}</p>
        {elapsed.has(item.id) && <p>First local review of this process since saving design v{item.version} · {elapsed.get(item.id)}</p>}
        <p>Expected · {item.expected}<br/>Simulated · {item.result}</p>
        <PolicyComparison companyPercent={item.companyPercent} percent={item.percent} result={item.result}/>
        {item.reference && <details>
          <summary>Imported feedback · {item.reference.request}</summary>
          <p>Original expectation · {item.reference.expected}<br/>Shared simulation · {item.reference.simulated}</p>
          <ul>{item.reference.topics.map(t=><li key={t}>{questions[t]}</li>)}</ul>
        </details>}
        {prior && <>
          <p>Retest of trial {history.length-history.indexOf(prior)}</p>
          <RetestComparison before={prior} after={item}/>
        </>}
        <p>{item.owner} · {item.feedback}</p>
        {item.topics && <>
          <ul>{item.topics.map(t=><li key={t}>{questions[t]}</li>)}</ul>
          <p>Share only the listed questions and expected route. Your notes, company, owner and decision stay here.</p>
          <button type="button" onClick={()=>downloadText('invoice-review.json',shareQuestions(item))}>Export review checklist</button>
          {item.action!=='Accept local result' && <details>
            <summary>Share a feedback request</summary>
            <p>Include the questions, expected reviewer, simulated reviewer and request to investigate or revise. The route can reveal the simulated tolerance. Notes, names and company details stay local.</p>
            <button type="button" onClick={()=>downloadText('invoice-feedback.json',shareRequest(item))}>Export feedback request</button>
          </details>}
        </>}
        {ready && <button type="button" disabled={busy || !!pendingSave || unsaved || !!retry || !!imported} onClick={()=>startRetest(item)}>Retest this case</button>}
        <button type="button" onClick={()=>downloadText('invoice-expectation.json',portableTrial(item))}>Export expectation only</button>
      </details>
    })}
  </>
}
