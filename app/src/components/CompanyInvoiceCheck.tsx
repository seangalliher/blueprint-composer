import { useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import { ledgerSelection } from '../domain/ledger-check'
import { fetchStudioConnectionStatus } from '../ui/studio-mcp-client'
import { requestJson } from '../ui/workbench'

type Target={host:string;account:string;signInKey:string;environment:string}
type Result={entity:string;version:number;reference:string;host:string}

export function CompanyInvoiceCheck({view,process,blueprintVersion,review,blocked}:{
  view:CompanyView;process:string;blueprintVersion:number;review:()=>void;blocked:boolean
}){
  const [target,choose]=useState<Target>()
  const [busy,lock]=useState(false)
  const [message,say]=useState('')
  const [result,show]=useState<Result>()
  const scope=ledgerSelection(view,true)
  const progress=view.buildProgress
  const check=progress?.check
  const ready=scope && progress?.company?.state==='confirmed' && progress.ledger?.state==='confirmed' &&
    check && Object.values(check.comparison).every(Boolean)
  async function validate(values:FormData){
    if(!ready || !scope || busy || blocked)return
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
      const response=await requestJson<Result>('/api/guide/company-invoice-validate',{method:'POST',body:JSON.stringify({
        ...target,company:scope.id,process,version:scope.version,blueprintVersion,fingerprint:scope.fingerprint,
        invoice:values.get('invoice'),order:values.get('order'),
      })},180000)
      if(response.entity!==scope.entity || response.version!==scope.version || response.host!==target.host || !response.reference)throw Error()
      show(response)
    }catch{
      choose(undefined)
      say('Validation unavailable. Check the Studio sandbox, original starter and Finance comparison before retrying.')
    }finally{lock(false)}
  }
  return <details>
    <summary>Check Finance connection · {view.current.company.entity}</summary>
    <p>Validate a read-only duplicate note check for this invoice. This covers one step only. No workflow is created or run.</p>
    {!ready ? <>
      <p>Review company dependencies, confirm legal entity and ledger setup, then compare all four Finance settings.</p>
      <button onClick={review}>Review Finance setup</button>
    </> : <form className="pf-form" onSubmit={event=>{event.preventDefault();void validate(new FormData(event.currentTarget))}}>
      <p>Use the original starter and a matching Finance comparison from the last 15 minutes.</p>
      <fieldset disabled={blocked || busy} onChange={()=>show(undefined)}>
        <label>Sandbox invoice<input name="invoice" required pattern="[A-Za-z0-9_\-]{1,30}" maxLength={30}/></label>
        <label>Purchase order<input name="order" required pattern="[A-Za-z0-9_\-]{1,30}" maxLength={30}/></label>
        {target && <p>{target.account} · {target.host} · {scope.entity} · v{scope.version}. Validation sends the identifiers and check definition to Studio.</p>}
        <button>{busy?'Checking…':target?'Validate check in Studio':'Review Studio target'}</button>
      </fieldset>
      {result && <p role="status">Validated for {result.entity} · {result.host} · {result.reference}. No deployment.</p>}
      {message && <p role="alert">{message}</p>}
    </form>}
  </details>
}
