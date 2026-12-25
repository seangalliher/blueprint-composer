import { useEffect, useRef, useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import type { ErpResult, Registration } from '../domain/erp-mcp'
import { ledgerSelection } from '../domain/ledger-check'
import { requestJson } from '../ui/workbench'

function send(data:object) {
  return requestJson<ErpResult>('/api/erp-mcp',{method:'POST',body:JSON.stringify(data)})
}
function cancel(id?:string) {
  if (id) void send({action:'cancel',id}).catch(()=>undefined)
}

export function ErpCheck({view}:{view:CompanyView}) {
  const scope=ledgerSelection(view)
  const [result,setResult]=useState<ErpResult>()
  const [target,setTarget]=useState<Registration>()
  const [busy,setBusy]=useState(false)
  const session=useRef<string|undefined>(undefined)
  const revision=useRef(0)
  useEffect(()=>()=>{revision.current++;cancel(session.current)},[])
  async function run(data:object) {
    const stamp=++revision.current
    setBusy(true)
    try {
      const response=await send(data)
      const id='id' in response ? response.id : undefined
      if (revision.current!==stamp) return cancel(id)
      session.current=id
      if (response.state==='review') setTarget(response.target)
      setResult(response)
    } catch {
      if (revision.current===stamp) {
        cancel(session.current)
        session.current=undefined
        setResult({state:'stopped',reason:'Connection interrupted. Review the connection again.'})
      }
    } finally { if (revision.current===stamp) setBusy(false) }
  }
  useEffect(()=>{
    if (busy || result?.state!=='waiting') return
    const timer=setTimeout(()=>void run({action:'status',id:result.id}),1500)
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
  if (!scope?.preflight) return null
  return <details className="ledger-check" onToggle={e=>{if (!e.currentTarget.open) reset()}}>
    <summary>Look up {scope.entity} directly in Finance · Experimental</summary>
    <p>Check whether your account can see this company code. This uses ERP MCP without creating a Studio workflow. No company changes.</p>
    {target && result?.state!=='stopped' && <>
      <strong>{target.host} · from {target.companyId}</strong>
      <p>Administrator mapping · Verify this sandbox before signing in.<br/>
        Environment {target.environment}<br/>Tenant {target.tenantId}<br/>Client {target.clientId}</p>
    </>}
    <div role="status">
      {result?.state==='stopped' && <p>{result.reason}</p>}
      {result?.state==='waiting' && (result.code ?
        <p>Open <strong>https://microsoft.com/devicelogin</strong> in your sandbox browser profile. Enter <strong>{result.code}</strong> only for the sign-in you started. Session expires after five minutes.</p>
        : <p>Requesting Microsoft sign-in…</p>)}
      {result?.state==='confirm' && <p>Signed in as <strong>{result.username}</strong>. Read only the legal entity code for {scope.entity}?</p>}
      {result?.state==='checked' && <p>{new Date(result.checkedAt).toLocaleString()} · {result.visible ?
        'Code visible. Stop and review the existing company.' :
        'No visible match. Limited access can hide companies. Ask an administrator to confirm availability.'}</p>}
    </div>
    {(!result || result.state==='stopped' || result.state==='checked') &&
      <button type="button" disabled={busy} onClick={()=>{setTarget(undefined);void run({action:'prepare',scope})}}>Review Finance connection</button>}
    {result?.state==='review' && <button type="button" disabled={busy} onClick={()=>void run({action:'connect',scope,key:result.key})}>Sign in to Finance</button>}
    {result?.state==='confirm' && <button type="button" disabled={busy} onClick={()=>void run({action:'check',id:result.id,confirmation:result.confirmation})}>{busy?'Checking…':'Check '+scope.entity}</button>}
    {result && ['waiting','confirm','review'].includes(result.state) && <button type="button" onClick={reset}>Cancel Finance check</button>}
  </details>
}
