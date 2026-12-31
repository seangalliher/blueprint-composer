import { useEffect, useState } from 'react'
import type {Structure} from '../domain/ownership'
import { compareGoalItems } from '../domain/goal-history'
import { companyLabel, type Company } from '../domain/companies'
import {
  deriveStructure, assignmentDifferences, type Assignment, enterpriseDifferences, processDifferences, workflowDifferences, effectiveRevision, visibleRevisions,
  type RolloutRecord, type CollectionSummary, type EnterpriseIndex, type EnterpriseSnapshot, type Milestone,
} from '../domain/enterprise-history'
import {comparisonIssues, start} from '../domain/operating-impact'
import { requestJson } from '../ui/workbench'

const path='/api/company-ownership/history'
const title=(r:Milestone)=>'v'+r.version+' · '+r.effective
const saved=(r:Milestone)=>r.recorded ? 'Recorded '+r.recorded.slice(0,10)+' UTC' : 'Recording date unknown'

function PeriodEvidence({item}:{item:RolloutRecord}) {
  const e=item.evidence
  const r=item.reading
  if(!e || (r && !r.evidence))return <p>Period totals unavailable in this revision.</p>
  function period(label:string,end:string,days:number,row:NonNullable<RolloutRecord['evidence']>['before']){
    const {eligible,cases,minutes,reopened}=row
    const rate=(value:number|null,factor:number,unit:string)=>cases && value!==null?
      ' ('+(factor*value/cases).toLocaleString(undefined,{maximumFractionDigits:3})+unit+')':''
    return <p><strong>{label} · {start(end,days)} to {end}</strong><br/>
      Process v{row.version} · Blueprint v{row.revision}{row.through && ' · Source through '+row.through}<br/>
      {cases??'Unknown'} cases of {eligible??'unknown'} eligible · {minutes??'Unknown'} minutes{rate(minutes,1,' per case')} · {reopened??'Unknown'} reopened{rate(reopened,100,'%')}</p>
  }
  return <details>
    <summary>{r?'Compare period totals':'View baseline totals'}</summary>
    <p>Owner reports · Minimum {e.minimumCases} cases · Target {e.targetMinutes} minutes per case · Minimum change {e.minimumMinutes} minutes · Reopening ceiling {e.ceilingPercent}%</p>
    {period('Baseline',item.baseline,e.days,e.before)}
    {r?.evidence && <>
      {period('Follow-up',r.date,e.days,r.evidence.after)}
      {!r.evidence.comparable && <p>Periods are not comparable. {r.evidence.issues?.map(i=>comparisonIssues[i]).join('. ')}</p>}
      <p>Decision · {r.evidence.decision} · Revisit {r.evidence.revisit}</p>
    </>}
    <p>These figures alone cannot establish what caused a change.</p>
  </details>
}

