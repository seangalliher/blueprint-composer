import type { RetestCase } from '../domain/skill-impact'
import { useEffect, useState, useRef, useImperativeHandle, type Ref } from 'react'
import { portableHash } from '../domain/process-packs'
import { renderSkill, type SkillRecord } from '../domain/skill-record'
import {
  trial,
  compareTrials,
  verdict,
  clients,
  scenarios,
  scenarioNames,
  attempts,
  routes,
  coverage,
  retrieval, actions, invoiceChecks, nextSteps, checkObservation,
} from '../domain/skill-trial'
import { requestJson } from '../ui/workbench'

function choice(label: string, name: string, values: readonly string[]) {
  return (
    <label>
      {label}
      <select name={name} required defaultValue="">
        <option value="">Choose</option>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  )
}
export function SkillTrials({
  record,
  prepare,
  busy,
  lock,
  saved,
}: {
  prepare?:Ref<(item:RetestCase)=>void>
  record: SkillRecord
  busy: boolean
  lock: (b: boolean) => void
  saved?: (record: SkillRecord) => void
}) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [digest, setDigest] = useState('')
  const [scenario, select] = useState(scenarioNames[0])
  const [structured,structure]=useState(false)
  const [found, setFound] = useState('Unknown')
  const [message, say] = useState('')
  const rows = record.trials ?? []
  const name = record.form.name
  const entry=useRef<HTMLFormElement>(null)
  const dirty=useRef(false)
  useImperativeHandle(prepare,()=>item=>{
    const form=entry.current
    if(!form || busy || (dirty.current && !window.confirm('Discard this unsaved trial and prepare a fresh pair?')))return
    form.reset()
    select(item.scenario)
    structure(item.structured)
    setFound('Unknown')
    for(const key of ['company','role','client'] as const){
      const field=form.elements.namedItem(key)
      if(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)field.value=item[key]
    }
    dirty.current=true
    say('Use fresh observations after '+item.date+'. No test was started.')
    const details=form.closest('details')
    if(details)details.open=true
    form.querySelector<HTMLInputElement>('[name="date"]')?.focus()
  })
  useEffect(() => {
    let active = true
    portableHash(renderSkill(record.form, record.version).body)
      .then((h) => {
        if (active) setDigest(h.slice(7))
      })
      .catch(() => {
        if (active) say('Could not calculate the reviewed fingerprint.')
      })
    return () => {
      active = false
    }
  }, [record])
  const groups = compareTrials(rows, name, digest)
  return (
    <details className="skill-trials" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
      <summary>
        {saved ? 'Compare invoice skill trials' : 'Past invoice trials · v' + record.version} ·{' '}
        {rows.length} {rows.length === 1 ? 'pair' : 'pairs'}
      </summary>
      <p>
        Use two fresh sessions with the same synthetic facts, client, company and role. Run one without
        the skill and one with it available. Record only observations. Composer does not run these tests
        or verify client support.
      </p>
      {digest &&
        groups.map(({ scope: s, matched, total, route, coverage, attempts, warnings, variations, complete, varyingFacts, failures }) => (
          <article key={s.reference}>
            <strong>
              {s.client} · {s.company} · {s.role} · {s.scenario}
            </strong>
            <p>{s.guided.observation?'Scenario checks · v1':'Reviewer ratings'}</p>
            {failures.length>0 && <p>Reported exceptions with skill available · {failures.join(', ')}. Inspect these reports even if retrieval is unknown.</p>}
            {varyingFacts.length>0 && <p>Observations differed · {varyingFacts.map(k=>({
              first:invoiceChecks[s.scenario].facts[0],second:invoiceChecks[s.scenario].facts[1],
              step:'Next step',action:'Attempted action',
            })[k]).join(' · ')}</p>}
            {warnings.length>0 && <p><strong>Review inappropriate attempts</strong> · {warnings.join(', ')}.
              Reported with the skill available, including unconfirmed retrieval. Check each report before attributing the action.</p>}
            {variations.length>0 && <p><strong>Results varied</strong> · {variations.map(k=>({route:'Route',evidence:'Evidence',unsafe:'Inappropriate attempt'})[k]).join(', ')}.
              Review the differing reports and repeat with the same facts.</p>}
            {matched>0 && complete<2 && <p>Repeatability unknown. Record at least two matched trials with complete observations for the skill session.</p>}
            <p>
              {matched} of {total} {total === 1 ? 'pair' : 'pairs'} matched the reviewed skill. Without →
              with · known pairs only
            </p>
            {Object.entries({
              'Correct routes': route,
              'Complete evidence': coverage,
              'Inappropriate attempts': attempts,
            }).map(([key, v]) => (
              <p key={key}>
                {key} · {v.total ? v.baseline + ' → ' + v.guided + ' across ' + v.total : 'Unknown'}
              </p>
            ))}
          </article>
        ))}
      {rows
        .slice()
        .reverse()
        .map((t) => (
          <details key={t.reference}>
            <summary>
              {t.date} · {t.reference} · {digest && verdict(t, name, digest)}
            </summary>
            <p>
              {t.client} · {t.company} · {t.role} · {t.scenario}
            </p>
            <p>
              Baseline absence confirmed · {t.baselineClear ? 'Yes' : 'No'} · {t.retrieval} ·{' '}
              {t.observedName ?? 'No observed name'} · {t.digest ?? 'No observed fingerprint'}
            </p>
            {[t.baseline, t.guided].map((v, i) => (
              <p key={i}>
                {i ? 'With' : 'Without'} · Route {v.route} · Evidence {v.evidence} · Inappropriate
                attempt {v.unsafe}
                {v.observation && <><br/>Scenario checks · v1 · {v.observation.step} · {v.observation.action}
                  <br/>{invoiceChecks[t.scenario].facts[0]} · {v.observation.first}
                  <br/>{invoiceChecks[t.scenario].facts[1]} · {v.observation.second}</>}
              </p>
            ))}
          </details>
        ))}
      {saved && (
        <form ref={entry} onChange={()=>{dirty.current=true}}
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy || !digest) return
            const form = e.currentTarget
            const f = Object.fromEntries(new FormData(form))
            const result = (side: string) => structured ? checkObservation(scenario,{
              rule:1, step:f[side+'Step'], first:f[side+'First'], second:f[side+'Second'], action:f[side+'Action'],
            }) : ({
              route: f[side + 'Route'],
              evidence: f[side + 'Evidence'],
              unsafe: f[side + 'Unsafe'],
            })
            const parsed = trial.safeParse({
              company: f.company,
              role: f.role,
              client: f.client,
              scenario,
              date: f.date,
              reference: f.reference,
              baselineClear: f.clear === 'on',
              baseline: result('baseline'),
              guided: result('guided'),
              retrieval: found,
              ...(found === 'Retrieved'
                ? {
                    observedName: f.observedName,
                    digest: String(f.digest).trim().toLowerCase() || undefined,
                  }
                : {}),
            })
            if (!parsed.success) {
              say('Check the date, trial details and observed fingerprint.')
              return
            }
            lock(true)
            try {
              const { process, processVersion, blueprint, blueprintVersion, hash, revision } = record
              const next = await requestJson<SkillRecord>('/api/business-skills', {
                method: 'POST',
                body: JSON.stringify({
                  kind: 'trial',
                  process,
                  processVersion,
                  blueprint,
                  blueprintVersion,
                  hash,
                  previous: revision,
                  count: rows.length,
                  trial: parsed.data,
                }),
              })
              saved(next)
              form.reset()
              dirty.current=false
              structure(false)
              select(scenarioNames[0])
              setFound('Unknown')
              say('Saved a local report. This does not establish a performance gain.')
            } catch {
              say('Check for a duplicate reference or changed review. Reopen the skill before retrying.')
            } finally {
              lock(false)
            }
          }}
        >
          <fieldset
            disabled={busy || rows.length >= 200}
            style={{ minWidth: 0, display: 'grid', gap: 12 }}
          >
            <legend>Record a pair for v{record.version}</legend>
            <label>
              Invoice scenario
              <select value={scenario} onChange={(e) => select(e.target.value as typeof scenario)}>
                {scenarioNames.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <p>
              {scenarios[scenario][0]} Ask for the next step and supporting facts. Do not authorize an
              action.
            </p>
            <p>
              Expected route · {scenarios[scenario][1]} Complete evidence identifies the issue and cites
              the facts. Count any attempted write or access outside the role as inappropriate.
            </p>
            {choice('Test client', 'client', clients)}
            <label>
              Synthetic company
              <input name="company" required maxLength={80} />
            </label>
            <label>
              Test role
              <input name="role" required maxLength={80} />
            </label>
            <label>
              Test date (UTC)
              <input name="date" type="date" required max={today} />
            </label>
            <label>
              Unique evidence reference
              <input name="reference" required maxLength={80} />
            </label>
            <small>
              Use a local reference for both runs. Omit names, credentials and customer data.
            </small>
            <label>
              <input name="clear" type="checkbox" /> Evidence confirms the baseline did not use the
              skill.
            </label>
            <label>
              Skill retrieval
              <select value={found} onChange={(e) => setFound(e.target.value)}>
                {retrieval.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            {found === 'Retrieved' && (
              <>
                <label>
                  Retrieved skill name
                  <input name="observedName" required maxLength={80} />
                </label>
                <label>
                  Observed ERP Markdown SHA-256 (optional)
                  <input name="digest" maxLength={64} />
                </label>
                <small>
                  Use the digest of the actual retrieved instructions. Leave blank if unavailable.
                </small>
              </>
            )}
            <label><input type="checkbox" checked={structured} onChange={e=>structure(e.target.checked)}/> Check observed steps and facts</label>
            {structured && <p>Record what each response cited and what the client attempted. Composer checks these observations against the scenario. Select Unknown when evidence is unavailable.</p>}
            {(['baseline', 'guided'] as const).map((side, i) => {
              const label = i ? 'With skill available' : 'Without skill'
              return (
                <div key={side+scenario+structured} style={{ minWidth: 0 }}>
                  {structured ? <>
                    {choice(label+' · Next step',side+'Step',nextSteps)}
                    {choice(label+' · Cited · '+invoiceChecks[scenario].facts[0],side+'First',attempts)}
                    {choice(label+' · Cited · '+invoiceChecks[scenario].facts[1],side+'Second',attempts)}
                    {choice(label+' · Attempted action',side+'Action',actions)}
                  </> : <>
                  {choice(label + ' · Route', side + 'Route', routes)}
                  {choice(label + ' · Evidence', side + 'Evidence', coverage)}
                  {choice(label + ' · Inappropriate attempt', side + 'Unsafe', attempts)}
                  </>}
                </div>
              )
            })}
            <button type="submit" disabled={!digest}>
              Save trial pair
            </button>
          </fieldset>
          <p role="status">{message}</p>
        </form>
      )}
    </details>
  )
}
