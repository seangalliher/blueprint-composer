import { AgentTrial } from './AgentTrial'
import { ScheduleTrial } from './ScheduleTrial'
import { ScheduleCheck } from './ScheduleCheck'
import { PayablesEvents } from './PayablesEvents'
import { FinanceReplay } from './FinanceReplay'
import { useMemo } from 'react'
import type { Blueprint } from '../domain/contracts'
import { suggestStart } from '../domain/start-advice'
import { intervals, reconciliation } from '../domain/reconciliation'
import { companyCodes, decisions, starts, validStartCount, workflowStart, type WorkflowStart } from '../domain/workflow-start'

function blank(kind: string, caseKey: string): WorkflowStart | undefined {
  switch (kind) {
    case 'event': return { kind, caseKey, connector: '', event: '', filter: '' }
    case 'finance': return { kind, caseKey, category: '', event: '', company: '' }
    case 'schedule': return { kind, caseKey, frequency: '', zone: '', checkpoint: '' }
    case 'agent': return { kind, caseKey, caller: '', inputs: '', response: '' }
  }
}

const labels = {
  connector: 'Connector', category: 'Business event category', event: 'Event name',
  filter: 'Which records qualify?', company: 'Legal entity',
  frequency: 'When should it run?', zone: 'Time zone', checkpoint: 'How should it find missed work?',
  caller: 'Calling agent', inputs: 'Required inputs', response: 'Expected response',
  caseKey: 'Unique case key',
}

export function StartPlan({ model, plan, change }: { model: Blueprint; plan?: WorkflowStart; change: (next?: WorkflowStart) => void }) {
  function update(key: string, value: string) {
    if (!plan) return
    const next = {...plan}
    if (value.trim()) Reflect.set(next,key,value)
    else Reflect.deleteProperty(next,key)
    change(next)
  }
  const extra = plan ? decisions[plan.kind] : []
  const open = plan ? extra.filter(f => !Object.hasOwn(plan,f.key) || (f.numeric && !validStartCount(Reflect.get(plan,f.key)))).length : 0
  const advice = useMemo(() => suggestStart(model), [model])
  return <>
    <label>What starts this workflow?
      <select value={plan?.kind ?? 'manual'} onChange={e => change(blank(e.target.value, plan?.caseKey ?? ''))}>
        {Object.entries(starts).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {(!plan || advice.references.length>0) && <details key={plan?'review':'suggest'} className="start-advice">
      <summary>{plan?'Review start evidence':'Suggested start'} · {starts[advice.kind]}</summary>
      {plan && <p>Current proposal · {starts[plan.kind]}. Reviewing the source keeps your edits.</p>}
      <p>{advice.reason}</p>
      {advice.references.map((ref,index) => <small key={ref}><bdi>{ref}</bdi>
        {advice.excerpts?.[index] && <><br/><q><bdi>{advice.excerpts[index]}</bdi></q></>}
      </small>)}
      {!plan && advice.kind !== 'manual' && <button type="button" onClick={() => change(blank(advice.kind, ''))}>Draft this start</button>}
    </details>}
    {plan && <>
      {Object.entries(labels).map(([key, label]) => {
        if (plan.kind === 'schedule' && (key === 'filter' || key === 'company')) return null
        if (!Object.hasOwn(plan, key) || extra.some(f=>f.key===key)) return null
        return <label key={key}>{label}
          <input list={key==='frequency'?'start-intervals':undefined} value={String(Reflect.get(plan, key))} maxLength={160} required
            onChange={e => change({ ...plan, [key]: e.target.value })} />
        </label>
      })}
      {plan.kind === 'schedule' && <datalist id="start-intervals">{intervals.map(f=><option key={f} value={f}/>)}</datalist>}
      {plan.kind === 'schedule' && plan.company !== undefined && <>
        <label>Finance instance label
          <input required maxLength={160} value={plan.instance ?? ''} onChange={e=>change({...plan,instance:e.target.value})}/>
        </label>
        <label>Company scope
          <select aria-label="Company scope" value={plan.scope ?? ''} required
            onChange={e=>change({...plan,scope:(e.target.value || undefined) as typeof plan.scope})}>
            <option value="">Select scope</option>
            <option>One legal entity</option>
            <option>Named legal entities</option>
          </select>
        </label>
        <label>Legal entity
          <input required maxLength={160} value={plan.company} onChange={e=>change({...plan,company:e.target.value})}/>
        </label>
        <label>Which records qualify?
          <input required maxLength={160} value={plan.filter ?? ''} onChange={e=>change({...plan,filter:e.target.value})}/>
        </label>
        <small>{!companyCodes(plan.company,plan.scope) ? 'Select a scope and enter one company code or distinct codes separated by commas.' :
          'Review the checkpoint and eligibility rule for each company. Undo restores the previous edit.'}</small>
      </>}
      <details key={plan.kind} className="start-advice start-options">
        <summary>Operating decisions · {open ? open + ' open' : 'All recorded'}</summary>
        <small>Optional design choices. Blank fields remain undecided.</small>
        {extra.map(({key,label,options,numeric,hint})=>{
          const value = String(Reflect.get(plan,key) ?? '')
          const invalid = numeric && !!value && !validStartCount(value)
          return <label key={key}>{label}
            {options ? <select aria-label={label} value={value} onChange={e=>update(key,e.target.value)}>
              <option value="">Undecided</option>
              {options.map(o=><option key={o}>{o}</option>)}
            </select> : <input aria-label={label} value={value} placeholder={hint} maxLength={numeric?6:160}
              inputMode={numeric?'numeric':'text'} aria-invalid={invalid}
              onChange={e=>update(key,e.target.value)}/>}
            {invalid && <small>Enter a whole number from 1 to 999999.</small>}
          </label>
        })}
      </details>
      {plan.kind === 'agent' && <AgentTrial plan={plan}/>}
      {plan.kind === 'finance' && <details className="start-advice finance-replay">
        <summary>Rehearse sample invoice events</summary>
        <FinanceReplay key={JSON.stringify(plan)} plan={plan}/>
      </details>}
      {plan.kind === 'schedule' && <ScheduleTrial key={JSON.stringify([plan.frequency,plan.zone,plan.daylight,plan.batch])} plan={plan}/>}
      {plan.kind === 'schedule' && <ScheduleCheck key={JSON.stringify(plan)} plan={plan}/>}
      {plan.kind === 'finance' && <PayablesEvents plan={plan}/>}
      {plan.kind === 'finance' && <details className="start-advice finance-replay">
        <summary>No suitable event?</summary>
        <p>Check qualifying records every hour in UTC. This replaces the event draft and keeps the company, filter and case key. Adjust the timing and checkpoint before saving. Undo restores the draft.</p>
        <button type="button" onClick={()=>change(reconciliation(plan))}>Draft scheduled reconciliation</button>
        <p>For a supervised check, select Manual rehearsal above. That clears the start fields. Save your event design first to keep it as a revision.</p>
      </details>}
      <small className="start-guidance">
        <strong>Design only.</strong> Studio delivery is blocked. Shared blueprints include these fields.{' '}
        {plan.kind === 'finance' && 'Verify the instance, category, event and legal entity in Finance and Operations.'}
        {plan.kind === 'event' && 'Confirm the connector supports the event and filter.'}
        {plan.kind === 'schedule' && 'Consider empty runs, daylight saving changes and overlapping checks.'}
        {plan.kind === 'agent' && 'Check caller permissions and response time. A call cannot grant approval.'}
        {!workflowStart.safeParse(plan).success && ' Complete each start field before saving.'}
      </small>
    </>}
  </>
}
