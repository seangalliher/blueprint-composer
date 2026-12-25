import { useEffect, useState } from 'react'
import type { ComparisonInput, SavedComparison } from '../domain/saved-comparison'
import { compareProcess, inputs, levers, type Assumptions } from '../domain/process-comparison'
import { requestJson } from '../ui/workbench'

type Props={
  draft: Omit<ComparisonInput,'name'>
  valid: boolean
  restore: (row:SavedComparison)=>void
}

const usd=(amount:number)=>amount.toLocaleString('en-US',{style:'currency',currency:'USD'})

function Changes({row,draft}:{row:SavedComparison;draft:Assumptions}){
  const changed=levers.filter(key=>draft[key]!==row.estimates[key])
  if(!changed.length)return <small>Matches your current estimates.</small>
  const saved=compareProcess(row.estimates)
  const next=compareProcess(draft)
  const delta=next.incremental-saved.incremental
  const flipped=saved.bestAI.name!==next.bestAI.name||saved.bestPlain.name!==next.bestPlain.name
  return <details>
    <summary>Compare with current estimates · {changed.length} {changed.length===1?'change':'changes'}</summary>
    <p>Saved → Current</p>
    {changed.map(k=><div key={k}>{inputs[k][0]} · {row.estimates[k]} → {draft[k]}</div>)}
    <p>First-year value of adding AI · {usd(saved.incremental)} → {usd(next.incremental)}</p>
    <strong>{Math.abs(delta)<0.005?'Matches the saved value to the nearest cent':usd(Math.abs(delta))+(delta>0?' higher':' lower')+' than the saved estimate'}</strong>
    {flipped&&<small>The strongest options changed. Current comparison · {next.bestAI.name} versus {next.bestPlain.name}.</small>}
    {changed.includes('cases')&&<small>Monthly volume changed. Compare at equal volume to isolate the effect of a redesign.</small>}
    <small>These are projections. The difference includes all changes listed above.</small>
  </details>
}

export function ComparisonHistory({draft,valid,restore}:Props){
  const [history,replace]=useState<SavedComparison[]>()
  const [name,rename]=useState('')
  const [busy,lock]=useState(false)
  const [error,warn]=useState('')
  const [message,notify]=useState('')
  const [retry,refresh]=useState(0)
  const {companyId,processId}=draft

  useEffect(()=>{
    let active=true
    const path='/api/comparisons/'+encodeURIComponent(companyId)+'/'+encodeURIComponent(processId)
    void requestJson<SavedComparison[]>(path).then(rows=>{
      if(active)replace(rows)
    }).catch(()=>{if(active)warn('Could not open saved scenarios. Refresh the list or reopen the process.')})
    return ()=>{active=false}
  },[companyId,processId,retry])

  async function save(){
    if(busy||!valid||!name.trim()||!history)return
    lock(true)
    notify('')
    warn('')
    try{
      const saved=await requestJson<SavedComparison>('/api/comparisons',{
        method:'POST',body:JSON.stringify({...draft,name:name.trim()}),
      })
      replace([saved,...history])
      notify('Saved '+saved.name+' in this workspace.')
      rename('')
    }catch{
      warn('Save unconfirmed. Refresh the list before trying again. If the process changed, reopen it.')
    }finally{lock(false)}
  }

  return <details className="wi-history">
    <summary>Save or compare scenarios{history?' · '+history.length:''}</summary>
    <p>Save monthly estimates for this process. Individual case times stay in this window. Each save creates a separate copy.</p>
    <div className="wi-view">
      <label>Scenario name <input disabled={busy} value={name} maxLength={80}
        onChange={e=>rename(e.target.value)} placeholder="Example · More deliveries"/></label>
      <button disabled={!valid||!name.trim()||busy||!history||!!error} onClick={()=>void save()}>{busy?'Saving…':'Save scenario'}</button>
    </div>
    {error&&<div role="alert">{error} <button onClick={()=>{replace(undefined);warn('');refresh(r=>r+1)}}>Refresh list</button></div>}
    {message&&<p role="status">{message}</p>}
    {history?.map(row=>{
      const current=row.blueprintId===draft.blueprintId&&row.blueprintVersion===draft.blueprintVersion&&
        row.processVersion===draft.processVersion&&row.model===draft.model
      const {bestAI,bestPlain,incremental}=compareProcess(row.estimates)
      return <div key={row.id} className="wi-scenario">
        <strong>{row.name}</strong>
        <small>Process v{row.processVersion} · Blueprint v{row.blueprintVersion} · {new Date(row.savedAt).toLocaleString()}</small>
        <div>{bestAI.name} versus {bestPlain.name} · {usd(incremental)} first-year cash difference</div>
        <small>{row.estimates.cases} cases per month · {row.edited.length} of {levers.length} inputs edited · Estimate only</small>
        <details>
          <summary>Review assumptions</summary>
          {levers.map(k=><div key={k}>{inputs[k][0]} · {row.estimates[k]} ({row.edited.includes(k)?'Your estimate':'Example'})</div>)}
        </details>
        {current&&valid&&<Changes row={row} draft={draft.estimates}/>}
        {current?<button className="wi-reset" disabled={busy} onClick={()=>{
          restore(row)
          notify('Loaded '+row.name+'. The saved copy is unchanged.')
        }}>Load estimates from {row.name}</button>:<small>Earlier revision · Read only</small>}
      </div>
    })}
  </details>
}
