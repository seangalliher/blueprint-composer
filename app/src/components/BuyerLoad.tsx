import { useState } from 'react'
import { compareBuyerLoad, exampleBatch, sampleLimit, type SampleLine } from '../domain/buyer-load'

const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'})

export function BuyerLoad({ line, busy }: { line?: SampleLine; busy:boolean }) {
  const [lines,setLines] = useState<SampleLine[]>([])
  const [minutes,setMinutes] = useState('')
  const [rate,setRate] = useState('')
  const report = compareBuyerLoad(lines, minutes, rate)
  const badMinutes = minutes !== '' && report?.extra.time === undefined
  const badRate = report?.invalidRate
  return <details className="buyer-load">
    <summary>Estimate buyer workload across invoices</summary>
    <p>Try seven examples or add the line above. Each addition counts as a separate synthetic invoice.
      These estimates stay here and never change your workflow.</p>
    <div className="buyer-actions">
      {!lines.length && <button type="button" className="button button-secondary" disabled={busy}
        onClick={()=>setLines(exampleBatch)}>Try seven invoices</button>}
      <button type="button" className="button button-secondary" disabled={busy || !line || lines.length>=sampleLimit}
        onClick={()=>line && setLines([...lines,line])}>Add current line</button>
      {!!lines.length && <button type="button" className="text-button" disabled={busy} onClick={()=>setLines([])}>Clear invoices</button>}
    </div>
    {lines.length===sampleLimit && <p>Remove an invoice before adding another. Maximum {sampleLimit}.</p>}
    {report && <>
      <p>Assume the same buyer effort for each price review. Leave either field blank if unknown.</p>
      <div className="guide-fields">
        <label>Minutes per buyer review
          <input value={minutes} disabled={busy} inputMode="numeric" aria-invalid={badMinutes}
            onChange={e=>setMinutes(e.target.value)}/>
          {badMinutes && <span>Use 1 to 9999 whole minutes.</span>}
        </label>
        <label>Buyer cost per hour ($)
          <input value={rate} disabled={busy} inputMode="decimal" aria-invalid={badRate}
            onChange={e=>setRate(e.target.value)}/>
          {badRate && <span>Enter 0 to 99999.99 without a currency symbol.</span>}
        </label>
      </div>
      <div role="status" aria-atomic="true">
        <p>Simulation · {lines.length} {lines.length===1?'invoice':'invoices'}</p>
        <div className="guide-fields">
          {([report.standard,report.strict]).map(({count,time,cents},i)=>
            <div className="guide-callout" key={i}>
              <small>{i===0?'2% standard':'1% stricter'}</small>
              <strong>{count} buyer {count===1?'review':'reviews'}</strong>
              <span>{time===undefined?'Time unknown':time+' min'} · {cents===undefined?'Cost unknown':usd.format(cents/100)}</span>
            </div>)}
        </div>
        <p><strong>Moving from 2% to 1%</strong> adds {report.extra.count} buyer {report.extra.count===1?'review':'reviews'}
          {report.extra.time!==undefined && ' · '+report.extra.time+' extra minutes'}
          {report.extra.cents!==undefined && ' · '+usd.format(report.extra.cents/100)+' extra labor'}.</p>
      </div>
      <p>Buyer labor only. This excludes AP, receiving, software costs and any benefit from catching errors.</p>
      <details>
        <summary>Inspect the routes and remove examples</summary>
        <ol>{report.cases.map(({standard,strict},i)=>{
          const row=lines[i]
          return <li key={i}>
            <strong>{usd.format(Number(row.order))} ordered → {usd.format(Number(row.invoice))} billed per unit</strong>
            <div>Ordered {row.ordered} · Received {row.received} · Billed {row.billed} · Previously posted {row.posted}</div>
            <div>{standard===strict?'Both rules · '+standard:'2% · '+standard+' → 1% · '+strict}</div>
            <button type="button" className="text-button" disabled={busy}
              onClick={()=>setLines(lines.filter((_,index)=>index!==i))}>Remove invoice {i+1}</button>
          </li>
        })}</ol>
      </details>
    </>}
  </details>
}
