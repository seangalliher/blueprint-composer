import {SupportingVersions} from './SupportingVersions'
import {SiteMix} from './SiteMix'
import {useEffect,useState} from 'react'
import {comparison,type Peer,type Role} from '../domain/operating-peers'
import {start,type SavedImpact} from '../domain/operating-impact'
import {requestJson} from '../ui/workbench'

type Props={row:SavedImpact;cutoff:string}
type Options={selected:Peer;options:Peer[];relative:Peer[]}
const n=(v:number)=>v.toLocaleString('en-US',{maximumFractionDigits:3})

function Evidence({site:s}:{site:Peer}){
  return <>
    {s.evidence.map((entry,i)=>{
      const totals=i?s.result?.after:s.result?.before
      return <div key={i}>
        <strong>{i?'Follow-up':'Baseline'} · {s.revisions[i]}</strong>
        <p>{entry.owner} · {entry.start} to {entry.end} · {entry.reference} · {s.controls[i]}</p>
        <SupportingVersions entries={entry.supportingVersions}/>
        <p>Source current through (UTC) · {s.through[i]??'unknown'}</p>
        <p>{s.sources[i]}{totals && ' · '+n(totals.minutes)+' minutes · '+n(totals.reopened)+' reopened · '+n(totals.cases)+' cases'}</p>
      </div>
    })}
  </>
}

function Site({site:s}:{site:Peer}){
  const r=s.result
  return <div>
    <strong>{s.company} · {s.target} · {s.process}</strong>
    <p>{r?r.status+' · '+n(r.from)+' → '+n(r.to)+' min per case · Reopened '+n(r.prior)+'% → '+n(r.rate)+'%'+
      (r.breach?' · Reopening ceiling exceeded':''):s.gaps.join(' · ')}</p>
    {r && <p>{r.before.cases} → {r.after.cases} cases{r.before.cases!==r.after.cases?' · Volume changed':''}</p>}
    {!!s.signals.length && <p>Check the comparison · {s.signals.join(' · ')}</p>}
    {s.timing && <p>Full adoption {s.timing.adopted} · {s.timing.source?'Retrospective · '+s.timing.source:'Planned baseline'}<br/>
      Baseline {start(s.timing.compare,s.timing.days)} – {s.timing.compare} · Follow-up {start(s.timing.date,s.timing.days)} – {s.timing.date}</p>}
    <details>
      <summary>Review evidence · {s.recorded.slice(0,10)} UTC</summary>
      <Evidence site={s}/>
      <p>{s.timing?.began && 'Rollout began '+s.timing.began+' · '}{s.stable?'Same report throughout':'Unsuitable as a reference'}</p>
    </details>
  </div>
}

