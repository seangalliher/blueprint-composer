import { ErpCheck } from './ErpCheck'
import type { CompanyView, Proposal } from '../domain/company-design'
import { compareSetup, emptyFoundation, type Setting } from '../domain/core-foundation'
import { profileFields } from '../domain/entity-intent'

export type FinanceFocus = 'areas'|'ledger'|'blank'|'progress'|'configuration'|'core'|{key:Setting}
export function FinanceModel({revision,entity,open,view}:{view?:CompanyView;revision:Proposal;entity:string;open:(item:FinanceFocus)=>void}) {
  const d=revision.draft
  const core=d.core ?? emptyFoundation(entity)
  const rows=compareSetup(entity,d,core)
  const profile=core.profile
  return <section className="finance-plan" aria-label="Finance configuration">
    <small>{revision.origin?'Core Finance blueprint · v'+revision.origin.version:'Core Finance'} · Design revision {revision.version}</small>
    <h2>Dynamics 365 Finance</h2>
    <p>{core.mode} · {core.environmentId || 'Choose an environment in Core setup'}</p>
    {core.entity!==entity && <p role="alert">The company code changed. Reconcile the target before building.</p>}
    <div className="pf-actions">
      <button onClick={()=>open('areas')}>Edit scope</button>
      <button onClick={()=>open('core')}>Core setup</button>
      <button onClick={()=>open('progress')}>Check progress</button>
    </div>
    {view && <ErpCheck key={revision.version+view.fingerprint} view={view} after/>}
    {core.mode==='New company' && <p>Initial ledger · Reporting currency follows accounting currency ({d.currency}).</p>}
    <p>{d.financeAreas?.join(' · ')}</p>
    <p>Values below are planned. Recorded entries and imports need a fresh check before deployment.</p>
    {[...new Set(rows.map(row=>row.group))].map(group=>{
      const items=rows.filter(row=>row.group===group)
      const scoped=group==='Legal entity'||group==='Ledger'||d.financeAreas?.includes('Source to pay')
      if(!scoped && !items.some(row=>row.target || row.actual))return null
      return <details key={group} open={group==='Ledger'||group==='Legal entity'}>
        <summary>{group==='Ledger'?'General ledger':group} · {items.filter(row=>row.target).length} of {items.length} defined</summary>
        {items.map(row=><button className="finance-row" key={row.key} onClick={()=>open(row.key==='ledger'?'ledger':{key:row.key})}>
          <span>{row.label}</span><strong>{row.target||'To define'}</strong><small>{row.status==='Unknown' ? 'Not checked' : row.status==='No target' ? 'No value planned' : row.status}{row.actual?' · '+row.actual:''}</small>
        </button>)}
        {group==='Legal entity' && <details>
          <summary>Registration and address</summary>
          {profile ? <dl>{profileFields.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{profile[key]||'To define'}</dd></div>)}</dl> : <p>Choose an environment and prepare the legal entity in Core setup.</p>}
        </details>}
      </details>
    })}
    <details><summary>Policy and prerequisites · {d.owner}</summary>
      <p>{d.policy}</p><p>{d.foundation}</p><p>{d.application}</p><p>{d.technology}</p>
      <button onClick={()=>open('configuration')}>Edit configuration</button>
    </details>
    <p>Number sequences and customer posting profiles still need separate setup. Selecting a path only defines its scope.</p>
  </section>
}
