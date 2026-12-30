import { useState } from 'react'
import type { ImpactReport } from '../domain/approval-regression'
import { requestJson } from '../ui/workbench'
import { replayWarning } from '../domain/adoption-rehearsal'
import { AdopterRehearsal, SavedDecision } from './AdopterRehearsal'
import { InvoiceSimulation } from './InvoiceSimulation'

function Dependencies({impact,shared=false}:{shared?:boolean;impact:NonNullable<ImpactReport['rows'][number]['impact']>}){
  const {settings,workflows,collection}=impact
  const attention=collection && (!collection.valid || collection.cases.some(c=>c.actual!==c.expected))
  return <details>
    <summary>{shared?'What should we retest?':'What else should I check?'} · {impact.changed} {impact.changed===1?'step':'steps'} changed {shared?'in the shared design':'since adoption'}{attention?' · Review collection':''}</summary>
    {shared ? <>
      <p>Check these shared changes against this company’s current steps and dependencies. Matching step IDs suggest possible impact. Review renamed or missing IDs manually. No changes have been applied.</p>
      <ul>{impact.stepsToReview.map(step=><li key={step.id}>{step.label}{!step.local && ' · No matching local step'}</li>)}</ul>
    </> : <p>Local changes since v1. Follow possible paths through the original and current design. A link does not verify a running service.</p>}
    <h3>Business Core</h3>
    {!settings.length && <p>No company settings linked to this process. Check prerequisites separately.</p>}
    {settings.map((s,i)=><p key={i}>{s.name} · {s.label} · v{s.revision} · {s.reason}</p>)}
    <h3>Linked workflows</h3>
    {!workflows.length && <p>No linked workflows. Deployment status unknown.</p>}
    {workflows.map((w,i)=><p key={i}>{w.name} · v{w.revision} · {w.reason}</p>)}
    {!!impact.existing?.length && <>
      <h3>Existing assets</h3>
      <small>Local assignments only. Check each service separately.</small>
      {impact.existing.map((asset,i)=><p key={i}>
        <strong>{asset.name}</strong> · {asset.kind} · {asset.reference}
        {asset.step && ' · '+asset.step}{asset.owner && ' · '+asset.owner} · {asset.reason}
      </p>)}
    </>}
    {!collection?<p>No collection attached. Apps, agents and skills need separate review.</p>:<>
      <h3>Collection v{collection.revision}</h3>
      {collection.components.map((c,i)=><p key={i}>{c.name} · {c.step??'Missing step'} · {c.reason}</p>)}
      <h3>Sample quantity checks</h3>
      <p>Only the built-in quantity rule runs here. These examples cannot confirm the edited design, price tolerance, agent behavior or ERP controls.</p>
      {collection.cases.map((c,i)=><p key={i}>{c.name} · Expected {c.expected} · {c.expected===c.actual?'As expected':'Unexpected result · '+c.actual}</p>)}
    </>}
  </details>
}

type Adoption = ImpactReport['rows'][number]

function policyStatus({ price }: Adoption) {
  if (!price) return ''
  if (price.linked === undefined) return price.blocked ? 'Policy unverified' : 'No policy link'
  return price.blocked ? 'Different limits' : 'Matching limits'
}

function approvalStatus(row: Adoption) {
  if (!row.checks) return 'Unable to check'
  if (row.checks.some(s => s.issues.length)) return 'Approval gap'
  if (row.update || row.review.length || row.checks.some(c => c.review.length)) return 'Review changes'
  return row.checks.length ? 'Approval paths retained' : 'No shared approvals'
}

function checkGroups(rows: Adoption[]) {
  const groups = new Map<string, Adoption[]>([['All designs', rows]])
  for (const row of rows) {
    for (const status of [policyStatus(row), approvalStatus(row), replayWarning(row)]) {
      if (!status) continue
      if (!groups.has(status)) groups.set(status, [])
      groups.get(status)!.push(row)
    }
  }
  return groups
}

