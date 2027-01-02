import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { recordFields } from '../domain/finance-creation'
import type { CompanyView } from '../domain/company-design'
import type { ErpResult, InvoiceKeys, Registration } from '../domain/erp-mcp'
import { comparisons, ledgerSelection, prerequisites } from '../domain/ledger-check'
import { requestJson } from '../ui/workbench'

function send(data:object) {
  return requestJson<ErpResult>('/api/erp-mcp',{method:'POST',body:JSON.stringify(data)},120000)
}
function cancel(id?:string) {
  if (id) void send({action:'cancel',id}).catch(()=>undefined)
}

export function ProposedLedger({record}:{record:Record<string,string>}){
  return <>
    <strong>Proposed ledger settings</strong>
    <dl>{Object.entries(record).map(([key,value])=><div key={key}><dt>{key.replace(/([a-z])([A-Z])/g,'$1 $2')}</dt><dd>{value}</dd></div>)}</dl>
  </>
}

export function ErpCheck({view,after=false,refreshBuild,keys}:{keys?:InvoiceKeys|'fixture';view:CompanyView;after?:boolean;refreshBuild?:()=>void}) {
  const scope=ledgerSelection(view,after)
  const [result,setResult]=useState<ErpResult>()
  const [target,setTarget]=useState<Registration>()
  const [code,setCode]=useState('')
  const [approved,approve]=useState(false)
  const [busy,setBusy]=useState(false)
  const session=useRef<string|undefined>(undefined)
  const revision=useRef(0)
  useEffect(()=>()=>{revision.current++;cancel(session.current)},[])
  async function run(data:object) {
    setCode('')
    approve(false)
    const stamp=++revision.current
    setBusy(true)
    try {
      const response=await send(data)
      const id='id' in response ? response.id : undefined
      if (revision.current!==stamp) return cancel(id)
      session.current=id
      if (response.state==='review') setTarget(response.target)
      setResult(response)
      if(response.state==='reconciled' && 'action' in data && data.action==='inspect')refreshBuild?.()
    } catch {
      if (revision.current===stamp) {
        cancel(session.current)
        session.current=undefined
        setResult({state:'stopped',reason:'Connection interrupted. Recheck the target and saved submission status before continuing.'})
      }
    } finally {
      if (revision.current===stamp) setBusy(false)
      if('action' in data && ['create','ledger','compare','inspectLedger'].includes(String(data.action)))refreshBuild?.()
    }
  }
  const reviewTitle=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    if(result?.state==='planned' && result.plan.ledger){
      reviewTitle.current?.focus({preventScroll:true})
      reviewTitle.current?.scrollIntoView({block:'start'})
    }
  },[result])
  const poll=useEffectEvent((id:string)=>void run({action:'status',id}))
  useEffect(()=>{
    if (busy || result?.state!=='waiting') return
    const timer=setTimeout(()=>poll(result.id),1500)
    return ()=>clearTimeout(timer)
  },[result,busy])
  function reset() {
    revision.current++
    cancel(session.current)
    session.current=undefined
    setTarget(undefined)
    setResult(undefined)
    setBusy(false)
  }
  if (!scope || (!scope.preflight && !scope.afterSetup)) return null
  const fixture=keys==='fixture'
  const complete=result?.state==='invoiceRecords' || result?.state==='invoiceCollisions'
  return <details className="ledger-check" onToggle={e=>{if (!e.currentTarget.open) reset()}}>
    <summary>{fixture?'Check example IDs in':keys?'Check invoice and order in Finance':after?'Finance setup and comparison for':'Look up'} {scope.entity}{after?'':' directly in Finance'} · Experimental</summary>
    {fixture && !complete && <p>Look up only the three proposed vendor, order and invoice IDs above in {scope.entity}. No data is changed.</p>}
    {keys && !fixture && !complete && <p>Read invoice {keys.invoice}, its error status and order {keys.order} in {scope.entity}. This uses a separate sign-in. The basic check skips account fields. Only the optional test note check reads attachment metadata. No amounts or note text are requested. No records are changed.</p>}
    {!keys && result?.state!=='planned' && (after ? <p>After setup, compare country, accounting currency, fiscal calendar and chart of accounts with revision {scope.version}. Only the latest comparison for this revision, sandbox mapping and time are saved locally. No Finance changes.</p>
      : <p>Check whether your account can see this company code. This uses ERP MCP without creating a Studio workflow. No company changes.</p>)}
    {!keys && after && !view.buildProgress?.inspection && result?.state!=='planned' && <p>To prepare the legal entity, sign in and choose Inspect company. This reads the saved identity fields and checks for an existing ledger and shared references. If Finance already acknowledged a submission, an exact match completes its local verification. Creation requires a separate sandbox permission and review.</p>}
    {target && result?.state!=='stopped' && result?.state!=='planned' && <>
      <strong>{target.host} · {keys?'Company '+scope.entity:'from '+target.companyId}</strong>
      {!complete && <p>Administrator mapping · Verify this sandbox before signing in.<br/>
        Environment {target.environment}<br/>Tenant {target.tenantId}<br/>Client {target.clientId}</p>}
    </>}
    <div role="status">
      {result?.state==='stopped' && <p>{result.reason}</p>}
      {result?.state==='waiting' && (result.code ?
        <p>Open <strong>https://microsoft.com/devicelogin</strong> in your sandbox browser profile. Enter <strong>{result.code}</strong> only for the sign-in you started. Session expires after five minutes.</p>
        : <p>Requesting Microsoft sign-in…</p>)}
      {result?.state==='confirm' && <p>Signed in as <strong>{result.username}</strong>. {fixture?'Check the proposed example IDs in':keys?'Check the invoice and purchase order in':after?'Choose a read-only inspection or compare four settings for':'Check the code alone or include the ledger prerequisites for'} {scope.entity}?</p>}
      {result?.state==='invoiceCollisions' && <section aria-label="Example ID visibility">
        <ul>{(['vendor','order','invoice'] as const).map(k=><li key={k}>{k} · {result.visible[k]?'Already visible':'Not visible'}</li>)}</ul>
        <p>{Object.values(result.visible).some(Boolean)?'Stop and reconcile existing records before proceeding.':'Permissions can hide records. Confirm availability with the sandbox owner.'} Checked {new Date(result.checkedAt).toLocaleTimeString()}.</p>
      </section>}
      {result?.state==='invoiceRecords' && <p>{{
        header:'Could not confirm one draft USD invoice for that order.',
        status:'Could not confirm a pending invoice with a processing error.',
        order:'Could not confirm exactly one purchase order line.',
        matched:'Invoice, error status and single order line matched. The invoice reference, account and test note remain unchecked.',
        reference:'Could not confirm a nonempty invoice header reference. Review the draft in Finance.',
        account:'Could not confirm the same nonempty invoice account on the draft and its processing status.',
        sampleMismatch:'Could not verify one order line with quantity 10 and price 25. Check the sample and access before testing the receipt route.',
        receiptVisible:'Sample line matched. Finance returned one receipt for this order. Stop before testing a missing receipt.',
        receiptUnseen:'Sample line matched. No receipt was visible. Permissions can hide receipts. Confirm delivery status and access independently before running Studio.',
        receiptConflict:'Receipt evidence is ambiguous. Check the order and company before testing the receipt route.',
        markerVisible:'Invoice and order matched. Finance returned the named internal test note on this invoice. Expect an existing note in Studio.',
        markerUnseen:'Invoice and order matched. Test note not visible. Permissions can hide notes. Confirm access before expecting no match in Studio.',
        markerConflict:'Stop. Finance returned a conflicting or incomplete test note. Review its header, type and visibility before proceeding.',
        identityMatched:'Invoice reference present. Invoice accounts match. Draft, error status and single order line matched. Confirm note visibility separately before running Studio.',
      }[result.result]} {['header','status','order','reference','account'].includes(result.result) && 'Check the identifiers, record visibility and Finance permissions. '}Checked {new Date(result.checkedAt).toLocaleTimeString()}.</p>}
      {result?.state==='reconciled' && <p role="status">Verified the earlier {result.ledger?'ledger':'company'} submission for {result.entity}. Finance matched this revision. No changes were resubmitted.</p>}
      {result?.state==='created' && result.ledger && <p>Verified the ledger for {result.entity}. Account structures and number sequences still need setup.</p>}
      {result?.state==='created' && !result.ledger && <p>Created {result.entity} and verified its identity fields. The ledger and remaining configuration still need setup.</p>}
      {result?.state==='none' && <p>No saved comparison for this revision and sandbox.</p>}
      {result?.state==='compared' && <section aria-label="Saved direct comparison">
        <strong>{result.receipt.target.host} · {new Date(result.receipt.checkedAt).toLocaleString()}</strong>
        <ul>{comparisons.map(([,key,label])=><li key={key}>{label} · {scope[key]} · {result.receipt.comparison[key]?'Matched':'Different'}</li>)}</ul>
        <p>Historical comparison only. This does not establish who created the company or whether it can post transactions.</p>
      </section>}
      {result?.state==='references' && <section aria-label="Finance prerequisite results">
        <strong>Visibility in Finance · {new Date(result.checkedAt).toLocaleString()}</strong>
        <ul>{prerequisites.map(([,key,label,,,field])=><li key={key}>{label} · {scope[field]} · {result.observed[key]?'Visible':'Not visible'}</li>)}</ul>
        {(result.observed.companyVisible || result.observed.ledgerVisible) &&
          <p>Review the existing company or ledger before creating anything.</p>}
        {(!result.observed.currency || !result.observed.calendar || !result.observed.ledger) &&
          <p>Have a Finance administrator check the missing references and your access.</p>}
        <p>Permissions can hide records. This check cannot prove a code is available or that setup is complete.</p>
      </section>}
      {result?.state==='checked' && <p>{new Date(result.checkedAt).toLocaleString()} · {result.visible ?
        'Code visible. Stop and review the existing company.' :
        'No visible match. Limited access can hide companies. Ask an administrator to confirm availability.'}</p>}
    </div>
    {result?.state==='planned' && <section className="finance-approval" aria-label={result.plan.ledger?'Review ledger':'Review legal entity'}>
      <h3 ref={reviewTitle} tabIndex={-1} data-initial-ledger={result.plan.ledger || undefined}>{result.plan.blankLedger?(result.approval?'Configure the empty ledger':'Ledger setup is incomplete'):result.plan.ledger?(result.plan.matches?'Ledger matches':result.approval?'Review initial ledger':'Ledger review required'):result.plan.matches?'Identity fields match':result.approval?'Review one new legal entity':'Review required'}</h3>
      <p>{scope.entity} · {target?.host} · {result.username} · Revision {scope.version}</p>
      <small>Environment {scope.environment} · Tenant {target?.tenantId}</small>
      {result.plan.blankLedger && <p>All four settings are empty in the existing ledger for {scope.entity}.</p>}
      {result.plan.blockers.map(reason=><p key={reason}>{reason}</p>)}
      {result.plan.ledger ? <>
        <ProposedLedger record={result.plan.record}/>
        {result.approval && <p>This starter uses the accounting currency for reporting. Stop if you need a different reporting currency.</p>}
      </> : <>
      <dl>{recordFields.map(([key,,label])=><div key={key}><dt>{label}</dt><dd>{result.plan.record[key]}</dd></div>)}</dl>
      <p>Country check · {scope.country}. This step excludes the ledger, time zone, localization settings, address purpose and description.</p></>}
      {result.plan.attempt && <p>Previous submission · {result.plan.attempt.state} · {new Date(result.plan.attempt.started).toLocaleString()}</p>}
      {result.approval && result.id && <>
        {result.plan.ledger?<p>{result.plan.blankLedger?'Setup stops if any setting has changed.':'No ledger was visible. Opening the Finance form may create an empty ledger even if setup stops. Composer can configure that new row.'}</p>:<p>No matching code or ledger was visible. Restricted access can hide records. Creating an entity may be irreversible.</p>}
        <label className="finance-authority"><input type="checkbox" checked={approved} onChange={e=>approve(e.target.checked)}/>{result.plan.ledger?(result.plan.blankLedger?'I have authority to configure this empty ledger with the four proposed settings.':'I have authority to initialize this ledger and confirmed it is absent.'):'I have authority to create this entity and confirmed the code is available in this sandbox.'}</label>
        <label className="finance-code">Type {scope.entity} to confirm<input autoComplete="off" value={code} maxLength={4} onChange={e=>setCode(e.target.value)}/></label>
        <button className="pf-primary" type="button" disabled={busy || !approved || code!==scope.entity}
          onClick={()=>void run({...(result.plan.ledger?{action:'ledger',initial:result.plan.blankLedger?'blank':'unseen'}:{action:'create'}),id:result.id,approval:result.approval,code,ownerConfirmed:approved})}>{result.plan.ledger?(result.plan.blankLedger?'Configure ledger for':'Initialize ledger for'):'Create'} {scope.entity} in Finance</button>
      </>}
      <button type="button" onClick={reset} disabled={busy}>Close review</button>
    </section>}
    {!keys && result?.state==='confirm' && <div>
      <p>Read only the company and ledger keys for {scope.entity}, currency {scope.currency}, calendar {scope.calendar} and chart {scope.ledger}.</p>
      <button type="button" disabled={busy} onClick={()=>void run({action:'prerequisites',id:result.id,confirmation:result.confirmation})}>Check prerequisites</button>
    </div>}
    {!keys && after && result?.state==='confirm' && <button type="button" disabled={busy}
      onClick={()=>void run({action:'inspect',id:result.id,confirmation:result.confirmation})}>Inspect company</button>}
    {!keys && after && result?.state==='confirm' && <>
      <p>Composer saves the latest ledger finding and inspection time locally for this revision.</p>
      <button type="button" disabled={busy} onClick={()=>void run({action:'inspectLedger',id:result.id,confirmation:result.confirmation})}>Inspect initial ledger</button>
    </>}
    {!keys && after && (!result || ['none','compared','stopped'].includes(result.state)) &&
      <button type="button" disabled={busy} onClick={()=>{setTarget(undefined);void run({action:'latest',scope})}}>View saved comparison</button>}
    {(!result || ['none','compared','stopped','checked','references','created','reconciled','invoiceRecords','invoiceCollisions'].includes(result.state)) &&
      <button type="button" disabled={busy} onClick={()=>{setTarget(undefined);void run({action:'prepare',scope})}}>{complete?'Check again':'Review Finance connection'}</button>}
    {result?.state==='review' && <button type="button" disabled={busy} onClick={()=>void run({action:'connect',scope,key:result.key})}>Sign in to Finance</button>}
    {fixture && result?.state==='confirm' && <button type="button" disabled={busy} onClick={()=>void run({action:'invoiceCollisions',id:result.id,confirmation:result.confirmation})}>Check example IDs</button>}
    {keys && !fixture && result?.state==='confirm' && <><button type="button" disabled={busy} onClick={()=>void run({action:'invoiceRecords',id:result.id,confirmation:result.confirmation,keys})}>Check records in {scope.entity}</button>
      <p>To check identity too, Composer also reads the header reference and compares the invoice accounts on the draft and error record. These values stay in memory for this check only.</p>
      <button type="button" disabled={busy} onClick={()=>void run({action:'invoiceRecords',id:result.id,confirmation:result.confirmation,keys,identity:true})}>Check records and identity in {scope.entity}</button>
      <details>
        <summary>Check the missing receipt example</summary>
        <p>Verify invoice identity and account, then check one order line for quantity 10 and price 25. Read only company and order keys on receipt rows. Check the test note separately. This does not run Studio.</p>
        <button type="button" disabled={busy} onClick={()=>void run({action:'invoiceRecords',id:result.id,confirmation:result.confirmation,keys,identity:'withReceipt'})}>Check sample and receipt in {scope.entity}</button>
      </details>
      <details>
        <summary>Also look for the test note</summary>
        <p>Check records and identity, then look for <strong>PBC TEST {keys.invoice}</strong> in {scope.entity}. Composer checks the header, name, type and visibility without requesting note text. This does not run Studio or set the expected result.</p>
        <button type="button" disabled={busy} onClick={()=>void run({action:'invoiceRecords',id:result.id,confirmation:result.confirmation,keys,identity:'withMarker'})}>Check records and test note in {scope.entity}</button>
      </details>
    </>}
    {!keys && result?.state==='confirm' && <button type="button" disabled={busy} onClick={()=>void run({action:after?'compare':'check',id:result.id,confirmation:result.confirmation})}>{busy?'Checking…':(after?'Compare ':'Check ')+scope.entity}</button>}
    {result && ['waiting','confirm','review'].includes(result.state) && <button type="button" onClick={reset}>Cancel Finance check</button>}
  </details>
}
