import { useRef, useState } from 'react'
import type { Setting } from '../domain/core-foundation'
import { setupPriorities, type setupPlan, type settingUsage } from '../domain/setup-plan'

export function SettingUsage({report,plan,openCore,hold,initialSetting}:{
  report:ReturnType<typeof settingUsage>
  plan?:ReturnType<typeof setupPlan>
  hold?:string
  initialSetting?:Setting
  openCore?:(key?:Setting)=>void
}) {
  const picker=useRef<HTMLSelectElement>(null)
  const [key,select]=useState<string>(initialSetting ?? '')
  const {rows,shared,absent,stale,unresolved}=report
  const first=hold ? undefined : setupPriorities(report,plan ?? null)[0]
  const selected=rows.find(r=>r.key===key) ?? rows.find(r=>r.key===first?.key) ?? rows.find(r=>r.uses.length>1) ?? rows[0]
  const step=plan?.steps.find(item=>item.key===selected?.key)
  if (!selected && !stale && !unresolved.length && !absent.length) return null
  return <details className="setting-usage">
    <summary>Company settings · {rows.length} in scope · {shared} shared</summary>
    <p>Each setting appears once. Shared settings support multiple processes. Suggestions still need owner review.</p>
    {stale>0 && <p>Earlier links excluded · {stale}</p>}
    {unresolved.length>0 && <p>Check step matches · {unresolved.join(', ')}</p>}
    {absent.length>0 && <p>No settings identified for {absent.join(', ')}. Review manually.</p>}
    {plan && selected && <div>
      {plan.blocked ? <p>Confirm the legal entity, environment and evidence in Core setup before prioritizing checks.</p>
        : hold ? <p>{hold}</p>
        : first ? <>
          <p><strong>Check first · {first.label}</strong> · {first.action}</p>
          <p>{first.count} {first.count===1?'process depends':'processes depend'} on this setting. Among checks with no outstanding prerequisites, it covers the most processes.</p>
          {first.key!==selected.key && <button type="button" onClick={()=>{
            select(first.key)
            picker.current?.focus()
          }}>Show affected processes for {first.label}</button>}
        </> : <p>All identified settings have matching local entries. Confirm them in Finance before reuse.</p>}
      {openCore && plan.blocked && <button type="button" onClick={()=>openCore()}>Review in Core setup</button>}
    </div>}
    {selected && <>
      <label>Which processes depend on this setting?
        <select ref={picker} data-review-target={initialSetting ? '' : undefined} value={selected.key} onChange={e=>select(e.target.value)}>
          {rows.map(r=><option key={r.key} value={r.key}>{r.label} · {r.uses.length} {r.uses.length===1?'process':'processes'}</option>)}
        </select>
      </label>
      {step && !hold && !plan?.blocked && <p>
        {step.status} · {step.waiting.length ? 'Waiting for '+step.waiting.join(', ') : step.action}
        {step.firstChecks.length>0 && <span> · Start with {step.firstChecks.map(item=>item.chain[0]).join(', ')}</span>}
      </p>}
      {openCore && plan && !plan.blocked && <button type="button" onClick={()=>openCore(selected.key)}>
        Review {selected.label.toLowerCase()} in Core setup
      </button>}
      {selected.uses.map(u=><div key={u.id} className="setting-consumer">
        <strong>{u.name} · {u.owner}</strong>
        {u.reasons.map((reason,i)=><p key={i}>{reason}</p>)}
        {u.paths.length>0 && <details>
          <summary>Prerequisite for {u.paths.length} {u.paths.length===1?'setting':'settings'}</summary>
          {u.paths.map(({path,via})=><div key={path.join('/')}>
            <strong>{path.join(' → ')}</strong>
            {via.map((reason,i)=><p key={i}>{reason}</p>)}
          </div>)}
        </details>}
      </div>)}
    </>}
  </details>
}
