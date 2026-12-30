import { useEffect, useState } from 'react'
import type { SkillImpact, RetestCase } from '../domain/skill-impact'
import { requestJson } from '../ui/workbench'

export function SkillImpactPanel({ id, prepare }: { id: string; prepare?:(item:RetestCase)=>void }) {
  const [rows, set] = useState<SkillImpact>()
  const [error, fail] = useState(false)
  useEffect(() => {
    let live = true
    let latest = 0
    function refresh() {
      const request = ++latest
      requestJson<SkillImpact>('/api/business-skills/' + encodeURIComponent(id) + '/impact')
        .then((data) => {
          if (live && request === latest) {
            set(data)
            fail(false)
          }
        })
        .catch(() => {
          if (live && request === latest) fail(true)
        })
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      live = false
      window.removeEventListener('focus', refresh)
    }
  }, [id])
  if (error) return <p role="status">Could not check related processes. Reopen to retry.</p>
  if (!rows?.length) return null
  const affected = rows.filter((r) => r.stale || r.count)
  if (!affected.length && !rows[0].variants && rows.length === 1) return null
  return (
    <details>
      <summary>
        Skill impact ·{' '}
        {affected.length
          ? 'Retest ' + affected.length + (affected.length === 1 ? ' process' : ' processes')
          : 'Review related processes'}
      </summary>
      <p>
        Local processes in this company or shared scope with the same portable name and ERP Markdown.
        Check which copies use the same deployment.
      </p>
      <ul>
        {rows.map((r, i) => (
          <li key={i}>
            <strong>
              {r.process}
              {r.selected ? ' (here)' : ''}
            </strong>
            {r.stale ? ' · Update the draft to match this process.' : ''}
            {r.count
              ? ' · ' +
                r.count +
                ' pending ' +
                (r.count === 1 ? 'case' : 'cases') +
                ' · ' +
                r.clients.join(', ')
              : ' · No pending trial reminders'}
            {!!r.cases.length && (
              <ul>
                {r.cases.map((item, index) => (
                  <li key={index}>
                    {item.scenario} · {item.client} · {item.company} · {item.role} · after {item.date}
                    <p>{item.reason}{item.structured?' · Repeat scenario checks':''}</p>
                    {prepare && !r.stale && <button type="button" onClick={()=>prepare(item)}>Prepare retest · {item.scenario}</button>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {!!rows[0].variants && (
        <p>
          {rows[0].variants} other process designs use this name with different content. Check for a name
          conflict before sharing.
        </p>
      )}
      <p>
        Repeat earlier cases after a revision or uncertain result. A reported content change flags
        matching copies. Use the same client, test company, role and scenario on a later date.
        Record both sessions fully. The matching skill session needs the expected route, complete
        evidence and no inappropriate attempt. Previous failures stay in history.
      </p>
    </details>
  )
}