export function AdoptionChecks({source,go}:{source:string;go:(company:string,id:string)=>void}) {
  const [report,show] = useState<ImpactReport>()
  const [filter,select] = useState('All designs')
  const groups = checkGroups(report?.rows ?? [])
  const visible = groups.get(filter) ?? []
  const [busy,wait] = useState(false)
  const [error,warn] = useState(false)
  async function run() {
    wait(true)
    show(undefined)
    select('All designs')
    warn(false)
    try {
      const result = await requestJson<ImpactReport>('/api/adoption-checks?source='+encodeURIComponent(source))
      if (result.source!==source) throw Error('Source changed')
      show(result)
    } catch { warn(true) } finally { wait(false) }
  }
  return <details className="adoption-checks">
    <summary>Check approvals across companies</summary>
    <p>Check every company using this shared process, including those outside your filters. Compare each saved design with the version it adopted. No live workflows run.</p>
    <button className="button button-secondary" disabled={busy} onClick={run}>
      {busy?'Checking…':report?'Run checks again':'Check all adopters'}
    </button>
    {error && <p role="alert">Could not compare designs. Reopen Group coverage and select a shared process.</p>}
    {report && <>
      <p role="status">{report.name} · {report.rows.length} local designs · {report.excluded} companies without this process</p>
      <p>Latest shared blueprint · {report.latest ? 'v'+report.latest : 'Unavailable'}. Rerun after edits. These checks follow saved paths and step IDs. Each decision branch is checked up to its next visit to the same approval. They cannot verify runtime conditions, access, agent behavior or external dependencies.</p>
      {report.rows.some(row=>row.update) && <p><strong>Newer shared blueprint · {report.rows.filter(row=>row.update).length} local designs to review</strong>. Check changes before adopting. Local copies are unchanged.</p>}
      <AdopterRehearsal report={report}/>
      {report.rows.length>1 && <label>Filter check results
        <select value={filter} onChange={event=>select(event.target.value)}>
          {Array.from(groups, ([status,rows])=><option key={status} value={status}>{status} ({rows.length})</option>)}
        </select>
      </label>}
      {visible.map(row=>{
        const policy=policyStatus(row)
        return <details key={row.process}>
          <summary>{row.label} · {approvalStatus(row)}{policy?' · '+policy:''}{replayWarning(row) && ' · '+replayWarning(row)}</summary>
          <p>Adopted v{row.adopted} → Local {row.local ? 'v'+row.local : 'unavailable'}</p>
          {row.price && <section aria-label={'Invoice policy for '+row.label}>
            <h3>Invoice policy{row.price.design?' · Company design v'+row.price.design:''}</h3>
            <p>{row.price.percent && <strong>Local workflow · {row.price.percent}% </strong>}{row.price.message}</p>
            <SavedDecision row={row}/>
            {row.price.percent && row.price.linked!==undefined && row.price.percent!==row.price.linked &&
              <><p>What changes if the workflow follows the linked company limit?</p>
              <InvoiceSimulation source={row.price.percent+'%'} draft={row.price.linked+'%'}/></>}
          </section>}
          {row.impact?<Dependencies impact={row.impact}/>:<p>Dependency comparison unavailable.</p>}
          {row.review.map(item=><p key={item}>{item}</p>)}
          {row.checks?.map(check=><div key={check.id}>
            <strong>{check.label} · {check.role}</strong>
            <p>{[...check.issues,...check.review].join(' ') || 'No path or role change detected.'}</p>
          </div>)}
          {row.update && <section aria-label={'Shared revision comparison for '+row.label}>
            <h3>Shared v{row.adopted} → v{report.latest}</h3>
            {row.sharedImpact && <Dependencies impact={row.sharedImpact} shared/>}
            {row.update.changes.length ? <ul>{row.update.changes.map(change=><li key={change.id}>
              <strong>{change.label} · {change.status}</strong>
              <p>Changed in shared design · {change.fields.join(', ')}</p>
              {change.warning && <p>{change.warning}</p>}
              {!!change.remaining.length && <p>Check local differences · {change.remaining.join(', ')}</p>}
            </li>)}</ul> : <p>No changes to the compared control fields.</p>}
            {(['shared','local'] as const).map(key=>{
              const findings=row.update![key]
              return <div key={key}>
                <strong>{key==='shared'?'Does the new shared version keep the original approvals?':'Does the local design cover the latest approvals?'}</strong>
                {!findings ? <p>Unable to compare approval paths.</p> :
                  !findings.length ? <p>No approval differences detected.</p> :
                  findings.map(item=><p key={item.id}>{item.label} · {[...item.issues,...item.review].join(' ')}</p>)}
              </div>
            })}
          </section>}
          {row.local && <button className="button button-secondary" onClick={()=>go(row.company,row.process)}>Open {row.label} design</button>}
        </details>
      })}
      {report.percent && <>
        <h3>What if the shared price limit changed?</h3>
        <p>Illustrative rule for all adopters above. Company overrides and deployed rules require separate checks.</p>
        <InvoiceSimulation source={report.percent+'%'} draft={report.percent===2?'1%':'2%'}/>
      </>}
    </>}
  </details>
}
