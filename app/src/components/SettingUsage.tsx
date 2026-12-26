import { useState } from 'react'
import type { settingUsage } from '../domain/setup-plan'

export function SettingUsage({report}:{report:ReturnType<typeof settingUsage>}) {
  const [key,select]=useState('')
  const {rows,shared,absent,stale,unresolved}=report
  const selected=rows.find(r=>r.key===key) ?? rows.find(r=>r.uses.length>1) ?? rows[0]
  if (!selected && !stale && !unresolved.length) return null
  return <details className="setting-usage">
    <summary>Company settings · {rows.length} in scope · {shared} shared</summary>
    <p>Each setting appears once. Shared settings support multiple processes. Suggestions still need owner review.</p>
    {stale>0 && <p>Earlier links excluded · {stale}</p>}
    {unresolved.length>0 && <p>Check step matches · {unresolved.join(', ')}</p>}
    {absent.length>0 && <p>No settings identified for {absent.join(', ')}. Review manually.</p>}
    {selected && <>
      <label>Which processes depend on this setting?
        <select value={selected.key} onChange={e=>select(e.target.value)}>
          {rows.map(r=><option key={r.key} value={r.key}>{r.label} · {r.uses.length} {r.uses.length===1?'process':'processes'}</option>)}
        </select>
      </label>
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
