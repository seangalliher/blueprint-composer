import { SampleRecovery } from './SampleRecovery'
import { useState } from 'react'
import { generateExamples, type Examples } from '../domain/invoice-examples'
import { unusedSeed, type SampleReview } from '../domain/company-examples'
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
  const blocked=review?.unavailable.includes(examples.config.seed)
  const next=review && (blocked || review.conflicts.length) &&
    unusedSeed(examples.config.seed,[...review.unavailable,...review.saved.map(r=>r.config.seed)])
  const preview=next ? generateExamples({...examples.config,seed:next}) : undefined
  return <section aria-label="Company samples">
    <button className="button button-secondary" disabled={busy} onClick={()=>void check()}>Review company samples</button>
    {review && <>
      <p><strong>{review.label} · Local rehearsal</strong> · Blueprint v{target.revision}<br/>
        {examples.config.specialty} · Seed {examples.config.seed} · Six cases. No connection to Dynamics 365.</p>
      {review.unavailable.length>0 && <p role="status">Could not verify saved samples for seeds {review.unavailable.join(', ')}. These records remain untouched. Check your workspace backup or use a different seed.</p>}
      {!blocked && !review.existing && <p>{review.added} new records including the vendor, orders, receipts, invoices and sample note.</p>}
      {review.existing && review.conflicts.length>0 && <p>
        Saved · {review.existing.config.specialty} · {review.existing.config.region} · {review.existing.config.scale}<br/>
        Proposed · {examples.config.specialty} · {examples.config.region} · {examples.config.scale}<br/>
        Your saved cases are unchanged.
      </p>}
      {blocked || review.conflicts.length>0 ? <>
      {!blocked && <details>
        <summary>{review.conflicts.length} conflicting records · {review.unchanged} unchanged. Choose another seed.</summary>
        <p>Saved → Proposed</p>
        {review.differences.map(({scenario,ids,changes})=><section key={scenario}>
          <strong>{scenario}</strong>
          <ul>{changes.map(change=><li key={change}>{change}</li>)}</ul>
          <small>{ids.join(', ')}</small>
        </section>)}
      </details>}
      {preview && <p>Keep the proposed settings with new IDs. The new unit price will be {preview.currency} {(preview.rows[0].order.unitMinor/100).toFixed(2)}. Review before saving.<br/>
        <button className="button button-secondary" disabled={busy} onClick={()=>load(preview)}>Preview seed {next}</button>
      </p>}
      </> : review.existing ?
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
