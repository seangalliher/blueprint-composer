import { useState } from 'react'
import { checkPriceRule, currentStep, type CompanyView } from '../domain/company-design'
import { openTrials, trialSummary, type TrialSummary, portableTrial, readTrial, trialActions, trialResult, trialRoutes, type Trial } from '../domain/invoice-trial'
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

function Rehearsal({scope,view,history,saved}:State & {scope:Scope; saved:(items:Trial[])=>void}) {
  const [expected,choose]=useState('')
  const [retry,retest]=useState<Trial>()
  const [owner,assign]=useState('')
  const [feedback,note]=useState('')
  const [action,decide]=useState('')
  const [busy,wait]=useState(false)
  const [message,say]=useState('')
  const [imported,preview]=useState('')
  const p=view.current.processes.find(item=>item.id===scope.process)
  const pending=openTrials(history)
  const latest=view.history[0]
  const price=p && latest && checkPriceRule(p,latest.draft)
  const links=latest?.draft.requirements?.filter(r=>r.process===scope.process && r.setting==='tolerance')
  const ready=latest && latest.fingerprint===view.fingerprint && p?.priceRule && !p.drift &&
    (!scope.fingerprint || (scope.fingerprint===view.fingerprint && scope.version===latest.version)) &&
    price && (price.points===100 || price.points===200) && links?.length===1 && links[0].step==='step-4' && currentStep([p],links[0])
  const result=ready ? trialResult(p.priceRule!) : undefined
  function reset(next:string,base?:Trial) {
    retest(base)
    choose(next)
    note('')
    decide('')
    preview('')
    say('')
  }
  async function save() {
    wait(true)
    try {
      const items=await requestJson<Trial[]>('/api/invoice-trials',{method:'POST',body:JSON.stringify({
        company:scope.company,process:scope.process,version:latest.version,fingerprint:view.fingerprint,
        previous:history[0]?.id ?? null,retry:retry?.id ?? null,owner,feedback,action,expected,
      })})
      scope.onTrial?.(trialSummary(items))
      saved(items)
      reset('')
      say('Feedback saved to this company. The design and services stayed unchanged.')
    } catch { say('Save unconfirmed. Reopen the company and check the history and original invoice steps before retrying.') }
    finally { wait(false) }
  }
  async function inspect(file:File) {
    wait(true)
    preview('')
    say('')
    try {
      if(file.size>1024) throw Error()
      preview(readTrial(await file.text()).expected)
    } catch { say('Choose an exported invoice expectation. No entry was added.') }
    finally { wait(false) }
  }
  return <>
    <p>Local simulation · Order and receive one unit at $100. The supplier bills $101.50. Nothing was posted. Who should check the price?</p>
    {ready && result ? <fieldset disabled={busy}>
      <legend>{p.owner} · {links[0].label}</legend>
      <p>Saved company design v{latest.version} · Target {price.points===100?1:2}% · Adopted blueprint v{p.revision} · {p.priceRule}%</p>
      {retry ? <p>Retesting blueprint v{retry.revision} · {retry.percent}% · {retry.result}. Keep the original expectation.
        <button type="button" onClick={()=>reset('')}>Cancel retest</button></p> : <>
        <label>Import expectation<input type="file" accept=".json" onChange={e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if(file) void inspect(file)
        }}/></label>
        {imported && <p>Suggestion · {imported}. Using it clears unsaved feedback.
          <button type="button" onClick={()=>reset(imported)}>Use suggested route</button></p>}
      </>}
      <label>Expected reviewer<select disabled={!!retry} value={expected} onChange={e=>{choose(e.target.value);decide('');say('')}}>
        <option value="">Choose a route</option>{trialRoutes.map(route=><option key={route}>{route}</option>)}
      </select></label>
      {expected && <>
        <p role="status"><strong>{expected===result.route?'Matches expectation':'Different route'} · {result.route}</strong><br/>{result.reason}</p>
        <label>Feedback owner role<input value={owner} maxLength={100} onChange={e=>assign(e.target.value)}/></label>
        <label>Trial feedback<textarea value={feedback} maxLength={600} onChange={e=>note(e.target.value)}/></label>
        <label>Next action<select value={action} onChange={e=>decide(e.target.value)}>
          <option value="">Choose a next action</option>{trialActions.map(a=><option key={a} disabled={a==='Accept local result' && expected!==result.route}>{a}</option>)}
        </select></label>
        <p>Save before leaving. Keep private data out of notes. A local decision cannot authorize a deployment.</p>
        <button type="button" disabled={!feedback.trim() || !owner.trim() || !action} onClick={save}>Save trial feedback</button>
      </>}
    </fieldset> : <p>Save a current Dynamics 365 company design with a 1% or 2% tolerance linked to the invoice price decision. Reopen the process to rehearse it.</p>}
    {message && <p role="status">{message}</p>}
    {history.length>0 && <p><strong>Local rehearsal history</strong> · Open follow-ups · {pending.length}</p>}
    {pending.length>0 && <p>Open trial {pending.map(x=>x.number).join(', ')} and choose Retest this case. A separate passing trial leaves earlier feedback open.</p>}
    {history.map((item,index)=>{
      const prior=history.find(h=>h.id===item.retry)
      return <details key={item.id}>
        <summary>Trial {history.length-index} · {item.percent}% · {item.action}</summary>
        {pending.some(x=>x.trial.id===item.id) && <p><strong>Follow-up needed</strong> · {item.expected===item.result?'Review requested':'Different route'}</p>}
        <p>Design v{item.version} · Process v{item.processVersion} · Blueprint v{item.revision} · {item.step} · {new Date(item.time).toLocaleString()}</p>
        <p>Expected · {item.expected}<br/>Simulated · {item.result}</p>
        {prior && <p>Retest of trial {history.length-history.indexOf(prior)} · {prior.percent}% → {item.percent}% · {prior.result} → {item.result}</p>}
        <p>{item.owner} · {item.feedback}</p>
        {ready && <button type="button" disabled={busy || !!feedback || !!action} onClick={()=>reset(item.expected,item)}>Retest this case</button>}
        <button type="button" onClick={()=>downloadText('invoice-expectation.json',portableTrial(item))}>Export expectation only</button>
      </details>
    })}
  </>
}