function EnterpriseRollouts({past,current,scope,revisions}:{past?:EnterpriseSnapshot;current:EnterpriseSnapshot;scope:string;revisions:Milestone[]}) {
  const snapshots=past?[past,current]:[current]
  const sections=snapshots.map(snapshot=>{
    const groups=Object.entries(snapshot.processes??{}).filter(([company])=>!scope || company===scope)
    const missing=!snapshot.processes || snapshot.relationshipsComplete===false || groups.some(([,group])=>
      group.incomplete || group.items.some(p=>!p.rollouts))
    const rows=groups.flatMap(([company,group])=>group.items.flatMap(process=>
      (process.rollouts??[]).map(item=>({company:snapshot.labels[company],process,item}))))
      .sort((a,b)=>a.item.planned.localeCompare(b.item.planned)||a.company.localeCompare(b.company)||
        a.process.name.localeCompare(b.process.name)||a.item.site.localeCompare(b.item.site))
    return {snapshot,missing,rows,hasDesign:groups.some(([,group])=>group.items.length)}
  })
  if(!sections.some(s=>s.hasDesign||s.missing))return null
  return <details className="enterprise-rollouts">
    <summary>Rollout history · {sections.at(-1)!.rows.length} recorded plans in v{current.version}</summary>
    <p>Plans and owner reports at each structure save. Later corrections appear in later saves.
      A missing reading cannot confirm a delay or a deployment.</p>
    {sections.map(({snapshot,missing,rows,hasDesign})=><section key={snapshot.version} aria-label={'Rollouts in structure v'+snapshot.version}>
      <strong>Structure v{snapshot.version} · {saved(revisions.find(r=>r.version===snapshot.version)??{...snapshot,recorded:null})}</strong>
      {missing && <p>Incomplete rollout history. Some records are unavailable.</p>}
      {!missing && !rows.length && <p>{hasDesign?'No performance plans recorded.':'No participating process in this selection.'}</p>}
      {rows.map(({company,process,item},i)=>{
        const r=item.reading
        return <details key={i}>
          <summary>{item.planned} · {company} · {process.name} · {item.site} · {r?r.outcome:item.status}</summary>
          <p>Design at save · Process v{process.version} · Blueprint v{process.revision} · {process.owner}</p>
          <p>Baseline ending {item.baseline} · Planned adoption {item.planned} · First measurement due {item.due}</p>
          {r && <>
            <p>Reported adoption {r.adopted} · {r.shift===0?'On schedule':
              Math.abs(r.shift)+(Math.abs(r.shift)===1?' day':' days')+(r.shift>0?' late':' early')}</p>
            <p>Reading {r.date} · Reported process v{r.version} · Blueprint v{r.revision}
              <br/>{r.outcome}{r.breach && ' · Reopening ceiling exceeded'}</p>
          </>}
          <PeriodEvidence item={item}/>
        </details>
      })}
    </section>)}
  </details>
}

function WorkflowHistory({past,current,scope}:{past?:EnterpriseSnapshot;current:EnterpriseSnapshot;scope:string}) {
  const rows=workflowDifferences(past,current,scope)
  if(!rows.length) return null
  const conflicts=rows.filter(r=>r.status==='Conflicting records').length
  return <details className="enterprise-workflows">
    <summary>Workflow links · {rows.length}{past && ' · '+rows.filter(r=>r.status==='Revision changed').length+' revised'}
      {conflicts>0 && ' · '+conflicts+' with conflicting records'}</summary>
    <p>Only links saved against each blueprint revision are shown. Studio checks may be from different dates.
      A missing link does not establish removal. Check the process history for gaps.</p>
    {rows.map(({id,before,after,status,earlier,later,added,removed,check,comparisons},i)=><details key={id}>
      <summary>{status} · {(after[0] ?? before[0]).link.name} · Link {i+1}
        {added+removed>0 && ` · ${added} added · ${removed} removed`}
        {check && ' · Check links'}
      </summary>
      {status==='Conflicting records' && <p>Check each owner’s saved Studio evidence.
        Different checks can describe the same workflow at different times. Confirm the current revision in Studio.</p>}
      {[before,after].map((uses,j)=>{
        const s=j?current:past
        return s && <div key={s.version}>
          <strong>Structure v{s.version} · {uses.length} {uses.length===1?'link':'links'}</strong>
          {uses.map(({company,process,link},k)=><p key={k}>
            {past && <strong>{(j?later:earlier)[k]} · </strong>}
            {s.labels[company]} · {process.name} · Blueprint v{process.revision}<br/>
            Owner · {process.owner} · {process.metric}<br/>
            {link.name} · {link.stage==='unknown'?'Studio state unknown':'Saved as '+link.stage}
            {j===1 && comparisons[k] ? <><br/><strong>{comparisons[k]}</strong></> :
              !link.revision && ' · Revision unconfirmed'}
          </p>)}
        </div>
      })}
    </details>)}
  </details>
}

