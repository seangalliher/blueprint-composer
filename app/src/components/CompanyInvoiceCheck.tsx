import { InvoiceFixture } from './InvoiceFixture'
import { ErpCheck } from './ErpCheck'
import { invoiceKeys } from '../domain/erp-mcp'
import { InvoiceHistory, InvoiceOutcome } from './InvoiceHistory'
import { comparisonWindow, invoiceFinanceGap } from '../domain/invoice-readiness'
import { useEffect, useRef, useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import { ledgerSelection } from '../domain/ledger-check'
import { fetchStudioConnectionStatus } from '../ui/studio-mcp-client'
import { requestJson } from '../ui/workbench'

type Target={host:string;account:string;signInKey:string;environment:string}
type Result={investigate?:true;id:string;name:string;entity:string;version:number;reference:string;host:string}
type Run=NonNullable<import('../domain/invoice-check-receipt').CheckReceipt['run']>
export function CompanyInvoiceCheck({view,process,blueprintVersion,review,blocked}:{
  view:CompanyView;process:string;blueprintVersion:number;review:()=>void;blocked:boolean
}){
  const [inputs,enter]=useState({invoice:'',order:''})
  const pair=invoiceKeys.safeParse(inputs)
  const [target,choose]=useState<Target>()
  const [busy,lock]=useState(false)
  const [message,say]=useState('')
  const [result,show]=useState<Result>()
  const [draft,save]=useState<{id:string;url:string}>()
  const [run,record]=useState<Run>()
  const [stopped,stop]=useState(false)
  const scope=ledgerSelection(view,true)
  const progress=view.buildProgress
  const check=progress?.check
  const [now,tick]=useState(Date.now)
  const expires=check ? Date.parse(check.checkedAt)+comparisonWindow : 0
  useEffect(()=>{
    const remaining=expires-Date.now()
    if(!expires || remaining>comparisonWindow)return
    const timer=setTimeout(()=>tick(Date.now()),Math.max(0,remaining+1))
    return ()=>clearTimeout(timer)
  },[expires])
  const gap=!scope ? 'Review changed company dependencies and save the current design before checking Finance.'
    : progress?.status==='mapping' ? 'Check the sandbox mapping in Settings → Connections → Dynamics 365 Finance.'
    : progress?.status!=='ready' ? 'Review the company target and build history in Finance setup.'
    : invoiceFinanceGap(progress,now)
  const ready=scope && !gap
  const summary=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(result && summary.current){
      summary.current.focus({preventScroll:true})
      summary.current.scrollIntoView({block:'center'})
    }
  },[result])
  async function confirm(expected?:string){
    if(blocked || busy || !result || stopped || run || (!!draft!==!!expected))return
    if(!progress || invoiceFinanceGap(progress,Date.now())){tick(Date.now());return}
    lock(true)
    say('')
    try{
      if(!draft){
        const created=await requestJson<{id:string;url:string}>('/api/guide/company-invoice-create',{
          method:'POST',body:JSON.stringify({id:result.id,confirm:'create-draft'}),
        },300000)
        save(created)
      }else{
        const tested=await requestJson<{run:Run}>('/api/guide/company-invoice-test',{
          method:'POST',body:JSON.stringify({id:draft.id,confirm:'activate-run-disable',expected,expectMissingReceipt:result.investigate}),
        },480000)
        if(!tested.run?.disabled || tested.run.expected!==expected ||
          Boolean(tested.run.routing)!==Boolean(result.investigate))throw Error()
        record(tested.run)
      }
    }catch{
      stop(true)
      say('Could not confirm completion. Check Studio and make sure the workflow is off before continuing. Do not repeat the request.')
    }finally{lock(false)}
  }
  async function validate(values:FormData){
    if(!ready || !scope || busy || blocked || draft || stopped || result)return
    if(!progress || invoiceFinanceGap(progress,Date.now())){tick(Date.now());return}
    lock(true)
    say('')
    show(undefined)
    try{
      if(!target){
        const status=await fetchStudioConnectionStatus()
        const env=status.environment
        if(!status.ready || !status.environmentAllowed || !status.account || !status.signInKey ||
          env?.type?.toLowerCase()!=='sandbox' || env.id.toLowerCase()!==scope.environment.toLowerCase() ||
          env.isDefault || env.typeConflict || env.canAuthor===false || !/^[a-zA-Z0-9-]{1,63}$/.test(env.name)){
          say('Select the matching Studio sandbox in Connections and try again.')
          return
        }
        choose({host:env.name.toLowerCase()+'.operations.dynamics.com',environment:env.id,account:status.account,signInKey:status.signInKey})
        return
      }
      const investigate=values.has('investigate')?true:undefined
      const response=await requestJson<Result>('/api/guide/company-invoice-validate',{method:'POST',body:JSON.stringify({
        ...target,company:scope.id,process,version:scope.version,blueprintVersion,fingerprint:scope.fingerprint,
        invoice:values.get('invoice'),order:values.get('order'),investigate,
      })},180000)
      if(response.investigate!==investigate || response.entity!==scope.entity || response.version!==scope.version || response.host!==target.host || !response.reference)throw Error()
      show(response)
    }catch{
      choose(undefined)
      say('Validation unavailable. Check the Studio sandbox, original starter and Finance comparison before retrying.')
    }finally{lock(false)}
  }
  return <details className="invoice-check">
    <summary>Check Finance connection · {view.current.company.entity}</summary>
    <p>This separate Studio check looks for a prior test note. For the missing receipt example, you can also test who should review the hold. No posting, payments or messages.</p>
    <details>
      <summary>What will Studio read?</summary>
      <p>The check reads the draft invoice and its status, compares the invoice account and order number, then checks the purchase order line and internal note details. It requests the note name, type, restriction and matching identifiers. It does not request the note text.</p>
      <p>Studio may retain these fields in run history. The result only tells you whether the check found the test note.</p>
    </details>
    {!result && <InvoiceFixture view={view} ready={!!ready} entering={busy || blocked || !!target || !!inputs.invoice || !!inputs.order}/>}
    <InvoiceHistory view={view} process={process}/>
    {!scope || (!ready && !run && !busy && !stopped) ? <>
      <p role="status">{gap}</p>
      {draft && <p><a href={draft.url} target="_blank" rel="noreferrer">Open verified draft in Studio ↗</a> · A draft already exists. Inspect it before creating another.</p>}
      <button onClick={review}>Review Finance setup</button>
    </> : <><form className="pf-form" onSubmit={event=>{event.preventDefault();void validate(new FormData(event.currentTarget))}}>
      {ready && !run && !stopped && <small>Finance comparison valid through {new Date(expires).toLocaleTimeString()} on this revision.</small>}
      <p>Use a draft USD invoice in {scope.entity} with a pending error and a single-line purchase order. Company setup does not create test invoices.</p>
      <details>
        <summary>Which records qualify?</summary>
        <p>Use the original starter and a matching Finance comparison from the last 15 minutes. The invoice and order must already exist. Studio validation checks the workflow definition. The optional Finance lookup checks the inputs and can look for the test note independently. Only a Studio run checks what the workflow connection can see.</p>
        <p>The invoice status must be Pending with ContainErrors. The workflow looks for an internal note named PBC TEST followed by a space and the invoice number. Incomplete results stop the check.</p>
      </details>
      <fieldset hidden={!!result} disabled={blocked || busy || !!result} onChange={()=>{show(undefined);choose(undefined)}}>
        <label>Sandbox invoice<input name="invoice" value={inputs.invoice} onChange={e=>enter({...inputs,invoice:e.target.value})} required pattern="[A-Za-z0-9_\-]{1,30}" maxLength={30}/></label>
        <label>Purchase order<input name="order" value={inputs.order} onChange={e=>enter({...inputs,order:e.target.value})} required pattern="[A-Za-z0-9_\-]{1,30}" maxLength={30}/></label>
        <label className="receipt-option"><input type="checkbox" name="investigate"/>Also test missing receipt routing</label>
        <small>For the sample order only. Studio checks a quantity of 10 and a unit price of 25, then looks for one receipt by order and company. Expect no receipt and no test note. These fields can appear in run history. No agent or approval runs.</small>
        {pair.success && !target && !result && <ErpCheck key={inputs.invoice+':'+inputs.order} view={view} after keys={pair.data}/>}
        {target && <p>{target.account} · {target.host} · {scope.entity} · v{scope.version}. Validation sends the identifiers and check definition to Studio.</p>}
        {!result && <button className="pf-primary">{busy?'Checking…':target?'Validate check in Studio':'Review Studio target'}</button>}
      </fieldset>
    </form>
    {result && <>
      <div className="invoice-validated" ref={summary} tabIndex={-1} role="status">
        <strong>Validated for {result.entity} · v{result.version}</strong>
        <span>Invoice {inputs.invoice} · Order {inputs.order}</span>
        <span>{result.investigate?'Test note and receipt routing':'Test note only'}</span>
        <small>{target?.account} · {result.host}</small>
        <small>{result.reference} · {result.name}</small>
      </div>
      {result.investigate && !run && <p>Confirm no receipt is recorded and check visibility independently. No review request will be sent.</p>}
      {!run && !stopped && <p>Check the internal note name <strong>PBC TEST {inputs.invoice}</strong> on this invoice independently. If visibility is uncertain, stop before running.</p>}
      {!draft && !stopped && <div className="pf-actions">
        <button className="pf-primary" disabled={busy || blocked} onClick={()=>void confirm()}>Create draft in Studio</button>
        <button disabled={busy} onClick={()=>{show(undefined);choose(undefined)}}>Edit inputs</button>
      </div>}
      {draft && <a href={draft.url} target="_blank" rel="noreferrer">Open verified draft in Studio ↗</a>}
      {draft && !run && !stopped && <form className="pf-form" onSubmit={event=>{
        event.preventDefault()
        void confirm(String(new FormData(event.currentTarget).get('expected')))
      }}>
        <label>Expected result<select required name="expected" defaultValue="">
          <option value="">Choose the expected result</option>
          <option value="absent">{result.investigate?'No receipt or matching test note':'No matching test note'}</option>
          {!result.investigate && <option value="present">Existing test note</option>}
        </select></label>
        <p>Activate this draft, run once and disable it. This can use credits and retain identifiers in Studio history. Stay here until completion.</p>
        <button className="pf-primary" disabled={busy || blocked}>Activate, run once and disable</button>
      </form>}
      {busy && <p role="status">{draft?'Checking the run and shutdown…':'Creating and verifying the draft…'}</p>}
      {run && <p role="status"><InvoiceOutcome run={run}/></p>}
    </>}
    {message && <p role="alert">{message}</p>}
    </>}
  </details>
}
