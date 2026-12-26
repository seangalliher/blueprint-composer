import { useMemo, useState } from 'react'
import { collectionReview, inspectReview } from '../domain/collection-review'
import type { Blueprint } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import type { ManagedProcess } from '../domain/process-catalog'

export function CollectionReview({process,blueprint,collection,reviewer}:{
  process:ManagedProcess; blueprint:Blueprint; collection:Collection; reviewer?:string
}) {
  const plan=useMemo(()=>collectionReview(process,blueprint,collection),[process,blueprint,collection])
  const [index,select]=useState(0)
  const [open,expand]=useState(false)
  return <div className="pf-approvals pf-case-review">
    <details onToggle={event=>expand(event.currentTarget.open)}>
      <summary>Try a collection case in Studio</summary>
      {open && (plan ? <>
        <p>Prepare a synthetic case locally for the standard manual review workflow.</p>
        <div className="pf-case-columns">
        <label>Invoice example
          <select value={index} onChange={e=>select(Number(e.target.value))}>
            {plan.examples.map((row,i)=><option key={i} value={i}>{i+1} · {row.name}</option>)}
          </select>
        </label>
        <div><strong>Blueprint v{blueprint.version}</strong> · Agent {plan.agent}<br/>Human review by {reviewer ?? plan.reviewer}</div>
        </div>
        {plan.examples[index]?.input ? <CaseInput key={index} input={plan.examples[index].input!}
          expected={plan.examples[index].expected} label={plan.inputName}/> :
          <p role="alert">The expected result conflicts with the quantities. Review the collection before testing.</p>}
      </> : <p>Check the collection step links and the manual workflow design before preparing a case.</p>)}
    </details>
  </div>
}

function CaseInput({input,expected,label}:{input:string;expected:string;label:string}) {
  const [text,change]=useState('')
  const [message,say]=useState('')
  const result=inspectReview(text)
  async function copy() {
    try {
      await navigator.clipboard.writeText(input)
      say('Copied case details.')
    } catch { say('Select the case details above and copy them manually.') }
  }
  return <div className="pf-case-columns">
    <section><strong>1 · Prepare the input</strong>
    <p>Paste into <strong>{label}</strong> for this version in your Studio sandbox. A run can use credits.</p>
    <textarea aria-label="Synthetic case details" readOnly rows={4} value={input} onFocus={e=>e.target.select()}/>
    <div className="pf-tools"><button type="button" onClick={()=>void copy()}>Copy case details</button>
    <span role="status">{message}</span></div>
    <p>Expect a question about missing evidence. The decision stays with a person.</p></section>
    <section><strong>2 · Check the answer</strong><p>{expected}</p>
    <label>Agent structured output (optional)
      <textarea value={text} rows={4} spellCheck={false} autoComplete="off"
        placeholder="Paste only the synthetic structuredOutput JSON" onChange={e=>change(e.target.value)}/>
    </label>
    <small>Closing this section or switching cases clears your answer.</small>
    {text && <div role="status">{result ? <>
      <strong>Review format matches · Human review required · No execution claimed</strong>
      <p>{result.reviewBrief}</p>
      <p>Missing facts · {result.missingFacts.join(' · ') || 'None listed. Check for omissions.'}</p>
      <small>Check the quantities yourself. This cannot verify the run or the accuracy of the brief.</small>
    </> : 'Check the JSON and review flags. Use only the structured output, up to 16,000 characters. Human review must be required and executionState must be not-executed.'}</div>}
    {text && <button type="button" onClick={()=>change('')}>Clear answer</button>}
    </section>
  </div>
}