function Assignments({before,after,from,to}:{
  before?:Assignment[]; after?:Assignment[]; from?:number; to:number
}) {
  const rows=assignmentDifferences(before,after)
  const compare=!!from && !!before && !!after
  const changes=rows.filter(r=>r.status!=='Unchanged')
  return <details className="enterprise-assignments">
    <summary>Agents and approvals · {rows.length}{compare && ' · '+changes.length+(changes.length===1?' difference':' differences')}</summary>
    <p>Roles come from the blueprint lanes. Check actual permissions and staffing separately.</p>
    {from && !compare && <p>Assignments are available for only one design or neither. Changes cannot be confirmed.</p>}
    {!rows.length && <p>No recorded agent or approval steps.</p>}
    <ul>{rows.map(({key,status,left,right})=><li key={key}>
      <strong>{status} · {(right ?? left)?.label}</strong>
      {[left,right].map((step,i)=>step && <p key={i}>
        Structure v{i?to:from} · {step.kind==='agent'?'Agent':'Approval'} · {step.lane || 'Unassigned'}
        {left && right && left.label!==right.label && ' · '+step.label}
      </p>)}
    </li>)}</ul>
  </details>
}

function CollectionHistory({before,after,from,to}:{
  before?:CollectionSummary|null; after?:CollectionSummary|null; from?:number; to:number
}) {
  const sides = [{version:from,collection:before},{version:to,collection:after}]
  if (after===null && (!from || before===null)) return <p>No linked collection recorded.</p>
  return <details className="enterprise-collections">
    <summary>Apps and skills</summary>
    <p>These links describe the design at each save. Check installation and permissions separately.</p>
    {sides.map(({version,collection:c})=>version && <div key={version}>
      <strong>Structure v{version}</strong>
      {c ? <>
        <p>{c.name} · Collection v{c.revision}</p>
        <ul>
          <li>App · {c.app.name} · Owner · {c.app.owner || 'Unassigned'}<br/>
            Approval · {c.app.step || 'Check step binding'}</li>
          <li>Skill · {c.skill.name}<br/>Rule · {c.skill.step || 'Check step binding'}</li>
          <li>Business skill · {c.businessSkill.name}<br/>Read · {c.businessSkill.step || 'Check step binding'}</li>
        </ul>
      </> : <p>{c===null ? 'No linked collection recorded.' : 'Collection history unavailable for this save.'}</p>}
    </div>)}
  </details>
}

function EnterpriseGoals({past,current,scope}:{past?:EnterpriseSnapshot;current:EnterpriseSnapshot;scope:string}) {
  const [all,show]=useState(false)
  const companies=[...new Set([...Object.keys(past?.processes ?? {}),...Object.keys(current.processes ?? {})])]
    .filter(id=>!scope || scope===id)
  if(!companies.length) return null
  return <details className="enterprise-goals">
    <summary>Strategy and capabilities · {companies.length} {companies.length===1?'company':'companies'}</summary>
    <p>Compare goals as saved. Supporting processes reflect the versions linked to each goal.
      Targets describe intended results, not actual performance.</p>
    {past && <label><input type="checkbox" checked={all} onChange={e=>show(e.target.checked)}/> Include unchanged goals</label>}
    {companies.map(id=>{
      const a=past?.goals?.[id],b=current.goals?.[id]
      const comparable=!!a && !!b
      const rows=compareGoalItems(new Map(a?.rows),new Map(b?.rows))
      const changes=rows.filter(r=>r.status!=='Unchanged' && r.status!=='Unknown').length
      const unknown=rows.some(r=>r.status==='Unknown')
      return <details key={id}>
        <summary>{current.labels[id] ?? past?.labels[id]} · {comparable
          ? changes+' '+(changes===1?'change':'changes') : past?'Comparison unavailable':'Saved goals'}
          {unknown && ' · Check process links'}</summary>
        {[past,current].map(s=>{
          if(!s) return null
          const record=s.goals?.[id]
          return <p key={s.version}>Structure v{s.version} · {!s.processes?.[id]?'Outside recorded scope'
            : record===undefined?'Goal history unavailable':record===null?'No goals saved':'Goals v'+record.revision}</p>
        })}
        {rows.filter(row=>!comparable || all || row.status!=='Unchanged').map(({key,status,left,right})=>{
          const item=(right ?? left)!
          return <details key={key}>
            <summary>{comparable?status+' · ':''}{item.kind} · {item.label}</summary>
            {[left,right].map((entry,i)=>entry && <div key={i}>
              <strong>Structure v{i?current.version:past?.version} · {entry.label}</strong>
              {entry.details.map((line,j)=><p key={j}>{line}</p>)}
            </div>)}
          </details>
        })}
      </details>
    })}
  </details>
}

