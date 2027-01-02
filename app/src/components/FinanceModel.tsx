import { FinanceBuildScope } from './FinanceBuildScope'
import { InvoiceHistory } from './InvoiceHistory'
import { SequenceReview } from './SequenceReview'
import { StructureReview } from './StructureReview'
import { buildMessage,ledgerFinding,stepStatus } from '../domain/build-progress'
import { comparisons } from '../domain/ledger-check'
import { ledgerRecord } from '../domain/finance-creation'
import { ErpCheck, ProposedLedger } from './ErpCheck'
import type { CompanyView, Proposal } from '../domain/company-design'
import { compareSetup, scopedObservation, emptyFoundation, type Setting } from '../domain/core-foundation'
import { profileFields } from '../domain/entity-intent'

export type FinanceFocus = 'areas'|'review'|'ledger'|'blank'|'progress'|'configuration'|'core'|{key:Setting}
export function FinanceModel({revision,entity,open,view,refreshBuild}:{refreshBuild:()=>void;view?:CompanyView;revision:Proposal;entity:string;open:(item:FinanceFocus)=>void}) {
  const d=revision.draft
  const core=d.core ?? emptyFoundation(entity)
  const rows=compareSetup(entity,d,core)
  const profile=core.profile
  const progress=view?.buildProgress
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
    {core.mode==='New company' && <FinanceBuildScope paths={d.financeAreas??[]} values={d}/>}
    {progress && <section className="finance-build" aria-label="Build history">
      <h3 tabIndex={-1}>Build history</h3>
      {progress.inspection && <small>Finance inspection · Revision {revision.version} · <time dateTime={progress.inspection.checkedAt}>
        {new Date(progress.inspection.checkedAt).toLocaleString()}</time>{progress.ledger && ' · '+ledgerFinding(progress.inspection)}</small>}
      <p className={progress.inspection && !progress.ledger?'inspection-guidance':undefined}>{buildMessage(progress)}</p>
      {progress.inspection && <div className="finance-approval saved-settings"><ProposedLedger record={ledgerRecord(d)}/></div>}
      {view && revision.fingerprint!==view.fingerprint && <div>
        <p>Company dependencies changed. Review the processes and save a local draft before comparing Finance again.</p>
        <button type="button" onClick={()=>open('review')}>Review changed dependencies</button>
      </div>}
      {progress.status==='ready' && <>
        <ol>{(['company','ledger'] as const).map(key=>{
          const step=progress[key]
          return <li key={key}><strong>{key==='company'?'Legal entity':'Initial ledger'}</strong>
            <span>{stepStatus(step)}</span>
            {step?.reconciledAt && <small>Verified {new Date(step.reconciledAt).toLocaleString()}</small>}
            {step && <small>v{step.version} · Started {new Date(step.started).toLocaleString()}</small>}
          </li>
        })}</ol>
        {progress.check && <details open={Object.values(progress.check.comparison).includes(false)}>
          <summary>Saved comparison · {new Date(progress.check.checkedAt).toLocaleString()}</summary>
          {comparisons.map(([,key,label])=><p key={key}>{label} · {d[key]} · {progress.check?.comparison[key]?'Matched':'Different'}</p>)}
        </details>}
      </>}
      <button type="button" onClick={refreshBuild}>Refresh local history</button>
    </section>}
    {view && <InvoiceHistory view={view}/>}
    {view && <ErpCheck key={revision.version+view.fingerprint} view={view} after refreshBuild={refreshBuild}/>}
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
        {group==='Ledger' && <StructureReview plan={core.structures} recorded={scopedObservation(entity,core)?.values.structures}/>}
        {group==='Legal entity' && <details>
          <summary>Registration and address</summary>
          {profile ? <dl>{profileFields.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{profile[key]||'To define'}</dd></div>)}</dl> : <p>Choose an environment and prepare the legal entity in Core setup.</p>}
        </details>}
      </details>
    })}
    <SequenceReview core={core} entity={entity}/>
    <details><summary>Policy and prerequisites · {d.owner}</summary>
      <p>{d.policy}</p><p>{d.foundation}</p><p>{d.application}</p><p>{d.technology}</p>
      <button onClick={()=>open('configuration')}>Edit configuration</button>
    </details>
    <p>Plan number sequences in Core setup. Customer posting profiles still need separate setup.</p>
  </section>
}
