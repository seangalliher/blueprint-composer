import { trialPolicy } from '../domain/invoice-trial'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Layers, FlaskConical, ArrowRight, Building2, Database, GitBranch, ClipboardCheck, History } from 'lucide-react'
import type { CompanyView, Design } from '../domain/company-design'
import { comparisons, ledgerSelection, prerequisites, type FinanceReceipt } from '../domain/ledger-check'
import { knownRevision } from '../domain/studio-evidence'
import { starts } from '../domain/workflow-start'
import { implementation } from '../domain/implementation-progress'
import { readSavedFinance } from '../ui/finance-results'
import type { Setting } from '../domain/core-foundation'
import { SettingUsage } from './SettingUsage'
import { settingUsage, setupPlan } from '../domain/setup-plan'
import './ImplementationProgress.css'

function Stage({icon,title,status,owner,children}:{icon:ReactNode;title:string;status:string;owner:string;children:ReactNode}) {
  return <details className="ip-stage">
    <summary>{icon}<strong>{title}</strong><span>{status}</span></summary>
    <div><small>Owner · {owner || 'Unassigned'}</small>{children}</div>
  </details>
}

export function ImplementationProgress({view,draft,dirty,go,inspect,selectedSetting,reviewSetting}:{
  selectedSetting?:Setting
  reviewSetting:(key:Setting)=>void
  view:CompanyView; draft:Design; dirty:boolean; go:(tab:string)=>void; inspect:(id:string)=>void
}) {
  const selection=useMemo(()=>dirty ? undefined : ledgerSelection(view),[dirty,view])
  const [read, save]=useState<{selection:NonNullable<typeof selection>;receipt?:FinanceReceipt;failed?:boolean}>()
  const current=read?.selection===selection ? read : undefined
  const loading=!!selection && !current
  const failed=current?.failed
  useEffect(()=>{
    if (!selection) return
    const controller=new AbortController()
    const {signal}=controller
    readSavedFinance(selection,signal)
      .then(receipt=>{ if(!signal.aborted) save({selection,receipt}) })
      .catch(()=>{ if(!signal.aborted) save({selection,failed:true}) })
    return ()=>controller.abort()
  },[selection])
  const p = implementation(view,draft,dirty,current?.receipt)
  const owner = draft.owner
  const firstWarning = useRef<HTMLDetailsElement>(null)
  const warnings = p.shared.filter(group=>group.warning)
  function openNext() {
    const detail = firstWarning.current
    const stage = detail?.parentElement?.closest('details')
    if (p.next.page!=='Progress' || !detail || !stage) return go(p.next.page)
    stage.open = true
    detail.open = true
    const title = detail.querySelector('summary')
    title?.focus({preventScroll:true})
    title?.scrollIntoView({block:'center'})
  }
  const pending = view.rehearsals?.trials.reduce((sum,t)=>sum+t.followUps.length,0) ?? 0
  const published = p.processes.filter(x=>x.published).length
  const baseline = !p.latest ? 'Not saved' : dirty ? 'Unsaved edits' : p.changed ? 'Review changes' :
    p.latest.reviewed ? 'Owner reviewed' : 'Draft'
  const referenceStatus = p.preflight ? p.references+' of 3 shared settings found' : p.references+' of 4 values matched'
  const caption = dirty ? 'Unsaved design changes' : !p.latest ? 'Start your company design' : !p.erp ? 'Independent company' : p.conflicts.length ? 'Target conflict' : p.changed ? 'Dependencies changed' :
    p.collision ? 'Company code conflict' : p.flags ? referenceStatus : failed ? 'Evidence unavailable' :
    loading ? 'Loading checks…' : 'No check for this version'
  return <div className="ip-panel">
    <div className="ip-overview">
      <small>Implementation · {draft.pack}{p.erp && ' · '+(view.current.company.entity || 'No code')}</small>
      <h3>{caption}</h3>
      {p.erp && !p.target && <p>No environment selected</p>}
      {p.erp && p.preflight && p.flags && <p>{p.collision ? 'Reconcile existing records before creation.' :
        'Company creation pending. No matching company or ledger was visible.'}</p>}
    </div>
    <div className="ip-next" role="status">
      <div><strong>Next step</strong><p>{loading ? 'Looking for a saved Finance check…' : failed ?
        'The saved check could not be read. Reopen this view before repeating any work.' : p.next.text}</p></div>
      {!loading && !failed && <button type="button" className="pf-primary" onClick={openNext}>{p.next.action}<ArrowRight/></button>}
    </div>
    <Stage icon={<Building2/>} title="Company design" status={baseline} owner={owner}>
      <p>Confirm the target, settings and dependencies before recording owner review.</p>
      {p.delta.length>0 && <><strong>Changed since v{view.history[1].version}</strong>
        <ul>{p.delta.map(([label,a,b])=><li key={label}>{label} · {a || 'Unset'} → {b || 'Unset'}</li>)}</ul></>}
      <button type="button" onClick={()=>go('Configuration')}>Edit company settings</button>
    </Stage>
    {p.erp && <Stage icon={<Database/>} title={p.preflight?'Company preflight':'Finance comparison'}
      status={p.flags ? 'Check recorded' : p.changed ? 'Stale' : 'Unverified'} owner={owner}>
      <p>Environment · {p.target || 'Unassigned'}</p>
      <p>A previous check cannot establish current access.</p>
      {p.receipt && <><p>{p.receipt.host} · {new Date(p.receipt.checkedAt).toLocaleString()} · Workflow disabled after check</p>
        <ul>{p.preflight ? prerequisites.map(([,key,label,,,source])=><li key={key}>{label} · {p.receipt!.selection[source]} · {
          source==='entity' ? p.flags?.[key]?'Visible · stop':'No record visible' : p.flags?.[key]?'Found':'Not confirmed'
        }</li>) : comparisons.map(([,key,label])=><li key={key}>{label} · {p.receipt!.selection[key]} · {p.flags?.[key]?'Matches':'Differs'}</li>)}</ul>
        <a href={p.receipt.workflow} target="_blank" rel="noreferrer">Open checked workflow</a></>}
      <button type="button" onClick={()=>go('Review')}>View Finance checks</button>
    </Stage>}
    {p.erp && <Stage icon={<ClipboardCheck/>} title="Core configuration" owner={owner}
      status={p.conflicts.length || p.collision ? 'Blocked' : p.differences.length ? p.differences.length+' differences' :
        p.preflight ? 'Creation unconfirmed' : 'Verification incomplete'}>
      <p>Confirm the company and ledger, then check dimensions, posting controls and process prerequisites. Manual entries are recorded separately.</p>
      {p.rows.length>0 && <ul>{p.rows.map(r=><li key={r.key}>{r.label} · {r.target || 'Unset'} · {r.status}
        {r.actual && r.status!=='Conflicting sources' && r.actual!==r.target && ' · Recorded '+r.actual}</li>)}</ul>}
      <button type="button" onClick={()=>go('Core setup')}>Inspect core settings</button>
    </Stage>}
    <Stage icon={<Layers/>} title="Delivery by platform" owner={owner}
      status={p.processes.length===1?'1 process':p.processes.length+' processes'}>
      <p>Review the current process designs. {dirty || p.changed ? 'Review changes before relying on earlier checks.' : 'Each platform needs its own evidence.'}</p>
      <dl className="ip-platforms">
        <dt>Dynamics 365</dt>
        <dd>{!p.erp?'Outside this independent design':p.flags?referenceStatus+' · '+p.target:caption}</dd>
        <dt>Copilot Studio</dt>
        <dd>{published} of {p.processes.length} processes with published links. See Process workflows for revisions and targets.</dd>
        <dt>Copilot Cowork</dt>
        <dd>Owner-described tasks · {p.processes.reduce((n,r)=>n+r.platforms.tasks.filter(t=>t.cowork).length,0)}. Execution unverified.</dd>
        <dt>Agent 365</dt>
        <dd>Registration unverified. Review the agent identities with the administrator.</dd>
      </dl>
      {p.erp && <SettingUsage
        report={settingUsage(p.processes,draft.requirements,view.linkedRequirements)}
        plan={setupPlan(view.current.company.entity,draft,view)}
        hold={loading ? 'Loading the latest saved Finance check…' :
          failed ? 'Review unavailable Finance evidence before prioritizing checks.' :
          p.collision ? 'A company or ledger already uses this code. Review the target first.' :
          p.preflight && !p.receipt ? 'Review the new company code in preflight first.' : undefined}
        initialSetting={selectedSetting}
        openCore={key=>key ? reviewSetting(key) : go('Core setup')}
      />}
      {p.processes.map(process=>{
        const {assets,collection,agents,invalid,tasks,excluded}=process.platforms
        return <details className="ip-delivery" key={process.id}>
          <summary>{process.name} · Blueprint v{process.revision}{p.erp && process.start?.review && ' · Review workflow scope'}</summary>
          {process.start && <p>{p.erp ? process.start.message : 'Finance start proposed. Review before use with an independent company.'}</p>}
          <p>{process.area} · {process.owner} · Process v{process.version}</p>
          <p>{process.goal} · Measure · {process.metric}</p>
          <details>
            <summary>Source and local changes</summary>
            <p>Shared process v{process.sourceVersion} · Shared blueprint v{process.baseVersion}</p>
            <p>{process.changes || 'No local changes described.'}</p>
            {process.credits.length>0 && <ul>{process.credits.map((c,i)=>
              <li key={i}>{c.title} · {c.author} · {c.version}</li>)}</ul>}
          </details>
          {process.drift && <strong>Review changes to the shared design.</strong>}
          {invalid && <p>Collection steps changed. Check the blueprint before using this plan.</p>}
          {collection && <><strong>{collection.name} · Collection v{collection.revision}</strong>
            <p>Planned components. Publication of a workflow does not confirm these dependencies.</p>
            <ul>{assets.map(a=><li key={a.type}>{a.type} · {a.name} → {a.label}
              {a.requires.length>0 && <small>Requires {a.requires.join(', ')}</small>}
            </li>)}</ul>
          </>}
          <p>Agent steps · {agents.length}</p>
          {!!agents.length && <ul>{agents.map(a=><li key={a.id}>{a.label}</li>)}</ul>}
          {tasks.length>0 && <><strong>Owner descriptions</strong>
            <ul>{tasks.map((t,i)=><li key={i}>{t.workflow} → {t.step}
              {t.trigger && <small>Starts with · {t.trigger==='manual'?'Manual start':starts[t.trigger]}</small>}
              {tasks.some(other=>other!==t && other.workflow===t.workflow) && <small>Environment · {t.environment || 'Unknown'} · Workflow · {t.workflowId || 'Unknown'}</small>}
              {t.caller && <small>Started by agent · {t.caller}</small>}
              {t.app && <small>App · {t.app}</small>}
              {t.cowork && <small>Cowork · {t.cowork}</small>}
              {t.agent && <small>Agent · {t.agent}</small>}
              {t.skill && <small>Skill · {t.skill}</small>}
            </li>)}</ul>
          </>}
          {excluded>0 && <p>Descriptions outside the current revision, step or target · {excluded}</p>}
          <button type="button" onClick={()=>inspect(process.id)}>View process design</button>
        </details>
      })}
    </Stage>
    <Stage icon={<GitBranch/>} title="Process workflows" owner={owner}
      status={p.processes.length ? published+' of '+p.processes.length+' processes with published links'+(warnings.length?' · Shared workflows to review · '+warnings.length:'') : 'No processes linked'}>
      <p>Check the blueprint version and workflow target with each process owner. A saved publishing status cannot confirm live operation.</p>
      {p.shared.map(({key,uses,warning})=><details key={key} className="ip-process" ref={key===warnings[0]?.key ? firstWarning : undefined}>
        <summary>Shared workflow · {uses[0].link.name} · {uses.length} process links{warning && ' · Review needed'}</summary>
        <p>Environment · {uses[0].link.environment}<br/>Workflow ID · {uses[0].link.workflowId}</p>
        {warning && <p><strong>{warning}.</strong> This workflow is excluded from the published count. Check each link in Business Core before changing the design.</p>}
        <ul>{uses.map(({process,name,owner,link},i)=><li key={i}>
          <strong>{name} · {owner || 'Owner unassigned'}</strong>
          <p>{link.name} · {link.status} · Saved revision {knownRevision(link.serviceRevision) ?? 'unknown'}</p>
          <button type="button" onClick={()=>inspect(process)}>View design for {name}</button>
        </li>)}</ul>
      </details>)}
      {p.processes.map(process=><div key={process.id} className="ip-process">
        <strong>{process.name} · v{process.revision}</strong>
        <p>{process.owner} · Reviewer {process.reviewer || 'unassigned'}</p>
        {process.price && <p>{process.price.message} {process.price.blocked && 'Studio draft blocked.'}</p>}
        {process.drift && <strong>Shared blueprint changed</strong>}
        {process.required.length>0 && <p>{process.required.length} linked prerequisites</p>}
        {process.links.length ? process.targets.map(group=><div className="ip-target" key={group.id}>
          <strong>{group.label}</strong> {group.id}
          {!group.items.length ? <p>No workflow linked to this environment.</p> :
          <ul>{group.items.map((w,i)=><li key={i}>{w.name} · {w.status}
          {w.discrepancy && w.discrepancy!==w.status && ' · '+w.discrepancy}
          {w.check && <small> · Studio check {new Date(w.check.checkedAt).toLocaleString()}</small>}
          <details><summary>Blueprint {w.version ? 'v'+w.version : 'version unknown'} · Saved Studio revision {knownRevision(w.serviceRevision) ?? 'unknown'}</summary>
            <p>Workflow ID · {w.workflowId || 'Unknown'}</p>
            <p>Saved state · {w.stage} · {w.verification==='user-linked'?'Owner link':w.verification==='service-verified'?'Studio verified':'Browser verified'}</p>
            {w.check && <p>Last check · {w.check.lifecycle} · Revision {w.check.revision}</p>}
          </details></li>)}</ul>}
        </div>) : <p>Local design only</p>}
        <button type="button" onClick={()=>inspect(process.id)}>Open {process.name}</button>
      </div>)}
      <button type="button" onClick={()=>go('Business Core')}>Inspect process dependencies</button>
    </Stage>
    {view.rehearsals && (view.rehearsals.packs.length>0 || view.rehearsals.trials.length>0 || !!view.rehearsals.unavailable?.length) &&
      <Stage icon={<FlaskConical/>} title="Local rehearsals" owner={owner}
        status={'Saved packs · '+view.rehearsals.packs.length+' / Processes tested · '+view.rehearsals.trials.length+(pending?' / Open follow-ups · '+pending:'')}>
        <p>These examples stay in Composer. They do not confirm sandbox data, workflow runs or deployment.</p>
        {!!view.rehearsals.unavailable?.length && <p>Could not verify saved samples for seeds {view.rehearsals.unavailable.join(', ')}. These packs are excluded from the count. Check your workspace backup before reusing them.</p>}
        {view.rehearsals.packs.length>0 && <>
          <strong>Saved sample packs</strong>
          <p>Open the invoice process and choose Compare → Sample records → Review company samples to replay six cases.</p>
          <ul>{view.rehearsals.packs.map(({config,process,revision,time})=>{
            const source=p.processes.find(row=>row.id===process)
            return <li key={config.seed}>
              {config.specialty} · {config.region} · {config.scale} · Seed {config.seed}
              <br/>Saved {new Date(time).toLocaleDateString()} for {source?.name ?? 'previous process'} v{revision}
              {source && source.revision!==revision && ' · Now v'+source.revision}
            </li>
          })}</ul>
        </>}
        {view.rehearsals.trials.length>0 && <>
          <strong>Latest price checks by process</strong>
          <p>Separate test using a $101.50 invoice against a $100 order.</p>
          {view.rehearsals.trials.map(t=>{
            const source=p.processes.find(row=>row.id===t.process)
            const stale=dirty || t.fingerprint!==view.fingerprint || t.version!==p.latest?.version || source?.revision!==t.revision
            return <div className="ip-process" key={t.process}>
              <strong>{source?.name ?? 'Previous process'} · v{t.revision} · {t.percent}%</strong>
              <p>Expected {t.expected}. Simulated {t.result}.</p>
              {!trialPolicy(t).matches && <p>Company target at this trial · {t.companyPercent}% · {trialPolicy(t).target}. Review the difference in Business Core.</p>}
              <p>{new Date(t.time).toLocaleDateString()} · {t.action}{stale && ' · Design changed. Repeat the check.'}</p>
                {t.followUps.length>0 && <details>
                  <summary>Open follow-ups · {t.followUps.length}</summary>
                  <ul>{t.followUps.map(f=><li key={f.number}>Trial {f.number} · Blueprint v{f.revision} · {f.action}
                    <br/>Expected {f.expected}. Simulated {f.result}.</li>)}</ul>
                  {source && <>
                    <p>In the process overview, open the $1.50 rehearsal and retest the listed trial to keep its original expectation.</p>
                    <button type="button" onClick={()=>inspect(t.process)}>Review feedback for {source.name}</button>
                  </>}
                </details>}
            </div>
          })}
        </>}
      </Stage>}
    {p.events.length>0 && <details className="ip-stage">
      <summary><History/><strong>Recent activity</strong><span>Local history</span></summary>
      <ol>{p.events.map((e,i)=><li key={i}><time dateTime={e.date}>{new Date(e.date).toLocaleString()}</time> · {e.text}</li>)}</ol>
    </details>}
  </div>
}
