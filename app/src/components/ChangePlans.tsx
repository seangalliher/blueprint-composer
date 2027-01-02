import { InvoiceRuleExchange } from './InvoiceRuleExchange'
import { InvoiceSimulation } from './InvoiceSimulation'
import { useState } from 'react'
import { processComparison, type ProcessScope } from '../domain/operating-history'
import { ImpactOrigin } from './OperatingImpact'
import { OperatingHistory } from './OperatingHistory'
import { ArrowRight, CopyPlus } from 'lucide-react'
import { DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS as rates } from '../domain/credit-simulation'
import { estimateComparison, compareChanges, selectedBaseline, singleRoleReview, stepRoleKey, validValue, type ChangeView, type CompanyChange, type PlanCommand, type ReviewSource } from '../domain/company-change'
import { requestJson } from '../ui/workbench'
import { Modal } from '../ui/Controls'
import './ChangePlans.css'

type State = { data: ChangeView; plan?: CompanyChange }
type Send = (input: PlanCommand) => void

type Step = {id:string; label:string; workload:{cases:number;visits:number;total:number}}
type Origin = {process:string; review:ReviewSource}

export function ChangePlans({ company, origin, scope, edit, step }: {
  company:string
  origin?:Origin
  scope?:ProcessScope
  step?:Step
  edit?:(step?:string)=>void
}) {
  const [state, set] = useState<State>()
  const [open, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [history, browse] = useState(false)
  const [dirty, mark] = useState(false)
  function startComparison() {
    browse(true)
    void load()
  }
  async function load(input?: PlanCommand) {
    if (busy) return
    show(true)
    wait(true)
    warn('')
    try {
      const data=await requestJson<ChangeView>('/api/company-changes/'+company,
        input ? {method:'POST',body:JSON.stringify(input)} : undefined)
      if(scope && !processComparison(data,scope)) {
        set(undefined)
        warn('This process changed. Refresh the company and select its current revision.')
        return
      }
      const existing=origin && data.plans.find(p=>p.origin?.reference===origin.review.reference &&
        p.origin.previous===origin.review.previous)
      if(existing && origin && (existing.origin?.stage!==origin.review.stage ||
        existing.origin.result!==origin.review.result || existing.origin.revision!==origin.review.revision ||
        !existing.copies.some(copy=>copy.source===origin.process)))throw Error()
      if(input?.action==='history' || (input?.action==='copy' && input.impact)) browse(false)
      const plan = !input ? existing : input.action==='history' ? data.plans[0] :
        input.action==='copy' ? existing ?? data.plans[0] :
        input.action!=='discard' ? data.plans.find(p=>p.id===input.id) : undefined
      set({data,plan})
      mark(false)
    } catch {
      warn(input?.action==='review' && state?.plan?.impact ? 'Could not confirm the plan and its evidence. Check Operating history for a corrected review or changed reporting coverage.' :
        input?.action==='copy' && input.impact ? 'Could not confirm this impact review. Reopen Change plans to check for a correction or an existing plan.' :
        input?.action==='history' ? 'Could not confirm the report or its design. Reopen Change plans to check for corrections or an existing draft.' :
        origin ? 'Could not confirm this plan. Reopen the company model to check the latest decision and saved plans.' :
        'Could not confirm the plan. Reopen Change plans to check the latest saved version before trying again.')
    } finally { wait(false) }
  }
  function leave(exit=false) {
    if (busy || (dirty && !confirm('Discard unsaved edits to this plan?'))) return
    mark(false)
    warn('')
    browse(false)
    if(exit) { show(false); set(undefined) }
    else if(state) set({data:state.data})
  }
  return <>
    {scope && !origin && <button type="button" onClick={startComparison}>Compare with operations</button>}
    {step ? <button type="button" className="desk-add" onClick={()=>load()}>Improve this step <ArrowRight/></button> :
      <button type="button" onClick={()=>load()}><CopyPlus/>{origin?'Plan this change':'Change plans'}</button>}
    {open && <Modal title={step?.label ?? 'Change plans'} titleId="change-plans" className={step?'change-plans cp-step':'change-plans'} onClose={()=>leave(true)}>
      <div className="cp-body">
        {busy && <p role="status">Checking saved designs…</p>}
        {error && <p role="alert">{error}</p>}
        {state && <fieldset disabled={busy || !!error}>
          <legend>{state.data.source.name} · Local design only</legend>
          {!origin && !state.plan && !history && <button className="button button-secondary" onClick={()=>browse(true)}>Operating history</button>}
          {history ? <OperatingHistory propose={load} openPlan={id=>{
            const plan=state.data.plans.find(p=>p.id===id)
            if(plan){browse(false);set({data:state.data,plan})}
          }} scope={scope} edit={edit && !busy ? step=>{leave(true);edit(step)} : undefined} data={state.data} saved={data=>set({data})} mark={mark} wait={wait} busy={busy} back={()=>leave()}/> :
          state.plan ? <Compare key={state.plan.id+':'+state.plan.version} data={state.data} plan={state.plan}
            step={step} roleKey={step && scope ? stepRoleKey(scope.source,scope.blueprint,step.id) : undefined}
            back={()=>leave(!!origin)} fromReview={!!origin} mark={mark} send={load}/> :
            <Choose mark={mark} step={step} scope={scope} origin={origin} data={state.data} send={load} select={plan=>set({...state,plan})}/>}
        </fieldset>}
      </div>
    </Modal>}
  </>
}

function RolePreview({step,source,role,change,invalid}:{
  step:Step;source:string;role:string;change:(value:string)=>void;invalid?:boolean
}){
  const {cases,visits,total}=step.workload
  const next=role.trim()
  const repeat=visits-cases
  return <>
    <p>Current responsibility · {source || 'Unassigned'}</p>
    <label>Proposed role
      <input value={role} maxLength={600} aria-invalid={invalid} onChange={e=>change(e.target.value)}/>
    </label>
    <section className="cp-replay" aria-label="Role change preview">
      <strong>{cases} of {total} reported cases reached this step</strong>
      <p>{visits} {visits===1?'visit':'visits'}{repeat>0 && ' including '+repeat+(repeat===1?' repeat':' repeats')}</p>
      {next && next!==source.trim() && <p><strong>{next}</strong> would be responsible for {visits===1?'this visit':'these visits'}.</p>}
      <small>Assumes the same routing. The effect on wait times is unknown.</small>
    </section>
  </>
}

function Choose({data,send,select,origin,scope,step,mark}:{mark:(dirty:boolean)=>void;step?:Step;scope?:ProcessScope;data:ChangeView;send:Send;select:(plan:CompanyChange)=>void;origin?:Origin}) {
  const focus=scope?.source ?? origin?.process
  const selected=data.source.processes.find(p=>p.source===focus)
  const plans=scope?data.plans.filter(plan=>plan.baseline.source===scope.company && plan.baseline.processes.some(p=>p.source===focus)):data.plans
  const [name,rename]=useState(selected?('Improve '+selected.name).slice(0,160):'')
  const [ids,pick]=useState<string[]>(focus?[focus]:[])
  const [owner,assign]=useState('')
  const [start,from]=useState('')
  const [end,until]=useState('')
  const schedule=owner || start || end ? {owner,start,end} : undefined
  const [policy,choose]=useState<'local'|'inherit'>()
  const [role,assignRole]=useState('')
  if(step && selected && origin && scope){
    const source=selected.fields.find(f=>f.key===stepRoleKey(scope.source,scope.blueprint,step.id))
    if(!source)return <p role="alert">This step is no longer in the design. Refresh the company.</p>
    if(data.plans.length>=30)return <p>Discard an unused plan to make room for another.</p>
    return <>
      <div className="cp-actions">
        <button className="button button-primary" disabled={!role.trim() || role.trim()===source.value.trim()}
          onClick={()=>send({action:'copy',review:origin.review,name,processes:[scope.source],policy:'inherit',
            fingerprint:data.fingerprint,assignment:{step:step.id,value:role.trim()}})}>Save proposal</button>
      </div>
      <h3>Who should handle this step?</h3>
      <RolePreview step={step} source={source.value} role={role} change={value=>{assignRole(value);mark(!!value.trim())}}/>
      <p>{selected.name} · Blueprint v{scope.revision} · Goals v{origin.review.revision}</p>
      <p>The operating workflow stays unchanged.</p>
    </>
  }
  return <>
    {!origin && plans.length>0 && <div className="cp-list">
      <h3>Saved plans</h3>
      {plans.map(p=><button className="button button-secondary" key={p.id} onClick={()=>select(p)}>
        {p.name} · v{p.version}{scope && p.baseline.processes.length>1 && ' · Opens all '+p.baseline.processes.length+' processes'} · {p.fingerprint!==data.fingerprint?'Source changed':p.reviewedBy?'Reviewed':'Draft'}
      </button>)}
    </div>}
    <h3>{focus?'Plan a process improvement':'Try a different company design'}</h3>
    {scope?<p>Compare a proposal for {selected?.name} with the saved design. The current company and its workflows stay unchanged.</p>:
      origin?<p>Compare a proposed change to {selected?.name} with the current design. This local plan links to your decision. Cases and review notes stay in the journal.</p>:
      <p>Compare a venture or acquisition without changing the original company. Copies include selected design fields and estimates. Connections, access and operating records stay behind.</p>}
    {focus && !selected ? <p role="alert">The selected process is no longer available. Reopen the company model.</p> :
      !data.source.processes.length ? <p>Assign a process to this company first.</p> :
      data.plans.length>=30 ? <p>Discard an unused plan to make room for another.</p> : <>
      <label>{focus?'Change plan name':'Proposed company name'}<input maxLength={160} value={name} onChange={e=>rename(e.target.value)}/></label>
      <details><summary>Plan owner and dates (optional)</summary>
        <label>Plan owner role<input value={owner} maxLength={160} onChange={e=>assign(e.target.value)}/></label>
        <label>Planned start<input type="date" value={start} onChange={e=>from(e.target.value)}/></label>
        <label>Planned end<input type="date" min={start} value={end} onChange={e=>until(e.target.value)}/></label>
        {schedule && (!owner.trim() || !start || !end || end<start) && <p>Enter the owner and both dates in order, or leave all three blank.</p>}
      </details>
      {scope?<p>Process v{selected?.version} · Blueprint v{selected?.revision}</p>:
        origin?<p>Blueprint v{selected?.revision} · Company goals v{origin.review.revision}</p>:<h4>Processes to copy</h4>}
      {!focus && data.source.processes.map(p=><label key={p.source} className="cp-check">
        <input type="checkbox" checked={ids.includes(p.source)}
          onChange={e=>pick(e.target.checked?[...ids,p.source]:ids.filter(id=>id!==p.source))}/>
        {p.name} · Blueprint v{p.revision}
      </label>)}
      <label>How should policies change?
        <select value={policy ?? ''} onChange={e=>choose(e.target.value as 'local'|'inherit')}>
          <option value="" disabled>Choose a policy approach</option>
          <option value="inherit">Follow reviewed source updates</option>
          <option value="local">Keep current policy and tolerance as local exceptions</option>
        </select>
      </label>
      {ids.length>100 && <p>Select up to 100 processes.</p>}
      <button className="button button-primary" disabled={!!schedule && (!owner.trim() || !start || !end || end<start) || !name.trim() || !policy || !ids.length || ids.length>100}
        onClick={()=>policy && send({action:'copy',review:origin?.review,schedule,name,processes:ids,policy,fingerprint:data.fingerprint})}>Create comparison</button>
    </>}
  </>
}

function Compare({plan,data,back,mark,send,fromReview,roleKey,step}:{step?:Step;roleKey?:string;fromReview:boolean;plan:CompanyChange;data:ChangeView;back:()=>void;mark:(dirty:boolean)=>void;send:Send}) {
  const [edits,write]=useState(plan.edits)
  const [owner,sign]=useState('')
  const [accepted,accept]=useState(false)
  const [only,filter]=useState(!!roleKey && !!plan.edits.length)
  const stale=plan.fingerprint!==data.fingerprint
  const ids=plan.copies.map(c=>c.source)
  const missing=ids.some(id=>!data.source.processes.some(p=>p.source===id))
  const latest=missing ? plan.baseline : selectedBaseline(data.source,ids)
  const rows=compareChanges(plan.baseline,latest,edits)
  const invalid=rows.some(r=>r.local && (r.latest===undefined || !validValue(r,r.proposed ?? '')))
  const dirty=JSON.stringify(edits)!==JSON.stringify(plan.edits)
  const ref={id:plan.id,version:plan.version,fingerprint:data.fingerprint}
  function update(next:CompanyChange['edits']) {
    write(next)
    mark(JSON.stringify(next)!==JSON.stringify(plan.edits))
    accept(false)
  }
  const [full,showAll]=useState(false)
  const role=roleKey && !stale && !missing && rows.find(r=>r.key===roleKey)
  if(role && step && !full){
    const other=edits.filter(e=>e.key!==role.key)
    const source=role.latest ?? ''
    const review=!dirty && !plan.reviewedBy && singleRoleReview(plan,role.key)
    return <>
      <div className="cp-actions">
        {dirty ? <>
          <button className="button button-secondary" onClick={()=>update(plan.edits)}>Undo edits</button>
          <button className="button button-primary" disabled={invalid}
            onClick={()=>send({...ref,action:'save',name:plan.name,edits})}>Save proposal</button>
        </> : review ?
          <button className="button button-primary" disabled={!owner.trim() || invalid}
            onClick={()=>send({...ref,action:'review',owner})}>Record owner review</button> :
          <button className="button button-primary" onClick={()=>showAll(true)}>Review full plan</button>}
      </div>
      <h3>Who should handle this step?</h3>
      <p>{plan.name} · Proposal v{plan.version}{dirty?' · Unsaved changes':' · Saved'}</p>
      <RolePreview step={step} source={source} invalid={invalid} role={role.proposed ?? ''} change={value=>{
        update(value===source?other:[...other,{key:role.key,value}])
      }}/>
      {review && <label>Review owner<input value={owner} maxLength={160} onChange={e=>sign(e.target.value)}/></label>}
      <p>{plan.reviewedBy ? dirty?'Saving changes clears the previous owner review.':'Review recorded by '+plan.reviewedBy :
        review?'This is the only change. Recording a review leaves the operating workflow unchanged.' :
          'Review the proposed changes before recording a decision. The operating workflow stays unchanged.'}</p>
      {review && <button className="button button-secondary" onClick={()=>showAll(true)}>Review full plan</button>}
    </>
  }
  const shown=rows.filter(r=>!only || r.local || r.changed)
  return <>
    <div className="cp-actions">
      <button className="button button-secondary" onClick={back}>{roleKey?'Back to case':fromReview?'Back to outcome':'All plans'}</button>
      <button className="button button-secondary" disabled={!dirty} onClick={()=>update(plan.edits)}>Undo edits</button>
      <button className="button button-secondary" onClick={()=>{if(confirm('Discard this saved plan and all its edits?')) send({action:'discard',id:plan.id,version:plan.version})}}>Discard plan</button>
    </div>
    <h3>{plan.name} · v{plan.version}{dirty?' · Unsaved changes':''}</h3>
    {plan.reported && <div>
      <strong>Responsibilities from {plan.reported.date} · Process v{plan.reported.version} · Blueprint v{plan.reported.revision}</strong>
      <p>Reported {plan.reported.recorded.slice(0,10)} UTC · Evidence through {plan.reported.cutoff} UTC.
        {' '}Compare the proposed roles with the current design. Workflow links and operating records stay unchanged.</p>
      {plan.reported.skipped>0 && <p role="status">Skipped {plan.reported.skipped} missing, renamed or incompatible assignments. Review the current roles below.</p>}
    </div>}
    {plan.impact && <ImpactOrigin source={plan.impact} data={data}/>}
    {plan.origin && <p>Original decision · Explore a change · Company goals v{plan.origin.revision} · {plan.origin.recorded.slice(0,10)} · {plan.origin.simulation?'Simulation':'Operator report'}{plan.origin.contextual?' · Context only':''}</p>}
    <p>{stale?'Source changed. Review the previous and latest values before updating the plan.':dirty?'Draft':plan.reviewedBy?'Review recorded by '+plan.reviewedBy:'Draft'} {plan.rebaseOwner && 'Source update reviewed by '+plan.rebaseOwner+'.'}</p>
    {plan.schedule && <p>{plan.schedule.owner} · Planned {plan.schedule.start} to {plan.schedule.end}</p>}
    {missing ? <p role="alert">A copied process is no longer in the source. Start a new comparison.</p> : <>
      <details><summary>Source revisions and estimates</summary>
        <p>Structure v{plan.baseline.structureVersion ?? 0} → v{latest.structureVersion ?? 0} · Latest effective date {latest.effective ?? 'unavailable'}</p>
        <p>Company design v{plan.baseline.designVersion ?? 0} → v{latest.designVersion ?? 0}</p>
        {plan.copies.map(copy=>{
          const p=latest.processes.find(item=>item.source===copy.source)!
          return <p key={copy.id}>{p.name} · Original process v{copy.version}, blueprint v{copy.revision} · Latest process v{p.version}, blueprint v{p.revision}</p>
        })}
        <p>Normal case estimate using illustrative rates dated {rates.pricingDate} · USD {rates.creditPriceUsd} per credit and USD {rates.humanHourlyRateUsd} per human hour. The estimate excludes other expenses and uses no observed results.</p>
      </details>
      <label className="cp-check"><input type="checkbox" checked={only} onChange={e=>filter(e.target.checked)}/>Changes and exceptions only</label>
      <div className="cp-table">
        <div className="cp-header"><strong>Source · {data.source.name}</strong><strong>Proposed · {plan.name}</strong></div>
        {shown.length===0 && <p>No differences to show.</p>}
        {shown.map((r,i)=>{
          const other=edits.filter(e=>e.key!==r.key)
          return <div key={r.key}>
            {shown[i-1]?.groupId!==r.groupId && <h4>{r.group}
              {r.groupId!=='company' && <small>Estimated cost per normal case · Source {estimateComparison(rows.filter(x=>x.groupId===r.groupId),'latest')} → Proposed {estimateComparison(rows.filter(x=>x.groupId===r.groupId),'proposed')}</small>}
            </h4>}
            <div className="cp-row" data-local={r.local}>
              <div><strong>{r.label}</strong>
                {r.local && <small className="cp-local">Local exception</small>}
                {r.changed && <small>Previous · {r.before || 'Not set'}</small>}
                <small>Source · {r.latest===undefined?'Removed':r.latest || 'Not set'}</small>
              </div>
              <div>
                {r.local ? <input value={r.proposed} maxLength={600} aria-label={'Proposed '+r.label}
                  aria-invalid={r.latest===undefined || !validValue(r,r.proposed ?? '')}
                  onChange={e=>update(edits.map(x=>x.key===r.key?{...x,value:e.target.value}:x))}/> :
                  <span>{r.proposed || 'Not set'}</span>}
                {(r.local || r.latest!==undefined) && <button className="button button-secondary" aria-label={(r.local?'Reset ':'Customize ')+r.label}
                  onClick={()=>update(r.local?other:[...other,{key:r.key,value:r.latest ?? ''}])}>
                  {r.local?'Reset':'Customize'}</button>}
              </div>
            </div>
            {r.key==='tolerance' && r.local && <InvoiceSimulation source={r.before} draft={r.proposed} stale={stale}/>}
          </div>
        })}
      </div>
      {!stale && (roleKey?shown:rows).filter(r=>r.key==='tolerance').map(r=>
        <InvoiceRuleExchange key={JSON.stringify([plan.id,plan.version,data.fingerprint])}
          plan={plan} data={data} dirty={dirty} baseline={r.latest ?? ''} current={r.proposed ?? ''}
          apply={value=>update([...edits.filter(e=>e.key!=='tolerance'),{key:'tolerance',value}])}/>)}
      {invalid && <p role="alert">Fill in local values, use numbers for estimates and targets, and reset any removed fields.</p>}
      {(stale || !dirty) && <label>Review owner<input value={owner} maxLength={160} onChange={e=>{sign(e.target.value);accept(false)}}/></label>}
      {stale && <label className="cp-check"><input type="checkbox" checked={accepted} onChange={e=>accept(e.target.checked)}/>The owner reviewed source changes and local exceptions.</label>}
      <p>This records a local review only. It cannot approve transactions, create a company or deploy workflows.</p>
      {dirty || stale ? <button className="button button-primary" disabled={invalid || (stale && (!owner.trim() || !accepted))}
        onClick={()=>send({...ref,action:'save',name:plan.name,edits,...(stale?{rebaseOwner:owner}:{})})}>{stale?'Adopt reviewed changes':'Save exceptions'}</button> :
        <button className="button button-secondary" disabled={!owner.trim() || !!plan.reviewedBy} onClick={()=>send({...ref,action:'review',owner})}>Record owner review</button>}
    </>}
  </>
}
