import { SampleRecovery } from './SampleRecovery'
import { useState } from 'react'
import { generateExamples, type Examples } from '../domain/invoice-examples'
import type { SampleReview } from '../domain/company-examples'
import { requestJson } from '../ui/workbench'

type Target = {company:string,process:string,processVersion:number,blueprint:string,revision:number}

export function CompanyExamples({target,examples,load}:{
  target:Target
  examples:Examples
  load:(next:Examples)=>void
}) {
  const [review,show]=useState<SampleReview>()
  const [busy,wait]=useState(false)
  const [message,say]=useState('')
  async function check(confirmCompanyVersion?:number){
    wait(true)
    say('')
    try {
      const result=await requestJson<SampleReview>('/api/company-invoice-samples',{
        method:'POST',body:JSON.stringify({...target,pack:JSON.stringify(examples),confirmCompanyVersion}),
      })
      show(result)
      if(confirmCompanyVersion) say('Saved locally. Reopen this company’s samples to use them again.')
    } catch {
      show(undefined)
      say('Could not verify the company and pack. Reopen Compare and try again.')
    } finally { wait(false) }
  }
  return <section aria-label="Company samples">
    <button className="button button-secondary" disabled={busy} onClick={()=>void check()}>Review company samples</button>
    {review && <>
      <p><strong>{review.label} · Local rehearsal</strong> · Blueprint v{target.revision}<br/>
        {examples.config.specialty} · Seed {examples.config.seed} · Six cases. No connection to Dynamics 365.</p>
      {!review.existing && <p>{review.added} new records including the vendor, orders, receipts, invoices and sample note.</p>}
      {review.existing && review.conflicts.length>0 && <p>
        Saved · {review.existing.config.specialty} · {review.existing.config.region} · {review.existing.config.scale}<br/>
        Proposed · {examples.config.specialty} · {examples.config.region} · {examples.config.scale}<br/>
        Open the saved samples below or generate a pack with a different seed.
      </p>}
      {review.conflicts.length>0 ? <details>
        <summary>{review.conflicts.length} conflicting records · {review.unchanged} unchanged. Choose another seed.</summary>
        <p>{review.conflicts.join(', ')}</p>
      </details> : review.existing ?
        <p>Already saved · {review.existing.process===target.process ? 'Originally saved for blueprint v'+review.existing.revision : 'Saved from another process in this company'}. No duplicates added.</p> :
        <button disabled={busy} className="button button-primary" onClick={()=>void check(review.companyVersion)}>Save six cases for {review.label}</button>}
      {review.existing && !review.conflicts.length && <SampleRecovery pack={examples}/>}
      {review.saved.length>0 && <label>Open saved samples
        <select disabled={busy} value="" onChange={e=>{
          const item=review.saved.find(r=>String(r.config.seed)===e.target.value)
          if(item && item.format===examples.format) {
            load(generateExamples(item.config))
          }
        }}>
          <option value="">Choose a local pack</option>
          {review.saved.map(({config,format,time})=><option key={config.seed} value={config.seed} disabled={format!==examples.format}>
            {config.specialty} · {config.region} · {config.scale} · Seed {config.seed} · {time.slice(0,10)}
          </option>)}
        </select>
      </label>}
    </>}
    <p role="status">{message}</p>
  </section>
}
