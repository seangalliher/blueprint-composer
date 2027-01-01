import type { CompanyView } from '../domain/company-design'

type Run=NonNullable<import('../domain/invoice-check-receipt').CheckReceipt['run']>
function advice(routing:Run['routing']){
  if(routing==='confirmDelivery')return 'No receipt returned. Check access and ask Receiving to confirm delivery.'
  if(routing==='reviewReceipt')return 'Receipt returned. Accounts payable should review the quantities.'
  return 'Receipt route unconfirmed.'
}
export function InvoiceOutcome({run}:{run:Run}){
  const label=(key:string)=>key==='present'?'note present':key==='absent'?'note absent':'inconclusive'
  const verdict=run.observed==='unknown' || run.routing==='unknown'?'Inconclusive':
    run.expected===run.observed && run.routing!=='reviewReceipt'?'Matched expectation':'Unexpected result'
  return verdict+' · Expected '+label(run.expected)+' · Observed '+label(run.observed)+(run.routing?' · Expected no receipt. '+advice(run.routing):'')+' · Workflow disabled'
}

export function InvoiceHistory({view,process}:{view:CompanyView;process?:string}){
  const history=view.invoiceChecks?.filter(entry=>entry.company===view.current.company.id &&
    (process===undefined || entry.process===process)) ?? []
  if(!history.length)return null
  const latest=view.history[0]
  const uncertain=history.filter(item=>item.attempt && !item.attempt.disabledAt && !item.run).length
  return <details>
    <summary>Previous Studio checks · {history.length}{uncertain>0 && <strong> · Shutdown unconfirmed for {uncertain}</strong>}</summary>
    <p>Saved invoice checks show what happened at test time. Open Studio to confirm the current workflow status.</p>
    {history.map(item=>{
      const linked=view.current.processes.find(p=>p.id===item.process)
      const matches=latest?.version===item.version && latest.fingerprint===item.fingerprint &&
        view.fingerprint===item.fingerprint && linked?.revision===item.blueprintVersion &&
        item.entity===view.current.company.entity && item.environment.toLowerCase()===latest.draft.core?.environmentId?.toLowerCase()
      return <section key={item.url}>
        <h4>{linked?.name ?? 'Former invoice process'}</h4>
        <p>{matches?'Matches this design':'Different design or target'} · {item.entity} · Company v{item.version} · Blueprint v{item.blueprintVersion}</p>
        {item.attempt && !item.attempt.disabledAt && !item.run && <p><strong>Shutdown unconfirmed. Check Studio immediately and disable the workflow if active.</strong></p>}
        {item.investigate && <strong>Missing receipt test</strong>}
        <p>Draft verified {new Date(item.created).toLocaleString()}</p>
        {item.run ? <>
          <p><InvoiceOutcome run={item.run}/></p>
          <p>Shutdown confirmed at test time · {new Date(item.run.checked).toLocaleString()}</p>
        </> : item.attempt ? <>
          <p>Test requested {new Date(item.attempt.requested).toLocaleString()} · Expected note {item.attempt.expected}</p>
          <p>{!item.attempt.executionRequested?'No run request recorded.':
            !item.attempt.observed?'Run outcome unconfirmed.':item.attempt.observed==='unknown'?'Run inconclusive.':
              'Observed note '+item.attempt.observed+' before the interruption.'}</p>
          {item.attempt.routing && <p>{advice(item.attempt.routing)}</p>}
          {item.attempt.disabledAt && <p>Shutdown confirmed at test time · {new Date(item.attempt.disabledAt).toLocaleString()}</p>}
          <p>Review the existing run history in Studio. Do not repeat an uncertain request.</p>
        </> : <p>Draft recorded. Test and shutdown unconfirmed.</p>}
        <a href={item.url} target="_blank" rel="noreferrer">Open verified draft in Studio ↗</a>
      </section>
    })}
  </details>
}