function ProcessHistory({past,current,scope}:{past?:EnterpriseSnapshot;current:EnterpriseSnapshot;scope:string}) {
  const [all,show]=useState(false)
  const rows=processDifferences(past,current,scope)
  const visible=rows.filter(r=>!past || all || r.status!=='Unchanged')
  const snapshots=past?[past,current]:[current]
  return <details className="enterprise-processes">
    <summary>Process designs · {rows.length}{past && ' · '+rows.filter(r=>r.status==='Changed').length+' revised'}</summary>
    <p>These designs belonged to participating companies when the structure was saved.
      A workflow link does not confirm deployment or operation.</p>
    {snapshots.map(s=>{
      const groups=Object.entries(s.processes ?? {}).filter(([company])=>!scope || company===scope)
      const gap=!s.processes ? 'Process history was not recorded for this save.'
        : !groups.length ? 'No participating company in this selection.'
        : groups.some(([,g])=>g.incomplete) ? 'Some process revisions are unavailable.'
        : !groups.some(([,g])=>g.items.length) ? 'No adopted processes recorded.' : ''
      return gap && <p key={s.version}>Structure v{s.version} · {gap}</p>
    })}
    {past && rows.some(r=>r.status==='Unchanged') && <label>
      <input type="checkbox" checked={all} onChange={e=>show(e.target.checked)}/> Include unchanged processes
    </label>}
    {!!rows.length && !visible.length && <p>No changes among the available processes.</p>}
    {visible.map(r=><details key={JSON.stringify([r.company,r.id])}>
      <summary>{r.status} · {(r.after ? current : past)?.labels[r.company]} · {(r.after ?? r.before)?.name}</summary>
      <Assignments before={r.before?.assignments} after={r.after?.assignments} from={past?.version} to={current.version}/>
      <CollectionHistory before={r.before?.collection} after={r.after?.collection} from={past?.version} to={current.version}/>
      {[r.before,r.after].map((p,i)=>{
        const snapshot=i?current:past
        return p && snapshot && <div key={snapshot.version}>
          <strong>Structure v{snapshot.version} · {snapshot.labels[r.company]}</strong>
          <p>{p.area} · {p.name} · Process v{p.version} · Blueprint v{p.revision}</p>
          <p>Owner · {p.owner}<br/>Outcome · {p.goal}<br/>Measure · {p.metric}</p>
          <p>Agent steps · {p.agents} · Workflow links for this blueprint · {p.links}</p>
        </div>
      })}
    </details>)}
  </details>
}

type DraftContext={
  companies:Company[]
  latest?:Structure
  stage:(proposal:Structure,company:string)=>void
}
function StructureProposal({source,scope,companies,latest,stage}:DraftContext & {source:EnterpriseSnapshot;scope:string}){
  if(!latest)return <p>Open History from the latest structure without a recording cutoff to start a draft.</p>
  if(!scope)return <p>Choose one company under Company today to start a draft from this revision.</p>
  const result=deriveStructure(source,latest,companies,scope)
  const {proposed,differences}=result
  if(!proposed)return <p>{result.problem}</p>
  return <details>
    <summary>Preview structure draft · {source.labels[scope]} · From v{source.version}</summary>
    <p>Compare the latest structure v{latest.version} with the proposed direct owners and responsibilities.
      Other companies keep their arrangements. Names below are current.</p>
    {!source.responsibilities && <p>This revision lacks assignment records. Current responsibilities stay in place.</p>}
    <ul>{differences.map(row=><li key={row.key}>
      <strong>{row.status} · {(row.after ?? row.before)?.type}</strong>
      {row.before && <div>Latest · {row.before.detail}</div>}
      {row.after && <div>Proposed · {row.after.detail}</div>}
    </li>)}</ul>
    <p>Review and edit before saving. No approvals, access, workflows or ERP settings are restored.</p>
    <button type="button" onClick={()=>stage(proposed,scope)}>Start structure draft</button>
  </details>
}

