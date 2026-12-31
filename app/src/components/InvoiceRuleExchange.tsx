import { useRef, useState } from 'react'
import { downloadText, requestJson } from '../ui/workbench'
import type { ChangeView, CompanyChange } from '../domain/company-change'
import { readRule, reviewedRule, ruleFileLimit } from '../domain/invoice-rule-file'
import { compareInvoiceImport } from '../domain/invoice-simulation'

function StageRule({current,limit,override,disabled,stage}:{
  current:string; limit:string; override:boolean; disabled:boolean; stage:()=>void
}) {
  const [confirmed,confirmLimit]=useState(false)
  return <>
    {override && <label className="cp-check">
      <input type="checkbox" checked={confirmed} onChange={e=>confirmLimit(e.target.checked)}/>
      Replace my {current} exception with {limit}
    </label>}
    <button type="button" className="button button-secondary" disabled={disabled || (override && !confirmed)}
      onClick={stage}>Stage invoice limit</button>
  </>
}

export function InvoiceRuleExchange({plan,data,dirty,baseline,current,apply}:{
  plan:CompanyChange; data:ChangeView; dirty:boolean; baseline:string; current:string; apply:(value:string)=>void
}) {
  const preview=useRef<HTMLDetailsElement>(null)
  const [incoming,set]=useState<ReturnType<typeof readRule>>()
  const [busy,wait]=useState(false)
  const [message,say]=useState('')
  const rule=!dirty && reviewedRule(plan,data)
  const comparison=incoming && compareInvoiceImport(baseline,current,incoming.limit)
  const replacement=JSON.stringify([baseline,current,incoming?.limit])
  async function inspect(file:File){
    wait(true)
    set(undefined)
    say('')
    try {
      if(file.size>ruleFileLimit)throw Error()
      set(readRule(await file.text()))
    }catch{say('Choose an unchanged Composer invoice rule file with matching synthetic checks.')}
    finally{wait(false)}
  }
  async function save(){
    if(!rule)return
    wait(true)
    say('')
    try{
      const fresh=await requestJson<unknown>('/api/company-changes/'+encodeURIComponent(data.source.source)+'/invoice-rule',{
        method:'POST',body:JSON.stringify({id:plan.id,version:plan.version,fingerprint:data.fingerprint}),
      })
      if(JSON.stringify(fresh)!==JSON.stringify(rule))throw Error()
      if(!preview.current?.open || !preview.current.closest('details[open]')?.parentElement?.closest('details[open]'))return
      downloadText('invoice-rule.json',JSON.stringify(rule,null,2))
      say('Invoice rule prepared. Nothing was published.')
    }catch{say(plan.impact ? 'Could not confirm the plan and its evidence. Check Operating history for a corrected review or changed reporting coverage.' :
      'Could not verify the saved review. Reopen Change plans before exporting.')}
    finally{wait(false)}
  }
  return <details>
    <summary>Reuse an invoice rule</summary>
    <p>For USD invoices, the buyer checks price differences above the percentage or $100 per line. Quantity and prior posting checks come first.</p>
    {rule?<details ref={preview}>
      <summary>Preview export · {rule.limit} · {rule.cases.length} synthetic cases</summary>
      <p>This shares the proposed limit. Other edits, company details, approvals and operating results stay private.</p>
      <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(rule,null,2)}</pre>
      <button type="button" className="button button-secondary" disabled={busy} onClick={()=>void save()}>Download invoice rule</button>
    </details>:<p>To export, customize the invoice tolerance, save a percentage and record owner review.</p>}
    <label>Preview invoice rule<input type="file" disabled={busy} accept=".json" onChange={e=>{
      const file=e.target.files?.[0]
      e.target.value=''
      if(file)void inspect(file)
    }}/></label>
    {incoming && <>
      <p>Current proposal · {current || 'Not set'} → Imported limit · {incoming.limit}</p>
      {comparison && !comparison.broken ? <>
        <p role="status">{comparison.same?'Your proposal already uses this limit.':
          comparison.changed+' of '+comparison.rows.length+' synthetic cases change reviewer from your proposal.'}
          {comparison.override && <> Compared with the company limit of {baseline}, {comparison.sourceChanged} of {comparison.rows.length} change reviewer.</>}</p>
        <details><summary>Check reviewer changes</summary>
          {comparison.rows.map(row=><p key={row.title}><strong>{row.title}</strong>
            {comparison.override && <><br/>Company · {row.source}</>}
            <br/>Proposal · {row.local}<br/>Import · {row.incoming}</p>)}
        </details>
        {!comparison.same && <p>Staging replaces only the proposed invoice limit. Save and review separately.</p>}
        <StageRule key={replacement} current={current} limit={incoming.limit}
          override={comparison.override && !comparison.same} disabled={busy || comparison.same} stage={()=>{
          apply(incoming.limit)
          set(undefined)
          say('Invoice limit staged. Save exceptions to keep it.')
        }}/>
      </>:<p>Check the company limit, proposed percentage and synthetic routes before staging.</p>}
      <button type="button" className="button button-secondary" onClick={()=>set(undefined)}>Cancel import</button>
    </>}
    {message && <p role="status">{message}</p>}
  </details>
}
