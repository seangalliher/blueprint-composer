import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { SlidersHorizontal } from 'lucide-react'
import { Modal } from '../ui/Controls'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { attemptBudgets, cashRange, compareProcess, opportunities, inputs, illustrative, levers, type Assumptions } from '../domain/process-comparison'
import { ComparisonHistory } from './ComparisonHistory'
import { CaseWalk } from './CaseWalk'
import './WhatIf.css'

type Scope = {p:ManagedProcess;b:Blueprint;company:string;companyId?:string}
const money=(n:number)=>n.toLocaleString('en-US',{style:'currency',currency:'USD'})
const number=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:1})

export function WhatIf(scope:Scope) {
  const [open,show]=useState(false)
  return <>
    <button onClick={()=>show(true)}><SlidersHorizontal size={16}/>What if?</button>
    {open && createPortal(<Comparison {...scope} close={()=>show(false)}/>,document.body)}
  </>
}

export function Comparison({p,b,company,companyId,close,inspector}:Scope & (
  {close:()=>void;inspector?:never} | {inspector:HTMLElement|null;close?:never}
)) {
  const [after,pick]=useState(2)
  const id=useId()
  const [trace,view]=useState(false)
  const [visited,visit]=useState(false)
  const [a,set]=useState<Assumptions>(illustrative)
  const [edited,edit]=useState(new Set<keyof Assumptions>())
  const findings=opportunities(b)
  const invalid=(k:keyof Assumptions)=>!Number.isFinite(a[k])||a[k]<0||a[k]>inputs[k][2]||
    (k==='cases'&&(!Number.isInteger(a[k])||a[k]<1))
  const result=levers.some(invalid)?null:compareProcess(a)
  const max=Math.max(1,...(result?.options.map(o=>o.hours)??[]))
  function group(title:string,keys:(keyof Assumptions)[],initial=false){
    return <details open={initial}>
      <summary>{title}</summary>
      {keys.map(k=><label key={k}>
        <span>{inputs[k][0]}<small>{edited.has(k)?'Your estimate':'Example'}</small></span>
        <input type="number" aria-label={inputs[k][0]} aria-invalid={invalid(k)} min={k==='cases'?1:0} max={inputs[k][2]}
          step={k==='cases'?1:'any'} value={Number.isFinite(a[k])?a[k]:''}
          onChange={e=>{set({...a,[k]:e.target.valueAsNumber});edit(new Set(edited).add(k))}}/>
        {invalid(k)&&<small>Enter {k==='cases'?'a whole number from 1':'a value from 0'} to {inputs[k][2]}.</small>}
      </label>)}
    </details>
  }
  const controls=(
      <div className="wi-controls">
        {group('Current work',['cases','routine','share','work'],true)}
        {group('Earlier checks',['prevent','check','rules'])}
        {group('AI assistance',['eligible','success','review','price','fixed','setup'])}
        {group('Staff cost',['rate'])}
        <button className="wi-reset" onClick={()=>{set(illustrative);edit(new Set())}}>Reset examples</button>
      </div>
  )
  const slider=result && (
        <div className="wi-slider">
          <label htmlFor={id+'-cash'}>How much released time reduces spending? <strong>{a.cash}%</strong></label>
          <input id={id+'-cash'} type="range" min="0" max="100" value={a.cash} onChange={e=>{set({...a,cash:Number(e.target.value)});edit(new Set(edited).add('cash'))}}/>
          <small>{edited.has('cash')?'Your estimate':'Example'} · {cashRange(a)}</small>
        </div>
  )
  const content=<>
    <small>{company} · {p.name} · Blueprint v{b.version}</small>
    {close ? <h3>{p.outcome.description}</h3> : <h2>What changes each month?</h2>}
    <div className="wi-view">
      <button aria-pressed={!trace} onClick={()=>view(false)}>Monthly comparison</button>
      <button aria-pressed={trace} disabled={!result} onClick={()=>{visit(true);view(true)}}>Trace a case</button>
    </div>
    {visited&&<div hidden={!trace || !result}><CaseWalk b={b} a={result?a:illustrative}/></div>}
    <div hidden={trace && !!result}>
    {!close && result && <div className="wi-compare">
      <label>Compare today with
        <select value={after} onChange={e=>pick(Number(e.target.value))}>
          {result.options.map((option,i)=>i>0 && <option key={option.name} value={i}>{option.name}</option>)}
        </select>
      </label>
      <small>Monthly estimates · {edited.size?'Includes your assumptions':'Example assumptions'} · No measured results</small>
      <div className="wi-pair">
        {[result.options[0],result.options[after]].map((o,i)=><article key={o.name}>
          <strong>{i?'After':'Before'} · {o.name}</strong>
          <b>{number(o.hours)} h</b>
          <div className="wi-bar"><i style={{width:o.hours/max*100+'%'}}/></div>
          <span>{money(o.cost)} per case</span>
          <small>{money(o.spend)} recurring spend</small>
        </article>)}
      </div>
      <div className="wi-delta" role="status">
        <span>Staff capacity <b>{number(Math.abs(result.options[after].released))} h {result.options[after].released<0?'added work':'freed'}</b></span>
        <span>Monthly cash change <b>{money(result.options[after].savings)}</b></span>
      </div>
      <small>Positive means savings. Negative means extra spending. One-time setup is included in the annual figures below.</small>
    </div>}
    <p>Compare ways to handle exceptions. All figures start as examples. {companyId?'Save a scenario to keep your estimates.':'Sample changes last until you close this window.'}</p>
    {companyId&&<ComparisonHistory draft={{model:1,companyId,processId:p.id,processVersion:p.version,
      blueprintId:b.id,blueprintVersion:b.version,estimates:a,edited:[...edited]}}
      valid={!!result} restore={row=>{set(row.estimates);edit(new Set(row.edited))}}/>}
    <details className="wi-source">
      <summary>Explore this blueprint · {findings.length} step prompts</summary>
      <p>Based on step types and wording. Confirm these ideas with the process owner before estimating their effects.</p>
      {!findings.length&&<p>No matching steps. Locate the source of investigations before using this comparison.</p>}
      {findings.map(({n,kind,reason})=><div key={n.id}><strong>{kind} · {n.label}</strong><small>{n.lane}</small><p>{reason}</p></div>)}
    </details>
    <div className={close?'wi-grid':'wi-all-options'}>
      {!close && result && <h3>All options · First-year comparison</h3>}
      {close && controls}
      {!result?<p role="alert">Correct the highlighted assumptions to see the comparison.</p>:<div>
        <div className="wi-note" role="status">
          <strong>{money(result.incremental)} · first-year cash difference</strong>
          <div>{result.bestAI.name} versus {result.bestPlain.name}. {result.incremental>0?'AI leads on estimated cash.':result.incremental<0?'The option without AI costs less.':'The two options break even.'}</div>
          <small>{result.payback===null?'No monthly cash advantage for AI.':'AI setup recovered in '+number(result.payback)+' months.'} {a.cash===0?'Released time counts as capacity only.':''}</small>
        </div>
        {close && slider}
        <details className="wi-budget">
          <summary>What can we afford per AI attempt?</summary>
          <p>First-year break-even against {result.bestPlain.name}. Includes reviews, rejected briefs, monthly overhead and setup spread over 12 months.</p>
          {attemptBudgets(a).map(row=><p key={row.name}>
            <strong>{row.name}</strong> · {row.attempts===0?'No AI attempts planned.'
              : row.breakEven===null?'Even at zero cost per attempt, this option costs '+money(-row.monthly)+' more per month on average.'
              : row.breakEven===0?'Only breaks even at zero cost per attempt.'
              : (row.breakEven<0.01?'Less than $0.01':'About '+money(row.breakEven))+' per attempt at '+number(row.attempts)+' attempts per month.'}
          </p>)}
          <small>Use your own cost per attempt, including retries. Check the estimate against your provider’s rates.</small>
        </details>
        <h4>Monthly staff hours</h4>
        {result.options.map(o=><div className="wi-row" key={o.name}>
          <div><strong>{o.name}</strong><span>{number(o.hours)} h</span></div>
          <div className="wi-bar"><i style={{width:o.hours/max*100+'%'}}/></div>
          <small>{number(Math.abs(o.released))} h {o.released<0?'added':'released'} · {money(o.cost)} per case · {money(Math.abs(o.year))} {o.year<0?'extra cost':'saved'} in year one</small>
          <details><summary>Case breakdown</summary>
            <p>{number(o.prevented)} prevented investigations · {number(o.attempts)} briefs reviewed · {number(o.manual)} manual investigations. Added recurring spend of {money(o.spend)} per month.</p>
          </details>
        </div>)}
        <details><summary>How the estimates work</summary>
          <p>Required work includes controls and approvals. Earlier checks take time on every case. Only remaining investigations qualify for AI. People verify every brief and investigate rejected briefs in full.</p>
          <p>Cost per case includes staff time and recurring spend. First-year savings count only the convertible share of released time, charge all extra time, deduct 12 months of recurring costs and subtract AI setup once. Include any check setup in its monthly allowance. Payback compares monthly cash against the better option without AI.</p>
          <p>These scenarios assume consistent volume and unchanged final quality. Validate quality, wait time and controls separately. No measured results are used.</p>
        </details>
      </div>}
    </div>
    </div>
  </>
  if(close)return <Modal title="What if?" titleId={id} className="what-if" onClose={close} onKeyDown={e=>e.stopPropagation()}>{content}</Modal>
  return <section aria-label="Process simulation" className="what-if canvas-simulation">
    {inspector && createPortal(<div className="what-if wi-assumptions">
      <h3>Assumptions</h3>
      {controls}
      {slider}
    </div>,inspector)}
    {content}
  </section>
}