function Relationships({from,to,scope,draft,revisions,compareSource}:{revisions:Milestone[];compareSource:(r:Milestone)=>void;from?:Milestone;to:Milestone;scope:string;draft?:DraftContext}) {
  const [view,set]=useState<{past?:EnterpriseSnapshot; current:EnterpriseSnapshot}|'error'>()
  const [all,show]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    const read=(r:Milestone)=>requestJson<EnterpriseSnapshot>(path+'?version='+r.version,{signal:controller.signal})
    Promise.all([from && read(from),read(to)]).then(([past,current])=>{
      if(!controller.signal.aborted) set({past,current})
    }).catch(()=>{if(!controller.signal.aborted)set('error')})
    return ()=>controller.abort()
  },[from,to])
  if(!view) return <p role="status">Reading saved relationships…</p>
  if(view==='error') return <p role="alert">Could not read these revisions. Reopen history.</p>
  const source=revisions.find(r=>r.version===view.current.derivedFrom)
  const origin=view.current.origin
  const rows=enterpriseDifferences(view.past,view.current,scope)
  const visible=rows.filter(r=>all || r.status!=='Unchanged')
  return <>
    <h3>{from ? title(from)+' → '+title(to) : 'Structure '+title(to)}</h3>
    <p>{from && from.recorded!==to.recorded ? 'v'+from.version+' · '+saved(from)+' / v'+to.version+' · ' : ''}{saved(to)}</p>
    {view.current.derivedFrom && <p>Started from structure v{view.current.derivedFrom}{origin && (!scope || scope===origin.company) && <> · {origin.name}
      {origin.reason && <><br/>Reason for change · {origin.reason}</>}</>} · Later edits may differ.</p>}
    {source && (from?.version===source.version ? <p role="status">Comparing with source v{source.version}</p> :
      <button type="button" onClick={()=>compareSource(source)}>Compare with source v{source.version}</button>)}
    {draft && <StructureProposal {...draft} source={view.current} scope={scope}/>}
    <EnterpriseGoals past={view.past} current={view.current} scope={scope}/>
    <ProcessHistory past={view.past} current={view.current} scope={scope}/>
    <EnterpriseRollouts revisions={revisions} past={view.past} current={view.current} scope={scope}/>
    <WorkflowHistory past={view.past} current={view.current} scope={scope}/>
    {from && <label><input type="checkbox" checked={all} onChange={e=>show(e.target.checked)}/> Include unchanged relationships</label>}
    <p role="status">{!rows.length?'No recorded relationships in this selection.':!visible.length?
      'No differences in this selection.':visible.length+' of '+rows.length+' relationships shown'}</p>
    {visible.map(r=>{
      const item=(r.after ?? r.before)!
      return <details key={r.key}>
        <summary>{r.status} · {item.type} · {item.detail}</summary>
        {[r.before,r.after].map((side,i)=>{
          const revision=i?to:from
          return revision && <p key={revision.version}>{title(revision)} · {side?
            side.type+' · '+side.detail:'Absent from this design'}</p>
        })}
      </details>
    })}
  </>
}

