import type { CompanyView, Design } from '../domain/company-design'
import { setupChanges } from '../domain/setup-plan'

function value(text:string|null|undefined) {
  return text===null?'Reported absent':text || 'Not recorded'
}

export function SetupChanges({view,draft,dirty,go}:{
  view:CompanyView
  draft:Design
  dirty:boolean
  go:(tab:string)=>void
}) {
  const base=view.history[dirty?0:1]
  const {company,processes}=view.current
  if(!base || base.company!==company.id || !draft.core) return null
  const changes=setupChanges(company.entity,base.draft,draft,processes)
  if(!changes.length) return null
  const previous=base.draft.core!
  const current=draft.core
  const manual=(core:typeof current)=>core.observation && core.observation.source+' · '+core.observation.date
  const ledger=(core:typeof current)=>core.ledgerImport && core.ledgerImport.host+' · '+new Date(core.ledgerImport.importedAt).toLocaleString()
  return <details className="setup-changes">
    <summary>Setup changes since v{base.version} · {changes.length} {changes.length===1?'setting':'settings'}</summary>
    <p>Compare the saved design with {dirty?'your draft':'v'+view.history[0].version}. Confirm differences in Finance before changing the company. Entries and imports are unverified.</p>
    {changes.map(({row,old,was,now,manual:recorded,planned,imported,affected})=>
      <section key={row.key}>
        <h4>{row.label} · {planned && (recorded || imported)?'Plan and evidence changed':planned?'Plan changed':'Evidence changed'}</h4>
        <p>Planned · {planned && (old.target || 'Unset')+' → '}{row.target || 'Unset'}</p>
        {(recorded || now!==undefined) && <p>Manual entry · {value(was)} → {value(now)}<br/>
          <small>{value(manual(previous))} → {value(manual(current))}</small></p>}
        {(imported || row.supplied) && <p>Ledger import · {value(old.supplied)} → {value(row.supplied)}<br/>
          <small>{value(ledger(previous))} → {value(ledger(current))}</small></p>}
        <p>Current comparison · {row.status}</p>
        {affected.length>0 ? <>
          <strong>Recheck these steps</strong>
          <ul>{affected.map(({link,path,removed,stale},index)=><li key={index}>
            {removed?'Previous link · ':stale?'Outdated link · ':''}
            {processes.find(p=>p.id===link.process)?.name ?? 'Earlier process'} · {link.label}
            <br/>{path.join(' → ')}
          </li>)}</ul>
        </> : <small>No linked step recorded. Check for other dependencies.</small>}
      </section>)}
    <button type="button" onClick={()=>go('Core setup')}>Review setup values</button>
    <button type="button" onClick={()=>go('Business Core')}>Review linked steps</button>
  </details>
}