function Choose({selected,options,relative}:{selected:Peer;options:Peer[];relative:boolean}){
  const [roles,set]=useState<Role[]>(()=>options.map(()=>'skip'))
  const [confirmed,confirm]=useState(false)
  const group=[selected,...options.filter((_,i)=>roles[i]==='group')]
  const reference=options[roles.indexOf('reference')]
  const {overall,companies,offset,gap}=comparison(group,reference)
  return <>
    <Site site={selected}/>
    {!options.length?<p>No other current reviews match these periods, process and population.</p>:<>
      {!relative && <p>Combine distinct sites or choose one unchanged site as a reference. The reference stays outside the totals.</p>}
      {options.map((s,i)=><fieldset key={i}>
        <legend>Site {i+1}</legend>
        <Site site={s}/>
        <label>Use {s.company} · {s.target}
          <select value={roles[i]} disabled={!s.result} onChange={e=>{
            const value=e.target.value as Role
            confirm(false)
            set(roles.map((role,j)=>j===i?value:value==='reference' && role==='reference'?'skip':role))
          }}>
            <option value="skip">Exclude</option>
            <option value="group">Include in totals</option>
            {!relative && s.stable && <option value="reference">Unchanged reference</option>}
          </select>
        </label>
      </fieldset>)}
      {gap?<p role="status">{gap}</p>:<>
        <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
          I checked the process, case mix, definitions, seasonal effects and overlapping changes.
          Cases do not overlap across sites.{relative?' I checked that these sites adopted the same change.':''}{reference?' The reference was unaffected throughout both periods.':''}
        </label>
        {confirmed && overall && <div role="status">
          <strong>Selected sites · {group.length} · {relative?'Aligned to adoption':'Reference excluded'}</strong>
          {[...companies.map(c=>({...c,label:c.name})),{...overall,label:'Combined'}].map((c,i)=>
            <div key={i}><p>{c.label} · {n(c.before.cases)} → {n(c.after.cases)} cases · {n(c.before.mean)} → {n(c.after.mean)} min per case ·
              Reopened {n(c.before.rate)}% → {n(c.after.rate)}%{c.points>0 || c.change>0?' · Check regression':''}</p>
              {(companies.length>1 || i===companies.length) && <SiteMix mix={c.mix}/>}
            </div>)}
          {group.filter(s=>s.result!.breach || s.result!.delta>0 || s.result!.percentagePoints>0).map((s,i)=>
            <p key={i}>Check {s.company} · {s.target} · {s.result!.breach?'Reopening ceiling exceeded':'Local regression'}</p>)}
          <details>
            <summary>Trace totals to site evidence</summary>
            {group.map((s,i)=><details key={i}>
              <summary>{s.company} · {s.target} · {s.process}</summary>
              <Evidence site={s}/>
            </details>)}
          </details>
          {offset && reference.result && <p>Reference trend · {reference.company} · {reference.target} · {n(reference.result.from)} → {n(reference.result.to)} min per case · Reopened {n(reference.result.prior)}% → {n(reference.result.rate)}%</p>}
          {offset && <p>Beyond the change at {reference.target} · {n(Math.abs(offset.minutes))} min {offset.minutes<=0?'less':'more'} per case ·
            Reopening difference {n(offset.points)} percentage points.</p>}
          <small>Totals use case counts. A shift in volume between sites can change the trend.
            This assumes similar underlying trends. Two periods cannot verify that assumption.
            These differences do not establish cause.</small>
        </div>}
      </>}
    </>}
  </>
}

function Read({row,cutoff}:Props){
  const [data,set]=useState<Options>()
  const [relative,align]=useState(false)
  const [failed,fail]=useState(false)
  const url='/api/company-changes/'+encodeURIComponent(row.afterReport.company)+'/impact-peers'
  const body=JSON.stringify({process:row.process,review:row.previous,recorded:row.recorded,cutoff})
  useEffect(()=>{
    const controller=new AbortController()
    requestJson<Options>(url,{method:'POST',body,signal:controller.signal}).then(set)
      .catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[url,body])
  const {selection:s,baseline:b}=row
  return <div>
    <p>{start(s.compare,b.days)} – {s.compare} vs {start(s.date,b.days)} – {s.date} · {b.population}</p>
    <p>Local snapshot through {cutoff} UTC. Company names are current. Reopen to refresh. Selections are temporary.</p>
    {data?<>{data.selected.timing && <>
      <label>Compare by
        <select value={relative?'adoption':'calendar'} onChange={e=>align(e.target.value==='adoption')}>
          <option value="calendar">Same calendar dates</option>
          <option value="adoption">Days since full adoption</option>
        </select>
      </label>
      {relative && <p>Day 0 is each site’s reported go-live. Baselines end {Math.abs(data.selected.timing.beforeEnd)} days before go-live.
        Follow-ups cover days {data.selected.timing.afterEnd-b.days+1}–{data.selected.timing.afterEnd}.
        Check seasonal differences across dates. Use calendar dates for an unchanged reference.</p>}
    </>}
    <Choose key={String(relative)} selected={data.selected} options={relative?data.relative:data.options} relative={relative}/>
    </>:<p role="status">{failed?'Review unavailable or superseded. Reopen operating history.':'Checking site reviews…'}</p>}
  </div>
}
export function OperatingPeers(props:Props){
  const [open,toggle]=useState(false)
  return <div>
    <button type="button" className="button button-secondary" aria-expanded={open}
      onClick={()=>toggle(v=>!v)}>Compare sites across companies</button>
    {open && <Read {...props}/>}
  </div>
}