export function EnterpriseHistory({companies,asOf,latest,stage}:DraftContext & {asOf:string}) {
  const [index,set]=useState<EnterpriseIndex|'error'>()
  const [scope,select]=useState('')
  const [cutoff,limit]=useState('')
  const [day,date]=useState(asOf)
  const [version,pick]=useState<number>()
  const [earlier,compare]=useState('')
  const [prior,choose]=useState<number>()
  useEffect(()=>{
    const controller=new AbortController()
    requestJson<EnterpriseIndex>(path,{signal:controller.signal})
      .then(v=>{if(!controller.signal.aborted)set(v)})
      .catch(()=>{if(!controller.signal.aborted)set('error')})
    return ()=>controller.abort()
  },[])
  if(!index) return <p role="status">Reading enterprise history…</p>
  if(index==='error') return <p role="alert">History unavailable. Close and reopen company structure.</p>
  const revisions=visibleRevisions(index.revisions,cutoff)
  const names=index.names.filter(n=>(!scope || n.company===scope) && (!cutoff || n.recorded.slice(0,10)<=cutoff))
  const to=version ? revisions.find(r=>r.version===version) : effectiveRevision(revisions,day || '9999-12-31')
  const from=prior ? revisions.find(r=>r.version===prior) : effectiveRevision(revisions,earlier)
  const invalid=(earlier || prior) && (!from || !to || from.version>=to.version)
  const position=to ? revisions.indexOf(to) : -1
  function jump(r:Milestone) {
    pick(r.version)
    date(r.effective)
    if(from && from.version>=r.version) { choose(undefined); compare('') }
  }
  return <section className="enterprise-history" aria-label="Enterprise history">
    <p>Compare ownership, services and decision authority in saved designs. A design date does not prove a legal transfer or go-live.</p>
    <div className="ownership-tools">
      <label>Company today<select value={scope} onChange={e=>select(e.target.value)}>
        <option value="">All companies</option>
        {companies.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}</option>)}
      </select></label>
      <label>Recorded through (UTC)<input type="date" value={cutoff} onChange={e=>{
        limit(e.target.value); pick(undefined); choose(undefined)
      }}/></label>
      <label>Effective on<input type="date" value={day || to?.effective || ''} onChange={e=>{date(e.target.value);pick(undefined)}}/></label>
      <label>Compare with<input type="date" value={earlier} onChange={e=>{compare(e.target.value);choose(undefined)}}/></label>
      <button onClick={()=>{date('');compare('');pick(undefined);choose(undefined);limit('')}}>Latest design</button>
    </div>
    {revisions.length>0 && <>
      {to && revisions.length>1 && <input type="range" id="structure-history-slider" aria-label="Structure revision" min={0} max={revisions.length-1}
        value={position} aria-valuetext={title(to)} onChange={e=>jump(revisions[e.target.valueAsNumber])}/>}
      <div className="ownership-tools">
        <button disabled={position<1} onClick={()=>jump(revisions[position-1])}>Previous revision</button>
        <button disabled={position===revisions.length-1} onClick={()=>jump(revisions[position+1])}>Next revision</button>
        <button disabled={position<1} onClick={()=>{
          const r=revisions[position-1]; choose(r.version);compare(r.effective)
        }}>Compare previous revision</button>
      </div>
      <details>
        <summary>Structure revisions · {revisions.length}</summary>
        <ol>{revisions.map(r=><li key={r.version}>
          <button onClick={()=>jump(r)} aria-pressed={to===r}>{title(r)}</button> {saved(r)}
        </li>)}</ol>
      </details>
    </>}
    {!to ? <p role="status">No structure is documented for these dates.</p> :
      invalid ? <p role="status">Choose an earlier documented design or clear the comparison date.</p> :
      <Relationships revisions={revisions} compareSource={r=>{choose(r.version);compare(r.effective)
        document.getElementById('structure-history-slider')?.focus()}} key={[from?.version,to.version,cutoff,scope].join(':')} from={from} to={to} scope={scope}
        draft={to.version<index.revisions.at(-1)!.version?{companies,stage,
          latest:!asOf && !cutoff && latest?.version===index.revisions.at(-1)?.version?latest:undefined}:undefined}/>}
    {index.revisions.some(r=>!r.recorded) && <p>Older revisions lack recording dates. A recording cutoff excludes them.</p>}
    <details>
      <summary>Company names · {names.length} records</summary>
      <p>Save dates show when a name was recorded here. A first entry does not establish when a company was formed.</p>
      <ol>{names.map(n=><li key={n.company+n.version}>{n.recorded.slice(0,10)} UTC · {n.prior ? n.prior+' → ' : 'First recorded · '}{n.label}</li>)}</ol>
    </details>
  </section>
}
