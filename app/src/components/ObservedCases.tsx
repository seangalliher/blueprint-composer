import { useState } from 'react'
import { assessClues, syntheticSearch } from '../domain/search-clues'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import { caseObservations, sampleObservations, reviewExample } from '../domain/case-observations'

function SearchClues(){
  const [access,allow]=useState(true)
  const {scope,reply}=syntheticSearch()
  const clues=assessClues(scope,{...scope,sourceAllowed:access},reply)
  return <details onToggle={event=>{if(!event.currentTarget.open)allow(true)}}>
    <summary>Could a search explain the gap?</summary>
    <p>Synthetic Work IQ example · One sample Finance procedure. No connected search.</p>
    <label><input type="checkbox" checked={access} onChange={e=>allow(e.target.checked)}/> Reader can open the procedure</label>
    <div role="status">
      {clues?.question ? <>
        <p>{clues.hits} excerpts · {clues.sources} document. The procedure asks for a review before drafting a note. It cannot tell us whether anyone reviewed this invoice.</p>
        <p><strong>Ask the owner</strong> · {clues.question}</p>
      </> : <p>Source unavailable. Leave the handoff unresolved.</p>}
    </div>
    <p>The search adds no events. Only case records can establish what ran.</p>
  </details>
}

export function ObservedCases({company,p,b,sample}:{company:string;p:ManagedProcess;b:Blueprint;sample:boolean}) {
  const [text,change]=useState('')
  const [selected,pick]=useState(0)
  const [data,report]=useState<ReturnType<typeof caseObservations>|null>()
  const [lesson,teach]=useState<boolean>()
  function reset(value:string) {change(value);report(undefined);pick(0);teach(undefined)}
  function example(owner:boolean) {
    const trace=reviewExample(company,p,b,owner)
    review(JSON.stringify(trace ?? sampleObservations(company,p,b),null,2))
    if(trace)teach(owner)
  }
  function review(value:string) {
    reset(value)
    try{report(caseObservations(JSON.parse(value),company,p,b))}catch{report(null)}
  }
  const path=data?.paths[selected]
  return <details onToggle={e=>{if(!e.currentTarget.open)reset('')}}>
    <summary>Trace invoices across ERP and Studio</summary>
    <p>Two invoices can share a batch. Follow each by its company and invoice alias. A repeated message can look like extra work.</p>
    <button className="button button-secondary" onClick={()=>example(false)}>
      Try a shared batch
    </button>
    {lesson!==undefined && <aside>
      <p>In this example a scheduled morning batch checks two invoices. Only one check is visible for B.
        Two search hits could describe the same invoice. Neither tells us how often this happens or what it costs.</p>
      {selected===0 ? <>
        <p>{lesson ? 'The AP owner reports reviewing A outside Studio. This explains the gap. It does not independently prove approval.' :
          'Invoice A jumps from preparation to a draft. Was the review skipped, or is the record incomplete?'}</p>
        {!lesson && <SearchClues/>}
        <button className="button button-secondary" onClick={()=>example(!lesson)}>
          {lesson?'Hide the owner’s account':'Include the owner’s account'}
        </button>
      </> : <p>Limited access leaves B unresolved. Do not use A’s review to fill in B.</p>}
    </aside>}
    {!sample && <>
      <p>Paste only approved, anonymous event data. Use the sample format. For reported events, set kind to reported and use the exact published workflow URL and service revision. Times need a UTC offset. Closing this section clears the input.</p>
      <textarea aria-label="Invoice event JSON" rows={4} style={{width:'100%'}} maxLength={200000}
        value={text} onChange={e=>reset(e.target.value)}/>
      <button className="button button-secondary" disabled={!text} onClick={()=>review(text)}>Trace events locally</button>
    </>}
    {text && <button className="button button-secondary" onClick={()=>reset('')}>Clear events</button>}
    {data===null && <p role="alert">Check event IDs, invoice aliases, times, retry links and the selected company, process and deployment revision.</p>}
    {data && path && <>
      <p role="status">{data.kind==='synthetic'?'Synthetic batch':'Reported events · Not independently verified'} · {data.paths.length} invoices
        {' · '}Duplicate deliveries ignored · {data.duplicates} · Other company events excluded · {data.excluded}</p>
      <label>Invoice alias<select value={selected} onChange={e=>pick(Number(e.target.value))}>
        {data.paths.map((p,i)=><option key={p.invoice} value={i}>{p.invoice}</option>)}
      </select></label>
      <p>Retries · {path.retries} · Distinct paths without detected gaps across this sample · {data.variants}</p>
      {path.gaps.map(g=><p key={g}>{g}</p>)}
      <ol>{path.rows.map(row=><li key={row.source+'/'+row.id}>
        <strong>{row.label}</strong> · {row.source}{row.retryOf?' · Retry':''}
        <div>{row.at.replace('T',' ').replace('Z',' UTC')}{row.batch?' · Batch '+row.batch:''}</div>
      </li>)}</ol>
      <small>Equal times do not establish order. Ask the owner about work outside the systems. A sample cannot establish frequency or savings. Nothing is saved.</small>
    </>}
  </details>
}
