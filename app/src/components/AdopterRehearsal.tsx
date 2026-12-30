import {useState} from 'react'
import type {ImpactReport} from '../domain/approval-regression'
import {rehearseAdopters} from '../domain/adoption-rehearsal'

export function AdopterRehearsal({report}:{report:ImpactReport}){
  const [open,toggle]=useState(false)
  const [selected,select]=useState('')
  const [limit,setLimit]=useState('')
  const [result,show]=useState<ReturnType<typeof rehearseAdopters>>()
  const target=report.rows.find(r=>r.process===selected)
  if(report.percent===undefined)return null
  return <details onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>Try an invoice rule across companies</summary>
    {open && <><p>Change one workflow in a local simulation. Every other copy should keep its route.
      Includes all adopters even when filters hide them. No rules are saved.</p>
    <label>Workflow to simulate
      <select value={selected} onChange={e=>{
        const id=e.target.value
        const linked=report.rows.find(r=>r.process===id)?.price?.linked
        select(id)
        setLimit(linked===undefined?'':linked+'%')
        show(undefined)
      }}>
        <option value="">Choose a company</option>
        {report.rows.map(r=><option key={r.process} value={r.process} disabled={!r.price?.percent}>
          {r.label} · {r.price?.percent?r.price.percent+'%':'Rule unavailable'}
        </option>)}
      </select>
    </label>
    {target && <>
      <p>{target.price?.message}</p>
      <label>Proposed tolerance (%)<input value={limit} placeholder="1%" maxLength={10}
        onChange={e=>{setLimit(e.target.value);show(undefined)}}/></label>
      <button type="button" className="button button-secondary" onClick={()=>
        show(rehearseAdopters(report.rows,selected,limit.trim().endsWith('%')?limit:limit.trim()+'%'))}
        disabled={!/^\d{1,3}(?:\.\d{1,2})?\s*%?$/.test(limit.trim()) || Number.parseFloat(limit)>100}>
        Run all invoice cases
      </button>
      <p>Use 0 to 100 with up to two decimal places. This tests sample routing only.
        Approvals reflect the saved designs. ERP settings and live services remain unchecked.</p>
    </>}
    {result && <section aria-label="Invoice rehearsal results">
      <p role="status">{result.cases} scenarios per available rule · {result.skipped} skipped designs · {result.failed} designs with unexpected routes · {result.approvalGaps} approval gaps · {result.unknown} without verified approval paths</p>
      <p>Invoice tolerance suite v1 · Each synthetic order costs $100 per unit. Check both sides of each limit, prior postings, receipt gaps and the $100 line limit.</p>
      {result.projections.map(({row,chosen,reason,approval,status,tests,changed})=>
        <details key={row.process}>
          <summary>{row.label} · {status} · {approval}</summary>
          <p>{reason}. Blueprint v{row.local??'?'} · {row.price?.message}</p>
          {!!tests.length && <>
            <p>{row.price?.percent}% → {chosen?result.limit:row.price?.percent}% · {changed} of {tests.length} routes changed</p>
            <ul>{tests.map(t=><li key={t.title}>
              <strong>{t.title}</strong> · {t.from} → {t.to}
              {t.failed?' · Unexpected · Expected '+t.expectedBefore+' → '+t.expected:t.changed?' · Expected change':' · Unchanged'}
            </li>)}</ul>
          </>}
        </details>)}
    </section>}</>}
  </details>
}
